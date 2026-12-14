param(
  [Parameter(Mandatory=$true)][string]$Action,
  [string]$Payload = '{}'
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$p = $Payload | ConvertFrom-Json

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class WinUi {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr insertAfter, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int cmd);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  public static string Title(IntPtr h) { var sb = new StringBuilder(512); GetWindowText(h, sb, 512); return sb.ToString(); }
  public static List<IntPtr> Windows() {
    var list = new List<IntPtr>();
    EnumWindows((h, l) => { if (IsWindowVisible(h)) list.Add(h); return true; }, IntPtr.Zero);
    return list;
  }
}
'@
[void][WinUi]::SetProcessDPIAware()

function Focus-Window([IntPtr]$Hwnd) {
  if ($Hwnd -eq [IntPtr]::Zero) { throw 'window handle is empty' }
  [void][WinUi]::ShowWindow($Hwnd, 9)
  [WinUi]::keybd_event(0x12, 0, 0, [UIntPtr]::Zero)
  [WinUi]::keybd_event(0x12, 0, 2, [UIntPtr]::Zero)
  $topmost = [IntPtr](-1)
  $notTopmost = [IntPtr](-2)
  $flags = [uint32](0x0001 -bor 0x0002 -bor 0x0004)
  [void][WinUi]::SetWindowPos($Hwnd, $topmost, 0, 0, 0, 0, $flags)
  [void][WinUi]::BringWindowToTop($Hwnd)
  [void][WinUi]::SetForegroundWindow($Hwnd)
  Start-Sleep -Milliseconds 80
  [void][WinUi]::SetForegroundWindow($Hwnd)
  [void][WinUi]::SetWindowPos($Hwnd, $notTopmost, 0, 0, 0, 0, $flags)
  Start-Sleep -Milliseconds 220
}
function Get-WinInfo([IntPtr]$Hwnd) {
  $r = New-Object WinUi+RECT
  [void][WinUi]::GetWindowRect($Hwnd, [ref]$r)
  $procId = [uint32]0
  [void][WinUi]::GetWindowThreadProcessId($Hwnd, [ref]$procId)
  $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
  [pscustomobject]@{
    hwnd = $Hwnd.ToInt64(); title = [WinUi]::Title($Hwnd); pid = [int]$procId
    process = if ($proc) { $proc.ProcessName } else { '' }
    x = $r.Left; y = $r.Top; w = ($r.Right - $r.Left); h = ($r.Bottom - $r.Top)
  }
}
$vkMap = @{
  'CTRL'=0x11; 'SHIFT'=0x10; 'ALT'=0x12; 'ENTER'=0x0D; 'ESC'=0x1B; 'TAB'=0x09; 'SPACE'=0x20
  'HOME'=0x24; 'END'=0x23; 'UP'=0x26; 'DOWN'=0x28; 'LEFT'=0x25; 'RIGHT'=0x27
  'PAGEUP'=0x21; 'PAGEDOWN'=0x22; 'BACKSPACE'=0x08
}
function Send-KeyToken([string]$Token) {
  $parts = $Token.ToUpper().Split('+')
  $codes = @()
  foreach ($part in $parts) {
    if ($vkMap.ContainsKey($part)) { $codes += [byte]$vkMap[$part] }
    elseif ($part.Length -eq 1) { $codes += [byte][char]$part }
    else { throw "unknown key token: $Token" }
  }
  foreach ($c in $codes) { [WinUi]::keybd_event($c, 0, 0, [UIntPtr]::Zero) }
  Start-Sleep -Milliseconds 40
  [array]::Reverse($codes)
  foreach ($c in $codes) { [WinUi]::keybd_event($c, 0, 2, [UIntPtr]::Zero) }
  Start-Sleep -Milliseconds 50
}

switch ($Action) {
  'windows' {
    $out = @()
    foreach ($h in [WinUi]::Windows()) {
      $t = [WinUi]::Title($h)
      if ($t) { $out += Get-WinInfo $h }
    }
    $out | ConvertTo-Json -Compress -Depth 4
  }
  'focus' {
    $h = [IntPtr][long]$p.hwnd
    Focus-Window $h
    Get-WinInfo $h | ConvertTo-Json -Compress
  }
  'close' {
    $h = [IntPtr][long]$p.hwnd
    [void][WinUi]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero)
    '{"ok":true}'
  }
  'click' {
    $h = [IntPtr][long]$p.hwnd
    Focus-Window $h
    $r = New-Object WinUi+RECT
    [void][WinUi]::GetWindowRect($h, [ref]$r)
    $x = [int]$r.Left + [int]$p.x
    $y = [int]$r.Top + [int]$p.y
    [void][WinUi]::SetCursorPos($x, $y)
    Start-Sleep -Milliseconds 120
    $count = if ($p.double) { 2 } else { 1 }
    for ($i = 0; $i -lt $count; $i++) {
      [WinUi]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 60
      [WinUi]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 90
    }
    '{"ok":true}'
  }
  'wheel' {
    $h = [IntPtr][long]$p.hwnd
    Focus-Window $h
    $r = New-Object WinUi+RECT
    [void][WinUi]::GetWindowRect($h, [ref]$r)
    [void][WinUi]::SetCursorPos([int]$r.Left + [int]$p.x, [int]$r.Top + [int]$p.y)
    Start-Sleep -Milliseconds 100
    $times = if ($p.times) { [int]$p.times } else { 1 }
    $signedDelta = [int]$p.delta
    $delta = [BitConverter]::ToUInt32([BitConverter]::GetBytes($signedDelta), 0)
    for ($i = 0; $i -lt $times; $i++) {
      [WinUi]::mouse_event(0x0800, 0, 0, $delta, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 100
    }
    '{"ok":true}'
  }
  'keys' {
    $h = [IntPtr][long]$p.hwnd
    $fg = [WinUi]::GetForegroundWindow()
    $fgPid = [uint32]0
    $hPid = [uint32]0
    [void][WinUi]::GetWindowThreadProcessId($fg, [ref]$fgPid)
    [void][WinUi]::GetWindowThreadProcessId($h, [ref]$hPid)
    if ($fg -ne $h -and $fgPid -ne $hPid) { Focus-Window $h }
    foreach ($token in ([string]$p.keys).Split(',')) {
      $t = $token.Trim()
      if (-not $t) { continue }
      if ($t -match '^([A-Za-z]+)\*(\d+)$') {
        $n = [int]$Matches[2]
        for ($i = 0; $i -lt $n; $i++) { Send-KeyToken $Matches[1] }
      } else { Send-KeyToken $t }
    }
    '{"ok":true}'
  }
  'shot' {
    $h = [IntPtr][long]$p.hwnd
    Focus-Window $h
    $r = New-Object WinUi+RECT
    [void][WinUi]::GetWindowRect($h, [ref]$r)
    $w = $r.Right - $r.Left; $hh = $r.Bottom - $r.Top
    $bmp = New-Object System.Drawing.Bitmap $w, $hh
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($r.Left, $r.Top, 0, 0, (New-Object System.Drawing.Size $w, $hh))
    $g.Dispose()
    $bmp.Save([string]$p.path, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    '{"ok":true,"w":' + $w + ',"h":' + $hh + '}'
  }
  'ocr' {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]
    $null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType=WindowsRuntime]
    $null = [Windows.Storage.StorageFile, Windows.Storage, ContentType=WindowsRuntime]
    $asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    function Await($WinRtTask, $ResultType) {
      $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
      $netTask = $asTask.Invoke($null, @($WinRtTask))
      $netTask.Wait(-1) | Out-Null
      $netTask.Result
    }
    $full = (Resolve-Path ([string]$p.path)).Path
    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($full)) ([Windows.Storage.StorageFile])
    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $engine) { throw 'Windows OCR engine unavailable' }
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $words = @()
    foreach ($line in $result.Lines) {
      foreach ($w in $line.Words) {
        $rr = $w.BoundingRect
        $words += [pscustomobject]@{ text = $w.Text; x = [int]$rr.X; y = [int]$rr.Y; w = [int]$rr.Width; h = [int]$rr.Height }
      }
    }
    ConvertTo-Json -InputObject @($words) -Compress -Depth 4
  }
  'clipboard' {
    $text = Get-Clipboard -Raw -Format Text -ErrorAction SilentlyContinue
    if ($null -eq $text) { $text = '' }
    ConvertTo-Json -InputObject ([string]$text) -Compress
  }
  'clearclip' {
    Set-Clipboard -Value ' '
    '{"ok":true}'
  }
  'copy' {
    $h = [IntPtr][long]$p.hwnd
    Focus-Window $h
    Send-KeyToken 'CTRL+A'
    Start-Sleep -Milliseconds 150
    Send-KeyToken 'CTRL+C'
    Start-Sleep -Milliseconds 450
    $text = Get-Clipboard -Raw -Format Text -ErrorAction SilentlyContinue
    if ([string]::IsNullOrWhiteSpace([string]$text)) {
      Focus-Window $h
      Send-KeyToken 'CTRL+C'
      Start-Sleep -Milliseconds 450
      $text = Get-Clipboard -Raw -Format Text -ErrorAction SilentlyContinue
    }
    if ($null -eq $text) { $text = '' }
    ConvertTo-Json -InputObject ([string]$text) -Compress
  }
  'launch' {
    $exe = [string]$p.path
    Start-Process -FilePath $exe
    '{"ok":true}'
  }
  default { throw "unknown action: $Action" }
}
