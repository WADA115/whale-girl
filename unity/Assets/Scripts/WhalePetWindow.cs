// 桌宠交互模式借鉴 WhaleIsle（ChisaAlter, MIT）：https://github.com/ChisaAlter/WhaleIsle/blob/main/docs/features/desktop-live2d-pet.md
using System;
using System.Collections;
using System.Runtime.InteropServices;
using UnityEngine;

/// <summary>
/// 窗口工程：分层透明窗（WS_EX_LAYERED / TOOLWINDOW / TRANSPARENT）、置顶、
/// PerMonitorV2 DPI、悬停激活（穿透态下 GetCursorPos 轮询，300ms 去抖）。
/// </summary>
[DisallowMultipleComponent]
public class WhalePetWindow : MonoBehaviour
{
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct MARGINS { public int Left; public int Right; public int Top; public int Bottom; }

    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr FindWindow(string className, string windowName);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")] static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int index);
    [DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")] static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int index, IntPtr value);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT point);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vKey);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hWnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("dwmapi.dll")] static extern int DwmExtendFrameIntoClientArea(IntPtr hWnd, ref MARGINS margins);

    const int GWL_STYLE = -16;
    const int GWL_EXSTYLE = -20;
    const long WS_POPUP = 0x80000000L;
    const long WS_VISIBLE = 0x10000000L;
    const long WS_CLIPSIBLINGS = 0x04000000L;
    const long WS_CLIPCHILDREN = 0x02000000L;
    const long WS_THICKFRAME = 0x00040000L;
    const long WS_MAXIMIZEBOX = 0x00010000L;
    const long COMPANION_STYLE = WS_POPUP | WS_VISIBLE | WS_CLIPCHILDREN | WS_CLIPSIBLINGS;
    const long WS_EX_LAYERED = 0x00080000L;
    const long WS_EX_TOOLWINDOW = 0x00000080L;
    const long WS_EX_TRANSPARENT = 0x00000020L;
    const long WS_EX_NOACTIVATE = 0x08000000L;
    const uint SWP_NOSIZE = 0x0001, SWP_NOMOVE = 0x0002, SWP_NOZORDER = 0x0004, SWP_NOACTIVATE = 0x0010, SWP_FRAMECHANGED = 0x0020;

    static IntPtr hwnd = IntPtr.Zero;
    static bool companionStyle, clickThroughStyle, topmostStyle;
    static bool transparentApplied;
    static bool styleCaptured;
    static long originalStyle;
    bool pollRunning;

    public static IntPtr Hwnd
    {
        get
        {
            if (hwnd == IntPtr.Zero)
            {
                try
                {
                    // 用进程主窗口句柄（比按标题 FindWindow 可靠：不受窗口标题变化影响）。
                    // 编辑器里不折腾（这些样式只对打包后的玩家窗口有意义）。
                    hwnd = Application.isEditor ? IntPtr.Zero : System.Diagnostics.Process.GetCurrentProcess().MainWindowHandle;
                    if (hwnd == IntPtr.Zero) hwnd = FindWindow(null, "WhaleGirl"); // 兜底
                }
                catch { hwnd = FindWindow(null, "WhaleGirl"); }
            }
            return hwnd;
        }
    }

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSplashScreen)]
    static void InitDpi()
    {
        // PER_MONITOR_AWARE_V2 = -4。实测这个调用是承重的：去掉后 SetResolution 在 cockpit
        // 不再真正改窗口尺寸（manifest 声明了 PMv2，但 Unity 2022 的引导期不认）。
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { /* best-effort */ }
    }

    void Awake()
    {
        Application.runInBackground = true;
    }

    public static void SetCompanion(bool on)
    {
        companionStyle = on;
        ApplyStyle();
    }

    public static void SetClickThrough(bool on)
    {
        clickThroughStyle = on;
        PlayerPrefs.SetInt("pet.clickThrough", on ? 1 : 0);
        PlayerPrefs.Save();
        ApplyStyle();
    }

    public static void SetTopmost(bool on)
    {
        topmostStyle = on;
        ApplyStyle();
    }

    /// <summary>仅运行时关掉穿透（切驾驶舱用），不覆盖用户偏好。</summary>
    public static void ForceClickThroughOff()
    {
        clickThroughStyle = false;
        ApplyStyle();
    }

    static void ApplyStyle()
    {
        var h = Hwnd;
        if (h == IntPtr.Zero) return;
        var ex = GetWindowLongPtr(h, GWL_EXSTYLE).ToInt64();
        long next = ex | WS_EX_LAYERED; // 两种形态都保持分层，DWM 按 alpha 合成
        bool frameChanged = false;
        if (companionStyle)
        {
            next |= WS_EX_TOOLWINDOW;   // 不进 Alt+Tab / 任务栏
            next |= WS_EX_NOACTIVATE;   // 点击不抢键盘焦点（Calm Technology）
            if (!styleCaptured)
            {
                originalStyle = GetWindowLongPtr(h, GWL_STYLE).ToInt64();
                styleCaptured = true;
            }
            // companion 无边框：精确设成 WS_POPUP 系（不留最小化框/系统菜单残边），配 SWP_FRAMECHANGED 生效
            if (GetWindowLongPtr(h, GWL_STYLE).ToInt64() != COMPANION_STYLE)
            {
                SetWindowLongPtr(h, GWL_STYLE, new IntPtr(COMPANION_STYLE));
                frameChanged = true;
            }
        }
        else
        {
            next &= ~(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE);
            // cockpit 恢复普通可缩放/可最大化窗口（SetResolution 复合放大已根治，拖边不会再失控）
            if (styleCaptured && GetWindowLongPtr(h, GWL_STYLE).ToInt64() != originalStyle)
            {
                SetWindowLongPtr(h, GWL_STYLE, new IntPtr(originalStyle));
                frameChanged = true;
            }
        }
        if (clickThroughStyle) { next |= WS_EX_TRANSPARENT; transparentApplied = true; }
        else { next &= ~WS_EX_TRANSPARENT; transparentApplied = false; }
        if (next != ex) SetWindowLongPtr(h, GWL_EXSTYLE, new IntPtr(next));
        // DWM 玻璃扩展（透明窗关键一步，flip model 已关时可用）：
        // companion 把 frame 扩展到整个客户区 → DXGI 表面的 alpha=0 像素透出桌面；
        // cockpit 恢复普通窗口（margins 0）。
        var margins = companionStyle ? new MARGINS { Left = -1, Right = -1, Top = -1, Bottom = -1 } : new MARGINS();
        DwmExtendFrameIntoClientArea(h, ref margins);
        // 置顶受 UiAlwaysTop 兼容；NOACTIVATE：宠物永远不抢键盘焦点（Calm Technology）。
        var flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
        if (frameChanged) flags |= SWP_FRAMECHANGED;
        SetWindowPos(h, topmostStyle ? new IntPtr(-1) : new IntPtr(-2), 0, 0, 0, 0, flags);
    }

    public static void MoveWindow(int x, int y)
    {
        var h = Hwnd;
        if (h != IntPtr.Zero) SetWindowPos(h, IntPtr.Zero, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
    }

    /// <summary>显式设置窗口外框尺寸（Unity SetResolution 在 DPI/边框下不可靠）。</summary>
    public static void SetWindowSize(int w, int h)
    {
        var hw = Hwnd;
        if (hw != IntPtr.Zero) SetWindowPos(hw, IntPtr.Zero, 0, 0, w, h, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
    }

    /// <summary>当前窗口所在显示器的 DPI 缩放（96dpi=1）。失败回退 1。</summary>
    public static float WindowDpiScale()
    {
        try
        {
            var h = Hwnd;
            if (h == IntPtr.Zero) return 1f;
            var dpi = GetDpiForWindow(h);
            return dpi >= 96 ? dpi / 96f : 1f;
        }
        catch { return 1f; }
    }

    /// <summary>窗口是否被最小化（Win+D「显示桌面」会把无边框桌宠也最小化成一条）。</summary>
    public static bool IsMinimized()
    {
        var h = Hwnd;
        return h != IntPtr.Zero && IsIconic(h);
    }

    /// <summary>从最小化恢复并重新显示（随后 PinWindowPhysical 会把尺寸拉回）。</summary>
    public static void RestoreFromMinimized()
    {
        var h = Hwnd;
        if (h == IntPtr.Zero) return;
        if (IsIconic(h)) ShowWindow(h, 9); // SW_RESTORE
        ShowWindow(h, 5);                  // SW_SHOW
    }

    /// <summary>窗口物理尺寸是否接近目标（±tol）。</summary>
    public static bool SizeNear(int w, int h, int tol)
    {
        if (!TryGetWindowRect(out var rect)) return true; // 拿不到就别反复改，防误伤
        return Mathf.Abs((rect.Right - rect.Left) - w) <= tol && Mathf.Abs((rect.Bottom - rect.Top) - h) <= tol;
    }

    /// <summary>
    /// 把窗口物理尺寸钉到 w×h：Unity 会把外部 SetWindowPos 的尺寸按 (96/dpi) 重缩放，
    /// 所以请求值按 DPI 反补偿放大，Unity 缩放后正好落回 w×h 物理像素。
    /// </summary>
    public static void PinWindowPhysical(int w, int h)
    {
        if (SizeNear(w, h, 8)) return;
        var s = WindowDpiScale();
        SetWindowSize(Mathf.RoundToInt(w * s), Mathf.RoundToInt(h * s));
    }

    /// <summary>companion 样式是否还在（别的脚本可能在启动期改回去）。不含 TRANSPARENT（悬停会动态翻转）。</summary>
    public static bool CompanionStyleOk()
    {
        var h = Hwnd;
        if (h == IntPtr.Zero) return false;
        var style = GetWindowLongPtr(h, GWL_STYLE).ToInt64();
        var ex = GetWindowLongPtr(h, GWL_EXSTYLE).ToInt64();
        var needEx = WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
        return style == COMPANION_STYLE && (ex & needEx) == needEx;
    }

    public static bool TryGetWindowRect(out RECT rect)
    {
        rect = default;
        var h = Hwnd;
        return h != IntPtr.Zero && GetWindowRect(h, out rect);
    }

    public static bool TryGetCursor(out POINT point)
    {
        point = default;
        return GetCursorPos(out point);
    }

    /// <summary>全局按键状态：宠物窗口不抢焦点收不到键盘，热键靠它 + 光标悬停判断。</summary>
    public static bool KeyHeld(int vKey)
    {
        return (GetAsyncKeyState(vKey) & 0x8000) != 0;
    }

    public static bool CursorInWindow
    {
        get
        {
            if (!TryGetWindowRect(out var rect)) return false;
            if (!TryGetCursor(out var point)) return false;
            return point.X >= rect.Left && point.X < rect.Right && point.Y >= rect.Top && point.Y < rect.Bottom;
        }
    }

    /// <summary>穿透态下启动悬停激活轮询（~30Hz GetCursorPos，不依赖事件转发）。</summary>
    public void StartHoverPolling()
    {
        if (pollRunning) return;
        pollRunning = true;
        StartCoroutine(HoverLoop());
    }

    IEnumerator HoverLoop()
    {
        var outside = 0;
        while (true)
        {
            yield return new WaitForSecondsRealtime(0.033f);
            if (!companionStyle || !clickThroughStyle) { outside = 0; continue; }
            if (WhalePetForm.Instance != null && WhalePetForm.Instance.Dragging) { outside = 0; continue; }
            var h = Hwnd;
            if (h == IntPtr.Zero) continue;
            if (CursorInWindow)
            {
                outside = 0;
                if (transparentApplied)
                {
                    var ex = GetWindowLongPtr(h, GWL_EXSTYLE).ToInt64();
                    SetWindowLongPtr(h, GWL_EXSTYLE, new IntPtr(ex & ~WS_EX_TRANSPARENT));
                    transparentApplied = false;
                }
            }
            else
            {
                outside++;
                if (outside >= 9 && !transparentApplied) // ~300ms 去抖，避免划过的抖动
                {
                    var ex = GetWindowLongPtr(h, GWL_EXSTYLE).ToInt64();
                    SetWindowLongPtr(h, GWL_EXSTYLE, new IntPtr(ex | WS_EX_TRANSPARENT));
                    transparentApplied = true;
                }
            }
        }
    }
}
