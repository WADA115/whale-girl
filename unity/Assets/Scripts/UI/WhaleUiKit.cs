using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// 可复用的 uGUI 样式构造器：面板、卡片、胶囊、按钮、开关、滑块、滚动区。
/// 新页面建议只用这里的方法搭，保证线宽/圆角/字号永远和主题一致。
/// 只使用 Image / Text / Button / ScrollRect / RectMask2D，不引入任何网页组件。
/// </summary>
public static class WhaleUiKit
{
    public static Image Rect(Transform parent, string name, Color color, int radius, bool sliced = true)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var img = go.GetComponent<Image>();
        img.color = color;
        if (radius > 0)
        {
            img.sprite = WhaleUiSprites.Round(radius);
            img.type = sliced ? Image.Type.Sliced : Image.Type.Simple;
        }
        img.raycastTarget = false;
        return img;
    }

    public static Image Stroke(Image target, int radius, Color color, float thickness = WhaleUiTheme.Border, float inset = 0f)
    {
        if (target == null) return null;
        var go = new GameObject("Stroke", typeof(RectTransform), typeof(Image));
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
        return img;
    }

    public static Image Panel(Transform parent, string name, Color? fill = null, int radius = WhaleUiTheme.RPanel)
    {
        var img = Rect(parent, name, fill ?? WhaleUiTheme.PanelFill, radius);
        img.raycastTarget = true;
        Stroke(img, radius, WhaleUiTheme.AquaLine, WhaleUiTheme.Border);
        Stroke(img, Mathf.Max(2, radius - 3), Color.white, 1f, 4f);
        return img;
    }

    public static Image Card(Transform parent, string name, Color? fill = null)
    {
        var img = Rect(parent, name, fill ?? WhaleUiTheme.CardFill, WhaleUiTheme.RCard);
        Stroke(img, WhaleUiTheme.RCard, WhaleUiTheme.AquaLine, 2.2f);
        return img;
    }

    public static Image Pill(Transform parent, string name, Color? fill = null)
    {
        var img = Rect(parent, name, fill ?? WhaleUiTheme.AquaSoft, WhaleUiTheme.RChip);
        Stroke(img, WhaleUiTheme.RChip, WhaleUiTheme.AquaLine, 1.6f);
        return img;
    }

    public static Image HLine(Transform parent, Color? color = null, float height = 2f)
    {
        var img = Rect(parent, "HLine", color ?? WhaleUiTheme.AquaLine, 0);
        var rt = img.rectTransform;
        rt.anchorMin = new Vector2(0f, 1f);
        rt.anchorMax = new Vector2(1f, 1f);
        rt.pivot = new Vector2(0.5f, 1f);
        rt.sizeDelta = new Vector2(0f, height);
        return img;
    }

    public static Image Sparkle(Transform parent, Vector2 pos, float size = 16f)
    {
        var go = new GameObject("Sparkle", typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var img = go.GetComponent<Image>();
        img.sprite = WhaleUiSprites.Star();
        img.color = WhaleUiTheme.WithAlpha(WhaleUiTheme.Aqua, 0.85f);
        img.raycastTarget = false;
        var rt = img.rectTransform;
        rt.anchorMin = rt.anchorMax = new Vector2(0f, 1f);
        rt.pivot = new Vector2(0f, 1f);
        rt.sizeDelta = new Vector2(size, size);
        rt.anchoredPosition = pos;
        return img;
    }

    public static Text Label(Transform parent, string name, string value, int size,
        Color color, TextAnchor align = TextAnchor.UpperLeft, bool wrap = true, bool bold = false)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Text));
        go.transform.SetParent(parent, false);
        var t = go.GetComponent<Text>();
        t.font = WhaleUiTheme.GetFont(size);
        t.fontSize = size;
        t.color = color;
        t.text = value;
        t.alignment = align;
        t.fontStyle = bold ? FontStyle.Bold : FontStyle.Normal;
        t.supportRichText = true;
        t.horizontalOverflow = wrap ? HorizontalWrapMode.Wrap : HorizontalWrapMode.Overflow;
        t.verticalOverflow = wrap ? VerticalWrapMode.Overflow : VerticalWrapMode.Truncate;
        t.raycastTarget = false;
        return t;
    }

    public static Text Body(Transform parent, string name, int size, Color color, float padX = 20f, float padY = 16f)
    {
        var t = Label(parent, name, "", size, color, TextAnchor.UpperLeft, true, false);
        var rt = t.rectTransform;
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = new Vector2(padX, padY);
        rt.offsetMax = new Vector2(-padX, -padY);
        return t;
    }

    public static Button Button(Transform parent, string name, string label, Color fill, Color textColor,
        int radius = WhaleUiTheme.RButton, bool stroke = true)
    {
        var img = Rect(parent, name, fill, radius);
        img.raycastTarget = true;
        if (stroke) Stroke(img, radius, WhaleUiTheme.AquaLine, 2.2f);
        var btn = img.gameObject.AddComponent<Button>();
        btn.targetGraphic = img;
        btn.transition = Selectable.Transition.ColorTint;
        var colors = btn.colors;
        colors.normalColor = Color.white;
        colors.highlightedColor = new Color(0.94f, 0.99f, 1f, 1f);
        colors.pressedColor = new Color(0.86f, 0.95f, 0.98f, 1f);
        colors.disabledColor = new Color(0.9f, 0.93f, 0.94f, 0.6f);
        btn.colors = colors;
        var t = Label(img.transform, "Text", label, WhaleUiTheme.FsBody, textColor, TextAnchor.MiddleCenter, false, false);
        var rt = t.rectTransform;
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = new Vector2(6f, 2f);
        rt.offsetMax = new Vector2(-6f, -2f);
        return btn;
    }

    public static Button PrimaryButton(Transform parent, string name, string label)
    {
        return Button(parent, name, label, WhaleUiTheme.Aqua, Color.white, WhaleUiTheme.RButton, false);
    }

    public static Toggle ToggleSwitch(Transform parent, string name, bool on, Vector2 size)
    {
        var img = Rect(parent, name, on ? WhaleUiTheme.Aqua : Color.white, 12);
        img.raycastTarget = true;
        Stroke(img, 12, WhaleUiTheme.AquaLine, 2f);
        var toggle = img.gameObject.AddComponent<Toggle>();
        toggle.targetGraphic = img;
        toggle.transition = Selectable.Transition.None;

        var knob = new GameObject("Knob", typeof(RectTransform), typeof(Image));
        knob.transform.SetParent(img.transform, false);
        var k = knob.GetComponent<Image>();
        k.sprite = WhaleUiSprites.Dot();
        k.color = Color.white;
        k.raycastTarget = false;
        var krt = k.rectTransform;
        krt.anchorMin = krt.anchorMax = new Vector2(on ? 1f : 0f, 0.5f);
        krt.pivot = new Vector2(0.5f, 0.5f);
        krt.sizeDelta = new Vector2(18f, 18f);
        krt.anchoredPosition = new Vector2(on ? -11f : 11f, 0f);

        var ring = new GameObject("KnobRing", typeof(RectTransform), typeof(Image));
        ring.transform.SetParent(knob.transform, false);
        var rimg = ring.GetComponent<Image>();
        rimg.sprite = WhaleUiSprites.Ring(9, 1.6f);
        rimg.type = Image.Type.Sliced;
        rimg.color = WhaleUiTheme.AquaLine;
        rimg.raycastTarget = false;
        Stretch(rimg.rectTransform);

        toggle.graphic = k;
        toggle.isOn = on;
        var rt = img.rectTransform;
        rt.sizeDelta = size;
        return toggle;
    }

    public static Slider SliderBar(Transform parent, string name, float value, float width = 210f)
    {
        var root = Rect(parent, name, Color.clear, 0);
        var rt = root.rectTransform;
        rt.sizeDelta = new Vector2(width, 20f);

        var track = Rect(root.transform, "Track", WhaleUiTheme.Hex("#DBEEF4"), 4);
        var trt = track.rectTransform;
        trt.anchorMin = new Vector2(0f, 0.5f);
        trt.anchorMax = new Vector2(1f, 0.5f);
        trt.sizeDelta = new Vector2(0f, 4f);

        var fillArea = new GameObject("FillArea", typeof(RectTransform));
        fillArea.transform.SetParent(root.transform, false);
        var fa = (RectTransform)fillArea.transform;
        fa.anchorMin = new Vector2(0f, 0.5f);
        fa.anchorMax = new Vector2(1f, 0.5f);
        fa.sizeDelta = new Vector2(-18f, 6f);

        var fill = Rect(fillArea.transform, "Fill", WhaleUiTheme.Aqua, 3);
        Stretch(fill.rectTransform);

        var handleArea = new GameObject("HandleArea", typeof(RectTransform));
        handleArea.transform.SetParent(root.transform, false);
        var hrt = (RectTransform)handleArea.transform;
        hrt.anchorMin = Vector2.zero;
        hrt.anchorMax = Vector2.one;
        hrt.offsetMin = new Vector2(9f, 0f);
        hrt.offsetMax = new Vector2(-9f, 0f);

        var handle = new GameObject("Handle", typeof(RectTransform), typeof(Image));
        handle.transform.SetParent(handleArea.transform, false);
        var himg = handle.GetComponent<Image>();
        himg.sprite = WhaleUiSprites.Dot();
        himg.color = Color.white;
        himg.raycastTarget = true;
        var hh = (RectTransform)handle.transform;
        hh.sizeDelta = new Vector2(18f, 18f);

        var ring = new GameObject("Ring", typeof(RectTransform), typeof(Image));
        ring.transform.SetParent(handle.transform, false);
        var rimg = ring.GetComponent<Image>();
        rimg.sprite = WhaleUiSprites.Ring(9, 2f);
        rimg.type = Image.Type.Sliced;
        rimg.color = WhaleUiTheme.AquaDeep;
        rimg.raycastTarget = false;
        Stretch(rimg.rectTransform);

        var slider = root.gameObject.AddComponent<Slider>();
        slider.fillRect = fill.rectTransform;
        slider.handleRect = hh;
        slider.targetGraphic = himg;
        slider.direction = Slider.Direction.LeftToRight;
        slider.minValue = 0f;
        slider.maxValue = 1f;
        slider.value = Mathf.Clamp01(value);
        return slider;
    }

    public static Text ScrollBody(Transform parent, string name, int fontSize, Color color, out ScrollRect scroll,
        float padX = 20f, float padTop = 12f)
    {
        var view = Rect(parent, name, Color.clear, 0);
        view.gameObject.AddComponent<RectMask2D>();
        scroll = view.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 26f;

        var content = new GameObject("Content", typeof(RectTransform), typeof(Text), typeof(ContentSizeFitter));
        content.transform.SetParent(view.transform, false);
        var crt = (RectTransform)content.transform;
        crt.anchorMin = new Vector2(0f, 1f);
        crt.anchorMax = new Vector2(1f, 1f);
        crt.pivot = new Vector2(0.5f, 1f);
        crt.anchoredPosition = new Vector2(0f, -padTop);
        crt.sizeDelta = new Vector2(-padX * 2f, 0f);

        var t = content.GetComponent<Text>();
        t.font = WhaleUiTheme.GetFont(fontSize);
        t.fontSize = fontSize;
        t.color = color;
        t.alignment = TextAnchor.UpperLeft;
        t.horizontalOverflow = HorizontalWrapMode.Wrap;
        t.verticalOverflow = VerticalWrapMode.Overflow;
        t.supportRichText = true;
        t.raycastTarget = false;
        content.GetComponent<ContentSizeFitter>().verticalFit = ContentSizeFitter.FitMode.PreferredSize;
        scroll.content = crt;
        scroll.viewport = (RectTransform)view.transform;
        return t;
    }

    public static RectTransform Stretch(RectTransform rt, float left = 0f, float top = 0f, float right = 0f, float bottom = 0f)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = new Vector2(left, bottom);
        rt.offsetMax = new Vector2(-right, -top);
        return rt;
    }
}
