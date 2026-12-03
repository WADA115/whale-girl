// 桌宠交互模式借鉴 WhaleIsle（ChisaAlter, MIT）：https://github.com/ChisaAlter/WhaleIsle/blob/main/docs/features/desktop-live2d-pet.md
using System;
using System.Collections;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;

/// <summary>
/// 位置记忆（多显示器）：按显示器设备名存相对 rcWork 的偏移，
/// 启动/切 companion 时恢复并 clamp 进工作区；显示器缺席时停主屏默认位，
/// 每 1.5s 轮询，显示器回来即归位；拖动结束与每 10s 脏检查落盘。
/// </summary>
[DisallowMultipleComponent]
public class WhalePetPlace : MonoBehaviour
{
    [Serializable]
    public class Slot
    {
        public string monitor;
        public int x;
        public int y;
    }

    [Serializable]
    public class PlaceFile
    {
        public List<Slot> slots = new List<Slot>();
    }

    [StructLayout(LayoutKind.Sequential)]
    struct RECT { public int left, top, right, bottom; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct MONITORINFOEX
    {
        public int cbSize;
        public RECT rcMonitor;
        public RECT rcWork;
        public int flags;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string device;
    }

    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr hdc, IntPtr clip, MonitorEnumProc proc, IntPtr data);
    delegate bool MonitorEnumProc(IntPtr hMonitor, IntPtr hdc, ref RECT rect, IntPtr data);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr hMonitor, ref MONITORINFOEX info);

    class Monitor
    {
        public string device;
        public RECT work;
    }

    static readonly List<Monitor> monitors = new List<Monitor>();
    static bool monitorsLoaded;

    PlaceFile file = new PlaceFile();
    string awaitingMonitor;
    float nextSaveCheck;
    WhalePetWindow.RECT lastSavedRect;
    bool lastSavedValid;

    void Start()
    {
        Load();
        if (WhalePetForm.IsCompanion) ApplySavedPosition();
        StartCoroutine(MonitorPoll());
        nextSaveCheck = Time.unscaledTime + 10f;
    }

    void Update()
    {
        if (!WhalePetForm.IsCompanion) return;
        if (Time.unscaledTime >= nextSaveCheck)
        {
            nextSaveCheck = Time.unscaledTime + 10f;
            if (WindowMoved()) SaveNow();
        }
    }

    static bool EnumMonitorCallback(IntPtr hMonitor, IntPtr hdc, ref RECT rect, IntPtr data)
    {
        var info = new MONITORINFOEX();
        info.cbSize = Marshal.SizeOf(typeof(MONITORINFOEX));
        if (GetMonitorInfo(hMonitor, ref info))
            monitors.Add(new Monitor { device = info.device ?? "", work = info.rcWork });
        return true;
    }

    static void LoadMonitors()
    {
        monitorsLoaded = true;
        monitors.Clear();
        try
        {
            EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, EnumMonitorCallback, IntPtr.Zero);
        }
        catch { /* 枚举失败则退化为主屏 */ }
    }

    Monitor MonitorOfWindow()
    {
        if (!monitorsLoaded) LoadMonitors();
        if (!WhalePetWindow.TryGetWindowRect(out var rect)) return monitors.Count > 0 ? monitors[0] : null;
        var cx = (rect.Left + rect.Right) / 2;
        var cy = (rect.Top + rect.Bottom) / 2;
        foreach (var monitor in monitors)
            if (cx >= monitor.work.left && cx < monitor.work.right && cy >= monitor.work.top && cy < monitor.work.bottom)
                return monitor;
        return monitors.Count > 0 ? monitors[0] : null;
    }

    /// <summary>当前窗口所在显示器的工作区（贴边吸附用）。</summary>
    public static bool TryGetWindowWorkArea(out WhalePetWindow.RECT work)
    {
        work = default;
        if (!monitorsLoaded) LoadMonitors();
        if (!WhalePetWindow.TryGetWindowRect(out var rect)) return false;
        var cx = (rect.Left + rect.Right) / 2;
        var cy = (rect.Top + rect.Bottom) / 2;
        foreach (var monitor in monitors)
        {
            if (cx >= monitor.work.left && cx < monitor.work.right && cy >= monitor.work.top && cy < monitor.work.bottom)
            {
                work.Left = monitor.work.left;
                work.Right = monitor.work.right;
                work.Top = monitor.work.top;
                work.Bottom = monitor.work.bottom;
                return true;
            }
        }
        if (monitors.Count > 0)
        {
            work.Left = monitors[0].work.left;
            work.Right = monitors[0].work.right;
            work.Top = monitors[0].work.top;
            work.Bottom = monitors[0].work.bottom;
            return true;
        }
        return false;
    }

    void Load()
    {
        var json = PlayerPrefs.GetString("pet.place.json", "");
        if (string.IsNullOrEmpty(json)) return;
        try
        {
            var parsed = JsonUtility.FromJson<PlaceFile>(json);
            if (parsed != null && parsed.slots != null) file = parsed;
        }
        catch { /* 损坏则用默认位 */ }
    }

    void Persist()
    {
        try
        {
            PlayerPrefs.SetString("pet.place.json", JsonUtility.ToJson(file));
            PlayerPrefs.Save();
        }
        catch { /* best-effort */ }
    }

    public void SaveNow()
    {
        if (!WhalePetForm.IsCompanion) return;
        if (!WhalePetWindow.TryGetWindowRect(out var rect)) return;
        var monitor = MonitorOfWindow();
        if (monitor == null) return;
        var slot = file.slots.Find(s => s.monitor == monitor.device);
        if (slot == null)
        {
            slot = new Slot { monitor = monitor.device };
            file.slots.Add(slot);
        }
        slot.x = rect.Left - monitor.work.left;
        slot.y = rect.Top - monitor.work.top;
        Persist();
        lastSavedRect = rect;
        lastSavedValid = true;
        awaitingMonitor = null;
        Debug.Log("WHALE_PET_PLACE_SAVE " + monitor.device + " " + slot.x + "," + slot.y);
    }

    bool WindowMoved()
    {
        if (!WhalePetWindow.TryGetWindowRect(out var rect)) return false;
        if (!lastSavedValid)
        {
            lastSavedRect = rect;
            lastSavedValid = true;
            return false;
        }
        return Mathf.Abs(rect.Left - lastSavedRect.Left) > 4 || Mathf.Abs(rect.Top - lastSavedRect.Top) > 4;
    }

    public void ApplySavedPosition()
    {
        if (!monitorsLoaded) LoadMonitors();
        if (!WhalePetWindow.TryGetWindowRect(out var current)) return;
        var width = Mathf.Max(100, current.Right - current.Left);
        var height = Mathf.Max(100, current.Bottom - current.Top);
        var monitor = MonitorOfWindow();
        var slot = monitor != null ? file.slots.Find(s => s.monitor == monitor.device) : null;
        int x, y;
        if (slot != null)
        {
            x = Mathf.Clamp(monitor.work.left + slot.x, monitor.work.left, Mathf.Max(monitor.work.left, monitor.work.right - width));
            y = Mathf.Clamp(monitor.work.top + slot.y, monitor.work.top, Mathf.Max(monitor.work.top, monitor.work.bottom - height));
            awaitingMonitor = null;
        }
        else
        {
            // 当前显示器没有记忆：若有某台显示器缺席（记忆属于它），先待命，等它回来归位。
            awaitingMonitor = MissingMonitorDevice();
            var fallback = monitors.Count > 0 ? monitors[0] : monitor;
            if (fallback == null) return;
            x = Mathf.Max(fallback.work.left, fallback.work.right - width - 60);
            y = Mathf.Max(fallback.work.top, fallback.work.top + 60);
        }
        WhalePetWindow.MoveWindow(x, y);
        WhalePetWindow.TryGetWindowRect(out var after);
        lastSavedRect = after;
        lastSavedValid = true;
        Debug.Log("WHALE_PET_PLACE_APPLY " + x + "," + y + (slot != null ? " saved" : " default"));
    }

    string MissingMonitorDevice()
    {
        foreach (var slot in file.slots)
        {
            if (string.IsNullOrEmpty(slot.monitor)) continue;
            var present = monitors.Exists(m => m.device == slot.monitor);
            if (!present) return slot.monitor;
        }
        return null;
    }

    IEnumerator MonitorPoll()
    {
        while (true)
        {
            yield return new WaitForSecondsRealtime(1.5f);
            if (!WhalePetForm.IsCompanion) continue;
            if (string.IsNullOrEmpty(awaitingMonitor)) continue;
            LoadMonitors();
            var monitor = monitors.Find(m => m.device == awaitingMonitor);
            if (monitor == null) continue;
            var slot = file.slots.Find(s => s.monitor == monitor.device);
            if (slot == null) { awaitingMonitor = null; continue; }
            if (!WhalePetWindow.TryGetWindowRect(out var rect)) continue;
            var width = Mathf.Max(100, rect.Right - rect.Left);
            var height = Mathf.Max(100, rect.Bottom - rect.Top);
            var x = Mathf.Clamp(monitor.work.left + slot.x, monitor.work.left, Mathf.Max(monitor.work.left, monitor.work.right - width));
            var y = Mathf.Clamp(monitor.work.top + slot.y, monitor.work.top, Mathf.Max(monitor.work.top, monitor.work.bottom - height));
            WhalePetWindow.MoveWindow(x, y);
            awaitingMonitor = null;
            Debug.Log("WHALE_PET_PLACE_RESTORED " + monitor.device);
        }
    }
}
