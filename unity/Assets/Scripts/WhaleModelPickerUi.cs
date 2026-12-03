using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using UnityEngine;
using UnityEngine.UI;

/// <summary>
/// 形象选择器：扫描模型目录、列出 Live2D / 图片，点一下就用。
/// 不要求用户会手填路径。
/// </summary>
public class WhaleModelPickerUi : MonoBehaviour
{
    public static string ModelsRoot => Path.GetFullPath(Path.Combine(Application.dataPath, "..", "WhaleModels"));
    public static string LastPickedCredit = "";

    Font font;
    GameObject root;
    RectTransform listContent;
    Text status;
    readonly List<GameObject> rows = new List<GameObject>();
    readonly Dictionary<string, Texture2D> previews = new Dictionary<string, Texture2D>();
    Action<string> onPick;
    readonly List<string> found = new List<string>();

    static readonly Color Ink = new Color(0.12f, 0.16f, 0.22f, 1f);
    static readonly Color Muted = new Color(0.42f, 0.48f, 0.55f, 1f);
    static readonly Color Blue = new Color(0.369f, 0.576f, 0.675f, 1f);
    static readonly Color Cream = new Color(0.984f, 0.969f, 0.945f, 1f);

    public static void Open(Action<string> pick)
    {
        var ui = FindObjectOfType<WhaleModelPickerUi>();
        if (ui == null)
        {
            var go = new GameObject("WhaleModelPickerUi");
            ui = go.AddComponent<WhaleModelPickerUi>();
        }
        ui.onPick = pick;
        ui.Show();
    }

    void Show()
    {
        if (font == null)
        {
            font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 15);
            if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        }
        if (root == null) Build();
        root.SetActive(true);
        root.transform.SetAsLastSibling();
        EnsureFolders();
        Scan();
    }

    void Close()
    {
        if (root != null) root.SetActive(false);
    }

    static void EnsureFolders()
    {
        try { Directory.CreateDirectory(ModelsRoot); } catch { }
        try { Directory.CreateDirectory(Path.Combine(Application.streamingAssetsPath, "WhaleModels")); } catch { }
    }

    List<string> Roots()
    {
        var roots = new List<string>();
        void Add(string path)
        {
            if (string.IsNullOrEmpty(path) || !Directory.Exists(path)) return;
            if (!roots.Contains(path)) roots.Add(path);
        }
        Add(ModelsRoot);
        Add(Path.Combine(Application.streamingAssetsPath, "WhaleModels"));
        return roots;
    }

    void Scan()
    {
        foreach (var row in rows) if (row != null) Destroy(row);
        rows.Clear();
        found.Clear();
        foreach (var dir in Roots())
        {
            try
            {
                foreach (var file in Directory.EnumerateFiles(dir, "*.model3.json", SearchOption.AllDirectories))
                    if (!found.Contains(file)) found.Add(file);
                foreach (var ext in new[] { "*.png", "*.jpg", "*.jpeg" })
                    foreach (var file in Directory.EnumerateFiles(dir, ext, SearchOption.TopDirectoryOnly))
                        if (!found.Contains(file)) found.Add(file);
            }
            catch { }
        }
        found.Sort(StringComparer.OrdinalIgnoreCase);
        var y = -4f;
        foreach (var path in found)
        {
            var isModel = path.EndsWith(".model3.json", StringComparison.OrdinalIgnoreCase);
            var card = MakeImage("PickerRow", listContent, new Color(1f, 1f, 1f, 0.94f));
            var rt = card.rectTransform;
            rt.anchorMin = new Vector2(0, 1);
            rt.anchorMax = new Vector2(1, 1);
            rt.pivot = new Vector2(0.5f, 1);
            rt.sizeDelta = new Vector2(-8, 58);
            rt.anchoredPosition = new Vector2(0, y);
            var button = card.gameObject.AddComponent<Button>();
            button.targetGraphic = card;
            var thumbGo = new GameObject("Thumb", typeof(RectTransform), typeof(RawImage));
            thumbGo.transform.SetParent(card.transform, false);
            var thumb = thumbGo.GetComponent<RawImage>();
            var thumbTexture = Preview(path);
            thumb.texture = thumbTexture;
            thumb.color = thumbTexture != null ? Color.white : new Color(0.82f, 0.88f, 0.90f, 0.9f);
            thumb.raycastTarget = false;
            var tr = (RectTransform)thumbGo.transform;
            tr.anchorMin = tr.anchorMax = new Vector2(0, 1);
            tr.pivot = new Vector2(0, 1);
            tr.sizeDelta = new Vector2(36, 36);
            tr.anchoredPosition = new Vector2(8, -6);
            var name = Path.GetFileNameWithoutExtension(path);
            if (isModel) name = name.Replace(".model3", "") + "  ·  Live2D";
            MakeLabel("Name", card.transform, name, 14, Ink, TextAnchor.MiddleLeft, new Vector2(52, -5), new Vector2(-60, 20));
            MakeLabel("Path", card.transform, ShortPath(path), 9, Muted, TextAnchor.MiddleLeft, new Vector2(52, -23), new Vector2(-60, 14));
            var credit = CreditOf(path);
            if (!string.IsNullOrEmpty(credit))
                MakeLabel("Credit", card.transform, "原型/来源：" + credit, 9, new Color(0.38f, 0.53f, 0.60f), TextAnchor.MiddleLeft, new Vector2(52, -38), new Vector2(-130, 14));
            var captured = path;
            var capturedCredit = credit;
            var isDefault = PlayerPrefs.GetString("whale.avatar.default", "") == captured;
            if (isModel)
            {
                var setDefault = MakeButton("Default" + captured.GetHashCode(), card.transform, isDefault ? "默认" : "设默认", new Color(0.90f, 0.95f, 0.96f, 1f), isDefault ? Blue : Ink);
                var sdr = (RectTransform)setDefault.transform;
                sdr.anchorMin = sdr.anchorMax = new Vector2(1, 0.5f);
                sdr.pivot = new Vector2(1, 0.5f);
                sdr.sizeDelta = new Vector2(64, 24);
                sdr.anchoredPosition = new Vector2(-4, 0);
                setDefault.onClick.AddListener(() =>
                {
                    PlayerPrefs.SetString("whale.avatar.default", captured);
                    PlayerPrefs.Save();
                    status.text = "默认模型：" + Path.GetFileNameWithoutExtension(captured);
                    Scan();
                });
            }
            else
            {
                MakeLabel("Path", card.transform, "图片形象", 9, Muted, TextAnchor.MiddleLeft, new Vector2(52, -38), new Vector2(-130, 14));
            }
            button.onClick.AddListener(() =>
            {
                LastPickedCredit = capturedCredit;
                onPick?.Invoke(captured);
                Close();
            });
            rows.Add(card.gameObject);
            y -= 64f;
        }
        listContent.sizeDelta = new Vector2(listContent.sizeDelta.x, Mathf.Max(160f, -y + 12f));
        status.text = found.Count == 0
            ? "还没找到模型。把 Live2D 文件夹放进下方目录，或点「从文件选择…」。"
            : "共 " + found.Count + " 个形象可选";
    }

    Texture2D Preview(string path)
    {
        if (string.IsNullOrEmpty(path)) return null;
        if (previews.TryGetValue(path, out var cached)) return cached;
        string image = path;
        if (path.EndsWith(".model3.json", StringComparison.OrdinalIgnoreCase))
        {
            image = "";
            var dir = Path.GetDirectoryName(path);
            if (!string.IsNullOrEmpty(dir) && Directory.Exists(dir))
            {
                try
                {
                    var files = Directory.GetFiles(dir, "*.png", SearchOption.AllDirectories);
                    Array.Sort(files);
                    if (files.Length > 0) image = files[0];
                }
                catch { }
            }
        }
        if (string.IsNullOrEmpty(image) || !File.Exists(image)) return null;
        try
        {
            var texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
            if (!texture.LoadImage(File.ReadAllBytes(image)))
            {
                Destroy(texture);
                return null;
            }
            previews[path] = texture;
            if (previews.Count > 30)
            {
                string oldest = null;
                foreach (var pair in previews)
                {
                    if (pair.Key == path) continue;
                    oldest = pair.Key;
                    break;
                }
                if (oldest != null)
                {
                    Destroy(previews[oldest]);
                    previews.Remove(oldest);
                }
            }
            return texture;
        }
        catch { return null; }
    }

    static string CreditOf(string path)
    {
        try
        {
            var dir = Path.GetDirectoryName(path);
            if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) return "";
            foreach (var name in new[] { "CREDIT.txt", "credit.txt", "AUTHOR.txt", "author.txt", "LICENSE.txt", "README.md" })
            {
                var file = Path.Combine(dir, name);
                if (!File.Exists(file)) continue;
                var lines = File.ReadAllLines(file);
                foreach (var line in lines)
                {
                    var text = line.Trim();
                    if (text.Length == 0 || text.StartsWith("#")) continue;
                    if (text.Length > 80) text = text.Substring(0, 80);
                    return text;
                }
            }
        }
        catch { }
        return "";
    }

    static string ShortPath(string path)
    {
        if (string.IsNullOrEmpty(path)) return "";
        return path.Length <= 86 ? path : "…" + path.Substring(path.Length - 83);
    }

    void Build()
    {
        var go = new GameObject("ModelPickerCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = go.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 230;
        WhaleNativeUi.ConfigureScaler(go.GetComponent<CanvasScaler>());
        root = go;

        var dim = MakeImage("Dim", go.transform, new Color(0.02f, 0.04f, 0.06f, 0.55f));
        Stretch(dim.rectTransform);
        var dimButton = dim.gameObject.AddComponent<Button>();
        dimButton.targetGraphic = dim;
        dimButton.onClick.AddListener(Close);

        var panel = MakeImage("Panel", go.transform, new Color(1f, 1f, 1f, 0.99f));
        var pr = panel.rectTransform;
        pr.anchorMin = pr.anchorMax = new Vector2(0.5f, 0.5f);
        pr.pivot = new Vector2(0.5f, 0.5f);
        pr.sizeDelta = new Vector2(760, 600);

        MakeLabel("Title", panel.transform, "选择形象", 23, Ink, TextAnchor.MiddleLeft, new Vector2(22, -28), new Vector2(300, 30));
        var close = MakeButton("Close", panel.transform, "关闭", new Color(0.98f, 0.94f, 0.94f, 1f), new Color(0.61f, 0.31f, 0.31f, 1f));
        PlaceRight(close, 14, -14, 64, 30);

        MakeLabel("Intro", panel.transform,
            "支持 Live2D 的 .model3.json（同目录需要有 .moc3 和纹理），也支持 PNG/JPG 图片。",
            12, Muted, TextAnchor.UpperLeft, new Vector2(22, -66), new Vector2(710, 36));
        MakeLabel("RootHint", panel.transform,
            "模型目录：" + ModelsRoot,
            11, Muted, TextAnchor.MiddleLeft, new Vector2(22, -106), new Vector2(710, 20));

        var viewport = MakeImage("Viewport", panel.transform, new Color(0.98f, 0.985f, 0.99f, 1f));
        var vr = viewport.rectTransform;
        vr.anchorMin = new Vector2(0, 0);
        vr.anchorMax = new Vector2(1, 1);
        vr.offsetMin = new Vector2(20, 88);
        vr.offsetMax = new Vector2(-20, -132);
        viewport.gameObject.AddComponent<RectMask2D>();
        var scroll = viewport.gameObject.AddComponent<ScrollRect>();
        scroll.horizontal = false;
        scroll.vertical = true;
        scroll.movementType = ScrollRect.MovementType.Clamped;
        scroll.scrollSensitivity = 28f;
        var content = new GameObject("ListContent", typeof(RectTransform));
        content.transform.SetParent(viewport.transform, false);
        listContent = (RectTransform)content.transform;
        listContent.anchorMin = new Vector2(0, 1);
        listContent.anchorMax = new Vector2(1, 1);
        listContent.pivot = new Vector2(0.5f, 1);
        listContent.sizeDelta = new Vector2(0, 300);
        scroll.content = listContent;

        status = MakeLabel("Status", panel.transform, "", 11, Muted, TextAnchor.MiddleLeft, new Vector2(22, 58), new Vector2(700, 20));

        var choose = MakeButton("Choose", panel.transform, "从文件选择…", Blue, Cream);
        PlaceBottom(choose, 20, 16, 124, 32);
        choose.onClick.AddListener(() =>
        {
            var path = WhaleFilePicker.OpenImage();
            if (string.IsNullOrEmpty(path)) return;
            onPick?.Invoke(path);
            Close();
        });
        var openDir = MakeButton("OpenDir", panel.transform, "打开模型目录", new Color(0.94f, 0.95f, 0.96f, 1f), Ink);
        PlaceBottom(openDir, 154, 16, 118, 32);
        openDir.onClick.AddListener(() =>
        {
            EnsureFolders();
            try { Process.Start("explorer.exe", ModelsRoot); } catch { }
        });
        var rescan = MakeButton("Rescan", panel.transform, "重新扫描", new Color(0.94f, 0.95f, 0.96f, 1f), Ink);
        PlaceBottom(rescan, 282, 16, 96, 32);
        rescan.onClick.AddListener(Scan);
        var restore = MakeButton("Restore", panel.transform, "恢复默认立绘", new Color(0.94f, 0.95f, 0.96f, 1f), Ink);
        PlaceBottom(restore, 388, 16, 124, 32);
        restore.onClick.AddListener(() => { onPick?.Invoke(""); Close(); });

        root.SetActive(false);
    }

    Image MakeImage(string name, Transform parent, Color color)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = color;
        return image;
    }

    Text MakeLabel(string name, Transform parent, string value, int size, Color color, TextAnchor align, Vector2 pos, Vector2 box)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Text));
        go.transform.SetParent(parent, false);
        var rt = (RectTransform)go.transform;
        rt.anchorMin = new Vector2(0, 1);
        rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(0, 1);
        rt.anchoredPosition = pos;
        rt.sizeDelta = box;
        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = size;
        text.color = color;
        text.text = value;
        text.alignment = align;
        text.raycastTarget = false;
        text.horizontalOverflow = HorizontalWrapMode.Wrap;
        text.verticalOverflow = VerticalWrapMode.Overflow;
        return text;
    }

    Button MakeButton(string name, Transform parent, string label, Color bg, Color fg)
    {
        var image = MakeImage(name, parent, bg);
        var button = image.gameObject.AddComponent<Button>();
        button.targetGraphic = image;
        var go = new GameObject("Text", typeof(RectTransform), typeof(Text));
        go.transform.SetParent(image.transform, false);
        Stretch((RectTransform)go.transform);
        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = 13;
        text.color = fg;
        text.text = label;
        text.alignment = TextAnchor.MiddleCenter;
        text.raycastTarget = false;
        return button;
    }

    static void PlaceRight(Button button, float right, float top, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(1, 1);
        rt.pivot = new Vector2(1, 1);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(-right, -14);
    }

    static void PlaceBottom(Button button, float x, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(0, 0);
        rt.pivot = new Vector2(0, 0);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(x, y);
    }

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
