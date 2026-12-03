// 桌宠交互模式借鉴 WhaleIsle（ChisaAlter, MIT）：https://github.com/ChisaAlter/WhaleIsle/blob/main/docs/features/desktop-live2d-pet.md
using System;
using System.Collections;
using UnityEngine;
using UnityEngine.Networking;

[Serializable]
public class PetEventItem
{
    public long seq;
    public long at;
    public string kind;
    public string text;
    public string via;
    public string emotion;
    public float intensity;
    public bool pinned;
    public string url;
}

[Serializable]
public class PetEventsResp
{
    public bool ok;
    public PetEventItem[] events;
    public long next;
}

/// <summary>
/// 宠物事件长轮询：GET /api/pet/events?since=&lt;seq&gt;&amp;wait=20000（x-panel-token）。
/// 断线 5s 重试；Online 维护在线状态并驱动气泡层的离线提示。
/// </summary>
[DisallowMultipleComponent]
public class WhalePetEvents : MonoBehaviour
{
    const string BaseUrl = "http://127.0.0.1:3201";

    public bool Online { get; private set; }
    /// <summary>彻底安静开关（F11 切换，PlayerPrefs pet.quiet）：不弹气泡、不发声；表情保留。</summary>
    public static bool Quiet { get; private set; }
    long cursor;
    bool prevOnline;

    void Start()
    {
        Quiet = PlayerPrefs.GetInt("pet.quiet", 0) == 1;
        cursor = ReadCursor();
        var bubble = GetComponent<WhaleBubble>();
        if (bubble != null) bubble.SetOffline(true); // 首个成功响应前显示"她掉线了…"
        StartCoroutine(PollLoop());
    }

    public static void ToggleQuiet()
    {
        SetQuiet(!Quiet);
    }

    public static void SetQuiet(bool on)
    {
        Quiet = on;
        PlayerPrefs.SetInt("pet.quiet", on ? 1 : 0);
        PlayerPrefs.Save();
        Debug.Log("WHALE_PET_QUIET " + Quiet);
    }

    long ReadCursor()
    {
        var raw = PlayerPrefs.GetString("pet.eventSeq", "");
        long value;
        return long.TryParse(raw, out value) ? value : 0L;
    }

    void SaveCursor(long value)
    {
        if (value > cursor)
        {
            cursor = value;
            PlayerPrefs.SetString("pet.eventSeq", value.ToString());
            PlayerPrefs.Save();
        }
    }

    IEnumerator PollLoop()
    {
        while (true)
        {
            var bridge = FindObjectOfType<WhaleBridge>();
            var token = bridge != null ? bridge.PanelToken : "";
            var url = BaseUrl + "/api/pet/events?since=" + cursor + "&wait=20000";
            using (var req = UnityWebRequest.Get(url))
            {
                req.timeout = 30; // 服务端挂起最长 20s，留余量
                if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
                yield return req.SendWebRequest();
                try
                {
                    if (req.result == UnityWebRequest.Result.Success)
                    {
                        var resp = JsonUtility.FromJson<PetEventsResp>(req.downloadHandler.text);
                        if (resp != null && resp.ok)
                        {
                            Online = true;
                            // 核心重启后序号可能回退（seq 文件刚上线前）：游标比服务端新，
                            // 说明 ring 已重置——把游标归零重新同步，否则桌宠永久"聋"。
                            if (resp.next > 0 && resp.next < cursor) cursor = 0;
                            if (resp.events != null)
                            {
                                foreach (var item in resp.events)
                                    if (item != null) Handle(item);
                            }
                            SaveCursor(resp.next);
                        }
                        else Online = false;
                    }
                    else Online = false;
                }
                catch (System.Exception error)
                {
                    Online = false;
                    Debug.LogWarning("WHALE_PET_EVENTS_ERROR " + error.Message);
                }
            }
            if (Online != prevOnline)
            {
                prevOnline = Online;
                var bubble = GetComponent<WhaleBubble>();
                if (bubble != null) bubble.SetOffline(!Online);
            }
            if (Online) yield return null; // 长轮询语义：立即挂回
            else yield return new WaitForSecondsRealtime(5f);
        }
    }

    void Handle(PetEventItem item)
    {
        try
        {
            var kind = (item.kind ?? "").Trim();
            var text = (item.text ?? "").Trim();
            var bubble = GetComponent<WhaleBubble>();
            Debug.Log("WHALE_PET_EVENT " + kind + " text=" + (text.Length > 24 ? text.Substring(0, 24) + "…" : text));
            switch (kind)
            {
                case "say":
                    if (!Quiet)
                    {
                        if (!string.IsNullOrEmpty(text) && bubble != null) bubble.Show(text, false);
                        var chime = GetComponent<WhalePetVoice>();
                        if (chime != null) chime.Chime();
                    }
                    if (!string.IsNullOrEmpty(item.emotion)) ApplyEmotion(item.emotion, item.intensity);
                    break;
                case "notify":
                    if (!Quiet && !string.IsNullOrEmpty(text) && bubble != null) bubble.Show(text, true);
                    break;
                case "incoming":
                    if ((item.via ?? "").Contains("private") && !string.IsNullOrEmpty(text) && bubble != null)
                    {
                        // 主人私聊消息：短显小气泡（不带前缀，文本本身就是他说的话）
                        var shortText = text.Length > 48 ? SafeSubstring(text, 48) + "…" : text;
                        if (!Quiet) bubble.Show(shortText, false);
                    }
                    // 群聊 incoming 不弹气泡，心情由 mood 事件驱动
                    break;
                case "voice":
                    // 她开口说话（QQ/本地语音已生成）：桌面宠物复用同一条语音播放。
                    if (!Quiet && !string.IsNullOrEmpty(item.url))
                    {
                        var voice = GetComponent<WhalePetVoice>();
                        if (voice != null) voice.Play(item.url);
                    }
                    break;
                case "mood":
                    if (!string.IsNullOrEmpty(item.emotion)) ApplyEmotion(item.emotion, item.intensity);
                    break;
                case "command":
                    {
                        // 托盘/设置面板命令（经 core 转发，不依赖窗口键盘焦点）。
                        var cmd = (item.text ?? "").Trim();
                        var form = WhalePetForm.Instance;
                        if (form == null) break;
                        switch (cmd)
                        {
                            case "cockpit": form.RequestCockpit(); break;
                            case "quiet": form.RequestQuietToggle(); break;
                            case "clickthrough": form.RequestClickThroughToggle(); break;
                        }
                    }
                    break;
                default:
                    break; // 未知事件忽略
            }
        }
        catch (System.Exception error)
        {
            Debug.LogWarning("WHALE_PET_EVENT_HANDLE_ERROR " + error.Message);
        }
    }

    void ApplyEmotion(string emotion, float intensity)
    {
        foreach (var idle in FindObjectsOfType<WhaleIdleMotion>())
            if (idle != null) idle.ApplyPetEmotion(emotion, intensity);
    }

    static string SafeSubstring(string text, int max)
    {
        if (text.Length <= max) return text;
        var cut = max;
        if (char.IsHighSurrogate(text[cut - 1])) cut--; // 别把代理对劈开
        return text.Substring(0, cut);
    }
}
