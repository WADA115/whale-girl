using System.Text;
using UnityEngine;
using UnityEngine.UI;

public class WhaleSelfUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    Text body;
    Text status;
    bool open;
    string signature = "";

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
            bridge?.UiLoadSelfModel();
        }
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (status != null) status.text = bridge.UiSelfModelStatus;
        var data = bridge.UiSelfModel;
        var sig = BuildText(data);
        if (body != null && sig != signature)
        {
            signature = sig;
            body.text = sig;
        }
    }

    string BuildText(SelfModelResp data)
    {
        if (data == null) return "正在读她自己的看法…\n\n（如果一直空着，先把核心和 /api/self-model 启起来）";
        var sb = new StringBuilder();
        if (data.versions != null && data.versions.Length > 0)
        {
            var latest = data.versions[data.versions.Length - 1];
            sb.Append("<color=#5E8896>最近一次变化  ")
              .Append(System.DateTimeOffset.FromUnixTimeMilliseconds(latest.at).ToLocalTime().ToString("MM-dd HH:mm"))
              .Append("</color>\n\n");
        }
        if (data.hotConcerns != null && data.hotConcerns.Length > 0 && !string.IsNullOrEmpty(data.hotConcerns[0].text))
        {
            sb.Append("<color=#5E8896>她现在还惦记着：</color>").Append(data.hotConcerns[0].text).Append("\n\n");
        }
        else
        {
            sb.Append("<color=#5E8896>她这两天没有特别挂心的事。</color>\n\n");
        }
        AddList(sb, "她最近相信什么", data.beliefs);
        AddList(sb, "她更确定的事", data.values);
        AddList(sb, "她怎么理解这一段", data.narrative);
        AddList(sb, "她放不下的事", data.hotConcerns ?? data.concerns);
        AddList(sb, "她心里还有点冲突", data.tensions);
        if (data.versions != null && data.versions.Length > 0)
        {
            sb.AppendLine("【历史】");
            for (var i = data.versions.Length - 1; i >= 0 && i >= data.versions.Length - 6; i--)
            {
                var v = data.versions[i];
                sb.Append("· ").Append(v.label).Append("  ")
                  .Append(System.DateTimeOffset.FromUnixTimeMilliseconds(v.at).ToLocalTime().ToString("MM-dd HH:mm"))
                  .AppendLine();
            }
        }
        if (sb.Length == 0) sb.Append("她还没有形成新的看法。\n\n可以先在「内心 → 复盘」让她想一会儿。");
        return sb.ToString().Trim();
    }

    static string HeatWord(float heat)
    {
        if (heat >= 0.7f) return "最近总想起";
        if (heat >= 0.5f) return "一直惦记着";
        if (heat >= 0.3f) return "偶尔会想起来";
        return "快放下了";
    }

    static void AddList(StringBuilder sb, string title, SelfItem[] items)
    {
        if (items == null || items.Length == 0) return;
        sb.Append("<b><color=#2A6E8F>【").Append(title).AppendLine("】</color></b>");
        foreach (var item in items)
        {
            if (item == null || string.IsNullOrEmpty(item.text)) continue;
            sb.Append("· ").Append(item.text);
            if (item.effectiveHeat > 0f) sb.Append("  <color=#83AAB4>").Append(HeatWord(item.effectiveHeat)).Append("</color>");
            sb.AppendLine();
        }
        sb.AppendLine();
    }

    void Build()
    {
        var canvasGo = new GameObject("SelfCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 193;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        var dim = MakeImage("Dim", canvasGo.transform, new Color(0f, 0f, 0f, 0.35f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, Color.white);
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(680, 660);

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.86f));
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.sizeDelta = new Vector2(0, 58);
        MakeLabel("Title", hr, "她", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(180, 30));
        var close = MakeButton("Close", hr, "关闭", Danger, Cream);
        PlaceRight(close, 14, -14, 64, 28);
        close.onClick.AddListener(Toggle);
        var refresh = MakeButton("Refresh", hr, "刷新", Blue, Cream);
        PlaceRight(refresh, 86, -14, 64, 28);
        refresh.onClick.AddListener(() => bridge?.UiLoadSelfModel());

        var viewport = MakeImage("Viewport", panel.transform, new Color(0.99f, 0.985f, 0.97f, 1f));
        var vr = viewport.rectTransform;
        vr.anchorMin = Vector2.zero;
        vr.anchorMax = Vector2.one;
        vr.offsetMin = new Vector2(16, 62);
        vr.offsetMax = new Vector2(-16, -66);
        viewport.gameObject.AddComponent<RectMask2D>();
        var scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 26f;
        var content = new GameObject("Content", typeof(RectTransform), typeof(Text), typeof(ContentSizeFitter));
        content.transform.SetParent(viewport.transform, false);
        var crt = (RectTransform)content.transform;
        crt.anchorMin = new Vector2(0, 1);
        crt.anchorMax = new Vector2(1, 1);
        crt.pivot = new Vector2(0.5f, 1);
        crt.sizeDelta = new Vector2(-24, 0);
        crt.anchoredPosition = new Vector2(0, -8);
        body = content.GetComponent<Text>();
        body.font = font;
        body.fontSize = 14;
        body.color = Ink;
        body.alignment = TextAnchor.UpperLeft;
        body.horizontalOverflow = HorizontalWrapMode.Wrap;
        body.verticalOverflow = VerticalWrapMode.Overflow;
        body.text = "正在读她自己的看法…";
        content.GetComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
        scroll.content = crt;

        var footer = MakeImage("Footer", panel.transform, new Color(1f, 1f, 1f, 0.985f));
        var fr = footer.rectTransform;
        fr.anchorMin = new Vector2(0, 0);
        fr.anchorMax = new Vector2(1, 0);
        fr.pivot = new Vector2(0.5f, 0);
        fr.sizeDelta = new Vector2(0, 58);
        fr.anchoredPosition = Vector2.zero;

        var drop = MakeButton("DropConcern", panel.transform, "放下最热的一条", Blue, Cream);
        var dr = (RectTransform)drop.transform;
        dr.anchorMin = dr.anchorMax = new Vector2(0, 0);
        dr.pivot = new Vector2(0, 0);
        dr.sizeDelta = new Vector2(140, 32);
        dr.anchoredPosition = new Vector2(18, 16);
        drop.onClick.AddListener(() =>
        {
            var list = bridge?.UiSelfModel?.hotConcerns;
            if (list != null && list.Length > 0 && list[0] != null) bridge.UiResolveSelfConcern(list[0].id);
        });
        status = MakeLabel("Status", panel.transform, "", 12, Muted, TextAnchor.MiddleLeft, new Vector2(174, 16), new Vector2(420, 20));
        status.rectTransform.anchorMin = status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);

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
