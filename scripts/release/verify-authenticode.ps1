param(
    [Parameter(Mandatory)][string[]]$Path,
    [Parameter(Mandatory)][ValidateSet('release','test','ephemeral')][string]$Mode,
    [string]$ExpectedSubject = $env:SIGNPATH_EXPECTED_SUBJECT,
    [string]$ExpectedIssuer = $env:SIGNPATH_EXPECTED_ISSUER,
    [string]$ExpectedThumbprint = $env:SIGNPATH_EXPECTED_THUMBPRINT,
    [string]$Version = $env:APP_VERSION,
    [string]$MsiVersion = $env:MSI_VERSION,
    [switch]$AllowUntrustedTestRoot
)
$ErrorActionPreference = 'Stop'
if (!$Version) { throw 'An expected version is required' }
if ($Mode -eq 'ephemeral' -and !$ExpectedThumbprint) { throw 'Missing disposable certificate thumbprint' }
if ($AllowUntrustedTestRoot -and $Mode -ne 'test') { throw 'Only test signatures allow a pinned untrusted root' }
$tool = Get-Command signtool.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source
if (!$tool) {
    $sdk = [Environment]::GetFolderPath('ProgramFilesX86')
    $tool = Get-ChildItem "$sdk\Windows Kits\10\bin\*\x64\signtool.exe" -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
}
function Assert-UntrustedTestRoot([string]$File, [Security.Cryptography.X509Certificates.X509Certificate2]$Certificate) {
    # PowerShell can report UnknownError for several distinct WinTrust failures.
    if (-not ('FlyIsland.Authenticode' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace FlyIsland {
    public static class Authenticode {
        public const uint CERT_E_UNTRUSTEDROOT = 0x800B0109;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct WINTRUST_FILE_INFO {
            public uint cbStruct;
            public string pcwszFilePath;
            public IntPtr hFile, pgKnownSubject;
        }

        [StructLayout(LayoutKind.Sequential)]
        struct WINTRUST_DATA {
            public uint cbStruct;
            public IntPtr pPolicyCallbackData, pSIPClientData;
            public uint dwUIChoice, fdwRevocationChecks, dwUnionChoice;
            public IntPtr pFile;
            public uint dwStateAction;
            public IntPtr hWVTStateData, pwszURLReference;
            public uint dwProvFlags, dwUIContext;
            public IntPtr pSignatureSettings;
        }

        [DllImport("wintrust.dll", ExactSpelling = true)]
        static extern uint WinVerifyTrust(IntPtr hwnd, ref Guid action, ref WINTRUST_DATA data);

        public static uint VerifyFile(string path) {
            Guid action = new Guid("00AAC56B-CD44-11D0-8CC2-00C04FC295EE"); // WINTRUST_ACTION_GENERIC_VERIFY_V2
            var file = new WINTRUST_FILE_INFO {
                cbStruct = (uint)Marshal.SizeOf(typeof(WINTRUST_FILE_INFO)), pcwszFilePath = path
            };
            var data = new WINTRUST_DATA {
                cbStruct = (uint)Marshal.SizeOf(typeof(WINTRUST_DATA)),
                dwUIChoice = 2, // WTD_UI_NONE
                dwUnionChoice = 1, // WTD_CHOICE_FILE
                dwStateAction = 1, // WTD_STATEACTION_VERIFY
                pFile = Marshal.AllocHGlobal((int)file.cbStruct)
            };
            try {
                Marshal.StructureToPtr(file, data.pFile, false);
                try {
                    return WinVerifyTrust(new IntPtr(-1), ref action, ref data);
                } finally {
                    data.dwStateAction = 2; // WTD_STATEACTION_CLOSE
                    WinVerifyTrust(new IntPtr(-1), ref action, ref data);
                    Marshal.DestroyStructure(data.pFile, typeof(WINTRUST_FILE_INFO));
                }
            } finally {
                Marshal.FreeHGlobal(data.pFile);
            }
        }
    }
}
'@
    }
    $result = [FlyIsland.Authenticode]::VerifyFile($File)
    if ($result -ne [FlyIsland.Authenticode]::CERT_E_UNTRUSTEDROOT) {
        throw ('Unexpected WinVerifyTrust result for {0}: 0x{1:X8}' -f $File, $result)
    }
    $now = [DateTime]::UtcNow
    if ($Certificate.NotBefore.ToUniversalTime() -gt $now -or $Certificate.NotAfter.ToUniversalTime() -lt $now) {
        throw "Test certificate outside its validity period on $File"
    }
    $chain = [Security.Cryptography.X509Certificates.X509Chain]::new()
    try {
        $chain.ChainPolicy.RevocationMode = 'NoCheck'
        [void]$chain.ChainPolicy.ApplicationPolicy.Add([Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.3'))
        if ($chain.Build($Certificate) -or $chain.ChainStatus.Count -ne 1 -or
            $chain.ChainStatus[0].Status -ne 'UntrustedRoot') {
            throw "Unexpected test certificate chain status on $File"
        }
    } finally {
        $chain.Dispose()
    }
}
function Get-MsiProductVersion([string]$File) {
    $installer = $db = $view = $record = $null
    try {
        $installer = New-Object -ComObject WindowsInstaller.Installer
        $db = $installer.OpenDatabase($File, 0)
        $view = $db.OpenView('SELECT `Value` FROM `Property` WHERE `Property`=''ProductVersion''')
        # COM methods can emit null pipeline items alongside the scalar version.
        [void]$view.Execute()
        $record = $view.Fetch()
        if ($null -eq $record) { throw 'MSI has no ProductVersion' }
        return [string]$record.StringData(1)
    } finally {
        try {
            if ($null -ne $view) { [void]$view.Close() }
        } finally {
            foreach ($object in $record,$view,$db,$installer) {
                if ($null -ne $object -and [Runtime.InteropServices.Marshal]::IsComObject($object)) {
                    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($object)
                }
            }
        }
    }
}
foreach ($inputPath in $Path) {
    $file = Get-Item -LiteralPath $inputPath -Force
    if (!$file.Length -or $file.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Invalid file' }
    $sig = Get-AuthenticodeSignature -LiteralPath $file.FullName
    $cert = $sig.SignerCertificate
    if (!$cert -or $sig.SignatureType -ne 'Authenticode') { throw "Missing embedded signature on $($file.Name)" }
    if (($ExpectedSubject -and $cert.Subject -cne $ExpectedSubject) -or
        ($ExpectedIssuer -and $cert.Issuer -cne $ExpectedIssuer) -or
        ($ExpectedThumbprint -and $cert.Thumbprint -ne $ExpectedThumbprint)) { throw "Unexpected certificate on $($file.Name)" }
    $eku = $cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.37' }
    if (!$eku -or '1.3.6.1.5.5.7.3.3' -notin $eku.EnhancedKeyUsages.Value) { throw 'Missing Code Signing EKU' }
    if ($sig.Status -ne 'Valid') {
        if ($Mode -ne 'test' -or !$AllowUntrustedTestRoot -or !$ExpectedThumbprint -or
            $sig.Status -notin @('NotTrusted', 'UnknownError')) {
            throw "Invalid $Mode signature on $($file.Name) ($($sig.Status))"
        }
        Assert-UntrustedTestRoot $file.FullName $cert
        Write-Warning "TEST ONLY: allowing explicitly pinned untrusted test root for $($file.Name)"
    }
    if ($Mode -eq 'release') {
        if (!$sig.TimeStamperCertificate) { throw "Missing timestamp on $($file.Name)" }
        if ($tool) {
            & $tool verify /pa /all /v /tw $file.FullName
            if ($LASTEXITCODE -ne 0) { throw "SignTool verification failed for $($file.Name)" }
        }
    }
    if ($file.Extension -eq '.msi') {
        $expected = if ($MsiVersion) { $MsiVersion } else { $Version }
        $actual = Get-MsiProductVersion $file.FullName
        if ($actual -isnot [string] -or !$actual.Trim() -or $actual.Trim() -cne $expected) {
            throw "MSI ProductVersion mismatch ($actual vs $expected)"
        }
    } elseif ($file.Extension -eq '.exe') {
        $actual = $file.VersionInfo.ProductVersion
        if ($actual -cne $Version -and $actual -cne "$Version.0") { throw "PE ProductVersion mismatch on $($file.Name) ($actual vs $Version)" }
    } else { throw 'Unsupported signed file type' }
    Write-Host "Verified $Mode signature and version on $($file.Name)"
}
