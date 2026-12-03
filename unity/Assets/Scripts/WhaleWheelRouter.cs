using System.Collections.Generic;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

/// <summary>
/// 全局滚轮兜底：即使鼠标落在装饰子物体或文字上，只要指针在某个可滚动视口里，
/// 也把滚轮转给最上层的 ScrollRect。
/// </summary>
public class WhaleWheelRouter : MonoBehaviour
{
    readonly List<RaycastResult> hits = new List<RaycastResult>();
    readonly List<ScrollRect> scrolls = new List<ScrollRect>();

    void Update()
    {
        var delta = Input.mouseScrollDelta.y;
        if (Mathf.Abs(delta) < 0.01f) return;
        var es = EventSystem.current;
        if (es == null) return;

        var pointer = new PointerEventData(es) { position = Input.mousePosition };
        hits.Clear();
        es.RaycastAll(pointer, hits);
        foreach (var hit in hits)
        {
            if (hit.gameObject == null) continue;
            var own = hit.gameObject.GetComponentInParent<ScrollRect>();
            if (own != null && own.isActiveAndEnabled)
            {
                // ScrollRect 自己会收到滚轮事件，这里不要再动一次。
                return;
            }
        }

        // 指针被装饰层挡住时：按屏幕位置找到可滚动视口，优先最高 sortingOrder。
        scrolls.Clear();
        foreach (var scroll in Resources.FindObjectsOfTypeAll<ScrollRect>())
        {
            if (scroll == null || !scroll.isActiveAndEnabled || !scroll.vertical) continue;
            if (scroll.viewport == null) continue;
            if (!RectTransformUtility.RectangleContainsScreenPoint(scroll.viewport, Input.mousePosition, null)) continue;
            scrolls.Add(scroll);
        }
        if (scrolls.Count == 0) return;
        scrolls.Sort((a, b) =>
        {
            var ca = a.GetComponentInParent<Canvas>();
            var cb = b.GetComponentInParent<Canvas>();
            return (cb != null ? cb.sortingOrder : 0).CompareTo(ca != null ? ca.sortingOrder : 0);
        });
        var target = scrolls[0];
        var next = target.verticalNormalizedPosition + delta * 0.08f;
        target.verticalNormalizedPosition = Mathf.Clamp01(next);
    }
}
