using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

public class WhaleRelationsUi : MonoBehaviour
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
            bridge?.UiLoadSocial();
        }
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (status != null) status.text = bridge.UiSocialStatus;
        var people = bridge.UiSocial;
        var count = people != null ? people.Length : 0;
        if (count != shownCount)
        {
            shownCount = count;
            Rebuild(people);
        }
    }

    void Build()
    {
        var canvasGo = new GameObject("RelationsCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 192;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        var dim = MakeImage("Dim", canvasGo.transform, new Color(0.25f, 0.25f, 0.24f, 0.45f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, new Color(1f, 1f, 1f, 1f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(600, 540);

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.72f));
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.sizeDelta = new Vector2(0, 58);
        MakeLabel("Title", hr, "关系", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(160, 30));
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
        vr.offsetMin = new Vector2(16, 52);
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

        status = MakeLabel("Status", panel.transform, "", 12, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(18, 16), new Vector2(400, 20));
        status.rectTransform.anchorMin = status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);
        status.rectTransform.anchoredPosition = new Vector2(18, 16);
        root.SetActive(false);
    }

    void Rebuild(SocialPerson[] people)
    {
        foreach (var card in cards) if (card != null) Destroy(card);
        cards.Clear();
        var y = -4f;
        if (people == null || people.Length == 0)
        {
            var empty = MakeLabel("Empty", content, "还没有社会关系数据。", 14, new Color(0.44f, 0.49f, 0.53f), TextAnchor.UpperLeft, new Vector2(8, -8), new Vector2(500, 24));
            cards.Add(empty.gameObject);
            content.sizeDelta = new Vector2(content.sizeDelta.x, 40);
            return;
        }
        foreach (var person in people)
        {
            if (person == null) continue;
            var card = MakeImage("Person", content, new Color(0.925f, 0.937f, 0.945f, 1f));
            var rt = card.rectTransform;
            rt.anchorMin = new Vector2(0, 1);
            rt.anchorMax = new Vector2(1, 1);
            rt.pivot = new Vector2(0.5f, 1);
            rt.sizeDelta = new Vector2(-8, 72);
            rt.anchoredPosition = new Vector2(0, y);
            var role = Kind(person.kind);
            var title = string.IsNullOrEmpty(person.name) ? person.id : person.name;
            if (role != "主人" || title != "主人") title += "  ·  " + role;
            MakeLabel("Name", card.transform, title, 15, Ink, TextAnchor.MiddleLeft, new Vector2(12, -8), new Vector2(-20, 22));
            var evidence = person.directCount > 0 ? $"单独说过 {person.directCount} 次" : $"只在群里见过 {person.groupCount} 次";
            MakeLabel("Meta", card.transform, Tone(person) + "  ·  " + evidence, 12, new Color(0.31f, 0.373f, 0.451f), TextAnchor.MiddleLeft, new Vector2(12, -32), new Vector2(-20, 20));
            var last = string.IsNullOrEmpty(person.lastText) ? "还没单独说过话" : "最近：" + person.lastText;
            if (person.lastAt > 0) last += "  ·  " + System.DateTimeOffset.FromUnixTimeMilliseconds(person.lastAt).ToLocalTime().ToString("MM-dd HH:mm");
            MakeLabel("Last", card.transform, last, 11, new Color(0.55f, 0.60f, 0.66f), TextAnchor.MiddleLeft, new Vector2(12, -52), new Vector2(-20, 16));
            cards.Add(card.gameObject);
            y -= 80f;
        }
        content.sizeDelta = new Vector2(content.sizeDelta.x, Mathf.Max(40f, -y + 20f));
    }

    static string Kind(string kind)
    {
        if (kind == "owner") return "主人";
        if (kind == "other-bot") return "别的 AI";
        if (kind == "group") return "群友";
        if (kind == "private") return "私聊";
        return "陌生人";
    }

    static string Tone(SocialPerson person)
    {
        if (person == null) return "";
        if (person.kind == "owner") return "偏着你，护短，嘴硬";
        if (person.kind == "other-bot") return "不对付，懒得客气";
        if (person.directCount > 0 && person.count >= 15) return "聊过很多次，算熟人";
        if (person.directCount > 0 && person.count >= 3) return "聊过几次，不装熟";
        if (person.directCount == 0 && person.groupCount > 0) return "只在群里见过，不算熟人";
        return "刚认识，先留分寸";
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

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
