using UnityEngine;
using UnityEngine.UI;

public class WhaleCharacterUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    Text status;
    InputField nameField;
    InputField identity;
    InputField drive;
    InputField voice;
    InputField world;
    InputField boundaries;
    InputField selfImage;
    InputField avatarPath;
    InputField avatarCredit;
    InputField examples;
    Text modelNameLabel;
    Text actionStateLabel;
    ScrollRect characterScroll;
    float nextSync;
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
        if (open)
        {
            Populate();
            bridge?.UiLoadCharacter();
            nextSync = Time.time + 1.2f;
        }
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (status != null) status.text = bridge.UiCharacterStatus;
        if (modelNameLabel != null)
        {
            var view = FindObjectOfType<WhaleAvatarView>();
            modelNameLabel.text = "当前模型：" + (view != null ? view.CurrentDisplayName : "");
        }
        if (actionStateLabel != null)
        {
            var view = FindObjectOfType<WhaleAvatarView>();
            actionStateLabel.text = "动作状态：" + (view != null ? view.CurrentActionState : "default");
        }
        if (open) Populate();
        if (Time.time >= nextSync)
        {
            nextSync = Time.time + 2f;
            Populate();
        }
    }

    void Populate()
    {
        var card = bridge?.UiCharacter;
        if (card == null) return;
        if (nameField != null && !nameField.isFocused) nameField.text = card.name ?? "";
        if (identity != null && !identity.isFocused) identity.text = card.identity ?? "";
        if (drive != null && !drive.isFocused) drive.text = card.drive ?? "";
        if (voice != null && !voice.isFocused) voice.text = Join(card.voice);
        if (world != null && !world.isFocused) world.text = Join(card.world);
        if (boundaries != null && !boundaries.isFocused) boundaries.text = Join(card.boundaries);
        if (selfImage != null && !selfImage.isFocused) selfImage.text = card.selfImage ?? "";
        if (avatarPath != null && !avatarPath.isFocused) avatarPath.text = card.avatarImage ?? "";
        if (avatarCredit != null && !avatarCredit.isFocused) avatarCredit.text = card.avatarCredit ?? "";
        if (examples != null && !examples.isFocused) examples.text = Join(card.examples);
    }

    static string Join(string[] values) => values == null ? "" : string.Join("\n", values);
    static string[] Split(string text) => string.IsNullOrWhiteSpace(text) ? System.Array.Empty<string>() : text.Split('\n');

    void ApplyAvatar()
    {
        var source = avatarPath != null ? avatarPath.text.Trim() : "";
        var view = FindObjectOfType<WhaleAvatarView>();
        if (view != null) view.Reload(source);
        Save();
    }

    void Save()
    {
        if (bridge == null) return;
        var old = bridge.UiCharacter;
        var card = new CharacterCard
        {
            name = nameField != null ? nameField.text : "",
            identity = identity != null ? identity.text : "",
            drive = drive != null ? drive.text : "",
            voice = Split(voice != null ? voice.text : ""),
            world = Split(world != null ? world.text : ""),
            boundaries = Split(boundaries != null ? boundaries.text : ""),
            views = old != null ? old.views : System.Array.Empty<string>(),
            taste = old != null ? old.taste : System.Array.Empty<string>(),
            line = old != null ? old.line : System.Array.Empty<string>(),
            selfImage = selfImage != null ? selfImage.text : "",
            avatarImage = avatarPath != null ? avatarPath.text : "",
            avatarCredit = avatarCredit != null ? avatarCredit.text : "",
            examples = Split(examples != null ? examples.text : "")
        };
        bridge.UiSaveCharacter(card);
    }

    void Build()
    {
        var canvasGo = new GameObject("CharacterCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 180;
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
        MakeLabel("Title", hr, "角色卡", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(220, 30));
        var close = MakeButton("Close", hr, "关闭", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        PlaceRight(close, 14, 0, 64, 28);
        close.onClick.AddListener(Toggle);
        var memory = MakeButton("Memory", hr, "记忆", new Color(0.478f, 0.596f, 0.663f, 1f), Cream);
        PlaceRight(memory, 86, 0, 64, 28);
        memory.onClick.AddListener(() => { if (open) Toggle(); var ui = FindObjectOfType<WhaleMemoryUi>(); if (ui != null) ui.Toggle(); });
        var mind = MakeButton("Mind", hr, "内心", new Color(0.478f, 0.596f, 0.663f, 1f), Cream);
        PlaceRight(mind, 158, 0, 64, 28);
        mind.onClick.AddListener(() => { if (open) Toggle(); var ui = FindObjectOfType<WhaleMindUi>(); if (ui != null) ui.Toggle(); });
        var story = MakeButton("Story", hr, "故事", new Color(0.478f, 0.596f, 0.663f, 1f), Cream);
        PlaceRight(story, 230, 0, 64, 28);
        story.onClick.AddListener(() => { if (open) Toggle(); var ui = FindObjectOfType<WhaleStoryUi>(); if (ui != null) ui.Toggle(); });
        var discover = MakeButton("Discover", hr, "发现", new Color(0.478f, 0.596f, 0.663f, 1f), Cream);
        PlaceRight(discover, 302, 0, 64, 28);
        discover.onClick.AddListener(() => { if (open) Toggle(); var ui = FindObjectOfType<WhaleDiscoverUi>(); if (ui != null) ui.Toggle(); });
        var relations = MakeButton("Relations", hr, "关系", new Color(0.478f, 0.596f, 0.663f, 1f), Cream);
        PlaceRight(relations, 374, 0, 64, 28);
        relations.onClick.AddListener(() => { if (open) Toggle(); var ui = FindObjectOfType<WhaleRelationsUi>(); if (ui != null) ui.Toggle(); });

        var viewport = MakeImage("Viewport", panel.transform, new Color(1, 1, 1, 0.01f));
        var vr = viewport.rectTransform;
        vr.anchorMin = new Vector2(0, 0);
        vr.anchorMax = new Vector2(1, 1);
        vr.offsetMin = new Vector2(16, 66);
        vr.offsetMax = new Vector2(-16, -66);
        viewport.gameObject.AddComponent<RectMask2D>();
        var scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 26f;
        var content = new GameObject("Content", typeof(RectTransform));
        content.transform.SetParent(viewport.transform, false);
        var cr = (RectTransform)content.transform;
        cr.anchorMin = new Vector2(0, 1);
        cr.anchorMax = new Vector2(1, 1);
        cr.pivot = new Vector2(0.5f, 1);
        cr.sizeDelta = new Vector2(0, 960);
        scroll.content = cr;
        var ct = content.transform;

        var y = -4f;
        nameField = Field(ct, "名字", bridge?.UiCharacter?.name ?? "", ref y, 36);
        identity = Field(ct, "身份 / 你是谁", bridge?.UiCharacter?.identity ?? "", ref y, 66, true);
        drive = Field(ct, "驱动力 / 想要什么", bridge?.UiCharacter?.drive ?? "", ref y, 56, true);
        voice = Field(ct, "说话方式，一行一个", Join(bridge?.UiCharacter?.voice), ref y, 58, true);
        world = Field(ct, "世界 / 我见过的", Join(bridge?.UiCharacter?.world), ref y, 58, true);
        boundaries = Field(ct, "边界 / 不会做什么", Join(bridge?.UiCharacter?.boundaries), ref y, 58, true);
        selfImage = Field(ct, "自我形象 / 她怎么看自己", bridge?.UiCharacter?.selfImage ?? "", ref y, 48, true);
        avatarPath = Field(ct, "形象：PNG/JPG 图片或 Live2D .model3.json（自动适配）", bridge?.UiCharacter?.avatarImage ?? "", ref y, 42, true);
        avatarCredit = Field(ct, "形象原型 / 作者 / 来源（显示在主界面）", bridge?.UiCharacter?.avatarCredit ?? "", ref y, 40);
        var pickAvatar = MakeButton("PickAvatar", ct, "选择模型/图片", Blue, Cream);
        var par = (RectTransform)pickAvatar.transform;
        par.anchorMin = par.anchorMax = new Vector2(0, 1);
        par.pivot = new Vector2(0, 1);
        par.sizeDelta = new Vector2(124, 30);
        par.anchoredPosition = new Vector2(0, y);
        pickAvatar.onClick.AddListener(() =>
        {
            WhaleModelPickerUi.Open(path =>
            {
                avatarPath.text = path ?? "";
                if (avatarCredit != null)
                {
                    var picked = !string.IsNullOrEmpty(WhaleModelPickerUi.LastPickedCredit)
                        ? WhaleModelPickerUi.LastPickedCredit
                        : WhaleModelLibrary.ReadCredit(path);
                    if (!string.IsNullOrEmpty(picked)) avatarCredit.text = picked;
                }
                ApplyAvatar();
            });
        });
        var applyAvatar = MakeButton("ApplyAvatar", ct, "应用形象", Blue, Cream);
        var aar = (RectTransform)applyAvatar.transform;
        aar.anchorMin = aar.anchorMax = new Vector2(0, 1);
        aar.pivot = new Vector2(0, 1);
        aar.sizeDelta = new Vector2(96, 30);
        aar.anchoredPosition = new Vector2(132, y);
        applyAvatar.onClick.AddListener(ApplyAvatar);
        var restoreAvatar = MakeButton("RestoreAvatar", ct, "恢复立绘", new Color(0.94f, 0.95f, 0.96f, 1f), Ink);
        var rar = (RectTransform)restoreAvatar.transform;
        rar.anchorMin = rar.anchorMax = new Vector2(0, 1);
        rar.pivot = new Vector2(0, 1);
        rar.sizeDelta = new Vector2(96, 30);
        rar.anchoredPosition = new Vector2(236, y);
        restoreAvatar.onClick.AddListener(() =>
        {
            avatarPath.text = "";
            var view = FindObjectOfType<WhaleAvatarView>();
            if (view != null) view.Reload("");
            Save();
        });
        y -= 42;
        var smaller = MakeButton("AvatarSmaller", ct, "缩小", Blue, Cream);
        PlaceTop(smaller, 0, y, 64, 26);
        smaller.onClick.AddListener(() => NudgeAvatar(-0.08f, 0, 0));
        var bigger = MakeButton("AvatarBigger", ct, "放大", Blue, Cream);
        PlaceTop(bigger, 72, y, 64, 26);
        bigger.onClick.AddListener(() => NudgeAvatar(0.08f, 0, 0));
        var left = MakeButton("AvatarLeft", ct, "左移", Blue, Cream);
        PlaceTop(left, 144, y, 64, 26);
        left.onClick.AddListener(() => NudgeAvatar(0, -0.18f, 0));
        var right = MakeButton("AvatarRight", ct, "右移", Blue, Cream);
        PlaceTop(right, 216, y, 64, 26);
        right.onClick.AddListener(() => NudgeAvatar(0, 0.18f, 0));
        var resetFit = MakeButton("AvatarResetFit", ct, "复位", new Color(0.94f, 0.95f, 0.96f, 1f), Ink);
        PlaceTop(resetFit, 288, y, 64, 26);
        resetFit.onClick.AddListener(() =>
        {
            var view = FindObjectOfType<WhaleAvatarView>();
            if (view != null) view.ResetAdjustment();
        });
        var saveFit = MakeButton("SaveAvatarFit", ct, "保存适配", new Color(0.90f, 0.95f, 0.96f, 1f), Ink);
        PlaceTop(saveFit, 360, y, 64, 26);
        saveFit.onClick.AddListener(() =>
        {
            var view = FindObjectOfType<WhaleAvatarView>();
            if (view != null)
            {
                view.SaveAdaptation();
                if (status != null) status.text = "模型适配已保存到 adapt.json";
            }
        });
        y -= 32;
        modelNameLabel = MakeLabel("ModelName", ct, "当前模型：" + (FindObjectOfType<WhaleAvatarView>()?.CurrentDisplayName ?? ""), 10, new Color(0.38f, 0.53f, 0.60f), TextAnchor.UpperLeft, new Vector2(0, y), new Vector2(0, 20));
        modelNameLabel.rectTransform.sizeDelta = new Vector2(0, 20);
        y -= 24;
        var expFace = MakeButton("ExpFace", ct, "脸红", new Color(0.97f, 0.90f, 0.91f, 1f), Ink);
        PlaceTop(expFace, 0, y, 64, 26);
        expFace.onClick.AddListener(() => FindObjectOfType<WhaleAvatarView>()?.PlayExpressionName("脸红"));
        var expHeart = MakeButton("ExpHeart", ct, "爱心眼", new Color(0.97f, 0.90f, 0.91f, 1f), Ink);
        PlaceTop(expHeart, 72, y, 64, 26);
        expHeart.onClick.AddListener(() => FindObjectOfType<WhaleAvatarView>()?.PlayExpressionName("爱心眼"));
        var expCry = MakeButton("ExpCry", ct, "流泪", new Color(0.90f, 0.94f, 0.98f, 1f), Ink);
        PlaceTop(expCry, 144, y, 64, 26);
        expCry.onClick.AddListener(() => FindObjectOfType<WhaleAvatarView>()?.PlayExpressionName("流泪"));
        var expAngry = MakeButton("ExpAngry", ct, "＞＜", new Color(0.96f, 0.93f, 0.90f, 1f), Ink);
        PlaceTop(expAngry, 216, y, 64, 26);
        expAngry.onClick.AddListener(() => FindObjectOfType<WhaleAvatarView>()?.PlayExpressionName("＞＜"));
        y -= 32;
        var actRaise = MakeButton("ActRaise", ct, "举手", new Color(0.91f, 0.95f, 0.96f, 1f), Ink);
        PlaceTop(actRaise, 0, y, 64, 26);
        actRaise.onClick.AddListener(() => FindObjectOfType<WhaleAvatarView>()?.PlayGesture("raised_hand"));
        var actFinger = MakeButton("ActFinger", ct, "竖手指", new Color(0.91f, 0.95f, 0.96f, 1f), Ink);
        PlaceTop(actFinger, 72, y, 64, 26);
        actFinger.onClick.AddListener(() => FindObjectOfType<WhaleAvatarView>()?.PlayGesture("finger_up"));
        var actDefault = MakeButton("ActDefault", ct, "默认手", new Color(0.91f, 0.95f, 0.96f, 1f), Ink);
        PlaceTop(actDefault, 144, y, 64, 26);
        actDefault.onClick.AddListener(() => FindObjectOfType<WhaleAvatarView>()?.PlayGesture("default"));
        var actDogtail = MakeButton("ActDogtail", ct, "狗尾草", new Color(0.91f, 0.95f, 0.96f, 1f), Ink);
        PlaceTop(actDogtail, 216, y, 64, 26);
        actDogtail.onClick.AddListener(() => FindObjectOfType<WhaleAvatarView>()?.PlayGesture("dogtail"));
        y -= 30;
        actionStateLabel = MakeLabel("ActionState", ct, "动作状态：default", 10, new Color(0.38f, 0.53f, 0.60f), TextAnchor.UpperLeft, new Vector2(0, y), new Vector2(0, 20));
        actionStateLabel.rectTransform.sizeDelta = new Vector2(0, 20);
        y -= 24;
        var avatarHint = MakeLabel("AvatarHint", ct, "把 Live2D 文件夹放进「WhaleModels」后点「选择模型/图片」，同目录需要有 .model3.json、.moc3 和纹理。", 10, new Color(0.44f, 0.49f, 0.53f), TextAnchor.UpperLeft, new Vector2(0, y), new Vector2(0, 28));
        avatarHint.rectTransform.sizeDelta = new Vector2(0, 28);
        y -= 34;
        examples = Field(ct, "对话示例，一行一个", Join(bridge?.UiCharacter?.examples), ref y, 58, true);
        cr.sizeDelta = new Vector2(0, Mathf.Max(300f, -y + 24f));   // 原来写死 960，底部一大段空白

        var load = MakeButton("Load", panel.transform, "\u8bfb\u53d6", Blue, Cream);
        PlaceBottom(load, 16, 16, 100, 34);
        load.onClick.AddListener(() => { bridge?.UiLoadCharacter(); nextSync = Time.time + 1.2f; });
        var save = MakeButton("Save", panel.transform, "\u4fdd\u5b58", Blue, Cream);
        PlaceBottom(save, 126, 16, 100, 34);
        save.onClick.AddListener(Save);
        status = MakeLabel("Status", panel.transform, "", 12, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, Vector2.zero, new Vector2(280, 20));
        status.rectTransform.anchorMin = new Vector2(0, 0);
        status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);
        status.rectTransform.anchoredPosition = new Vector2(240, 22);

        // 角色页显式滚动条（全局补条之外再保一条，避免被遮罩裁掉）
        var barBg = MakeImage("CharacterScrollbar", panel.transform, new Color(0.82f, 0.92f, 0.94f, 0.55f));
        var barRt = barBg.rectTransform;
        barRt.anchorMin = new Vector2(1, 0);
        barRt.anchorMax = new Vector2(1, 1);
        barRt.pivot = new Vector2(1, 0.5f);
        barRt.sizeDelta = new Vector2(8, -152);
        barRt.anchoredPosition = new Vector2(-8, 0);
        var handleGo = new GameObject("Handle", typeof(RectTransform), typeof(Image));
        handleGo.transform.SetParent(barBg.transform, false);
        var handleImage = handleGo.GetComponent<Image>();
        handleImage.color = new Color(0.33f, 0.57f, 0.65f, 0.92f);
        var handleRt = (RectTransform)handleGo.transform;
        handleRt.anchorMin = Vector2.zero;
        handleRt.anchorMax = Vector2.one;
        handleRt.offsetMin = new Vector2(1, 1);
        handleRt.offsetMax = new Vector2(-1, -1);
        var scrollbar = barBg.gameObject.AddComponent<Scrollbar>();
        scrollbar.direction = Scrollbar.Direction.BottomToTop;
        scrollbar.handleRect = handleRt;
        scrollbar.targetGraphic = handleImage;
        characterScroll = scroll;
        scroll.verticalScrollbar = scrollbar;
        scroll.verticalScrollbarVisibility = ScrollRect.ScrollbarVisibility.AutoHide;
        root.SetActive(false);
    }

    InputField Field(Transform parent, string label, string value, ref float y, float height, bool multiline = false)
    {
        MakeLabel("Label", parent, label, 12, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(0, y), new Vector2(600, 18));
        y -= 20;
        var bg = MakeImage("Field", parent, new Color(0.906f, 0.922f, 0.937f, 1f));
        var rt = bg.rectTransform;
        rt.anchorMin = new Vector2(0, 1);
        rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(0, 1);
        rt.sizeDelta = new Vector2(0, height);
        rt.anchoredPosition = new Vector2(0, y);
        var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
        textGo.transform.SetParent(rt, false);
        var tr = (RectTransform)textGo.transform;
        tr.anchorMin = Vector2.zero;
        tr.anchorMax = Vector2.one;
        tr.offsetMin = new Vector2(10, 4);
        tr.offsetMax = new Vector2(-10, -4);
        var text = textGo.GetComponent<Text>();
        text.font = font;
        text.fontSize = 14;
        text.color = Ink;
        text.alignment = TextAnchor.UpperLeft;
        var field = bg.gameObject.AddComponent<InputField>();
        field.transition = Selectable.Transition.None;
        field.textComponent = text;
        field.targetGraphic = bg;
        field.lineType = multiline ? InputField.LineType.MultiLineNewline : InputField.LineType.SingleLine;
        field.text = value ?? "";
        y -= height + 12;
        return field;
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
        text.fontSize = 14;
        text.color = textColor;
        text.text = label;
        text.alignment = TextAnchor.MiddleCenter;
        text.raycastTarget = false;
        return button;
    }

    void NudgeAvatar(float scaleDelta, float x, float y)
    {
        var view = FindObjectOfType<WhaleAvatarView>();
        if (view != null) view.Nudge(scaleDelta, x, y);
    }

    static void PlaceTop(Button button, float x, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 1);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(x, y);
    }

    void PlaceBottom(Button button, float x, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 0);
        rt.pivot = new Vector2(0, 0);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(x, y);
    }

    void PlaceRight(Button button, float right, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(1, 0.5f);
        rt.pivot = new Vector2(1, 0.5f);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(-right, y);
    }

    Image MakeImage(string name, Transform parent, Color color)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = color;
        return image;
    }

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
