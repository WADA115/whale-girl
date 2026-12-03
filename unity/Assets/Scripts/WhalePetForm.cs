// 桌宠交互模式借鉴 WhaleIsle（ChisaAlter, MIT）：https://github.com/ChisaAlter/WhaleIsle/blob/main/docs/features/desktop-live2d-pet.md
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using Live2D.Cubism.Core;

/// <summary>
/// 单窗口双形态：companion（宠物小窗 460x460，默认启动）/ cockpit（驾驶舱面板）。
/// 场景文件不动，全部在运行时用代码配置。
/// </summary>
[DisallowMultipleComponent]
public class WhalePetForm : MonoBehaviour
{
    public static WhalePetForm Instance { get; private set; }
    public static bool IsCompanion => Instance != null && Instance.form == Form.Companion;
    /// <summary>companion 下相机直渲后缓冲（透明背景），不经 RawImage；cockpit 恢复 RT 管线。</summary>
    public static bool DirectRender { get; private set; }
    public bool Dragging { get; private set; }

    enum Form { Companion, Cockpit }
    Form form = Form.Cockpit;
    bool appliedOnce;
    bool camFitted;
    Vector3 lastBoundsSize = Vector3.zero;
    float nextRefitAt;
    float nextSweepAt;
    float nextStyleCheckAt;
    int frameAppliedAt = -1;
    int companionTargetW = 480;   // 窗口贴合模型后的目标物理宽（模型加载前用默认）
    int companionTargetH = 516;

    GameObject petCanvasGo;
    RawImage petModelImage;
    readonly List<GameObject> hiddenRoots = new List<GameObject>();

    Camera cam;
    Vector3 camPos0;
    float ortho0;
    Color camBg0;
    CameraClearFlags clearFlags0;
    bool camHdr0;

    bool dragArmed;
    WhalePetWindow.POINT dragStartCursor;
    WhalePetWindow.RECT dragStartRect;
    Vector2 smoothPos;      // 弹簧滞后目标位（世界坐标）
    Vector2 dragVel;        // 松手惯性速度
    bool momentum;
    bool smoothValid;
    bool f11Prev;
    bool f12Prev;
    bool f9Prev;

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.BeforeSplashScreen)]
    static void SingleInstanceGuard()
    {
        // 命名 Mutex：同一会话只允许一个桌宠实例（曾经出现过双鲸鱼）。
        var mutex = new System.Threading.Mutex(true, "WhaleGirlPet.v1", out bool createdNew);
        if (!createdNew) Application.Quit(1);
    }

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Bootstrap()
    {
        var go = new GameObject("WhalePet");
        go.AddComponent<WhalePetWindow>();
        go.AddComponent<WhaleBubble>();
        go.AddComponent<WhalePetForm>();
        go.AddComponent<WhalePetEvents>();
        go.AddComponent<WhalePetPlace>();
        go.AddComponent<WhalePetVoice>();
    }

    void Awake()
    {
        Instance = this;
        CreatePetCanvas();
        cam = Camera.main;
        if (cam != null)
        {
            camPos0 = cam.transform.position;
            ortho0 = cam.orthographicSize;
            camBg0 = cam.backgroundColor;
            clearFlags0 = cam.clearFlags;
            camHdr0 = cam.allowHDR;
        }
    }

    void Start()
    {
        WhaleIdleMotion.OnDoubleClick += HandleDoubleClick;
        ApplyCompanion(true);
        if (PlayerPrefs.GetInt("pet.clickThrough", 0) == 1)
            GetComponent<WhalePetWindow>().StartHoverPolling();
        StartCoroutine(SettleGuard());
    }

    void OnDestroy()
    {
        WhaleIdleMotion.OnDoubleClick -= HandleDoubleClick;
    }

    IEnumerator SettleGuard()
    {
        // BringToFront（0.5s）和别的脚本的 SetResolution 都可能在首帧后挪窗/改尺寸，
        // 1.2s / 3.2s 两次兜底，保证启动期一次到位、无闪影。
        yield return new WaitForSecondsRealtime(1.2f);
        if (form == Form.Companion) ApplyCompanion(true);
        yield return new WaitForSecondsRealtime(2f);
        if (form == Form.Companion) ApplyCompanion(true);
    }

    void LateUpdate()
    {
        // 所有脚本的 Start 全部跑完、首帧渲染前最后一次强制形态，
        // 防止 WhaleBridge.Start 的 SetResolution(1180x720) 抢先造成闪窗。
        if (form == Form.Companion && Time.frameCount <= 3 && frameAppliedAt != Time.frameCount)
        {
            frameAppliedAt = Time.frameCount;
            ApplyCompanion(true);
        }
    }

    void Update()
    {
        if (form == Form.Companion)
        {
            if (Time.unscaledTime >= nextSweepAt) { nextSweepAt = Time.unscaledTime + 1f; SweepHidePanels(); }
            if (Time.unscaledTime >= nextRefitAt) { nextRefitAt = Time.unscaledTime + 2f; RefitIfNeeded(); }
            // 启动期别的脚本（WhaleBridge 等）会改窗口样式/尺寸：周期强制回 companion 规格。
            // 尺寸兜底：PinWindowPhysical 有 SizeNear 命中检查，稳定态不重复动窗口。
            if (Time.unscaledTime >= nextStyleCheckAt)
            {
                nextStyleCheckAt = Time.unscaledTime + 1f;
                if (!WhalePetWindow.CompanionStyleOk()) WhalePetWindow.SetCompanion(true);
                if (WhalePetWindow.IsMinimized()) WhalePetWindow.RestoreFromMinimized();
                WhalePetWindow.PinWindowPhysical(companionTargetW, companionTargetH);
            }
            UpdateDrag();
            // 热键：宠物窗口 WS_EX_NOACTIVATE 拿不到键盘焦点，Input.GetKeyDown 永远不触发；
            // 用 GetAsyncKeyState + 光标悬停在宠物上判断（不抢全局键盘、不误伤其他程序）。
            var f11Down = WhalePetWindow.KeyHeld(0x7A);
            var f12Down = WhalePetWindow.KeyHeld(0x7B);
            var f9Down = WhalePetWindow.KeyHeld(0x78);
            var f12Fired = (f12Down && !f12Prev && WhalePetWindow.CursorInWindow) || Input.GetKeyDown(KeyCode.F12);
            var f11Fired = (f11Down && !f11Prev && WhalePetWindow.CursorInWindow) || Input.GetKeyDown(KeyCode.F11);
            var f9Fired = (f9Down && !f9Prev && WhalePetWindow.CursorInWindow) || Input.GetKeyDown(KeyCode.F9);
            f11Prev = f11Down;
            f12Prev = f12Down;
            f9Prev = f9Down;
            // cockpit 形态下 F12 归视频通话（WhaleNativeUi），只在 companion 拦截。
            if (f12Fired) ApplyCockpit();
            // 彻底安静开关：不弹气泡、不发声（表情保留）；气泡给一句本地反馈。
            if (f11Fired) RequestQuietToggle();
            // 穿透开关入口：开了悬停激活/移开穿透（不挡桌面操作）。
            if (f9Fired) RequestClickThroughToggle();
        }
    }

    void HandleDoubleClick()
    {
        if (WhaleBubble.PointerOverBubble) return; // 双击气泡是点掉气泡，不切形态
        // 双击不再切形态（用户明确要求）：给爱心雨庆祝反馈。面板用托盘「面板切换」或悬停 F12。
        var idle = FindObjectOfType<WhaleIdleMotion>();
        if (idle != null) idle.DoubleClickCelebrate();
    }

    public void ToggleForm()
    {
        if (form == Form.Companion) ApplyCockpit();
        else ApplyCompanion(true);
    }

    // ---- 托盘/设置面板命令入口（经 core command 事件，不依赖窗口焦点）----

    public void RequestCockpit()
    {
        ToggleForm(); // 托盘命令语义 = 双向切换（面板⇄宠物）
    }

    public void RequestQuietToggle()
    {
        WhalePetEvents.ToggleQuiet();
        var b = GetComponent<WhaleBubble>();
        if (b != null) b.Show(WhalePetEvents.Quiet ? "安静了，不打扰你。" : "在听，说吧。", false);
        var v = GetComponent<WhalePetVoice>();
        if (WhalePetEvents.Quiet && v != null) v.Stop();
    }

    public void RequestClickThroughToggle()
    {
        var on = PlayerPrefs.GetInt("pet.clickThrough", 0) == 1;
        WhalePetWindow.SetClickThrough(!on);
        var b = GetComponent<WhaleBubble>();
        if (b != null) b.Show(on ? "好了，我让你。" : "穿透开了，鼠标放我身上才能摸。", false);
    }

    public void SetClickThrough(bool on)
    {
        WhalePetWindow.SetClickThrough(on);
    }

    // ---------- 形态 ----------

    public void ApplyCompanion(bool force = false)
    {
        if (!force && form == Form.Companion && appliedOnce) return;
        form = Form.Companion;
        appliedOnce = true;
        // 窗口贴合模型尺寸（模型加载后由 RefitNow 算出宽高比），Pin 按 DPI 反补偿稳定落位
        WhalePetWindow.PinWindowPhysical(companionTargetW, companionTargetH);
        Application.targetFrameRate = 30;
        QualitySettings.masterTextureLimit = 1; // 460px 窗口用半分辨率纹理（内存优化，肉眼无差）
        // 透明背景的正确姿势：相机直渲后缓冲（clear alpha=0），RawImage 铺屏层隐藏——
        // 否则 RT→RawImage 的叠加会污染后缓冲 alpha，出现黑底。
        DirectRender = true;
        petCanvasGo.SetActive(false);
        if (cam != null) cam.targetTexture = null;
        SweepHidePanels();
        ConfigureCameraCompanion();
        WhalePetWindow.SetCompanion(true);
        // 陪伴形态永远置顶（桌宠的意义）；驾驶舱尊重 UiAlwaysTop。
        WhalePetWindow.SetTopmost(true);
        WhalePetWindow.SetClickThrough(PlayerPrefs.GetInt("pet.clickThrough", 0) == 1);
        SetBubbleVisible(true);
        var place = GetComponent<WhalePetPlace>();
        if (place != null && !Dragging) place.ApplySavedPosition();
        Debug.Log("WHALE_PET_FORM companion");
    }

    public void ApplyCockpit()
    {
        if (form == Form.Cockpit && appliedOnce) return;
        form = Form.Cockpit;
        appliedOnce = true;
        DirectRender = false;
        var s = WhalePetWindow.WindowDpiScale();
        var w = Mathf.Clamp(PlayerPrefs.GetInt("ui.screenW", 1180), 900, 1300);
        var h = Mathf.Clamp(PlayerPrefs.GetInt("ui.screenH", 720), 560, 800);
        var wPhys = Mathf.RoundToInt(w * s);
        var hPhys = Mathf.RoundToInt(h * s);
        // 面板开在当前显示器并收进工作区：不再跳到别的屏幕/桌面中心。
        var x = PlayerPrefs.GetInt("ui.winX", 80);
        var y = PlayerPrefs.GetInt("ui.winY", 80);
        if (WhalePetPlace.TryGetWindowWorkArea(out var work))
        {
            var workW = Mathf.Max(320, work.Right - work.Left);
            var workH = Mathf.Max(240, work.Bottom - work.Top);
            wPhys = Mathf.Min(wPhys, workW);
            hPhys = Mathf.Min(hPhys, workH);
            if (x < work.Left || x + wPhys > work.Right || y < work.Top || y + hPhys > work.Bottom)
            {
                // 记忆位不在当前显示器（或放不下）：贴着宠物当前位置展开
                if (WhalePetWindow.TryGetWindowRect(out var pet))
                {
                    x = Mathf.Clamp(pet.Left, work.Left, work.Right - wPhys);
                    y = Mathf.Clamp(pet.Top, work.Top, work.Bottom - hPhys);
                }
                else
                {
                    x = Mathf.Max(work.Left, (work.Left + work.Right - wPhys) / 2);
                    y = Mathf.Max(work.Top, (work.Top + work.Bottom - hPhys) / 2);
                }
            }
        }
        // 尺寸走补偿直设（SetResolution 在高 DPI 下不可靠/会复合放大）：
        // Unity 会把请求按 (96/dpi) 缩放一次，所以请求 wPhys×s 才落回 wPhys 物理像素。
        WhalePetWindow.SetWindowSize(Mathf.RoundToInt(wPhys * s), Mathf.RoundToInt(hPhys * s));
        Application.targetFrameRate = 60;
        QualitySettings.masterTextureLimit = 0; // 驾驶舱恢复全分辨率纹理
        petCanvasGo.SetActive(true);
        var modelView = FindObjectOfType<WhaleModelView>();
        if (modelView != null) modelView.Invalidate(); // 恢复 RT 管线（cam.targetTexture = rt）
        foreach (var go in hiddenRoots) if (go != null) go.SetActive(true);
        hiddenRoots.Clear();
        RestoreCamera();
        WhalePetWindow.SetCompanion(false);
        WhalePetWindow.ForceClickThroughOff();
        var bridge = FindObjectOfType<WhaleBridge>();
        WhalePetWindow.SetTopmost(bridge != null && bridge.UiAlwaysTopFlag);
        SetBubbleVisible(false);
        WhalePetWindow.MoveWindow(x, y);
        Debug.Log("WHALE_PET_FORM cockpit");
    }

    void SetBubbleVisible(bool visible)
    {
        var bubble = GetComponent<WhaleBubble>();
        if (bubble == null) return;
        var canvas = bubble.GetComponent<Canvas>();
        if (canvas != null && canvas.enabled != visible) canvas.enabled = visible;
    }

    void SweepHidePanels()
    {
        // 面板 UI 都是运行时创建的根级 Canvas（NativeUI / RoomBackdrop / 各面板）。
        // companion 下全部隐藏（含 F1-F12 热键新开出来的），只留宠物层和气泡层。
        foreach (var canvas in FindObjectsOfType<Canvas>(true))
        {
            if (canvas == null || canvas.transform.parent != null) continue;
            if (canvas.gameObject == petCanvasGo) continue;
            if (canvas.GetComponent<WhaleBubble>() != null) continue;
            if (canvas.gameObject.activeSelf)
            {
                canvas.gameObject.SetActive(false);
                if (!hiddenRoots.Contains(canvas.gameObject)) hiddenRoots.Add(canvas.gameObject);
            }
        }
    }

    // ---------- 渲染 ----------

    void CreatePetCanvas()
    {
        petCanvasGo = new GameObject("WhalePetModel", typeof(Canvas), typeof(RectTransform));
        var canvas = petCanvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 0;
        petCanvasGo.AddComponent<GraphicRaycaster>();
        var imageGo = new GameObject("Model", typeof(RectTransform), typeof(RawImage));
        imageGo.transform.SetParent(petCanvasGo.transform, false);
        petModelImage = imageGo.GetComponent<RawImage>();
        petModelImage.raycastTarget = false;
        var rt = (RectTransform)imageGo.transform;
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
        StartCoroutine(TextureSync());
    }

    IEnumerator TextureSync()
    {
        // WhaleModelView 在分辨率变化时会重建 RenderTexture，这里持续跟进引用。
        while (true)
        {
            yield return new WaitForSecondsRealtime(0.25f);
            if (petModelImage == null) yield break;
            var bridge = FindObjectOfType<WhaleBridge>();
            if (bridge != null && bridge.modelTexture != null && petModelImage.texture != bridge.modelTexture)
                petModelImage.texture = bridge.modelTexture;
        }
    }

    void ConfigureCameraCompanion()
    {
        if (cam == null) return;
        cam.orthographic = true;
        cam.clearFlags = CameraClearFlags.SolidColor;
        cam.backgroundColor = new Color(0f, 0f, 0f, 0f); // 透明窗三坑之一：背景 alpha=0
        cam.allowHDR = false;
        camFitted = false;
        lastBoundsSize = Vector3.zero;
        nextRefitAt = 0f;
        RefitNow();
    }

    void RestoreCamera()
    {
        if (cam == null) return;
        cam.transform.position = camPos0;
        cam.orthographicSize = ortho0;
        cam.clearFlags = clearFlags0;
        cam.backgroundColor = camBg0;
        cam.allowHDR = camHdr0;
        cam.orthographic = true;
        camFitted = false;
    }

    void RefitIfNeeded()
    {
        // 自定义模型是异步加载的（角色卡回来后才 ApplyLive2D），
        // 每 2s 检查包围盒变化（>10%）重新取景。
        var model = FindObjectOfType<CubismModel>();
        var size = ModelBounds(model != null ? model.gameObject : null).size;
        if (!camFitted) { RefitNow(); return; }
        if (lastBoundsSize.sqrMagnitude > 0.001f && (size - lastBoundsSize).magnitude > lastBoundsSize.magnitude * 0.1f)
            RefitNow();
    }

    void RefitNow()
    {
        if (cam == null) return;
        var model = FindObjectOfType<CubismModel>();
        var bounds = ModelBounds(model != null ? model.gameObject : null);
        if (bounds.size.sqrMagnitude > 0.01f)
        {
            camFitted = true;
            lastBoundsSize = bounds.size;
            // 窗口贴合模型：相机 ortho = 模型半高 ×1.03（模型撑满窗高、留 3% 防动作裁剪），
            // 窗口宽度 = 固定高 × 模型宽高比 —— 透明框不再有多余空白遮住后面。
            const float margin = 1.03f;
            var ortho = Mathf.Clamp(bounds.extents.y * margin, 1f, 60f);
            cam.orthographicSize = ortho;
            var p = cam.transform.position;
            cam.transform.position = new Vector3(bounds.center.x, bounds.center.y, p.z);
            var aspect = bounds.size.x / Mathf.Max(0.01f, bounds.size.y);
            companionTargetW = Mathf.Clamp(Mathf.RoundToInt(companionTargetH * aspect), 140, 600);
            WhalePetWindow.PinWindowPhysical(companionTargetW, companionTargetH);
            Debug.Log("WHALE_PET_CAMERA_FIT ortho=" + ortho + " size=" + bounds.size + " win=" + companionTargetW + "x" + companionTargetH);
        }
        else if (!camFitted)
        {
            // 首帧 Cubism 动态网格还没更新，用宽屏原 ortho 推一个方形视口占位，
            // 下个 2s 周期拿到包围盒后再精调。
            cam.orthographicSize = ortho0 * 1.15f;
            var p = cam.transform.position;
            cam.transform.position = new Vector3(-2.3f, -0.45f, p.z);
        }
    }

    static Bounds ModelBounds(GameObject root)
    {
        if (root == null) return new Bounds(Vector3.zero, Vector3.zero);
        var renderers = root.GetComponentsInChildren<Renderer>(true);
        if (renderers == null || renderers.Length == 0) return new Bounds(Vector3.zero, Vector3.zero);
        var bounds = renderers[0].bounds;
        for (var i = 1; i < renderers.Length; i++) bounds.Encapsulate(renderers[i].bounds);
        return bounds;
    }

    // ---------- 拖动 ----------

    void UpdateDrag()
    {
        var dt = Time.unscaledDeltaTime;
        if (Input.GetMouseButtonDown(0))
        {
            // 只在光标落在窗口内时武装拖动（穿透态下窗口外根本收不到事件）。
            if (WhalePetWindow.CursorInWindow && WhalePetWindow.TryGetCursor(out var cursor) && WhalePetWindow.TryGetWindowRect(out var rect))
            {
                dragArmed = true;
                dragStartCursor = cursor;
                dragStartRect = rect;
                smoothPos = new Vector2(rect.Left, rect.Top);
                smoothValid = true;
                momentum = false;
            }
        }
        else if (Input.GetMouseButton(0) && dragArmed)
        {
            if (!WhalePetWindow.TryGetCursor(out var cursor)) return;
            var dx = cursor.X - dragStartCursor.X;
            var dy = cursor.Y - dragStartCursor.Y;
            // 8px 阈值：小位移算摸/戳（WhaleIdleMotion），超了才当拖窗口。
            if (!Dragging && (Mathf.Abs(dx) > 8 || Mathf.Abs(dy) > 8)) Dragging = true;
            if (Dragging)
            {
                var target = new Vector2(dragStartRect.Left + dx, dragStartRect.Top + dy);
                // 弹簧滞后：窗口追光标，带一点"被拖着的重量感"；同时估速度给松手惯性。
                var prev = smoothPos;
                smoothPos = Vector2.Lerp(smoothPos, target, Mathf.Clamp01(1f - Mathf.Pow(0.001f, dt)));
                if (dt > 0.0001f) dragVel = (smoothPos - prev) / dt;
                WhalePetWindow.MoveWindow(Mathf.RoundToInt(smoothPos.x), Mathf.RoundToInt(smoothPos.y));
            }
        }
        else if (Input.GetMouseButtonUp(0) && dragArmed)
        {
            dragArmed = false;
            if (Dragging)
            {
                Dragging = false;
                // 松手惯性：速度够快就滑出去一小段再自然停下（shimeji 手感）。
                momentum = dragVel.magnitude > 120f;
            }
        }

        if (momentum)
        {
            smoothPos += dragVel * dt;
            dragVel *= Mathf.Max(0f, 1f - 4f * dt); // 摩擦衰减
            WhalePetWindow.MoveWindow(Mathf.RoundToInt(smoothPos.x), Mathf.RoundToInt(smoothPos.y));
            if (dragVel.magnitude < 24f)
            {
                momentum = false;
                SettleAfterDrag();
            }
        }
    }

    /// <summary>拖动结束：贴边吸附（距工作区边缘 <44px 吸齐）+ 位置落盘。</summary>
    void SettleAfterDrag()
    {
        if (!WhalePetPlace.TryGetWindowWorkArea(out var work)) return;
        if (WhalePetWindow.TryGetWindowRect(out var rect))
        {
            var w = rect.Right - rect.Left;
            var h = rect.Bottom - rect.Top;
            var x = rect.Left;
            var y = rect.Top;
            const int snap = 44;
            if (Mathf.Abs(x - work.Left) < snap) x = work.Left;
            else if (Mathf.Abs((x + w) - work.Right) < snap) x = work.Right - w;
            if (Mathf.Abs(y - work.Top) < snap) y = work.Top;
            else if (Mathf.Abs((y + h) - work.Bottom) < snap) y = work.Bottom - h;
            if (x != rect.Left || y != rect.Top) WhalePetWindow.MoveWindow(x, y);
        }
        var place = GetComponent<WhalePetPlace>();
        if (place != null) place.SaveNow();
    }
}
