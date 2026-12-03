using UnityEngine;
using UnityEngine.UI;

public class WhaleGroupUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    GameObject lobby;
    GameObject room;
    Text status;
    Text title;
    Text chat;
    InputField input;
    InputField roomName;
    InputField memberName;
    InputField invite;
    ScrollRect scroll;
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

    public void Toggle()
    {
        if (root == null) Build();
        open = !open;
        root.SetActive(open);
        if (bridge != null) bridge.UiGroupMode(open);
        if (open) Refresh();
    }

    void Update()
    {
        if (!open || root == null || bridge == null) return;
        bridge.UiGroupMode(true);
        if (title != null) title.text = string.IsNullOrEmpty(bridge.UiRoomTitle) ? "群聊房间" : bridge.UiRoomTitle;
        if (status != null) status.text = bridge.UiRoomStatus ?? "";
        if (chat != null && chat.text != bridge.UiGroupText)
        {
            chat.text = bridge.UiGroupText ?? "";
            Canvas.ForceUpdateCanvases();
            if (scroll != null) scroll.verticalNormalizedPosition = 0f;
        }
        var inRoom = bridge.UiInRoom;
        if (lobby != null && lobby.activeSelf == inRoom) lobby.SetActive(!inRoom);
        if (room != null && room.activeSelf != inRoom) room.SetActive(inRoom);
    }

    void Refresh()
    {
        if (bridge == null) return;
        if (roomName != null) roomName.text = bridge.UiCreateRoomName;
        if (memberName != null) memberName.text = bridge.UiMemberName;
        if (invite != null) invite.text = bridge.UiInvite;
        if (status != null) status.text = bridge.UiRoomStatus;
        if (title != null) title.text = string.IsNullOrEmpty(bridge.UiRoomTitle) ? "群聊房间" : bridge.UiRoomTitle;
        if (chat != null) chat.text = bridge.UiGroupText;
    }

    void Build()
    {
        var canvasGo = new GameObject("GroupCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 150;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        var dim = MakeImage("Dim", canvasGo.transform, new Color(0.25f, 0.25f, 0.24f, 0.45f));
        Stretch(dim.rectTransform);
        var panel = MakeImage("Panel", canvasGo.transform, new Color(1f, 1f, 1f, 1f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(500, 540);

        var header = MakeImage("Header", panel.transform, new Color(1f, 1f, 1f, 0.72f));
        var hr = header.rectTransform;
        hr.anchorMin = new Vector2(0, 1);
        hr.anchorMax = new Vector2(1, 1);
        hr.pivot = new Vector2(0.5f, 1);
        hr.sizeDelta = new Vector2(0, 58);
        MakeLabel("Title", hr, "群聊", 22, Ink, TextAnchor.MiddleLeft, new Vector2(20, -28), new Vector2(180, 30));
        var close = MakeButton("Close", hr, "关闭", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        var cr = (RectTransform)close.transform;
        cr.anchorMin = new Vector2(1, 0.5f);
        cr.anchorMax = new Vector2(1, 0.5f);
        cr.pivot = new Vector2(1, 0.5f);
        cr.sizeDelta = new Vector2(66, 30);
        cr.anchoredPosition = new Vector2(-14, 0);
        close.onClick.AddListener(Toggle);

        lobby = new GameObject("Lobby", typeof(RectTransform));
        lobby.transform.SetParent(panel.transform, false);
        var lr = (RectTransform)lobby.transform;
        lr.anchorMin = Vector2.zero;
        lr.anchorMax = Vector2.one;
        lr.offsetMin = new Vector2(20, 20);
        lr.offsetMax = new Vector2(-20, -70);
        status = MakeLabel("Status", lobby.transform, "", 11, new Color(0.44f, 0.49f, 0.53f), TextAnchor.UpperLeft, new Vector2(0, -4), new Vector2(440, 20));

        var y = -28f;
        roomName = MakeInput("RoomName", lobby.transform, "房间名", bridge != null ? bridge.UiCreateRoomName : "新房间", ref y, 40);
        memberName = MakeInput("Member", lobby.transform, "昵称", bridge != null ? bridge.UiMemberName : "我", ref y, 40);
        var create = MakeButton("Create", lobby.transform, "创建房间", Blue, Cream);
        Place(create, 0, y, 120, 34);
        y -= 44;
        invite = MakeInput("Invite", lobby.transform, "邀请码", bridge != null ? bridge.UiInvite : "", ref y, 40);
        var join = MakeButton("Join", lobby.transform, "加入房间", new Color(0.97f, 0.975f, 0.98f, 1f), Ink);
        Place(join, 0, y, 120, 34);
        create.onClick.AddListener(() =>
        {
            if (bridge == null) return;
            bridge.UiCreateRoomName = roomName.text;
            bridge.UiMemberName = memberName.text;
            bridge.UiCreateRoom();
        });
        join.onClick.AddListener(() =>
        {
            if (bridge == null) return;
            bridge.UiInvite = invite.text;
            bridge.UiMemberName = memberName.text;
            bridge.UiJoinRoom();
        });
        status.rectTransform.anchoredPosition = new Vector2(0, y - 42);
        status.rectTransform.sizeDelta = new Vector2(440, 24);

        room = new GameObject("Room", typeof(RectTransform));
        room.transform.SetParent(panel.transform, false);
        var rr = (RectTransform)room.transform;
        rr.anchorMin = Vector2.zero;
        rr.anchorMax = Vector2.one;
        rr.offsetMin = new Vector2(18, 16);
        rr.offsetMax = new Vector2(-18, -70);
        title = MakeLabel("RoomTitle", room.transform, "群聊房间", 18, Ink, TextAnchor.MiddleLeft, new Vector2(0, 12), new Vector2(260, 28));
        var leave = MakeButton("Leave", room.transform, "离开", new Color(0.612f, 0.31f, 0.31f, 1f), Cream);
        PlaceRight(leave, 0, 4, 70, 28);
        leave.onClick.AddListener(() => { if (bridge != null) bridge.UiLeaveRoom(); status.text = "已离开房间"; });

        var viewport = MakeImage("Viewport", room.transform, new Color(0.985f, 0.98f, 0.972f, 1f));
        var vr = viewport.rectTransform;
        vr.anchorMin = new Vector2(0, 0);
        vr.anchorMax = new Vector2(1, 1);
        vr.offsetMin = new Vector2(0, 66);
        vr.offsetMax = new Vector2(0, -66);
        viewport.gameObject.AddComponent<RectMask2D>();
        scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 24f;
        var content = new GameObject("Content", typeof(RectTransform), typeof(Text), typeof(ContentSizeFitter));
        content.transform.SetParent(viewport.transform, false);
        var crt = (RectTransform)content.transform;
        crt.anchorMin = new Vector2(0, 1);
        crt.anchorMax = new Vector2(1, 1);
        crt.pivot = new Vector2(0.5f, 1);
        crt.sizeDelta = new Vector2(-24, 0);
        chat = content.GetComponent<Text>();
        chat.font = font;
        chat.fontSize = 15;
        chat.color = Ink;
        chat.alignment = TextAnchor.UpperLeft;
        chat.horizontalOverflow = HorizontalWrapMode.Wrap;
        chat.verticalOverflow = VerticalWrapMode.Overflow;
        content.GetComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
        scroll.content = crt;

        var inputBg = MakeImage("InputBg", room.transform, new Color(0.906f, 0.922f, 0.937f, 1f));
        var ir = inputBg.rectTransform;
        ir.anchorMin = new Vector2(0, 0);
        ir.anchorMax = new Vector2(1, 0);
        ir.pivot = new Vector2(0.5f, 0);
        ir.offsetMin = new Vector2(0, 16);
        ir.offsetMax = new Vector2(-112, 54);
        var field = inputBg.gameObject.AddComponent<InputField>();
        field.transition = Selectable.Transition.None;
        var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
        textGo.transform.SetParent(ir, false);
        Stretch((RectTransform)textGo.transform);
        var fieldText = textGo.GetComponent<Text>();
        fieldText.font = font;
        fieldText.fontSize = 15;
        fieldText.color = Ink;
        fieldText.alignment = TextAnchor.MiddleLeft;
        fieldText.supportRichText = false;
        field.placeholder = MakeLabel("Placeholder", ir, "发到房间…", 13, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(10, 0), new Vector2(-20, 20));
        field.textComponent = fieldText;
        field.targetGraphic = inputBg;
        input = field;
        var send = MakeButton("Send", room.transform, "发送", Blue, Cream);
        var sr = (RectTransform)send.transform;
        sr.anchorMin = new Vector2(1, 0);
        sr.anchorMax = new Vector2(1, 0);
        sr.pivot = new Vector2(1, 0);
        sr.sizeDelta = new Vector2(92, 38);
        sr.anchoredPosition = new Vector2(0, 16);
        send.onClick.AddListener(() =>
        {
            if (bridge == null || input == null || string.IsNullOrWhiteSpace(input.text)) return;
            if (bridge.UiBusy) return;
            var text = input.text;
            input.text = "";
            bridge.UiSendGroup(text);
        });

        room.SetActive(false);
        lobby.SetActive(true);
        root.SetActive(false);
    }

    InputField MakeInput(string name, Transform parent, string placeholderText, string value, ref float y, float height)
    {
        MakeLabel("Label", parent, placeholderText, 12, new Color(0.38f, 0.44f, 0.54f), TextAnchor.MiddleLeft, new Vector2(0, y), new Vector2(-20, 18));
        y -= 20f;
        var bg = MakeImage(name, parent, new Color(0.906f, 0.922f, 0.937f, 1f));
        var rt = bg.rectTransform;
        rt.anchorMin = new Vector2(0, 1);
        rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(0, 1);
        rt.sizeDelta = new Vector2(0, height);
        rt.anchoredPosition = new Vector2(0, y);
        var field = bg.gameObject.AddComponent<InputField>();
        field.transition = Selectable.Transition.None;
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
        text.alignment = TextAnchor.MiddleLeft;
        var ph = MakeLabel("Placeholder", rt, "输入…", 13, new Color(0.44f, 0.49f, 0.53f), TextAnchor.MiddleLeft, new Vector2(10, 0), new Vector2(-20, 18));
        field.textComponent = text;
        field.placeholder = ph;
        field.targetGraphic = bg;
        field.text = value ?? "";
        y -= height + 8;
        return field;
    }

    Text MakeLabel(string name, Transform parent, string value, int size, Color color, TextAnchor align, Vector2 pos, Vector2 box)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Text));
        go.transform.SetParent(parent, false);
        var rt = (RectTransform)go.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 1);
        rt.anchoredPosition = pos;
        rt.sizeDelta = box;
        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = size == 0 ? 14 : size;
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

    void Place(Button button, float x, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 1);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(x, y);
    }

    void PlaceRight(Button button, float right, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(1, 1);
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
