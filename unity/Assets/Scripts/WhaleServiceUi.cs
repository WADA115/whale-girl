using System.Diagnostics;
using UnityEngine;
using UnityEngine.UI;

public class WhaleServiceUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    Text status;
    Text gateway;
    Text snowluma;
    Text qq;
    Text vision;
    Text tts;
    bool open;
    float nextPoll;

    static readonly Color Navy = new Color(0.078f, 0.161f, 0.271f, 1f);      // #142945 深海蓝
    static readonly Color Cream = new Color(0.984f, 0.969f, 0.945f, 1f);     // #FBF7F1 暖纸白
    static readonly Color Ink = new Color(0.133f, 0.165f, 0.2f, 1f);       // #1B2948 主文字
    static readonly Color Blue = new Color(0.369f, 0.576f, 0.675f, 1f);      // #2A6E8F 强调青

    public void Init(WhaleBridge owner)
    {
        bridge = owner;
        font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 14);
        if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
    }

    public void Toggle()
    {
        if (root == null) Build();
        open = !open;
        root.SetActive(open);
        if (open)
        {
            bridge?.UiLoadServices();
            nextPoll = Time.time + 2f;
        }
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (status != null) status.text = bridge.UiServiceStatus;
        var cap = bridge.UiCapabilities;
        if (cap != null)
        {
            if (gateway != null) gateway.text = "QQ 网关：" + State(cap.gateway);
            if (snowluma != null) snowluma.text = "SnowLuma：" + State(cap.snowluma);
            if (qq != null) qq.text = "QQ 连接：" + State(cap.qq);
            if (vision != null) vision.text = "视觉服务：" + State(cap.vision);
            if (tts != null) tts.text = "TTS：" + State(cap.tts);
        }
        if (Time.time >= nextPoll)
        {
            nextPoll = Time.time + 4f;
            bridge.UiLoadServices();
        }
    }

    static string State(CapState state) => state == null || string.IsNullOrEmpty(state.state) ? "未知" : state.state;

    void Build()
    {
        var canvasGo = new GameObject("ServiceCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 205;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        var dim = MakeImage("Dim", canvasGo.transform, new Color(0.25f, 0.25f, 0.24f, 0.45f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, new Color(1f, 1f, 1f, 1f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(520, 560);

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.72f));
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.sizeDelta = new Vector2(0, 58);
        MakeLabel("Title", hr, "服务", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(160, 30));
        var close = MakeButton("Close", hr, "关闭", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        var cr = (RectTransform)close.transform;
        cr.anchorMin = cr.anchorMax = new Vector2(1, 0.5f);
        cr.pivot = new Vector2(1, 0.5f);
        cr.sizeDelta = new Vector2(64, 28);
        cr.anchoredPosition = new Vector2(-14, 0);
        close.onClick.AddListener(Toggle);

        gateway = MakeLabel("Gateway", panel.transform, "QQ 网关：读取中…", 15, new Color(0.08f, 0.10f, 0.14f), TextAnchor.MiddleLeft, new Vector2(22, -82), new Vector2(460, 22));
        snowluma = MakeLabel("SnowLuma", panel.transform, "SnowLuma：读取中…", 15, new Color(0.08f, 0.10f, 0.14f), TextAnchor.MiddleLeft, new Vector2(22, -108), new Vector2(460, 22));
        qq = MakeLabel("QQ", panel.transform, "QQ 连接：读取中…", 15, new Color(0.08f, 0.10f, 0.14f), TextAnchor.MiddleLeft, new Vector2(22, -134), new Vector2(460, 22));
        vision = MakeLabel("Vision", panel.transform, "视觉服务：读取中…", 15, new Color(0.08f, 0.10f, 0.14f), TextAnchor.MiddleLeft, new Vector2(22, -160), new Vector2(460, 22));
        tts = MakeLabel("TTS", panel.transform, "TTS：读取中…", 15, new Color(0.08f, 0.10f, 0.14f), TextAnchor.MiddleLeft, new Vector2(22, -186), new Vector2(460, 22));
        foreach (var stateLabel in new[] { gateway, snowluma, qq, vision, tts }) stateLabel.fontStyle = FontStyle.Bold;
        MakeLabel("Ports", panel.transform,
            "端口：核心 3201  ·  模型网关 3202  ·  ASR 3199  ·  面捕 3198  ·  QQ 3000/3001",
            11, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(22, -212), new Vector2(480, 20));
        MakeLabel("DiagHint", panel.transform,
            "起不来时先看日志，不要连续重开程序；QQ 没登录时不会反复拉起 SnowLuma。",
            11, new Color(0.50f, 0.55f, 0.62f), TextAnchor.UpperLeft, new Vector2(22, -236), new Vector2(480, 36));

        status = MakeLabel("Status", panel.transform, "", 12, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(22, -510), new Vector2(460, 20));

        var startAll = MakeButton("StartAll", panel.transform, "\u542f\u52a8\u5168\u90e8\u670d\u52a1", Blue, Cream);
        Place(startAll, 22, -230, 145, 36);
        startAll.onClick.AddListener(() => bridge?.UiStartAll());
        var startGateway = MakeButton("StartGateway", panel.transform, "\u542f\u52a8 QQ \u7f51\u5173", Blue, Cream);
        Place(startGateway, 177, -230, 145, 36);
        startGateway.onClick.AddListener(() => bridge?.UiStartGateway());
        var stopGateway = MakeButton("StopGateway", panel.transform, "\u5173\u95ed QQ \u7f51\u5173", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        Place(stopGateway, 332, -230, 145, 36);
        stopGateway.onClick.AddListener(() => bridge?.UiStopGateway());
        var startVision = MakeButton("StartVision", panel.transform, "\u542f\u52a8\u89c6\u89c9", Blue, Cream);
        Place(startVision, 22, -276, 145, 36);
        startVision.onClick.AddListener(() => bridge?.UiStartVision());
        var stopVision = MakeButton("StopVision", panel.transform, "\u5173\u95ed\u89c6\u89c9", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        Place(stopVision, 177, -276, 145, 36);
        stopVision.onClick.AddListener(() => bridge?.UiStopVision());
        var refresh = MakeButton("Refresh", panel.transform, "\u5237\u65b0\u72b6\u6001", Blue, Cream);
        Place(refresh, 332, -276, 145, 36);
        refresh.onClick.AddListener(() => bridge?.UiLoadServices());
        var stopAll = MakeButton("StopAll", panel.transform, "\u5173\u95ed\u5168\u90e8\u670d\u52a1", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        Place(stopAll, 22, -322, 145, 36);
        stopAll.onClick.AddListener(() => bridge?.UiStop());
        var startCore = MakeButton("StartCore", panel.transform, "\u542f\u52a8\u6838\u5fc3", Blue, Cream);
        Place(startCore, 177, -368, 145, 36);
        startCore.onClick.AddListener(() => bridge?.UiStartCore());
        var hint = MakeLabel("Hint", panel.transform, "\u542f\u52a8\u7f51\u5173\u540e\u9700\u8981\u51e0\u79d2\u624d\u4f1a\u8fde\u4e0a QQ\u3002", 11, new Color(0.5f, 0.55f, 0.62f), TextAnchor.MiddleLeft, new Vector2(22, -368), new Vector2(145, 40));
        if (WhaleBridge.NoQQRelease)
        {
            gateway.gameObject.SetActive(false);
            snowluma.gameObject.SetActive(false);
            qq.gameObject.SetActive(false);
            startGateway.gameObject.SetActive(false);
            stopGateway.gameObject.SetActive(false);
        }
        var testVoice = MakeButton("TestVoice", panel.transform, "\u6d4b\u8bd5\u8bed\u97f3", Blue, Cream);
        Place(testVoice, 332, -368, 145, 36);
        testVoice.onClick.AddListener(() => bridge?.UiSpeakText("\u4f60\u597d\uff0c\u6211\u662f\u9c7c\u9c7c\u3002"));
        var openLog = MakeButton("OpenLog", panel.transform, "打开核心日志", new Color(0.94f, 0.95f, 0.96f, 1f), Ink);
        Place(openLog, 22, -414, 145, 34);
        openLog.onClick.AddListener(() =>
        {
            try { Process.Start("notepad.exe", System.IO.Path.Combine(WhaleBridge.BridgeRoot, "state", "logs", "core.log")); } catch { }
        });
        var openDir = MakeButton("OpenServiceDir", panel.transform, "打开服务目录", new Color(0.94f, 0.95f, 0.96f, 1f), Ink);
        Place(openDir, 177, -414, 145, 34);
        openDir.onClick.AddListener(() =>
        {
            try { Process.Start("explorer.exe", WhaleBridge.BridgeRoot); } catch { }
        });

        // 服务页内容可能在小窗口/高 DPI 下超出，给整块内容加滚轮；标题栏固定。
        var viewport = MakeImage("ServiceViewport", panel.transform, new Color(1f, 1f, 1f, 0.001f));
        var vp = viewport.rectTransform;
        vp.anchorMin = new Vector2(0, 0);
        vp.anchorMax = new Vector2(1, 1);
        vp.offsetMin = new Vector2(0, 0);
        vp.offsetMax = new Vector2(0, -58);
        viewport.gameObject.AddComponent<RectMask2D>();
        viewport.transform.SetSiblingIndex(0);
        var content = new GameObject("ServiceContent", typeof(RectTransform));
        content.transform.SetParent(viewport.transform, false);
        var ctr = (RectTransform)content.transform;
        ctr.anchorMin = new Vector2(0, 1);
        ctr.anchorMax = new Vector2(1, 1);
        ctr.pivot = new Vector2(0.5f, 1);
        ctr.sizeDelta = new Vector2(0, 560);
        var scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 24f;
        scroll.content = ctr;
        var children = new System.Collections.Generic.List<Transform>();
        foreach (Transform child in panel.transform)
            if (child != header.transform && child != viewport.transform) children.Add(child);
        foreach (var child in children) child.SetParent(ctr, true);
        root.SetActive(false);
    }

    Image MakeImage(string name, Transform parent, Color color)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = color;
        return image;
    }

    Text MakeLabel(string name, Transform parent, string value, int size, Color color, TextAnchor align, Vector2 pos, Vector2 box)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Text));
        go.transform.SetParent(parent, false);
        var rt = (RectTransform)go.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 1);
        rt.anchoredPosition = pos;
        rt.sizeDelta = box;
        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = size;
        text.color = color;
        text.text = value;
        text.alignment = align;
        text.raycastTarget = false;
        text.horizontalOverflow = HorizontalWrapMode.Wrap;
        text.verticalOverflow = VerticalWrapMode.Overflow;
        return text;
    }

    Button MakeButton(string name, Transform parent, string label, Color color, Color textColor)
    {
        var image = MakeImage(name, parent, color);
        var button = image.gameObject.AddComponent<Button>();
        var go = new GameObject("Text", typeof(RectTransform), typeof(Text));
        go.transform.SetParent(image.transform, false);
        Stretch((RectTransform)go.transform);
        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = 13;
        text.color = textColor;
        text.text = label;
        text.alignment = TextAnchor.MiddleCenter;
        text.raycastTarget = false;
        return button;
    }

    void Place(Button button, float x, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 1);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(x, y);
    }

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
