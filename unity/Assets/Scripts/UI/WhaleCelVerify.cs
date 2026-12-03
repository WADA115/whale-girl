using System;
using System.Collections;
using System.IO;
using UnityEngine;

/// <summary>
/// QA 验收夹具：仅在启动参数带 -whale-verify 时启用。
/// 依次打开 角色 → 内心 → 她 → 设置 → 服务 → 视频通话，逐页截图后退出。
/// 正常启动时完全不介入。
/// </summary>
public static class WhaleCelVerify
{
    static readonly string OutDir = System.IO.Path.Combine(Application.persistentDataPath, "verify");

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Boot()
    {
        bool on = false;
        foreach (var a in Environment.GetCommandLineArgs())
            if (string.Equals(a, "-whale-verify", StringComparison.OrdinalIgnoreCase)) on = true;
        if (!on) return;

        var go = new GameObject("CelVerify");
        UnityEngine.Object.DontDestroyOnLoad(go);
        go.AddComponent<Runner>();
    }

    class Runner : MonoBehaviour
    {
        IEnumerator Start()
        {
            Directory.CreateDirectory(OutDir);
            yield return new WaitForSeconds(5f);
            Dump();

            Close("WhaleCharacterUi");
            Close("WhaleMindUi");
            Close("WhaleSelfUi");
            Close("WhaleStoryUi");
            Close("WhaleSettingsUi");
            Close("WhaleServiceUi");
            Close("WhaleVideoCallUi");
            yield return new WaitForSeconds(1.2f);
            yield return Step("WhaleCharacterUi", "1-character");
            Close("WhaleCharacterUi");
            yield return new WaitForSeconds(0.5f);
            yield return Step("WhaleMindUi", "2-mind");
            Close("WhaleMindUi");
            yield return new WaitForSeconds(0.5f);
            yield return Step("WhaleSelfUi", "3-self");
            Close("WhaleSelfUi");
            yield return new WaitForSeconds(0.6f);

            yield return Step("WhaleStoryUi", "7-story");
            Close("WhaleStoryUi");
            yield return new WaitForSeconds(0.5f);
            yield return Step("WhaleSettingsUi", "4-settings");
            Close("WhaleSettingsUi");
            yield return new WaitForSeconds(0.5f);
            yield return Step("WhaleServiceUi", "5-service");
            Close("WhaleServiceUi");
            yield return new WaitForSeconds(0.5f);
            yield return Step("WhaleVideoCallUi", "6-call");
            Close("WhaleVideoCallUi");

            Close("WhaleCharacterUi");
            Close("WhaleMindUi");
            Close("WhaleSelfUi");
            Close("WhaleSettingsUi");
            Close("WhaleServiceUi");
            yield return new WaitForSeconds(1.4f);
            DumpCanvases();
            Shot("0-main");

            Debug.Log("WHALE_VERIFY DONE");
            yield return new WaitForSeconds(1.2f);
            Application.Quit();
        }

        void Dump()
        {
            foreach (var c in Resources.FindObjectsOfTypeAll<MonoBehaviour>())
            {
                if (c == null || c.gameObject == null || c.gameObject.scene.name == null) continue;
                if (c.GetType().Name.StartsWith("Whale")) Debug.Log("WHALE_VERIFY comp " + c.GetType().Name + " on " + c.gameObject.name);
            }
        }

        void DumpCanvases()
        {
            foreach (var cv in Resources.FindObjectsOfTypeAll<Canvas>())
            {
                if (cv == null || cv.gameObject.scene.name == null) continue;
                var preview = "";
                int i = 0;
                foreach (Transform ch in cv.transform)
                {
                    if (i++ >= 8) break;
                    preview += ch.name + (ch.gameObject.activeSelf ? "" : "(off)") + " ";
                }
                Debug.Log("WHALE_VERIFY canvas " + cv.name + " order=" + cv.sortingOrder +
                          " active=" + cv.gameObject.activeInHierarchy +
                          " kids=" + cv.transform.childCount + " : " + preview);
            }
        }

        IEnumerator Step(string type, string name)
        {
            int n = Toggle(type);
            Debug.Log("WHALE_VERIFY toggle " + type + " hits=" + n);
            yield return new WaitForSeconds(1.6f);
            Shot(name);
            yield return new WaitForSeconds(0.4f);
        }

        int Toggle(string type)
        {
            int n = 0;
            foreach (var c in Resources.FindObjectsOfTypeAll<MonoBehaviour>())
            {
                if (c == null || c.gameObject == null || c.gameObject.scene.name == null) continue;
                if (c.GetType().Name != type) continue;
                var m = c.GetType().GetMethod("Toggle", System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Instance);
                if (m == null) continue;
                m.Invoke(c, null);
                n++;
            }
            return n;
        }

        void Close(string type)
        {
            int n = 0;
            foreach (var c in Resources.FindObjectsOfTypeAll<MonoBehaviour>())
            {
                if (c == null || c.gameObject == null || c.gameObject.scene.name == null) continue;
                if (c.GetType().Name != type) continue;
                var rf = c.GetType().GetField("root", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
                if (rf != null && rf.GetValue(c) is GameObject go && go != null) go.SetActive(false);
                var of = c.GetType().GetField("open", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Instance);
                if (of != null) of.SetValue(c, false);
                n++;
            }
            Debug.Log("WHALE_VERIFY close " + type + " hits=" + n);
        }

        void Shot(string name)
        {
            ScreenCapture.CaptureScreenshot(Path.Combine(OutDir, name + ".png"));
            Debug.Log("WHALE_VERIFY shot " + name);
        }
    }
}
