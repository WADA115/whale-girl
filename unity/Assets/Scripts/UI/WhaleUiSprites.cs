using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// 运行时生成的 9×9 宫格图形（不依赖任何图片资源，也不从网络下载）。
/// 全部是纯白 alpha 贴图，靠 Image.color 上色，所以同一张 sprite 可以染成任意色。
/// </summary>
public static class WhaleUiSprites
{
    static readonly Dictionary<string, Sprite> cache = new Dictionary<string, Sprite>();

    static float SdRound(float px, float py, float halfW, float halfH, float r)
    {
        float qx = Mathf.Abs(px) - (halfW - r);
        float qy = Mathf.Abs(py) - (halfH - r);
        float ax = Mathf.Max(qx, 0f), ay = Mathf.Max(qy, 0f);
        return Mathf.Sqrt(ax * ax + ay * ay) + Mathf.Min(Mathf.Max(qx, qy), 0f) - r;
    }

    /// <summary>圆角方块（9 宫格，圆角半径=radius 像素）。</summary>
    public static Sprite Round(int radius, int size = 64)
    {
        var key = "round_" + radius + "_" + size;
        if (cache.TryGetValue(key, out var s) && s != null) return s;
        radius = Mathf.Clamp(radius, 1, size / 2 - 1);
        var tex = NewTex(size);
        float half = size / 2f;
        for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
            {
                float d = SdRound(x + 0.5f - half, y + 0.5f - half, half, half, radius);
                float a = Mathf.Clamp01(0.5f - d);
                tex.SetPixel(x, y, new Color(1f, 1f, 1f, a));
            }
        tex.Apply();
        s = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f, 0,
            SpriteMeshType.FullRect, new Vector4(radius, radius, radius, radius));
        cache[key] = s;
        return s;
    }

    /// <summary>空心描边环（9 宫格）。thickness 为线宽像素。</summary>
    public static Sprite Ring(int radius, float thickness = WhaleUiTheme.Border, int size = 64)
    {
        var key = "ring_" + radius + "_" + thickness + "_" + size;
        if (cache.TryGetValue(key, out var s) && s != null) return s;
        radius = Mathf.Clamp(radius, 1, size / 2 - 1);
        var tex = NewTex(size);
        float half = size / 2f;
        for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
            {
                float d = Mathf.Abs(SdRound(x + 0.5f - half, y + 0.5f - half, half, half, radius));
                float a = Mathf.Clamp01(thickness / 2f + 0.5f - d);
                tex.SetPixel(x, y, new Color(1f, 1f, 1f, a));
            }
        tex.Apply();
        var border = radius + Mathf.CeilToInt(thickness) + 1;
        s = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f, 0,
            SpriteMeshType.FullRect, new Vector4(border, border, border, border));
        cache[key] = s;
        return s;
    }

    /// <summary>四角星芒（装饰用，不切片）。</summary>
    public static Sprite Star(int size = 48)
    {
        var key = "star_" + size;
        if (cache.TryGetValue(key, out var s) && s != null) return s;
        var tex = NewTex(size);
        float half = size / 2f;
        for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
            {
                float nx = Mathf.Abs(x + 0.5f - half) / half;
                float ny = Mathf.Abs(y + 0.5f - half) / half;
                float arm = 0.82f;
                float d = Mathf.Min(nx + ny * 5.2f, ny + nx * 5.2f) - arm * 4.2f;
                float a = Mathf.Clamp01(0.5f - d);
                tex.SetPixel(x, y, new Color(1f, 1f, 1f, a));
            }
        tex.Apply();
        s = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f);
        cache[key] = s;
        return s;
    }

    /// <summary>圆形（头像/状态点）。</summary>
    public static Sprite Dot(int size = 48)
    {
        var key = "dot_" + size;
        if (cache.TryGetValue(key, out var s) && s != null) return s;
        var tex = NewTex(size);
        float half = size / 2f;
        for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
            {
                float dx = x + 0.5f - half, dy = y + 0.5f - half;
                float d = Mathf.Sqrt(dx * dx + dy * dy) - (half - 1f);
                float a = Mathf.Clamp01(0.5f - d);
                tex.SetPixel(x, y, new Color(1f, 1f, 1f, a));
            }
        tex.Apply();
        s = Sprite.Create(tex, new Rect(0, 0, size, size), new Vector2(0.5f, 0.5f), 100f);
        cache[key] = s;
        return s;
    }

    static Texture2D NewTex(int size)
    {
        var tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
        tex.wrapMode = TextureWrapMode.Clamp;
        tex.filterMode = FilterMode.Bilinear;
        for (int y = 0; y < size; y++)
            for (int x = 0; x < size; x++)
                tex.SetPixel(x, y, new Color(1f, 1f, 1f, 0f));
        return tex;
    }

    /// <summary>把所有缓存出来的贴图清掉（切分辨率/重载时用）。</summary>
    public static void Clear()
    {
        cache.Clear();
    }
}
