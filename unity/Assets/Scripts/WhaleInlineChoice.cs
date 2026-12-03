using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// 就地选择：选项贴在当前设置行下面展开，不再另开全屏弹层。
/// 直接挂在设置页的 content 下，和原控件处于同一个面板。
/// </summary>
public class WhaleInlineChoice : MonoBehaviour
{
    public class Option
    {
        public string value;
        public string label;
        public Option(string value, string label) { this.value = value; this.label = label; }
    }

    static WhaleInlineChoice currentUi;
    Font font;
    GameObject root;
    readonly List<GameObject> rows = new List<GameObject>();

    static readonly Color Ink = new Color(0.12f, 0.16f, 0.22f, 1f);
    static readonly Color Blue = new Color(0.369f, 0.576f, 0.675f, 1f);
    static readonly Color Cream = new Color(0.984f, 0.969f, 0.945f, 1f);
    static readonly Color Soft = new Color(0.86f, 0.95f, 0.98f, 1f);

    public static void Open(RectTransform anchor, Option[] options, string current, Action<string> pick)
    {
        if (anchor == null) return;
        if (currentUi == null)
        {
            var host = new GameObject("WhaleInlineChoice");
            currentUi = host.AddComponent<WhaleInlineChoice>();
        }
        currentUi.Show(anchor, options, current, pick);
    }

    void Show(RectTransform anchor, Option[] options, string current, Action<string> pick)
    {
        if (font == null)
        {
            font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 14);
            if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        }
        if (root != null) Destroy(root);
        foreach (var row in rows) if (row != null) Destroy(row);
        rows.Clear();

        var count = options == null ? 0 : options.Length;
        var width = 300f;
        var height = Mathf.Max(42f, count * 34f + 10f);
        var holder = new GameObject("InlineChoice", typeof(RectTransform), typeof(Image));
        holder.transform.SetParent(anchor.parent, false);
        root = holder;
        var rt = (RectTransform)holder.transform;
        rt.anchorMin = new Vector2(0, 1);
        rt.anchorMax = new Vector2(0, 1);
        rt.pivot = new Vector2(0, 1);
        var parentWidth = (anchor.parent as RectTransform)?.rect.width ?? 620f;
        var x = Mathf.Max(0f, Mathf.Min(anchor.anchoredPosition.x, parentWidth - width - 8f));
        rt.anchoredPosition = new Vector2(x, anchor.anchoredPosition.y - 34f);
        rt.sizeDelta = new Vector2(width, height);
        holder.GetComponent<Image>().color = new Color(1f, 1f, 1f, 0.98f);
        holder.transform.SetAsLastSibling();

        var y = -5f;
        if (count == 0)
        {
            MakeLabel(holder.transform, "暂无选项", new Vector2(10, y), new Vector2(width - 20, 30), Ink);
            return;
        }
        for (var i = 0; i < count; i++)
        {
            var option = options[i];
            if (option == null) continue;
            var selected = option.value == current;
            var button = MakeButton(holder.transform, (selected ? "✓  " : "    ") + option.label, selected ? Soft : Color.white, Ink);
            var br = (RectTransform)button.transform;
            br.anchorMin = new Vector2(0, 1);
            br.anchorMax = new Vector2(1, 1);
            br.pivot = new Vector2(0.5f, 1);
            br.anchoredPosition = new Vector2(0, y);
            br.sizeDelta = new Vector2(-12, 32);
            var value = option.value;
            button.onClick.AddListener(() =>
            {
                pick?.Invoke(value);
                Close();
            });
            y -= 34f;
        }
    }

    void Close()
    {
        if (root != null) Destroy(root);
        root = null;
        rows.Clear();
    }

    void OnDisable() { Close(); }

    Text MakeLabel(Transform parent, string value, Vector2 pos, Vector2 box, Color color)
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
        text.fontSize = 13;
        text.color = color;
        text.text = value;
        text.raycastTarget = false;
        return text;
    }

    Button MakeButton(Transform parent, string label, Color color, Color textColor)
    {
        var go = new GameObject("Option", typeof(RectTransform), typeof(Image), typeof(Button));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = color;
        var button = go.GetComponent<Button>();
        button.targetGraphic = image;
        var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
        textGo.transform.SetParent(go.transform, false);
        var trt = (RectTransform)textGo.transform;
        trt.anchorMin = Vector2.zero;
        trt.anchorMax = Vector2.one;
        trt.offsetMin = new Vector2(10, 0);
        trt.offsetMax = new Vector2(-10, 0);
        var text = textGo.GetComponent<Text>();
        text.font = font;
        text.fontSize = 13;
        text.color = textColor;
        text.text = label;
        text.alignment = TextAnchor.MiddleLeft;
        text.raycastTarget = false;
        return button;
    }
}
