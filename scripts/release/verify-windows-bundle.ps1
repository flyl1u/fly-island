# Both disposable and SignPath runs must check the exact payloads that the installers write.
param(
    [Parameter(Mandatory)][ValidateSet('release','test','ephemeral')][string]$Mode,
    [Parameter(Mandatory)][string]$ExpectedThumbprint,
    [hashtable]$Hashes = @{}
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or !$env:RUNNER_TEMP) { throw 'Use a disposable GitHub Actions runner' }
$root = Join-Path $env:RUNNER_TEMP island
$inner = Join-Path $root 'inner-signed'
$outer = Join-Path $root 'outer-signed'
$setup = Join-Path $outer "fly-island_$($env:APP_VERSION)_x64-setup.exe"
$versions = @($env:APP_VERSION,$env:MSI_VERSION) | Where-Object { $_ }
$msis = @($versions | ForEach-Object { Join-Path $outer "fly-island_$($_)_x64_en-US.msi" } | Where-Object { Test-Path -LiteralPath $_ })
if ($msis.Count -ne 1 -or @(Get-ChildItem $outer -Recurse -Force).Count -ne 2 -or
    @(Get-ChildItem $inner -File -Recurse -Force).Count -ne 3) { throw 'Unexpected signed artifact set' }
$msi = $msis[0]
$verify = @{ Mode = $Mode; ExpectedThumbprint = $ExpectedThumbprint; AllowUntrustedTestRoot = ($Mode -eq 'test') }
& (Join-Path $PSScriptRoot 'verify-authenticode.ps1') @verify -Path @($setup,$msi)
function Get-Digest([string]$File) { (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant() }
foreach ($file in $setup,$msi) { $Hashes[(Split-Path $file -Leaf)] = Get-Digest $file }
foreach ($name in 'nsis/fly-island.exe','msi/fly-island.exe','nsis/uninstall.exe') {
  $Hashes[$name] = Get-Digest (Join-Path $inner $name)
}
$nsisDir = Join-Path $root 'installed-nsis'
$msiDir = Join-Path $root 'extracted-msi'
$nsisInstall = Start-Process -FilePath $setup -ArgumentList "/S /D=$nsisDir" -Wait -PassThru -WindowStyle Hidden
if ($nsisInstall.ExitCode) { throw 'NSIS silent install failed' }
$msiInstall = Start-Process -FilePath msiexec.exe -ArgumentList ('/a "{0}" /qn /norestart TARGETDIR="{1}"' -f $msi,$msiDir) -Wait -PassThru -WindowStyle Hidden
if ($msiInstall.ExitCode) { throw 'MSI administrative extraction failed' }
$msiApps = @(Get-ChildItem -LiteralPath $msiDir -Recurse -File -Filter 'fly-island.exe')
if ($msiApps.Count -ne 1) { throw 'Expected one MSI payload' }
$installed = @{
  'nsis/fly-island.exe' = Join-Path $nsisDir 'fly-island.exe'
  'nsis/uninstall.exe' = Join-Path $nsisDir 'uninstall.exe'
  'msi/fly-island.exe' = $msiApps[0].FullName
}
foreach ($name in $installed.Keys) {
  $file = $installed[$name]
  & (Join-Path $PSScriptRoot 'verify-authenticode.ps1') @verify -Path $file
  if ((Get-Digest $file) -cne $Hashes[$name]) { throw "Installed bytes differ for $name" }
}
foreach ($file in $setup,$msi) {
  if ((Get-Digest $file) -cne $Hashes[(Split-Path $file -Leaf)]) { throw 'Outer file changed' }
}
