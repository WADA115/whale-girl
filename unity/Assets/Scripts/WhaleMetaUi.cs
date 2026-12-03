using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

public class WhaleMetaUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    RectTransform content;
    Text status;
    readonly List<GameObject> cards = new List<GameObject>();
    string signature = "";
    bool open;

    static readonly Color Ink = new Color(0.12f, 0.16f, 0.22f, 1f);
    static readonly Color Muted = new Color(0.42f, 0.48f, 0.55f, 1f);
    static readonly Color Blue = new Color(0.369f, 0.576f, 0.675f, 1f);
    static readonly Color Cream = new Color(0.984f, 0.969f, 0.945f, 1f);
    static readonly Color Danger = new Color(0.61f, 0.31f, 0.31f, 1f);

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
        if (open)
        {
            signature = "";
            bridge?.UiLoadMeta();
        }
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (status != null) status.text = bridge.UiMetaStatus;
        var meta = bridge.UiMeta;
        var sig = meta == null ? "" : (meta.describe ?? "") + "|" + (meta.versions?.Length ?? 0) + "|" + (meta.selfView ?? "");
        if (sig != signature)
        {
            signature = sig;
            Rebuild(meta);
        }
    }

    void Build()
    {
        var canvasGo = new GameObject("MetaCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 191;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        var dim = MakeImage("Dim", canvasGo.transform, new Color(0f, 0f, 0f, 0.35f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, new Color(1f, 1f, 1f, 1f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(660, 560);

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.82f));
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.sizeDelta = new Vector2(0, 58);
        MakeLabel("Title", hr, "复盘", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(180, 30));
        var close = MakeButton("Close", hr, "关闭", Danger, Cream);
        PlaceRight(close, 14, -14, 64, 28);
        close.onClick.AddListener(Toggle);
        var refresh = MakeButton("Refresh", hr, "刷新", Blue, Cream);
        PlaceRight(refresh, 86, -14, 64, 28);
        refresh.onClick.AddListener(() => bridge?.UiLoadMeta());
        var reflect = MakeButton("Reflect", hr, "想一会儿", Blue, Cream);
        PlaceRight(reflect, 158, -14, 84, 28);
        reflect.onClick.AddListener(() => bridge?.UiReflectNow());

        var viewport = MakeImage("Viewport", panel.transform, new Color(0.99f, 0.985f, 0.97f, 1f));
        var vr = viewport.rectTransform;
        vr.anchorMin = new Vector2(0, 0);
        vr.anchorMax = new Vector2(1, 1);
        vr.offsetMin = new Vector2(16, 52);
        vr.offsetMax = new Vector2(-16, -66);
        viewport.gameObject.AddComponent<RectMask2D>();
        var scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 26f;
        var contentGo = new GameObject("Content", typeof(RectTransform));
        contentGo.transform.SetParent(viewport.transform, false);
        content = (RectTransform)contentGo.transform;
        content.anchorMin = new Vector2(0, 1);
        content.anchorMax = new Vector2(1, 1);
        content.pivot = new Vector2(0.5f, 1);
        content.sizeDelta = new Vector2(-20, 300);
        scroll.content = content;

        status = MakeLabel("Status", panel.transform, "", 12, Muted, TextAnchor.MiddleLeft, new Vector2(18, 0), new Vector2(420, 20));
        status.rectTransform.anchorMin = status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);
        status.rectTransform.anchoredPosition = new Vector2(18, 16);
        root.SetActive(false);
    }

    void Rebuild(MetaResp meta)
    {
        foreach (var card in cards) if (card != null) Destroy(card);
        cards.Clear();
        var y = -4f;
        if (meta == null)
        {
            y = AddSection(y, "还没读到", "她还没开始复盘。");
        }
        else
        {
            if (!string.IsNullOrEmpty(meta.selfView)) y = AddSection(y, "她对自己的看法", meta.selfView);
            if (!string.IsNullOrEmpty(meta.aboutOwner)) y = AddSection(y, "她对你的判断", meta.aboutOwner);
            if (meta.corrections != null && meta.corrections.Length > 0)
                y = AddSection(y, "你纠正过她", JoinCorrections(meta.corrections));
            if (meta.uncertainties != null && meta.uncertainties.Length > 0)
                y = AddSection(y, "她还不确定", string.Join("\n", meta.uncertainties));
            if (meta.notes != null && meta.notes.Length > 0)
                y = AddSection(y, "她最近在琢磨", JoinNotes(meta.notes));
            if (meta.reflections != null && meta.reflections.Length > 0)
                y = AddSection(y, "最近一次复盘", meta.reflections[meta.reflections.Length - 1].text);
        }

        if (meta?.versions != null && meta.versions.Length > 0)
        {
            y = AddHeading(y, "历史 / 可回滚");
            for (var i = meta.versions.Length - 1; i >= 0 && i >= meta.versions.Length - 8; i--)
            {
                var version = meta.versions[i];
                var card = MakeImage("Version", content, new Color(0.94f, 0.95f, 0.96f, 1f));
                var rt = card.rectTransform;
                rt.anchorMin = new Vector2(0, 1);
                rt.anchorMax = new Vector2(1, 1);
                rt.pivot = new Vector2(0.5f, 1);
                rt.sizeDelta = new Vector2(-8, 52);
                rt.anchoredPosition = new Vector2(0, y);
                var label = version.label + " · " + DateTimeOffset.FromUnixTimeMilliseconds(version.at).ToLocalTime().ToString("MM-dd HH:mm");
                MakeLabel("Text", card.transform, label, 12, Ink, TextAnchor.MiddleLeft, new Vector2(10, -26), new Vector2(-110, 20));
                var btn = MakeButton("Revert", card.transform, "回滚", Danger, Cream);
                var br = (RectTransform)btn.transform;
                br.anchorMin = br.anchorMax = new Vector2(1, 0.5f);
                br.pivot = new Vector2(1, 0.5f);
                br.sizeDelta = new Vector2(58, 26);
                br.anchoredPosition = new Vector2(-10, 0);
                var id = version.id;
                btn.onClick.AddListener(() => bridge?.UiRevertMeta(id));
                cards.Add(card.gameObject);
                y -= 58f;
            }
        }
        content.sizeDelta = new Vector2(content.sizeDelta.x, Mathf.Max(40f, -y + 16f));
    }

    float AddHeading(float y, string title)
    {
        var label = MakeLabel("Heading", content, title, 15, Ink, TextAnchor.MiddleLeft, new Vector2(4, y), new Vector2(0, 22));
        label.rectTransform.sizeDelta = new Vector2(-8, 22);
        cards.Add(label.gameObject);
        return y - 28f;
    }

    float AddSection(float y, string title, string body)
    {
        y = AddHeading(y, title);
        var text = MakeLabel("Body", content, string.IsNullOrEmpty(body) ? "（空）" : body, 13, Muted, TextAnchor.UpperLeft, new Vector2(8, y), new Vector2(0, 24));
        text.horizontalOverflow = HorizontalWrapMode.Wrap;
        text.verticalOverflow = VerticalWrapMode.Overflow;
        text.rectTransform.sizeDelta = new Vector2(-20, 24);
        var preferred = text.preferredHeight;
        text.rectTransform.sizeDelta = new Vector2(-20, Mathf.Max(22, preferred));
        cards.Add(text.gameObject);
        return y - Mathf.Max(22, preferred) - 14f;
    }

    static string JoinCorrections(MetaCorrection[] list)
    {
        var lines = new List<string>();
        foreach (var item in list) if (item != null && !string.IsNullOrEmpty(item.text)) lines.Add("- " + item.text);
        return string.Join("\n", lines);
    }

    static string JoinNotes(MetaNote[] list)
    {
        var lines = new List<string>();
        foreach (var item in list) if (item != null && !string.IsNullOrEmpty(item.text)) lines.Add("- " + item.text);
        return string.Join("\n", lines);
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
        rt.sizeDelta = box;
        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = size;
        text.color = color;
        text.text = value;
        text.alignment = align;
        text.horizontalOverflow = HorizontalWrapMode.Wrap;
        text.raycastTarget = false;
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

    static void PlaceRight(Button button, float right, float top, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(1, 1);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(-right, top);
    }

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
