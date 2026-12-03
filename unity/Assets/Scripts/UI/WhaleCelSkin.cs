using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// 赛璐璐白青皮肤的运行时应用器。
///
/// 设计原则（重要）：
/// 1. 只改"外观"（sprite / color / 字色 / 字号 / 加描边子物体），
///    绝不改 RectTransform 尺寸、按钮 onClick、InputField 逻辑、ScrollRect 绑定。
/// 2. 现有窗口是代码即时生成的，没有 Prefab，所以用扫描 + 命名规则贴肤；
///    新页面则应直接用 WhaleUiKit 搭，不再依赖这里。
/// 3. 贴过一次的对象打标记，不会重复加描边。
/// </summary>
public class WhaleCelSkin : MonoBehaviour
{
    static WhaleCelSkin instance;
    // canvas instanceId → 贴肤时该 canvas 的子物体数量；数量变了就重贴（窗口是代码即时搭建的，
    // 扫描有可能赶在它搭完之前，只贴一次会留下"半成品"外观）
    readonly Dictionary<int, int> styledRoots = new Dictionary<int, int>();

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Boot()
    {
        if (instance != null) return;
        var go = new GameObject("WhaleCelSkin");
        DontDestroyOnLoad(go);
        instance = go.AddComponent<WhaleCelSkin>();
        Debug.Log("WHALE_CEL_SKIN boot");
    }

    void OnEnable()
    {
        // 在 Canvas 真正渲染前贴肤。比 Update 的 0.15s 轮询更早，
        // 避免页面刚打开时先闪一帧旧样式。
        Canvas.willRenderCanvases += Scan;
    }

    void OnDisable()
    {
        Canvas.willRenderCanvases -= Scan;
    }

    void OnDestroy()
    {
        Canvas.willRenderCanvases -= Scan;
    }

    void Scan()
    {
        foreach (var canvas in Resources.FindObjectsOfTypeAll<Canvas>())
        {
            if (canvas == null) continue;
            if (canvas.name == "WhaleCelSkin") continue;
            if (!canvas.gameObject.activeInHierarchy) continue;
            var id = canvas.GetInstanceID();
            var kids = canvas.transform.GetComponentsInChildren<Transform>(true).Length;
            if (canvas.name == "NativeUI") LockChatInput(canvas.transform);   // 每帧钉住输入条几何
            if (styledRoots.TryGetValue(id, out var known) && known == kids) continue;
            styledRoots[id] = kids;
            Apply(canvas);
            // 贴肤会添加描边子物体，把自己造成的增长记进基线，避免无限重贴。
            styledRoots[id] = canvas.transform.GetComponentsInChildren<Transform>(true).Length;
        }
    }

    public static void Apply(Canvas canvas)
    {
        if (canvas == null) return;
        var root = canvas.transform;

        var images = root.GetComponentsInChildren<Image>(true);
        foreach (var img in images) StyleImage(img);
        var raws = root.GetComponentsInChildren<RawImage>(true);
        foreach (var raw in raws) StyleRaw(raw);
        var texts = root.GetComponentsInChildren<Text>(true);
        foreach (var t in texts) StyleText(t);

        // 结构装饰（时间轴 / 卡片分级 / 状态卡 / 滚动高度归位）
        WhaleCelDecor.Apply(root);

        // 滚轮兜底：ScrollRect 必须挂一张可命中射线的图形，否则滚轮事件根本进不来
        EnsureWheelTargets(root);
        // 多行输入框：把文字裁进框内，避免内容一多就溢出到相邻字段
        EnsureInputClip(root);

        Debug.Log("WHALE_CEL_SKIN applied to " + canvas.name + " order=" + canvas.sortingOrder +
                  " images=" + images.Length + " texts=" + texts.Length);
    }

    // 主界面聊天输入条：每帧钉一次几何（宽随面板、高恒 46）。
    // 输入框"反复变高"是别的逻辑在改它的 RectTransform，只靠贴肤帧纠正不了，
    // 所以单独留一个便宜的开销做兜底。
    static RectTransform chatInput;
    static void LockChatInput(Transform root)
    {
        if (chatInput == null || !chatInput.gameObject.activeInHierarchy)
        {
            chatInput = null;
            foreach (var rt in root.GetComponentsInChildren<RectTransform>(true))
            {
                if (rt.gameObject.name == "InputBg" && rt.parent != null && rt.parent.name == "Panel")
                {
                    chatInput = rt;
                    break;
                }
            }
            if (chatInput == null) return;
        }
        chatInput.anchorMin = new Vector2(0f, 0f);
        chatInput.anchorMax = new Vector2(1f, 0f);
        chatInput.pivot = new Vector2(0.5f, 0f);
        chatInput.offsetMin = new Vector2(18f, 20f);
        chatInput.offsetMax = new Vector2(-118f, 66f);
    }

    // ── Image ────────────────────────────────────────────────
    static void StyleImage(Image img)
    {
        if (img == null) return;
        var n = img.gameObject.name;

        // 自己加出来的装饰子物体（描边环、头部分隔线）不能再被当成普通图重贴一次，
        // 否则 9 宫格环会被换成实心圆角矩形，把整个面板内容盖住。
        if (n.StartsWith("Cel") || n == "HeaderLine") return;

        if (n == "Background" || n == "Model" || n == "Room" || n == "Preview") return;

        if (n == "Dim")
        {
            img.color = WhaleUiTheme.Scrim;
            return;
        }

        if (n == "Panel")
        {
            img.sprite = WhaleUiSprites.Round(WhaleUiTheme.RPanel);
            img.type = Image.Type.Sliced;
            img.color = WhaleUiTheme.PanelFill;
            img.raycastTarget = true;
            AddStroke(img, WhaleUiTheme.RPanel, WhaleUiTheme.AquaLine, WhaleUiTheme.Border, 0f, "CelStroke");
            AddStroke(img, WhaleUiTheme.RPanel - 4, new Color(1f, 1f, 1f, 0.9f), 1f, 4f, "CelInner");
            return;
        }

        if (n == "Header")
        {
            img.sprite = WhaleUiSprites.Round(WhaleUiTheme.RCard);
            img.type = Image.Type.Sliced;
            img.color = WhaleUiTheme.HeadTint;
            EnsureHeaderLine(img);
            return;
        }

        if (n == "Viewport")
        {
            img.sprite = WhaleUiSprites.Round(WhaleUiTheme.RCard);
            img.type = Image.Type.Sliced;
            img.color = WhaleUiTheme.ContentTint;
            AddStroke(img, WhaleUiTheme.RCard, WhaleUiTheme.AquaLine, 2f, 1f, "CelStroke");
            // 内容顶到视口上沿会被 2px 描边压住首行，统一留 14px 呼吸位（只动 Content 的 y）
            var content = img.transform.Find("Content");
            if (content != null)
            {
                var crt = (RectTransform)content;
                if (crt.pivot.y > 0.99f && crt.anchoredPosition.y > -14f)
                    crt.anchoredPosition = new Vector2(crt.anchoredPosition.x, -14f);
            }
            return;
        }

        if (n == "List")
        {
            img.sprite = WhaleUiSprites.Round(WhaleUiTheme.RCard);
            img.type = Image.Type.Sliced;
            img.color = WhaleUiTheme.ContentTint;
            AddStroke(img, WhaleUiTheme.RCard, WhaleUiTheme.AquaLine, 2f, 1f, "CelStroke");
            return;
        }

        if (n == "Body")
        {
            img.sprite = WhaleUiSprites.Round(WhaleUiTheme.RCard);
            img.type = Image.Type.Sliced;
            img.color = new Color(1f, 1f, 1f, 0.96f);
            AddStroke(img, WhaleUiTheme.RCard, WhaleUiTheme.AquaLine, 2f, 1f, "CelStroke");
            return;
        }

        if (n == "Chat")
        {
            img.sprite = WhaleUiSprites.Round(WhaleUiTheme.RCard);
            img.type = Image.Type.Sliced;
            img.color = WhaleUiTheme.ChatFill;
            return;
        }

        if (n == "Top" || n == "Controls")
        {
            img.sprite = WhaleUiSprites.Round(WhaleUiTheme.RPanel);
            img.type = Image.Type.Sliced;
            img.color = new Color(1f, 1f, 1f, 0.55f);
            return;
        }

        if (n == "InputBg")
        {
            img.sprite = WhaleUiSprites.Round(WhaleUiTheme.RField);
            img.type = Image.Type.Sliced;
            img.color = WhaleUiTheme.FieldFill;
            AddStroke(img, WhaleUiTheme.RField, WhaleUiTheme.AquaLine, WhaleUiTheme.Border, 0f, "CelStroke");
            // 主界面聊天输入条：把几何钉死（宽随面板、高恒 46），任何其它逻辑
            // 想把它拉高都会在下一帧被纠正回来，避免"输入框反复变高"。
            // 只对主界面（父节点是 Panel）生效，群聊页同名输入框不动。
            if (img.transform.parent != null && img.transform.parent.name == "Panel")
            {
                var irt = img.rectTransform;
                irt.anchorMin = new Vector2(0f, 0f);
                irt.anchorMax = new Vector2(1f, 0f);
                irt.pivot = new Vector2(0.5f, 0f);
                irt.offsetMin = new Vector2(18f, 20f);
                irt.offsetMax = new Vector2(-118f, 66f);
            }
            return;
        }

        // 带按钮的图：按名字决定配色，不动尺寸与事件
        var btn = img.GetComponent<Button>();
        if (btn != null)
        {
            StyleButton(img, btn);
            return;
        }

        // 其它无名图：如果是默认圆角按钮贴图（旧 MakeButton 产物）也统一圆角
        if (img.sprite != null && img.type == Image.Type.Sliced)
        {
            img.sprite = WhaleUiSprites.Round(WhaleUiTheme.RButton);
            img.type = Image.Type.Sliced;
        }
    }

    static void StyleButton(Image img, Button btn)
    {
        var n = img.gameObject.name;
        int radius = WhaleUiTheme.RButton;
        Color fill;
        Color textColor;

        if (n == "Send")
        {
            radius = WhaleUiTheme.RField;
            fill = WhaleUiTheme.Aqua;
            textColor = Color.white;
        }
        else if (n == "Close" || n.Contains("Close"))
        {
            fill = new Color(1f, 1f, 1f, 0.95f);
            textColor = WhaleUiTheme.AquaDeep;
        }
        else if (n == "CharacterButton" || n == "GroupButton" || n == "SettingsButton")
        {
            radius = WhaleUiTheme.RChip;
            fill = new Color(1f, 1f, 1f, 0.92f);
            textColor = WhaleUiTheme.Ink;
        }
        else
        {
            fill = new Color(1f, 1f, 1f, 0.94f);
            textColor = WhaleUiTheme.Ink2;
        }

        img.sprite = WhaleUiSprites.Round(radius);
        img.type = Image.Type.Sliced;
        img.color = fill;
        img.raycastTarget = true;

        if (n != "Send")
            AddStroke(img, radius, WhaleUiTheme.AquaLine, 2.2f, 0f, "CelStroke");
        else
            AddStroke(img, radius, new Color(0.32f, 0.66f, 0.72f, 1f), 1.8f, 0f, "CelStroke");

        foreach (var t in img.GetComponentsInChildren<Text>(true))
        {
            if (t.gameObject.name != "Text") continue;
            t.color = textColor;
            t.fontSize = WhaleUiTheme.FsBody;
            t.font = WhaleUiTheme.GetFont(WhaleUiTheme.FsBody);
            if (n == "Send") t.fontStyle = FontStyle.Bold;
        }
    }

    static void StyleRaw(RawImage raw)
    {
        if (raw == null) return;
        string texName;
        switch (raw.gameObject.name)
        {
            case "Room": texName = "WhaleRoomCel"; break;
            case "RoomTexture": texName = "WhaleRoomCelWide"; break;
            default: return;
        }
        var cel = Resources.Load<Texture2D>(texName);
        if (cel != null && raw.texture != cel)
        {
            raw.texture = cel;
            raw.color = Color.white;
            Debug.Log("WHALE_ROOM_CEL_TEX " + texName + " " + cel.width + "x" + cel.height);
        }
    }

    // ── Text ─────────────────────────────────────────────────
    static void StyleText(Text t)
    {
        if (t == null) return;
        var n = t.gameObject.name;
        var parent = t.transform.parent != null ? t.transform.parent.gameObject.name : "";

        if (n == "Title" && parent == "Discovery")
        {
            t.fontSize = 14;
            t.font = WhaleUiTheme.GetFont(14);
            t.color = WhaleUiTheme.Ink;
            t.fontStyle = FontStyle.Bold;
            return;
        }

        if (n == "Title")
        {
            if (parent != "Header") return;   // 卡片里的同名 Title 交给卡片自己的规则
            t.color = WhaleUiTheme.Ink;
            if (t.fontSize < WhaleUiTheme.FsTitle)
            {
                t.fontSize = WhaleUiTheme.FsTitle;
                t.font = WhaleUiTheme.GetFont(WhaleUiTheme.FsTitle);
            }
            t.fontStyle = FontStyle.Bold;
            // 页标题原本贴得太低，Header 底部那条 1px 分隔线会压进字里；
            // 统一把标题的最低位置钳到 -24，给分隔线留出安全距离。
            var trt = (RectTransform)t.transform;
            if (trt != null && trt.anchoredPosition.y < -22f)
                trt.anchoredPosition = new Vector2(trt.anchoredPosition.x, -22f);
            return;
        }
        if (n == "Sub")
        {
            t.color = WhaleUiTheme.Muted;
            return;
        }
        if (n == "Status")
        {
            t.color = WhaleUiTheme.Hex("#5E8896");
            return;
        }
        if (n == "Placeholder")
        {
            t.color = WhaleUiTheme.WithAlpha(WhaleUiTheme.Muted, 0.95f);
            return;
        }
        if (n == "Text" && parent.Length > 0 && t.transform.parent.GetComponent<Button>() != null)
            return; // 按钮文字由 StyleButton 统一处理

        // ── 时间 / 状态：小一号、低对比 ─────────────────────
        if (n == "When" || n == "Last")
        {
            t.fontSize = 11;
            t.font = WhaleUiTheme.GetFont(11);
            t.color = WhaleUiTheme.Muted;
            t.fontStyle = FontStyle.Normal;
            return;
        }

        // ── 卡片名：二级标题 ───────────────────────────────
        if (n == "Name")
        {
            int size = parent == "Person" ? 17 : 16;
            t.fontSize = size;
            t.font = WhaleUiTheme.GetFont(size);
            t.color = WhaleUiTheme.Ink;
            t.fontStyle = FontStyle.Bold;
            return;
        }
        if (n == "Notes")
        {
            t.fontSize = 13;
            t.font = WhaleUiTheme.GetFont(13);
            t.color = WhaleUiTheme.Ink2;
            t.lineSpacing = 1.25f;
            return;
        }
        if (n == "Meta")
        {
            t.fontSize = 12;
            t.font = WhaleUiTheme.GetFont(12);
            t.color = WhaleUiTheme.Ink2;
            t.fontStyle = FontStyle.Normal;
            return;
        }

        // ── 故事条目标题：小节级 ───────────────────────────
        if (n == "Label" && parent == "StoryKey")
        {
            t.fontSize = 15;
            t.font = WhaleUiTheme.GetFont(15);
            t.color = WhaleUiTheme.Ink;
            t.fontStyle = FontStyle.Bold;
            return;
        }

        // ── 正文字块：统一 15 号 + 行距 ────────────────────
        if (parent == "Content" || parent == "BodyContent")
        {
            t.fontSize = WhaleUiTheme.FsBody;
            t.font = WhaleUiTheme.GetFont(WhaleUiTheme.FsBody);
            t.color = WhaleUiTheme.Ink;
            t.lineSpacing = 1.3f;
            return;
        }

        // ── 设置页：字段名（小节）与字段值分级 ─────────────
        if (n.EndsWith("Label") && n != "Placeholder")
        {
            t.fontSize = 14;
            t.font = WhaleUiTheme.GetFont(14);
            t.color = WhaleUiTheme.Ink;
            t.fontStyle = FontStyle.Normal;
            return;
        }
        if (n == "Label")
        {
            t.fontSize = 13;
            t.font = WhaleUiTheme.GetFont(13);
            t.color = WhaleUiTheme.Ink2;
            t.fontStyle = FontStyle.Bold;
            return;
        }

        // 其余正文/标签：统一墨青，避免旧配色里残留的深灰
        if (t.color.r < 0.35f && t.color.g < 0.35f && t.color.b < 0.4f)
            t.color = WhaleUiTheme.Ink;
    }

    // ── 小工具 ───────────────────────────────────────────────
    static void AddStroke(Image target, int radius, Color color, float thickness, float inset, string childName)
    {
        foreach (var child in target.GetComponentsInChildren<Image>(true))
        {
            if (child.gameObject.name == childName) return;
        }
        var go = new GameObject(childName, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(target.transform, false);
        var img = go.GetComponent<Image>();
        img.sprite = WhaleUiSprites.Ring(radius, thickness);
        img.type = Image.Type.Sliced;
        img.color = color;
        img.raycastTarget = false;
        var rt = img.rectTransform;
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = new Vector2(-inset, -inset);
        rt.offsetMax = new Vector2(inset, inset);
        rt.SetAsLastSibling();
    }

    static void EnsureHeaderLine(Image header)
    {
        foreach (var child in header.GetComponentsInChildren<Image>(true))
            if (child.gameObject.name == "HeaderLine") return;
        var go = new GameObject("HeaderLine", typeof(RectTransform), typeof(Image));
        go.transform.SetParent(header.transform, false);
        var img = go.GetComponent<Image>();
        img.color = WhaleUiTheme.AquaLine;
        img.raycastTarget = false;
        var rt = img.rectTransform;
        rt.anchorMin = new Vector2(0f, 0f);
        rt.anchorMax = new Vector2(1f, 0f);
        rt.pivot = new Vector2(0.5f, 0f);
        rt.sizeDelta = new Vector2(-36f, 2f);
        rt.anchoredPosition = new Vector2(0f, 1f);
        rt.SetAsLastSibling();
    }

    // ── 滚轮：ScrollRect 自身没有可命中的 Graphic 时，补一张全透明底图 ──
    static void EnsureWheelTargets(Transform root)
    {
        foreach (var sr in root.GetComponentsInChildren<ScrollRect>(true))
        {
            if (sr == null) continue;
            var rt = sr.transform as RectTransform;
            if (rt == null) continue;
            if (rt.GetComponent<Graphic>() != null) continue;   // 已经有图/文，滚轮能进来
            var go = new GameObject("CelWheel", typeof(RectTransform), typeof(Image));
            go.transform.SetParent(rt, false);
            go.transform.SetAsFirstSibling();
            var img = go.GetComponent<Image>();
            img.sprite = WhaleUiSprites.Round(2);
            img.type = Image.Type.Sliced;
            img.color = new Color(1f, 1f, 1f, 0f);
            img.raycastTarget = true;   // 透明也照样接滚轮
            var irt = img.rectTransform;
            irt.anchorMin = Vector2.zero;
            irt.anchorMax = Vector2.one;
            irt.offsetMin = Vector2.zero;
            irt.offsetMax = Vector2.zero;
        }
    }

    // ── 多行输入框：框高固定，内容在框内滚，不再无限往外长 ──
    static void EnsureInputClip(Transform root)
    {
        foreach (var f in root.GetComponentsInChildren<InputField>(true))
        {
            if (f == null) continue;
            WhaleTextFieldScroll.Attach(f);
        }
    }
}
