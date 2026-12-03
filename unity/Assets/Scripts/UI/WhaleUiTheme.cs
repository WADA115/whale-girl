using UnityEngine;

/// <summary>
/// 赛璐璐白青主题的唯一定义处。
/// 所有色值、线宽、圆角、字号都从这里取，禁止在组件里散写魔法数。
/// </summary>
public static class WhaleUiTheme
{
    // ── 文字 ────────────────────────────────────────────────
    public static readonly Color Ink      = Hex("#23485C");   // 主文字
    public static readonly Color Ink2     = Hex("#3C6473");   // 次级文字
    public static readonly Color Muted    = Hex("#83AAB4");   // 说明文字
    public static readonly Color Faint    = Hex("#C2DCE1");   // 极淡分隔

    // ── 品牌青 ──────────────────────────────────────────────
    public static readonly Color Aqua     = Hex("#63CBD8");
    public static readonly Color AquaDeep = Hex("#3AA7B4");
    public static readonly Color AquaLine = Hex("#6DBCD0");   // 统一勾线色
    public static readonly Color AquaSoft = Hex("#DDF3F8");   // 胶囊/选中底
    public static readonly Color MineTint = Hex("#DDF3F9");   // 你的气泡底
    public static readonly Color MineShade= Hex("#C8E7F0");   // 你的气泡压暗

    // ── 面板 ────────────────────────────────────────────────
    public static readonly Color PanelFill = new Color(1f, 1f, 1f, 0.925f);
    public static readonly Color PanelSolid= new Color(1f, 1f, 1f, 0.985f);
    public static readonly Color HeadTint  = new Color(0.949f, 0.988f, 0.996f, 0.95f);
    public static readonly Color ContentTint = new Color(0.965f, 0.988f, 0.996f, 0.94f);
    public static readonly Color ChatFill  = new Color(1f, 1f, 1f, 0.78f);
    public static readonly Color FieldFill = new Color(1f, 1f, 1f, 0.96f);
    public static readonly Color CardFill  = new Color(1f, 1f, 1f, 0.96f);
    public static readonly Color Scrim     = new Color(0.17f, 0.33f, 0.38f, 0.16f);

    // ── 尺寸 ────────────────────────────────────────────────
    public const float Border      = 2.5f;   // 统一勾线宽
    public const float HairBorder  = 1.5f;
    public const int   RPanel      = 22;
    public const int   RCard       = 16;
    public const int   RChip       = 14;
    public const int   RField      = 24;
    public const int   RButton     = 12;

    // ── 字号 ────────────────────────────────────────────────
    public const int FsTitle   = 24;
    public const int FsH2      = 18;
    public const int FsBody    = 15;
    public const int FsLabel   = 14;
    public const int FsCaption = 12;
    public const int FsMicro   = 10;

    public static Color Hex(string hex)
    {
        if (string.IsNullOrEmpty(hex)) return Color.white;
        if (hex[0] == '#') hex = hex.Substring(1);
        if (hex.Length < 6) return Color.white;
        int r = System.Convert.ToInt32(hex.Substring(0, 2), 16);
        int g = System.Convert.ToInt32(hex.Substring(2, 2), 16);
        int b = System.Convert.ToInt32(hex.Substring(4, 2), 16);
        int a = hex.Length >= 8 ? System.Convert.ToInt32(hex.Substring(6, 2), 16) : 255;
        return new Color(r / 255f, g / 255f, b / 255f, a / 255f);
    }

    public static Color WithAlpha(Color c, float a)
    {
        c.a = a;
        return c;
    }

    /// <summary>
    /// 字体族：优先系统雅黑，与工程既有做法一致；缺字体时退到内置字体，避免出现方框。
    /// 按字号缓存：动态字体每次新建都会带一整套纹理图集，反复创建会把 UI 文本全部拖黑。
    /// </summary>
    static readonly System.Collections.Generic.Dictionary<int, Font> fonts =
        new System.Collections.Generic.Dictionary<int, Font>();

    public static Font GetFont(int size)
    {
        if (fonts.TryGetValue(size, out var cached) && cached != null) return cached;
        var f = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", size);
        if (f == null) f = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        fonts[size] = f;
        return f;
    }
}
