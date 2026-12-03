using System;
using System.IO;
using UnityEngine;

/// <summary>Optional per-model adaptation file (adapt.json) next to model3.json.</summary>
[Serializable]
public class WhaleModelProfile
{
    public string displayName;
    public string credit;
    public float scale = 1f;
    public float offsetX;
    public float offsetY;
    public string[] safeExpressions;

    public static WhaleModelProfile Load(string modelPath)
    {
        try
        {
            var dir = Path.GetDirectoryName(modelPath);
            if (string.IsNullOrEmpty(dir)) return null;
            var file = Path.Combine(dir, "adapt.json");
            if (!File.Exists(file)) return null;
            var profile = JsonUtility.FromJson<WhaleModelProfile>(File.ReadAllText(file));
            return profile;
        }
        catch (Exception error)
        {
            Debug.Log("WHALE_MODEL_PROFILE failed " + error.Message);
            return null;
        }
    }
}
