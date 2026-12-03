using UnityEngine;

/// <summary>Names of expression files loaded from a model3.json.</summary>
[DisallowMultipleComponent]
public class WhaleLive2DExpressions : MonoBehaviour
{
    public string[] Names = new string[0];

    public bool IsSafe(int index)
    {
        if (Names == null || index < 0 || index >= Names.Length) return false;
        var name = Names[index] ?? "";
        // These are one-shot facial expressions.
        return name.Contains("脸红") || name.Contains("流泪") || name.Contains("流冷汗")
            || name.Contains("＞＜") || name.Contains("圈圈眼") || name.Contains("屑屑眼")
            || name.Contains("爱心眼") || name.Contains("黑脸") || name.Contains("兔牙");
    }
}
