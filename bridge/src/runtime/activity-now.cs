// activity-now.cs - 前台窗口/空闲探测（无控制台子系统 winexe）。
// 替代 activity-now.ps1：不再每 30 秒起 powershell + csc 编译，杜绝黑框闪烁。
// 编译: %WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe /nologo /target:winexe /out:activity-now.exe activity-now.cs
// 输出: 一行 JSON {"title":...,"process":...,"idleSeconds":...,"at":...} 到 stdout。
using System;
using System.Text;
using System.Runtime.InteropServices;
using System.Diagnostics;

public static class ActivityNow
{
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);
    [StructLayout(LayoutKind.Sequential)]
    struct LASTINPUTINFO { public uint cbSize; public uint dwTime; }

    static string JsonEscape(string s)
    {
        if (s == null) return "";
        var sb = new StringBuilder(s.Length + 8);
        foreach (char ch in s)
        {
            switch (ch)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (ch < 0x20) sb.Append(' ');
                    else sb.Append(ch);
                    break;
            }
        }
        return sb.ToString();
    }

    public static int Main()
    {
        try
        {
            IntPtr h = GetForegroundWindow();
            var title = new StringBuilder(512);
            GetWindowText(h, title, title.Capacity);
            uint procId = 0;
            GetWindowThreadProcessId(h, out procId);
            string process = "";
            if (procId > 0)
            {
                try { process = Process.GetProcessById((int)procId).ProcessName; }
                catch { }
            }
            var info = new LASTINPUTINFO();
            info.cbSize = (uint)Marshal.SizeOf(info);
            uint last = GetLastInputInfo(ref info) ? info.dwTime : 0;
            int idle = last > 0 ? Math.Max(0, (int)(Environment.TickCount - (int)last) / 1000) : 0;
            long at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            string json = "{\"title\":\"" + JsonEscape(title.ToString()) + "\",\"process\":\"" + JsonEscape(process) + "\",\"idleSeconds\":" + idle + ",\"at\":" + at + "}";
            var bytes = new UTF8Encoding(false).GetBytes(json + "\n");
            using (var stdout = Console.OpenStandardOutput())
            {
                stdout.Write(bytes, 0, bytes.Length);
                stdout.Flush();
            }
            return 0;
        }
        catch
        {
            return 1;
        }
    }
}
