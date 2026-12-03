using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// 赛璐璐白青的「结构装饰」层：在既有窗口上按语义补出视觉层级，
/// 只新增装饰子物体 / 调整字色字号行距 / 补齐滚动内容高度，
/// 不绑定任何事件，不改数据逻辑。
/// </summary>
public static class WhaleCelDecor
{
    // ── 卡片类型 ─────────────────────────────────────────────
    static readonly Color CardWhite = new Color(1f, 1f, 1f, 0.94f);
    static readonly Color StoryCard = new Color(1f, 1f, 1f, 0.90f);
    static readonly Color SoftLine = new Color(0.427f, 0.737f, 0.816f, 0.55f);
    static readonly Color RailTint = new Color(0.427f, 0.737f, 0.816f, 0.38f);
    static readonly Color DotTint = new Color(0.227f, 0.655f, 0.706f, 1f);
    static readonly Color Coral = new Color(0.851f, 0.557f, 0.557f, 1f);

    public static void Apply(Transform canvasRoot)
    {
        if (canvasRoot == null) return;
        DecorateStory(canvasRoot);
        DecorateRelations(canvasRoot);
        DecorateInfoCards(canvasRoot);
        DecorateStatusRows(canvasRoot);
        FitScrollContents(canvasRoot);
    }

    // ── 故事：左侧列表做成时间轴 ──────────────────────────────
    static void DecorateStory(Transform root)
    {
        foreach (var content in root.GetComponentsInChildren<Transform>(true))
        {
            if (content == null || content.name != "ListContent") continue;
            EnsureRail(content);
        }

        int index = 0;
        foreach (var img in root.GetComponentsInChildren<Image>(true))
        {
            if (img == null || img.gameObject.name != "StoryKey") continue;
            var rt = (RectTransform)img.transform;
            // 左侧留出 26px 时间轴槽位（只收左边，右边与高度不变）
            rt.offsetMin = new Vector2(26f, rt.offsetMin.y);

            img.sprite = WhaleUiSprites.Round(12);
            img.type = Image.Type.Sliced;
            img.color = StoryCard;
            AddRing(img, 12, SoftLine, 1.2f);

            EnsureDot(img.transform, new Vector2(-17f, -21f), 8f, index == 0 ? 10f : 8f, index == 0);
            SetText(img.transform, "Label", 15, WhaleUiTheme.Ink, FontStyle.Bold);
            SetText(img.transform, "When", 11, WhaleUiTheme.Muted, FontStyle.Normal);
            // 长条目名在 42px 卡里换行会压到下面那行时间 → 缩字到一行内
            foreach (var t in img.GetComponentsInChildren<Text>(true))
            {
                if (t == null || t.gameObject.name != "Label") continue;
                t.resizeTextForBestFit = true;
                t.resizeTextMinSize = 11;
                t.resizeTextMaxSize = 15;
                t.verticalOverflow = VerticalWrapMode.Truncate;
            }
            index++;
        }
    }

    static void EnsureRail(Transform listContent)
    {
        foreach (var child in listContent.GetComponentsInChildren<Transform>(true))
            if (child.name == "CelRail") return;
        var go = new GameObject("CelRail", typeof(RectTransform), typeof(Image));
        go.transform.SetParent(listContent, false);
        var img = go.GetComponent<Image>();
        img.sprite = WhaleUiSprites.Round(2);
        img.type = Image.Type.Sliced;
        img.color = RailTint;
        img.raycastTarget = false;
        var rt = img.rectTransform;
        rt.anchorMin = new Vector2(0, 0);
        rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 0.5f);
        rt.offsetMin = new Vector2(8, 10);
        rt.offsetMax = new Vector2(10, -10);
        rt.SetAsFirstSibling();
    }

    // ── 关系：关系卡 ──────────────────────────────────────────
    static void DecorateRelations(Transform root)
    {
        foreach (var img in root.GetComponentsInChildren<Image>(true))
        {
            if (img == null || img.gameObject.name != "Person") continue;
            img.sprite = WhaleUiSprites.Round(14);
            img.type = Image.Type.Sliced;
            img.color = CardWhite;
            AddRing(img, 14, SoftLine, 1.4f);
            EnsureAccent(img.transform);
            SetText(img.transform, "Name", 17, WhaleUiTheme.Ink, FontStyle.Bold);
            SetText(img.transform, "Meta", 12, WhaleUiTheme.Ink2, FontStyle.Normal);
            SetText(img.transform, "Last", 11, WhaleUiTheme.Muted, FontStyle.Normal);
        }
    }

    static void EnsureAccent(Transform card, Color? tint = null)
    {
        foreach (var child in card.GetComponentsInChildren<Transform>(true))
            if (child.name == "CelAccent") return;
        var go = new GameObject("CelAccent", typeof(RectTransform), typeof(Image));
        go.transform.SetParent(card, false);
        var img = go.GetComponent<Image>();
        img.sprite = WhaleUiSprites.Round(2);
        img.type = Image.Type.Sliced;
        img.color = tint ?? DotTint;
        img.raycastTarget = false;
        var rt = img.rectTransform;
        rt.anchorMin = new Vector2(0, 0);
        rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 0.5f);
        rt.offsetMin = new Vector2(0, 12);
        rt.offsetMax = new Vector2(4, -12);
    }

    // ── 记忆卡 / 发现卡：信息卡 ────────────────────────────────
    static void DecorateInfoCards(Transform root)
    {
        foreach (var img in root.GetComponentsInChildren<Image>(true))
        {
            if (img == null) continue;
            string kind = img.gameObject.name;
            if (kind != "Contact" && kind != "Discovery") continue;
            img.sprite = WhaleUiSprites.Round(14);
            img.type = Image.Type.Sliced;
            img.color = CardWhite;
            AddRing(img, 14, SoftLine, 1.4f);
            EnsureAccent(img.transform, kind == "Contact" ? DotTint : SoftLine);
            // 发现页标题可能很长，卡片高度固定，长标题换行会压到下面的来源行 → 改成缩字不换行
            if (kind == "Discovery")
            {
                foreach (var t in img.GetComponentsInChildren<Text>(true))
                {
                    if (t == null || t.gameObject.name != "Title") continue;
                    t.resizeTextForBestFit = true;
                    t.resizeTextMinSize = 10;
                    t.resizeTextMaxSize = 14;
                    t.horizontalOverflow = HorizontalWrapMode.Wrap;
                    t.verticalOverflow = VerticalWrapMode.Truncate;
                }
            }
        }
    }

    // 卡片左侧加了强调条后，正文让出 12px，避免压条
    static void EnsureLeftTextInset(Transform card, float inset)
    {
        foreach (var t in card.GetComponentsInChildren<Text>(true))
        {
            if (t == null) continue;
            var p = t.transform.parent;
            if (p != null && p.GetComponent<Button>() != null) continue;
            var rt = (RectTransform)t.transform;
            if (rt.anchoredPosition.x < inset)
                rt.anchoredPosition = new Vector2(inset, rt.anchoredPosition.y);
        }
    }

    // ── 服务页：把状态行做成状态卡 ────────────────────────────
    static readonly string[] StatusNames = { "Gateway", "SnowLuma", "QQ", "Vision", "TTS" };

    static void DecorateStatusRows(Transform root)
    {
        foreach (var t in root.GetComponentsInChildren<Text>(true))
        {
            if (t == null) continue;
            bool hit = false;
            foreach (var n in StatusNames) if (t.gameObject.name == n) { hit = true; break; }
            if (!hit) continue;

            var rt = (RectTransform)t.transform;
            var card = EnsureStatusCard(t.transform);
            if (card != null)
            {
                var crt = (RectTransform)card.transform;
                crt.anchorMin = rt.anchorMin;
                crt.anchorMax = rt.anchorMax;
                crt.pivot = rt.pivot;
                crt.anchoredPosition = new Vector2(14f, rt.anchoredPosition.y);
                crt.sizeDelta = new Vector2(480f, 24f);
            }

            var state = t.text ?? "";
            var dotColor = (state.Contains("down") || state.Contains("关闭"))
                ? Coral
                : (state.Contains("up") || state.Contains("configured") || state.Contains("正常") ? DotTint : WhaleUiTheme.Muted);
            t.color = WhaleUiTheme.Ink;
            t.fontSize = 14;
            t.font = WhaleUiTheme.GetFont(14);
            // 让出左侧圆点位（只挪一次，重复贴肤不会继续右移）
            if (rt.anchoredPosition.x < 38f)
                rt.anchoredPosition = new Vector2(40f, rt.anchoredPosition.y);
            if (card != null) EnsureDot(card.transform, new Vector2(11f, -12f), 8f, 8f, false, dotColor);
        }
    }

    static Image EnsureStatusCard(Transform textTransform)
    {
        var parent = textTransform.parent;
        if (parent == null) return null;
        foreach (var child in parent.GetComponentsInChildren<Image>(true))
            if (child.name == "CelStatus_" + textTransform.name) return child;
        var go = new GameObject("CelStatus_" + textTransform.name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var img = go.GetComponent<Image>();
        img.sprite = WhaleUiSprites.Round(12);
        img.type = Image.Type.Sliced;
        img.color = new Color(0.949f, 0.976f, 0.985f, 0.99f);
        img.raycastTarget = false;
        go.transform.SetSiblingIndex(textTransform.GetSiblingIndex());
        AddRing(img, 12, SoftLine, 1f);
        return img;
    }

    // ── 通用装饰 ──────────────────────────────────────────────
    static void EnsureDot(Transform parent, Vector2 pos, float size, float alpha, bool big, Color? tint = null)
    {
        foreach (var child in parent.GetComponentsInChildren<Transform>(true))
            if (child.name == "CelDot") return;
        var go = new GameObject("CelDot", typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var img = go.GetComponent<Image>();
        img.sprite = WhaleUiSprites.Dot(24);
        img.color = WhaleUiTheme.WithAlpha(tint ?? DotTint, alpha);
        img.raycastTarget = false;
        var rt = img.rectTransform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0.5f, 0.5f);
        rt.sizeDelta = new Vector2(size, size);
        rt.anchoredPosition = pos;
        rt.SetAsLastSibling();
    }

    static void AddRing(Image target, int radius, Color color, float thickness)
    {
        foreach (var child in target.GetComponentsInChildren<Image>(true))
            if (child.gameObject.name == "CelStroke") return;
        var go = new GameObject("CelStroke", typeof(RectTransform), typeof(Image));
        go.transform.SetParent(target.transform, false);
        var img = go.GetComponent<Image>();
        img.sprite = WhaleUiSprites.Ring(radius, thickness);
        img.type = Image.Type.Sliced;
        img.color = color;
        img.raycastTarget = false;
        var rt = img.rectTransform;
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
        rt.SetAsLastSibling();
    }

    static void SetText(Transform parent, string name, int size, Color color, FontStyle style)
    {
        foreach (var t in parent.GetComponentsInChildren<Text>(true))
        {
            if (t == null || t.gameObject.name != name) continue;
            t.fontSize = size;
            t.font = WhaleUiTheme.GetFont(size);
            t.color = color;
            t.fontStyle = style;
        }
    }

    // ── 滚动内容高度归位（修「最后一项被裁掉、滚不到底」） ────
    static void FitScrollContents(Transform root)
    {
        foreach (var sr in root.GetComponentsInChildren<ScrollRect>(true))
        {
            if (sr == null || sr.content == null) continue;
            var c = sr.content;
            if (c.GetComponent<ContentSizeFitter>() != null) continue;
            if (c.pivot.y < 0.99f) continue;

            float need = 0f;
            for (int i = 0; i < c.childCount; i++)
            {
                var child = c.GetChild(i);
                if (child == null) continue;
                if (child.name == "CelRail") continue;
                var r = (RectTransform)child;
                // 纵向拉伸的子物体其高度会跟着 content 高度走，拿它算"需要多高"会形成
                // 「content 长高 → 子物体更高 → 需要更高 → content 再长高」的正反馈，
                // 表现就是框子每帧/每秒往上长一截。这类子物体不参与计算。
                if (Mathf.Abs(r.anchorMin.y - r.anchorMax.y) > 0.01f) continue;
                float bottom = r.anchoredPosition.y - r.rect.height;
                if (-bottom > need) need = -bottom;
            }
            need += 24f;
            if (need > c.sizeDelta.y + 1f)
                c.sizeDelta = new Vector2(c.sizeDelta.x, need);
        }
    }
}
