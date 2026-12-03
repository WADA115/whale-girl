using UnityEngine;
using UnityEngine.UI;

/// <summary>聊天图片预览：点缩略图打开大图，不再是一张点不动的浮层。</summary>
public class WhaleImageViewer : MonoBehaviour
{
    Font font;
    GameObject root;
    RawImage picture;
    AspectRatioFitter fitter;
    Texture2D current;

    public static void Show(Texture texture)
    {
        if (texture == null) return;
        var ui = FindObjectOfType<WhaleImageViewer>();
        if (ui == null)
        {
            var go = new GameObject("WhaleImageViewer");
            ui = go.AddComponent<WhaleImageViewer>();
        }
        ui.Open(texture);
    }

    void Open(Texture texture)
    {
        if (font == null)
        {
            font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 16);
            if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        }
        if (root == null) Build();
        current = texture as Texture2D;
        picture.texture = texture;
        if (texture != null && texture.height > 0)
            fitter.aspectRatio = (float)texture.width / texture.height;
        root.SetActive(true);
        root.transform.SetAsLastSibling();
    }

    void Build()
    {
        var go = new GameObject("ImageViewerCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = go.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 240;
        WhaleNativeUi.ConfigureScaler(go.GetComponent<CanvasScaler>());
        root = go;

        var dim = MakeImage("Dim", go.transform, new Color(0.04f, 0.06f, 0.08f, 0.86f));
        Stretch(dim.rectTransform);
        var closeDim = dim.gameObject.AddComponent<Button>();
        closeDim.targetGraphic = dim;
        closeDim.onClick.AddListener(Close);

        var frame = MakeImage("Frame", go.transform, new Color(1f, 1f, 1f, 0.10f));
        var fr = frame.rectTransform;
        fr.anchorMin = new Vector2(0.08f, 0.08f);
        fr.anchorMax = new Vector2(0.92f, 0.92f);
        fr.offsetMin = Vector2.zero;
        fr.offsetMax = Vector2.zero;

        var imageGo = new GameObject("Picture", typeof(RectTransform), typeof(RawImage), typeof(AspectRatioFitter));
        imageGo.transform.SetParent(frame.transform, false);
        picture = imageGo.GetComponent<RawImage>();
        fitter = imageGo.GetComponent<AspectRatioFitter>();
        fitter.aspectMode = AspectRatioFitter.AspectMode.FitInParent;
        var rt = (RectTransform)imageGo.transform;
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;

        var close = MakeButton("Close", go.transform, "关闭", new Color(0.98f, 0.94f, 0.94f, 1f), new Color(0.61f, 0.31f, 0.31f, 1f));
        var cr = (RectTransform)close.transform;
        cr.anchorMin = cr.anchorMax = new Vector2(1, 1);
        cr.pivot = new Vector2(1, 1);
        cr.sizeDelta = new Vector2(76, 32);
        cr.anchoredPosition = new Vector2(-26, -22);
        close.onClick.AddListener(Close);
        root.SetActive(false);
    }

    void Update()
    {
        if (root != null && root.activeSelf && Input.GetKeyDown(KeyCode.Escape)) Close();
    }

    void Close()
    {
        if (root != null) root.SetActive(false);
    }

    Image MakeImage(string name, Transform parent, Color color)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var img = go.GetComponent<Image>();
        img.color = color;
        return img;
    }

    Button MakeButton(string name, Transform parent, string label, Color bg, Color fg)
    {
        var image = MakeImage(name, parent, bg);
        var button = image.gameObject.AddComponent<Button>();
        button.targetGraphic = image;
        var textGo = new GameObject("Text", typeof(RectTransform), typeof(Text));
        textGo.transform.SetParent(image.transform, false);
        Stretch((RectTransform)textGo.transform);
        var text = textGo.GetComponent<Text>();
        text.font = font;
        text.fontSize = 14;
        text.color = fg;
        text.text = label;
        text.alignment = TextAnchor.MiddleCenter;
        text.raycastTarget = false;
        return button;
    }

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
