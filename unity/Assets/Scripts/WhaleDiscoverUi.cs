using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

public class WhaleDiscoverUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    RectTransform content;
    Text status;
    readonly List<GameObject> cards = new List<GameObject>();
    int shownCount = -1;
    bool open;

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
            shownCount = -1;
            bridge?.UiLoadDiscover();
        }
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (status != null) status.text = bridge.UiDiscoverStatus;
        var data = bridge.UiAutonomyData;
        var count = data?.discoveries != null ? data.discoveries.Length : 0;
        if (count != shownCount)
        {
            shownCount = count;
            Rebuild(data);
        }
    }

    void Build()
    {
        var canvasGo = new GameObject("DiscoverCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 187;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        var dim = MakeImage("Dim", canvasGo.transform, new Color(0.25f, 0.25f, 0.24f, 0.45f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, new Color(1f, 1f, 1f, 1f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(680, 560);

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.72f));
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.sizeDelta = new Vector2(0, 58);
        MakeLabel("Title", hr, "发现", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(180, 30));
        var close = MakeButton("Close", hr, "关闭", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        var cr = (RectTransform)close.transform;
        cr.anchorMin = cr.anchorMax = new Vector2(1, 0.5f);
        cr.pivot = new Vector2(1, 0.5f);
        cr.sizeDelta = new Vector2(64, 28);
        cr.anchoredPosition = new Vector2(-14, 0);
        close.onClick.AddListener(Toggle);

        var viewport = MakeImage("Viewport", panel.transform, new Color(0.985f, 0.98f, 0.972f, 1f));
        var vr = viewport.rectTransform;
        vr.anchorMin = new Vector2(0, 0);
        vr.anchorMax = new Vector2(1, 1);
        vr.offsetMin = new Vector2(16, 62);
        vr.offsetMax = new Vector2(-16, -66);
        viewport.gameObject.AddComponent<RectMask2D>();
        var scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 24f;
        var go = new GameObject("Content", typeof(RectTransform));
        go.transform.SetParent(viewport.transform, false);
        content = (RectTransform)go.transform;
        content.anchorMin = new Vector2(0, 1);
        content.anchorMax = new Vector2(1, 1);
        content.pivot = new Vector2(0.5f, 1);
        content.sizeDelta = new Vector2(-20, 300);
        scroll.content = content;

        var refresh = MakeButton("Refresh", panel.transform, "\u5237\u65b0", Blue, Cream);
        PlaceBottom(refresh, 16, 16, 90, 32);
        refresh.onClick.AddListener(() => bridge?.UiLoadDiscover());
        var tick = MakeButton("Tick", panel.transform, "\u53bb\u53d1\u73b0", Blue, Cream);
        PlaceBottom(tick, 116, 16, 90, 32);
        tick.onClick.AddListener(() => bridge?.UiTickDiscover());
        status = MakeLabel("Status", panel.transform, "", 12, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(220, 16), new Vector2(300, 20));
        status.rectTransform.anchorMin = status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);
        status.rectTransform.anchoredPosition = new Vector2(220, 16);
        root.SetActive(false);
    }

    void Rebuild(AutonomyData data)
    {
        foreach (var card in cards) if (card != null) Destroy(card);
        cards.Clear();
        if (data?.discoveries == null || data.discoveries.Length == 0)
        {
            var empty = MakeLabel("Empty", content, "还没有发现。", 14, new Color(0.44f, 0.49f, 0.53f), TextAnchor.UpperLeft, new Vector2(8, -8), new Vector2(500, 24));
            cards.Add(empty.gameObject);
            content.sizeDelta = new Vector2(content.sizeDelta.x, 40);
            return;
        }
        var y = -4f;
        foreach (var item in data.discoveries)
        {
            if (item == null) continue;
            var card = MakeImage("Discovery", content, new Color(0.925f, 0.937f, 0.945f, 1f));
            var rt = card.rectTransform;
            rt.anchorMin = new Vector2(0, 1);
            rt.anchorMax = new Vector2(1, 1);
            rt.pivot = new Vector2(0.5f, 1);
            rt.sizeDelta = new Vector2(-8, 62);
            rt.anchoredPosition = new Vector2(0, y);
            MakeLabel("Title", card.transform, item.title ?? item.id, 13, Ink, TextAnchor.UpperLeft, new Vector2(12, -8), new Vector2(-140, 20));
            var meta = "";
            if (!string.IsNullOrEmpty(item.owner)) meta += item.owner;
            if (!string.IsNullOrEmpty(item.keyword)) meta += (meta.Length > 0 ? "  ·  " : "") + item.keyword;
            if (!string.IsNullOrEmpty(item.source)) meta += (meta.Length > 0 ? "  ·  " : "") + item.source;
            MakeLabel("Meta", card.transform, meta, 11, new Color(0.44f, 0.49f, 0.53f), TextAnchor.UpperLeft, new Vector2(12, -30), new Vector2(-140, 20));
            var openButton = MakeButton("Open", card.transform, "打开", Blue, Cream);
            var or = (RectTransform)openButton.transform;
            or.anchorMin = or.anchorMax = new Vector2(1, 1);
            or.pivot = new Vector2(1, 1);
            or.sizeDelta = new Vector2(58, 28);
            or.anchoredPosition = new Vector2(-10, -8);
            var url = item.url;
            openButton.onClick.AddListener(() => { if (!string.IsNullOrEmpty(url)) Application.OpenURL(url); });
            cards.Add(card.gameObject);
            y -= 72f;
        }
        content.sizeDelta = new Vector2(content.sizeDelta.x, Mathf.Max(40f, -y));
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
        rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(0, 1);
        rt.anchoredPosition = pos;
        rt.sizeDelta = new Vector2(box.x, box.y);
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

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
