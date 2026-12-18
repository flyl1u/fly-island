param([Parameter(Mandatory)][ValidateSet('collect','replay')][string]$Phase)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:GITHUB_ACTIONS -ne 'true' -or !$env:RUNNER_TEMP) { throw 'Use a disposable GitHub Actions runner' }
$env:CARGO_TARGET_DIR = Join-Path $PWD 'src-tauri/target'
$release = Join-Path $env:CARGO_TARGET_DIR 'release'
$app = Join-Path $release 'fly-island.exe'
$root = Join-Path $env:RUNNER_TEMP 'island'
$raw = Join-Path $root 'raw'
$original = Join-Path $raw 'fly-island.exe'
$hashFile = Join-Path $raw 'pre-sign-hashes.json'
$inner = @('nsis/fly-island.exe','msi/fly-island.exe','nsis/uninstall.exe')
$env:ISLAND_BUNDLE_ROOT = $root
$env:ISLAND_PHASE = $Phase
$overlay = Join-Path $PWD 'src-tauri/tauri.release.conf.json'
$config = @{ bundle = @{ createUpdaterArtifacts = $false; windows = @{} } }
if ($env:MODE -ne 'dry-run') {
    node scripts/release/prepare-release-config.mjs --ci-pubkey-only
    if ($LASTEXITCODE) { throw 'Updater configuration rejected' }
    $loaded = Get-Content -LiteralPath $overlay -Raw | ConvertFrom-Json
    $config.plugins = $loaded.plugins
    $config.version = $loaded.version
}
if ($env:MSI_VERSION) { $config.bundle.windows.wix = @{ version = $env:MSI_VERSION } }
if (!$env:APP_VERSION -or $env:APP_VERSION -cne (Get-Content package.json -Raw | ConvertFrom-Json).version) {
    throw 'App version mismatch'
}
function Get-Digest([string]$File) { (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant() }
function Assert-ExactFiles([string]$Directory, [string[]]$Expected) {
    $files = @(Get-ChildItem -LiteralPath $Directory -Recurse -Force -File)
    if ($files.Count -ne $Expected.Count) { throw "Unexpected file count in $Directory" }
    foreach ($file in $files) {
        $name = $file.FullName.Substring($Directory.Length + 1).Replace('\','/')
        if (!$file.Length -or $name -cnotin $Expected -or $file.Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Unexpected artifact $name"
        }
    }
}
function Assert-Unsigned([string]$File) {
    if ((Get-AuthenticodeSignature -LiteralPath $File).Status -ne 'NotSigned') { throw "Expected unsigned file $File" }
}
$eventsFile = Join-Path $root "$Phase.json"
if (Test-Path -LiteralPath $eventsFile) { throw 'Stale callback log' }
if ($Phase -eq 'collect') {
    New-Item -ItemType Directory -Path $raw | Out-Null
    $config | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $overlay -Encoding utf8NoBOM
    pnpm tauri build --ci --no-bundle --config $overlay
    if ($LASTEXITCODE) { throw 'Tauri build failed' }
    Copy-Item -LiteralPath $app -Destination $original
    $hashes = @{ original = Get-Digest $original }
} else {
    Assert-ExactFiles $raw @('fly-island.exe','pre-sign-hashes.json')
    Assert-ExactFiles (Join-Path $root 'inner-signed') $inner
    $hashes = Get-Content -LiteralPath $hashFile -Raw | ConvertFrom-Json -AsHashtable
    if ($hashes.original -cne (Get-Digest $original)) { throw 'Original EXE changed' }
    [void][IO.Directory]::CreateDirectory($release)
    Copy-Item -LiteralPath $original -Destination $app -Force
}
# Each Tauri invocation patches the raw binary for one format and restores it afterwards.
$config.bundle.windows.signCommand = @{ cmd = 'node'; args = @((Join-Path $PSScriptRoot 'bundle-sign-command.mjs'), '%1') }
$config | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath $overlay -Encoding utf8NoBOM
$env:TEMP = $env:TMP = Join-Path $root 'tmp'
[void][IO.Directory]::CreateDirectory($env:TEMP)
foreach ($format in 'nsis','msi') {
    $env:ISLAND_FORMAT = $format
    if ((Get-Digest $app) -cne $hashes.original) { throw 'Expected the original unpatched EXE' }
    pnpm tauri bundle --ci --config $overlay --bundles $format
    if ($LASTEXITCODE) { throw "Tauri bundle failed for $format" }
    if ((Get-Digest $app) -cne $hashes.original) { throw 'Tauri did not restore the original EXE' }
}
$events = Get-Content -LiteralPath $eventsFile -Raw | ConvertFrom-Json -AsHashtable
if ($events.Count -ne 5 -or $events['nsis/fly-island.exe'] -eq $events['msi/fly-island.exe']) { throw 'Missing or identical bundle callbacks' }
foreach ($name in $inner) {
    if (!$events[$name]) { throw "Missing $Phase callback for $name" }
    if ($Phase -eq 'collect') {
        $path = Join-Path $root "inner-unsigned/$name"
        Assert-Unsigned $path
        if ((Get-Digest $path) -cne $events[$name]) { throw "Collected bytes changed for $name" }
        $hashes[$name] = $events[$name]
    } elseif ($hashes[$name] -cne $events[$name]) { throw "Changed replay input for $name" }
}
if ($Phase -eq 'collect') {
    Assert-ExactFiles (Join-Path $root 'inner-unsigned') $inner
    $hashes | ConvertTo-Json | Set-Content -LiteralPath $hashFile -Encoding utf8NoBOM
    Assert-ExactFiles $raw @('fly-island.exe','pre-sign-hashes.json')
}
$nsis = "fly-island_$($env:APP_VERSION)_x64-setup.exe"
$msis = @("fly-island_$($env:APP_VERSION)_x64_en-US.msi")
if ($env:MSI_VERSION) { $msis += "fly-island_$($env:MSI_VERSION)_x64_en-US.msi" }
$msi = @($msis | Where-Object { Test-Path -LiteralPath (Join-Path $release "bundle/msi/$_") })
if ($msi.Count -ne 1) { throw 'Expected one MSI' }
if (Test-Path -LiteralPath "$app.sig") { throw 'Premature app signature' }
$outer = Join-Path $root 'outer-unsigned'
if ($Phase -eq 'replay') { New-Item -ItemType Directory -Path $outer | Out-Null }
foreach ($relative in "nsis/$nsis","msi/$($msi[0])") {
    $file = Join-Path $release "bundle/$relative"
    $leaf = Split-Path $file -Leaf
    Assert-Unsigned $file
    if ((Test-Path -LiteralPath "$file.sig") -or (Get-Digest $file) -cne $events["outer/$leaf"]) { throw "Unexpected outer bytes for $leaf" }
    if ($Phase -eq 'replay') { Copy-Item -LiteralPath $file -Destination $outer }
}
if ($Phase -eq 'replay') { Assert-ExactFiles $outer @($nsis, $msi[0]) }
