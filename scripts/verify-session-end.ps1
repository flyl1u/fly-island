#requires -Version 5.1
# Simulate Windows ending the session for a fresh test instance, never the installed island.
param(
    [string]$ExecutablePath,
    [switch]$ExpectPanic,
    [switch]$EnableAppLog,
    [ValidateRange(0, 300)][int]$PreparationSeconds = 0,
    [ValidateRange(10, 300)][int]$TimeoutSeconds = 60
)

$ErrorActionPreference = 'Stop'
if ($ExpectPanic -and $EnableAppLog) { throw 'Disable application logging to capture the original panic on stderr.' }

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class SessionEndVerification {
    private delegate bool EnumProc(IntPtr window, IntPtr data);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool EnumWindows(EnumProc callback, IntPtr data);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr window, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetClassName(IntPtr window, StringBuilder name, int capacity);
    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool PostMessage(IntPtr window, uint message, UIntPtr wParam, IntPtr lParam);

    private static bool BelongsTo(IntPtr window, uint pid, bool threadTarget) {
        uint owner;
        if (GetWindowThreadProcessId(window, out owner) == 0 || owner != pid) return false;
        var name = new StringBuilder(256);
        return GetClassName(window, name, name.Capacity) > 0 &&
            name.ToString() == (threadTarget ? "Tao Thread Event Target" : "Tauri Window");
    }

    public static IntPtr[] Windows(uint pid, bool threadTarget) {
        var windows = new List<IntPtr>();
        EnumProc callback = (window, data) => {
            if (BelongsTo(window, pid, threadTarget)) windows.Add(window);
            return true;
        };
        if (!EnumWindows(callback, IntPtr.Zero)) throw new Win32Exception();
        return windows.ToArray();
    }

    public static void Post(IntPtr window, uint pid, bool threadTarget, bool end) {
        // Recheck ownership AND class immediately before each post.
        if (!BelongsTo(window, pid, threadTarget)) throw new InvalidOperationException("Test window identity changed.");
        uint message = end ? 0x0016u : 0x0011u; // WM_ENDSESSION / WM_QUERYENDSESSION
        if (!PostMessage(window, message, end ? new UIntPtr(1u) : UIntPtr.Zero, IntPtr.Zero))
            throw new Win32Exception();
    }
}
'@

if (-not $ExecutablePath) {
    $manifest = Join-Path $PSScriptRoot '../src-tauri/Cargo.toml'
    $metadata = cargo metadata --manifest-path $manifest --no-deps --format-version 1 | ConvertFrom-Json
    if ($LASTEXITCODE -ne 0) { throw 'Cannot resolve the Cargo target directory.' }
    $ExecutablePath = Join-Path $metadata.target_directory 'release/fly-island.exe'
}
$source = (Resolve-Path -LiteralPath $ExecutablePath).Path
$runId = [Guid]::NewGuid().ToString('N')
$identifier = "com.flyisland.app.verification.$runId"
$data = Join-Path ([Environment]::GetFolderPath('ApplicationData')) $identifier
$localData = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) $identifier
$runDir = Join-Path $PSScriptRoot "../src-tauri/target/session-end-verification/$runId"
$profile = Join-Path $runDir 'WebView2'
$diagnostic = Join-Path ([IO.Path]::GetTempPath()) "Fly Island-notification-verification/$runId.json"
foreach ($path in @($data, $localData, $runDir, $diagnostic)) {
    if (Test-Path -LiteralPath $path) { throw "Verification path already exists: $path" }
}
$null = New-Item -ItemType Directory -Path $runDir, $data
$runDir = (Resolve-Path -LiteralPath $runDir).Path
$profile = Join-Path $runDir 'WebView2'
$copy = Join-Path $runDir 'fly-island.exe'
Copy-Item -LiteralPath $source -Destination $copy
$hash = (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash
if ((Get-FileHash -LiteralPath $copy -Algorithm SHA256).Hash -ne $hash) { throw 'Copied executable does not match source.' }
$loader = Join-Path (Split-Path -Parent $source) 'WebView2Loader.dll'
if (Test-Path -LiteralPath $loader) { Copy-Item -LiteralPath $loader -Destination $runDir }
$stderr = Join-Path $runDir 'stderr.txt'
$stdout = Join-Path $runDir 'stdout.txt'
$log = Join-Path $data 'logs/fly-island.log'
$logSettings = Join-Path $data 'app-log.json'
$process = $null
# Reuse the notification verification identity mechanism to isolate both native and WebView data.
$environment = @{
    WEBVIEW2_USER_DATA_FOLDER = $profile
    FLY_ISLAND_VERIFY_NOTIFICATIONS = '1'
    FLY_ISLAND_NOTIFICATION_VERIFICATION_ID = $runId
    FLY_ISLAND_VERIFY_NOTIFICATION_SECONDS = '300'
}
function Start-VerificationInstance {
    # Only this freshly generated verification identifier is ever reused.
    if (Test-Path -LiteralPath $diagnostic) { Remove-Item -LiteralPath $diagnostic }
    [IO.File]::WriteAllText($logSettings, ('{"enabled":' + $EnableAppLog.IsPresent.ToString().ToLowerInvariant() + '}'), [Text.UTF8Encoding]::new($false))
    $previous = @{}
    try {
        foreach ($name in $environment.Keys) {
            $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
            [Environment]::SetEnvironmentVariable($name, $environment[$name], 'Process')
        }
        $script:process = Start-Process -FilePath $copy -WorkingDirectory $runDir -WindowStyle Hidden -RedirectStandardError $stderr -RedirectStandardOutput $stdout -PassThru
        # Keep the original process handle open so ExitCode remains available even after a fast exit.
        $null = $process.Handle
    } finally {
        foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
    }
    Write-Host "Started isolated PID $($process.Id): $runDir"
    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    $ready = $false
    while ([DateTime]::UtcNow -lt $deadline) {
        if ($process.HasExited) { throw "Test process exited before session-end messages: $($process.ExitCode)" }
        if (Test-Path -LiteralPath $diagnostic) {
            try { $report = Get-Content -LiteralPath $diagnostic -Raw -Encoding UTF8 | ConvertFrom-Json } catch { Start-Sleep -Milliseconds 200; continue }
            if ($report.pid -ne $process.Id -or $report.appIdentifier -ne $identifier -or
                $report.nativeAppDataDirectory -ne $data -or $report.userDataFolderOverride -ne $profile) {
                throw 'Test process did not confirm isolated identity and data directories.'
            }
            if ($report.windowVisible -and (Test-Path -LiteralPath $profile)) { $ready = $true; break }
        }
        Start-Sleep -Milliseconds 200
    }
    if (-not $ready) { throw 'Test instance did not become ready.' }
}

function End-VerificationInstance {
    if ($process.HasExited) { throw 'Test process exited before session-end messages.' }
    $windows = @([SessionEndVerification]::Windows([uint32]$process.Id, $false))
    if ($windows.Count -eq 0) { throw 'No Tauri Window belongs to the isolated test process.' }
    # The actual WM_ENDSESSION handler in both tao 0.35 and 0.37 is on the
    # hidden thread-event-target window, not the visible Tauri window.
    $targets = @([SessionEndVerification]::Windows([uint32]$process.Id, $true))
    if ($targets.Count -ne 1) { throw 'Expected one Tao Thread Event Target in the isolated test process.' }
    foreach ($window in $windows) {
        if ($process.HasExited) { throw 'Test process exited during WM_QUERYENDSESSION.' }
        [SessionEndVerification]::Post($window, [uint32]$process.Id, $false, $false)
    }
    [SessionEndVerification]::Post($targets[0], [uint32]$process.Id, $true, $false)
    foreach ($window in $windows) {
        if ($process.HasExited) { break }
        [SessionEndVerification]::Post($window, [uint32]$process.Id, $false, $true)
    }
    if (-not $process.HasExited) {
        [SessionEndVerification]::Post($targets[0], [uint32]$process.Id, $true, $true)
    }
    if (-not $process.WaitForExit($TimeoutSeconds * 1000)) { throw 'Test process did not exit after WM_ENDSESSION.' }
    $process.WaitForExit()
    return @{ windowsQueried = $windows.Count; threadEventTarget = $targets[0].ToInt64() }
}

function Get-LogEnabled {
    return (Get-Content -LiteralPath $logSettings -Raw -Encoding UTF8 | ConvertFrom-Json).enabled
}

try {
    Start-VerificationInstance
    # A new WebView profile applies first-launch defaults, which currently turn logging on.
    # Warm that same isolated profile once, then disable before starting a new process:
    # disabling it in a running process does not undo its stderr redirection.
    if (-not $EnableAppLog -and (Get-LogEnabled)) {
        Write-Host 'First-launch defaults enabled logging; warming the isolated profile before raw stderr capture.'
        Start-Sleep -Seconds 5
        $null = End-VerificationInstance
        $process.Dispose()
        $process = $null
        foreach ($path in @($stderr, $stdout, $log)) {
            if (Test-Path -LiteralPath $path) {
                Move-Item -LiteralPath $path -Destination (Join-Path $runDir ('warmup-' + (Split-Path -Leaf $path)))
            }
        }
        Start-VerificationInstance
    }
    if ((Get-LogEnabled) -ne $EnableAppLog.IsPresent) { throw 'Application logging is not in the requested state.' }
    # Allow setup and startup work to settle; optionally open the clipboard window before exiting.
    Write-Host "Ready; session end in $($PreparationSeconds + 2) seconds."
    Start-Sleep -Seconds ($PreparationSeconds + 2)
    $sent = End-VerificationInstance
    $raw = [IO.File]::ReadAllText($stderr)
    $appLogExists = Test-Path -LiteralPath $log
    $appLog = if ($appLogExists) { [IO.File]::ReadAllText($log) } else { '' }
    $shutdownRecords = @($appLog -split '\r?\n' | Where-Object { $_ -match '\[window\] shutdown_complete' })
    $bounds = Join-Path $data 'clipboard-window.json'
    $result = [ordered]@{
        pid = $process.Id; runId = $runId; executableSha256 = $hash; nativeAppData = $data
        windowsQueried = $sent.windowsQueried; threadEventTarget = $sent.threadEventTarget
        exitCode = $process.ExitCode; stderr = $stderr
        destroyedPanic = $raw.Contains('cannot move state from Destroyed')
        stderrPanic = $raw -match 'panicked at'
        appLogEnabled = $EnableAppLog.IsPresent; appLogExists = $appLogExists
        appLogPanic = $appLog -match 'reason=panic'; clipboardBoundsSaved = (Test-Path -LiteralPath $bounds)
        shutdownRecords = $shutdownRecords.Count; shutdown = $shutdownRecords
    }
    if ($appLogExists) { Copy-Item -LiteralPath $log -Destination (Join-Path $runDir 'fly-island.log') }
    if (Test-Path -LiteralPath $bounds) { Copy-Item -LiteralPath $bounds -Destination $runDir }
    $result | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runDir 'verification.json') -Encoding UTF8
    $result | ConvertTo-Json
    if ($ExpectPanic) {
        if (-not $result.destroyedPanic) { throw 'The expected regression was not reproduced.' }
    } elseif ($result.exitCode -ne 0 -or $result.stderrPanic -or $result.destroyedPanic -or $result.appLogPanic -or
        ($EnableAppLog -and (-not $appLogExists -or $result.shutdownRecords -ne 1 -or
            $shutdownRecords[0] -notmatch 'plugin_host=stopped'))) {
        throw 'Session-end regression check failed. See verification.json and stderr.txt.'
    }
} finally {
    # A timeout or setup failure can only dispose of the process this script started.
    if ($process -and -not $process.HasExited) { $process.Kill(); $process.WaitForExit() }
    if ($process) { $process.Dispose() }
}
