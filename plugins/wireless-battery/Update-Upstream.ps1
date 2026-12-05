param([Parameter(Mandatory)][string]$Destination, [string]$SourceDirectory = '', [string]$Revision = '')
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
if ($Revision -and $Revision -cnotmatch '^[a-f0-9]{40}$') { throw 'Invalid upstream revision.' }
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = [IO.Path]::GetFullPath($Destination)
New-Item -ItemType Directory -Force -Path $root | Out-Null
# A filesystem lock also prevents updates from two host processes racing activation.
$lock = [IO.File]::Open((Join-Path $root 'update.lock'), 'OpenOrCreate', 'ReadWrite', 'None')
$workBase = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd([char]92, [char]47)
$work = Join-Path $workBase ('fly-wireless-' + [Guid]::NewGuid().ToString('N'))
try {
    Get-Command cargo, git -ErrorAction Stop | Out-Null
    New-Item -ItemType Directory -Path $work | Out-Null
    $repo = Join-Path $work 'source'
    if ($SourceDirectory) {
        $source = [IO.Path]::GetFullPath($SourceDirectory)
        $dirty = & git -C $source status --porcelain
        if ($LASTEXITCODE -ne 0 -or $dirty) { throw 'Source must be a clean upstream checkout.' }
        & git clone --local --no-hardlinks $source $repo
    } else {
        & git clone --depth 1 https://github.com/ferloom/Wireless-Device-Battery-Monitor.git $repo
    }
    if ($LASTEXITCODE -ne 0) { throw 'Upstream clone failed.' }
    if ($Revision) {
        $head = (& git -C $repo rev-parse HEAD | Out-String).Trim()
        if ($LASTEXITCODE -ne 0) { throw 'Could not resolve upstream checkout.' }
        if ($head -cne $Revision) {
            & git -C $repo fetch --depth 1 origin $Revision
            if ($LASTEXITCODE -ne 0) { throw 'Could not fetch the selected upstream revision.' }
            & git -C $repo checkout --detach $Revision
            if ($LASTEXITCODE -ne 0) { throw 'Could not check out the selected upstream revision.' }
        }
    }
    $resolvedRevision = (& git -C $repo rev-parse HEAD | Out-String).Trim()
    if ($LASTEXITCODE -ne 0 -or $resolvedRevision -cnotmatch '^[a-f0-9]{40}$') { throw 'Invalid upstream revision.' }
    if ($Revision -and $resolvedRevision -cne $Revision) { throw 'Upstream checkout differs from the selected revision.' }
    $version = Join-Path $root "versions/$resolvedRevision"
    if (-not (Test-Path -LiteralPath $version)) {
        $target = Join-Path $root 'cargo-target'
        & cargo build --release --locked --bin batteryhub-json --manifest-path (Join-Path $repo 'Cargo.toml') --target-dir $target
        if ($LASTEXITCODE -ne 0) { throw 'Upstream reader build failed; existing version retained.' }
        $stage = Join-Path $root "versions/.pending-$resolvedRevision"
        if (Test-Path -LiteralPath $stage) { throw 'A previous interrupted build left a staging directory; remove it while the plugin is disabled.' }
        New-Item -ItemType Directory -Force -Path $stage | Out-Null
        Copy-Item -LiteralPath (Join-Path $target 'release/batteryhub-json.exe') -Destination $stage
        Copy-Item -LiteralPath (Join-Path $repo 'LICENSE'), (Join-Path $repo 'README.md') -Destination $stage
        # Keep the exact corresponding source locally for reproducibility and GPL distribution.
        & git -C $repo archive --format=zip "--output=$stage/source.zip" HEAD
        if ($LASTEXITCODE -ne 0) { throw 'Could not preserve corresponding source.' }
        $hash = (Get-FileHash -LiteralPath (Join-Path $stage 'batteryhub-json.exe') -Algorithm SHA256).Hash.ToLowerInvariant()
        $metadata = @{ repository = 'https://github.com/ferloom/Wireless-Device-Battery-Monitor'; commit = $resolvedRevision; sha256 = $hash }
        [IO.File]::WriteAllText((Join-Path $stage 'upstream.json'), ($metadata | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
        New-Item -ItemType Directory -Force -Path (Join-Path $root 'versions') | Out-Null
        Move-Item -LiteralPath $stage -Destination $version
    }
    $record = Get-Content -LiteralPath (Join-Path $version 'upstream.json') -Raw | ConvertFrom-Json
    $actual = (Get-FileHash -LiteralPath (Join-Path $version 'batteryhub-json.exe') -Algorithm SHA256).Hash
    if ($record.commit -cne $resolvedRevision -or $record.sha256 -ine $actual -or -not (Test-Path -LiteralPath (Join-Path $version 'source.zip'))) { throw 'Incomplete or changed upstream build; existing version retained.' }
    # Atomic pointer switch: no running executable is overwritten, previous versions remain.
    $pointer = Join-Path $root 'active.txt'
    $pending = Join-Path $root 'active.pending'
    [IO.File]::WriteAllText($pending, $resolvedRevision, [Text.UTF8Encoding]::new($false))
    if (Test-Path -LiteralPath $pointer) { [IO.File]::Replace($pending, $pointer, (Join-Path $root 'previous.txt')) }
    else { [IO.File]::Move($pending, $pointer) }
    Write-Output "Activated BatteryHub $resolvedRevision"
} finally {
    $lock.Dispose()
    $resolved = [IO.Path]::GetFullPath($work)
    if ((Split-Path -Parent $resolved) -eq $workBase -and (Split-Path -Leaf $resolved) -match '^fly-wireless-[a-f0-9]{32}$' -and (Test-Path -LiteralPath $resolved)) {
        Remove-Item -LiteralPath $resolved -Recurse -Force
    }
}
