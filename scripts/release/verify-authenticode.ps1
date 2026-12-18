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
        if ($Mode -ne 'test' -or !$AllowUntrustedTestRoot -or !$ExpectedThumbprint -or $sig.Status -ne 'NotTrusted') {
            throw "Invalid $Mode signature on $($file.Name) ($($sig.Status))"
        }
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
