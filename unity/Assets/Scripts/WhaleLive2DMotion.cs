using Live2D.Cubism.Core;
using Live2D.Cubism.Framework.Motion;
using Live2D.Cubism.Framework.MotionFade;
using UnityEngine;

/// <summary>
/// 播放 motion3 动作（直驱求值，绕过 Animator）。
/// 运行时用 CubismMotion3Json.ToAnimationClip 生成的曲线走的是 legacy 绑定，
/// Animator/PlayableGraph 根本不套用它们——所以"播放中但参数全 0"。
/// 这里直接用 CubismFadeMotionData.ParameterCurves 逐帧求值写进参数。
/// </summary>
[DisallowMultipleComponent]
public class WhaleLive2DMotion : MonoBehaviour
{
    public CubismMotionController Controller;  // 兼容字段，不再使用
    public AnimationClip[] Clips;
    public string[] ClipNames;
    public CubismFadeMotionData[] FadeMotions; // 曲线数据（与 Clips 一一对应）

    CubismModel model;
    int currentIndex = -1;
    bool loop;
    float startTime;
    float length;
    bool playing;

    public bool HasMotion => Clips != null && Clips.Length > 0 && FadeMotions != null && FadeMotions.Length == Clips.Length;
    public bool IsPlaying => playing;

    void Awake()
    {
        model = GetComponent<CubismModel>();
    }

    /// <summary>首个动作为 IDLE，默认循环播放。</summary>
    public void PlayIdle()
    {
        PlayClip(0, true);
    }

    public bool PlayClip(int index, bool loop = false)
    {
        if (!HasMotion || index < 0 || index >= Clips.Length) return false;
        currentIndex = index;
        this.loop = loop;
        startTime = Time.time;
        length = FadeMotions[index] != null && FadeMotions[index].MotionLength > 0f
            ? FadeMotions[index].MotionLength
            : (Clips[index] != null ? Clips[index].length : 0f);
        if (length <= 0f) length = 6f;
        playing = true;
        return true;
    }

    public int FindClip(string name)
    {
        if (ClipNames == null || string.IsNullOrEmpty(name)) return -1;
        for (var i = 0; i < ClipNames.Length; i++)
            if (string.Equals(ClipNames[i], name, System.StringComparison.OrdinalIgnoreCase)) return i;
        return -1;
    }

    public float ClipLength(int index)
    {
        if (FadeMotions != null && index >= 0 && index < FadeMotions.Length && FadeMotions[index] != null && FadeMotions[index].MotionLength > 0f)
            return FadeMotions[index].MotionLength;
        if (Clips != null && index >= 0 && index < Clips.Length && Clips[index] != null) return Clips[index].length;
        return 0f;
    }

    public void Stop()
    {
        playing = false;
        currentIndex = -1;
    }

    // LateUpdate：在程序化 idle 之后套用，显式动作（手势/IDLE）压过待机摆动。
    void LateUpdate()
    {
        if (!playing || currentIndex < 0 || model == null) return;
        if (FadeMotions == null || currentIndex >= FadeMotions.Length) return;
        var data = FadeMotions[currentIndex];
        if (data == null || data.ParameterCurves == null || data.ParameterIds == null) return;

        var elapsed = Time.time - startTime;
        if (!loop && elapsed >= length)
        {
            // 一次性动作结束，恢复 IDLE 循环——否则"放一次动作就动不了"
            PlayIdle();
            return;
        }
        var t = loop ? Mathf.Repeat(elapsed, length) : Mathf.Min(elapsed, length);

        var fadeIn = data.FadeInTime <= 0f ? 1f : Mathf.Clamp01(elapsed / data.FadeInTime);
        var fadeOut = 1f;
        if (!loop && data.FadeOutTime > 0f && length > 0f)
            fadeOut = Mathf.Clamp01((length - elapsed) / data.FadeOutTime);
        var weight = fadeIn * fadeOut;

        for (var i = 0; i < data.ParameterIds.Length; i++)
        {
            var id = data.ParameterIds[i];
            if (string.IsNullOrEmpty(id) || data.ParameterCurves[i] == null) continue;
            var v = data.ParameterCurves[i].Evaluate(t);
            foreach (var p in model.Parameters)
            {
                if (p.Id != id) continue;
                p.Value = Mathf.Lerp(p.Value, v, weight);
                break;
            }
        }
    }
}
