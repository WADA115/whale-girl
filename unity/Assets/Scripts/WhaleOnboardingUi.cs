using UnityEngine;
using UnityEngine.UI;

/// <summary>第一次启动的引导：不再让用户自己猜服务、QQ 和形象该从哪里开始。</summary>
public class WhaleOnboardingUi : MonoBehaviour
{
    const string SeenKey = "whale.onboarded.v1";
    WhaleBridge bridge;
    Font font;
    GameObject root;
    Text coreState;
    Text serviceState;
    bool built;

    public void Init(WhaleBridge owner)
    {
        bridge = owner;
        font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 15);
        if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        if (PlayerPrefs.GetInt(SeenKey, 0) == 1) return;
        Invoke(nameof(Show), 1.2f);
    }

    void Update()
    {
        if (!built || root == null || !root.activeSelf || bridge == null) return;
        if (coreState != null) coreState.text = "核心：" + bridge.State;
        if (serviceState != null) serviceState.text = "服务：" + (string.IsNullOrEmpty(bridge.UiServiceStatus) ? "未读取" : bridge.UiServiceStatus);
    }

    void Show()
    {
        if (PlayerPrefs.GetInt(SeenKey, 0) == 1) return;
        if (!built) Build();
        root.SetActive(true);
        root.transform.SetAsLastSibling();
        bridge?.UiLoadServices();
    }

    void Finish()
    {
        PlayerPrefs.SetInt(SeenKey, 1);
        PlayerPrefs.Save();
        if (root != null) root.SetActive(false);
    }

    void Build()
    {
        built = true;
        var go = new GameObject("OnboardingCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = go.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 250;
        WhaleNativeUi.ConfigureScaler(go.GetComponent<CanvasScaler>());
        root = go;

        var dim = MakeImage(go.transform, "Dim", new Color(0.02f, 0.04f, 0.06f, 0.62f));
        Stretch(dim.rectTransform);
        var panel = MakeImage(go.transform, "Panel", new Color(1f, 1f, 1f, 0.99f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(760, 590);

        Label(panel.transform, "欢迎来到 WhaleGirl", 24, new Color(0.12f, 0.16f, 0.22f, 1f), new Vector2(26, -28), new Vector2(680, 34));
        Label(panel.transform, "先把三件事对上，以后就只需要和她说话。", 13, new Color(0.42f, 0.48f, 0.55f, 1f), new Vector2(26, -68), new Vector2(680, 22));

        Section(panel.transform, "1  连接核心和模型", 100,
            "核心在 3201，模型网关在 3202。如果这里是「核心已连接」，说明本地聊天已经能用。");
        coreState = Label(panel.transform, "核心：等待连接…", 13, new Color(0.24f, 0.53f, 0.60f, 1f), new Vector2(26, -162), new Vector2(680, 20));

        Section(panel.transform, "2  如果要接 QQ", 192,
            "先登录 QQ，再点下面的「启动全部服务」。QQ 没登录时不会反复拉起任何窗口。");
        serviceState = Label(panel.transform, "服务：未读取", 12, new Color(0.42f, 0.48f, 0.55f, 1f), new Vector2(26, -254), new Vector2(680, 20));

        Section(panel.transform, "3  选择她的形象", 284,
            "角色 → 选择模型/图片。支持 Live2D 的 .model3.json，也支持 PNG/JPG，模型会自动适配位置和大小。");

        Section(panel.transform, "4  随时可以重新看", 376,
            "按 F1 打开设置。遇到问题先看服务页，不要连续重开程序。");

        var start = MakeButton(panel.transform, "启动全部服务", new Color(0.369f, 0.576f, 0.675f, 1f), new Color(0.984f, 0.969f, 0.945f, 1f));
        PlaceBottom(start, 26, 22, 150, 36);
        start.onClick.AddListener(() =>
        {
            bridge?.UiStartAll();
            if (serviceState != null) serviceState.text = "服务：启动中…";
        });

        var openServices = MakeButton(panel.transform, "打开服务页", new Color(0.94f, 0.95f, 0.96f, 1f), new Color(0.12f, 0.16f, 0.22f, 1f));
        PlaceBottom(openServices, 188, 22, 130, 36);
        openServices.onClick.AddListener(() =>
        {
            if (root != null) root.SetActive(false);
            var ui = FindObjectOfType<WhaleServiceUi>();
            if (ui != null) ui.Toggle();
        });

        var character = MakeButton(panel.transform, "打开角色页", new Color(0.94f, 0.95f, 0.96f, 1f), new Color(0.12f, 0.16f, 0.22f, 1f));
        PlaceBottom(character, 330, 22, 130, 36);
        character.onClick.AddListener(() =>
        {
            if (root != null) root.SetActive(false);
            var ui = FindObjectOfType<WhaleCharacterUi>();
            if (ui != null) ui.Toggle();
        });

        var done = MakeButton(panel.transform, "知道了，开始", new Color(0.369f, 0.576f, 0.675f, 1f), new Color(0.984f, 0.969f, 0.945f, 1f));
        PlaceBottom(done, 472, 22, 140, 36);
        done.onClick.AddListener(Finish);

        var later = MakeButton(panel.transform, "先看看", new Color(1f, 1f, 1f, 0.9f), new Color(0.42f, 0.48f, 0.55f, 1f));
        PlaceBottom(later, 624, 22, 110, 36);
        later.onClick.AddListener(Finish);
        root.SetActive(false);
    }

    void Section(Transform parent, string title, float y, string body)
    {
        Label(parent, title, 16, new Color(0.14f, 0.28f, 0.36f, 1f), new Vector2(26, -y), new Vector2(680, 24));
        Label(parent, body, 12, new Color(0.42f, 0.48f, 0.55f, 1f), new Vector2(26, -y - 26), new Vector2(680, 44));
    }

    Image MakeImage(Transform parent, string name, Color color)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = color;
        return image;
    }

    Text Label(Transform parent, string value, int size, Color color, Vector2 pos, Vector2 box)
    {
        var go = new GameObject("Label", typeof(RectTransform), typeof(Text));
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
        text.alignment = TextAnchor.UpperLeft;
        text.raycastTarget = false;
        return text;
    }

    Button MakeButton(Transform parent, string label, Color bg, Color fg)
    {
        var go = new GameObject("Button", typeof(RectTransform), typeof(Image), typeof(Button));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = bg;
        var button = go.GetComponent<Button>();
        button.targetGraphic = image;
        var text = Label(go.transform, label, 13, fg, Vector2.zero, new Vector2(0, 0));
        text.rectTransform.anchorMin = Vector2.zero;
        text.rectTransform.anchorMax = Vector2.one;
        text.rectTransform.pivot = new Vector2(0.5f, 0.5f);
        text.rectTransform.offsetMin = Vector2.zero;
        text.rectTransform.offsetMax = Vector2.zero;
        text.alignment = TextAnchor.MiddleCenter;
        return button;
    }

    static void PlaceBottom(Button button, float x, float y, float w, float h)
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
