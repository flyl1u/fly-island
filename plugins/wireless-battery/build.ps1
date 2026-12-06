param([string]$OutputDirectory = '', [string]$SourceDirectory = '', [switch]$UpdateUpstream,
      [string]$TargetDirectory = '', [switch]$StageOnly)
$ErrorActionPreference = 'Stop'
if (-not $OutputDirectory) { $OutputDirectory = Join-Path $PSScriptRoot '../../artifacts/plugins/wireless-battery' }
$output = [IO.Path]::GetFullPath($OutputDirectory)
New-Item -ItemType Directory -Force -Path $output | Out-Null
$cache = Join-Path $PSScriptRoot 'target/upstream'
Write-Host '[wireless-battery 1/4] Preparing BatteryHub reader...'
$releaseRecord = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'upstream-release.json') -Raw | ConvertFrom-Json
$revision = $releaseRecord.commit
if ($revision -cnotmatch '^[a-f0-9]{40}$') { throw 'Invalid recorded upstream revision.' }
$backend = Join-Path $cache "versions/$revision"
if ($UpdateUpstream -or $SourceDirectory -or -not (Test-Path -LiteralPath $backend)) {
    Write-Host 'Fetching/building upstream. First compilation can take several minutes.'
    & (Join-Path $PSScriptRoot 'Update-Upstream.ps1') -Destination $cache -SourceDirectory $SourceDirectory -Revision $revision
    if ($LASTEXITCODE -ne 0) { throw 'Upstream preparation failed.' }
} else {
    Write-Host 'Reusing the recorded upstream build.'
}
$record = Get-Content -LiteralPath (Join-Path $backend 'upstream.json') -Raw | ConvertFrom-Json
$actual = (Get-FileHash -LiteralPath (Join-Path $backend 'batteryhub-json.exe') -Algorithm SHA256).Hash
if ($record.commit -cne $revision -or $record.sha256 -ine $actual) { throw 'Cached reader integrity check failed. Rebuild with -UpdateUpstream.' }
Write-Host '[wireless-battery 2/4] Building the Fly Island plugin...'
if (-not $TargetDirectory) { $TargetDirectory = Join-Path $PSScriptRoot 'target' }
& cargo build --locked --release --manifest-path (Join-Path $PSScriptRoot 'Cargo.toml') --target-dir $TargetDirectory
if ($LASTEXITCODE -ne 0) { throw 'Plugin build failed.' }
Write-Host '[wireless-battery 3/4] Staging reader, plugin and corresponding source...'
Copy-Item -LiteralPath (Join-Path $TargetDirectory 'release/wireless-battery.exe'), (Join-Path $PSScriptRoot 'fly-island-plugin.json'), (Join-Path $PSScriptRoot 'README.md'), (Join-Path $PSScriptRoot 'THIRD_PARTY_NOTICES.md'), (Join-Path $PSScriptRoot 'LICENSE') -Destination $output -Force
Copy-Item -LiteralPath (Join-Path $backend 'upstream.json') -Destination $output -Force
# Remove loose readers so packages use only the pinned embedded reader.
$legacyReader = Join-Path $output 'batteryhub-json.exe'
if (Test-Path -LiteralPath $legacyReader -PathType Leaf) { Remove-Item -LiteralPath $legacyReader -Force }
Copy-Item -LiteralPath (Join-Path $backend 'source.zip') -Destination (Join-Path $output 'batteryhub-source.zip') -Force
Copy-Item -LiteralPath (Join-Path $backend 'LICENSE') -Destination (Join-Path $output 'BATTERYHUB-LICENSE') -Force
# Include our adapter and SDK sources alongside the upstream corresponding source.
$sourceStage = Join-Path $PSScriptRoot 'target/standalone-source'
$sourceStage = [IO.Path]::GetFullPath($sourceStage)
$sourceParent = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'target'))
if ((Split-Path -Parent $sourceStage) -ne $sourceParent) { throw 'Unsafe source staging path.' }
if (Test-Path -LiteralPath $sourceStage) {
    if ((Get-Item -LiteralPath $sourceStage -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Source staging must not be a reparse point.' }
    # Recreate the source snapshot so removed runtime modules cannot leak into a new release.
    Remove-Item -LiteralPath $sourceStage -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $sourceStage | Out-Null
$adapterSource = Join-Path $sourceStage 'wireless-battery'
New-Item -ItemType Directory -Force -Path $adapterSource | Out-Null
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'src') -Destination $adapterSource -Recurse -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '../sdk') -Destination $sourceStage -Recurse -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'Cargo.toml'), (Join-Path $PSScriptRoot 'build.rs'), (Join-Path $PSScriptRoot 'Update-Upstream.ps1'), (Join-Path $PSScriptRoot 'build.ps1'), (Join-Path $PSScriptRoot 'LICENSE'), (Join-Path $PSScriptRoot 'fly-island-plugin.json'), (Join-Path $PSScriptRoot 'README.md'), (Join-Path $PSScriptRoot 'THIRD_PARTY_NOTICES.md') -Destination $adapterSource -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'upstream-release.json') -Destination $adapterSource -Force
Copy-Item -LiteralPath (Join-Path $PSScriptRoot '../Cargo.lock') -Destination $sourceStage -Force
[IO.File]::WriteAllText((Join-Path $sourceStage 'Cargo.toml'), "[workspace]`nmembers = [`"wireless-battery`", `"sdk`"]`nresolver = `"2`"`n", [Text.UTF8Encoding]::new($false))
# Prune packages outside the standalone workspace while retaining the resolved versions.
& cargo metadata --offline --format-version 1 --filter-platform x86_64-pc-windows-msvc --manifest-path (Join-Path $sourceStage 'Cargo.toml') | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not prepare the standalone Cargo.lock.' }
Compress-Archive -Path "$sourceStage/*" -DestinationPath (Join-Path $output 'plugin-source.zip') -Force
if ($StageOnly) { return }
Write-Host '[wireless-battery 4/4] Creating ZIP...'
Compress-Archive -Path "$output/*" -DestinationPath "$output.zip" -Force
Write-Output "Local plugin directory: $output"
Write-Output "Plugin package: $output.zip"
