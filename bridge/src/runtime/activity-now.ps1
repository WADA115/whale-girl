$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$OutputEncoding = [Console]::OutputEncoding
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class WhaleForeground {
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
    [StructLayout(LayoutKind.Sequential)]
    public struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }
    public static uint LastInputTick() {
        LASTINPUTINFO info = new LASTINPUTINFO();
        info.cbSize = (uint)Marshal.SizeOf(info);
        return GetLastInputInfo(ref info) ? info.dwTime : 0;
    }
}
"@
$h = [WhaleForeground]::GetForegroundWindow()
$title = New-Object System.Text.StringBuilder 512
[void][WhaleForeground]::GetWindowText($h, $title, $title.Capacity)
[uint32]$procId = 0
[void][WhaleForeground]::GetWindowThreadProcessId($h, [ref]$procId)
$process = ''
if ($procId -gt 0) {
    try { $process = (Get-Process -Id $procId -ErrorAction Stop).ProcessName } catch { }
}
$last = [WhaleForeground]::LastInputTick()
$idle = 0
if ($last -gt 0) {
    $idle = [math]::Max(0, [int](([Environment]::TickCount - [int]$last) / 1000))
}
[pscustomobject]@{
    title = [string]$title.ToString()
    process = [string]$process
    idleSeconds = [int]$idle
    at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
} | ConvertTo-Json -Compress
