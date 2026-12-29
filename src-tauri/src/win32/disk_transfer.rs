//! Exclusive, parent-relative creation and no-clobber publication. The handles
//! acquired before the first write remain open through the final identity check.

use std::{
    ffi::OsStr,
    fs::{File, OpenOptions},
    io,
    mem::{offset_of, size_of},
    os::windows::{ffi::OsStrExt, fs::OpenOptionsExt, io::{AsRawHandle, FromRawHandle}},
    path::Path,
};
use windows::{
    core::PWSTR,
    Wdk::{
        Foundation::OBJECT_ATTRIBUTES,
        Storage::FileSystem::{
            FileRenameInformation, NtCreateFile, NtSetInformationFile, FILE_CREATE,
            FILE_DIRECTORY_FILE, FILE_NON_DIRECTORY_FILE, FILE_RENAME_INFORMATION,
            FILE_SYNCHRONOUS_IO_NONALERT,
        },
    },
    Win32::{
        Foundation::{HANDLE, OBJ_CASE_INSENSITIVE, UNICODE_STRING},
        Storage::FileSystem::{
            FileDispositionInfo, FILE_DISPOSITION_INFO, FileStreamInfo,
            GetFileInformationByHandleEx, SetFileInformationByHandle,
            DELETE, FILE_ATTRIBUTE_ENCRYPTED, FILE_ATTRIBUTE_NORMAL, FILE_FLAG_BACKUP_SEMANTICS,
            FILE_FLAG_OPEN_REPARSE_POINT, FILE_GENERIC_READ, FILE_GENERIC_WRITE,
            FILE_SHARE_READ, FILE_SHARE_WRITE, FILE_STREAM_INFO,
            FILE_TRAVERSE, FILE_READ_ATTRIBUTES, SYNCHRONIZE, FILE_ACCESS_RIGHTS, FILE_SHARE_MODE,
        },
        System::IO::IO_STATUS_BLOCK,
    },
};
use super::file_op::{file_stamp, stamp_handle, FileStamp};

fn leaf(name: &OsStr) -> io::Result<Vec<u16>> {
    let text = name.to_str().ok_or_else(|| io::Error::other("Invalid name"))?;
    if text.is_empty() || matches!(text, "." | "..") || text.contains(['/', '\\', ':', '\0'])
        || text.encode_utf16().count() > 255
    {
        return Err(io::Error::other("Expected a single file name"));
    }
    Ok(name.encode_wide().collect())
}

fn handle(file: &File) -> HANDLE {
    HANDLE(file.as_raw_handle())
}

pub(crate) struct Pinned(File);

// Windows opens the target directory for write during a relative rename.
// Denying write sharing here conflicts with our own operation. Keep the
// directory itself pinned against deletion and never share writes to files.
fn directory_access() -> (FILE_ACCESS_RIGHTS, FILE_SHARE_MODE) {
    (FILE_TRAVERSE | FILE_READ_ATTRIBUTES | SYNCHRONIZE, FILE_SHARE_READ | FILE_SHARE_WRITE)
}

impl Pinned {
    pub(crate) fn open(path: &Path, expected: FileStamp, rename: bool) -> io::Result<Self> {
        let (mut access, share) = if expected.is_dir {
            directory_access()
        } else {
            (FILE_GENERIC_READ, FILE_SHARE_READ)
        };
        if rename { access |= DELETE; }
        let file = OpenOptions::new()
            .access_mode(access.0)
            .share_mode(share.0)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(path)?;
        if stamp_handle(&file)? != expected {
            return Err(io::Error::other("The selected item changed"));
        }
        Ok(Self(file))
    }

    pub(crate) fn stamp(&self) -> io::Result<FileStamp> {
        stamp_handle(&self.0)
    }

    pub(crate) fn verify(&self, path: &Path) -> io::Result<()> {
        if self.stamp()? != file_stamp(path)? {
            return Err(io::Error::other("The path no longer names the pinned item"));
        }
        Ok(())
    }

    /// FILE_CREATE cannot open an existing item. The single leaf name is
    /// resolved relative to the directory handle even if a drive is unplugged.
    pub(crate) fn create(&self, name: &OsStr, directory: bool) -> io::Result<Self> {
        let mut wide = leaf(name)?;
        let bytes = (wide.len() * 2) as u16;
        let name = UNICODE_STRING {
            Length: bytes, MaximumLength: bytes, Buffer: PWSTR(wide.as_mut_ptr()),
        };
        let attrs = OBJECT_ATTRIBUTES {
            Length: size_of::<OBJECT_ATTRIBUTES>() as u32,
            RootDirectory: handle(&self.0),
            ObjectName: &name,
            Attributes: OBJ_CASE_INSENSITIVE,
            ..Default::default()
        };
        let kind = if directory { FILE_DIRECTORY_FILE } else { FILE_NON_DIRECTORY_FILE };
        let (access, share) = if directory {
            directory_access()
        } else {
            (FILE_GENERIC_READ | FILE_GENERIC_WRITE | DELETE, FILE_SHARE_READ)
        };
        let mut file = HANDLE::default();
        let mut result = IO_STATUS_BLOCK::default();
        // SAFETY: the parent, UTF-16 name and all out-parameters stay alive;
        // the synchronous create returns a new owned handle only on success.
        unsafe {
            NtCreateFile(
                &mut file, access, &attrs, &mut result,
                None, FILE_ATTRIBUTE_NORMAL, share, FILE_CREATE,
                FILE_SYNCHRONOUS_IO_NONALERT | kind, None, 0,
            )
        }.ok().map_err(io::Error::other)?;
        // SAFETY: ownership of the successful create is transferred exactly once.
        Ok(Self(unsafe { File::from_raw_handle(file.0) }))
    }

    /// Win32 FileRenameInfo can reject a non-null RootDirectory with error 87.
    /// Use the native relative rename directly, with ReplaceIfExists left zero.
    pub(crate) fn rename(&self, parent: &Self, name: &OsStr) -> io::Result<()> {
        let wide = leaf(name)?;
        let bytes = size_of::<FILE_RENAME_INFORMATION>() + wide.len() * 2;
        let mut storage = vec![0u64; bytes.div_ceil(8)];
        let info = storage.as_mut_ptr().cast::<FILE_RENAME_INFORMATION>();
        let mut result = IO_STATUS_BLOCK::default();
        // SAFETY: the aligned, zeroed buffer includes the header and UTF-16 leaf.
        // Both handles and the status block outlive the synchronous request.
        unsafe {
            (*info).RootDirectory = handle(&parent.0);
            (*info).FileNameLength = (wide.len() * 2) as u32;
            std::ptr::copy_nonoverlapping(wide.as_ptr(),
                std::ptr::addr_of_mut!((*info).FileName).cast::<u16>(), wide.len());
            NtSetInformationFile(
                handle(&self.0), &mut result, info.cast(), bytes as u32, FileRenameInformation,
            )
        }.ok().map_err(io::Error::other)
    }

    /// Set disposition on the exact handle which was checked. No recursion,
    /// attribute clearing, shell fallback or second attempt by path.
    pub(crate) fn delete_file(self, expected: FileStamp) -> io::Result<()> {
        if expected.is_dir || self.stamp()? != expected {
            return Err(io::Error::other("Only the selected regular file can be deleted"));
        }
        let info = FILE_DISPOSITION_INFO { DeleteFile: true };
        // SAFETY: the opened handle outlives this call and the fixed-size input
        // matches FileDispositionInfo. The owned handle closes on return.
        unsafe {
            SetFileInformationByHandle(handle(&self.0), FileDispositionInfo,
                std::ptr::addr_of!(info).cast(), size_of::<FILE_DISPOSITION_INFO>() as u32)
        }.map_err(io::Error::other)
    }

    /// A byte-stream copy must never strip Mark of the Web or turn an encrypted
    /// file into plaintext. Reject unsupported stream queries and extra streams.
    pub(crate) fn check_stream(&self) -> io::Result<()> {
        let mut storage = [0u64; 128];
        let info = storage.as_mut_ptr().cast::<FILE_STREAM_INFO>();
        let mut name = [0u16; 7];
        // SAFETY: the aligned storage is large enough for the fixed header
        // and seven UTF-16 units. Larger/multiple results fail closed.
        unsafe {
            GetFileInformationByHandleEx(handle(&self.0), FileStreamInfo, info.cast(),
                size_of::<[u64; 128]>() as u32).map_err(io::Error::other)?;
            if (*info).NextEntryOffset != 0 || (*info).StreamNameLength != 14 {
                return Err(io::Error::other("Use Explorer to preserve additional streams"));
            }
            std::ptr::copy_nonoverlapping(storage.as_ptr().cast::<u8>()
                .add(offset_of!(FILE_STREAM_INFO, StreamName)).cast::<u16>(), name.as_mut_ptr(), 7);
        }
        if !name.into_iter().eq("::$DATA".encode_utf16())
            || self.stamp()?.attributes & FILE_ATTRIBUTE_ENCRYPTED.0 != 0
        {
            return Err(io::Error::other("Use Explorer to preserve this file's security properties"));
        }
        Ok(())
    }

    pub(crate) fn copy_into(&self, output: &Self, expected: FileStamp) -> io::Result<()> {
        let written = io::copy(&mut &self.0, &mut &output.0)?;
        output.0.sync_all()?;
        self.check_stream()?;
        if written != expected.size || output.stamp()?.size != written || self.stamp()? != expected {
            return Err(io::Error::other("File changed during the copy"));
        }
        Ok(())
    }
}
