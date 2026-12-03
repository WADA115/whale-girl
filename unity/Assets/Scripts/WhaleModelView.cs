using UnityEngine;

[DisallowMultipleComponent]
public class WhaleModelView : MonoBehaviour
{
    public static float Scale = 10.2f;
    RenderTexture rt;
    int lastW;
    int lastH;

    void Start()
    {
        Debug.Log("WHALE_MODEL_START children=" + transform.childCount);
        transform.localScale = Vector3.one * Scale;
        transform.position = new Vector3(-2.3f, -0.45f, 0f);
        EnsureRenderTexture();
    }

    void Update()
    {
        // companion 形态下相机直渲后缓冲（透明背景）：不接管 targetTexture，并释放未用的大 RT。
        if (WhalePetForm.DirectRender)
        {
            var cam0 = Camera.main;
            if (cam0 != null && cam0.targetTexture != null) cam0.targetTexture = null;
            if (rt != null)
            {
                rt.Release();
                Destroy(rt);
                rt = null;
            }
            return;
        }
        // Keep the render texture's aspect in sync with the actual window.
        // If this is not updated, resizing the window squashes the model.
        if (Screen.width != lastW || Screen.height != lastH) EnsureRenderTexture();
    }

    /// <summary>切回 cockpit 时让 RT 管线下帧重建（WhalePetForm 调用）。</summary>
    public void Invalidate()
    {
        lastW = 0;
        lastH = 0;
    }

    void EnsureRenderTexture()
    {
        var cam = Camera.main;
        if (cam == null) return;
        lastW = Mathf.Max(2, Screen.width);
        lastH = Mathf.Max(2, Screen.height);
        if (rt != null)
        {
            cam.targetTexture = null;
            rt.Release();
            Destroy(rt);
        }
        var rtW = 2048;
        var rtH = Mathf.Max(2, Mathf.RoundToInt(rtW * (lastH / (float)lastW)));
        rt = new RenderTexture(rtW, rtH, 24, RenderTextureFormat.ARGB32);
        rt.filterMode = FilterMode.Bilinear;
        rt.antiAliasing = 2;
        rt.Create();
        cam.targetTexture = rt;
        cam.clearFlags = CameraClearFlags.SolidColor;
        cam.backgroundColor = new Color(0f, 0f, 0f, 0f);
        var bridge = FindObjectOfType<WhaleBridge>();
        if (bridge != null) bridge.modelTexture = rt;
        Debug.Log("WHALE_MODEL_RT " + rtW + "x" + rtH + " screen=" + lastW + "x" + lastH);
    }
}
