// 桌宠交互模式借鉴 WhaleIsle（ChisaAlter, MIT）：https://github.com/ChisaAlter/WhaleIsle/blob/main/docs/features/desktop-live2d-pet.md
using System.Collections;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Networking;

/// <summary>
/// 宠物语音播放：收到 core 的 voice 事件后下载媒体库音频（mp3/wav）并播放。
/// 无口型参数的鲸鱼模型用"出声律动"当说话反馈：播放期间按振幅上下浮沉模型根。
/// 队列上限 2，新语音顶掉旧语音；安静模式可即时停止。
/// </summary>
[DisallowMultipleComponent]
public class WhalePetVoice : MonoBehaviour
{
    AudioSource source;
    readonly Queue<string> queue = new Queue<string>();
    bool playing;
    Vector3 basePos;
    Transform modelRoot;
    ParticleSystem bubbles;

    public bool Speaking => source != null && source.isPlaying;

    void Awake()
    {
        source = gameObject.AddComponent<AudioSource>();
        source.playOnAwake = false;
    }

    void Start()
    {
        var idle = FindObjectOfType<WhaleIdleMotion>();
        if (idle != null) modelRoot = idle.transform;
        if (modelRoot != null) basePos = modelRoot.localPosition;
    }

    public void Play(string url)
    {
        if (string.IsNullOrEmpty(url)) return;
        queue.Enqueue(url);
        while (queue.Count > 2) queue.Dequeue();
        if (!playing) StartCoroutine(Player());
    }

    public void Stop()
    {
        queue.Clear();
        if (source != null) source.Stop();
        playing = false;
        RestoreRoot();
    }

    IEnumerator Player()
    {
        playing = true;
        while (queue.Count > 0)
        {
            var url = queue.Dequeue();
            var full = url.StartsWith("/") ? "http://127.0.0.1:3201" + url : url;
            var audioType = full.ToLowerInvariant().EndsWith(".mp3") ? AudioType.MPEG : AudioType.WAV;
            using (var req = UnityWebRequestMultimedia.GetAudioClip(full, audioType))
            {
                yield return req.SendWebRequest();
                if (req.result != UnityWebRequest.Result.Success)
                {
                    Debug.LogWarning("WHALE_PET_VOICE_FAIL " + req.error);
                    continue;
                }
                var clip = DownloadHandlerAudioClip.GetContent(req);
                if (clip == null || source == null) continue;
                if (modelRoot != null) basePos = modelRoot.localPosition;
                BurstBubbles();
                source.clip = clip;
                source.Play();
                yield return new WaitForSecondsRealtime(clip.length + 0.15f);
                if (source != null && source.clip == clip) source.clip = null;
            }
        }
        playing = false;
        RestoreRoot();
    }

    void Update()
    {
        // 出声律动：播放期间按实时振幅让模型根上下浮沉（鲸鱼没嘴，用身体说话）。
        if (!Speaking || modelRoot == null) return;
        var samples = new float[256];
        source.GetOutputData(samples, 0);
        var sum = 0f;
        for (var i = 0; i < samples.Length; i++) sum += Mathf.Abs(samples[i]);
        var amp = Mathf.Clamp01(sum / samples.Length * 6f);
        modelRoot.localPosition = basePos + Vector3.up * (Mathf.Sin(Time.time * 6f) * 0.12f * amp);
    }

    /// <summary>轻提示音（880→1320Hz 双音）：她回复但没发语音时给个听觉存在感。</summary>
    public void Chime()
    {
        if (source == null || source.isPlaying) return;
        const int rate = 44100;
        var clip = AudioClip.Create("chime", rate * 2 / 10, 1, rate, false);
        var data = new float[rate * 2 / 10];
        for (var i = 0; i < data.Length; i++)
        {
            var t = i / (float)rate;
            var env = Mathf.Exp(-t * 12f);
            var tone = i < rate / 10 ? 880f : 1320f;
            data[i] = Mathf.Sin(2f * Mathf.PI * tone * t) * env * 0.22f;
        }
        clip.SetData(data, 0);
        source.PlayOneShot(clip);
    }

    void RestoreRoot()
    {
        if (modelRoot != null) modelRoot.localPosition = basePos;
    }

    /// <summary>开口时在鲸鱼下方冒一小串泡泡粒子（无口型模型的"出声感"）。</summary>
    void BurstBubbles()
    {
        if (!WhalePetForm.IsCompanion) return;
        if (bubbles == null)
        {
            var go = new GameObject("SpeechBubbles", typeof(ParticleSystem));
            go.transform.SetParent(transform, false);
            go.transform.position = new Vector3(-2.3f, -2.35f, 0f); // 模型下方（鲸鱼"嘴"的位置）
            var ps = go.GetComponent<ParticleSystem>();
            var main = ps.main;
            main.duration = 1.4f;
            main.loop = false;
            main.playOnAwake = false;
            main.startLifetime = new ParticleSystem.MinMaxCurve(0.9f, 1.4f);
            main.startSpeed = new ParticleSystem.MinMaxCurve(0.4f, 1.1f);
            main.startSize = new ParticleSystem.MinMaxCurve(0.06f, 0.18f);
            main.maxParticles = 24;
            main.gravityModifier = -0.25f;
            var emission = ps.emission;
            emission.rateOverTime = 0f;
            var shape = ps.shape;
            shape.shapeType = ParticleSystemShapeType.Circle;
            shape.radius = 0.5f;
            bubbles = ps;
        }
        if (bubbles != null) bubbles.Emit(9);
    }
}
