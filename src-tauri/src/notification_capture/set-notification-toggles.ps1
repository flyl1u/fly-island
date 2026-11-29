param([string]$AppName, [int]$Banner = -1, [int]$Sound = -1, [int]$Enabled = -1)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class NsWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static IntPtr Find(string[] titles){ IntPtr f=IntPtr.Zero; EnumWindows((h,l)=>{ if(!IsWindowVisible(h))return true; var t=new StringBuilder(256); GetWindowText(h,t,256); foreach(var s in titles){ if(t.ToString()==s){f=h;return false;} } return true; },IntPtr.Zero); return f; }
  public static void Close(IntPtr h){ PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); }
}
"@
function Set-Toggle($el, [int]$want) {
  $tg = $el.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern)
  $cur = $tg.Current.ToggleState
  $target = if ($want -eq 1) { [System.Windows.Automation.ToggleState]::On } else { [System.Windows.Automation.ToggleState]::Off }
  if ($cur -ne $target) { $tg.Toggle(); Start-Sleep -Milliseconds 300 }
  return $tg.Current.ToggleState
}
Start-Process "ms-settings:notifications"
Start-Sleep -Milliseconds 2800
$h = [NsWin]::Find(@("设置","Settings"))
if ($h -eq [IntPtr]::Zero) { Write-Output "ERR no-settings-window"; exit 1 }
$s = [System.Windows.Automation.AutomationElement]::FromHandle($h)
$cond = New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $AppName)
$rows = $s.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cond)
$opened = $false
foreach ($e in $rows) { try { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); $opened = $true; break } catch {} }
if (-not $opened) {
  # Fallback: the Settings row may use a slightly different display name; match loosely.
  $all0 = $s.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  foreach ($e in $all0) {
    $n = $e.Current.Name
    if (-not $n) { continue }
    if ($n -like "*$AppName*" -or $AppName -like "*$n*") {
      try { $e.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); $opened = $true; break } catch {}
    }
  }
}
if (-not $opened) { [NsWin]::Close($h); Write-Output "ERR app-not-found"; exit 1 }
Start-Sleep -Milliseconds 1600
$bannerNames = @("显示通知横幅","Show notification banners")
$soundNames = @("当通知到达时播放声音","Play a sound when a notification arrives")
$masterNames = @("通知","Notifications")
$all = $s.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
$done = @()
foreach ($e in $all) {
  $n = $e.Current.Name
  try { $e.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern) | Out-Null } catch { continue }
  if ($Banner -ge 0 -and $bannerNames -contains $n) { $r = Set-Toggle $e $Banner; $done += "banner=$r" }
  if ($Sound -ge 0 -and $soundNames -contains $n) { $r = Set-Toggle $e $Sound; $done += "sound=$r" }
  if ($Enabled -ge 0 -and $masterNames -contains $n) { $r = Set-Toggle $e $Enabled; $done += "enabled=$r" }
}
Start-Sleep -Milliseconds 300
[NsWin]::Close($h)
Write-Output ("OK " + ($done -join " "))