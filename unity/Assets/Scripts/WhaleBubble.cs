// 桌宠交互模式借鉴 WhaleIsle（ChisaAlter, MIT）：https://github.com/ChisaAlter/WhaleIsle/blob/main/docs/features/desktop-live2d-pet.md
using System;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;
using UnityEngine.EventSystems;

/// <summary>气泡点击处理（事件系统派发）。</summary>
public class BubbleClick : MonoBehaviour, IPointerClickHandler
{
    public Action onClick;

    public void OnPointerClick(PointerEventData eventData)
    {
        if (onClick != null) onClick();
    }
}

/// <summary>
/// 气泡层（代码创建，不动场景）：打字机显示、队列上限 3、pin 钉住、
/// 靠近屏幕右缘翻向、隐藏时 raycastTarget=false 不挡点击、离线状态行。
/// </summary>
[DisallowMultipleComponent]
public class WhaleBubble : MonoBehaviour
{
    public static bool PointerOverBubble { get; private set; }

    struct BubbleItem
    {
        public string text;
        public bool pinned;
    }

    GameObject bubbleGo;
    Image bubbleImage;
    Text bubbleText;
    Text statusText;
    readonly Queue<BubbleItem> queue = new Queue<BubbleItem>();
    BubbleItem? current;
    bool typing;
    bool pinnedNow;
    float holdUntil;
    Font font;

    void Awake()
    {
        var canvas = gameObject.AddComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 200;
        gameObject.AddComponent<GraphicRaycaster>();

        font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 16);
        if (font == null) font = Font.CreateDynamicFontFromOSFont("SimHei", 16);
        if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");

        var sprite = Sprite.Create(Texture2D.whiteTexture, new Rect(0, 0, 1, 1), new Vector2(0.5f, 0.5f), 100f);

        bubbleGo = new GameObject("Bubble", typeof(RectTransform), typeof(Image), typeof(Outline), typeof(BubbleClick));
        bubbleGo.transform.SetParent(transform, false);
        bubbleImage = bubbleGo.GetComponent<Image>();
        bubbleImage.sprite = sprite;
        bubbleImage.color = new Color(1f, 1f, 1f, 0.97f);
        bubbleImage.raycastTarget = false;
        var outline = bubbleGo.GetComponent<Outline>();
        outline.effectColor = new Color(0.25f, 0.42f, 0.68f, 0.55f);
        outline.effectDistance = new Vector2(1.5f, -1.5f);
        var click = bubbleGo.GetComponent<BubbleClick>();
        click.onClick = DismissCurrent;

        var br = (RectTransform)bubbleGo.transform;
        br.anchorMin = new Vector2(0.5f, 0f);
        br.anchorMax = new Vector2(0.5f, 0f);
        br.pivot = new Vector2(0.5f, 0f);
        br.anchoredPosition = new Vector2(0f, 14f);
        br.sizeDelta = new Vector2(300f, 0f);
        var fitter = bubbleGo.AddComponent<ContentSizeFitter>();
        fitter.verticalFit = ContentSizeFitter.FitMode.PreferredSize;

        var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
        textGo.transform.SetParent(bubbleGo.transform, false);
        bubbleText = textGo.GetComponent<Text>();
        bubbleText.font = font;
        bubbleText.fontSize = 16;
        bubbleText.color = new Color(0.13f, 0.165f, 0.2f, 1f);
        bubbleText.alignment = TextAnchor.MiddleLeft;
        bubbleText.horizontalOverflow = HorizontalWrapMode.Wrap;
        bubbleText.verticalOverflow = VerticalWrapMode.Overflow;
        bubbleText.raycastTarget = false;
        var tr = (RectTransform)textGo.transform;
        tr.anchorMin = Vector2.zero;
        tr.anchorMax = Vector2.one;
        tr.offsetMin = new Vector2(14f, 10f);
        tr.offsetMax = new Vector2(-14f, -10f);

        var statusGo = new GameObject("Offline", typeof(RectTransform), typeof(Text));
        statusGo.transform.SetParent(transform, false);
        statusText = statusGo.GetComponent<Text>();
        statusText.font = font;
        statusText.fontSize = 13;
        statusText.color = new Color(0.5f, 0.6f, 0.65f, 0.95f);
        statusText.text = "她掉线了…";
        statusText.alignment = TextAnchor.LowerLeft;
        statusText.raycastTarget = false;
        var sr = (RectTransform)statusGo.transform;
        sr.anchorMin = new Vector2(0f, 0f);
        sr.anchorMax = new Vector2(0f, 0f);
        sr.pivot = new Vector2(0f, 0f);
        sr.anchoredPosition = new Vector2(10f, 8f);
        sr.sizeDelta = new Vector2(220f, 22f);
        statusGo.SetActive(false);

        bubbleGo.SetActive(false);
    }

    void Update()
    {
        if (bubbleGo.activeSelf)
        {
            PointerOverBubble = RectTransformUtility.RectangleContainsScreenPoint(bubbleImage.rectTransform, Input.mousePosition, null);
            // 靠近屏幕右缘翻向左侧
            if (WhalePetWindow.TryGetWindowRect(out var window))
            {
                var flip = window.Right > Screen.currentResolution.width - 60;
                var br = (RectTransform)bubbleGo.transform;
                var target = flip ? new Vector2(72f, br.anchoredPosition.y) : new Vector2(0f, br.anchoredPosition.y);
                if (Mathf.Abs(br.anchoredPosition.x - target.x) > 0.5f) br.anchoredPosition = target;
            }
            // 非 pinned：超时收起，进入下一条
            if (!pinnedNow && !typing && Time.unscaledTime >= holdUntil)
            {
                HideBubble();
                Advance();
            }
        }
        else PointerOverBubble = false;
    }

    public void Show(string text, bool pinned)
    {
        if (string.IsNullOrEmpty(text)) return;
        if (text.Length > 200) text = SafeSubstring(text, 200);
        queue.Enqueue(new BubbleItem { text = text, pinned = pinned });
        while (queue.Count > 3) queue.Dequeue(); // 满则丢最旧
        if (current == null && !typing) Advance();
    }

    void Advance()
    {
        current = null;
        typing = false;
        pinnedNow = false;
        HideBubble();
        if (queue.Count == 0) return;
        current = queue.Dequeue();
        StartCoroutine(TypeCurrent());
    }

    void HideBubble()
    {
        if (bubbleGo.activeSelf) bubbleGo.SetActive(false);
        bubbleImage.raycastTarget = false;
    }

    IEnumerator TypeCurrent()
    {
        var item = current.Value;
        var full = item.text;
        bubbleText.text = "";
        bubbleGo.SetActive(true);
        bubbleImage.raycastTarget = true; // 气泡只在可见时接收点击
        pinnedNow = item.pinned;
        typing = true;
        yield return new WaitForSecondsRealtime(0.25f);
        var shown = 0;
        while (shown < full.Length)
        {
            var step = full.Length > 80 ? 3 : 2;
            shown = Mathf.Min(full.Length, shown + step);
            bubbleText.text = SafeSubstring(full, shown);
            yield return new WaitForSecondsRealtime(0.03f);
        }
        typing = false;
        if (!pinnedNow) holdUntil = Time.unscaledTime + Mathf.Max(4f, full.Length * 0.15f);
    }

    public void DismissCurrent()
    {
        if (!bubbleGo.activeSelf) return;
        HideBubble();
        if (current != null)
        {
            var wasPinned = pinnedNow;
            current = null;
            pinnedNow = false;
            typing = false;
            if (wasPinned || queue.Count > 0) Advance();
        }
    }

    public void SetOffline(bool offline)
    {
        if (statusText != null && statusText.gameObject.activeSelf != offline)
            statusText.gameObject.SetActive(offline);
    }

    static string SafeSubstring(string text, int max)
    {
        if (text.Length <= max) return text;
        var cut = max;
        if (char.IsHighSurrogate(text[cut - 1])) cut--;
        return text.Substring(0, cut);
    }
}
