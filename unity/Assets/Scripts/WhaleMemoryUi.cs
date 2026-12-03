using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

public class WhaleMemoryUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    RectTransform content;
    Text status;
    ScrollRect scroll;
    readonly List<GameObject> cards = new List<GameObject>();
    InputField search;
    string query = "";
    string shownSignature = "";
    bool open;

    class Entry
    {
        public MemoryContact contact;
        public MemoryNote note;
    }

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
        if (open)
        {
            shownSignature = "";
            if (bridge != null) bridge.UiLoadMemory();
        }
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (status != null) status.text = bridge.UiMemoryStatus;
        var contacts = bridge.UiMemoryContacts;
        var sig = (contacts != null ? contacts.Length : 0) + "|" + query;
        if (sig != shownSignature)
        {
            shownSignature = sig;
            Rebuild(contacts);
        }
    }

    void Build()
    {
        var canvasGo = new GameObject("MemoryCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 190;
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
        MakeLabel("Title", hr, "记忆", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(160, 30));
        var close = MakeButton("Close", hr, "关闭", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        var cr = (RectTransform)close.transform;
        cr.anchorMin = cr.anchorMax = new Vector2(1, 0.5f);
        cr.pivot = new Vector2(1, 0.5f);
        cr.sizeDelta = new Vector2(64, 28);
        cr.anchoredPosition = new Vector2(-14, 0);
        close.onClick.AddListener(Toggle);
        var relations = MakeButton("Relations", hr, "关系", new Color(0.18f, 0.3f, 0.46f, 1f), Cream);
        var rr = (RectTransform)relations.transform;
        rr.anchorMin = rr.anchorMax = new Vector2(1, 0.5f);
        rr.pivot = new Vector2(1, 0.5f);
        rr.sizeDelta = new Vector2(64, 28);
        rr.anchoredPosition = new Vector2(-86, 0);
        relations.onClick.AddListener(() => { var ui = FindObjectOfType<WhaleRelationsUi>(); if (ui != null) ui.Toggle(); });

        var viewport = MakeImage("Viewport", panel.transform, new Color(0.985f, 0.98f, 0.972f, 1f));
        var vr = viewport.rectTransform;
        vr.anchorMin = new Vector2(0, 0);
        vr.anchorMax = new Vector2(1, 1);
        vr.offsetMin = new Vector2(16, 68);
        vr.offsetMax = new Vector2(-16, -66);
        viewport.gameObject.AddComponent<RectMask2D>();
        scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 24f;
        var contentGo = new GameObject("Content", typeof(RectTransform));
        contentGo.transform.SetParent(viewport.transform, false);
        content = (RectTransform)contentGo.transform;
        content.anchorMin = new Vector2(0, 1);
        content.anchorMax = new Vector2(1, 1);
        content.pivot = new Vector2(0.5f, 1);
        content.sizeDelta = new Vector2(-20, 0);
        scroll.content = content;
        search = MakeSearch(panel.transform);
        status = MakeLabel("Status", panel.transform, "", 12, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(254, 20), new Vector2(300, 22));
        status.rectTransform.anchorMin = status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);
        status.rectTransform.anchoredPosition = new Vector2(254, 20);
        root.SetActive(false);
    }

    void Rebuild(MemoryContact[] contacts)
    {
        foreach (var card in cards) if (card != null) Destroy(card);
        cards.Clear();
        var entries = new List<Entry>();
        if (contacts != null)
            foreach (var contact in contacts)
            {
                if (contact == null) continue;
                var notes = contact.notes ?? System.Array.Empty<MemoryNote>();
                foreach (var note in notes)
                    if (note != null && !string.IsNullOrEmpty(note.text)) entries.Add(new Entry { contact = contact, note = note });
            }
        entries.Sort((a, b) => b.note.at.CompareTo(a.note.at));
        var seek = (query ?? "").Trim();
        if (seek.Length > 0)
            entries = entries.FindAll((entry) =>
                (entry.note.text ?? "").IndexOf(seek, System.StringComparison.OrdinalIgnoreCase) >= 0
                || (entry.contact.name ?? "").IndexOf(seek, System.StringComparison.OrdinalIgnoreCase) >= 0
                || (entry.contact.id ?? "").IndexOf(seek, System.StringComparison.OrdinalIgnoreCase) >= 0);

        var y = -4f;
        if (entries.Count == 0)
        {
            var empty = MakeLabel("Empty", content, seek.Length > 0 ? "没有匹配的记忆。" : "还没有可读取的记忆。", 14, new Color(0.44f, 0.49f, 0.53f), TextAnchor.UpperLeft, new Vector2(4, y), new Vector2(500, 24));
            cards.Add(empty.gameObject);
            content.sizeDelta = new Vector2(content.sizeDelta.x, 40);
            return;
        }
        foreach (var entry in entries)
        {
            var card = MakeImage("MemoryEntry", content, new Color(0.94f, 0.96f, 0.965f, 0.96f));
            var rt = card.rectTransform;
            rt.anchorMin = new Vector2(0, 1);
            rt.anchorMax = new Vector2(1, 1);
            rt.pivot = new Vector2(0.5f, 1);
            rt.sizeDelta = new Vector2(-8, 54f);
            rt.anchoredPosition = new Vector2(0, y);
            var who = string.IsNullOrEmpty(entry.contact.name) ? entry.contact.id : entry.contact.name;
            var when = entry.note.at > 0
                ? System.DateTimeOffset.FromUnixTimeMilliseconds(entry.note.at).ToLocalTime().ToString("MM-dd HH:mm")
                : "无时间";
            MakeLabel("Meta", card.transform, when + "  ·  " + who, 11, new Color(0.42f, 0.48f, 0.55f), TextAnchor.MiddleLeft, new Vector2(12, -5), new Vector2(-80, 18));
            var noteText = MakeLabel("Note", card.transform, entry.note.text, 13, Ink, TextAnchor.UpperLeft, new Vector2(12, -24), new Vector2(-80, 26));
            noteText.horizontalOverflow = HorizontalWrapMode.Wrap;
            var forget = MakeButton("ForgetNote", card.transform, "×", new Color(0.75f, 0.28f, 0.28f, 1f), Cream);
            var fr = (RectTransform)forget.transform;
            fr.anchorMin = fr.anchorMax = new Vector2(1, 1);
            fr.pivot = new Vector2(1, 1);
            fr.sizeDelta = new Vector2(24, 24);
            fr.anchoredPosition = new Vector2(-8, -8);
            var id = entry.contact.id;
            var text = entry.note.text;
            forget.onClick.AddListener(() =>
            {
                if (bridge != null)
                {
                    bridge.UiForgetMemory(id, text);
                    shownSignature = "";
                }
            });
            cards.Add(card.gameObject);
            y -= 62f;
        }
        content.sizeDelta = new Vector2(content.sizeDelta.x, Mathf.Max(40f, -y + 28f));
    }

    InputField MakeSearch(Transform parent)
    {
        var bg = MakeImage("Search", parent, new Color(1f, 1f, 1f, 0.96f));
        var br = bg.rectTransform;
        br.anchorMin = br.anchorMax = new Vector2(0, 0);
        br.pivot = new Vector2(0, 0);
        br.sizeDelta = new Vector2(220, 32);
        br.anchoredPosition = new Vector2(18, 14);
        var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
        textGo.transform.SetParent(br, false);
        var tr = (RectTransform)textGo.transform;
        tr.anchorMin = Vector2.zero;
        tr.anchorMax = Vector2.one;
        tr.offsetMin = new Vector2(10, 4);
        tr.offsetMax = new Vector2(-10, -4);
        var text = textGo.GetComponent<Text>();
        text.font = font;
        text.fontSize = 12;
        text.color = Ink;
        text.alignment = TextAnchor.MiddleLeft;
        var placeholderGo = new GameObject("Placeholder", typeof(RectTransform), typeof(Text));
        placeholderGo.transform.SetParent(br, false);
        var pr = (RectTransform)placeholderGo.transform;
        pr.anchorMin = Vector2.zero;
        pr.anchorMax = Vector2.one;
        pr.offsetMin = new Vector2(10, 4);
        pr.offsetMax = new Vector2(-10, -4);
        var placeholder = placeholderGo.GetComponent<Text>();
        placeholder.font = font;
        placeholder.fontSize = 12;
        placeholder.color = new Color(0.55f, 0.60f, 0.66f);
        placeholder.text = "搜索记忆…";
        placeholder.raycastTarget = false;
        var field = bg.gameObject.AddComponent<InputField>();
        field.transition = Selectable.Transition.None;
        field.targetGraphic = bg;
        field.textComponent = text;
        field.placeholder = placeholder;
        field.lineType = InputField.LineType.SingleLine;
        field.onValueChanged.AddListener(value =>
        {
            query = value ?? "";
            shownSignature = "";
        });
        return field;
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

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
