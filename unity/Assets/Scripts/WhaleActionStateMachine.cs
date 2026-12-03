using UnityEngine;

/// <summary>
/// Explicit state machine for pose-changing motion3 files.
/// These clips are transitions, not one-shot emotes, so they must be sequenced.
/// </summary>
[DisallowMultipleComponent]
public class WhaleActionStateMachine : MonoBehaviour
{
    public WhaleLive2DMotion Motion;

    string state = "default";
    string pendingState = "";
    bool busy;
    float busyUntil;

    public string State => state;
    public bool Busy => busy;

    void Awake()
    {
        if (Motion == null) Motion = GetComponent<WhaleLive2DMotion>();
        if (Motion == null) Motion = GetComponentInChildren<WhaleLive2DMotion>();
    }

    void Update()
    {
        if (busy && Time.time >= busyUntil)
        {
            busy = false;
            if (!string.IsNullOrEmpty(pendingState))
            {
                state = pendingState;
                pendingState = "";
                Debug.Log("WHALE_ACTION_STATE " + state);
            }
        }
    }

    public bool TryTransition(string target)
    {
        if (busy || string.IsNullOrEmpty(target)) return false;
        target = Normalize(target);
        if (target == state) return false;
        if (Motion == null) return false;

        var transition = TransitionName(state, target);
        if (string.IsNullOrEmpty(transition)) return false;
        var index = Motion.FindClip(transition);
        if (index < 0) return false;
        if (!Motion.PlayClip(index, false)) return false;

        busy = true;
        pendingState = target;
        busyUntil = Time.time + Mathf.Max(0.2f, Motion.ClipLength(index)) + 0.12f;
        Debug.Log("WHALE_ACTION_TRANSITION " + state + " -> " + target + " clip=" + transition);
        return true;
    }

    public bool PlayGesture(string gesture)
    {
        var target = Normalize(gesture);
        if (target == "default" || target == "raised_hand" || target == "finger_up" || target == "dogtail")
            return TryTransition(target);
        return false;
    }

    void OnDisable()
    {
        state = "default";
        pendingState = "";
        busy = false;
    }

    static string Normalize(string value)
    {
        switch ((value ?? "").Trim().ToLowerInvariant())
        {
            case "raise":
            case "raise_hand":
            case "raised":
            case "raised_hand":
            case "举手":
                return "raised_hand";
            case "finger":
            case "finger_up":
            case "竖手指":
                return "finger_up";
            case "tail":
            case "dogtail":
            case "狗尾草":
                return "dogtail";
            default:
                return "default";
        }
    }

    static string TransitionName(string from, string to)
    {
        if (from == "default" && to == "raised_hand") return "默认手切举手";
        if (from == "raised_hand" && to == "default") return "举手切默认手";
        if (from == "default" && to == "finger_up") return "竖手指切出来动画";
        if (from == "finger_up" && to == "default") return "竖手指切回默认";
        if (from == "default" && to == "dogtail") return "狗尾草切换出来";
        if (from == "dogtail" && to == "default") return "狗尾草切回默认手";
        return "";
    }
}
