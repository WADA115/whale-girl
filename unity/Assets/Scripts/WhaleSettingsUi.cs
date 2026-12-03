using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

public class WhaleSettingsUi : MonoBehaviour
{
    WhaleBridge bridge;
    GameObject root;
    Font font;
    Text status;
    InputField mode;
    InputField groups;
    InputField privateIds;
    InputField cooldown;
    InputField taskAck;
    Toggle privateOnly;
    Toggle taskAuto;
    Toggle vision;
    Toggle tts;
    Toggle autoVoice;
    Toggle knowledge;
    Toggle autonomy;
    Toggle bilibili;
    Toggle editor;
    Toggle agency;
    Toggle alwaysTop;
    Text modelText;
    Text effortText;
    Text voiceText;
    Text visionModelText;
    Text searchText;
    float nextSync;
    bool open;

    static readonly Color Navy = new Color(0.078f, 0.161f, 0.271f, 1f);      // #142945 深海蓝
    static readonly Color Cream = new Color(0.984f, 0.969f, 0.945f, 1f);     // #FBF7F1 暖纸白
    static readonly Color Ink = new Color(0.133f, 0.165f, 0.2f, 1f);       // #1B2948 主文字
    static readonly Color Blue = new Color(0.369f, 0.576f, 0.675f, 1f);      // #2A6E8F 强调青
    static readonly Color Line = new Color(0.86f, 0.88f, 0.9f, 1f);

    public void Init(WhaleBridge owner)
    {
        bridge = owner;
        font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 16);
        if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
    }

    public void Toggle()
    {
        if (root == null) Build();
        open = !open;
        root.SetActive(open);
        if (open)
        {
            SyncFromBridge();
            bridge?.UiLoadConfig();
            nextSync = Time.time + 1.2f;
            status.text = bridge != null ? bridge.UiConfigStatus : "";
        }
    }

    void Update()
    {
        if (!open || root == null || bridge == null) return;
        if (status != null && status.text != bridge.UiConfigStatus) status.text = bridge.UiConfigStatus;
        if (Time.time >= nextSync)
        {
            nextSync = Time.time + 10f;
            SyncFromBridge();
        }
    }

    void SyncFromBridge()
    {
        if (bridge == null) return;
        if (effortText != null) effortText.text = "思考强度：" + (bridge.UiEffort ?? "high");
        if (voiceText != null) voiceText.text = "音色：" + (bridge.UiTtsVoice ?? "");
        if (visionModelText != null) visionModelText.text = "视觉模型：" + (bridge.UiVisionModel ?? "");
        if (searchText != null) searchText.text = "搜索来源：" + (bridge.UiSearchProvider ?? "auto");
        if (modelText != null)
        {
            var active = bridge.UiActiveModel;
            var label = active;
            var keyState = "";
            if (bridge.UiModels != null)
                foreach (var model in bridge.UiModels)
                    if (model != null && model.id == active)
                    {
                        label = model.label;
                        keyState = model.hasKey ? " · Key OK" : " · 未配置 Key";
                    }
            modelText.text = "模型：" + (string.IsNullOrEmpty(label) ? "未读取" : label) + keyState;
        }
        if (mode != null && !mode.isFocused) mode.text = bridge.UiMode ?? "live";
        if (groups != null && !groups.isFocused) groups.text = bridge.UiGroups ?? "";
        if (privateIds != null && !privateIds.isFocused) privateIds.text = bridge.UiPrivate ?? "";
        if (cooldown != null && !cooldown.isFocused) cooldown.text = bridge.UiCooldown ?? "60000";
        if (taskAck != null && !taskAck.isFocused) taskAck.text = bridge.UiTaskAck ?? "";
        if (privateOnly != null) privateOnly.isOn = bridge.UiPrivateOnly;
        if (taskAuto != null) taskAuto.isOn = bridge.UiTaskAuto;
        if (vision != null) vision.isOn = bridge.UiVision;
        if (tts != null) tts.isOn = bridge.UiTts;
        if (autoVoice != null) autoVoice.isOn = bridge.UiAutoVoice;
        if (knowledge != null) knowledge.isOn = bridge.UiKnowledge;
        if (autonomy != null) autonomy.isOn = bridge.UiAutonomy;
        if (bilibili != null) bilibili.isOn = bridge.UiBilibili;
        if (editor != null) editor.isOn = bridge.UiEditor;
        if (agency != null) agency.isOn = bridge.UiAgency;
        if (alwaysTop != null) alwaysTop.isOn = bridge.UiAlwaysTop;
    }

    void ApplyToBridge()
    {
        if (bridge == null) return;
        bridge.UiMode = mode != null ? mode.text : "live";
        bridge.UiGroups = groups != null ? groups.text : "";
        bridge.UiPrivate = privateIds != null ? privateIds.text : "";
        bridge.UiCooldown = cooldown != null ? cooldown.text : "60000";
        bridge.UiTaskAck = taskAck != null ? taskAck.text : "";
        bridge.UiPrivateOnly = privateOnly != null && privateOnly.isOn;
        bridge.UiTaskAuto = taskAuto != null && taskAuto.isOn;
        bridge.UiVision = vision != null && vision.isOn;
        bridge.UiTts = tts != null && tts.isOn;
        bridge.UiAutoVoice = autoVoice != null && autoVoice.isOn;
        bridge.UiKnowledge = knowledge != null && knowledge.isOn;
        bridge.UiAutonomy = autonomy != null && autonomy.isOn;
        bridge.UiBilibili = bilibili != null && bilibili.isOn;
        bridge.UiEditor = editor != null && editor.isOn;
        bridge.UiAgency = agency != null && agency.isOn;
        if (bridge.UiAlwaysTop != (alwaysTop != null && alwaysTop.isOn)) bridge.UiSetAlwaysTop(alwaysTop != null && alwaysTop.isOn);
    }

    void Build()
    {
        var canvasGo = new GameObject("SettingsCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 200;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;
        var dim = MakeImage("Dim", canvasGo.transform, new Color(0.25f, 0.25f, 0.24f, 0.45f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, new Color(1f, 1f, 1f, 1f));
        panel.rectTransform.anchorMin = new Vector2(0.5f, 0.5f);
        panel.rectTransform.anchorMax = new Vector2(0.5f, 0.5f);
        panel.rectTransform.pivot = new Vector2(0.5f, 0.5f);
        panel.rectTransform.sizeDelta = new Vector2(560, 620);
        panel.rectTransform.anchoredPosition = Vector2.zero;

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.72f));
        header.rectTransform.anchorMin = new Vector2(0, 1);
        header.rectTransform.anchorMax = new Vector2(1, 1);
        header.rectTransform.pivot = new Vector2(0.5f, 1);
        header.rectTransform.sizeDelta = new Vector2(0, 58);
        MakeLabel("Title", header.transform, "设置", 22, Ink, TextAnchor.MiddleLeft, new Vector2(22, 0), new Vector2(160, 30), new Vector2(0, -14));
        var close = MakeButton("Close", header.transform, "关闭", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        var cr = close.GetComponent<RectTransform>();
        cr.anchorMin = new Vector2(1, 0.5f);
        cr.anchorMax = new Vector2(1, 0.5f);
        cr.pivot = new Vector2(1, 0.5f);
        cr.sizeDelta = new Vector2(66, 30);
        cr.anchoredPosition = new Vector2(-14, 0);
        close.onClick.AddListener(Toggle);
        var service = MakeButton("Service", header.transform, "服务", new Color(0.478f, 0.596f, 0.663f, 1f), Cream);
        var svr = (RectTransform)service.transform;
        svr.anchorMin = svr.anchorMax = new Vector2(1, 0.5f);
        svr.pivot = new Vector2(1, 0.5f);
        svr.sizeDelta = new Vector2(64, 30);
        svr.anchoredPosition = new Vector2(-86, 0);
        service.onClick.AddListener(() => { var ui = FindObjectOfType<WhaleServiceUi>(); if (ui != null) ui.Toggle(); });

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

        // 右侧常驻滚动条：内容比面板长，必须让人看得出"还能往下滚"，否则后半截开关像凭空消失
        var barBg = MakeImage("Scrollbar", panel.transform, new Color(0.906f, 0.922f, 0.937f, 1f));
        var barRt = barBg.rectTransform;
        barRt.anchorMin = new Vector2(1, 0);
        barRt.anchorMax = new Vector2(1, 1);
        barRt.pivot = new Vector2(1, 1);
        barRt.offsetMin = new Vector2(-12, 66);
        barRt.offsetMax = new Vector2(-4, -66);
        var scrollbar = barBg.gameObject.AddComponent<Scrollbar>();
        scrollbar.direction = Scrollbar.Direction.BottomToTop;
        var handleGo = MakeImage("Handle", barBg.transform, Blue);
        var handleRt = handleGo.rectTransform;
        handleRt.anchorMin = Vector2.zero;
        handleRt.anchorMax = Vector2.one;
        handleRt.offsetMin = new Vector2(1, 1);
        handleRt.offsetMax = new Vector2(-1, -1);
        scrollbar.handleRect = handleRt;
        scrollbar.targetGraphic = handleGo;
        scroll.verticalScrollbar = scrollbar;
        scroll.verticalScrollbarVisibility = ScrollRect.ScrollbarVisibility.Permanent;
        var content = new GameObject("Content", typeof(RectTransform));
        content.transform.SetParent(viewport.transform, false);
        var cos = content.GetComponent<RectTransform>();
        cos.anchorMin = new Vector2(0, 1);
        cos.anchorMax = new Vector2(1, 1);
        cos.pivot = new Vector2(0.5f, 1);
        cos.sizeDelta = new Vector2(0, 780);
        scroll.content = cos;
        var ct = content.transform;

        var y = -6f;
        var scaleText = MakeLabel("ScaleLabel", ct, "界面大小  " + Mathf.RoundToInt(WhaleNativeUi.UiScale * 100) + "%", 13, Ink, TextAnchor.MiddleLeft, new Vector2(0, y), new Vector2(300, 22), Vector2.zero);
        y -= 26;
        var scaleDown = MakeButton("ScaleDown", ct, "\u754c\u9762 -", Blue, Cream);
        var sdr = (RectTransform)scaleDown.transform;
        sdr.anchorMin = sdr.anchorMax = new Vector2(0, 1);
        sdr.pivot = new Vector2(0, 1);
        sdr.sizeDelta = new Vector2(86, 30);
        sdr.anchoredPosition = new Vector2(0, y);
        scaleDown.onClick.AddListener(() =>
        {
            WhaleNativeUi.ApplyUiScale(WhaleNativeUi.UiScale - 0.1f);
            scaleText.text = "界面大小  " + Mathf.RoundToInt(WhaleNativeUi.UiScale * 100) + "%";
        });
        var scaleUp = MakeButton("ScaleUp", ct, "\u754c\u9762 +", Blue, Cream);
        var sur = (RectTransform)scaleUp.transform;
        sur.anchorMin = sur.anchorMax = new Vector2(0, 1);
        sur.pivot = new Vector2(0, 1);
        sur.sizeDelta = new Vector2(86, 30);
        sur.anchoredPosition = new Vector2(94, y);
        scaleUp.onClick.AddListener(() =>
        {
            WhaleNativeUi.ApplyUiScale(WhaleNativeUi.UiScale + 0.1f);
            scaleText.text = "界面大小  " + Mathf.RoundToInt(WhaleNativeUi.UiScale * 100) + "%";
        });
        y -= 42;
        modelText = MakeLabel("ModelLabel", ct, "模型：读取中…", 13, Ink, TextAnchor.MiddleLeft, new Vector2(0, y), new Vector2(260, 24), Vector2.zero);
        var modelButton = MakeButton("ModelButton", ct, "选择模型", Blue, Cream);
        var mbr = (RectTransform)modelButton.transform;
        mbr.anchorMin = mbr.anchorMax = new Vector2(0, 1);
        mbr.pivot = new Vector2(0, 1);
        mbr.sizeDelta = new Vector2(92, 30);
        mbr.anchoredPosition = new Vector2(270, y);
        var restartCore = MakeButton("RestartCore", ct, "应用并重启核心", Blue, Cream);
        var rcr = (RectTransform)restartCore.transform;
        rcr.anchorMin = rcr.anchorMax = new Vector2(0, 1);
        rcr.pivot = new Vector2(0, 1);
        rcr.sizeDelta = new Vector2(128, 30);
        rcr.anchoredPosition = new Vector2(370, y);
        restartCore.onClick.AddListener(() => bridge?.UiRestartCore());
        modelButton.onClick.AddListener(() =>
        {
            if (bridge == null) return;
            var models = bridge.UiModels;
            var options = new List<WhaleInlineChoice.Option>();
            if (models != null)
            {
                foreach (var model in models)
                {
                    if (model == null) continue;
                    var text = string.IsNullOrEmpty(model.label) ? model.id : model.label;
                    if (!string.IsNullOrEmpty(model.model)) text += " · " + model.model;
                    options.Add(new WhaleInlineChoice.Option(model.id, text));
                }
            }
            WhaleInlineChoice.Open((RectTransform)modelButton.transform, options.ToArray(), bridge.UiActiveModel, id => bridge.UiSetActiveModel(id));
        });
        y -= 42;
        effortText = MakeLabel("EffortLabel", ct, "思考强度：high", 13, Ink, TextAnchor.MiddleLeft, new Vector2(0, y), new Vector2(260, 24), Vector2.zero);
        var effortButton = MakeButton("EffortButton", ct, "选择强度", Blue, Cream);
        var ebr = (RectTransform)effortButton.transform;
        ebr.anchorMin = ebr.anchorMax = new Vector2(0, 1);
        ebr.pivot = new Vector2(0, 1);
        ebr.sizeDelta = new Vector2(92, 30);
        ebr.anchoredPosition = new Vector2(270, y);
        effortButton.onClick.AddListener(() =>
        {
            if (bridge == null) return;
            var options = new[]
            {
                new WhaleInlineChoice.Option("low", "low · 快一点，想得浅"),
                new WhaleInlineChoice.Option("high", "high · 推荐"),
                new WhaleInlineChoice.Option("max", "max · 慢一点，想得深")
            };
            WhaleInlineChoice.Open((RectTransform)effortButton.transform, options, bridge.UiEffort, value => bridge.UiSetEffort(value));
        });
        y -= 42;
        voiceText = MakeLabel("VoiceLabel", ct, "音色：", 13, Ink, TextAnchor.MiddleLeft, new Vector2(0, y), new Vector2(380, 24), Vector2.zero);
        var voiceButton = MakeButton("VoiceButton", ct, "选择音色", Blue, Cream);
        var vbr = (RectTransform)voiceButton.transform;
        vbr.anchorMin = vbr.anchorMax = new Vector2(0, 1);
        vbr.pivot = new Vector2(0, 1);
        vbr.sizeDelta = new Vector2(92, 30);
        vbr.anchoredPosition = new Vector2(390, y);
        voiceButton.onClick.AddListener(() =>
        {
            if (bridge == null) return;
            var options = new[]
            {
                new WhaleInlineChoice.Option("zh-CN-XiaoyiNeural", "Xiaoyi · 晓伊"),
                new WhaleInlineChoice.Option("zh-CN-XiaoxiaoNeural", "Xiaoxiao · 晓晓"),
                new WhaleInlineChoice.Option("zh-CN-YunxiNeural", "Yunxi · 云希"),
                new WhaleInlineChoice.Option("zh-CN-YunjianNeural", "Yunjian · 云健"),
                new WhaleInlineChoice.Option("zh-CN-liaoning-XiaobeiNeural", "Xiaobei · 晓北"),
                new WhaleInlineChoice.Option("zh-CN-shaanxi-XiaoniNeural", "Xiaoni · 晓妮")
            };
            WhaleInlineChoice.Open((RectTransform)voiceButton.transform, options, bridge.UiTtsVoice, value => bridge.UiSetTtsVoice(value));
        });
        y -= 42;
        visionModelText = MakeLabel("VisionModelLabel", ct, "视觉模型：", 13, Ink, TextAnchor.MiddleLeft, new Vector2(0, y), new Vector2(380, 24), Vector2.zero);
        var visionButton = MakeButton("VisionModelButton", ct, "选择视觉模型", Blue, Cream);
        var vmbr = (RectTransform)visionButton.transform;
        vmbr.anchorMin = vmbr.anchorMax = new Vector2(0, 1);
        vmbr.pivot = new Vector2(0, 1);
        vmbr.sizeDelta = new Vector2(118, 30);
        vmbr.anchoredPosition = new Vector2(390, y);
        visionButton.onClick.AddListener(() =>
        {
            if (bridge == null) return;
            var options = new[]
            {
                new WhaleInlineChoice.Option("qwen3-vl:4b", "qwen3-vl:4b · 更稳"),
                new WhaleInlineChoice.Option("qwen2.5vl:3b", "qwen2.5vl:3b · 更轻")
            };
            WhaleInlineChoice.Open((RectTransform)visionButton.transform, options, bridge.UiVisionModel, value => bridge.UiSetVisionModel(value));
        });
        y -= 42;
        searchText = MakeLabel("SearchLabel", ct, "搜索来源：auto", 13, Ink, TextAnchor.MiddleLeft, new Vector2(0, y), new Vector2(380, 24), Vector2.zero);
        var searchButton = MakeButton("SearchButton", ct, "选择搜索", Blue, Cream);
        var sbr2 = (RectTransform)searchButton.transform;
        sbr2.anchorMin = sbr2.anchorMax = new Vector2(0, 1);
        sbr2.pivot = new Vector2(0, 1);
        sbr2.sizeDelta = new Vector2(92, 30);
        sbr2.anchoredPosition = new Vector2(390, y);
        searchButton.onClick.AddListener(() =>
        {
            if (bridge == null) return;
            var options = new[]
            {
                new WhaleInlineChoice.Option("auto", "auto · DeepSeek 优先，失败回落 Bing"),
                new WhaleInlineChoice.Option("bing", "bing · 只用 Bing"),
                new WhaleInlineChoice.Option("deepseek", "deepseek · 只用 DeepSeek（当前端点 404）")
            };
            WhaleInlineChoice.Open((RectTransform)searchButton.transform, options, bridge.UiSearchProvider, value => bridge.UiSetSearchProvider(value));
        });
        y -= 42;
        mode = MakeInput("Mode", ct, "运行模式 live / shadow", bridge != null ? bridge.UiMode : "live", ref y, 38);
        groups = MakeInput("Groups", ct, "允许的群号，一行一个", bridge != null ? bridge.UiGroups : "", ref y, 64, true);
        privateIds = MakeInput("Private", ct, "允许的私聊，一行一个", bridge != null ? bridge.UiPrivate : "", ref y, 64, true);
        cooldown = MakeInput("Cooldown", ct, "群冷却毫秒", bridge != null ? bridge.UiCooldown : "60000", ref y, 38);
        taskAck = MakeInput("TaskAck", ct, "任务回执", bridge != null ? bridge.UiTaskAck : "", ref y, 38);

        privateOnly = MakeToggle("PrivateOnly", ct, "只接私聊", bridge != null && bridge.UiPrivateOnly, ref y);
        taskAuto = MakeToggle("TaskAuto", ct, "任务自动执行", bridge != null && bridge.UiTaskAuto, ref y);
        vision = MakeToggle("Vision", ct, "视觉识别", bridge == null || bridge.UiVision, ref y);
        tts = MakeToggle("Tts", ct, "语音回复", bridge == null || bridge.UiTts, ref y);
        autoVoice = MakeToggle("AutoVoice", ct, "自动朗读她的回复", bridge != null && bridge.UiAutoVoice, ref y);
        knowledge = MakeToggle("Knowledge", ct, "知识库场景注入", bridge == null || bridge.UiKnowledge, ref y);
        autonomy = MakeToggle("Autonomy", ct, "自主发现", bridge == null || bridge.UiAutonomy, ref y);
        bilibili = MakeToggle("Bilibili", ct, "B 站", bridge == null || bridge.UiBilibili, ref y);
        editor = MakeToggle("Editor", ct, "Story Editor", bridge != null && bridge.UiEditor, ref y);
        agency = MakeToggle("Agency", ct, "Story Agency", bridge != null && bridge.UiAgency, ref y);
        alwaysTop = MakeToggle("AlwaysTop", ct, "窗口置顶", bridge != null && bridge.UiAlwaysTop, ref y);
        var petQuiet = MakeToggle("PetQuiet", ct, "\u684c\u5ba0\u5b89\u9759\uff08F11\uff09", PlayerPrefs.GetInt("pet.quiet", 0) == 1, ref y);
        petQuiet.onValueChanged.AddListener(on => WhalePetEvents.SetQuiet(on));
        var petClick = MakeToggle("PetClick", ct, "\u684c\u5ba0\u7a7f\u900f\uff08F9\uff09", PlayerPrefs.GetInt("pet.clickThrough", 0) == 1, ref y);
        petClick.onValueChanged.AddListener(on =>
        {
            PlayerPrefs.SetInt("pet.clickThrough", on ? 1 : 0);
            PlayerPrefs.Save();
            var form = FindObjectOfType<WhalePetForm>();
            if (form != null) form.SetClickThrough(on);
        });

        // 底栏必须是实底：否则滚动内容会从按钮后面透出来，看起来像文字溢出。
        var footer = MakeImage("Footer", panel.transform, new Color(1f, 1f, 1f, 0.985f));
        var fr = footer.rectTransform;
        fr.anchorMin = new Vector2(0, 0);
        fr.anchorMax = new Vector2(1, 0);
        fr.pivot = new Vector2(0.5f, 0);
        fr.sizeDelta = new Vector2(0, 58);
        fr.anchoredPosition = Vector2.zero;

        var load = MakeButton("Load", panel.transform, "\u8bfb\u53d6\u914d\u7f6e", new Color(0.97f, 0.975f, 0.98f, 1f), Ink);
        var lr = load.GetComponent<RectTransform>();
        lr.anchorMin = new Vector2(0, 0);
        lr.anchorMax = new Vector2(0, 0);
        lr.pivot = new Vector2(0, 0);
        lr.sizeDelta = new Vector2(116, 34);
        lr.anchoredPosition = new Vector2(16, 16);
        load.onClick.AddListener(() => {
            if (status != null) status.text = "读取中…";
            if (bridge != null) bridge.UiLoadConfig();
            nextSync = Time.time + 1.2f;
        });

        var save = MakeButton("Save", panel.transform, "\u4fdd\u5b58\u914d\u7f6e", Blue, Cream);
        var sr = save.GetComponent<RectTransform>();
        sr.anchorMin = new Vector2(0, 0);
        sr.anchorMax = new Vector2(0, 0);
        sr.pivot = new Vector2(0, 0);
        sr.sizeDelta = new Vector2(116, 34);
        sr.anchoredPosition = new Vector2(142, 16);
        save.onClick.AddListener(() => {
            ApplyToBridge();
            if (status != null) status.text = "保存中…";
            if (bridge != null) bridge.UiSaveConfig();
            nextSync = Time.time + 5f;        // 保存后压住回灌，别把刚写进去的值盖回去
        });

        status = MakeLabel("Status", panel.transform, "", 14, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, Vector2.zero, new Vector2(280, 22), new Vector2(270, 16));
        status.rectTransform.anchorMin = new Vector2(0, 0);
        status.rectTransform.anchorMax = new Vector2(0, 0);
        status.rectTransform.pivot = new Vector2(0, 0);
        status.rectTransform.sizeDelta = new Vector2(280, 22);
        status.rectTransform.anchoredPosition = new Vector2(270, 22);
        cos.sizeDelta = new Vector2(0, Mathf.Max(0f, -y + 10f));   // 内容高度按实际控件累加，不写死 780
        root.SetActive(false);
    }

    InputField MakeInput(string name, Transform parent, string placeholderText, string value, ref float y, float height, bool multiline = false)
    {
        MakeLabel("Label", parent, placeholderText, 12, new Color(0.31f, 0.373f, 0.451f), TextAnchor.MiddleLeft, new Vector2(2, 0), new Vector2(-20, 18), new Vector2(0, y));
        y -= 20f;
        var bg = MakeImage(name, parent, new Color(0.906f, 0.922f, 0.937f, 1f));
        var rt = bg.rectTransform;
        rt.anchorMin = new Vector2(0, 1);
        rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(0, 1);
        rt.offsetMin = new Vector2(0, 0);
        rt.sizeDelta = new Vector2(0, height);
        rt.anchoredPosition = new Vector2(0, y);
        var label = MakeLabel("Placeholder", bg.transform, multiline ? "输入内容…" : "输入…", 13, new Color(0.44f, 0.49f, 0.53f), multiline ? TextAnchor.UpperLeft : TextAnchor.MiddleLeft, Vector2.zero, new Vector2(-20, height - 8), new Vector2(0, 0));
        label.rectTransform.anchorMin = Vector2.zero;
        label.rectTransform.anchorMax = Vector2.one;
        label.rectTransform.offsetMin = new Vector2(10, 6);          // 与下方 textComponent 完全同框，占位和输入文字才会对齐
        label.rectTransform.offsetMax = new Vector2(-10, -6);
        var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
        textGo.transform.SetParent(bg.transform, false);
        var tr = (RectTransform)textGo.transform;
        tr.anchorMin = Vector2.zero;
        tr.anchorMax = Vector2.one;
        tr.offsetMin = new Vector2(10, 6);
        tr.offsetMax = new Vector2(-10, -6);
        var text = textGo.GetComponent<Text>();
        text.font = font;
        text.fontSize = 14;
        text.color = Ink;
        text.alignment = multiline ? TextAnchor.UpperLeft : TextAnchor.MiddleLeft;
        text.supportRichText = false;
        var field = bg.gameObject.AddComponent<InputField>();
        field.transition = Selectable.Transition.None;
        field.textComponent = text;
        field.placeholder = label;
        field.targetGraphic = bg;
        field.transition = Selectable.Transition.None;   // 否则 InputField 的 ColorTint 会把底色刷回纯白，字段看不出边界
        field.lineType = multiline ? InputField.LineType.MultiLineNewline : InputField.LineType.SingleLine;
        field.text = value ?? "";
        y -= height + 8;
        return field;
    }

    Toggle MakeToggle(string name, Transform parent, string label, bool value, ref float y)
    {
        var bg = MakeImage(name, parent, new Color(0.9f, 0.92f, 0.95f, 1f));
        var rt = bg.rectTransform;
        rt.anchorMin = new Vector2(0, 1);
        rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 1);
        rt.sizeDelta = new Vector2(22, 22);
        rt.anchoredPosition = new Vector2(0, y);
        var check = MakeImage("Check", bg.transform, Blue);
        Stretch(check.rectTransform, 4);
        var toggle = bg.gameObject.AddComponent<Toggle>();
        toggle.targetGraphic = bg;
        toggle.graphic = check;
        toggle.isOn = value;
        var text = MakeLabel("Label", parent, label, 14, Ink, TextAnchor.MiddleLeft, Vector2.zero, new Vector2(420, 22), new Vector2(32, y));
        text.raycastTarget = false;
        y -= 30;
        return toggle;
    }

    Image MakeImage(string name, Transform parent, Color color)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = color;
        return image;
    }

    Text MakeLabel(string name, Transform parent, string value, int size, Color color, TextAnchor align, Vector2 pos, Vector2 sizeDelta, Vector2 anchored)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Text));
        go.transform.SetParent(parent, false);
        var rt = (RectTransform)go.transform;
        rt.anchorMin = new Vector2(0, 1);
        rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(0, 1);

        // 横向：左边距 = pos.x + anchored.x（与原语义一致）；sizeDelta.x 为负表示"父宽 + sizeDelta.x"
        // 纵向：盒子高度必须用 sizeDelta.y（老代码拿字号当高度，25px 的框装 25px 的字，整行被裁掉）
        rt.anchoredPosition = new Vector2(pos.x + anchored.x, pos.y + anchored.y);
        rt.sizeDelta = new Vector2(sizeDelta.x, Mathf.Abs(sizeDelta.y));

        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = size;
        text.color = color;
        text.text = value;
        text.alignment = align;
        text.horizontalOverflow = HorizontalWrapMode.Wrap;
        text.verticalOverflow = VerticalWrapMode.Truncate;
        text.raycastTarget = false;
        return text;
    }

    Button MakeButton(string name, Transform parent, string label, Color color, Color textColor)
    {
        var image = MakeImage(name, parent, color);
        var button = image.gameObject.AddComponent<Button>();
        button.targetGraphic = image;      // 没这句按钮就没有悬停/按下反馈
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

    static void Stretch(RectTransform rt, float inset = 0)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = new Vector2(inset, inset);
        rt.offsetMax = new Vector2(-inset, -inset);
    }
}
