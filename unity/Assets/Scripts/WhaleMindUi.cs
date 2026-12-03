using System.Text.RegularExpressions;
using UnityEngine;
using UnityEngine.UI;

public class WhaleMindUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    Text body;
    Text status;
    bool open;

    static readonly Color Navy = new Color(0.078f, 0.161f, 0.271f, 1f);      // #142945 深海蓝
    static readonly Color Cream = new Color(0.984f, 0.969f, 0.945f, 1f);     // #FBF7F1 暖纸白
    static readonly Color Ink = new Color(0.133f, 0.165f, 0.2f, 1f);       // #1B2948 主文字
    static readonly Color Blue = new Color(0.369f, 0.576f, 0.675f, 1f);      // #2A6E8F 强调青

    public void Init(WhaleBridge owner)
    {
        bridge = owner;
        font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 15);
        if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
    }

    public void Toggle()
    {
        if (root == null) Build();
        open = !open;
        root.SetActive(open);
        if (open) bridge?.UiLoadMind();
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (status != null) status.text = bridge.UiMindStatus;
        var m = bridge.UiMind;
        if (body != null && m != null)
        {
            var text = "";
            if (!string.IsNullOrEmpty(m.self)) text += "【我】\n" + m.self + "\n\n";
            if (!string.IsNullOrEmpty(m.undercurrent)) text += "【此刻】\n" + m.undercurrent + "\n\n";
            if (!string.IsNullOrEmpty(m.now)) text += "【现在】\n" + m.now + "\n\n";
            if (!string.IsNullOrEmpty(m.worldview)) text += "【世界】\n" + m.worldview + "\n\n";
            if (!string.IsNullOrEmpty(m.unfinished)) text += "【还没做完】\n" + m.unfinished + "\n\n";
            if (!string.IsNullOrEmpty(m.held)) text += "【留着】\n" + m.held + "\n\n";
            if (!string.IsNullOrEmpty(m.seen)) text += "【看见过】\n" + m.seen;
            text = CleanMarkdown(text);
            if (body.text != text) body.text = text;
        }
    }

    void Build()
    {
        var canvasGo = new GameObject("MindCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 185;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        var dim = MakeImage("Dim", canvasGo.transform, new Color(0.25f, 0.25f, 0.24f, 0.45f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, new Color(1f, 1f, 1f, 1f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(660, 560);

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.72f));
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.sizeDelta = new Vector2(0, 58);
        MakeLabel("Title", hr, "内心", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(160, 30));
        var close = MakeButton("Close", hr, "关闭", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        var cr = (RectTransform)close.transform;
        cr.anchorMin = cr.anchorMax = new Vector2(1, 0.5f);
        cr.pivot = new Vector2(1, 0.5f);
        cr.sizeDelta = new Vector2(64, 28);
        cr.anchoredPosition = new Vector2(-14, 0);
        close.onClick.AddListener(Toggle);
        var meta = MakeButton("Meta", hr, "复盘", new Color(0.369f, 0.576f, 0.675f, 1f), Cream);
        var mr = (RectTransform)meta.transform;
        mr.anchorMin = mr.anchorMax = new Vector2(1, 0.5f);
        mr.pivot = new Vector2(1, 0.5f);
        mr.sizeDelta = new Vector2(64, 28);
        mr.anchoredPosition = new Vector2(-86, 0);
        meta.onClick.AddListener(() => { var ui = FindObjectOfType<WhaleMetaUi>(); if (ui != null) ui.Toggle(); });
        var self = MakeButton("Self", hr, "她", new Color(0.369f, 0.576f, 0.675f, 1f), Cream);
        var sr = (RectTransform)self.transform;
        sr.anchorMin = sr.anchorMax = new Vector2(1, 0.5f);
        sr.pivot = new Vector2(1, 0.5f);
        sr.sizeDelta = new Vector2(64, 28);
        sr.anchoredPosition = new Vector2(-158, 0);
        self.onClick.AddListener(() => { var ui = FindObjectOfType<WhaleSelfUi>(); if (ui != null) ui.Toggle(); });

        var viewport = MakeImage("Viewport", panel.transform, new Color(1, 1, 1, 0.01f));
        var vr = viewport.rectTransform;
        vr.anchorMin = Vector2.zero;
        vr.anchorMax = Vector2.one;
        vr.offsetMin = new Vector2(16, 64);
        vr.offsetMax = new Vector2(-16, -66);
        viewport.gameObject.AddComponent<RectMask2D>();
        var scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 24f;
        var content = new GameObject("Content", typeof(RectTransform), typeof(Text), typeof(ContentSizeFitter));
        content.transform.SetParent(viewport.transform, false);
        var crt = (RectTransform)content.transform;
        crt.anchorMin = new Vector2(0, 1);
        crt.anchorMax = new Vector2(1, 1);
        crt.pivot = new Vector2(0.5f, 1);
        crt.sizeDelta = new Vector2(-24, 0);
        body = content.GetComponent<Text>();
        body.font = font;
        body.fontSize = 14;
        body.color = Ink;
        body.alignment = TextAnchor.UpperLeft;
        body.horizontalOverflow = HorizontalWrapMode.Wrap;
        body.verticalOverflow = VerticalWrapMode.Overflow;
        body.text = "正在读她的内心…";
        content.GetComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
        scroll.content = crt;

        var refresh = MakeButton("Refresh", panel.transform, "\u5237\u65b0", Blue, Cream);
        PlaceBottom(refresh, 16, 16, 90, 32);
        refresh.onClick.AddListener(() => bridge?.UiLoadMind());
        var dream = MakeButton("Dream", panel.transform, "\u767d\u65e5\u68a6", Blue, Cream);
        PlaceBottom(dream, 116, 16, 90, 32);
        dream.onClick.AddListener(() => bridge?.UiDaydream());
        status = MakeLabel("Status", panel.transform, "", 12, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(220, 16), new Vector2(300, 20));
        status.rectTransform.anchorMin = status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);
        status.rectTransform.anchoredPosition = new Vector2(220, 16);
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
        rt.anchorMin = new Vector2(0, 1);
        rt.anchorMax = new Vector2(0, 1);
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
        return text;
    }

    Button MakeButton(string name, Transform parent, string label, Color color, Color textColor)
    {
        var image = MakeImage(name, parent, color);
        var button = image.gameObject.AddComponent<Button>();
        button.targetGraphic = image;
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

    void PlaceBottom(Button button, float x, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 0);
        rt.pivot = new Vector2(0, 0);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(x, y);
    }

    static string CleanMarkdown(string text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        text = Regex.Replace(text, @"(?m)^\s*#{1,6}\s*", "");
        text = text.Replace("**", "").Replace("__", "").Replace("`", "");
        return text.Trim();
    }

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
