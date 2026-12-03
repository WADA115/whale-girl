using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.EventSystems;

public class WhaleNativeUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    Text chatText;
    ScrollRect scroll;
    InputField input;
    Text status;
    Text avatarCredit;
    Button toBottom;
    GameObject chatContextMenu;
    bool chatLayoutDirty;
    float copyNoticeUntil;
    RawImage modelImage;
    RawImage preview;
    RectTransform chatContent;
    RectTransform chatRowsRoot;
    readonly List<ChatRowView> chatRows = new List<ChatRowView>();
    int shownChatRowVersion = -1;
    float chatRowsHeight;
    readonly List<RawImage> chatImages = new List<RawImage>();
    int shownChatImageCount = -1;

    class ChatRowView
    {
        public RectTransform rect;
        public string plain;
    }
    GameObject previewCloseBarGo;
    RectTransform chatRect;
    WhaleSettingsUi settingsUiRef;
    WhaleGroupUi groupUiRef;
    WhaleMediaUi mediaUiRef;
    WhaleCharacterUi characterUiRef;
    WhaleMemoryUi memoryUiRef;
    WhaleMindUi mindUiRef;
    WhaleMetaUi metaUiRef;
    WhaleSelfUi selfUiRef;
    WhaleStoryUi storyUiRef;
    WhaleDiscoverUi discoverUiRef;
    WhaleServiceUi serviceUiRef;
    WhaleRelationsUi relationsUiRef;
    WhaleVideoCallUi videoCallUiRef;
    Texture2D rounded;
    Sprite cardSprite;
    Sprite buttonSprite;

    public static float UiScale = 1f;

    static readonly Color Navy = new Color(0.078f, 0.161f, 0.271f, 1f);      // #142945 深海蓝
    static readonly Color Cream = new Color(0.984f, 0.969f, 0.945f, 1f);     // #FBF7F1 暖纸白
    static readonly Color Coral = new Color(0.82f, 0.48f, 0.4f, 1f);
    static readonly Color Ink = new Color(0.133f, 0.165f, 0.2f, 1f);       // #1B2948 主文字
    static readonly Color Blue = new Color(0.369f, 0.576f, 0.675f, 1f);      // #5E93AC 雾蓝
    static readonly Color Glass = new Color(1f, 1f, 1f, 0.82f);              // 半透明面板
    static readonly Color GlassSoft = new Color(1f, 1f, 1f, 0.72f);          // 头部玻璃条

    void Start()
    {
        bridge = FindObjectOfType<WhaleBridge>();
        font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 18);
        if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        UiScale = Mathf.Clamp(PlayerPrefs.GetFloat("ui.scale", 1f), 0.75f, 1.5f);
        Build();
    }

    void Update()
    {
        if (bridge == null) return;
        if (Input.GetMouseButtonDown(0) && EventSystem.current != null)
        {
            var pointer = new PointerEventData(EventSystem.current) { position = Input.mousePosition };
            var hits = new List<RaycastResult>();
            EventSystem.current.RaycastAll(pointer, hits);
            var names = new List<string>();
            foreach (var hit in hits) names.Add(hit.gameObject.name);
            Debug.Log("WHALE_CLICK " + Input.mousePosition + " hits=" + string.Join(",", names));
        }
        if (Input.GetKeyDown(KeyCode.F1) && settingsUiRef != null)
        {
            Debug.Log("WHALE_SETTINGS_KEY");
            settingsUiRef.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F2) && groupUiRef != null)
        {
            Debug.Log("WHALE_GROUP_KEY");
            groupUiRef.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F3) && mediaUiRef != null)
        {
            Debug.Log("WHALE_MEDIA_KEY");
            mediaUiRef.Open("sticker");
        }
        if (Input.GetKeyDown(KeyCode.F4) && characterUiRef != null)
        {
            Debug.Log("WHALE_CHARACTER_KEY");
            characterUiRef.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F2))
        {
            var ui = FindObjectOfType<WhaleServiceUi>();
            if (ui != null) ui.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F5))
        {
            var ui = FindObjectOfType<WhaleSelfUi>();
            if (ui != null) ui.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F6))
        {
            var ui = FindObjectOfType<WhaleStoryUi>();
            if (ui != null) ui.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F5) && storyUiRef != null)
        {
            Debug.Log("WHALE_STORY_KEY");
            storyUiRef.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F6) && discoverUiRef != null)
        {
            Debug.Log("WHALE_DISCOVER_KEY");
            discoverUiRef.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F7) && serviceUiRef != null)
        {
            Debug.Log("WHALE_SERVICE_KEY");
            serviceUiRef.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F8) && relationsUiRef != null)
        {
            Debug.Log("WHALE_RELATIONS_KEY");
            relationsUiRef.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F10) && memoryUiRef != null)
        {
            Debug.Log("WHALE_MEMORY_KEY");
            memoryUiRef.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F11) && bridge != null)
        {
            Debug.Log("WHALE_TTS_KEY");
            bridge.UiSpeakText("你好，我是鱼鱼。");
        }
        if (Input.GetKeyDown(KeyCode.F12) && videoCallUiRef != null)
        {
            Debug.Log("WHALE_VIDEO_KEY");
            videoCallUiRef.Toggle();
        }
        if (Input.GetKeyDown(KeyCode.F9) && bridge != null)
        {
            Debug.Log("WHALE_SCREEN_KEY");
            bridge.UiScreen();
        }
        if (Input.GetKey(KeyCode.LeftControl) && Input.GetKeyDown(KeyCode.C) && bridge != null)
        {
            var selected = EventSystem.current != null ? EventSystem.current.currentSelectedGameObject : null;
            if (selected == null || selected.GetComponent<InputField>() == null)
            {
                GUIUtility.systemCopyBuffer = bridge.ChatText ?? "";
                copyNoticeUntil = Time.unscaledTime + 1.6f;
            }
        }
        if (Input.GetKey(KeyCode.LeftControl) || Input.GetKey(KeyCode.RightControl))
        {
            var view = FindObjectOfType<WhaleAvatarView>();
            if (view != null)
            {
                if (Input.GetKeyDown(KeyCode.Alpha1)) view.PlayGesture("raised_hand");
                if (Input.GetKeyDown(KeyCode.Alpha2)) view.PlayGesture("finger_up");
                if (Input.GetKeyDown(KeyCode.Alpha3)) view.PlayGesture("dogtail");
                if (Input.GetKeyDown(KeyCode.Alpha0)) view.PlayGesture("default");
            }
        }
        if (modelImage != null && modelImage.texture == null) modelImage.texture = bridge.modelTexture;
        var isTypingReply = bridge.IsTyping;
        if (chatRowsRoot != null) chatRowsRoot.gameObject.SetActive(!isTypingReply);
        if (chatText != null) chatText.enabled = isTypingReply;
        if (bridge.UiChatVersion != shownChatRowVersion)
        {
            shownChatRowVersion = bridge.UiChatVersion;
            RebuildChatRows();
            chatLayoutDirty = true;
            if (scroll != null) scroll.verticalNormalizedPosition = 0f;
        }
        var images = bridge.UiChatImages;
        if (chatRowsRoot == null && images.Length != shownChatImageCount)
        {
            shownChatImageCount = images.Length;
            RebuildChatImages(images);
            chatLayoutDirty = true;
            if (scroll != null) scroll.verticalNormalizedPosition = 0f;
        }
        if (status != null)
        {
            var nextStatus = Time.unscaledTime < copyNoticeUntil ? "已复制对话" : bridge.State;
            if (status.text != nextStatus) status.text = nextStatus;
        }
        if (avatarCredit != null)
        {
            var credit = bridge.UiCharacter != null ? (bridge.UiCharacter.avatarCredit ?? "") : "";
            var show = !string.IsNullOrEmpty(credit);
            var parent = avatarCredit.transform.parent != null ? avatarCredit.transform.parent.gameObject : null;
            if (parent != null && parent.activeSelf != show) parent.SetActive(show);
            if (avatarCredit.text != credit) avatarCredit.text = credit;
        }
        if (chatText != null)
        {
            var next = bridge.ChatText ?? "";
            if (chatText.text != next)
            {
                var wasAtBottom = string.IsNullOrEmpty(chatText.text) || scroll == null || scroll.verticalNormalizedPosition <= 0.02f;
                chatText.text = next;
                chatLayoutDirty = true;
                if (wasAtBottom && scroll != null) scroll.verticalNormalizedPosition = 0f;
            }
        }
        if (Input.GetMouseButtonDown(1) && chatRect != null &&
            RectTransformUtility.RectangleContainsScreenPoint(chatRect, Input.mousePosition, null))
        {
            OpenChatMenu(ChatRowAt(Input.mousePosition));
        }
        if (chatLayoutDirty)
        {
            chatLayoutDirty = false;
            UpdateChatLayout();
        }
        UpdateToBottom();
    }

    void OpenChatMenu(ChatRowView row = null)
    {
        CloseChatMenu();
        var panel = MakeImage("ChatContext", (RectTransform)transform, new Color(1f, 1f, 1f, 0.98f));
        chatContextMenu = panel.gameObject;
        var rt = panel.rectTransform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 0);
        rt.pivot = new Vector2(0, 0);
        var buttons = row != null ? 4 : 3;
        rt.sizeDelta = new Vector2(176, 34 + buttons * 32);
        var local = Vector2.zero;
        RectTransformUtility.ScreenPointToLocalPointInRectangle((RectTransform)transform, Input.mousePosition, null, out local);
        rt.anchoredPosition = local;
        var y = -8f;
        if (row != null)
        {
            AddChatMenuButton(panel.transform, "复制这条", 8, y, () =>
            {
                GUIUtility.systemCopyBuffer = row.plain ?? "";
                copyNoticeUntil = Time.unscaledTime + 1.6f;
                CloseChatMenu();
            });
            y -= 32f;
        }
        AddChatMenuButton(panel.transform, "复制聊天", 8, y, () =>
        {
            if (bridge != null) GUIUtility.systemCopyBuffer = bridge.ChatText ?? "";
            copyNoticeUntil = Time.unscaledTime + 1.6f;
            CloseChatMenu();
        });
        y -= 32f;
        AddChatMenuButton(panel.transform, "复制最后回复", 8, y, () =>
        {
            if (bridge != null) GUIUtility.systemCopyBuffer = bridge.UiLastReply ?? "";
            copyNoticeUntil = Time.unscaledTime + 1.6f;
            CloseChatMenu();
        });
        y -= 32f;
        AddChatMenuButton(panel.transform, "取消", 8, y, CloseChatMenu);
    }

    ChatRowView ChatRowAt(Vector2 screen)
    {
        foreach (var row in chatRows)
            if (row?.rect != null && RectTransformUtility.RectangleContainsScreenPoint(row.rect, screen, null))
                return row;
        return null;
    }

    void AddChatMenuButton(Transform parent, string label, float x, float y, UnityEngine.Events.UnityAction action)
    {
        var button = MakeButton("Context" + label, parent, label, new Color(0.94f, 0.96f, 0.97f, 1f), Ink);
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 1);
        rt.sizeDelta = new Vector2(160, 28);
        rt.anchoredPosition = new Vector2(x, y);
        button.onClick.AddListener(action);
    }

    void CloseChatMenu()
    {
        if (chatContextMenu != null) Destroy(chatContextMenu);
        chatContextMenu = null;
    }

    void RebuildChatRows()
    {
        foreach (var row in chatRows) if (row?.rect != null) Destroy(row.rect.gameObject);
        chatRows.Clear();
        if (chatRowsRoot == null) return;
        var entries = bridge != null ? bridge.UiChatEntries : null;
        if (entries == null) return;
        var width = Mathf.Max(180f, (chatRect != null ? chatRect.rect.width : 320f) - 34f);
        var y = 0f;
        var lastDay = "";
        foreach (var entry in entries)
        {
            if (entry == null) continue;
            var stamp = DateTimeOffset.FromUnixTimeMilliseconds(entry.at > 0 ? entry.at : DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()).ToLocalTime();
            var day = stamp.ToString("yyyy-MM-dd");
            if (day != lastDay)
            {
                lastDay = day;
                y = AddChatSeparator(day, width, y);
            }
            var rowGo = new GameObject("Row", typeof(RectTransform));
            rowGo.transform.SetParent(chatRowsRoot, false);
            var rowRt = (RectTransform)rowGo.transform;
            rowRt.anchorMin = rowRt.anchorMax = new Vector2(0.5f, 1f);
            rowRt.pivot = new Vector2(0.5f, 1f);
            rowRt.sizeDelta = new Vector2(width, 0);
            rowRt.anchoredPosition = new Vector2(0, y);

            var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
            textGo.transform.SetParent(rowGo.transform, false);
            var text = textGo.GetComponent<Text>();
            text.font = font;
            text.fontSize = 15;
            text.color = entry.role == "user" ? new Color(0.13f, 0.24f, 0.38f) : Ink;
            text.alignment = TextAnchor.UpperLeft;
            text.horizontalOverflow = HorizontalWrapMode.Wrap;
            text.verticalOverflow = VerticalWrapMode.Overflow;
            text.supportRichText = true;
            var who = entry.role == "user" ? "你" : "鱼鱼";
            var content = "<color=#83AAB4>" + stamp.ToString("HH:mm") + "</color>  <b>" + who + "：</b> " + (entry.text ?? "");
            text.text = content;
            var textRt = (RectTransform)textGo.transform;
            textRt.anchorMin = textRt.anchorMax = new Vector2(0, 1);
            textRt.pivot = new Vector2(0, 1);
            textRt.sizeDelta = new Vector2(width, 0);
            textRt.anchoredPosition = Vector2.zero;
            var height = Mathf.Max(22f, text.preferredHeight);
            textRt.sizeDelta = new Vector2(width, height);

            var plainRow = stamp.ToString("HH:mm") + " " + who + "：" + (entry.text ?? "");
            var imageY = -(height + 4f);
            if (entry.images != null)
            {
                foreach (var url in entry.images)
                {
                    var texture = bridge.UiChatTexture(url);
                    if (texture == null) continue;
                    var imageGo = new GameObject("Image", typeof(RectTransform), typeof(RawImage), typeof(Button));
                    imageGo.transform.SetParent(rowGo.transform, false);
                    var raw = imageGo.GetComponent<RawImage>();
                    raw.texture = texture;
                    raw.raycastTarget = true;
                    var button = imageGo.GetComponent<Button>();
                    button.targetGraphic = raw;
                    var tex = texture;
                    button.onClick.AddListener(() => WhaleImageViewer.Show(tex));
                    var imageRt = (RectTransform)imageGo.transform;
                    imageRt.anchorMin = imageRt.anchorMax = new Vector2(0, 1);
                    imageRt.pivot = new Vector2(0, 1);
                    var imageHeight = Mathf.Clamp(width * texture.height / Mathf.Max(1f, texture.width), 70f, 220f);
                    imageRt.sizeDelta = new Vector2(width, imageHeight);
                    imageRt.anchoredPosition = new Vector2(0, imageY);
                    imageY -= imageHeight + 4f;
                }
            }
            var rowHeight = Mathf.Max(26f, -imageY);
            rowRt.sizeDelta = new Vector2(width, rowHeight);
            chatRows.Add(new ChatRowView { rect = rowRt, plain = plainRow });
            y -= rowHeight + 8f;
        }
        chatRowsHeight = Mathf.Max(0f, -y + 8f);
    }

    float AddChatSeparator(string day, float width, float y)
    {
        var go = new GameObject("Day", typeof(RectTransform), typeof(Text));
        go.transform.SetParent(chatRowsRoot, false);
        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = 11;
        text.color = new Color(0.51f, 0.67f, 0.71f, 1f);
        text.alignment = TextAnchor.MiddleCenter;
        text.text = "── " + day + " ──";
        var rt = (RectTransform)go.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 1f);
        rt.pivot = new Vector2(0.5f, 1f);
        rt.sizeDelta = new Vector2(width, 20f);
        rt.anchoredPosition = new Vector2(0, y);
        return y - 24f;
    }

    void RebuildChatImages(Texture2D[] textures)
    {
        foreach (var image in chatImages) if (image != null) Destroy(image.gameObject);
        chatImages.Clear();
        if (textures == null || textures.Length == 0) return;
        foreach (var texture in textures)
        {
            var go = new GameObject("ChatImage", typeof(RectTransform), typeof(RawImage));
            go.transform.SetParent(chatContent, false);
            var raw = go.GetComponent<RawImage>();
            raw.texture = texture;
            raw.raycastTarget = true;
            var rt = (RectTransform)go.transform;
            rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
            rt.pivot = new Vector2(0, 1);
            rt.sizeDelta = new Vector2(150, 112);
            var button = go.AddComponent<Button>();
            button.targetGraphic = raw;
            var tex = texture;
            button.onClick.AddListener(() => WhaleImageViewer.Show(tex));
            var close = MakeButton("ChatImageClose", go.transform, "×", new Color(0.72f, 0.22f, 0.24f, 0.96f), Cream);
            var cr = (RectTransform)close.transform;
            cr.anchorMin = cr.anchorMax = new Vector2(1, 1);
            cr.pivot = new Vector2(1, 1);
            cr.sizeDelta = new Vector2(24, 24);
            cr.anchoredPosition = Vector2.zero;
            var card = raw;
            close.onClick.AddListener(() =>
            {
                if (card != null) card.gameObject.SetActive(false);
                chatLayoutDirty = true;
                UpdateChatLayout();
                UpdateToBottom();
            });
            chatImages.Add(raw);
        }
    }

    void UpdateChatLayout()
    {
        if (chatContent == null || chatText == null) return;
        Canvas.ForceUpdateCanvases();
        if (chatRowsRoot != null && (bridge == null || !bridge.IsTyping))
        {
            chatContent.sizeDelta = new Vector2(-28, Mathf.Max(chatRowsHeight + 18f, 10f));
            return;
        }
        var textHeight = chatText.preferredHeight;
        var visible = 0;
        foreach (var image in chatImages)
            if (image != null && image.gameObject.activeSelf) visible++;
        chatContent.sizeDelta = new Vector2(-28, textHeight + visible * 120f + 4f);
        var y = -textHeight - 8f;
        foreach (var image in chatImages)
        {
            if (image == null || !image.gameObject.activeSelf) continue;
            ((RectTransform)image.transform).anchoredPosition = new Vector2(4f, y);
            y -= 120f;
        }
    }

    void UpdateToBottom()
    {
        if (toBottom == null || scroll == null || scroll.content == null || scroll.viewport == null) return;
        var overflow = scroll.content.rect.height > scroll.viewport.rect.height + 2f;
        var show = overflow && scroll.verticalNormalizedPosition > 0.03f;
        if (toBottom.gameObject.activeSelf != show) toBottom.gameObject.SetActive(show);
    }

    void Build()
    {
        var es = FindObjectOfType<EventSystem>();
        if (es == null)
        {
            var go = new GameObject("EventSystem", typeof(EventSystem), typeof(StandaloneInputModule));
            es = go.GetComponent<EventSystem>();
        }
        if (es != null && es.GetComponent<StandaloneInputModule>() == null)
            es.gameObject.AddComponent<StandaloneInputModule>();
        Debug.Log("WHALE_UI_EVENTSYSTEM=" + (es != null) + " module=" + (es != null && es.GetComponent<StandaloneInputModule>() != null));

        var root = new GameObject("NativeUI", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = root.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 100;                 // 层级写死，不靠创建顺序
        var scaler = root.GetComponent<CanvasScaler>();
        ConfigureScaler(scaler);

        rounded = MakeRoundedTexture(32, 10);
        cardSprite = Sprite.Create(rounded, new Rect(0, 0, 32, 32), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(10, 10, 10, 10));
        rounded = MakeRoundedTexture(32, 10);
        buttonSprite = Sprite.Create(rounded, new Rect(0, 0, 32, 32), new Vector2(0.5f, 0.5f), 100f, 0, SpriteMeshType.FullRect, new Vector4(10, 10, 10, 10));

        // 房间背景：独立 Canvas（sortingOrder 1）铺在 UI 之下，主画布不再画不透明底色
        var roomTex = Resources.Load<Texture2D>("WhaleRoom");
        if (roomTex != null)
        {
            var bgCanvasGo = new GameObject("RoomBackdrop", typeof(Canvas), typeof(CanvasScaler));
            var bgCanvas = bgCanvasGo.GetComponent<Canvas>();
            bgCanvas.renderMode = RenderMode.ScreenSpaceOverlay;
            bgCanvas.sortingOrder = 1;
            var bgScaler = bgCanvasGo.GetComponent<CanvasScaler>();
            ConfigureScaler(bgScaler);
            var bgImgGo = new GameObject("Room", typeof(RectTransform), typeof(RawImage));
            bgImgGo.transform.SetParent(bgCanvasGo.transform, false);
            var bgImg = bgImgGo.GetComponent<RawImage>();
            bgImg.texture = roomTex;
            bgImg.color = Color.white;
            bgImg.raycastTarget = false;
            Stretch(bgImg.rectTransform);
            Debug.Log("WHALE_ROOM_BACKDROP " + roomTex.width + "x" + roomTex.height);
        }

        var background = MakeImage("Background", root.transform, roomTex != null ? new Color(1f, 1f, 1f, 0f) : new Color(0.985f, 0.98f, 0.972f, 1f));
        Stretch(background.rectTransform);
        background.raycastTarget = false;

        var model = new GameObject("Model", typeof(RectTransform), typeof(RawImage));
        model.transform.SetParent(root.transform, false);
        modelImage = model.GetComponent<RawImage>();
        modelImage.texture = bridge != null ? bridge.modelTexture : null;
        modelImage.raycastTarget = false;
        Stretch((RectTransform)model.transform);
        var avatar = gameObject.AddComponent<WhaleAvatarView>();
        avatar.Init(bridge, modelImage);
        gameObject.AddComponent<WhaleWheelRouter>();
        gameObject.AddComponent<WhaleScrollVisuals>();

        var creditBg = MakeImage("AvatarCreditBg", root.transform, new Color(0.04f, 0.08f, 0.10f, 0.52f));
        var creditRt = creditBg.rectTransform;
        creditRt.anchorMin = creditRt.anchorMax = new Vector2(0, 0);
        creditRt.pivot = new Vector2(0, 0);
        creditRt.sizeDelta = new Vector2(400, 26);
        creditRt.anchoredPosition = new Vector2(18, 16);
        avatarCredit = MakeLabel("AvatarCredit", creditBg.transform, "", 11, new Color(0.94f, 0.97f, 0.98f, 0.92f), TextAnchor.MiddleLeft, Vector2.zero, new Vector2(-16, 26), Vector2.zero);
        avatarCredit.rectTransform.anchorMin = Vector2.zero;
        avatarCredit.rectTransform.anchorMax = Vector2.one;
        avatarCredit.rectTransform.offsetMin = new Vector2(9, 0);
        avatarCredit.rectTransform.offsetMax = new Vector2(-9, 0);
        avatarCredit.raycastTarget = false;
        creditBg.gameObject.SetActive(false);

        var panel = MakeImage("Panel", root.transform, Glass, cardSprite);
        var pr = panel.rectTransform;
        pr.anchorMin = new Vector2(1, 0);
        pr.anchorMax = new Vector2(1, 1);
        pr.pivot = new Vector2(1, 0.5f);
        pr.anchoredPosition = new Vector2(-24, 0);
        pr.sizeDelta = new Vector2(430, -48);
        panel.type = Image.Type.Sliced;

        var header = MakeImage("Header", pr, GlassSoft);
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.anchoredPosition = Vector2.zero;
        hr.sizeDelta = new Vector2(0, 72);
        MakeLabel("Title", hr, "鱼鱼", 23, Ink, TextAnchor.MiddleLeft, new Vector2(22, 0), new Vector2(-140, 36), new Vector2(0, -6));
        MakeLabel("Sub", hr, "W H I T E   R O O M   ·   L O C A L", 10, new Color(0.55f, 0.58f, 0.6f), TextAnchor.MiddleLeft, new Vector2(24, 0), new Vector2(-48, 22), new Vector2(0, -46));

        var settingsUi = gameObject.AddComponent<WhaleSettingsUi>();
        settingsUi.Init(bridge);
        settingsUiRef = settingsUi;
        var settingsButton = MakeButton("SettingsButton", hr, "设置", Blue, Cream);
        var sbr = (RectTransform)settingsButton.transform;
        sbr.anchorMin = new Vector2(1, 1);
        sbr.anchorMax = new Vector2(1, 1);
        sbr.pivot = new Vector2(1, 1);
        sbr.sizeDelta = new Vector2(64, 30);
        sbr.anchoredPosition = new Vector2(-12, -16);
        settingsButton.onClick.AddListener(() => { Debug.Log("WHALE_SETTINGS_CLICK"); settingsUi.Toggle(); });

        var groupUi = gameObject.AddComponent<WhaleGroupUi>();
        groupUi.Init(bridge);
        groupUiRef = groupUi;
        var groupButton = MakeButton("GroupButton", hr, "群聊", new Color(1f, 1f, 1f, 0.78f), Ink);
        var gbr = (RectTransform)groupButton.transform;
        gbr.anchorMin = new Vector2(1, 1);
        gbr.anchorMax = new Vector2(1, 1);
        gbr.pivot = new Vector2(1, 1);
        gbr.sizeDelta = new Vector2(58, 26);
        gbr.anchoredPosition = new Vector2(-78, -20);
        groupButton.onClick.AddListener(() => { Debug.Log("WHALE_GROUP_CLICK"); groupUi.Toggle(); });
        if (WhaleBridge.NoQQRelease) groupButton.gameObject.SetActive(false);

        var characterUi = gameObject.AddComponent<WhaleCharacterUi>();
        characterUi.Init(bridge);
        characterUiRef = characterUi;
        var characterButton = MakeButton("CharacterButton", hr, "角色", new Color(1f, 1f, 1f, 0.78f), Ink);
        var cbr = (RectTransform)characterButton.transform;
        cbr.anchorMin = new Vector2(1, 1);
        cbr.anchorMax = new Vector2(1, 1);
        cbr.pivot = new Vector2(1, 1);
        cbr.sizeDelta = new Vector2(58, 26);
        cbr.anchoredPosition = new Vector2(-142, -20);
        characterButton.onClick.AddListener(() => { Debug.Log("WHALE_CHARACTER_CLICK"); characterUi.Toggle(); });

        var memoryUi = gameObject.AddComponent<WhaleMemoryUi>();
        memoryUi.Init(bridge);
        memoryUiRef = memoryUi;
        var mindUi = gameObject.AddComponent<WhaleMindUi>();
        mindUi.Init(bridge);
        mindUiRef = mindUi;
        var metaUi = gameObject.AddComponent<WhaleMetaUi>();
        metaUi.Init(bridge);
        metaUiRef = metaUi;
        var selfUi = gameObject.AddComponent<WhaleSelfUi>();
        selfUi.Init(bridge);
        selfUiRef = selfUi;
        var storyUi = gameObject.AddComponent<WhaleStoryUi>();
        storyUi.Init(bridge);
        storyUiRef = storyUi;
        var discoverUi = gameObject.AddComponent<WhaleDiscoverUi>();
        discoverUi.Init(bridge);
        discoverUiRef = discoverUi;
        var serviceUi = gameObject.AddComponent<WhaleServiceUi>();
        serviceUi.Init(bridge);
        serviceUiRef = serviceUi;
        var relationsUi = gameObject.AddComponent<WhaleRelationsUi>();
        relationsUi.Init(bridge);
        relationsUiRef = relationsUi;
        var videoUi = gameObject.AddComponent<WhaleVideoCallUi>();
        videoUi.Init(bridge);
        videoCallUiRef = videoUi;

        status = MakeLabel("Status", pr, "正在连接…", 12, new Color(0.38f, 0.46f, 0.6f), TextAnchor.MiddleLeft, new Vector2(20, 0), new Vector2(-150, 24), new Vector2(0, -82));

        var chat = MakeImage("Chat", pr, new Color(1f, 1f, 1f, 0.62f));
        var cr = chat.rectTransform;
        cr.anchorMin = new Vector2(0, 0);
        cr.anchorMax = new Vector2(1, 1);
        cr.offsetMin = new Vector2(18, 166);
        cr.offsetMax = new Vector2(-18, -112);
        chatRect = cr;
        var chatScroll = chat.gameObject.AddComponent<ScrollRect>();
        chatScroll.viewport = cr;
        chatScroll.horizontal = false;
        chatScroll.vertical = true;
        chatScroll.movementType = ScrollRect.MovementType.Clamped;
        chatScroll.scrollSensitivity = 24f;
        var mask = chat.gameObject.AddComponent<RectMask2D>();
        mask.padding = Vector4.zero;
        var content = new GameObject("Content", typeof(RectTransform), typeof(Text), typeof(ContentSizeFitter));
        content.transform.SetParent(cr, false);
        var contentRect = content.GetComponent<RectTransform>();
        contentRect.anchorMin = new Vector2(0, 1);
        contentRect.anchorMax = new Vector2(1, 1);
        contentRect.pivot = new Vector2(0.5f, 1);
        contentRect.anchoredPosition = new Vector2(0, -12);
        contentRect.sizeDelta = new Vector2(-28, 0);
        chatText = content.GetComponent<Text>();
        chatText.font = font;
        chatText.fontSize = 15;
        chatText.color = Ink;
        chatText.alignment = TextAnchor.UpperLeft;
        chatText.horizontalOverflow = HorizontalWrapMode.Wrap;
        chatText.verticalOverflow = VerticalWrapMode.Overflow;
        chatText.supportRichText = true;
        var fit = content.GetComponent<ContentSizeFitter>();
        fit.verticalFit = ContentSizeFitter.FitMode.Unconstrained; // 高度由文本 + 图片手动计算
        chatContent = contentRect;
        var rowsGo = new GameObject("Rows", typeof(RectTransform));
        rowsGo.transform.SetParent(contentRect, false);
        chatRowsRoot = (RectTransform)rowsGo.transform;
        chatRowsRoot.anchorMin = new Vector2(0, 1);
        chatRowsRoot.anchorMax = new Vector2(1, 1);
        chatRowsRoot.pivot = new Vector2(0.5f, 1);
        chatRowsRoot.anchoredPosition = Vector2.zero;
        chatRowsRoot.sizeDelta = new Vector2(0, 0);
        chatText.enabled = false;
        chatScroll.content = contentRect;
        scroll = chatScroll;

        toBottom = MakeButton("ToBottom", pr, "↓ 最新", new Color(0.37f, 0.58f, 0.67f, 0.96f), Cream);
        var tbr = (RectTransform)toBottom.transform;
        tbr.anchorMin = tbr.anchorMax = new Vector2(1, 0);
        tbr.pivot = new Vector2(1, 0);
        tbr.sizeDelta = new Vector2(82, 26);
        tbr.anchoredPosition = new Vector2(-26, 176);
        toBottom.onClick.AddListener(() =>
        {
            if (scroll != null) scroll.verticalNormalizedPosition = 0f;
            toBottom.gameObject.SetActive(false);
        });
        toBottom.gameObject.SetActive(false);

        var copyChat = MakeButton("CopyChat", pr, "复制", new Color(1f, 1f, 1f, 0.78f), Ink);
        var ccr = (RectTransform)copyChat.transform;
        ccr.anchorMin = ccr.anchorMax = new Vector2(1, 1);
        ccr.pivot = new Vector2(1, 1);
        ccr.sizeDelta = new Vector2(48, 22);
        ccr.anchoredPosition = new Vector2(-20, -84);
        copyChat.onClick.AddListener(() =>
        {
            if (bridge != null) GUIUtility.systemCopyBuffer = bridge.ChatText ?? "";
            copyNoticeUntil = Time.unscaledTime + 1.6f;
        });

        var previewGo = new GameObject("Preview", typeof(RectTransform), typeof(RawImage));
        previewGo.transform.SetParent(pr, false);
        preview = previewGo.GetComponent<RawImage>();
        var prevRt = (RectTransform)previewGo.transform;
        prevRt.anchorMin = prevRt.anchorMax = new Vector2(0, 0);
        prevRt.pivot = new Vector2(0, 0);
        prevRt.sizeDelta = new Vector2(64, 64);
        prevRt.anchoredPosition = new Vector2(18, 108);
        var previewButton = previewGo.AddComponent<Button>();
        previewButton.targetGraphic = preview;
        previewButton.onClick.AddListener(() => WhaleImageViewer.Show(preview != null ? preview.texture : null));
        var previewClose = MakeButton("PreviewClose", previewGo.transform, "×", new Color(0.98f, 0.94f, 0.94f, 0.95f), new Color(0.61f, 0.31f, 0.31f, 1f));
        var pcr = (RectTransform)previewClose.transform;
        pcr.anchorMin = pcr.anchorMax = new Vector2(1, 1);
        pcr.pivot = new Vector2(1, 1);
        pcr.sizeDelta = new Vector2(18, 18);
        pcr.anchoredPosition = Vector2.zero;
        previewClose.onClick.AddListener(HidePreview);
        // 缩略图右上角再放一个更大的关闭键，避免 18px 小叉在低 DPI 下看不见。
        var previewCloseBar = MakeButton("PreviewCloseBar", pr, "×", new Color(0.72f, 0.22f, 0.24f, 0.96f), Cream);
        var pcbr = (RectTransform)previewCloseBar.transform;
        pcbr.anchorMin = pcbr.anchorMax = new Vector2(0, 0);
        pcbr.pivot = new Vector2(0.5f, 0.5f);
        pcbr.sizeDelta = new Vector2(24, 24);
        pcbr.anchoredPosition = new Vector2(70, 160);
        previewCloseBar.onClick.AddListener(HidePreview);
        previewCloseBar.transform.SetAsLastSibling();
        previewCloseBarGo = previewCloseBar.gameObject;
        previewCloseBarGo.SetActive(false);
        preview.gameObject.SetActive(false);

        var inputBg = MakeImage("InputBg", pr, new Color(1f, 1f, 1f, 0.8f), buttonSprite);
        var ir = inputBg.rectTransform;
        ir.anchorMin = new Vector2(0, 0);
        ir.anchorMax = new Vector2(1, 0);
        ir.pivot = new Vector2(0.5f, 0);
        ir.offsetMin = new Vector2(18, 20);
        ir.offsetMax = new Vector2(-118, 66);
        var field = inputBg.gameObject.AddComponent<InputField>();
        field.transition = Selectable.Transition.None;
        var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
        textGo.transform.SetParent(ir, false);
        var textRt = (RectTransform)textGo.transform;
        textRt.anchorMin = Vector2.zero;
        textRt.anchorMax = Vector2.one;
        textRt.offsetMin = new Vector2(12, 4);
        textRt.offsetMax = new Vector2(-12, -4);
        var fieldText = textGo.GetComponent<Text>();
        fieldText.font = font;
        fieldText.fontSize = 15;
        fieldText.color = Ink;
        fieldText.alignment = TextAnchor.MiddleLeft;
        fieldText.supportRichText = false;
        var placeholderGo = new GameObject("Placeholder", typeof(RectTransform), typeof(Text));
        placeholderGo.transform.SetParent(ir, false);
        var prt = (RectTransform)placeholderGo.transform;
        prt.anchorMin = Vector2.zero;
        prt.anchorMax = Vector2.one;
        prt.offsetMin = new Vector2(12, 4);
        prt.offsetMax = new Vector2(-12, -4);
        var placeholder = placeholderGo.GetComponent<Text>();
        placeholder.font = font;
        placeholder.fontSize = 15;
        placeholder.color = new Color(0.55f, 0.58f, 0.62f);
        placeholder.text = "和她说点什么…";
        field.textComponent = fieldText;
        field.placeholder = placeholder;
        field.targetGraphic = inputBg;
        field.lineType = InputField.LineType.SingleLine;
        field.onEndEdit.AddListener(value =>
        {
            if (Input.GetKeyDown(KeyCode.Return) || Input.GetKeyDown(KeyCode.KeypadEnter))
            {
                Send();
                field.ActivateInputField();
            }
        });
        input = field;

        var send = MakeButton("Send", pr, "发送", Blue, Cream);
        var sr = (RectTransform)send.transform;
        sr.anchorMin = new Vector2(1, 0);
        sr.anchorMax = new Vector2(1, 0);
        sr.pivot = new Vector2(1, 0);
        sr.anchoredPosition = new Vector2(-18, 20);
        sr.sizeDelta = new Vector2(88, 46);
        send.onClick.AddListener(Send);

        var close = MakeButton("Close", pr, "关闭服务", new Color(0.98f, 0.94f, 0.94f, 1f), new Color(0.61f, 0.31f, 0.31f, 1f));
        var clr = (RectTransform)close.transform;
        clr.anchorMin = new Vector2(1, 1);
        clr.anchorMax = new Vector2(1, 1);
        clr.pivot = new Vector2(1, 1);
        clr.anchoredPosition = new Vector2(-18, -82);
        clr.sizeDelta = new Vector2(92, 28);
        if (bridge != null) close.onClick.AddListener(bridge.UiStop);

        var mediaUi = gameObject.AddComponent<WhaleMediaUi>();
        mediaUi.Init(bridge);
        mediaUiRef = mediaUi;
        var imageButton = MakeButton("ImageButton", pr, "\u56fe\u7247", new Color(0.97f, 0.975f, 0.98f, 1f), Ink);
        PlaceBottom(imageButton, 18, 74, 54, 28);
        imageButton.onClick.AddListener(() => mediaUi.Open("image"));
        var stickerButton = MakeButton("StickerButton", pr, "\u8868\u60c5", new Color(0.97f, 0.975f, 0.98f, 1f), Ink);
        PlaceBottom(stickerButton, 78, 74, 54, 28);
        stickerButton.onClick.AddListener(() => mediaUi.Open("sticker"));
        var screenButton = MakeButton("ScreenButton", pr, "\u770b\u5c4f\u5e55", new Color(0.97f, 0.975f, 0.98f, 1f), Ink);
        PlaceBottom(screenButton, 138, 74, 70, 28);
        screenButton.onClick.AddListener(() => { if (bridge != null) bridge.UiScreen(); });
        var speakButton = MakeButton("SpeakButton", pr, "\u6717\u8bfb", new Color(0.97f, 0.975f, 0.98f, 1f), Ink);
        PlaceBottom(speakButton, 214, 74, 54, 28);
        speakButton.onClick.AddListener(() => { if (bridge != null) bridge.UiSpeakLast(); });
        var micButton = MakeButton("MicButton", pr, "\u8bed\u97f3", new Color(0.97f, 0.975f, 0.98f, 1f), Ink);
        PlaceBottom(micButton, 274, 74, 54, 28);
        micButton.onClick.AddListener(() => { if (bridge != null) bridge.UiToggleVoiceInput(); });
        var videoButton = MakeButton("VideoButton", pr, "\u89c6\u9891", new Color(0.97f, 0.975f, 0.98f, 1f), Ink);
        PlaceBottom(videoButton, 334, 74, 54, 28);
        videoButton.onClick.AddListener(() => { if (videoCallUiRef != null) videoCallUiRef.Toggle(); });

        var onboarding = gameObject.AddComponent<WhaleOnboardingUi>();
        onboarding.Init(bridge);
        WhaleTray.Start();
    }

    void HidePreview()
    {
        if (preview != null) preview.gameObject.SetActive(false);
        if (previewCloseBarGo != null) previewCloseBarGo.SetActive(false);
        if (chatRect != null) chatRect.offsetMin = new Vector2(18, 166);
    }

    void Send()
    {
        if (bridge == null || input == null) return;
        var text = input.text;
        if (string.IsNullOrWhiteSpace(text)) return;
        if (bridge.UiBusy) { input.ActivateInputField(); return; }   // 上一条还没回来，别再静默丢掉这条
        input.text = "";
        bridge.UiSend(text);
        input.ActivateInputField();
    }

    Image MakeImage(string name, Transform parent, Color color, Sprite sprite = null)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = color;
        image.sprite = sprite;
        if (sprite != null) image.type = Image.Type.Sliced;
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
        text.raycastTarget = false;                               // label 不参与射线，避免抢按钮点击
        return text;
    }

    Button MakeButton(string name, Transform parent, string label, Color color, Color textColor)
    {
        var image = MakeImage(name, parent, color, buttonSprite);
        var button = image.gameObject.AddComponent<Button>();
        button.targetGraphic = image;
        var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
        textGo.transform.SetParent(image.transform, false);
        var rt = (RectTransform)textGo.transform;
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = new Vector2(4, 2);
        rt.offsetMax = new Vector2(-4, -2);
        var text = textGo.GetComponent<Text>();
        text.font = font;
        text.fontSize = 15;
        text.color = textColor;
        text.text = label;
        text.alignment = TextAnchor.MiddleCenter;
        text.raycastTarget = false;
        return button;
    }

    static void PlaceBottom(Button button, float x, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = new Vector2(0, 0);
        rt.anchorMax = new Vector2(0, 0);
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

    static Texture2D MakeRoundedTexture(int size, int radius)
    {
        var tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
        for (var y = 0; y < size; y++)
        for (var x = 0; x < size; x++)
        {
            var dx = 0;
            var dy = 0;
            if (x < radius) dx = radius - x;
            if (x >= size - radius) dx = x - (size - radius - 1);
            if (y < radius) dy = radius - y;
            if (y >= size - radius) dy = y - (size - radius - 1);
            var d = Mathf.Sqrt(dx * dx + dy * dy);
            var a = d <= radius ? 1f : Mathf.Clamp01(1f - (d - radius));
            tex.SetPixel(x, y, new Color(1, 1, 1, a));
        }
        tex.Apply();
        return tex;
    }

    public static void ConfigureScaler(CanvasScaler scaler)
    {
        if (scaler == null) return;
        var s = Mathf.Clamp(UiScale, 0.75f, 1.5f);
        scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
        scaler.referenceResolution = new Vector2(1024f / s, 640f / s);
        scaler.matchWidthOrHeight = 1f;
    }

    public static void ApplyUiScale(float scale)
    {
        UiScale = Mathf.Clamp(scale, 0.75f, 1.5f);
        PlayerPrefs.SetFloat("ui.scale", UiScale);
        PlayerPrefs.Save();
        foreach (var scaler in Resources.FindObjectsOfTypeAll<CanvasScaler>())
            ConfigureScaler(scaler);
    }
}
