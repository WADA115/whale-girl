using Live2D.Cubism.Core;
using Live2D.Cubism.Framework.Expression;
using UnityEngine;
using UnityEngine.EventSystems;

[DisallowMultipleComponent]
public class WhaleIdleMotion : MonoBehaviour
{
    public static bool UseCameraTrack;
    public static float CameraTrackX;
    public static float CameraTrackY;
    public static bool FaceTrack;
    public static float FaceYaw;
    public static float FacePitch;
    public static float FaceRoll;
    public static float FaceEyeL = 1f;
    public static float FaceEyeR = 1f;
    public static float FaceMouthOpen;
    public static float FaceMouthForm;
    public static float FaceBrow;
    public static float FaceCheek;
    public static float FaceGazeX;
    public static float FaceGazeY;

    CubismModel cubism;
    WhaleBridge bridge;
    CubismExpressionController expressions;
    WhaleLive2DExpressions expressionMeta;
    WhaleLive2DMotion motions;
    WhaleActionStateMachine actionState;
    string lastGesture = "";
    int expressionCount;
    string activeExpression = "";
    string lastAppliedExpression = "";
    float expressionChangeAt;
    float expressionHoldUntil;
    string replyExpression = "";
    float replyExpressionUntil;
    string manualExpression = "";
    float manualExpressionUntil;
    string directFace = "";
    float directFaceUntil;
    string observedReply = "";
    float phase;

    /// <summary>双击回调（WhalePetForm 接它切换形态；与摸/戳共存：摸戳按每次点击照常触发）。</summary>
    public static System.Action OnDoubleClick;

    float pointerX;
    float pointerY;
    float gazeX;
    float gazeY;
    float gazeTargetX;
    float gazeTargetY;
    float nextGazeAt;

    float mood = 0.55f;
    float trust = 0.2f;
    float annoyance;
    float blushPulse;
    float patUntil;
    float pokeUntil;
    float shakeUntil;
    float heartUntil;
    float heartX;
    float heartY;
    int heartCount;
    float lastClickAt;
    int clickBurst;
    float patHold;
    float nextPatHeartAt;
    float nextBlinkAt;
    float blinkUntil;
    float nextIdleActionAt;
    float idleActionUntil;
    int idleActionType;
    Vector2 modelScreenMin;
    Vector2 modelScreenMax;
    bool petPress;
    readonly string[] bodyParamIds = { "ShoulderY", "HipAngleZ", "ParamBodyAngleX2", "ParamBodyAngleY2", "LEGAngleZ2" };
    readonly System.Collections.Generic.Dictionary<string, float> bodyDefault = new System.Collections.Generic.Dictionary<string, float>();
    readonly System.Collections.Generic.Dictionary<string, float> bodyHalf = new System.Collections.Generic.Dictionary<string, float>();

    GUIStyle heartStyle;

    void Start()
    {
        cubism = GetComponentInChildren<CubismModel>();
        bridge = FindObjectOfType<WhaleBridge>();
        expressions = GetComponentInChildren<CubismExpressionController>();
        expressionMeta = GetComponentInChildren<WhaleLive2DExpressions>();
        if (expressions != null && expressions.ExpressionsList != null && expressions.ExpressionsList.CubismExpressionObjects != null)
            expressionCount = expressions.ExpressionsList.CubismExpressionObjects.Length;
        motions = GetComponentInChildren<WhaleLive2DMotion>();
        actionState = GetComponentInChildren<WhaleActionStateMachine>();
        if (motions != null && motions.HasMotion) motions.PlayIdle();
        observedReply = bridge != null ? (bridge.UiLastReply ?? "") : "";
        nextGazeAt = Time.time + Random.Range(2.5f, 5f);
        nextBlinkAt = Time.time + Random.Range(3f, 7f);
        CacheBodyParams();
        DumpParamRanges();
        StartCoroutine(LogMotionCheck());
        Debug.Log("WHALE_IDLE_START model=" + (cubism != null) + " params=" + (cubism != null ? cubism.Parameters.Length : 0) + " expressions=" + expressionCount);
    }

    void CacheBodyParams()
    {
        bodyDefault.Clear();
        bodyHalf.Clear();
        if (cubism == null) return;
        foreach (var id in bodyParamIds)
            foreach (var p in cubism.Parameters)
                if (p.Id == id)
                {
                    bodyDefault[id] = p.DefaultValue;
                    bodyHalf[id] = (p.MaximumValue - p.MinimumValue) * 0.5f;
                    break;
                }
    }

    void DumpParamRanges()
    {
        if (cubism == null) return;
        foreach (var id in new[] { "ParamAngleX", "ParamAngleY", "ParamAngleZ", "ParamBodyAngleX", "ParamBodyAngleY", "ParamBodyAngleZ", "ParamEyeLOpen", "ParamMouthOpenY", "ParamBrowLY" })
            foreach (var p in cubism.Parameters)
                if (p.Id == id) { Debug.Log("WHALE_PARAM_RANGE " + id + " [" + p.MinimumValue + "," + p.MaximumValue + "]"); break; }
    }

    System.Collections.IEnumerator LogMotionCheck()
    {
        for (var t = 2; t <= 8; t += 3)
        {
            yield return new WaitForSecondsRealtime(3f);
            Debug.Log("WHALE_MOTION_CHECK playing=" + (motions != null && motions.IsPlaying));
            if (cubism != null)
            {
                foreach (var id in new[] { "ShoulderY", "HipAngleZ", "LEGAngleZ2", "ParamBodyAngleX2", "ParamAngleX", "ParamAngleZ", "ParamBreath" })
                    foreach (var p in cubism.Parameters)
                        if (p.Id == id) { Debug.Log("WHALE_PARAM_VAL " + id + "=" + p.Value.ToString("F4")); break; }
                var rs = cubism.GetComponentsInChildren<Renderer>();
                if (rs != null && rs.Length > 0)
                {
                    var b = rs[0].bounds;
                    for (var i = 1; i < rs.Length; i++) b.Encapsulate(rs[i].bounds);
                    Debug.Log("WHALE_BOUNDS " + b.size.ToString("F3"));
                }
            }
        }
    }

    void Update()
    {
        if (cubism == null) return;
        phase += Time.deltaTime;
        if (bridge != null)
        {
            var reply = bridge.UiLastReply ?? "";
            if (reply != observedReply)
            {
                observedReply = reply;
                ReactToReply(reply);
            }
        }
        UpdateExpressionState();

        if (actionState != null && bridge != null && bridge.UiAvatarState != null)
        {
            var gesture = bridge.UiAvatarState.gesture ?? "";
            if (gesture != lastGesture)
            {
                lastGesture = gesture;
                if (!string.IsNullOrEmpty(gesture)) actionState.PlayGesture(gesture);
                else actionState.TryTransition("default");
            }
        }
        if (Time.time >= heartUntil && Time.time >= patUntil && Time.time >= pokeUntil)
            heartCount = 0;

        var mouse = Input.mousePosition;
        if (UseCameraTrack)
        {
            pointerX = Mathf.Clamp(CameraTrackX, -1f, 1f);
            pointerY = Mathf.Clamp(CameraTrackY, -1f, 1f);
        }
        else
        {
            pointerX = Mathf.Clamp((mouse.x / Mathf.Max(1f, Screen.width)) * 2f - 1f, -1f, 1f);
            pointerY = Mathf.Clamp((mouse.y / Mathf.Max(1f, Screen.height)) * 2f - 1f, -1f, 1f);
        }
        var guiY = Screen.height - mouse.y;
        // companion：整窗可摸；cockpit：按模型实际屏幕包围盒判定（模型大小/取景自适应，
        // 不再用写死的 62% 宽矩形，避免点面板边角误触发互动）。
        bool overModel, overHead;
        if (UseCameraTrack || WhalePetForm.IsCompanion)
        {
            overModel = true;
            overHead = !UseCameraTrack && guiY < Screen.height * 0.42f;
        }
        else
        {
            UpdateModelScreenRect();
            overModel = mouse.x >= modelScreenMin.x && mouse.x <= modelScreenMax.x
                        && mouse.y >= modelScreenMin.y && mouse.y <= modelScreenMax.y;
            // 摸头区 = 模型上沿 40%
            overHead = overModel && mouse.y >= Mathf.Lerp(modelScreenMin.y, modelScreenMax.y, 0.6f);
        }

        // cockpit 下点击落在 UI（面板/按钮）上时不触发互动
        var overUI = EventSystem.current != null && EventSystem.current.IsPointerOverGameObject();

        if (Input.GetMouseButtonDown(0) && overModel && !UseCameraTrack && !overUI)
        {
            petPress = true;
            var burst = Time.time - lastClickAt < 0.38f;
            clickBurst = burst ? clickBurst + 1 : 1;
            lastClickAt = Time.time;

            if (burst && clickBurst == 2)
            {
                var doubleClick = OnDoubleClick;
                if (doubleClick != null) doubleClick();
            }

            if (overHead)
            {
                patUntil = Time.time + 1.4f;
                mood = Mathf.Clamp01(mood + 0.07f);
                trust = Mathf.Clamp01(trust + 0.05f);
                ShowHearts(mouse.x, guiY, 2 + Random.Range(0, 2));
                if (clickBurst >= 4) annoyance = Mathf.Clamp01(annoyance + 0.2f);
                // 摸头即时反馈：立刻脸红/爱心眼，不等状态机冷却
                SetFace(mood > 0.68f ? "爱心眼" : "脸红", 1.6f);
            }
            else
            {
                pokeUntil = Time.time + 0.9f;
                blushPulse = Mathf.Max(blushPulse, 0.4f);
                // 每次戳都有反馈（原 35% 概率太淡，看起来像没反应）
                ShowHearts(mouse.x, guiY, 1 + Random.Range(0, 2));
                shakeUntil = Time.time + 0.35f;
                if (clickBurst >= 3)
                {
                    annoyance = Mathf.Clamp01(annoyance + 0.18f);
                    shakeUntil = Time.time + 0.55f;
                }
                // 戳的即时反馈：单戳 ＞＜，连戳换成屑屑眼
                SetFace(clickBurst >= 3 ? "屑屑眼" : "＞＜", 1.3f);
            }
        }
        if (Input.GetMouseButtonUp(0)) petPress = false;

        if (Input.GetMouseButton(0) && overHead && petPress)
        {
            patHold += Time.deltaTime;
            mood = Mathf.Clamp01(mood + Time.deltaTime * 0.08f);
            blushPulse = Mathf.Max(blushPulse, 0.35f);
            if (Time.time >= nextPatHeartAt)
            {
                nextPatHeartAt = Time.time + 0.85f;
                ShowHearts(mouse.x, guiY, 1);
            }
        }
        else
        {
            patHold = Mathf.Max(0f, patHold - Time.deltaTime);
        }

        if (Time.time >= nextGazeAt)
        {
            nextGazeAt = Time.time + Random.Range(3.5f, 7.5f);
            if (overModel)
            {
                gazeTargetX = pointerX * 0.7f;
                gazeTargetY = pointerY * 0.35f;
            }
            else
            {
                gazeTargetX = Random.Range(-0.45f, 0.45f);
                gazeTargetY = Random.Range(-0.2f, 0.25f);
            }
        }
        if (overModel)
        {
            gazeTargetX = Mathf.Lerp(gazeTargetX, pointerX * 0.8f, Time.deltaTime * 4f);
            gazeTargetY = Mathf.Lerp(gazeTargetY, pointerY * 0.4f, Time.deltaTime * 4f);
        }
        gazeX = Mathf.Lerp(gazeX, gazeTargetX, Time.deltaTime * 3.2f);
        gazeY = Mathf.Lerp(gazeY, gazeTargetY, Time.deltaTime * 3.2f);

        mood = Mathf.Lerp(mood, 0.55f, Time.deltaTime * 0.08f);
        annoyance = Mathf.Lerp(annoyance, 0f, Time.deltaTime * 0.25f);
        blushPulse = Mathf.Max(0f, blushPulse - Time.deltaTime * 0.8f);

        var pat = Time.time < patUntil;
        var poke = Time.time < pokeUntil;
        var shake = Time.time < shakeUntil;
        var slow = Mathf.Sin(phase * 0.53f);
        var breath = (Mathf.Sin(phase * (1.02f + mood * 0.08f)) + 1f) * 0.5f;
        var shakeAngle = shake ? Mathf.Sin(Time.time * 55f) * 5f : 0f;

        Set("ParamAngleX", gazeX * 8f);
        Set("ParamAngleY", gazeY * 5f);
        Set("ParamAngleZ", slow * 12f + gazeX * 3f + (pat ? 4f : 0f) + (poke ? 4f : 0f) + shakeAngle);
        Set("ParamBodyAngleX", Mathf.Sin(phase * 0.41f) * 9f + gazeX * 3f);
        Set("ParamBodyAngleY", Mathf.Sin(phase * 0.6f) * 7f); // 游泳式上下浮
        Set("ParamBodyAngleZ", Mathf.Sin(phase * 0.3f) * 3f);

        // 身体游泳式起伏：直驱形变参数（绕开物理——物理输入依赖模型旋转，桌宠模型不转）。
        // 相位错开 = 鱼身波动；幅度 = 各自半量程的 35%，范围相对、任何模型都安全。
        for (var i = 0; i < bodyParamIds.Length; i++)
        {
            var id = bodyParamIds[i];
            if (!bodyDefault.TryGetValue(id, out var def) || !bodyHalf.TryGetValue(id, out var half)) continue;
            if (half <= 0.0001f) continue;
            var w = Mathf.Sin(phase * 1.1f + i * 0.9f) * 0.35f;
            Set(id, def + w * half);
        }
        Set("ParamEyeBallX", gazeX * 0.75f);
        Set("ParamEyeBallY", gazeY * 0.45f);
        Set("ParamBreath", breath);
        Set("ParamCheek", 0.05f + mood * 0.05f + blushPulse + (pat ? 0.25f : 0f) + patHold * 0.015f);
        Set("ParamHairFront", Mathf.Sin(phase * 0.8f + 0.6f) * 0.35f);
        Set("ParamHairBack", Mathf.Sin(phase * 0.62f) * 0.35f);
        Set("ParamHairSide", Mathf.Sin(phase * 0.72f + 1.2f) * 0.3f);

        // 待机小动作：隔几秒随机来一下（左右张望/上下浮/歪头），待机不呆板。
        // 只在非说话、非相机跟踪时做，动作窗口内用正弦包络平滑起落。
        if (!UseCameraTrack && (bridge == null || !bridge.IsTalking))
        {
            if (Time.time >= nextIdleActionAt)
            {
                nextIdleActionAt = Time.time + Random.Range(3.5f, 8f);
                idleActionType = Random.Range(0, 3);
                idleActionUntil = Time.time + Random.Range(1.5f, 2.4f);
            }
            if (Time.time < idleActionUntil)
            {
                var k = Mathf.Sin(Mathf.Clamp01((idleActionUntil - Time.time) / 1.8f) * Mathf.PI);
                switch (idleActionType)
                {
                    case 0: // 左右张望
                        SetDelta("ParamAngleX", Mathf.Sin(Time.time * 2.4f) * 14f * k);
                        SetDelta("ParamEyeBallX", Mathf.Sin(Time.time * 2.4f) * 0.6f * k);
                        break;
                    case 1: // 上下浮（游泳感）
                        SetDelta("ParamBodyAngleY", Mathf.Sin(Time.time * 2.8f) * 10f * k);
                        break;
                    case 2: // 歪头
                        SetDelta("ParamAngleZ", Mathf.Sin(Time.time * 3.2f) * 18f * k);
                        break;
                }
            }
        }

        if (Time.time >= nextBlinkAt)
        {
            nextBlinkAt = Time.time + Random.Range(3.5f, 8f);
            blinkUntil = Time.time + 0.12f;
        }
        var eyes = Time.time < blinkUntil ? 0.05f : 1f;
        Set("ParamEyeLOpen", eyes);
        Set("ParamEyeROpen", eyes);

        var talking = bridge != null && bridge.IsTalking;
        var typing = bridge != null && bridge.IsTyping;
        var brow = 0.08f + (talking || typing ? 0.18f : 0f) + (pat ? 0.16f : 0f) - (poke || shake ? 0.12f : 0f);
        Set("ParamBrowLY", brow);
        Set("ParamBrowRY", brow);
        Set("ParamEyeLSmile", pat || mood > 0.7f ? 0.55f : 0.08f);
        Set("ParamEyeRSmile", pat || mood > 0.7f ? 0.55f : 0.08f);
        if (talking)
        {
            var voice = bridge != null ? bridge.VoiceLevel : 0f;
            Set("ParamMouthOpenY", Mathf.Clamp01(0.08f + voice * 0.8f + Mathf.Abs(Mathf.Sin(phase * 13f)) * 0.08f));
            Set("ParamMouthForm", 0.12f + 0.12f * Mathf.Sin(phase * 7f));
        }
        else if (pat)
        {
            Set("ParamMouthOpenY", 0.16f);
            Set("ParamMouthForm", 0.45f);
        }
        else if (poke || shake)
        {
            Set("ParamMouthOpenY", 0.42f);
            Set("ParamMouthForm", 0.05f);
        }
        else
        {
            Set("ParamMouthOpenY", 0.015f);
            Set("ParamMouthForm", 0.05f + mood * 0.08f);
        }

        // 直驱表情：不依赖 CubismExpressionController（运行时加载的模型其表达式控制器可能不生效），
        // 直接把表情参数写进模型，保证五官/开关参数一定可见。
        if (!string.IsNullOrEmpty(directFace))
        {
            if (Time.time < directFaceUntil) ApplyDirectFace(directFace);
            else
            {
                directFace = "";
                ApplyDirectFace("");
                Debug.Log("WHALE_DIRECT_FACE reset");
            }
        }

        if (FaceTrack)
        {
            // MediaPipe landmarks/blendshapes override the idle gestures.
            Set("ParamAngleX", Mathf.Clamp(FaceYaw * 35f, -30f, 30f));
            Set("ParamAngleY", Mathf.Clamp(FacePitch * 30f, -30f, 30f));
            Set("ParamAngleZ", Mathf.Clamp(FaceRoll * 25f, -30f, 30f));
            Set("ParamBodyAngleX", Mathf.Clamp(FaceYaw * 10f, -10f, 10f));
            Set("ParamEyeBallX", Mathf.Clamp(FaceGazeX, -1f, 1f));
            Set("ParamEyeBallY", Mathf.Clamp(FaceGazeY, -1f, 1f));
            Set("ParamEyeLOpen", Mathf.Clamp01(FaceEyeL));
            Set("ParamEyeROpen", Mathf.Clamp01(FaceEyeR));
            if (!talking)
            {
                Set("ParamMouthOpenY", Mathf.Clamp01(FaceMouthOpen));
                Set("ParamMouthForm", Mathf.Clamp(FaceMouthForm, -1f, 1f));
            }
            Set("ParamBrowLY", Mathf.Clamp(FaceBrow, -1f, 1f));
            Set("ParamBrowRY", Mathf.Clamp(FaceBrow, -1f, 1f));
            Set("ParamCheek", Mathf.Clamp01(FaceCheek));
        }
    }

    void ReactToReply(string reply)
    {
        if (string.IsNullOrWhiteSpace(reply)) return;
        var text = reply;
        if (text.Contains("喜欢你") || text.Contains("爱你") || text.Contains("抱抱") || text.Contains("好可爱"))
            replyExpression = patHold > 0f ? "爱心眼" : "脸红";
        else if (text.Contains("难过") || text.Contains("哭") || text.Contains("委屈") || text.Contains("受伤"))
            replyExpression = "流泪";
        else if (text.Contains("生气") || text.Contains("滚") || text.Contains("烦") || text.Contains("讨厌") || text.Contains("闭嘴"))
            replyExpression = "＞＜";
        else if (text.Contains("对不起") || text.Contains("抱歉") || text.Contains("我错了"))
            replyExpression = "＞＜";
        else
            return;
        replyExpressionUntil = Time.time + 4f;
        expressionChangeAt = 0f;
    }

    string ComputeExpressionTarget()
    {
        if (!string.IsNullOrEmpty(manualExpression)) return manualExpression;
        if (!string.IsNullOrEmpty(replyExpression) && Time.time < replyExpressionUntil) return replyExpression;
        if (Time.time < patUntil) return mood > 0.68f ? "爱心眼" : "脸红";
        if (Time.time < pokeUntil || Time.time < shakeUntil) return "＞＜";

        // Backend emotion is the strongest signal; it is computed from her own mind,
        // live concerns and relationship state.
        var avatarState = bridge != null ? bridge.UiAvatarState : null;
        if (avatarState != null && avatarState.intensity >= 0.3f)
        {
            switch (avatarState.emotion)
            {
                case "anxious": return "流冷汗";
                case "angry": return "＞＜";
                case "sad": return "流泪";
                case "affection": return "脸红";
                case "joy": return "爱心眼";
            }
        }

        // Her own narrative and relationship state take precedence over local mood.
        var inner = bridge != null ? bridge.UiInnerState : "";
        if (!string.IsNullOrEmpty(inner))
        {
            if (inner.Contains("不安") || inner.Contains("害怕") || inner.Contains("失去") || inner.Contains("离开") || inner.Contains("担心"))
                return "流冷汗";
            if (inner.Contains("生气") || inner.Contains("烦") || inner.Contains("讨厌") || inner.Contains("愤怒"))
                return "＞＜";
            if (inner.Contains("难过") || inner.Contains("累") || inner.Contains("哭") || inner.Contains("委屈"))
                return "流泪";
            if (inner.Contains("喜欢") || inner.Contains("想他") || inner.Contains("亲近") || inner.Contains("温柔"))
                return "脸红";
        }

        var owner = bridge != null ? bridge.UiOwnerSocial : null;
        if (owner != null && owner.directCount > 0)
        {
            if (owner.trust < 0.18f) return "流冷汗";
            if (owner.affinity > 0.65f) return "脸红";
            if (annoyance > 0.35f) return "＞＜";
            if (mood > 0.72f) return "爱心眼";
        }
        if (annoyance > 0.35f) return "＞＜";
        if (mood > 0.72f || patHold > 0f) return "脸红";
        if (trust < 0.18f) return "流冷汗";
        return "";
    }

    void UpdateExpressionState()
    {
        if (!string.IsNullOrEmpty(manualExpression) && Time.time >= manualExpressionUntil) manualExpression = "";
        if (!string.IsNullOrEmpty(replyExpression) && Time.time >= replyExpressionUntil) replyExpression = "";

        // Expressions are reactions, not a permanent face. After a short hold,
        // return to neutral. Reset lastApplied so a steady mood re-expresses
        // periodically instead of flashing exactly once and never again.
        if (!string.IsNullOrEmpty(activeExpression) && Time.time >= expressionHoldUntil)
        {
            activeExpression = "";
            lastAppliedExpression = "";
            if (expressions != null) expressions.CurrentExpressionIndex = -1;
            expressionChangeAt = Time.time + 5f;
            return;
        }
        if (Time.time < expressionChangeAt) return;

        var target = ComputeExpressionTarget();
        if (target == activeExpression) return;
        if (string.IsNullOrEmpty(target))
        {
            activeExpression = "";
            lastAppliedExpression = "";
            if (expressions != null) expressions.CurrentExpressionIndex = -1;
            expressionChangeAt = Time.time + 0.5f;
            return;
        }
        if (target == lastAppliedExpression) return;
        if (expressionMeta == null || expressionMeta.Names == null)
        {
            activeExpression = target;
            lastAppliedExpression = target;
            expressionHoldUntil = Time.time + 2.4f;
            return;
        }
        for (var i = 0; i < expressionMeta.Names.Length; i++)
        {
            if (expressionMeta.Names[i] != target || !expressionMeta.IsSafe(i)) continue;
            activeExpression = target;
            lastAppliedExpression = target;
            if (expressions != null) expressions.CurrentExpressionIndex = i;
            expressionHoldUntil = Time.time + 2.4f;
            expressionChangeAt = Time.time + 1.6f;
            SetFace(target, 2.4f);
            Debug.Log("WHALE_SELF_EXPRESSION " + target);
            return;
        }
    }

    public void PlayExpression(int index)
    {
        if (expressions == null || expressionCount <= 0) return;
        activeExpression = "manual";
        lastAppliedExpression = "";
        expressions.CurrentExpressionIndex = Mathf.Clamp(index, 0, expressionCount - 1);
        expressionHoldUntil = Time.time + 2.4f;
        expressionChangeAt = Time.time + 1.6f;
        var picked = expressionMeta != null && expressionMeta.Names != null && index >= 0 && index < expressionMeta.Names.Length
            ? expressionMeta.Names[index] : "";
        if (!string.IsNullOrEmpty(picked)) SetFace(picked, 2.4f);
    }

    public void PlayExpressionName(string name)
    {
        if (expressionMeta == null || expressionMeta.Names == null || string.IsNullOrEmpty(name)) return;
        for (var i = 0; i < expressionMeta.Names.Length; i++)
        {
            if (expressionMeta.Names[i] != name) continue;
            manualExpression = name;
            manualExpressionUntil = Time.time + 3.5f;
            activeExpression = name;
            lastAppliedExpression = "";
            if (expressions != null) expressions.CurrentExpressionIndex = i;
            expressionHoldUntil = Time.time + 2.4f;
            expressionChangeAt = Time.time + 1.6f;
            SetFace(name, 3.5f);
            return;
        }
    }

    /// <summary>
    /// 后台情绪事件驱动（pet/events 的 mood / say.emotion）。
    /// 表情按 IsSafe 白名单与实际表情列表挑选，缺失时逐级回退；
    /// intensity 决定表情停留时长；同时驱动内部 mood 数值。
    /// 直驱预设与 Cubism 表达式控制器双通道写同一目标，保证至少一条通道可见。
    /// </summary>
    public void ApplyPetEmotion(string emotion, float intensity)
    {
        if (string.IsNullOrEmpty(emotion)) return;
        var name = emotion.Trim().ToLowerInvariant();
        if (name == "calm")
        {
            manualExpression = "";
            manualExpressionUntil = 0f;
            activeExpression = "";
            lastAppliedExpression = "";
            directFace = "";
            ApplyDirectFace("");
            if (expressions != null) expressions.CurrentExpressionIndex = -1;
            mood = Mathf.Lerp(mood, 0.55f, 0.6f);
            return;
        }
        var hold = Mathf.Clamp(intensity, 0.4f, 1f) * 6f;
        string picked = null;
        switch (name)
        {
            case "affection":
            case "joy":
                picked = PlayPetExpression("爱心眼", "脸红");
                mood = Mathf.Max(mood, 0.8f);
                break;
            case "angry":
                picked = PlayPetExpression("屑屑眼", "黑脸", "＞＜");
                mood = Mathf.Min(mood, 0.35f);
                break;
            case "sad":
                picked = PlayPetExpression("流泪", "黑脸");
                mood = Mathf.Min(mood, 0.4f);
                break;
            case "anxious":
                picked = PlayPetExpression("流冷汗", "＞＜");
                mood = Mathf.Min(mood, 0.45f);
                break;
            default:
                return;
        }
        if (!string.IsNullOrEmpty(picked)) SetFace(picked, hold);
        if (manualExpressionUntil < Time.time + hold) manualExpressionUntil = Time.time + hold;
        if (expressionHoldUntil < Time.time + Mathf.Min(hold, 2.4f)) expressionHoldUntil = Time.time + Mathf.Min(hold, 2.4f);
    }

    string PlayPetExpression(params string[] candidates)
    {
        if (expressionMeta == null || expressionMeta.Names == null || candidates == null) return null;
        foreach (var want in candidates)
        {
            if (string.IsNullOrEmpty(want)) continue;
            for (var i = 0; i < expressionMeta.Names.Length; i++)
            {
                if (expressionMeta.Names[i] != want || !expressionMeta.IsSafe(i)) continue;
                manualExpression = want;
                activeExpression = want;
                lastAppliedExpression = "";
                if (expressions != null) expressions.CurrentExpressionIndex = i;
                expressionChangeAt = Time.time + 1.6f;
                Debug.Log("WHALE_PET_EMOTION " + want);
                return want;
            }
        }
        return null;
    }

    void ShowHearts(float x, float y, int count)
    {
        heartX = x;
        heartY = y;
        heartCount = Mathf.Min(6, heartCount + count);
        heartUntil = Time.time + 1.2f;
    }

    /// <summary>双击庆祝（不再切形态）：爱心雨 + 随机开心表情。</summary>
    public void DoubleClickCelebrate()
    {
        var x = Input.mousePosition.x;
        var y = Screen.height - Input.mousePosition.y;
        ShowHearts(x, y, 6);
        heartUntil = Time.time + 1.8f;
        mood = Mathf.Clamp01(mood + 0.1f);
        SetFace(Random.value < 0.5f ? "爱心眼" : "脸红", 2.2f);
        Debug.Log("WHALE_DOUBLE_CLICK_CELEBRATE");
    }

    void OnGUI()
    {
        if (Time.time >= heartUntil) return;
        if (heartStyle == null)
        {
            heartStyle = new GUIStyle(GUI.skin.label)
            {
                font = Font.CreateDynamicFontFromOSFont("Segoe UI Symbol", 24),
                fontSize = 24,
                alignment = TextAnchor.MiddleCenter,
                normal = { textColor = new Color(0.9f, 0.36f, 0.42f, 0.9f) }
            };
            if (heartStyle.font == null) heartStyle.font = GUI.skin.font;
        }
        var t = Mathf.Clamp01((heartUntil - Time.time) / 1.2f);
        for (var i = 0; i < heartCount; i++)
        {
            var x = heartX - 30 + Mathf.Sin(phase * 5f + i) * 24f + i * 10f;
            var y = heartY - 30 - (1.2f - t) * 70f - i * 16f;
            GUI.Label(new Rect(x, y, 40, 40), "\u2665", heartStyle);
        }
    }

    void Set(string id, float value)
    {
        foreach (var parameter in cubism.Parameters)
        {
            if (parameter.Id != id) continue;
            parameter.Value = Mathf.Clamp(value, parameter.MinimumValue, parameter.MaximumValue);
            return;
        }
    }

    /// <summary>模型实际屏幕包围盒（cockpit 点击判定用，随模型大小/取景/缩放自适应）。</summary>
    void UpdateModelScreenRect()
    {
        modelScreenMin = Vector2.zero;
        modelScreenMax = Vector2.zero;
        if (cubism == null || Camera.main == null) return;
        var renderers = cubism.GetComponentsInChildren<Renderer>();
        if (renderers == null || renderers.Length == 0) return;
        var bounds = renderers[0].bounds;
        for (var i = 1; i < renderers.Length; i++) bounds.Encapsulate(renderers[i].bounds);
        var cam = Camera.main;
        var min = new Vector2(float.MaxValue, float.MaxValue);
        var max = new Vector2(float.MinValue, float.MinValue);
        var c = bounds.center;
        var e = bounds.extents;
        for (var xi = -1; xi <= 1; xi += 2)
        for (var yi = -1; yi <= 1; yi += 2)
        for (var zi = -1; zi <= 1; zi += 2)
        {
            var p = cam.WorldToScreenPoint(new Vector3(c.x + e.x * xi, c.y + e.y * yi, c.z + e.z * zi));
            if (p.z < 0f) continue;
            min = Vector2.Min(min, new Vector2(p.x, p.y));
            max = Vector2.Max(max, new Vector2(p.x, p.y));
        }
        modelScreenMin = min;
        modelScreenMax = max;
    }

    void SetDelta(string id, float delta)
    {
        foreach (var parameter in cubism.Parameters)
        {
            if (parameter.Id != id) continue;
            parameter.Value = Mathf.Clamp(parameter.Value + delta, parameter.MinimumValue, parameter.MaximumValue);
            return;
        }
    }

    /// <summary>应用一套直驱表情预设（缺参数自动跳过）。空名/未知名回到平静（key 开关全归零）。</summary>
    void ApplyDirectFace(string name)
    {
        var entries = WhaleFacePresets.Get(name);
        for (var i = 0; i < entries.Length; i++)
        {
            if (entries[i].delta) SetDelta(entries[i].id, entries[i].value);
            else Set(entries[i].id, entries[i].value);
        }
    }

    /// <summary>直驱表情：立即写入并保持 hold 秒。</summary>
    void SetFace(string name, float hold)
    {
        directFace = name;
        directFaceUntil = Time.time + Mathf.Max(0.6f, hold);
        ApplyDirectFace(name);
        Debug.Log("WHALE_DIRECT_FACE " + name + " hold=" + hold);
    }
}
