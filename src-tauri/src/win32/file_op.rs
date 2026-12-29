//! Stable identities for disk selections, clipboard snapshots and search confirmation.
use std::{fs::OpenOptions, io, os::windows::{fs::OpenOptionsExt, io::AsRawHandle}, path::Path};
use windows::Win32::{
    Foundation::HANDLE,
    Storage::FileSystem::{
        GetFileInformationByHandle, GetFileInformationByHandleEx, FileIdInfo, FILE_ID_INFO,
        FileBasicInfo, FILE_BASIC_INFO, BY_HANDLE_FILE_INFORMATION, FILE_ATTRIBUTE_DIRECTORY,
        FILE_ATTRIBUTE_REPARSE_POINT, FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT,
        FILE_READ_ATTRIBUTES,
    },
};

fn file_error(error: windows::core::Error) -> io::Error {
    io::Error::from_raw_os_error(error.code().0 & 0xffff)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
pub(crate) struct FileStamp {
    pub id: (u64, [u8; 16]),
    pub attributes: u32,
    pub changed: i64,
    pub is_dir: bool,
    pub size: u64,
    created: [u32; 2],
    written: [u32; 2],
}

/// A path alone is insufficient when a conflict dialog can stay open indefinitely.
pub(crate) fn file_stamp(path: &Path) -> io::Result<FileStamp> {
    let file = OpenOptions::new()
        .access_mode(FILE_READ_ATTRIBUTES.0)
        .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
        .open(path)?;
    stamp_handle(&file)
}

pub(crate) fn stamp_handle(file: &std::fs::File) -> io::Result<FileStamp> {
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    let handle = HANDLE(file.as_raw_handle());
    let mut identity = FILE_ID_INFO::default();
    let mut basic = FILE_BASIC_INFO::default();
    // SAFETY: the classes match the writable buffers, which stay live for both queries.
    unsafe {
        GetFileInformationByHandleEx(handle, FileIdInfo,
            std::ptr::addr_of_mut!(identity).cast(), size_of::<FILE_ID_INFO>() as u32)
            .map_err(file_error)?;
        GetFileInformationByHandleEx(handle, FileBasicInfo,
            std::ptr::addr_of_mut!(basic).cast(), size_of::<FILE_BASIC_INFO>() as u32)
            .map_err(file_error)?;
    }
    if identity.FileId.Identifier == [0; 16] {
        return Err(io::Error::other("No reliable file identity is available"));
    }
    // SAFETY: the file owns the handle until after the synchronous call, and info
    // is writable for exactly the structure the API fills.
    unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }
        .map_err(file_error)?;
    if info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 {
        return Err(io::Error::other("symbolic links and other reparse points are not copied"));
    }
    Ok(FileStamp {
        id: (identity.VolumeSerialNumber, identity.FileId.Identifier),
        attributes: info.dwFileAttributes,
        changed: basic.ChangeTime,
        is_dir: info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY.0 != 0,
        size: (u64::from(info.nFileSizeHigh) << 32) | u64::from(info.nFileSizeLow),
        created: [info.ftCreationTime.dwHighDateTime, info.ftCreationTime.dwLowDateTime],
        written: [info.ftLastWriteTime.dwHighDateTime, info.ftLastWriteTime.dwLowDateTime],
    })
}

impl FileStamp {
    pub(crate) fn token(&self, scope: &str, path: &str) -> Result<String, String> {
        use sha2::{Digest, Sha256};
        let bytes = serde_json::to_vec(&(scope, path, self)).map_err(|e| e.to_string())?;
        Ok(format!("{:x}", Sha256::digest(bytes)))
    }

    pub(crate) fn modified_ms(&self) -> i64 {
        let ticks = (u64::from(self.written[0]) << 32) | u64::from(self.written[1]);
        (ticks / 10_000).saturating_sub(11_644_473_600_000) as i64
    }
}
