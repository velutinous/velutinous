# Runs on real Windows: does each command reach another window, and is everything else refused?
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$script:failed = 0
function Check($name, $ok, $detail) { if ($ok) { Write-Host "ok    $name" } else { Write-Host "FAIL  $name  $detail"; $script:failed++ } }

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System.Runtime.InteropServices;
public static class Real { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h); }
'@
[void][Real]::SetProcessDPIAware()
$log = Join-Path $env:TEMP 'sleight-out.txt'
$app = Start-Process powershell -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',"`"$root\windows\sleight.ps1`"",'-Quiet' -RedirectStandardOutput $log -PassThru -WindowStyle Hidden
for ($i = 0; $i -lt 100 -and -not ((Get-Content $log -Raw -ErrorAction SilentlyContinue) -match 'http\S+#(\w+)'); $i++) { Start-Sleep -Milliseconds 200 }
$address = (Get-Content $log -Raw).Trim(); $base, $token = $address -split '/#'
Check 'starts and gives an address' ($token.Length -eq 48) $address

function Code { & curl.exe -s -o NUL -w '%{http_code}' --path-as-is @args }
function Send($body, $with = $token) { & curl.exe -s -w '|%{http_code}' -H "X-Sleight: $with" --data-binary $body "$base/do" }
Check 'serves the page' ((Code "$base/") -eq '200')
Check 'serves the tracker' ((Code "$base/tracker/hand_landmarker.task") -eq '200')
Check 'sends the page policy' (((& curl.exe -s -D - -o NUL "$base/") -join ' ') -match "connect-src 'self'")
Check 'refuses files outside the page' ((Code "$base/../windows/Sleight.cs") -eq '404')
Check 'refuses encoded paths outside the page' ((Code "$base/..%2fwindows%2fsleight.ps1") -eq '404')
Check 'refuses another site''s address' ((Code -H 'Host: example.org' "$base/") -eq '403')
Check 'refuses another site''s page' ((Code -H 'Origin: https://example.org' "$base/") -eq '403')
Check 'refuses a missing token' ((Code -X POST -d 'down' "$base/do") -eq '403')
Check 'refuses a wrong token' ((Send 'down' ('0' * 48)) -match '403$')
foreach ($bad in 'key delete', 'run calc', 'move 2 0', 'move 0.5', 'scroll 99999', 'volume x', 'move NaN 0') { Check "refuses '$bad'" ((Send $bad) -match '400$') (Send $bad) }

# A window that counts what reaches it.
$form = New-Object Windows.Forms.Form
$form.FormBorderStyle = 'None'; $form.StartPosition = 'Manual'; $form.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $form.TopMost = $true; $form.KeyPreview = $true
$seen = New-Object Collections.ArrayList
$form.Add_MouseDown({ [void]$seen.Add("down $($_.X) $($_.Y)") }); $form.Add_MouseUp({ [void]$seen.Add("up $($_.X) $($_.Y)") })
$form.Add_MouseWheel({ [void]$seen.Add("wheel $($_.Delta) $([Windows.Forms.Control]::ModifierKeys)") }); $form.Add_KeyDown({ [void]$seen.Add("key $($_.KeyCode)") })
function Wait($ms) { $w = [Diagnostics.Stopwatch]::StartNew(); while ($w.ElapsedMilliseconds -lt $ms) { [Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 10 } }
function Near($p, $x, $y) { [Math]::Abs($p.X - $x) -le 1 -and [Math]::Abs($p.Y - $y) -le 1 }
$form.Show(); [void][Real]::SetForegroundWindow($form.Handle); $form.Activate(); Wait 500
$w = $form.Width; $h = $form.Height

foreach ($at in @(0.5, 0.5), @(0, 0), @(1, 1), @(0.123, 0.877)) {
  [void](Send ("move {0:F5} {1:F5}" -f $at[0], $at[1])); Wait 50; $p = [Windows.Forms.Cursor]::Position
  Check "moves to $($at -join ', ')" (Near $p ([Math]::Round($at[0] * ($w - 1))) ([Math]::Round($at[1] * ($h - 1)))) "$p on ${w}x$h"
}
[void](Send "move 0.30000 0.30000"); [void](Send 'down'); [void](Send "move 0.60000 0.50000"); [void](Send 'up'); Wait 200
Check 'drags from one place to another' ($seen.Count -eq 2 -and $seen[0] -like 'down*' -and $seen[1] -like 'up*' -and $seen[0].Substring(5) -ne $seen[1].Substring(3)) ($seen -join '; ')
$seen.Clear(); [void](Send 'scroll -120'); [void](Send 'zoom 1'); Wait 200
Check 'scrolls' ($seen -contains 'wheel -120 None') ($seen -join '; ')
Check 'zooms with Ctrl held, then lets Ctrl go' (($seen -contains 'wheel 120 Control') -and [Windows.Forms.Control]::ModifierKeys -eq 'None') ($seen -join '; ')
$seen.Clear(); foreach ($k in 'left', 'right', 'black') { [void](Send "key $k") }; Wait 200
Check 'presses the slide keys' (($seen -join ' ') -eq 'key Left key Right key B') ($seen -join '; ')
$seen.Clear(); [void](Send 'volume 2'); [void](Send 'key play'); Wait 200
Check 'presses the volume and play keys' (($seen -join ' ') -match 'VolumeUp.*VolumeUp.*MediaPlayPause') ($seen -join '; ')
$seen.Clear(); [void](Send 'down'); Wait 1200
Check 'lets go by itself if the page goes quiet' ($seen.Count -eq 2 -and $seen[1] -like 'up*') ($seen -join '; ')
[void](Send 'move 0.50000 0.50000'); [void][Real]::SetCursorPos(40, 40); $r = Send 'move 0.90000 0.90000'; $p = [Windows.Forms.Cursor]::Position
Check 'gives way to the real mouse' ($r -eq 'mouse|200' -and (Near $p 40 40)) "$r $p"
Wait 1400; $r = Send 'move 0.50000 0.50000'
Check 'takes over again afterwards' ($r -eq 'ok|200') $r
$form.Close(); Stop-Process $app -Force

# The real start file: does it open its window, and stop when that window closes?
$bat = Start-Process cmd -ArgumentList '/c', "`"`"$root\Start sleight.bat`"`"" -PassThru -WindowStyle Hidden
$edge = $null
for ($i = 0; $i -lt 120 -and -not $edge; $i++) { Start-Sleep -Milliseconds 250; $edge = Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" | Where-Object { $_.CommandLine -match '--app=http://127\.0\.0\.1:47811/#\w{48}' -and $_.CommandLine -notmatch '--type=' } | Select-Object -First 1 }
Check 'the start file opens the window' ($null -ne $edge)
Check 'the page is up on its usual port' ((Code 'http://127.0.0.1:47811/') -eq '200')
Start-Sleep 3
if ($edge) { Stop-Process -Id $edge.ProcessId -Force }
Check 'closing the window stops everything' ($bat.WaitForExit(10000))
if ($script:failed) { Write-Host "$script:failed failed"; exit 1 }
Write-Host 'All passed'
