using System.Diagnostics;
using System.IO;
using UnityEngine;

/// <summary>Windows 托盘助手：最小化后隐藏窗口，托盘双击恢复。</summary>
public static class WhaleTray
{
    static bool started;

    public static void Start()
    {
        if (started) return;
        var script = Path.Combine(Application.streamingAssetsPath, "tray.ps1");
        if (!File.Exists(script)) return;
        try
        {
            var args = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"" + script +
                       "\" -ParentPid " + Process.GetCurrentProcess().Id;
            var info = new ProcessStartInfo("powershell.exe", args)
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden
            };
            Process.Start(info);
            started = true;
            UnityEngine.Debug.Log("WHALE_TRAY started");
        }
        catch (System.Exception error)
        {
            UnityEngine.Debug.Log("WHALE_TRAY failed " + error.Message);
        }
    }
}
