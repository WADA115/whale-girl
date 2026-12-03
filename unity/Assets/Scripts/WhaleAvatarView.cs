using System.Collections;
using System.IO;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.UI;

/// <summary>
/// 自定义形象层：支持本地 PNG/JPG、HTTP 图片，自动按左侧区域等比适配。
/// 空路径时恢复 Live2D 立绘。
/// </summary>
public class WhaleAvatarView : MonoBehaviour
{
    WhaleBridge bridge;
    RawImage live2D;
    RawImage picture;
    AspectRatioFitter fitter;
    string shownSource = "";
    string loadingSource = "";
    Texture2D customTexture;
    GameObject customLive2DRoot;
    GameObject oldModelRoot;
    WhaleModelProfile profile;
    Vector3 modelBasePosition;
    Vector3 modelBaseScale = Vector3.one;
    float fitMultiplier = 1f;
    Vector2 fitOffset;
    bool initialized;
    bool startupHidden;
    string cachedSource = "";
    string lastGoodSource = "";
    float startupHideUntil;
    Texture2D placeholderTexture;

    public string CurrentSource => shownSource;
    public string CurrentDisplayName => profile != null ? profile.displayName : "";
    public float CurrentScale => fitMultiplier;
    public Vector2 CurrentOffset => fitOffset;

    public void Init(WhaleBridge owner, RawImage live2dImage)
    {
        bridge = owner;
        live2D = live2dImage;
        if (initialized) return;
        initialized = true;
        var go = new GameObject("CustomAvatar", typeof(RectTransform), typeof(RawImage), typeof(AspectRatioFitter));
        go.transform.SetParent(transform, false);
        picture = go.GetComponent<RawImage>();
        picture.raycastTarget = false;
        fitter = go.GetComponent<AspectRatioFitter>();
        fitter.aspectMode = AspectRatioFitter.AspectMode.FitInParent;
        var rt = (RectTransform)go.transform;
        rt.anchorMin = Vector2.zero;
        rt.anchorMax = new Vector2(0.64f, 1f);
        rt.offsetMin = Vector2.zero;
        rt.offsetMax = Vector2.zero;
        go.SetActive(false);
        var oldModel = FindObjectOfType<Live2D.Cubism.Core.CubismModel>();
        if (oldModel != null) oldModelRoot = oldModel.gameObject;

        // Hide the scene's built-in model before the first async card request.
        // Otherwise a saved custom model visibly flashes the old model on startup.
        cachedSource = PlayerPrefs.GetString("whale.avatar.last", "");
        if (!string.IsNullOrEmpty(cachedSource))
        {
            startupHidden = true;
            startupHideUntil = Time.time + 8f;
            HideOldModel();
        }
    }

    void HideOldModel()
    {
        if (oldModelRoot != null) oldModelRoot.SetActive(false);
        if (customLive2DRoot != null) customLive2DRoot.SetActive(false);
    }

    void Update()
    {
        if (!initialized || bridge == null) return;
        var card = bridge.UiCharacter;
        if (card == null)
        {
            // Keep the startup covering while the card request is in flight.
            if (!startupHidden || Time.time < startupHideUntil) return;
            Restore();
            return;
        }
        var source = card != null ? (card.avatarImage ?? "").Trim() : "";
        // The model picker is an explicit user choice. Keep it across restarts
        // even when the character card still carries the old default path or
        // the core was offline when the card was last saved.
        var savedModel = PlayerPrefs.GetString("whale.avatar.last", "").Trim();
        if (!string.IsNullOrEmpty(savedModel) && File.Exists(savedModel)) source = savedModel;
        if (source != shownSource && source != loadingSource)
            Debug.Log("WHALE_AVATAR_CHANGE source=" + source + " card=" + (card != null));
        if (source == shownSource || source == loadingSource) return;
        shownSource = source;
        Apply(source);
    }

    public void Reload(string source)
    {
        source = (source ?? "").Trim();
        shownSource = source;
        Apply(source);
    }

    void Apply(string source)
    {
        StopAllCoroutines();
        startupHidden = false;
        if (string.IsNullOrEmpty(source))
        {
            Restore();
            return;
        }
        // Never keep the previous/old model visible while the next one loads.
        HideOldModel();
        if (source.EndsWith(".model3.json", System.StringComparison.OrdinalIgnoreCase))
        {
            ApplyLive2D(source);
            return;
        }
        StartCoroutine(Load(source));
    }

    IEnumerator Load(string source)
    {
        loadingSource = source;
        Texture2D tex = null;
        if (File.Exists(source))
        {
            try
            {
                var bytes = File.ReadAllBytes(source);
                tex = new Texture2D(2, 2, TextureFormat.RGBA32, false);
                if (!tex.LoadImage(bytes))
                {
                    Destroy(tex);
                    tex = null;
                }
            }
            catch { tex = null; }
        }
        else
        {
            var url = source.StartsWith("http://") || source.StartsWith("https://")
                ? source
                : (source.StartsWith("/") ? "http://127.0.0.1:3201" + source : "");
            if (!string.IsNullOrEmpty(url))
            {
                using var req = UnityWebRequestTexture.GetTexture(url);
                yield return req.SendWebRequest();
                if (req.result == UnityWebRequest.Result.Success)
                    tex = DownloadHandlerTexture.GetContent(req);
            }
        }
        loadingSource = "";
        if (tex == null)
        {
            Debug.Log("WHALE_AVATAR load failed: " + source);
            Restore();
            yield break;
        }
        if (customTexture != null) Destroy(customTexture);
        if (customLive2DRoot != null)
        {
            Destroy(customLive2DRoot);
            customLive2DRoot = null;
        }
        customTexture = tex;
        picture.texture = tex;
        fitter.aspectMode = AspectRatioFitter.AspectMode.FitInParent;
        fitter.aspectRatio = tex.height > 0 ? (float)tex.width / tex.height : 1f;
        picture.gameObject.SetActive(true);
        if (live2D != null) live2D.gameObject.SetActive(false);
        lastGoodSource = source;
        PlayerPrefs.SetString("whale.avatar.last", source);
        PlayerPrefs.Save();
        startupHidden = false;
        Debug.Log("WHALE_AVATAR applied " + tex.width + "x" + tex.height + " " + source);
    }

    void ApplyLive2D(string source)
    {
        StopAllCoroutines();
        var model = WhaleLive2DLoader.Load(source);
        if (model == null)
        {
            var fallback = lastGoodSource;
            if (!string.IsNullOrEmpty(fallback) && fallback != source)
            {
                lastGoodSource = "";
                shownSource = fallback;
                Apply(fallback);
            }
            else
            {
                Restore();
            }
            return;
        }
        model.ForceUpdateNow();
        var targetBounds = oldModelRoot != null ? BoundsOf(oldModelRoot) : new Bounds(new Vector3(-2.3f, -0.45f, 0), new Vector3(0, 8.5f, 0));
        var targetHeight = targetBounds.size.y;
        if (targetHeight < 1f || targetHeight > 30f)
            targetHeight = Camera.main != null ? Camera.main.orthographicSize * 1.45f : 8.5f;
        var targetCenter = targetBounds.size.sqrMagnitude > 0.01f ? targetBounds.center : new Vector3(-2.3f, -0.45f, 0f);
        if (customLive2DRoot != null) Destroy(customLive2DRoot);
        customLive2DRoot = new GameObject("CustomLive2DRoot");
        model.transform.SetParent(customLive2DRoot.transform, false);
        customLive2DRoot.AddComponent<WhaleIdleMotion>();
        var currentBounds = BoundsOf(model.gameObject);
        Debug.Log("WHALE_LIVE2D bounds target=" + targetBounds.size + " current=" + currentBounds.size + " center=" + targetCenter);
        if (currentBounds.size.y > 0.001f)
        {
            var scale = targetHeight / currentBounds.size.y;
            if (scale > 0f && !float.IsInfinity(scale))
            {
                customLive2DRoot.transform.localScale = Vector3.one * scale;
                currentBounds = BoundsOf(model.gameObject);
                customLive2DRoot.transform.position += targetCenter - currentBounds.center;
            }
        }
        if (oldModelRoot != null) oldModelRoot.SetActive(false);
        if (picture != null) picture.gameObject.SetActive(false);
        live2D.gameObject.SetActive(true);
        modelBasePosition = customLive2DRoot.transform.position;
        modelBaseScale = customLive2DRoot.transform.localScale;
        profile = WhaleModelProfile.Load(source);
        fitMultiplier = profile != null ? Mathf.Clamp(profile.scale > 0.01f ? profile.scale : 1f, 0.5f, 1.8f) : 1f;
        fitOffset = profile != null ? new Vector2(profile.offsetX, profile.offsetY) : Vector2.zero;
        ApplyAdjustment();
        var credit = WhaleModelLibrary.ReadCredit(source);
        if (!string.IsNullOrEmpty(credit) && bridge != null && bridge.UiCharacter != null)
        {
            bridge.UiCharacter.avatarCredit = credit;
            Debug.Log("WHALE_MODEL_CREDIT " + credit);
        }
        lastGoodSource = source;
        PlayerPrefs.SetString("whale.avatar.last", source);
        PlayerPrefs.Save();
        startupHidden = false;
        Debug.Log("WHALE_LIVE2D adapted " + source);
    }

    public void Nudge(float scaleDelta, float x, float y)
    {
        fitMultiplier = Mathf.Clamp(fitMultiplier + scaleDelta, 0.55f, 1.8f);
        fitOffset += new Vector2(x, y);
        ApplyAdjustment();
    }

    public void ResetAdjustment()
    {
        fitMultiplier = 1f;
        fitOffset = Vector2.zero;
        ApplyAdjustment();
    }

    public void PlayExpressionName(string name)
    {
        if (customLive2DRoot == null || string.IsNullOrEmpty(name)) return;
        var idle = customLive2DRoot.GetComponentInChildren<WhaleIdleMotion>();
        if (idle != null) idle.PlayExpressionName(name);
    }

    public void PlayGesture(string gesture)
    {
        if (customLive2DRoot == null || string.IsNullOrEmpty(gesture)) return;
        var state = customLive2DRoot.GetComponentInChildren<WhaleActionStateMachine>();
        if (state != null) state.PlayGesture(gesture);
    }

    public string CurrentActionState
    {
        get
        {
            if (customLive2DRoot == null) return "default";
            var state = customLive2DRoot.GetComponentInChildren<WhaleActionStateMachine>();
            return state != null ? state.State : "default";
        }
    }

    public void SaveAdaptation()
    {
        if (string.IsNullOrEmpty(shownSource) || !shownSource.EndsWith(".model3.json", System.StringComparison.OrdinalIgnoreCase))
            return;
        try
        {
            var dir = Path.GetDirectoryName(shownSource);
            if (string.IsNullOrEmpty(dir)) return;
            var savedProfile = profile ?? new WhaleModelProfile();
            savedProfile.scale = fitMultiplier;
            savedProfile.offsetX = fitOffset.x;
            savedProfile.offsetY = fitOffset.y;
            if (string.IsNullOrEmpty(savedProfile.credit))
                savedProfile.credit = WhaleModelLibrary.ReadCredit(shownSource);
            var file = Path.Combine(dir, "adapt.json");
            File.WriteAllText(file, JsonUtility.ToJson(savedProfile, true), new System.Text.UTF8Encoding(false));
            Debug.Log("WHALE_MODEL_ADAPT_SAVED " + file);
        }
        catch (System.Exception error)
        {
            Debug.Log("WHALE_MODEL_ADAPT_SAVE_FAILED " + error.Message);
        }
    }

    void ApplyAdjustment()
    {
        if (customLive2DRoot == null) return;
        customLive2DRoot.transform.localScale = modelBaseScale * fitMultiplier;
        customLive2DRoot.transform.position = modelBasePosition + new Vector3(fitOffset.x, fitOffset.y, 0f);
    }

    static Bounds BoundsOf(GameObject target)
    {
        var renderers = target.GetComponentsInChildren<Renderer>();
        if (renderers == null || renderers.Length == 0) return new Bounds(Vector3.zero, Vector3.zero);
        var bounds = renderers[0].bounds;
        for (var i = 1; i < renderers.Length; i++) bounds.Encapsulate(renderers[i].bounds);
        return bounds;
    }

    void ShowPlaceholder()
    {
        if (picture == null) return;
        if (placeholderTexture == null) placeholderTexture = Resources.Load<Texture2D>("WhalePlaceholder");
        if (placeholderTexture == null) return;
        picture.texture = placeholderTexture;
        picture.gameObject.SetActive(true);
        if (fitter != null)
        {
            fitter.aspectMode = AspectRatioFitter.AspectMode.EnvelopeParent;
            fitter.aspectRatio = (float)placeholderTexture.width / Mathf.Max(1, placeholderTexture.height);
        }
        if (live2D != null) live2D.gameObject.SetActive(false);
    }

    void Restore()
    {
        startupHidden = false;
        lastGoodSource = "";
        PlayerPrefs.DeleteKey("whale.avatar.last");
        PlayerPrefs.Save();
        if (picture != null) picture.gameObject.SetActive(false);
        if (customLive2DRoot != null)
        {
            Destroy(customLive2DRoot);
            customLive2DRoot = null;
        }
        if (customTexture != null)
        {
            Destroy(customTexture);
            customTexture = null;
        }
        if (oldModelRoot != null)
        {
            oldModelRoot.SetActive(true);
            if (live2D != null) live2D.gameObject.SetActive(true);
        }
        else
        {
            ShowPlaceholder();
        }
    }
}
