using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// 给多行输入框加「框内滚动」：
/// 框本身高度固定（不会随内容无限变高），内容超出时用滚轮在框里滚动。
/// 只新增子物体与 ScrollRect，不改 InputField 的文本、事件、lineType。
/// </summary>
[RequireComponent(typeof(InputField))]
public class WhaleTextFieldScroll : MonoBehaviour
{
    RectTransform view;
    RectTransform content;
    Text text;
    InputField field;
    float lastHeight = -1f;

    public static void Attach(InputField f)
    {
        if (f == null) return;
        if (f.lineType != InputField.LineType.MultiLineNewline && f.lineType != InputField.LineType.MultiLineSubmit) return;
        if (f.GetComponent<WhaleTextFieldScroll>() != null) return;
        var comp = f.gameObject.AddComponent<WhaleTextFieldScroll>();
        comp.Build();
    }

    void Build()
    {
        field = GetComponent<InputField>();
        text = field != null ? field.textComponent : null;
        if (text == null) return;

        var host = (RectTransform)transform;

        view = new GameObject("CelScroll", typeof(RectTransform), typeof(Image), typeof(RectMask2D), typeof(ScrollRect)).GetComponent<RectTransform>();
        view.SetParent(host, false);
        view.anchorMin = Vector2.zero;
        view.anchorMax = Vector2.one;
        view.offsetMin = Vector2.zero;
        view.offsetMax = Vector2.zero;
        var bg = view.GetComponent<Image>();
        bg.sprite = WhaleUiSprites.Round(2);
        bg.type = Image.Type.Sliced;
        bg.color = new Color(1f, 1f, 1f, 0f);
        bg.raycastTarget = true;   // 透明也要接滚轮

        var sr = view.GetComponent<ScrollRect>();
        sr.horizontal = false;
        sr.vertical = true;
        sr.movementType = ScrollRect.MovementType.Clamped;
        sr.scrollSensitivity = 26f;
        sr.inertia = false;

        // 文本搬进滚动容器，顶部锚定，高度按内容实时算
        var trt = text.rectTransform;
        trt.SetParent(view, false);
        trt.anchorMin = new Vector2(0f, 1f);
        trt.anchorMax = new Vector2(1f, 1f);
        trt.pivot = new Vector2(0.5f, 1f);
        trt.offsetMin = new Vector2(10f, 0f);
        trt.offsetMax = new Vector2(-10f, 0f);
        trt.anchoredPosition = new Vector2(0f, -6f);
        trt.sizeDelta = new Vector2(-20f, Mathf.Max(0f, host.rect.height - 12f));
        text.verticalOverflow = VerticalWrapMode.Overflow;   // 由 RectMask2D 负责裁
        text.horizontalOverflow = HorizontalWrapMode.Wrap;

        content = trt;
        sr.content = content;
    }

    void LateUpdate()
    {
        if (content == null || text == null || view == null) return;
        float h = Mathf.Max(view.rect.height, text.preferredHeight + 12f);
        if (Mathf.Abs(h - lastHeight) > 0.5f)
        {
            lastHeight = h;
            content.sizeDelta = new Vector2(content.sizeDelta.x, h);
        }
    }
}
