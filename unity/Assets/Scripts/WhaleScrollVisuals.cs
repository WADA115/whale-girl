using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// 给所有可滚动视口补一条可见的竖向滚动条；内容不够高时自动隐藏。
/// 不改各页布局，只在 ScrollRect 自己下面补装饰。
/// </summary>
public class WhaleScrollVisuals : MonoBehaviour
{
    readonly Dictionary<int, Scrollbar> bars = new Dictionary<int, Scrollbar>();
    float nextScan;

    void Update()
    {
        if (Time.unscaledTime < nextScan) return;
        nextScan = Time.unscaledTime + 0.25f;
        foreach (var scroll in Resources.FindObjectsOfTypeAll<ScrollRect>())
        {
            if (scroll == null || !scroll.isActiveAndEnabled || !scroll.vertical) continue;
            if (scroll.viewport == null) continue;
            var id = scroll.GetInstanceID();
            if (scroll.verticalScrollbar == null && !bars.ContainsKey(id)) bars[id] = MakeBar(scroll);
            var bar = scroll.verticalScrollbar;
            if (bar == null) bars.TryGetValue(id, out bar);
            if (bar == null) continue;
            var overflow = scroll.content != null && scroll.content.rect.height > scroll.viewport.rect.height + 2f;
            if (bar.gameObject.activeSelf != overflow) bar.gameObject.SetActive(overflow);
        }
    }

    Scrollbar MakeBar(ScrollRect scroll)
    {
        var go = new GameObject("AutoScrollbar", typeof(RectTransform), typeof(Image), typeof(Scrollbar));
        go.transform.SetParent(scroll.transform, false);
        var bg = go.GetComponent<Image>();
        bg.color = new Color(0.82f, 0.92f, 0.94f, 0.55f);
        var rt = (RectTransform)go.transform;
        rt.anchorMin = new Vector2(1, 0);
        rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(1, 0.5f);
        rt.sizeDelta = new Vector2(7, -8);
        rt.anchoredPosition = new Vector2(-2, 0);

        var handleGo = new GameObject("Handle", typeof(RectTransform), typeof(Image));
        handleGo.transform.SetParent(go.transform, false);
        var handleImage = handleGo.GetComponent<Image>();
        handleImage.color = new Color(0.33f, 0.57f, 0.65f, 0.92f);
        var hr = (RectTransform)handleGo.transform;
        hr.anchorMin = Vector2.zero;
        hr.anchorMax = Vector2.one;
        hr.offsetMin = new Vector2(1, 1);
        hr.offsetMax = new Vector2(-1, -1);

        var bar = go.GetComponent<Scrollbar>();
        bar.direction = Scrollbar.Direction.BottomToTop;
        bar.handleRect = hr;
        bar.targetGraphic = handleImage;
        bar.transition = Selectable.Transition.ColorTint;
        scroll.verticalScrollbar = bar;
        scroll.verticalScrollbarVisibility = ScrollRect.ScrollbarVisibility.AutoHide;
        go.SetActive(false);
        go.transform.SetAsLastSibling();
        return bar;
    }
}
