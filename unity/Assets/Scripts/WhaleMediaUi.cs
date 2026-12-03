using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

public class WhaleMediaUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    GameObject gridRoot;
    Text status;
    Text title;
    string kind = "image";
    MediaItem[] shown = new MediaItem[0];
    readonly List<GameObject> cards = new List<GameObject>();
    readonly Dictionary<string, RawImage> rawImages = new Dictionary<string, RawImage>();
    bool open;

    static readonly Color Navy = new Color(0.078f, 0.161f, 0.271f, 1f);      // #142945 深海蓝
    static readonly Color Cream = new Color(0.984f, 0.969f, 0.945f, 1f);     // #FBF7F1 暖纸白
    static readonly Color Ink = new Color(0.133f, 0.165f, 0.2f, 1f);       // #1B2948 主文字
    static readonly Color Blue = new Color(0.369f, 0.576f, 0.675f, 1f);      // #2A6E8F 强调青

    public void Init(WhaleBridge owner)
    {
        bridge = owner;
        font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 16);
        if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
    }

    public void Open(string mediaKind)
    {
        if (root == null) Build();
        kind = mediaKind;
        open = true;
        root.SetActive(true);
        if (title != null) title.text = kind == "sticker" ? "选择表情" : "选择图片";
        shown = new MediaItem[0];
        ClearCards();
        if (bridge != null) bridge.UiStartMedia(kind);
    }

    public void Close()
    {
        open = false;
        if (root != null) root.SetActive(false);
    }

    void Update()
    {
        if (!open || bridge == null || root == null) return;
        if (status != null) status.text = bridge.UiMediaStatus;
        var items = bridge.UiMediaItems;
        if (items == null) items = new MediaItem[0];
        if (items.Length != shown.Length)
        {
            shown = items;
            RebuildCards();
        }
        foreach (var pair in rawImages)
        {
            if (pair.Value != null && pair.Value.texture == null)
                pair.Value.texture = bridge.UiMediaTexture(pair.Key);
        }
    }

    void Build()
    {
        var canvasGo = new GameObject("MediaCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 120;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        var dim = MakeImage("Dim", canvasGo.transform, new Color(0.25f, 0.25f, 0.24f, 0.45f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, new Color(1f, 1f, 1f, 1f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(620, 460);

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.72f));
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.sizeDelta = new Vector2(0, 56);
        title = MakeLabel("Title", hr, "选择图片", 21, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(240, 28));
        var close = MakeButton("Close", hr, "关闭", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        var cr = (RectTransform)close.transform;
        cr.anchorMin = cr.anchorMax = new Vector2(1, 0.5f);
        cr.pivot = new Vector2(1, 0.5f);
        cr.sizeDelta = new Vector2(64, 28);
        cr.anchoredPosition = new Vector2(-14, 0);
        close.onClick.AddListener(Close);

        var viewport = MakeImage("GridViewport", panel.transform, new Color(1f, 1f, 1f, 0.001f));
        var vr = viewport.rectTransform;
        vr.anchorMin = new Vector2(0, 0);
        vr.anchorMax = new Vector2(1, 1);
        vr.offsetMin = new Vector2(18, 54);
        vr.offsetMax = new Vector2(-18, -64);
        viewport.gameObject.AddComponent<RectMask2D>();
        var scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 24f;
        scroll.viewport = vr;
        gridRoot = new GameObject("Grid", typeof(RectTransform));
        gridRoot.transform.SetParent(viewport.transform, false);
        var gr = (RectTransform)gridRoot.transform;
        gr.anchorMin = new Vector2(0, 1);
        gr.anchorMax = new Vector2(1, 1);
        gr.pivot = new Vector2(0.5f, 1);
        gr.sizeDelta = new Vector2(0, 340);
        scroll.content = gr;

        status = MakeLabel("Status", panel.transform, "", 12, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(20, 16), new Vector2(440, 20));
        status.rectTransform.anchorMin = new Vector2(0, 0);
        status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);
        status.rectTransform.anchoredPosition = new Vector2(20, 16);
        root.SetActive(false);
    }

    void RebuildCards()
    {
        ClearCards();
        if (gridRoot == null) return;
        var cell = 100f;      // 原 132：3 行要 420，网格只有 342，第 3 行溢出面板
        var pad = 12f;
        for (var i = 0; i < shown.Length && i < 15; i++)
        {
            var item = shown[i];
            if (item == null) continue;
            var col = i % 5;
            var row = i / 5;
            var card = MakeImage("Card" + i, gridRoot.transform, new Color(1f, 1f, 1f, 1f));
            var rt = card.rectTransform;
            rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
            rt.pivot = new Vector2(0, 1);
            rt.sizeDelta = new Vector2(cell, cell);
            rt.anchoredPosition = new Vector2(col * (cell + pad), -row * (cell + pad));
            var rawGo = new GameObject("Thumb", typeof(RectTransform), typeof(RawImage));
            rawGo.transform.SetParent(card.transform, false);
            var raw = rawGo.GetComponent<RawImage>();
            raw.raycastTarget = false;
            var rr = (RectTransform)rawGo.transform;
            rr.anchorMin = Vector2.zero;
            rr.anchorMax = Vector2.one;
            rr.offsetMin = new Vector2(6, 6);
            rr.offsetMax = new Vector2(-6, -6);
            raw.texture = bridge != null ? bridge.UiMediaTexture(item.url) : null;
            rawImages[item.url] = raw;
            var button = card.gameObject.AddComponent<Button>();
            button.targetGraphic = card;
            var captured = item;
            button.onClick.AddListener(() =>
            {
                if (bridge == null || captured == null) return;
                bridge.UiSendMedia(captured.kind == "sticker" ? "sticker" : "image", captured.url);
                Close();
            });
            cards.Add(card.gameObject);
        }
        var rows = Mathf.Max(1, Mathf.CeilToInt(cards.Count / 5f));
        var gr = (RectTransform)gridRoot.transform;
        gr.sizeDelta = new Vector2(0, rows * (cell + pad) + 4f);
    }

    void ClearCards()
    {
        foreach (var card in cards) if (card != null) Destroy(card);
        cards.Clear();
        foreach (var raw in rawImages.Values) if (raw != null) raw.texture = null;
        rawImages.Clear();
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
        text.fontSize = 14;
        text.color = textColor;
        text.text = label;
        text.alignment = TextAnchor.MiddleCenter;
        text.raycastTarget = false;
        return button;
    }

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
