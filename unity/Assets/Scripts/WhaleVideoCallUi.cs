using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.UI;

[Serializable] class FaceTrackReq { public string image; public long ts; }
[Serializable] class FaceBlend { public string name; public float score; }
[Serializable] class FacePoint { public float x; public float y; public float z; }
[Serializable] class FaceTrackResp
{
    public bool ok;
    public bool face;
    public FaceBlend[] blendshapes;
    public FacePoint[] points;
}
[Serializable] class FaceBlendResp { public FaceBlend[] blendshapes; }

/// <summary>
/// 视频通话模式：全屏 Live2D + 字幕 + 麦克风/朗读/挂断。
/// 不是真实摄像头画面，而是把她的 Live2D 当作视频头像。
/// </summary>
public class WhaleVideoCallUi : MonoBehaviour
{
    WhaleBridge bridge;
    Font font;
    GameObject root;
    RawImage model;
    Text subtitle;
    Text timer;
    Text micLabel;
    Text cameraLabel;
    Text motionLabel;
    RawImage cameraView;
    GameObject cameraPanel;
    WebCamTexture webcam;
    bool open;
    bool motionOn;
    bool faceService;
    bool faceBusy;
    float nextFaceFrame;
    Texture2D faceTexture;
    int cameraMode = 1;
    int motionFrame;
    float startedAt;
    float nextFacePresence;
    float nextRealtimeComment;
    string lastFaceText = "";
    string lastCommentFace = "";
    string shownReply = "";
    bool lastRecording;
    bool previousFullScreen;
    FullScreenMode previousFullScreenMode;
    bool fullscreenApplied;

    static readonly Color Ink = new Color(0.12f, 0.16f, 0.22f, 1f);
    static readonly Color Glass = new Color(1f, 1f, 1f, 0.86f);
    static readonly Color Blue = new Color(0.369f, 0.576f, 0.675f, 1f);
    static readonly Color Danger = new Color(0.61f, 0.31f, 0.31f, 1f);

    public void Init(WhaleBridge owner)
    {
        bridge = owner;
        font = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 18);
        if (font == null) font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
    }

    public void Toggle()
    {
        if (root == null) Build();
        open = !open;
        root.SetActive(open);
        if (open)
        {
            startedAt = Time.time;
            shownReply = bridge != null ? bridge.UiLastReply : "";
            if (subtitle != null)
            {
                subtitle.text = string.IsNullOrEmpty(shownReply)
                    ? ""
                    : (shownReply.Length > 140 ? shownReply.Substring(0, 140) + "…" : shownReply);
            }
            previousFullScreen = Screen.fullScreen;
            previousFullScreenMode = Screen.fullScreenMode;
            Screen.fullScreenMode = FullScreenMode.FullScreenWindow;
            Screen.fullScreen = true;
            fullscreenApplied = true;
            // Don't turn the camera on by itself. She can be present without
            // immediately watching the owner; the camera button opts in.
            cameraMode = 0;
            motionOn = false;
            StopCamera();
        }
        else
        {
            StopCamera();
            motionOn = false;
            WhaleIdleMotion.UseCameraTrack = false;
            RestoreWindowFromFullscreen();
        }
    }

    void StartCamera()
    {
        if (cameraMode == 0)
        {
            StopCamera();
            return;
        }
        if (WebCamTexture.devices == null || WebCamTexture.devices.Length == 0)
        {
            if (cameraLabel != null) cameraLabel.text = "无摄像头";
            if (cameraPanel != null) cameraPanel.SetActive(false);
            return;
        }
        if (webcam == null)
        {
            // 480x270 @ 8 fps is enough for face landmarks and keeps CPU low.
            webcam = new WebCamTexture(WebCamTexture.devices[0].name, 480, 270, 15);
            webcam.Play();
            Debug.Log("WHALE_CAMERA_START " + WebCamTexture.devices[0].name + " " + webcam.width + "x" + webcam.height);
        }
        if (cameraView != null)
        {
            cameraView.texture = webcam;
            cameraView.gameObject.SetActive(true);
        }
        if (cameraPanel != null)
        {
            cameraPanel.SetActive(true);
            var rt = (RectTransform)cameraPanel.transform;
            rt.sizeDelta = cameraMode == 2 ? new Vector2(150, 92) : new Vector2(320, 188);
        }
        if (cameraLabel != null) cameraLabel.text = cameraMode == 2 ? "小窗" : "摄像头";
    }

    void StopCamera()
    {
        if (webcam != null)
        {
            try { webcam.Stop(); } catch { }
            Destroy(webcam);
            webcam = null;
        }
        if (cameraView != null) cameraView.texture = null;
        if (cameraPanel != null) cameraPanel.SetActive(false);
        if (cameraLabel != null) cameraLabel.text = "摄像头";
        WhaleIdleMotion.UseCameraTrack = false;
        WhaleIdleMotion.FaceTrack = false;
        faceService = false;
    }

    void RestoreWindowFromFullscreen()
    {
        if (!fullscreenApplied) return;
        fullscreenApplied = false;
        Screen.fullScreenMode = previousFullScreenMode;
        Screen.fullScreen = previousFullScreen;
    }

    void OnDisable()
    {
        RestoreWindowFromFullscreen();
    }

    void CycleCamera()
    {
        cameraMode = cameraMode == 1 ? 2 : (cameraMode == 2 ? 0 : 1);
        if (cameraMode == 0) StopCamera();
        else StartCamera();
    }

    void Update()
    {
        if (!open || bridge == null) return;
        if (Input.GetKeyDown(KeyCode.Escape))
        {
            Toggle();
            return;
        }
        if (model != null && model.texture != bridge.modelTexture) model.texture = bridge.modelTexture;
        if (timer != null) timer.text = Format(Time.time - startedAt);
        if (cameraView != null && webcam != null && webcam.isPlaying)
        {
            var fitter = cameraView.GetComponent<AspectRatioFitter>();
            if (fitter != null && webcam.width > 16 && webcam.height > 16)
                fitter.aspectRatio = webcam.width / (float)webcam.height;
        }
        if (motionOn && webcam != null && webcam.isPlaying)
        {
            if (Time.time >= nextFaceFrame && !faceBusy)
            {
                nextFaceFrame = Time.time + 0.125f;
                StartCoroutine(SendFaceFrame());
            }
            // Fallback while the local face service is not up yet.
            if (!faceService && ++motionFrame % 3 == 0) UpdateCameraMotion();
        }
        if (micLabel != null && lastRecording != bridge.UiRecordingVoice)
        {
            lastRecording = bridge.UiRecordingVoice;
            micLabel.text = lastRecording ? "正在听…" : "语音";
        }
        if (motionLabel != null) motionLabel.text = motionOn ? "感知中" : "感知";
        if (cameraLabel != null && cameraMode != 0)
            cameraLabel.text = cameraMode == 2 ? "小窗" : "摄像头";
        var reply = bridge.UiLastReply;
        if (!string.IsNullOrEmpty(reply) && reply != shownReply)
        {
            shownReply = reply;
            subtitle.text = reply.Length > 140 ? reply.Substring(0, 140) + "…" : reply;
            // In a video call she should voice the reply, not just show text.
            bridge.UiSpeakLast();
        }
    }

    void Build()
    {
        var canvasGo = new GameObject("VideoCallCanvas", typeof(Canvas), typeof(CanvasScaler), typeof(GraphicRaycaster));
        var canvas = canvasGo.GetComponent<Canvas>();
        canvas.renderMode = RenderMode.ScreenSpaceOverlay;
        canvas.sortingOrder = 180;
        var scaler = canvasGo.GetComponent<CanvasScaler>();
        WhaleNativeUi.ConfigureScaler(scaler);
        root = canvasGo;

        // Full-screen room backdrop, then the Live2D render texture over it.
        var bg = MakeImage("Room", canvasGo.transform, new Color(0.92f, 0.94f, 0.96f, 1f));
        Stretch(bg.rectTransform);
        var room = Resources.Load<Texture2D>("WhaleRoom");
        if (room != null)
        {
            var roomGo = new GameObject("RoomTexture", typeof(RectTransform), typeof(RawImage));
            roomGo.transform.SetParent(canvasGo.transform, false);
            var ri = roomGo.GetComponent<RawImage>();
            ri.texture = room;
            ri.raycastTarget = false;
            Stretch(ri.rectTransform);
        }

        var modelGo = new GameObject("Model", typeof(RectTransform), typeof(RawImage));
        modelGo.transform.SetParent(canvasGo.transform, false);
        model = modelGo.GetComponent<RawImage>();
        model.texture = bridge != null ? bridge.modelTexture : null;
        model.raycastTarget = false;
        Stretch(model.rectTransform);

        var top = MakeImage("Top", canvasGo.transform, Glass);
        var tr = top.rectTransform;
        tr.anchorMin = new Vector2(0, 1);
        tr.anchorMax = new Vector2(1, 1);
        tr.pivot = new Vector2(0.5f, 1);
        tr.sizeDelta = new Vector2(0, 54);
        MakeLabel("Name", top.transform, "鱼鱼  ·  视频中", 18, Ink, TextAnchor.MiddleLeft, new Vector2(22, -27), new Vector2(300, 30));
        timer = MakeLabel("Timer", top.transform, "00:00", 14, new Color(0.42f, 0.48f, 0.55f), TextAnchor.MiddleRight, new Vector2(-22, -27), new Vector2(100, 30));

        // Keep the call controls at the top: the saved window can be taller
        // than a 150% DPI screen, and bottom-anchored buttons would be cut off.
        var bottom = MakeImage("Controls", canvasGo.transform, Glass);
        var br = bottom.rectTransform;
        br.anchorMin = new Vector2(0, 1);
        br.anchorMax = new Vector2(1, 1);
        br.pivot = new Vector2(0.5f, 1);
        br.anchoredPosition = new Vector2(0, -54);
        br.sizeDelta = new Vector2(0, 118);

        var mic = MakeButton("Mic", bottom.transform, "语音", Blue, Color.white);
        Place(mic, 0.12f, 24, 86, 42);
        micLabel = mic.GetComponentInChildren<Text>();
        mic.onClick.AddListener(() => { if (bridge != null) bridge.UiToggleVoiceInput(); });

        var speak = MakeButton("Speak", bottom.transform, "朗读", Blue, Color.white);
        Place(speak, 0.32f, 24, 86, 42);
        speak.onClick.AddListener(() => { if (bridge != null) bridge.UiSpeakLast(); });

        var camera = MakeButton("Camera", bottom.transform, "摄像头", Blue, Color.white);
        Place(camera, 0.52f, 24, 92, 42);
        cameraLabel = camera.GetComponentInChildren<Text>();
        camera.onClick.AddListener(CycleCamera);

        var motion = MakeButton("Motion", bottom.transform, "感知", Blue, Color.white);
        Place(motion, 0.72f, 24, 86, 42);
        motionLabel = motion.GetComponentInChildren<Text>();
        motion.onClick.AddListener(() =>
        {
            motionOn = !motionOn;
            if (motionOn && cameraMode == 0) { cameraMode = 1; StartCamera(); }
            if (!motionOn) lastFaceText = "";
        });

        var hangup = MakeButton("Hangup", bottom.transform, "挂断", Danger, Color.white);
        Place(hangup, 0.9f, 24, 86, 42);
        hangup.onClick.AddListener(Toggle);

        // Real webcam PiP. It can be full, small, or hidden via the camera key.
        cameraPanel = MakeImage("CameraPanel", canvasGo.transform, new Color(0.12f, 0.15f, 0.2f, 0.9f)).gameObject;
        var cp = (RectTransform)cameraPanel.transform;
        cp.anchorMin = cp.anchorMax = new Vector2(1, 1);
        cp.pivot = new Vector2(1, 1);
        cp.sizeDelta = new Vector2(320, 188);
        cp.anchoredPosition = new Vector2(-18, -184);
        var viewGo = new GameObject("CameraView", typeof(RectTransform), typeof(RawImage), typeof(AspectRatioFitter));
        viewGo.transform.SetParent(cameraPanel.transform, false);
        cameraView = viewGo.GetComponent<RawImage>();
        cameraView.color = Color.white;
        // Selfie preview should behave like a mirror.
        cameraView.uvRect = new Rect(1f, 0f, -1f, 1f);
        var vr = cameraView.rectTransform;
        vr.anchorMin = Vector2.zero;
        vr.anchorMax = Vector2.one;
        vr.offsetMin = new Vector2(4, 4);
        vr.offsetMax = new Vector2(-4, -4);
        var fitter = viewGo.GetComponent<AspectRatioFitter>();
        fitter.aspectMode = AspectRatioFitter.AspectMode.FitInParent;
        fitter.aspectRatio = 16f / 9f;
        cameraPanel.SetActive(false);

        // Captions live at the bottom, not inside the top control strip.
        var captionBar = MakeImage("CaptionBar", canvasGo.transform, new Color(0.06f, 0.09f, 0.12f, 0.78f));
        var cbr = captionBar.rectTransform;
        cbr.anchorMin = new Vector2(0f, 0f);
        cbr.anchorMax = new Vector2(1f, 0f);
        cbr.pivot = new Vector2(0.5f, 0f);
        cbr.anchoredPosition = new Vector2(0, 22);
        cbr.sizeDelta = new Vector2(0, 104);
        subtitle = MakeLabel("Subtitle", captionBar.transform, "", 24, Color.white, TextAnchor.MiddleCenter, Vector2.zero, Vector2.zero);
        var srt = subtitle.rectTransform;
        srt.anchorMin = Vector2.zero;
        srt.anchorMax = Vector2.one;
        srt.offsetMin = new Vector2(36, 12);
        srt.offsetMax = new Vector2(-36, -12);
        subtitle.verticalOverflow = VerticalWrapMode.Overflow;
        var shadow = subtitle.gameObject.AddComponent<Shadow>();
        shadow.effectColor = new Color(0f, 0f, 0f, 0.85f);
        shadow.effectDistance = new Vector2(1f, -1f);

        root.SetActive(false);
    }

    IEnumerator SendFaceFrame()
    {
        if (faceBusy || webcam == null || !webcam.isPlaying) yield break;
        var w = webcam.width;
        var h = webcam.height;
        if (w < 16 || h < 16) yield break;
        faceBusy = true;
        try
        {
            if (faceTexture == null || faceTexture.width != w || faceTexture.height != h)
            {
                if (faceTexture != null) Destroy(faceTexture);
                faceTexture = new Texture2D(w, h, TextureFormat.RGB24, false);
            }
            Color32[] pixels;
            try { pixels = webcam.GetPixels32(); } catch { yield break; }
            faceTexture.SetPixels32(pixels);
            faceTexture.Apply(false);
            var jpeg = faceTexture.EncodeToJPG(68);
            var body = JsonUtility.ToJson(new FaceTrackReq
            {
                image = Convert.ToBase64String(jpeg),
                ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
            });
            using var req = new UnityWebRequest("http://127.0.0.1:3198/track", "POST");
            req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
            req.downloadHandler = new DownloadHandlerBuffer();
            req.SetRequestHeader("content-type", "application/json");
            req.timeout = 3;
            yield return req.SendWebRequest();
            if (req.result != UnityWebRequest.Result.Success)
            {
                faceService = false;
                WhaleIdleMotion.FaceTrack = false;
                yield break;
            }
            var data = JsonUtility.FromJson<FaceTrackResp>(req.downloadHandler.text);
            if (data == null || !data.ok || !data.face)
            {
                faceService = false;
                WhaleIdleMotion.FaceTrack = false;
                yield break;
            }
            faceService = true;
            ApplyFace(data);
        }
        finally
        {
            faceBusy = false;
        }
    }

    void ApplyFace(FaceTrackResp data)
    {
        var scores = new Dictionary<string, float>();
        if (data.blendshapes != null)
            foreach (var b in data.blendshapes) if (b != null && !string.IsNullOrEmpty(b.name)) scores[b.name] = b.score;
        float Get(string key, float fallback = 0f) => scores.TryGetValue(key, out var v) ? v : fallback;

        var blinkL = Get("eyeBlinkLeft");
        var blinkR = Get("eyeBlinkRight");
        WhaleIdleMotion.FaceEyeL = Mathf.Clamp01(1f - blinkL * 1.7f);
        WhaleIdleMotion.FaceEyeR = Mathf.Clamp01(1f - blinkR * 1.7f);
        WhaleIdleMotion.FaceMouthOpen = Mathf.Clamp01(Get("jawOpen") * 1.5f + Get("mouthFunnel") * 0.4f);
        WhaleIdleMotion.FaceMouthForm = Mathf.Clamp(
            Get("mouthSmileLeft") + Get("mouthSmileRight") - Get("mouthFrownLeft") - Get("mouthFrownRight"), -1f, 1f);
        WhaleIdleMotion.FaceBrow = Mathf.Clamp(Get("browInnerUp") * 0.6f + Get("browOuterUpLeft") * 0.2f + Get("browOuterUpRight") * 0.2f
            - Get("browDownLeft") * 0.5f - Get("browDownRight") * 0.5f, -1f, 1f);
        WhaleIdleMotion.FaceCheek = Mathf.Clamp01(Get("cheekSquintLeft") * 0.5f + Get("cheekSquintRight") * 0.5f + Get("mouthSmileLeft") * 0.2f);
        var gazeLX = Get("eyeLookOutLeft") - Get("eyeLookInLeft");
        var gazeRX = Get("eyeLookOutRight") - Get("eyeLookInRight");
        var gazeX = (gazeLX + gazeRX) * 0.5f;
        var gazeY = (Get("eyeLookUpLeft") + Get("eyeLookUpRight") - Get("eyeLookDownLeft") - Get("eyeLookDownRight")) * 0.5f;
        WhaleIdleMotion.FaceGazeX = Mathf.Clamp(gazeX * 1.5f, -1f, 1f);
        WhaleIdleMotion.FaceGazeY = Mathf.Clamp(gazeY * 1.5f, -1f, 1f);

        // Pose from face landmarks: eye corners, nose tip, forehead and chin.
        if (data.points != null && data.points.Length > 300)
        {
            var l = data.points[33];
            var r = data.points[263];
            var nose = data.points[1];
            var chin = data.points[152];
            var top = data.points[10];
            var faceW = Mathf.Max(0.01f, Mathf.Abs(r.x - l.x) * 2.2f);
            var faceH = Mathf.Max(0.01f, Mathf.Abs(chin.y - top.y));
            WhaleIdleMotion.FaceYaw = Mathf.Clamp((nose.x - (l.x + r.x) * 0.5f) / faceW * 3f, -1f, 1f);
            WhaleIdleMotion.FacePitch = Mathf.Clamp((nose.y - (l.y + r.y) * 0.5f) / faceH * 4f - 0.15f, -1f, 1f);
            WhaleIdleMotion.FaceRoll = Mathf.Clamp(Mathf.Atan2(r.y - l.y, Mathf.Max(0.001f, r.x - l.x)) * -1.2f, -1f, 1f);
        }
        // This is her perception of him, not a puppet mirror. Do not drive
        // her Live2D face from the owner's expression.
        WhaleIdleMotion.FaceTrack = false;
        WhaleIdleMotion.UseCameraTrack = false;

        var bits = new List<string>();
        var smile = Get("mouthSmileLeft") + Get("mouthSmileRight");
        var brow = Get("browDownLeft") + Get("browDownRight");
        if (smile > 0.5f) bits.Add("在笑");
        if (brow > 0.35f) bits.Add("皱眉");
        if (Get("jawOpen") > 0.35f) bits.Add("张着嘴");
        if (WhaleIdleMotion.FaceYaw > 0.25f) bits.Add("头偏向一侧");
        if (WhaleIdleMotion.FacePitch > 0.3f) bits.Add("低着头");
        else if (WhaleIdleMotion.FacePitch < -0.25f) bits.Add("抬着头");
        if (bits.Count == 0) bits.Add("看着屏幕，表情比较平静");
        var faceText = string.Join("、", bits);
        if (Time.time >= nextFacePresence || faceText != lastFaceText)
        {
            nextFacePresence = Time.time + 1.5f;
            lastFaceText = faceText;
            bridge?.UiSendFacePresence(faceText);
        }

        // 实时判断后开口：表情有变化才说，避免一直碎碎念。
        if (motionOn && faceService && !bridge.UiRecordingVoice
            && Time.time >= nextRealtimeComment && faceText != lastCommentFace)
        {
            nextRealtimeComment = Time.time + 12f;
            lastCommentFace = faceText;
            bridge.UiVideoComment(faceText, text =>
            {
                if (string.IsNullOrWhiteSpace(text)) return;
                if (subtitle != null) subtitle.text = text.Length > 80 ? text.Substring(0, 80) + "…" : text;
                bridge.UiSpeakText(text);
            });
        }
    }

    void UpdateCameraMotion()
    {
        if (webcam == null || !webcam.isPlaying) return;
        var w = webcam.width;
        var h = webcam.height;
        if (w < 16 || h < 16) return;
        Color32[] pixels;
        try { pixels = webcam.GetPixels32(); } catch { return; }
        if (pixels == null || pixels.Length < w * h) return;
        long sumX = 0;
        long sumY = 0;
        var count = 0;
        var step = Mathf.Max(8, w / 80);
        for (var y = 0; y < h; y += step)
        {
            for (var x = 0; x < w; x += step)
            {
                var c = pixels[y * w + x];
                // Crude skin-tone centroid: enough for real-time head follow,
                // not a full landmark tracker.
                if (c.r > 95 && c.g > 40 && c.b > 20 && c.r > c.g + 12 && c.r > c.b + 18 && c.g > c.b - 10)
                {
                    sumX += x;
                    sumY += y;
                    count++;
                }
            }
        }
        if (count < 12) return;
        var cx = sumX / (float)count / w;
        var cy = sumY / (float)count / h;
        // Fallback: rough position only for perception, never for driving her.
        if (Time.time >= nextFacePresence)
        {
            nextFacePresence = Time.time + 2f;
            var side = cx < 0.4f ? "在画面左边" : (cx > 0.6f ? "在画面右边" : "在画面中间");
            var updown = cy < 0.4f ? "靠近上方" : (cy > 0.65f ? "靠下" : "");
            bridge?.UiSendFacePresence($"摄像头里看到对方{side}{updown}");
        }
        WhaleIdleMotion.UseCameraTrack = false;
    }

    void OnDestroy()
    {
        RestoreWindowFromFullscreen();
        StopCamera();
        WhaleIdleMotion.UseCameraTrack = false;
    }

    static string Format(float seconds)
    {
        var s = Mathf.Max(0, Mathf.FloorToInt(seconds));
        return (s / 60).ToString("00") + ":" + (s % 60).ToString("00");
    }

    static void Place(Button button, float anchorX, float y, float w, float h)
    {
        var rt = (RectTransform)button.transform;
        rt.anchorMin = rt.anchorMax = new Vector2(anchorX, 0);
        rt.pivot = new Vector2(0.5f, 0);
        rt.sizeDelta = new Vector2(w, h);
        rt.anchoredPosition = new Vector2(0, y);
    }

    Image MakeImage(string name, Transform parent, Color color)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Image));
        go.transform.SetParent(parent, false);
        var image = go.GetComponent<Image>();
        image.color = color;
        return image;
    }

    Text MakeLabel(string name, Transform parent, string value, int size, Color color, TextAnchor align, Vector2 pos, Vector2 box, Vector2? offset = null)
    {
        var go = new GameObject(name, typeof(RectTransform), typeof(Text));
        go.transform.SetParent(parent, false);
        var rt = (RectTransform)go.transform;
        if (offset.HasValue)
        {
            rt.anchorMin = Vector2.zero;
            rt.anchorMax = Vector2.one;
            rt.offsetMin = new Vector2(offset.Value.x, pos.y + offset.Value.y);
            rt.offsetMax = new Vector2(-22, 0);
        }
        else
        {
            rt.anchorMin = rt.anchorMax = new Vector2(align == TextAnchor.MiddleRight ? 1f : 0f, 1f);
            rt.pivot = new Vector2(align == TextAnchor.MiddleRight ? 1f : 0f, 1f);
            rt.anchoredPosition = pos;
            rt.sizeDelta = box;
        }
        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = size;
        text.color = color;
        text.text = value;
        text.alignment = align;
        text.horizontalOverflow = HorizontalWrapMode.Wrap;
        text.verticalOverflow = VerticalWrapMode.Truncate;
        text.raycastTarget = false;
        return text;
    }

    Button MakeButton(string name, Transform parent, string label, Color color, Color textColor)
    {
        var image = MakeImage(name, parent, color);
        var button = image.gameObject.AddComponent<Button>();
        var go = new GameObject("Text", typeof(RectTransform), typeof(Text));
        go.transform.SetParent(image.transform, false);
        Stretch((RectTransform)go.transform);
        var text = go.GetComponent<Text>();
        text.font = font;
        text.fontSize = 16;
        text.color = textColor;
        text.text = label;
        text.alignment = TextAnchor.MiddleCenter;
        text.raycastTarget = false;
        return button;
    }

    static void Stretch(RectTransform rt)
    {
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = Vector2.one;
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
    }
}
