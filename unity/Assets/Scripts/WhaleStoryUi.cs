using System.Collections.Generic;
using System.Text.RegularExpressions;
using UnityEngine;
using UnityEngine.UI;

public class WhaleStoryUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    Text body;
    Text status;
    RectTransform listRoot;
    Text listStatus;
    readonly List<GameObject> rows = new List<GameObject>();
    string shownSignature = null;
    string selected = "";
    string query = "";
    InputField search;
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
            selected = "";
            bridge?.UiLoadStoryList();
        }
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (status != null) status.text = bridge.UiStoryStatus;
        var items = bridge.UiStoryItems;
        var keys = bridge.UiStoryKeys;
        // 列表接口只给 chats、不带时间；这里补一轮「每条故事的 updatedAt」只读请求
        if (keys != null && keys.Length > 0 && !bridge.UiStoryTimesReady) bridge.UiLoadStoryTimes();
        var signature = (items == null
                ? ""
                : string.Join("|", System.Array.ConvertAll(items, (item) => item == null ? "" : item.key + ":" + item.updatedAt)))
            + "##" + (keys == null ? 0 : keys.Length)
            + "##" + (keys == null || keys.Length == 0 ? "" : keys[0])
            + "##" + (bridge.UiStoryTimesReady ? "T" : "N")
            + "##" + query;
        if (signature != shownSignature)
        {
            shownSignature = signature;
            RebuildList(items, bridge.UiStoryKeys);
        }
        // 打开故事页先自动选中最近一条，不让人面对空白正文。
        if (string.IsNullOrEmpty(selected))
        {
            var first = items != null && items.Length > 0 ? items[0]?.key : (keys != null && keys.Length > 0 ? keys[0] : null);
            if (!string.IsNullOrEmpty(first))
            {
                selected = first;
                bridge.UiLoadStory(first);
            }
        }
        var story = bridge.UiStory;
        if (body != null && story != null)
        {
            var text = "";
            var updatedMs = story.updatedAtMs > 0 ? story.updatedAtMs : story.updatedAt;
            if (updatedMs > 0)
            {
                text += "更新于 " + System.DateTimeOffset.FromUnixTimeMilliseconds(updatedMs).ToLocalTime().ToString("yyyy-MM-dd HH:mm");
                if (story.version > 0) text += "  ·  第 " + story.version + " 版";
                text += "\n\n";
            }
            if (!string.IsNullOrEmpty(story.self)) text += "<b><color=#2A6E8F>【我】</color></b>\n" + story.self + "\n\n";
            if (!string.IsNullOrEmpty(story.relationship)) text += "<b><color=#2A6E8F>【我们】</color></b>\n" + story.relationship + "\n\n";
            if (!string.IsNullOrEmpty(story.now)) text += "<b><color=#2A6E8F>【此刻】</color></b>\n" + story.now + "\n\n";
            if (!string.IsNullOrEmpty(story.life)) text += "<b><color=#2A6E8F>【生活】</color></b>\n" + story.life + "\n\n";
            if (!string.IsNullOrEmpty(story.world)) text += "<b><color=#2A6E8F>【世界】</color></b>\n" + story.world + "\n\n";
            if (story.episodes != null && story.episodes.Length > 0)
            {
                text += "<b><color=#2A6E8F>【最近发生】</color></b>\n";
                foreach (var episode in story.episodes)
                {
                    if (episode == null) continue;
                    var stamp = updatedMs > 0 ? System.DateTimeOffset.FromUnixTimeMilliseconds(updatedMs).ToLocalTime().ToString("MM-dd") : "";
                    text += "· " + (string.IsNullOrEmpty(episode.title) ? "一件小事" : episode.title);
                    if (!string.IsNullOrEmpty(stamp)) text += "  ·  " + stamp;
                    text += "\n";
                }
            }
            text = CleanMarkdown(text);
            if (body.text != text) body.text = text;
        }
    }

    void RebuildList(StoryChatItem[] items, string[] fallbackKeys)
    {
        foreach (var row in rows) if (row != null) Destroy(row);
        rows.Clear();
        var list = new System.Collections.Generic.List<StoryChatItem>();
        if (items != null && items.Length > 0)
        {
            foreach (var item in items) if (item != null && !string.IsNullOrEmpty(item.key)) list.Add(item);
        }
        else if (fallbackKeys != null)
        {
            foreach (var key in fallbackKeys)
                if (!string.IsNullOrEmpty(key)) list.Add(new StoryChatItem { key = key, label = key, updatedAt = 0 });
        }
        var seek = (query ?? "").Trim();
        if (seek.Length > 0)
            list = list.FindAll((item) => (item.label ?? "").IndexOf(seek, System.StringComparison.OrdinalIgnoreCase) >= 0
                                          || (item.key ?? "").IndexOf(seek, System.StringComparison.OrdinalIgnoreCase) >= 0);
        // 按更新时间倒序（新的在最上面）；还没拿到时间的排最后
        list.Sort((a, b) => StampOf(b).CompareTo(StampOf(a)));
        var y = 0f;
        foreach (var item in list)
        {
            var image = MakeImage("StoryKey", listRoot, new Color(0.925f, 0.937f, 0.945f, 1f));
            var rt = image.rectTransform;
            rt.anchorMin = new Vector2(0, 1);
            rt.anchorMax = new Vector2(1, 1);
            rt.pivot = new Vector2(0, 1);
            rt.sizeDelta = new Vector2(0, 42);
            rt.anchoredPosition = new Vector2(0, y);
            var button = image.gameObject.AddComponent<Button>();
            button.targetGraphic = image;
            var title = string.IsNullOrEmpty(item.label) ? item.key : item.label;
            MakeLabel("Label", image.transform, title, 12, Ink, TextAnchor.MiddleLeft, new Vector2(8, -3), new Vector2(-16, 20));
            long stamp = item.updatedAt;
            if (stamp <= 0 && bridge != null) stamp = bridge.UiStoryTime(item.key);
            var when = stamp > 0
                ? System.DateTimeOffset.FromUnixTimeMilliseconds(stamp).ToLocalTime().ToString("MM-dd HH:mm")
                : "还没有时间标注";
            MakeLabel("When", image.transform, when, 10, new Color(0.55f, 0.60f, 0.66f), TextAnchor.MiddleLeft, new Vector2(8, -22), new Vector2(-16, 16));
            var captured = item.key;
            button.onClick.AddListener(() => { selected = captured; bridge?.UiLoadStory(captured); });
            rows.Add(image.gameObject);
            y -= 46f;
        }
        listRoot.sizeDelta = new Vector2(listRoot.sizeDelta.x, Mathf.Max(200f, -y));
    }

    long StampOf(StoryChatItem item)
    {
        if (item == null) return 0;
        if (item.updatedAt > 0) return item.updatedAt;
        return bridge != null ? bridge.UiStoryTime(item.key) : 0;
    }

    void Build()
    {
        var canvasGo = new GameObject("StoryCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 186;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        var dim = MakeImage("Dim", canvasGo.transform, new Color(0.25f, 0.25f, 0.24f, 0.45f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, new Color(1f, 1f, 1f, 1f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(760, 620);

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.72f));
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.sizeDelta = new Vector2(0, 58);
        MakeLabel("Title", hr, "故事", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(160, 30));
        var close = MakeButton("Close", hr, "关闭", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        var cr = (RectTransform)close.transform;
        cr.anchorMin = cr.anchorMax = new Vector2(1, 0.5f);
        cr.pivot = new Vector2(1, 0.5f);
        cr.sizeDelta = new Vector2(64, 28);
        cr.anchoredPosition = new Vector2(-14, 0);
        close.onClick.AddListener(Toggle);

        var left = MakeImage("List", panel.transform, new Color(0.96f, 0.965f, 0.95f, 1f));
        var lr = left.rectTransform;
        lr.anchorMin = new Vector2(0, 0);
        lr.anchorMax = new Vector2(0, 1);
        lr.pivot = new Vector2(0, 0.5f);
        lr.sizeDelta = new Vector2(210, -112);
        lr.anchoredPosition = new Vector2(14, -28);
        var leftScroll = left.gameObject.AddComponent<ScrollRect>();
        leftScroll.horizontal = false;
        leftScroll.vertical = true;
        leftScroll.movementType = ScrollRect.MovementType.Clamped;
        leftScroll.scrollSensitivity = 22f;
        listRoot = new GameObject("ListContent", typeof(RectTransform)).GetComponent<RectTransform>();
        listRoot.SetParent(left.transform, false);
        listRoot.anchorMin = new Vector2(0, 1);
        listRoot.anchorMax = new Vector2(1, 1);
        listRoot.pivot = new Vector2(0.5f, 1);
        listRoot.sizeDelta = new Vector2(-8, 300);
        listRoot.anchoredPosition = new Vector2(0, -4);
        leftScroll.content = listRoot;
        leftScroll.viewport = lr;
        left.gameObject.AddComponent<RectMask2D>();

        var right = MakeImage("Body", panel.transform, new Color(0.985f, 0.98f, 0.972f, 1f));
        var rr = right.rectTransform;
        rr.anchorMin = new Vector2(0, 0);
        rr.anchorMax = new Vector2(1, 1);
        rr.offsetMin = new Vector2(232, 64);
        rr.offsetMax = new Vector2(-14, -66);
        right.gameObject.AddComponent<RectMask2D>();
        var rightScroll = right.gameObject.AddComponent<ScrollRect>();
        rightScroll.horizontal = false;
        rightScroll.vertical = true;
        rightScroll.movementType = ScrollRect.MovementType.Clamped;
        var content = new GameObject("BodyContent", typeof(RectTransform), typeof(Text), typeof(ContentSizeFitter));
        content.transform.SetParent(right.transform, false);
        var crt = (RectTransform)content.transform;
        crt.anchorMin = new Vector2(0, 1);
        crt.anchorMax = new Vector2(1, 1);
        crt.pivot = new Vector2(0.5f, 1);
        crt.sizeDelta = new Vector2(-24, 0);
        body = content.GetComponent<Text>();
        body.font = font;
        body.fontSize = 13;
        body.color = Ink;
        body.alignment = TextAnchor.UpperLeft;
        body.horizontalOverflow = HorizontalWrapMode.Wrap;
        body.verticalOverflow = VerticalWrapMode.Overflow;
        body.text = "从左边选一条故事。";
        content.GetComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
        rightScroll.content = crt;

        var footer = MakeImage("Footer", panel.transform, new Color(1f, 1f, 1f, 0.985f));
        var ftr = footer.rectTransform;
        ftr.anchorMin = new Vector2(0, 0);
        ftr.anchorMax = new Vector2(1, 0);
        ftr.pivot = new Vector2(0.5f, 0);
        ftr.sizeDelta = new Vector2(0, 56);
        ftr.anchoredPosition = Vector2.zero;

        search = MakeSearch(panel.transform);
        var refresh = MakeButton("Refresh", panel.transform, "\u5237\u65b0", Blue, Cream);
        PlaceBottom(refresh, 232, 16, 90, 32);
        refresh.onClick.AddListener(() => bridge?.UiLoadStoryList());
        status = MakeLabel("Status", panel.transform, "", 12, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(16, 16), new Vector2(360, 20));
        status.rectTransform.anchorMin = status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);
        status.rectTransform.anchoredPosition = new Vector2(340, 22);   // 挪到刷新按钮右侧，别再被列表压住
        root.SetActive(false);
    }

    InputField MakeSearch(Transform parent)
    {
        var bg = MakeImage("Search", parent, new Color(1f, 1f, 1f, 0.96f));
        var br = bg.rectTransform;
        br.anchorMin = br.anchorMax = new Vector2(0, 0);
        br.pivot = new Vector2(0, 0);
        br.sizeDelta = new Vector2(200, 30);
        br.anchoredPosition = new Vector2(14, 16);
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
        placeholder.text = "搜索故事…";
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
            shownSignature = null;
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
