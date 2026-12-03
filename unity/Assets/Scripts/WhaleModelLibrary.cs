using System;
using System.IO;
using UnityEngine;

/// <summary>Finds an optional bundled model when the character card has no avatar path.</summary>
public static class WhaleModelLibrary
{
    static string cached;
    static bool searched;

    public static string FindDefaultModel()
    {
        if (searched) return cached;
        searched = true;
        try
        {
            var preferredPath = PlayerPrefs.GetString("whale.avatar.default", "");
            if (!string.IsNullOrEmpty(preferredPath) && File.Exists(preferredPath))
            {
                cached = preferredPath;
                return cached;
            }
            var appRoot = Application.dataPath != null
                ? Path.GetFullPath(Path.Combine(Application.dataPath, ".."))
                : "";
            var dirs = new[]
            {
                Path.Combine(Application.streamingAssetsPath ?? "", "WhaleModels"),
                Path.Combine(appRoot, "WhaleModels"),
                Path.Combine(appRoot, "Models")
            };
            foreach (var dir in dirs)
            {
                if (!Directory.Exists(dir)) continue;
                // Prefer a model that has an adapt.json profile.
                var preferred = Directory.GetFiles(dir, "*.model3.json", SearchOption.AllDirectories);
                Array.Sort(preferred, StringComparer.OrdinalIgnoreCase);
                foreach (var file in preferred)
                {
                    if (File.Exists(Path.Combine(Path.GetDirectoryName(file) ?? "", "adapt.json")))
                    {
                        cached = file;
                        return cached;
                    }
                }
                if (preferred.Length > 0)
                {
                    cached = preferred[0];
                    return cached;
                }
            }
        }
        catch (Exception error)
        {
            Debug.Log("WHALE_MODEL_LIBRARY failed " + error.Message);
        }
        return null;
    }

    public static string ReadCredit(string modelPath)
    {
        try
        {
            var dir = Path.GetDirectoryName(modelPath);
            if (string.IsNullOrEmpty(dir)) return "";
            var profile = WhaleModelProfile.Load(modelPath);
            if (profile != null && !string.IsNullOrEmpty(profile.credit)) return profile.credit;
            var credit = Path.Combine(dir, "CREDIT.txt");
            if (!File.Exists(credit)) return "";
            var lines = File.ReadAllLines(credit);
            return lines.Length > 0 ? lines[0].Trim() : "";
        }
        catch { return ""; }
    }
}
