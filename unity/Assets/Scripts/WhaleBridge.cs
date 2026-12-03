using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.Networking;
using UnityEngine.UI;

[Serializable] class ChatAttachment { public string kind; public string url; }
[Serializable] class ChatRequest { public string text; public ChatAttachment[] attachments; }
[Serializable] public class MediaItem { public string id; public string url; public string kind; public string name; public string mime; }
[Serializable] class MediaListResp { public MediaItem[] items; }
[Serializable] class VoiceUploadReq { public string kind; public string data; public string mime; public string name; }
[Serializable] class VoiceUploadResp { public MediaItem item; public string error; }
[Serializable] class ScreenCaptureResp { public MediaItem item; public string error; }
[Serializable] public class CharacterCard
{
    public string name;
    public string identity;
    public string drive;
    public string[] voice;
    public string[] world;
    public string[] boundaries;
    public string[] views;
    public string[] taste;
    public string[] line;
    public string selfImage;
    public string avatarImage;
    public string avatarCredit;
    public string[] examples;
}
[Serializable] class CharacterResp { public CharacterCard card; public string error; }
[Serializable] class CharacterSaveReq { public CharacterCard card; }
[Serializable] public class MemoryNote { public string text; public string key; public long at; }
[Serializable] public class MemoryContact { public string id; public string name; public string[] keys; public MemoryNote[] notes; public long at; }
[Serializable] class MemoryResp { public MemoryContact[] contacts; }
[Serializable] class MemoryForgetReq { public string id; public string text; }
[Serializable] public class StoryEpisode { public string id; public string title; public string text; }
[Serializable] public class StoryChapter { public string name; public string text; }
[Serializable] public class StoryData
{
    public string self;
    public string relationship;
    public string now;
    public string life;
    public string world;
    public StoryEpisode[] episodes;
    public StoryChapter[] chapters;
    public int version;
    public long updatedAt;
    public long updatedAtMs;
}
[Serializable] public class StoryChatItem { public string key; public string label; public long updatedAt; public int version; }
[Serializable] class StoryListResp { public string[] chats; public StoryChatItem[] items; }
[Serializable] public class Discovery
{
    public string id;
    public string source;
    public string title;
    public string url;
    public string owner;
    public string keyword;
}
[Serializable] public class AutonomyData { public bool enabled; public Discovery[] discoveries; }
[Serializable] public class MetaNote { public string text; public string tag; public long at; }
[Serializable] public class MetaCorrection { public string text; public string key; public long at; }
[Serializable] public class MetaVersion { public string id; public string label; public string selfView; public string aboutOwner; public long at; }
[Serializable] public class MetaReflection { public string text; public long at; }
[Serializable] public class SelfItem
{
    public string id;
    public string text;
    public string key;
    public string source;
    public string status;
    public float confidence;
    public float effectiveHeat;
    public int mentions;
    public long at;
}
[Serializable] public class SelfChapter { public string date; public SelfItem[] lines; }
[Serializable] public class SelfVersion { public string id; public string label; public long at; }
[Serializable] public class SelfModelResp
{
    public SelfItem[] beliefs;
    public SelfItem[] values;
    public SelfItem[] narrative;
    public SelfItem[] concerns;
    public SelfItem[] tensions;
    public SelfItem[] hotConcerns;
    public SelfChapter[] chapters;
    public SelfVersion[] versions;
}
[Serializable] public class MetaResp
{
    public string describe;
    public string selfView;
    public string aboutOwner;
    public MetaNote[] notes;
    public MetaCorrection[] corrections;
    public string[] uncertainties;
    public MetaReflection[] reflections;
    public MetaVersion[] versions;
}
[Serializable] class MetaReflectResp { public bool ok; public string[] lines; }
[Serializable] class MetaRevertResp { public bool ok; }
[Serializable] public class SocialPerson
{
    public string id;
    public string name;
    public string kind;
    public string[] keys;
    public long firstAt;
    public long lastAt;
    public int count;
    public int directCount;
    public int groupCount;
    public float affinity;
    public float trust;
    public string lastText;
}
[Serializable] class SocialResp { public SocialPerson[] people; }
[Serializable] public class CapState { public string state; }
[Serializable] public class Capabilities
{
    public CapState gateway;
    public CapState snowluma;
    public CapState qq;
    public CapState tts;
    public CapState vision;
}
[Serializable] public class MindData
{
    public string self;
    public string worldview;
    public string now;
    public string undercurrent;
    public string unfinished;
    public string seen;
    public string held;
}
[Serializable] public class ChatEntry
{
    public string role;
    public string text;
    public long at;
    public string[] images;
}
[Serializable] public class AvatarStateData
{
    public string emotion;
    public float intensity;
    public string gesture;
    public float trust;
    public float affinity;
    public long updatedAt;
}
[Serializable] class ChatHistory { public Turn[] turns; }
[Serializable] class Turn { public string role; public string text; public ChatSegment[] segments; public long at; }
[Serializable] public class ChatSegment { public string kind; public string url; public string mime; }
[Serializable] class ChatReply { public string reply; public string error; public ChatSegment[] segments; }
[Serializable] class TtsReq { public string text; }
[Serializable] class FacePresenceReq { public string text; }
[Serializable] class VideoCommentReq { public string face; }
[Serializable] class VideoCommentResp { public string text; public bool ok; }
[Serializable] class TtsResp { public MediaItem item; public string error; }

[Serializable] class RoomCreateReq { public string name; public string memberName; public string clientId; }
[Serializable] class RoomCreateResp { public string roomId; public string token; public string memberSecret; public string invite; public string error; }
[Serializable] class RoomJoinReq { public string roomId; public string token; public string name; public string clientId; public string memberSecret; }
[Serializable] class RoomJoinResp { public string roomId; public string name; public string hostName; public string memberSecret; public string error; }
[Serializable] class RoomStateResp { public RoomInfo room; public MemberInfo[] members; public GroupMessage[] messages; public string error; }
[Serializable] class RoomInfo { public string id; public string name; public string hostName; }
[Serializable] class MemberInfo { public string id; public string name; public bool host; public bool ai; }
[Serializable] class GroupMessage { public string id; public string clientId; public string name; public string text; public long at; }
[Serializable] class RoomSendReq { public string roomId; public string token; public string clientId; public string memberSecret; public string text; public object[] media; }
[Serializable] class RoomSendResp { public GroupMessage message; public string error; }
[Serializable] class CfgAllow { public string[] groups; public string[] @private; }
[Serializable] class CfgCharacter { public bool privateOnly; public bool taskAutoRun; public long groupCooldownMs; public string taskAck; }
[Serializable] class CfgToggle { public bool enabled; }
[Serializable] class CfgTts { public bool enabled; public string voice; }
[Serializable] public class VisionProvider { public string id; public string provider; public string model; public string baseURL; public bool hasKey; }
[Serializable] class CfgVision { public bool enabled; public VisionProvider[] providers; }
[Serializable] class CfgWebSearch { public string provider; }
[Serializable] class CfgSearchInner { public string provider; }
[Serializable] class CfgSearchPatch { public CfgSearchInner webSearch; }
[Serializable] class CfgVisionInner { public string model; }
[Serializable] class CfgVisionPatch { public CfgVisionInner vision; }
[Serializable] class CfgVoiceInner { public string voice; }
[Serializable] class CfgVoicePatch { public CfgVoiceInner tts; }
[Serializable] class CfgStory { public bool editor; public bool agency; }
[Serializable] public class ModelOption { public string id; public string label; public string provider; public string model; public string baseURL; public bool hasKey; }
[Serializable] class CfgModels { public string active; public string effort; public ModelOption[] text; }
[Serializable] class CfgActiveModel { public string active; }
[Serializable] class CfgModelPatch { public CfgActiveModel models; }
[Serializable] class CfgEffortInner { public string effort; }
[Serializable] class CfgEffortPatch { public CfgEffortInner models; }
[Serializable] class Cfg { public string mode; public CfgAllow allow; public CfgCharacter character; public CfgVision vision; public CfgTts tts; public CfgToggle knowledge; public CfgToggle autonomy; public CfgToggle bilibili; public CfgStory story; public CfgModels models; public CfgWebSearch webSearch; }

public class WhaleBridge : MonoBehaviour
{
    public Text status;
    public Text log;
    public InputField input;
    public Button send;
    public RenderTexture modelTexture;

    /// <summary>发布包里带 no-qq.mode 时，界面不暴露 QQ / SnowLuma。</summary>
    public static bool NoQQRelease
    {
        get
        {
            try
            {
                var root = Path.GetDirectoryName(Application.dataPath);
                return root != null && File.Exists(Path.Combine(root, "no-qq.mode"));
            }
            catch { return false; }
        }
    }

    const string BaseUrl = "http://127.0.0.1:3201";

    /// <summary>Resolve the bridge folder without hard-coding a developer path.</summary>
    public static string BridgeRoot
    {
        get
        {
            var env = Environment.GetEnvironmentVariable("WHALE_BRIDGE_ROOT");
            if (!string.IsNullOrEmpty(env)) return env;
            return Path.GetFullPath(Path.Combine(Application.dataPath, "..", "..", "bridge"));
        }
    }
    const string RoomUrl = "http://127.0.0.1:3210";
    string token = "";

    /// <summary>面板令牌（宠物事件流客户端用）。</summary>
    public string PanelToken => token;
    /// <summary>设置里的"窗口置顶"开关（宠物窗口置顶受它兼容）。</summary>
    public bool UiAlwaysTopFlag => uiAlwaysTop;
    /// <summary>核心 HTTP 根地址。</summary>
    public string BaseUrlValue => BaseUrl;
    string chatText = "";
    string chatLastDay = "";
    bool replyTyping;
    readonly List<ChatEntry> chatEntries = new List<ChatEntry>();
    readonly Dictionary<string, Texture2D> chatTextures = new Dictionary<string, Texture2D>();
    int chatVersion;
    string guiInput = "";
    string state = "正在连接核心…";
    bool busy = false;
    Font uiFont;
    GUIStyle labelStyle;
    GUIStyle titleStyle;
    GUIStyle headerTitleStyle;
    GUIStyle headerSubStyle;
    GUIStyle smallStyle;
    GUIStyle inputStyle;
    GUIStyle buttonStyle;
    GUIStyle bubbleLeftStyle;
    GUIStyle bubbleRightStyle;
    GUIStyle tabStyle;
    GUIStyle tabooStyle;
    Vector2 scroll;
    Texture2D bgTex;

    bool groupMode = false;
    bool settingsMode = false;
    bool configLoaded = false;
    bool configBusy = false;
    string configStatus = "";
    CharacterCard uiCharacter;
    string characterStatus = "";
    MemoryContact[] uiContacts = Array.Empty<MemoryContact>();
    string memoryStatus = "";
    MindData uiMind;
    string mindStatus = "";
    string[] uiStoryKeys = Array.Empty<string>();
    StoryChatItem[] uiStoryItems = Array.Empty<StoryChatItem>();
    StoryData uiStory;
    string storyStatus = "";
    AutonomyData uiAutonomy;
    string discoverStatus = "";
    Capabilities uiCapabilities;
    string serviceStatus = "";
    SocialPerson[] uiSocial = Array.Empty<SocialPerson>();
    string socialStatus = "";
    MetaResp uiMeta;
    string metaStatus = "";
    SelfModelResp uiSelfModel;
    string selfModelStatus = "";
    AvatarStateData uiAvatarState;
    AudioSource voiceSource;
    bool autoVoice;
    string lastReply = "";
    string cfgMode = "live";
    string cfgGroups = "";
    string cfgPrivate = "";
    string cfgCooldown = "60000";
    string cfgTaskAck = "";
    bool cfgPrivateOnly;
    bool cfgTaskAuto;
    bool cfgVision = true;
    string cfgVisionModel = "qwen3-vl:4b";
    VisionProvider[] cfgVisionProviders = Array.Empty<VisionProvider>();
    bool cfgTts = true;
    string cfgTtsVoice = "zh-CN-XiaoyiNeural";
    bool cfgKnowledge = true;
    bool cfgAutonomy = true;
    bool cfgBilibili = true;
    bool cfgEditor;
    bool cfgAgency;
    string cfgActiveModel = "";
    string cfgEffort = "high";
    string cfgSearchProvider = "auto";
    ModelOption[] cfgModels = Array.Empty<ModelOption>();
    Vector2 settingsScroll;
    float uiPanelWidth = 348f;
    float uiModelScale = 10.2f;
    bool uiAlwaysTop = false;
    int uiWinW = 1024;
    int uiWinH = 640;
    int uiWinX = 0;
    int uiWinY = 0;
    bool uiWindowSaved;
    bool windowTrackReady;
    int lastWindowW;
    int lastWindowH;
    int uiScreenW = 1180;
    int uiScreenH = 720;
    int lastScreenW;
    int lastScreenH;
    float nextWindowCheck;
    float windowSettleAt;
    bool mediaPicker;
    bool recordingVoice;
    string micDevice = "";
    AudioClip micClip;
    string mediaKind = "image";
    MediaItem[] mediaItems = Array.Empty<MediaItem>();
    readonly Dictionary<string, Texture2D> mediaTextures = new Dictionary<string, Texture2D>();
    Texture2D previewTexture;
    readonly List<Texture2D> chatImages = new List<Texture2D>();
    readonly HashSet<string> chatImageUrls = new HashSet<string>();
    string mediaStatus = "";
    bool screenBusy;
    string pendingKind = "";
    string pendingUrl = "";
    bool inRoom = false;
    string roomBase = RoomUrl;
    string roomId = "";
    string roomToken = "";
    string roomClientId = "";
    string roomSecret = "";
    string roomTitle = "";
    string roomStatus = "未加入房间";
    string groupText = "";
    string createRoomName = "新房间";
    string memberName = "我";
    string inviteInput = "";
    float nextPoll = 0f;
    long lastRoomAt = 0;

    public bool IsTalking => voiceSource != null && voiceSource.isPlaying;
    public bool IsTyping => replyTyping;
    public float VoiceLevel
    {
        get
        {
            if (voiceSource == null || !voiceSource.isPlaying) return 0f;
            var samples = new float[256];
            voiceSource.GetOutputData(samples, 0);
            var sum = 0f;
            for (var i = 0; i < samples.Length; i++) sum += samples[i] * samples[i];
            return Mathf.Clamp01(Mathf.Sqrt(sum / samples.Length) * 5.5f);
        }
    }
    public bool Busy => busy;
    public string ChatText => chatText;
    public ChatEntry[] UiChatEntries => chatEntries.ToArray();
    public int UiChatVersion => chatVersion;
    public Texture2D UiChatTexture(string url)
    {
        if (string.IsNullOrEmpty(url)) return null;
        return chatTextures.TryGetValue(url, out var texture) ? texture : null;
    }
    public string State => state;
    public bool UiBusy => busy;
    public string UiLastReply => lastReply;
    public void UiSend(string text) { guiInput = text; StartCoroutine(SendPrivate()); }
    public void UiMedia(string kind) { StartCoroutine(LoadMedia(kind)); }
    public void UiScreen() { StartCoroutine(CaptureScreen()); }
    public void UiStop() { StartCoroutine(StopServices()); }
    public void UiLoadConfig() { StartCoroutine(LoadConfig()); }
    public void UiSaveConfig() { StartCoroutine(SaveConfig()); }
    public string UiMode { get => cfgMode; set => cfgMode = value; }
    public string UiGroups { get => cfgGroups; set => cfgGroups = value; }
    public string UiPrivate { get => cfgPrivate; set => cfgPrivate = value; }
    public string UiCooldown { get => cfgCooldown; set => cfgCooldown = value; }
    public string UiTaskAck { get => cfgTaskAck; set => cfgTaskAck = value; }
    public bool UiPrivateOnly { get => cfgPrivateOnly; set => cfgPrivateOnly = value; }
    public bool UiTaskAuto { get => cfgTaskAuto; set => cfgTaskAuto = value; }
    public bool UiVision { get => cfgVision; set => cfgVision = value; }
    public bool UiTts { get => cfgTts; set => cfgTts = value; }
    public bool UiKnowledge { get => cfgKnowledge; set => cfgKnowledge = value; }
    public bool UiAutonomy { get => cfgAutonomy; set => cfgAutonomy = value; }
    public bool UiBilibili { get => cfgBilibili; set => cfgBilibili = value; }
    public bool UiEditor { get => cfgEditor; set => cfgEditor = value; }
    public bool UiAgency { get => cfgAgency; set => cfgAgency = value; }
    public string UiConfigStatus => configStatus;
    public string UiActiveModel => cfgActiveModel;
    public string UiEffort => cfgEffort;
    public string UiTtsVoice => cfgTtsVoice;
    public string UiVisionModel => cfgVisionModel;
    public VisionProvider[] UiVisionProviders => cfgVisionProviders;
    public string UiSearchProvider => cfgSearchProvider;
    public ModelOption[] UiModels => cfgModels;
    public void UiSetActiveModel(string id) { if (!string.IsNullOrEmpty(id)) StartCoroutine(SetActiveModel(id)); }
    public void UiSetEffort(string effort) { if (!string.IsNullOrEmpty(effort)) StartCoroutine(SetEffort(effort)); }
    public void UiSetTtsVoice(string voice) { if (!string.IsNullOrEmpty(voice)) StartCoroutine(SetTtsVoice(voice)); }
    public void UiSetVisionModel(string model) { if (!string.IsNullOrEmpty(model)) StartCoroutine(SetVisionModel(model)); }
    public void UiSetSearchProvider(string provider) { if (!string.IsNullOrEmpty(provider)) StartCoroutine(SetSearchProvider(provider)); }
    public float UiPanelWidth { get => uiPanelWidth; set => uiPanelWidth = value; }
    public float UiModelScale { get => uiModelScale; set => uiModelScale = value; }
    public void UiApplyUiCustom() { ApplyUiCustom(); }
    public bool UiAlwaysTop => uiAlwaysTop;
    public void UiSetAlwaysTop(bool value)
    {
        uiAlwaysTop = value;
        PlayerPrefs.SetInt("ui.alwaysTop", value ? 1 : 0);
        PlayerPrefs.Save();
        var hwnd = FindWindow(null, "WhaleGirl");
        if (hwnd != IntPtr.Zero)
            SetWindowPos(hwnd, new IntPtr(value ? -1 : 0), 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0040);
    }
    public bool UiInRoom => inRoom;
    public string UiGroupText => groupText;
    public string UiRoomTitle => roomTitle;
    public string UiRoomStatus => roomStatus;
    public string UiCreateRoomName { get => createRoomName; set => createRoomName = value; }
    public string UiMemberName { get => memberName; set => memberName = value; }
    public string UiInvite { get => inviteInput; set => inviteInput = value; }
    public void UiGroupMode(bool on) { groupMode = on; }
    public void UiCreateRoom() { StartCoroutine(CreateRoom()); }
    public void UiJoinRoom() { StartCoroutine(JoinRoom()); }
    public void UiSendGroup(string text) { guiInput = text; StartCoroutine(SendGroup()); }
    public void UiLeaveRoom() { inRoom = false; roomTextReset(); }
    public MediaItem[] UiMediaItems => mediaItems;
    public string UiMediaStatus => mediaStatus;
    public void UiStartMedia(string kind) { StartCoroutine(LoadMedia(kind)); }
    public void UiSendMedia(string kind, string url) { SendAttachment(kind, url); }
    public bool UiRecordingVoice => recordingVoice;
    public void UiToggleVoiceInput() { if (recordingVoice) StopVoiceInput(); else StartVoiceInput(); }
    public Texture2D UiMediaTexture(string url)
    {
        if (string.IsNullOrEmpty(url)) return null;
        return mediaTextures.TryGetValue(url, out var texture) ? texture : null;
    }
    public Texture2D UiPreviewTexture => previewTexture;
    public Texture2D[] UiChatImages => chatImages.ToArray();
    public CharacterCard UiCharacter => uiCharacter;
    public string UiCharacterStatus => characterStatus;
    public void UiLoadCharacter() { StartCoroutine(LoadCharacter()); }
    public void UiSaveCharacter(CharacterCard card) { StartCoroutine(SaveCharacter(card)); }
    public MemoryContact[] UiMemoryContacts => uiContacts;
    public string UiMemoryStatus => memoryStatus;
    public void UiLoadMemory() { StartCoroutine(LoadMemory()); }
    public void UiForgetMemory(string id, string text) { StartCoroutine(ForgetMemory(id, text)); }
    public SocialPerson[] UiSocial => uiSocial;
    public string UiSocialStatus => socialStatus;
    public void UiLoadSocial() { StartCoroutine(LoadSocial()); }
    public MetaResp UiMeta => uiMeta;
    public string UiMetaStatus => metaStatus;
    public SelfModelResp UiSelfModel => uiSelfModel;
    public AvatarStateData UiAvatarState => uiAvatarState;
    public string UiSelfModelStatus => selfModelStatus;
    public void UiLoadSelfModel() { StartCoroutine(LoadSelfModel()); }
    public void UiResolveSelfConcern(string id) { StartCoroutine(ResolveSelfConcern(id)); }
    public void UiLoadMeta() { StartCoroutine(LoadMeta()); }
    public void UiReflectNow() { StartCoroutine(ReflectNow()); }
    public void UiRevertMeta(string id) { StartCoroutine(RevertMeta(id)); }
    public MindData UiMind => uiMind;
    public string UiInnerState
    {
        get
        {
            var parts = new List<string>();
            string LatestChunk(string text)
            {
                if (string.IsNullOrWhiteSpace(text)) return "";
                var chunks = text.Split(new[] { "---" }, StringSplitOptions.RemoveEmptyEntries);
                var latest = chunks.Length > 0 ? chunks[chunks.Length - 1].Trim() : text.Trim();
                if (latest.Length > 260) latest = latest.Substring(latest.Length - 260);
                return latest;
            }
            if (uiMind != null)
            {
                var now = LatestChunk(uiMind.now);
                var undercurrent = LatestChunk(uiMind.undercurrent);
                if (!string.IsNullOrWhiteSpace(now)) parts.Add(now);
                if (!string.IsNullOrWhiteSpace(undercurrent)) parts.Add(undercurrent);
                if (!string.IsNullOrWhiteSpace(uiMind.unfinished)) parts.Add(LatestChunk(uiMind.unfinished));
                if (!string.IsNullOrWhiteSpace(uiMind.held)) parts.Add(LatestChunk(uiMind.held));
            }
            if (uiSelfModel != null)
            {
                // Only live/active concerns, not old narrative prose.
                void AddItems(SelfItem[] items)
                {
                    if (items == null) return;
                    foreach (var item in items)
                        if (item != null && !string.IsNullOrWhiteSpace(item.text) && item.effectiveHeat >= 0.12f)
                            parts.Add(item.text);
                }
                AddItems(uiSelfModel.hotConcerns);
                AddItems(uiSelfModel.concerns);
                AddItems(uiSelfModel.tensions);
            }
            return string.Join("；", parts);
        }
    }
    public SocialPerson UiOwnerSocial
    {
        get
        {
            if (uiSocial == null || uiSocial.Length == 0) return null;
            SocialPerson best = null;
            foreach (var person in uiSocial)
            {
                if (person == null) continue;
                if (best == null || person.directCount > best.directCount) best = person;
            }
            if (best == null) return null;
            float Norm(float value) => value > 1.5f ? value / 100f : value;
            return new SocialPerson
            {
                id = best.id,
                name = best.name,
                kind = best.kind,
                keys = best.keys,
                firstAt = best.firstAt,
                lastAt = best.lastAt,
                count = best.count,
                directCount = best.directCount,
                groupCount = best.groupCount,
                affinity = Norm(best.affinity),
                trust = Norm(best.trust),
                lastText = best.lastText
            };
        }
    }
    public string UiMindStatus => mindStatus;
    public void UiLoadMind() { StartCoroutine(LoadMind()); }
    public void UiDaydream() { StartCoroutine(RunDaydream()); }
    public string[] UiStoryKeys => uiStoryKeys;
    public StoryChatItem[] UiStoryItems => uiStoryItems;
    public StoryData UiStory => uiStory;
    public string UiStoryStatus => storyStatus;
    public void UiLoadStoryList() { StartCoroutine(LoadStoryList()); }
    public void UiLoadStory(string key) { StartCoroutine(LoadStory(key)); }
    public AutonomyData UiAutonomyData => uiAutonomy;
    public string UiDiscoverStatus => discoverStatus;
    public void UiLoadDiscover() { StartCoroutine(LoadDiscover()); }
    public void UiTickDiscover() { StartCoroutine(TickDiscover()); }
    public Capabilities UiCapabilities => uiCapabilities;
    public string UiServiceStatus => serviceStatus;
    public void UiLoadServices() { StartCoroutine(LoadCapabilities()); }
    public void UiStartAll() { StartCoroutine(ServicePost("/api/gateway/start-all", "启动全部服务…")); }
    public void UiRestartCore() { StartCoroutine(ServicePost("/api/core/restart", "重启核心…")); }
    public void UiStartGateway() { StartCoroutine(ServicePost("/api/gateway/start", "启动网关…")); }
    public void UiStopGateway() { StartCoroutine(ServicePost("/api/gateway/stop", "关闭网关…")); }
    public void UiStartVision() { StartCoroutine(ServicePost("/api/ai/start", "启动视觉…")); }
    public void UiStopVision() { StartCoroutine(ServicePost("/api/ai/stop", "关闭视觉…")); }
    public bool UiAutoVoice
    {
        get => autoVoice;
        set
        {
            autoVoice = value;
            PlayerPrefs.SetInt("ui.autoVoice", autoVoice ? 1 : 0);
            PlayerPrefs.Save();
        }
    }

    public void UiSpeakLast()
    {
        var text = string.IsNullOrWhiteSpace(lastReply) ? "你好，我是鱼鱼。" : lastReply;
        StartCoroutine(Speak(text));
    }
    public void UiSpeakText(string text) { StartCoroutine(Speak(text)); }
    public void UiSendFacePresence(string text) { StartCoroutine(SendFacePresence(text)); }
    public void UiVideoComment(string face, Action<string> onText) { StartCoroutine(VideoComment(face, onText)); }
    public void UiStartCore()
    {
        try
        {
            var bridgeRoot = BridgeRoot;
            var psi = new System.Diagnostics.ProcessStartInfo(
                "powershell.exe",
                "-NoProfile -ExecutionPolicy Bypass -File \"" + Path.Combine(bridgeRoot, "scripts", "start-on-demand.ps1") + "\"")
            {
                WorkingDirectory = bridgeRoot,
                UseShellExecute = false,
                CreateNoWindow = true
            };
            System.Diagnostics.Process.Start(psi);
            serviceStatus = "核心启动脚本已提交";
        }
        catch (System.Exception error)
        {
            serviceStatus = "启动核心失败：" + error.Message;
        }
    }

    [DllImport("user32.dll")] static extern IntPtr FindWindow(string className, string windowName);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint flags);
    [StructLayout(LayoutKind.Sequential)] struct WindowRect { public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hWnd, out WindowRect rect);

    IEnumerator BringToFront()
    {
        yield return new WaitForSeconds(0.5f);
        var hwnd = FindWindow(null, "WhaleGirl");
        if (hwnd == IntPtr.Zero) yield break;
        // Keep the size from Screen.SetResolution, but move the window fully
        // on-screen. Unity restores the last window position itself, which can
        // be off-screen after a DPI/resolution change.
        SetWindowPos(hwnd, IntPtr.Zero, 80, 80, 0, 0, 0x0001 | 0x0004 | 0x0010);
        windowTrackReady = false;
        windowSettleAt = Time.time + 2f;
    }

    void ApplyUiCustom()
    {
        PlayerPrefs.SetFloat("ui.panelWidth", uiPanelWidth);
        PlayerPrefs.SetFloat("ui.modelScale", uiModelScale);
        PlayerPrefs.SetInt("ui.alwaysTop", uiAlwaysTop ? 1 : 0);
        PlayerPrefs.SetInt("ui.winW", uiWinW);
        PlayerPrefs.SetInt("ui.winH", uiWinH);
        PlayerPrefs.SetInt("ui.winX", uiWinX);
        PlayerPrefs.SetInt("ui.winY", uiWinY);
        PlayerPrefs.SetInt("ui.winSaved", 1);
        PlayerPrefs.Save();
        WhaleModelView.Scale = uiModelScale;
        var view = FindObjectOfType<WhaleModelView>();
        if (view != null) view.transform.localScale = Vector3.one * uiModelScale;
        // 桌宠（companion）形态下不改窗口：只存偏好，下次打开面板时生效；
        // 否则「应用界面」会把宠物小窗炸成面板大窗。
        if (!WhalePetForm.IsCompanion)
        {
            var hwnd = WhalePetWindow.Hwnd;
            if (hwnd != IntPtr.Zero)
            {
                // 与 ApplyCockpit 相同的 DPI 补偿：请求 ×(dpi/96)² 落回目标物理尺寸
                var s = WhalePetWindow.WindowDpiScale();
                var w = Mathf.RoundToInt(uiWinW * s * s);
                var h = Mathf.RoundToInt(uiWinH * s * s);
                SetWindowPos(hwnd, new IntPtr(uiAlwaysTop ? -1 : 0), uiWinX, uiWinY, w, h, 0x0040);
            }
        }
    }

    void Start()
    {
        Application.targetFrameRate = 60;
        Application.runInBackground = true;
        QualitySettings.masterTextureLimit = 0;
        if (FindObjectOfType<AudioListener>() == null) gameObject.AddComponent<AudioListener>();
        voiceSource = gameObject.AddComponent<AudioSource>();
        voiceSource.playOnAwake = false;
        uiPanelWidth = PlayerPrefs.GetFloat("ui.panelWidth", 348f);
        uiModelScale = PlayerPrefs.GetFloat("ui.modelScale", 10.2f);
        autoVoice = PlayerPrefs.GetInt("ui.autoVoice", 0) == 1;
        uiAlwaysTop = false; // never force the main window above other apps
        uiWinW = PlayerPrefs.GetInt("ui.winW", 1024);
        uiWinH = PlayerPrefs.GetInt("ui.winH", 640);
        uiWinX = PlayerPrefs.GetInt("ui.winX", 0);
        uiWinY = PlayerPrefs.GetInt("ui.winY", 0);
        uiWindowSaved = false;
        uiScreenW = PlayerPrefs.GetInt("ui.screenW", 1180);
        uiScreenH = PlayerPrefs.GetInt("ui.screenH", 720);
        windowSettleAt = Time.time + 3f;
        WhaleModelView.Scale = uiModelScale;
        Screen.fullScreen = false;
        // 不再 SetResolution（高 DPI 下会复合放大）：companion 尺寸由 WhalePetForm 的
        // 补偿 SetWindowPos 管，cockpit 在打开时按工作区落位。
        uiScreenW = Mathf.Clamp(uiScreenW, 900, 1300);
        uiScreenH = Mathf.Clamp(uiScreenH, 560, 800);
        token = ReadToken();
        Debug.Log("WHALE_TOKEN len=" + (token != null ? token.Length : 0));
        roomClientId = PlayerPrefs.GetString("whale.client", Guid.NewGuid().ToString());
        PlayerPrefs.SetString("whale.client", roomClientId);
        uiFont = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 17);
        if (uiFont == null) uiFont = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
        if (GetComponent<WhaleNativeUi>() == null) gameObject.AddComponent<WhaleNativeUi>();
        StartCoroutine(LoadHistory());
        StartCoroutine(LoadCharacter());
        StartCoroutine(LoadMind());
        StartCoroutine(LoadSelfModel());
        StartCoroutine(LoadSocial());
        StartCoroutine(LoadAvatarState());
        StartCoroutine(InnerRefreshLoop());
        StartCoroutine(BringToFront());
        StartCoroutine(Capture());
    }

    void SaveWindowRect(WindowRect rect)
    {
        var w = rect.Right - rect.Left;
        var h = rect.Bottom - rect.Top;
        if (w < 320 || h < 240) return;
        uiWinW = w;
        uiWinH = h;
        uiWinX = rect.Left;
        uiWinY = rect.Top;
        uiWindowSaved = true;
        PlayerPrefs.SetInt("ui.winW", uiWinW);
        PlayerPrefs.SetInt("ui.winH", uiWinH);
        PlayerPrefs.SetInt("ui.winX", uiWinX);
        PlayerPrefs.SetInt("ui.winY", uiWinY);
        PlayerPrefs.SetInt("ui.winSaved", 1);
        PlayerPrefs.Save();
        Debug.Log("WHALE_WINDOW_SAVE " + uiWinW + "x" + uiWinH + " at " + uiWinX + "," + uiWinY);
    }

    void OnApplicationFocus(bool focused)
    {
        if (!focused && windowTrackReady) SaveScreenSizeNow();
    }

    void OnApplicationQuit()
    {
        if (windowTrackReady) SaveScreenSizeNow();
        PlayerPrefs.Save();
    }

    void SaveScreenSizeNow()
    {
        SaveScreenSize(Screen.width, Screen.height);
    }

    void SaveScreenSize(int w, int h)
    {
        if (w < 700 || h < 420) return;
        uiScreenW = w;
        uiScreenH = h;
        PlayerPrefs.SetInt("ui.screenW", w);
        PlayerPrefs.SetInt("ui.screenH", h);
        PlayerPrefs.Save();
        Debug.Log("WHALE_SCREEN_SAVE " + w + "x" + h);
    }

    void Update()
    {
        if (Time.time >= windowSettleAt && Time.time >= nextWindowCheck)
        {
            nextWindowCheck = Time.time + 0.5f;
            var w = Screen.width;
            var h = Screen.height;
            if (w > 700 && h > 420)
            {
                if (!windowTrackReady)
                {
                    lastScreenW = w;
                    lastScreenH = h;
                    windowTrackReady = true;
                }
                else if (w != lastScreenW || h != lastScreenH)
                {
                    lastScreenW = w;
                    lastScreenH = h;
                    SaveScreenSize(w, h);
                }
            }
        }
        if (!groupMode || !inRoom) return;
        if (Time.time < nextPoll) return;
        nextPoll = Time.time + 1.2f;
        StartCoroutine(PollRoom());
    }

    ChatEntry Append(string who, string text, long at = 0)
    {
        var stamp = at > 0
            ? DateTimeOffset.FromUnixTimeMilliseconds(at).ToLocalTime()
            : DateTimeOffset.Now;
        var day = stamp.ToString("yyyy-MM-dd");
        if (chatLastDay != day)
        {
            chatLastDay = day;
            chatText += "<color=#83AAB4>── " + day + " ──</color>\n\n";
        }
        var prefix = who == "user" ? "你" : "鱼鱼";
        chatText += "<color=#83AAB4>" + stamp.ToString("HH:mm") + "</color>  <b>" + prefix + "：</b> " + text + "\n\n";
        if (log != null) log.text = chatText;
        var entry = new ChatEntry
        {
            role = who,
            text = text,
            at = stamp.ToUnixTimeMilliseconds(),
            images = Array.Empty<string>()
        };
        chatEntries.Add(entry);
        chatVersion++;
        return entry;
    }

    void AppendPrefix(string who, long at)
    {
        var stamp = at > 0
            ? DateTimeOffset.FromUnixTimeMilliseconds(at).ToLocalTime()
            : DateTimeOffset.Now;
        var day = stamp.ToString("yyyy-MM-dd");
        if (chatLastDay != day)
        {
            chatLastDay = day;
            chatText += "<color=#83AAB4>── " + day + " ──</color>\n\n";
        }
        var prefix = who == "user" ? "你" : "鱼鱼";
        chatText += "<color=#83AAB4>" + stamp.ToString("HH:mm") + "</color>  <b>" + prefix + "：</b> ";
    }

    IEnumerator TypeReply(string text, long at)
    {
        replyTyping = true;
        state = "鱼鱼正在输入…";
        AppendPrefix("assistant", at);
        var body = string.IsNullOrEmpty(text) ? "" : text;
        var visible = 0;
        while (visible < body.Length)
        {
            var step = body.Length > 120 ? 4 : (body.Length > 60 ? 3 : 2);
            visible = Mathf.Min(body.Length, visible + step);
            if (log != null) log.text = chatText + body.Substring(0, visible) + "▌";
            scroll.y = float.MaxValue;
            yield return new WaitForSecondsRealtime(0.018f);
        }
        chatText += body + "\n\n";
        chatEntries.Add(new ChatEntry
        {
            role = "assistant",
            text = body,
            at = at > 0 ? at : DateTimeOffset.Now.ToUnixTimeMilliseconds(),
            images = Array.Empty<string>()
        });
        chatVersion++;
        if (log != null) log.text = chatText;
        scroll.y = float.MaxValue;
        replyTyping = false;
    }

    void AppendGroup(GroupMessage message)
    {
        if (message == null || string.IsNullOrEmpty(message.id)) return;
        var who = message.clientId == roomClientId ? "你" : (string.IsNullOrEmpty(message.name) ? "成员" : message.name);
        groupText += who + "： " + (message.text ?? "") + "\n\n";
    }

    static string ReadToken()
    {
        var candidates = new[]
        {
            Path.Combine(Application.streamingAssetsPath, "panel.token"),
            Path.Combine(BridgeRoot, "state", "panel.token")
        };
        foreach (var path in candidates)
        {
            try { if (File.Exists(path)) { var value = File.ReadAllText(path).Trim(); if (!string.IsNullOrEmpty(value)) return value; } } catch { }
        }
        return "";
    }

    UnityWebRequest Request(string path)
    {
        var req = UnityWebRequest.Get(BaseUrl + path);
        req.timeout = 15;   // 核心服务没起来时不会无限挂在连接上
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        return req;
    }

    IEnumerator LoadHistory()
    {
        using var req = Request("/api/local/history");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            state = "核心未连接";
            yield break;
        }
        state = "核心已连接";
        if (status != null) status.text = state;
        try
        {
            var data = JsonUtility.FromJson<ChatHistory>(req.downloadHandler.text);
            if (data?.turns != null)
            {
                var start = Mathf.Max(0, data.turns.Length - 12);
                for (var i = start; i < data.turns.Length; i++)
                {
                    var turn = data.turns[i];
                    if (turn == null) continue;
                    if (!string.IsNullOrWhiteSpace(turn.text))
                    {
                        Append(turn.role, turn.text, turn.at);
                        if (turn.role == "assistant") lastReply = turn.text;
                    }
                    if (turn.segments != null)
                    {
                        foreach (var segment in turn.segments)
                        {
                            if (segment == null) continue;
                            if (segment.kind == "image" && !string.IsNullOrEmpty(segment.url))
                            {
                                var imageEntry = Append(turn.role, "[图片]", turn.at);
                                StartCoroutine(LoadPreview(segment.url, imageEntry));
                            }
                        }
                    }
                }
            }
        }
        catch { }
    }

    IEnumerator SendPrivate()
    {
        if (busy) yield break;
        var text = (guiInput ?? "").Trim();
        var kind = pendingKind;
        var url = pendingUrl;
        pendingKind = "";
        pendingUrl = "";
        if (string.IsNullOrEmpty(text) && string.IsNullOrEmpty(url)) yield break;
        guiInput = "";
        busy = true;
        var shown = text;
        if (!string.IsNullOrEmpty(url)) shown += (shown.Length > 0 ? " " : "") + (kind == "sticker" ? "[表情]" : (kind == "voice" ? "[语音]" : "[图片]"));
        var userEntry = Append("user", shown, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
        if (kind == "image" && !string.IsNullOrEmpty(url))
            StartCoroutine(LoadPreview(url, userEntry));
        state = "她在想…";
        scroll.y = float.MaxValue;

        var body = JsonUtility.ToJson(new ChatRequest
        {
            text = text,
            attachments = string.IsNullOrEmpty(url) ? Array.Empty<ChatAttachment>() : new[] { new ChatAttachment { kind = kind, url = url } }
        });
        using var req = new UnityWebRequest(BaseUrl + "/api/local/chat", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();

        if (req.result != UnityWebRequest.Result.Success)
        {
            state = "发送失败";
        }
        else
        {
            var data = JsonUtility.FromJson<ChatReply>(req.downloadHandler.text);
            lastReply = data?.reply ?? "";
            if (!string.IsNullOrWhiteSpace(lastReply))
                yield return TypeReply(lastReply, DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());
            else state = "她没回";
            var hasVoice = false;
            if (data?.segments != null)
                foreach (var segment in data.segments)
                    if (segment != null && segment.kind == "voice" && !string.IsNullOrEmpty(segment.url))
                    {
                        hasVoice = true;
                        StartCoroutine(PlayVoice(segment.url));
                    }
            if (autoVoice && !hasVoice && !string.IsNullOrWhiteSpace(lastReply))
                StartCoroutine(Speak(lastReply));
            state = "核心已连接";
        }
        busy = false;
        scroll.y = float.MaxValue;
    }

    IEnumerator CreateRoom()
    {
        if (busy) yield break;
        busy = true;
        roomStatus = "正在开房…";
        var body = JsonUtility.ToJson(new RoomCreateReq
        {
            name = string.IsNullOrWhiteSpace(createRoomName) ? "新房间" : createRoomName,
            memberName = string.IsNullOrWhiteSpace(memberName) ? "我" : memberName,
            clientId = roomClientId
        });
        using var req = new UnityWebRequest(RoomUrl + "/api/room/create", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            roomStatus = "开房失败";
        }
        else
        {
            var data = JsonUtility.FromJson<RoomCreateResp>(req.downloadHandler.text);
            if (data == null || string.IsNullOrEmpty(data.roomId))
            {
                roomStatus = data?.error ?? "开房失败";
            }
            else
            {
                roomBase = RoomUrl;
                roomId = data.roomId;
                roomToken = data.token;
                roomSecret = data.memberSecret;
                roomTitle = createRoomName;
                inRoom = true;
                groupText = "";
                lastRoomAt = 0;
                roomStatus = "房间：" + data.invite;
                nextPoll = 0f;
            }
        }
        busy = false;
    }

    static bool ParseInvite(string raw, out string host, out string port, out string id, out string roomToken)
    {
        host = port = id = roomToken = "";
        var m = Regex.Match(raw ?? "", @"^([^:#\s]+):(\d+)#([^#\s]+)#([^#\s]+)");
        if (!m.Success) return false;
        host = m.Groups[1].Value;
        port = m.Groups[2].Value;
        id = m.Groups[3].Value;
        roomToken = m.Groups[4].Value;
        return true;
    }

    IEnumerator JoinRoom()
    {
        if (busy) yield break;
        if (!ParseInvite(inviteInput, out var host, out var port, out var id, out var secretToken))
        {
            roomStatus = "邀请码格式不对";
            yield break;
        }
        busy = true;
        roomStatus = "正在加入…";
        var body = JsonUtility.ToJson(new RoomJoinReq
        {
            roomId = id,
            token = secretToken,
            name = string.IsNullOrWhiteSpace(memberName) ? "我" : memberName,
            clientId = roomClientId,
            memberSecret = ""
        });
        using var req = new UnityWebRequest($"http://{host}:{port}/api/room/join", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            roomStatus = "加入失败";
        }
        else
        {
            var data = JsonUtility.FromJson<RoomJoinResp>(req.downloadHandler.text);
            if (data == null || string.IsNullOrEmpty(data.memberSecret))
            {
                roomStatus = data?.error ?? "加入失败";
            }
            else
            {
                roomBase = $"http://{host}:{port}";
                roomId = id;
                roomToken = secretToken;
                roomSecret = data.memberSecret;
                roomTitle = data.name ?? "房间";
                inRoom = true;
                groupText = "";
                lastRoomAt = 0;
                roomStatus = "已加入";
                nextPoll = 0f;
            }
        }
        busy = false;
    }

    IEnumerator PollRoom()
    {
        if (!inRoom) yield break;
        var url = $"{roomBase}/api/room/state?roomId={UnityWebRequest.EscapeURL(roomId)}&token={UnityWebRequest.EscapeURL(roomToken)}&clientId={UnityWebRequest.EscapeURL(roomClientId)}&memberSecret={UnityWebRequest.EscapeURL(roomSecret)}&since={lastRoomAt}";
        using var req = UnityWebRequest.Get(url);
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            roomStatus = "房间连接断开";
            yield break;
        }
        var data = JsonUtility.FromJson<RoomStateResp>(req.downloadHandler.text);
        if (data == null) { roomStatus = "房间状态无效"; yield break; }
        roomStatus = "已连接";
        if (!string.IsNullOrEmpty(data.room?.name)) roomTitle = data.room.name;
        if (data.messages != null)
        {
            foreach (var message in data.messages)
            {
                if (message == null) continue;
                AppendGroup(message);
                lastRoomAt = Math.Max(lastRoomAt, message.at);
            }
        }
    }

    IEnumerator SendGroup()
    {
        if (busy || !inRoom) yield break;
        var text = (guiInput ?? "").Trim();
        if (string.IsNullOrEmpty(text)) yield break;
        guiInput = "";
        busy = true;
        var localAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        AppendGroup(new GroupMessage
        {
            id = "local-" + localAt,
            clientId = roomClientId,
            name = memberName,
            text = text,
            at = localAt
        });
        lastRoomAt = Math.Max(lastRoomAt, localAt);
        scroll = new Vector2(0, float.MaxValue);
        var body = JsonUtility.ToJson(new RoomSendReq
        {
            roomId = roomId, token = roomToken, clientId = roomClientId,
            memberSecret = roomSecret, text = text, media = new object[0]
        });
        using var req = new UnityWebRequest(roomBase + "/api/room/send", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            roomStatus = "发送失败";
        }
        else
        {
            roomStatus = "已发送";
        }
        busy = false;
        nextPoll = 0f;
    }

    IEnumerator StopServices()
    {
        busy = true;
        state = "正在关闭全部服务…";
        using var req = new UnityWebRequest(BaseUrl + "/api/services/stop", "POST");
        req.downloadHandler = new DownloadHandlerBuffer();
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        state = "已请求关闭全部服务";
        busy = false;
    }

    IEnumerator LoadConfig()
    {
        if (configBusy) yield break;
        configBusy = true;
        configStatus = "读取中…";
        using var req = Request("/api/config");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            configStatus = "读取失败";
        }
        else
        {
            try
            {
                var data = JsonUtility.FromJson<Cfg>(req.downloadHandler.text);
                if (data != null)
                {
                    cfgMode = string.IsNullOrEmpty(data.mode) ? "live" : data.mode;
                    cfgGroups = string.Join("\n", data.allow?.groups ?? Array.Empty<string>());
                    cfgPrivate = string.Join("\n", data.allow?.@private ?? Array.Empty<string>());
                    cfgPrivateOnly = data.character != null && data.character.privateOnly;
                    cfgTaskAuto = data.character != null && data.character.taskAutoRun;
                    cfgCooldown = data.character != null ? data.character.groupCooldownMs.ToString() : "60000";
                    cfgTaskAck = data.character?.taskAck ?? "";
                    cfgVision = data.vision != null && data.vision.enabled;
                    cfgVisionProviders = data.vision?.providers ?? Array.Empty<VisionProvider>();
                    if (cfgVisionProviders.Length > 0 && !string.IsNullOrEmpty(cfgVisionProviders[0].model))
                        cfgVisionModel = cfgVisionProviders[0].model;
                    cfgTts = data.tts != null && data.tts.enabled;
                    cfgTtsVoice = string.IsNullOrEmpty(data.tts?.voice) ? "zh-CN-XiaoyiNeural" : data.tts.voice;
                    cfgKnowledge = data.knowledge != null && data.knowledge.enabled;
                    cfgAutonomy = data.autonomy != null && data.autonomy.enabled;
                    cfgBilibili = data.bilibili != null && data.bilibili.enabled;
                    cfgEditor = data.story != null && data.story.editor;
                    cfgAgency = data.story != null && data.story.agency;
                    cfgActiveModel = data.models?.active ?? "";
                    cfgEffort = string.IsNullOrEmpty(data.models?.effort) ? "high" : data.models.effort;
                    cfgSearchProvider = string.IsNullOrEmpty(data.webSearch?.provider) ? "auto" : data.webSearch.provider;
                    cfgModels = data.models?.text ?? Array.Empty<ModelOption>();
                    configLoaded = true;
                    configStatus = "已读取";
                }
            }
            catch { configStatus = "配置格式错误"; }
        }
        configBusy = false;
    }

    IEnumerator SaveConfig()
    {
        if (configBusy) yield break;
        configBusy = true;
        configStatus = "保存中…";
        long.TryParse(cfgCooldown, out var cooldown);
        var body = new Cfg
        {
            mode = string.IsNullOrWhiteSpace(cfgMode) ? "live" : cfgMode,
            allow = new CfgAllow
            {
                groups = cfgGroups.Split(new[] { '\n', '\r', ',', '，' }, StringSplitOptions.RemoveEmptyEntries),
                @private = cfgPrivate.Split(new[] { '\n', '\r', ',', '，' }, StringSplitOptions.RemoveEmptyEntries)
            },
            character = new CfgCharacter
            {
                privateOnly = cfgPrivateOnly,
                taskAutoRun = cfgTaskAuto,
                groupCooldownMs = cooldown,
                taskAck = cfgTaskAck
            },
            vision = new CfgVision { enabled = cfgVision, providers = new[] { new VisionProvider { model = cfgVisionModel } } },
            tts = new CfgTts { enabled = cfgTts, voice = cfgTtsVoice },
            knowledge = new CfgToggle { enabled = cfgKnowledge },
            autonomy = new CfgToggle { enabled = cfgAutonomy },
            bilibili = new CfgToggle { enabled = cfgBilibili },
            story = new CfgStory { editor = cfgEditor, agency = cfgAgency },
            models = new CfgModels { active = cfgActiveModel, effort = cfgEffort },
            webSearch = new CfgWebSearch { provider = cfgSearchProvider }
        };
        using var req = new UnityWebRequest(BaseUrl + "/api/config", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(JsonUtility.ToJson(body)));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        configStatus = req.result == UnityWebRequest.Result.Success ? "已保存，重启后生效" : "保存失败";
        configBusy = false;
    }

    IEnumerator SetActiveModel(string id)
    {
        configStatus = "切换模型…";
        var body = JsonUtility.ToJson(new CfgModelPatch { models = new CfgActiveModel { active = id } });
        using var req = new UnityWebRequest(BaseUrl + "/api/config", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result == UnityWebRequest.Result.Success)
        {
            cfgActiveModel = id;
            configStatus = "模型已切换，重启核心生效";
        }
        else configStatus = "模型切换失败";
    }

    IEnumerator SetEffort(string effort)
    {
        configStatus = "切换思考强度…";
        var body = JsonUtility.ToJson(new CfgEffortPatch { models = new CfgEffortInner { effort = effort } });
        using var req = new UnityWebRequest(BaseUrl + "/api/config", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result == UnityWebRequest.Result.Success)
        {
            cfgEffort = effort;
            configStatus = "思考强度已切换，重启核心生效";
        }
        else configStatus = "思考强度切换失败";
    }

    IEnumerator SetTtsVoice(string voice)
    {
        configStatus = "切换音色…";
        var body = JsonUtility.ToJson(new CfgVoicePatch { tts = new CfgVoiceInner { voice = voice } });
        using var req = new UnityWebRequest(BaseUrl + "/api/config", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result == UnityWebRequest.Result.Success)
        {
            cfgTtsVoice = voice;
            configStatus = "音色已切换，重启核心生效";
        }
        else configStatus = "音色切换失败";
    }

    IEnumerator SetVisionModel(string model)
    {
        configStatus = "切换视觉模型…";
        var body = JsonUtility.ToJson(new CfgVisionPatch { vision = new CfgVisionInner { model = model } });
        using var req = new UnityWebRequest(BaseUrl + "/api/config", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result == UnityWebRequest.Result.Success)
        {
            cfgVisionModel = model;
            configStatus = "视觉模型已切换，重启核心生效";
        }
        else configStatus = "视觉模型切换失败";
    }

    IEnumerator SetSearchProvider(string provider)
    {
        configStatus = "切换搜索来源…";
        var body = JsonUtility.ToJson(new CfgSearchPatch { webSearch = new CfgSearchInner { provider = provider } });
        using var req = new UnityWebRequest(BaseUrl + "/api/config", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result == UnityWebRequest.Result.Success)
        {
            cfgSearchProvider = provider;
            configStatus = "搜索来源已切换，重启核心生效";
        }
        else configStatus = "搜索来源切换失败";
    }

    static void BlendCircle(Color32[] px, int w, int h, int cx, int cy, int radius, Color32 color)
    {
        var r2 = radius * radius;
        for (var y = Mathf.Max(0, cy - radius); y <= Mathf.Min(h - 1, cy + radius); y++)
        for (var x = Mathf.Max(0, cx - radius); x <= Mathf.Min(w - 1, cx + radius); x++)
        {
            var dx = x - cx;
            var dy = y - cy;
            var d2 = dx * dx + dy * dy;
            if (d2 > r2) continue;
            var a = (1f - Mathf.Sqrt(d2) / radius) * (color.a / 255f);
            var i = y * w + x;
            var src = px[i];
            px[i] = new Color32(
                (byte)Mathf.Clamp(src.r + (color.r - src.r) * a, 0, 255),
                (byte)Mathf.Clamp(src.g + (color.g - src.g) * a, 0, 255),
                (byte)Mathf.Clamp(src.b + (color.b - src.b) * a, 0, 255),
                255);
        }
    }

    void BuildTideBackground()
    {
        var w = Mathf.Max(2, Screen.width);
        var h = Mathf.Max(2, Screen.height);
        var px = new Color32[w * h];
        var top = new Color(0.77f, 0.9f, 0.96f);
        var bottom = new Color(0.38f, 0.62f, 0.78f);
        for (var y = 0; y < h; y++)
        {
            var t = y / (float)(h - 1);
            var baseColor = Color.Lerp(bottom, top, t);
            for (var x = 0; x < w; x++)
            {
                var dx = (x / (float)w - 0.22f);
                var dy = (y / (float)h - 0.18f);
                var glow = Mathf.Clamp01(1f - Mathf.Sqrt(dx * dx + dy * dy) * 1.8f) * 0.18f;
                px[y * w + x] = Color.Lerp(baseColor, new Color(1f, 0.98f, 0.9f), glow);
            }
        }

        for (var i = 0; i < 34; i++)
        {
            var cx = (i * 197 + 83) % w;
            var cy = (int)((i * 353 + 170) % (h * 0.9f)) + 20;
            var radius = 6 + (i * 17) % 34;
            var alpha = (byte)(26 + (i * 13) % 36);
            BlendCircle(px, w, h, cx, cy, radius, new Color32(245, 252, 255, alpha));
        }

        for (var x = 0; x < w; x++)
        {
            var y = (int)(h - 52 + Mathf.Sin(x * 0.018f) * 9f + Mathf.Sin(x * 0.007f + 1.2f) * 15f);
            for (var k = 0; k < 3; k++)
            {
                var yy = y + k;
                if (yy >= 0 && yy < h) px[yy * w + x] = new Color32(238, 250, 255, 80);
            }
        }

        bgTex = new Texture2D(w, h, TextureFormat.RGBA32, false);
        bgTex.SetPixels32(px);
        bgTex.Apply();
    }

    IEnumerator LoadStoryList()
    {
        storyStatus = "读取故事列表…";
        using var req = Request("/api/story/list");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            storyStatus = "故事列表读取失败";
            yield break;
        }
        var data = JsonUtility.FromJson<StoryListResp>(req.downloadHandler.text);
        uiStoryKeys = data?.chats ?? Array.Empty<string>();
        uiStoryItems = data?.items ?? Array.Empty<StoryChatItem>();
        storyStatus = "共 " + uiStoryKeys.Length + " 条故事";
        storyTimesReady = false;   // 列表刷新后，旧的更新时间作废，等下一次补齐
    }

    // —— 故事列表的「更新时间」补读 ——
    // /api/story/list 只给 chats 数组（没有 items），拿不到每条的时间；
    // 这里逐条只读取 /api/story 里的 updatedAt，纯读，不改任何既有逻辑。
    Dictionary<string, long> storyTimes = new Dictionary<string, long>();
    bool storyTimesReady;
    bool storyTimesLoading;

    public long UiStoryTime(string key)
    {
        if (string.IsNullOrEmpty(key)) return 0;
        long v;
        return storyTimes.TryGetValue(key, out v) ? v : 0;
    }

    public bool UiStoryTimesReady => storyTimesReady;

    public void UiLoadStoryTimes()
    {
        if (storyTimesLoading || storyTimesReady) return;
        StartCoroutine(LoadStoryTimes());
    }

    IEnumerator LoadStoryTimes()
    {
        storyTimesLoading = true;
        storyTimes.Clear();
        var keys = uiStoryKeys;
        for (int i = 0; i < (keys == null ? 0 : keys.Length); i++)
        {
            var key = keys[i];
            if (string.IsNullOrEmpty(key)) continue;
            using var req = Request("/api/story?key=" + UnityWebRequest.EscapeURL(key));
            yield return req.SendWebRequest();
            if (req.result != UnityWebRequest.Result.Success) continue;
            // 注意：这个接口的 updatedAt 是 ISO 字符串（不是毫秒数），
            // StoryData.updatedAt(long) 反序列化会得到 0，所以这里单独解析。
            var stamp = ParseStamp(req.downloadHandler.text);
            if (stamp > 0) storyTimes[key] = stamp;
        }
        storyTimesLoading = false;
        storyTimesReady = true;
    }

    static long ParseStamp(string json)
    {
        if (string.IsNullOrEmpty(json)) return 0;
        var quoted = Regex.Match(json, "\"updatedAt\"\\s*:\\s*\"([^\"]+)\"");
        if (quoted.Success)
        {
            DateTimeOffset dto;
            if (DateTimeOffset.TryParse(quoted.Groups[1].Value,
                    System.Globalization.CultureInfo.InvariantCulture,
                    System.Globalization.DateTimeStyles.None, out dto))
                return dto.ToUnixTimeMilliseconds();
        }
        var raw = Regex.Match(json, "\"updatedAt\"\\s*:\\s*(\\d{6,})");
        if (raw.Success)
        {
            long v = 0;
            if (long.TryParse(raw.Groups[1].Value, out v)) return v;
        }
        return 0;
    }

    IEnumerator LoadStory(string key)
    {
        if (string.IsNullOrEmpty(key)) yield break;
        storyStatus = "读取故事…";
        using var req = Request("/api/story?key=" + UnityWebRequest.EscapeURL(key));
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            storyStatus = "故事读取失败";
            yield break;
        }
        uiStory = JsonUtility.FromJson<StoryData>(req.downloadHandler.text);
        storyStatus = "故事已读取";
    }

    IEnumerator LoadCapabilities()
    {
        using var req = Request("/api/capabilities");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            serviceStatus = "服务状态读取失败";
            yield break;
        }
        uiCapabilities = JsonUtility.FromJson<Capabilities>(req.downloadHandler.text);
        serviceStatus = "服务状态已读取";
    }

    IEnumerator ServicePost(string path, string label)
    {
        serviceStatus = label;
        using var req = new UnityWebRequest(BaseUrl + path, "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes("{}"));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        serviceStatus = req.result == UnityWebRequest.Result.Success ? "操作已提交" : "操作失败";
        yield return new WaitForSeconds(1.5f);
        yield return LoadCapabilities();
    }

    IEnumerator LoadDiscover()
    {
        discoverStatus = "读取发现…";
        using var req = Request("/api/autonomy/status");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            discoverStatus = "发现读取失败";
            yield break;
        }
        uiAutonomy = JsonUtility.FromJson<AutonomyData>(req.downloadHandler.text);
        discoverStatus = "发现已读取";
    }

    IEnumerator TickDiscover()
    {
        discoverStatus = "正在发现…";
        using var req = new UnityWebRequest(BaseUrl + "/api/autonomy/tick", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes("{}"));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        discoverStatus = req.result == UnityWebRequest.Result.Success ? "发现完成" : "发现失败";
        yield return LoadDiscover();
    }

    IEnumerator InnerRefreshLoop()
    {
        while (true)
        {
            yield return new WaitForSecondsRealtime(35f);
            // The app can be opened before the core is ready. Keep retrying the
            // config so the model picker does not stay on a local default.
            if (!configLoaded && !configBusy) yield return LoadConfig();
            yield return LoadMind();
            yield return LoadSelfModel();
            yield return LoadSocial();
            yield return LoadAvatarState();
        }
    }

    IEnumerator LoadAvatarState()
    {
        using var req = Request("/api/avatar-state");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success) yield break;
        try
        {
            var state = JsonUtility.FromJson<AvatarStateData>(req.downloadHandler.text);
            if (state != null && !string.IsNullOrEmpty(state.emotion)) uiAvatarState = state;
        }
        catch { }
    }

    IEnumerator LoadMind()
    {
        mindStatus = "读取内心…";
        using var req = Request("/api/mind");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            mindStatus = "内心读取失败";
            yield break;
        }
        uiMind = JsonUtility.FromJson<MindData>(req.downloadHandler.text);
        mindStatus = "内心已读取";
    }

    IEnumerator RunDaydream()
    {
        mindStatus = "白日梦中…";
        using var req = new UnityWebRequest(BaseUrl + "/api/mind/daydream", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes("{}"));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        mindStatus = req.result == UnityWebRequest.Result.Success ? "白日梦完成" : "白日梦失败";
        yield return LoadMind();
    }

    IEnumerator LoadMeta()
    {
        metaStatus = "读取复盘…";
        using var req = Request("/api/metacognition");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            metaStatus = "复盘读取失败";
            yield break;
        }
        uiMeta = JsonUtility.FromJson<MetaResp>(req.downloadHandler.text);
        metaStatus = "复盘已读取";
    }

    IEnumerator ReflectNow()
    {
        metaStatus = "她在想…";
        using var req = new UnityWebRequest(BaseUrl + "/api/metacognition/reflect", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes("{}"));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        metaStatus = req.result == UnityWebRequest.Result.Success ? "想完了" : "复盘失败";
        yield return LoadMeta();
    }

    [Serializable] class MetaRevertReq { public string id; }
    IEnumerator RevertMeta(string id)
    {
        metaStatus = "回滚中…";
        var body = JsonUtility.ToJson(new MetaRevertReq { id = id });
        using var req = new UnityWebRequest(BaseUrl + "/api/metacognition/revert", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        metaStatus = req.result == UnityWebRequest.Result.Success ? "已回滚" : "回滚失败";
        yield return LoadMeta();
    }

    IEnumerator LoadSelfModel()
    {
        selfModelStatus = "读取自我模型…";
        using var req = Request("/api/self-model");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            selfModelStatus = "自我模型读取失败";
            yield break;
        }
        try
        {
            uiSelfModel = JsonUtility.FromJson<SelfModelResp>(req.downloadHandler.text);
            selfModelStatus = "已读取";
        }
        catch { selfModelStatus = "自我模型格式错误"; }
    }

    [Serializable] class SelfConcernReq { public string action; public string id; }
    IEnumerator ResolveSelfConcern(string id)
    {
        selfModelStatus = "放下这件事…";
        var body = JsonUtility.ToJson(new SelfConcernReq { action = "resolve", id = id });
        using var req = new UnityWebRequest(BaseUrl + "/api/self-model/concern", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        selfModelStatus = req.result == UnityWebRequest.Result.Success ? "已放下" : "操作失败";
        yield return LoadSelfModel();
    }

    IEnumerator LoadSocial()
    {
        socialStatus = "读取关系…";
        using var req = Request("/api/social");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            socialStatus = "关系读取失败";
            yield break;
        }
        var data = JsonUtility.FromJson<SocialResp>(req.downloadHandler.text);
        uiSocial = data?.people ?? Array.Empty<SocialPerson>();
        socialStatus = "关系已读取";
    }

    IEnumerator LoadMemory()
    {
        memoryStatus = "读取记忆…";
        using var req = Request("/api/memory/contacts");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            memoryStatus = "记忆读取失败";
            yield break;
        }
        var data = JsonUtility.FromJson<MemoryResp>(req.downloadHandler.text);
        uiContacts = data?.contacts ?? Array.Empty<MemoryContact>();
        memoryStatus = "记忆已读取";
    }

    IEnumerator ForgetMemory(string id, string text)
    {
        memoryStatus = "正在忘记…";
        var body = JsonUtility.ToJson(new MemoryForgetReq { id = id, text = text });
        using var req = new UnityWebRequest(BaseUrl + "/api/memory/forget", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        memoryStatus = req.result == UnityWebRequest.Result.Success ? "已忘记" : "忘记失败";
        yield return LoadMemory();
    }

    IEnumerator SendFacePresence(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) yield break;
        var body = JsonUtility.ToJson(new FacePresenceReq { text = text });
        using var req = new UnityWebRequest(BaseUrl + "/api/presence/face", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
    }

    IEnumerator VideoComment(string face, Action<string> onText)
    {
        var body = JsonUtility.ToJson(new VideoCommentReq { face = face });
        using var req = new UnityWebRequest(BaseUrl + "/api/video/comment", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        req.timeout = 20;
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success) yield break;
        var data = JsonUtility.FromJson<VideoCommentResp>(req.downloadHandler.text);
        var text = data?.text;
        if (!string.IsNullOrWhiteSpace(text)) onText?.Invoke(text);
    }

    IEnumerator Speak(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) yield break;
        Debug.Log("WHALE_TTS_SPEAK " + text);
        state = "正在生成语音…";
        var body = JsonUtility.ToJson(new TtsReq { text = text });
        using var req = new UnityWebRequest(BaseUrl + "/api/tts/synthesize", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            Debug.Log("WHALE_TTS_SYNTH_FAIL " + req.responseCode + " " + req.error + " body=" + (req.downloadHandler?.text ?? ""));
            state = "语音生成失败";
            yield break;
        }
        var data = JsonUtility.FromJson<TtsResp>(req.downloadHandler.text);
        if (data?.item != null)
        {
            yield return PlayVoice(data.item.url);
            state = "语音已播放";
        }
        else
        {
            Debug.Log("WHALE_TTS_NO_ITEM");
            state = "语音为空";
        }
    }

    IEnumerator PlayVoice(string url)
    {
        if (string.IsNullOrEmpty(url) || voiceSource == null) yield break;
        Debug.Log("WHALE_TTS_START " + url);
        using var req = UnityWebRequestMultimedia.GetAudioClip(BaseUrl + url, AudioType.MPEG);
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            Debug.Log("WHALE_TTS_FAIL " + req.error);
            yield break;
        }
        var clip = DownloadHandlerAudioClip.GetContent(req);
        if (clip == null) yield break;
        Debug.Log("WHALE_TTS_PLAY " + clip.length.ToString("0.00") + "s " + url);
        voiceSource.Stop();
        voiceSource.clip = clip;
        voiceSource.Play();
    }

    IEnumerator LoadCharacter()
    {
        characterStatus = "读取角色卡…";
        using var req = Request("/api/character");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            characterStatus = "读取失败";
            yield break;
        }
        var data = JsonUtility.FromJson<CharacterResp>(req.downloadHandler.text);
        uiCharacter = data?.card;
        if (uiCharacter != null && string.IsNullOrWhiteSpace(uiCharacter.avatarImage))
        {
            var bundled = WhaleModelLibrary.FindDefaultModel();
            if (!string.IsNullOrEmpty(bundled))
            {
                uiCharacter.avatarImage = bundled;
                var autoCredit = WhaleModelLibrary.ReadCredit(bundled);
                if (!string.IsNullOrWhiteSpace(autoCredit)) uiCharacter.avatarCredit = autoCredit;
                Debug.Log("WHALE_MODEL_AUTO " + bundled);
            }
        }
        characterStatus = uiCharacter != null ? "角色卡已读取" : "角色卡为空";
        Debug.Log("WHALE_CHARACTER card=" + (uiCharacter != null) + " avatar=" + (uiCharacter?.avatarImage ?? ""));
    }

    IEnumerator SaveCharacter(CharacterCard card)
    {
        if (card == null)
        {
            characterStatus = "角色卡为空";
            yield break;
        }
        characterStatus = "保存角色卡…";
        var body = JsonUtility.ToJson(new CharacterSaveReq { card = card });
        using var req = new UnityWebRequest(BaseUrl + "/api/character", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            characterStatus = "保存失败：" + req.error;
            yield break;
        }
        var data = JsonUtility.FromJson<CharacterResp>(req.downloadHandler.text);
        if (data?.card != null) uiCharacter = data.card;
        characterStatus = "角色卡已保存";
    }

    IEnumerator LoadMedia(string kind)
    {
        mediaKind = kind;
        mediaPicker = true;
        mediaStatus = "加载中…";
        using var req = Request($"/api/media/list?scope=user&kind={UnityWebRequest.EscapeURL(kind)}");
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            mediaStatus = "媒体列表失败";
            yield break;
        }
        var data = JsonUtility.FromJson<MediaListResp>(req.downloadHandler.text);
        mediaItems = data?.items ?? Array.Empty<MediaItem>();
        mediaStatus = mediaItems.Length > 0 ? "" : "没有可用的" + (kind == "sticker" ? "表情" : "图片");
        for (var i = 0; i < Mathf.Min(mediaItems.Length, 24); i++)
            StartCoroutine(LoadThumb(mediaItems[i]));
    }

    IEnumerator LoadThumb(MediaItem item)
    {
        if (item == null || string.IsNullOrEmpty(item.url) || mediaTextures.ContainsKey(item.url)) yield break;
        using var req = UnityWebRequestTexture.GetTexture(BaseUrl + item.url, true);
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result == UnityWebRequest.Result.Success)
        {
            var tex = DownloadHandlerTexture.GetContent(req);
            if (tex != null)
            {
                mediaTextures[item.url] = tex;
                while (mediaTextures.Count > 32)
                {
                    string oldest = null;
                    foreach (var key in mediaTextures.Keys) { oldest = key; break; }
                    if (string.IsNullOrEmpty(oldest)) break;
                    Destroy(mediaTextures[oldest]);
                    mediaTextures.Remove(oldest);
                }
            }
        }
    }

    void SendAttachment(string kind, string url)
    {
        mediaPicker = false;
        pendingKind = kind;
        pendingUrl = url;
        StartCoroutine(SendPrivate());
    }

    void StartVoiceInput()
    {
        if (Microphone.devices == null || Microphone.devices.Length == 0)
        {
            state = "没有找到麦克风";
            return;
        }
        if (recordingVoice) return;
        micDevice = Microphone.devices[0];
        try
        {
            micClip = Microphone.Start(micDevice, false, 15, 16000);
            recordingVoice = true;
            state = "录音中…再点一次发送";
            Debug.Log("WHALE_MIC_START " + micDevice);
        }
        catch (Exception error)
        {
            state = "录音失败：" + error.Message;
            Debug.Log("WHALE_MIC_FAIL " + error.Message);
        }
    }

    void StopVoiceInput()
    {
        if (!recordingVoice) return;
        recordingVoice = false;
        var clip = micClip;
        micClip = null;
        try { Microphone.End(micDevice); } catch { }
        if (clip == null || clip.samples <= 0)
        {
            state = "录音为空";
            return;
        }
        state = "正在识别语音…";
        Debug.Log("WHALE_MIC_STOP samples=" + clip.samples + " hz=" + clip.frequency);
        StartCoroutine(UploadVoice(clip));
    }

    IEnumerator UploadVoice(AudioClip clip)
    {
        var samples = new float[clip.samples * clip.channels];
        clip.GetData(samples, 0);
        var wav = EncodeWav(samples, clip.frequency, clip.channels);
        var body = JsonUtility.ToJson(new VoiceUploadReq
        {
            kind = "voice",
            data = Convert.ToBase64String(wav),
            mime = "audio/wav",
            name = "voice.wav"
        });
        using var req = new UnityWebRequest(BaseUrl + "/api/local/upload", "POST");
        req.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(body));
        req.downloadHandler = new DownloadHandlerBuffer();
        req.SetRequestHeader("content-type", "application/json");
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success)
        {
            state = "语音上传失败";
            Debug.Log("WHALE_MIC_UPLOAD_FAIL " + req.error + " " + (req.downloadHandler?.text ?? ""));
            yield break;
        }
        var data = JsonUtility.FromJson<VoiceUploadResp>(req.downloadHandler.text);
        if (data?.item == null || string.IsNullOrEmpty(data.item.url))
        {
            state = "语音上传失败";
            yield break;
        }
        if (busy)
        {
            state = "上一条还没回，语音先留着";
            yield break;
        }
        pendingKind = "voice";
        pendingUrl = data.item.url;
        state = "语音已上传";
        StartCoroutine(SendPrivate());
    }

    static byte[] EncodeWav(float[] samples, int sampleRate, int channels)
    {
        var count = samples != null ? samples.Length : 0;
        var bytes = new byte[44 + count * 2];
        using (var stream = new MemoryStream(bytes))
        using (var writer = new BinaryWriter(stream))
        {
            writer.Write(Encoding.ASCII.GetBytes("RIFF"));
            writer.Write(36 + count * 2);
            writer.Write(Encoding.ASCII.GetBytes("WAVE"));
            writer.Write(Encoding.ASCII.GetBytes("fmt "));
            writer.Write(16);
            writer.Write((short)1);
            writer.Write((short)Mathf.Max(1, channels));
            writer.Write(sampleRate);
            writer.Write(sampleRate * Mathf.Max(1, channels) * 2);
            writer.Write((short)(Mathf.Max(1, channels) * 2));
            writer.Write((short)16);
            writer.Write(Encoding.ASCII.GetBytes("data"));
            writer.Write(count * 2);
            for (var i = 0; i < count; i++) writer.Write((short)(Mathf.Clamp(samples[i], -1f, 1f) * 32767f));
        }
        return bytes;
    }

    void AttachImage(ChatEntry owner, string url)
    {
        var target = owner;
        if (target == null && chatEntries.Count > 0) target = chatEntries[chatEntries.Count - 1];
        if (target == null) return;
        var images = target.images ?? Array.Empty<string>();
        if (Array.IndexOf(images, url) >= 0) return;
        var next = new string[images.Length + 1];
        Array.Copy(images, next, images.Length);
        next[next.Length - 1] = url;
        target.images = next;
        chatVersion++;
    }

    IEnumerator LoadPreview(string url, ChatEntry owner = null)
    {
        if (string.IsNullOrEmpty(url)) yield break;
        if (chatTextures.TryGetValue(url, out var cached))
        {
            AttachImage(owner, url);
            yield break;
        }
        var full = url.StartsWith("http") ? url : BaseUrl + url;
        using var req = UnityWebRequestTexture.GetTexture(full);
        if (!string.IsNullOrEmpty(token)) req.SetRequestHeader("x-panel-token", token);
        yield return req.SendWebRequest();
        if (req.result != UnityWebRequest.Result.Success) yield break;
        var tex = DownloadHandlerTexture.GetContent(req);
        if (tex == null) yield break;
        chatImageUrls.Add(url);
        chatTextures[url] = tex;
        AttachImage(owner, url);
        chatImages.Add(tex);
        while (chatImages.Count > 12)
        {
            var old = chatImages[0];
            chatImages.RemoveAt(0);
            if (old != null) Destroy(old);
        }
        if (previewTexture != null) Destroy(previewTexture);
        previewTexture = tex;
    }

    IEnumerator CaptureScreen()
    {
        if (screenBusy) yield break;
        screenBusy = true;
        state = "正在截图…";
        using (var enable = new UnityWebRequest(BaseUrl + "/api/screen", "POST"))
        {
            enable.uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes("{\"enabled\":true,\"continuous\":false}"));
            enable.downloadHandler = new DownloadHandlerBuffer();
            enable.SetRequestHeader("content-type", "application/json");
            if (!string.IsNullOrEmpty(token)) enable.SetRequestHeader("x-panel-token", token);
            yield return enable.SendWebRequest();
        }
        var hwnd = FindWindow(null, "WhaleGirl");
        if (hwnd != IntPtr.Zero)
        {
            ShowWindow(hwnd, 6);
            yield return new WaitForSeconds(0.45f);
        }
        using (var capture = new UnityWebRequest(BaseUrl + "/api/screen/capture", "POST"))
        {
            capture.downloadHandler = new DownloadHandlerBuffer();
            if (!string.IsNullOrEmpty(token)) capture.SetRequestHeader("x-panel-token", token);
            yield return capture.SendWebRequest();
            if (capture.result != UnityWebRequest.Result.Success)
            {
                state = "截图失败：" + capture.error;
            }
            else
            {
                var data = JsonUtility.FromJson<ScreenCaptureResp>(capture.downloadHandler.text);
                if (data?.item != null)
                {
                    state = "屏幕已截取";
                    SendAttachment("image", data.item.url);
                }
                else state = "截图失败";
            }
        }
        if (hwnd != IntPtr.Zero)
        {
            ShowWindow(hwnd, 4); // SW_SHOWNOACTIVATE: don't steal focus after capture
        }
        screenBusy = false;
    }

    void EnsureStyles()
    {
        if (labelStyle != null) return;
        if (uiFont == null) uiFont = Font.CreateDynamicFontFromOSFont("Microsoft YaHei", 17);
        if (uiFont == null) uiFont = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");

        if (bgTex == null || bgTex.width != Screen.width || bgTex.height != Screen.height)
            BuildTideBackground();

        titleStyle = new GUIStyle(GUI.skin.label)
        {
            font = uiFont, fontSize = 25, fontStyle = FontStyle.Bold,
            normal = { textColor = new Color(0.1f, 0.16f, 0.28f) }
        };
        labelStyle = new GUIStyle(GUI.skin.label)
        {
            font = uiFont, fontSize = 16, wordWrap = true, richText = true,
            normal = { textColor = new Color(0.14f, 0.2f, 0.32f) },
            padding = new RectOffset(4, 4, 2, 2)
        };
        headerTitleStyle = new GUIStyle(titleStyle)
        {
            fontSize = 24,
            normal = { textColor = new Color(0.97f, 0.94f, 0.86f) }
        };
        headerSubStyle = new GUIStyle(GUI.skin.label)
        {
            font = uiFont, fontSize = 12,
            normal = { textColor = new Color(0.66f, 0.76f, 0.92f) }
        };
        smallStyle = new GUIStyle(GUI.skin.label)
        {
            font = uiFont, fontSize = 13,
            normal = { textColor = new Color(0.32f, 0.38f, 0.5f) }
        };
        inputStyle = new GUIStyle(GUI.skin.textField)
        {
            font = uiFont, fontSize = 16,
            normal = { textColor = new Color(0.12f, 0.18f, 0.3f), background = MakeTex(new Color(0.95f, 0.96f, 0.98f, 1f)) },
            focused = { textColor = new Color(0.08f, 0.12f, 0.22f), background = MakeTex(Color.white) },
            padding = new RectOffset(12, 12, 8, 8)
        };
        buttonStyle = new GUIStyle(GUI.skin.button)
        {
            font = uiFont, fontSize = 16, fontStyle = FontStyle.Bold,
            normal = { textColor = Color.white, background = MakeTex(new Color(0.2f, 0.34f, 0.58f, 1f)) },
            hover = { textColor = Color.white, background = MakeTex(new Color(0.27f, 0.44f, 0.72f, 1f)) },
            active = { textColor = Color.white, background = MakeTex(new Color(0.16f, 0.28f, 0.5f, 1f)) }
        };
        bubbleLeftStyle = new GUIStyle(GUI.skin.box)
        {
            border = new RectOffset(10, 10, 10, 10),
            padding = new RectOffset(12, 12, 8, 8),
            normal = { background = MakeRoundedTex(new Color(0.91f, 0.95f, 0.98f, 0.98f)) }
        };
        bubbleRightStyle = new GUIStyle(bubbleLeftStyle)
        {
            normal = { background = MakeRoundedTex(new Color(0.84f, 0.9f, 0.85f, 0.98f)) }
        };
        tabStyle = new GUIStyle(buttonStyle) { fontSize = 14 };
        tabooStyle = new GUIStyle(tabStyle) { normal = { background = MakeTex(new Color(0.86f, 0.9f, 0.96f, 1f)), textColor = new Color(0.25f, 0.36f, 0.55f) } };
    }

    static Texture2D MakeRoundedTex(Color color, int size = 32, int radius = 10)
    {
        var tex = new Texture2D(size, size, TextureFormat.RGBA32, false);
        for (var y = 0; y < size; y++)
        for (var x = 0; x < size; x++)
        {
            var dx = 0;
            var dy = 0;
            if (x < radius) dx = radius - x;
            if (x >= size - radius) dx = x - (size - radius - 1);
            if (y < radius) dy = radius - y;
            if (y >= size - radius) dy = y - (size - radius - 1);
            var d = Mathf.Sqrt(dx * dx + dy * dy);
            var a = d <= radius ? 1f : Mathf.Clamp01(1f - (d - radius));
            tex.SetPixel(x, y, new Color(color.r, color.g, color.b, color.a * a));
        }
        tex.Apply();
        return tex;
    }

    static Texture2D MakeTex(Color color)
    {
        var tex = new Texture2D(1, 1);
        tex.SetPixel(0, 0, color);
        tex.Apply();
        return tex;
    }

    static void DrawRect(Rect r, Color color)
    {
        var old = GUI.color;
        GUI.color = color;
        GUI.DrawTexture(r, Texture2D.whiteTexture);
        GUI.color = old;
    }

    void LegacyOnGUI()
    {
        EnsureStyles();
        var w = Mathf.Clamp(uiPanelWidth, 300f, Screen.width * 0.48f);
        var card = new Rect(settingsMode ? 28f : Screen.width - w - 34f, 28, w, Mathf.Min(760f, Screen.height - 100f));

        GUI.DrawTexture(new Rect(0, 0, Screen.width, Screen.height), bgTex);
        if (modelTexture != null)
            GUI.DrawTexture(new Rect(0, 0, Screen.width, Screen.height), modelTexture, ScaleMode.StretchToFill, true);

        DrawRect(card, new Color(0.975f, 0.955f, 0.915f, 0.97f));
        DrawRect(new Rect(card.x, card.y, card.width, 72), new Color(0.075f, 0.125f, 0.235f, 0.98f));
        DrawRect(new Rect(card.x, card.y + 72, card.width, 2), new Color(0.72f, 0.58f, 0.34f, 0.95f));
        DrawRect(new Rect(card.x, card.y, card.width, 2), new Color(0.25f, 0.42f, 0.68f, 0.8f));

        GUI.Label(new Rect(card.x + 22, card.y + 12, card.width - 44, 34), "鲸鱼娘", headerTitleStyle);
        GUI.Label(new Rect(card.x + 24, card.y + 46, card.width - 48, 20), "NATIVE PANEL · LOCAL", headerSubStyle);

        var tabPrivate = new Rect(card.x + 18, card.y + 82, 68, 30);
        var tabGroup = new Rect(card.x + 90, card.y + 82, 68, 30);
        var tabSettings = new Rect(card.x + 162, card.y + 82, 68, 30);
        if (GUI.Button(tabPrivate, "私聊", !groupMode && !settingsMode ? tabStyle : tabooStyle)) { groupMode = false; settingsMode = false; scroll = Vector2.zero; }
        if (GUI.Button(tabGroup, "群聊", groupMode && !settingsMode ? tabStyle : tabooStyle)) { groupMode = true; settingsMode = false; scroll = Vector2.zero; }
        if (GUI.Button(tabSettings, "设置", settingsMode ? tabStyle : tabooStyle))
        {
            groupMode = false;
            settingsMode = true;
            if (!configLoaded && !configBusy) StartCoroutine(LoadConfig());
        }
        if (GUI.Button(new Rect(card.x + card.width - 112, card.y + 82, 94, 30), "关闭服务", tabStyle) && !busy)
            StartCoroutine(StopServices());

        var bodyTop = card.y + 148;
        var inputY = card.y + card.height - 74;

        if (settingsMode)
        {
            var area = new Rect(card.x + 18, bodyTop, card.width - 36, card.height - (bodyTop - card.y) - 14);
            var contentW = area.width - 18;
            var content = new Rect(0, 0, contentW, 1100);
            settingsScroll = GUI.BeginScrollView(area, settingsScroll, content);
            var y = 10f;
            GUI.Label(new Rect(10, y, contentW - 20, 22), "界面自定义", titleStyle); y += 30;
            GUI.Label(new Rect(10, y, contentW - 20, 22), "面板宽度 " + Mathf.RoundToInt(uiPanelWidth) + "px", smallStyle); y += 22;
            uiPanelWidth = GUI.HorizontalSlider(new Rect(10, y, contentW - 20, 18), uiPanelWidth, 300f, 520f); y += 26;
            GUI.Label(new Rect(10, y, contentW - 20, 22), "模型大小 " + uiModelScale.ToString("0.0"), smallStyle); y += 22;
            uiModelScale = GUI.HorizontalSlider(new Rect(10, y, contentW - 20, 18), uiModelScale, 6f, 16f); y += 26;
            GUI.Label(new Rect(10, y, contentW - 20, 22), "窗口大小", smallStyle); y += 22;
            if (GUI.Button(new Rect(10, y, 84, 30), "1024×640", buttonStyle)) { uiWinW = 1024; uiWinH = 640; }
            if (GUI.Button(new Rect(100, y, 84, 30), "1280×800", buttonStyle)) { uiWinW = 1280; uiWinH = 800; }
            if (GUI.Button(new Rect(190, y, 84, 30), "1600×900", buttonStyle)) { uiWinW = 1600; uiWinH = 900; }
            y += 38;
            if (GUI.Button(new Rect(10, y, 110, 32), "应用界面", buttonStyle)) ApplyUiCustom();
            y += 44;
            GUI.Label(new Rect(10, y, contentW - 20, 22), "运行模式 live / shadow", smallStyle); y += 24;
            cfgMode = GUI.TextField(new Rect(10, y, contentW - 20, 34), cfgMode ?? "live", 20, inputStyle); y += 46;
            GUI.Label(new Rect(10, y, contentW - 20, 22), "允许的群号，一行一个", smallStyle); y += 24;
            cfgGroups = GUI.TextArea(new Rect(10, y, contentW - 20, 72), cfgGroups ?? "", inputStyle); y += 82;
            GUI.Label(new Rect(10, y, contentW - 20, 22), "允许的私聊，一行一个", smallStyle); y += 24;
            cfgPrivate = GUI.TextArea(new Rect(10, y, contentW - 20, 72), cfgPrivate ?? "", inputStyle); y += 82;
            GUI.Label(new Rect(10, y, contentW - 20, 22), "群冷却毫秒 / 任务回执", smallStyle); y += 24;
            cfgCooldown = GUI.TextField(new Rect(10, y, 110, 34), cfgCooldown ?? "60000", 12, inputStyle);
            cfgTaskAck = GUI.TextField(new Rect(128, y, contentW - 138, 34), cfgTaskAck ?? "", 120, inputStyle); y += 46;
            cfgPrivateOnly = GUI.Toggle(new Rect(10, y, contentW - 20, 24), cfgPrivateOnly, "角色只接私聊", labelStyle); y += 28;
            cfgTaskAuto = GUI.Toggle(new Rect(10, y, contentW - 20, 24), cfgTaskAuto, "任务自动执行", labelStyle); y += 28;
            cfgVision = GUI.Toggle(new Rect(10, y, contentW - 20, 24), cfgVision, "视觉识别", labelStyle); y += 28;
            cfgTts = GUI.Toggle(new Rect(10, y, contentW - 20, 24), cfgTts, "语音回复", labelStyle); y += 28;
            cfgKnowledge = GUI.Toggle(new Rect(10, y, contentW - 20, 24), cfgKnowledge, "知识库场景注入", labelStyle); y += 28;
            cfgAutonomy = GUI.Toggle(new Rect(10, y, contentW - 20, 24), cfgAutonomy, "自主发现", labelStyle); y += 28;
            cfgBilibili = GUI.Toggle(new Rect(10, y, contentW - 20, 24), cfgBilibili, "B站", labelStyle); y += 28;
            cfgEditor = GUI.Toggle(new Rect(10, y, contentW - 20, 24), cfgEditor, "Story Editor", labelStyle); y += 28;
            cfgAgency = GUI.Toggle(new Rect(10, y, contentW - 20, 24), cfgAgency, "Story Agency", labelStyle); y += 36;
            if (GUI.Button(new Rect(10, y, 90, 36), "读取", buttonStyle) && !configBusy) StartCoroutine(LoadConfig());
            if (GUI.Button(new Rect(108, y, 90, 36), "保存", buttonStyle) && !configBusy) StartCoroutine(SaveConfig());
            y += 44;
            GUI.Label(new Rect(10, y, contentW - 20, 22), configStatus, smallStyle);
            GUI.EndScrollView();
        }
        else if (!groupMode)
        {
            DrawRect(new Rect(card.x + 18, bodyTop, card.width - 36, inputY - bodyTop - 58), new Color(0.95f, 0.965f, 0.99f, 0.95f));
            var logArea = new Rect(card.x + 18, bodyTop, card.width - 36, inputY - bodyTop - 58);
            var bubbleWidth = Mathf.Min(logArea.width - 16, 260f);
            var blocks = chatText.Split(new[]{"\n\n"}, StringSplitOptions.RemoveEmptyEntries);
            var bubbleY = 10f;
            foreach (var blockText in blocks)
            {
                var bh = labelStyle.CalcHeight(new GUIContent(blockText), bubbleWidth - 24f) + 20f;
                bubbleY += bh + 8f;
            }
            var content = new Rect(0, 0, logArea.width - 16, Mathf.Max(logArea.height, bubbleY + 10f));
            scroll = GUI.BeginScrollView(logArea, scroll, content);
            if (string.IsNullOrEmpty(chatText))
                GUI.Label(new Rect(12, 12, content.width - 20, 30), "\u548c\u5979\u8bf4\u70b9\u4ec0\u4e48\u2026", smallStyle);
            bubbleY = 8f;
            foreach (var blockText in blocks)
            {
                var isUser = blockText.StartsWith("\u4f60");
                var bh = labelStyle.CalcHeight(new GUIContent(blockText), bubbleWidth - 24f) + 20f;
                var bx = isUser ? content.width - bubbleWidth - 4f : 4f;
                GUI.Box(new Rect(bx, bubbleY, bubbleWidth, bh), "", isUser ? bubbleRightStyle : bubbleLeftStyle);
                GUI.Label(new Rect(bx + 12, bubbleY + 10, bubbleWidth - 24, bh - 20), blockText, labelStyle);
                bubbleY += bh + 8f;
            }
            GUI.EndScrollView();

            var toolY = inputY - 40;
            if (GUI.Button(new Rect(card.x + 20, toolY, 58, 28), "\u56fe\u7247", tabStyle)) StartCoroutine(LoadMedia("image"));
            if (GUI.Button(new Rect(card.x + 84, toolY, 58, 28), "\u8868\u60c5", tabStyle)) StartCoroutine(LoadMedia("sticker"));
            if (GUI.Button(new Rect(card.x + 148, toolY, 70, 28), "\u770b\u5c4f\u5e55", tabStyle) && !screenBusy) StartCoroutine(CaptureScreen());

            guiInput = GUI.TextField(new Rect(card.x + 20, inputY, card.width - 132, 46), guiInput ?? "", 400, inputStyle);
            if (string.IsNullOrEmpty(guiInput)) GUI.Label(new Rect(card.x + 32, inputY + 13, 200, 22), "和她说话…", smallStyle);
            if (GUI.Button(new Rect(card.x + card.width - 104, inputY, 82, 46), busy ? "…" : "发送", buttonStyle) && !busy)
                StartCoroutine(SendPrivate());
        }
        else if (!inRoom)
        {
            GUI.Label(new Rect(card.x + 20, bodyTop, 100, 24), "房名", smallStyle);
            createRoomName = GUI.TextField(new Rect(card.x + 20, bodyTop + 26, card.width - 40, 40), createRoomName, 40, inputStyle);
            GUI.Label(new Rect(card.x + 20, bodyTop + 78, 100, 24), "昵称", smallStyle);
            memberName = GUI.TextField(new Rect(card.x + 20, bodyTop + 104, card.width - 40, 40), memberName, 24, inputStyle);
            if (GUI.Button(new Rect(card.x + 20, bodyTop + 156, 120, 40), "创建房间", buttonStyle) && !busy)
                StartCoroutine(CreateRoom());

            GUI.Label(new Rect(card.x + 20, bodyTop + 218, card.width - 40, 24), "邀请码", smallStyle);
            inviteInput = GUI.TextField(new Rect(card.x + 20, bodyTop + 244, card.width - 40, 40), inviteInput, 200, inputStyle);
            if (GUI.Button(new Rect(card.x + 20, bodyTop + 296, 120, 40), "加入房间", buttonStyle) && !busy)
                StartCoroutine(JoinRoom());
            GUI.Label(new Rect(card.x + 20, bodyTop + 350, card.width - 40, 40), roomStatus, smallStyle);
        }
        else
        {
            GUI.Label(new Rect(card.x + 20, bodyTop, card.width - 120, 28), roomTitle, titleStyle);
            if (GUI.Button(new Rect(card.x + card.width - 110, bodyTop, 90, 30), "离开", buttonStyle))
            {
                inRoom = false; roomTextReset();
            }
            GUI.Label(new Rect(card.x + 20, bodyTop + 30, card.width - 40, 22), roomStatus, smallStyle);
            DrawRect(new Rect(card.x + 18, bodyTop + 54, card.width - 36, inputY - bodyTop - 72), new Color(0.95f, 0.965f, 0.99f, 0.95f));
            var content = new Rect(0, 0, card.width - 52, Mathf.Max(300f, labelStyle.CalcHeight(new GUIContent(groupText), card.width - 52)));
            scroll = GUI.BeginScrollView(new Rect(card.x + 18, bodyTop + 54, card.width - 36, inputY - bodyTop - 72), scroll, content);
            if (string.IsNullOrEmpty(groupText)) GUI.Label(new Rect(12, 12, content.width - 20, 30), "房间已开，等成员说话…", smallStyle);
            GUI.Label(new Rect(10, 10, content.width - 8, content.height), groupText, labelStyle);
            GUI.EndScrollView();

            guiInput = GUI.TextField(new Rect(card.x + 20, inputY, card.width - 132, 46), guiInput ?? "", 400, inputStyle);
            if (string.IsNullOrEmpty(guiInput)) GUI.Label(new Rect(card.x + 32, inputY + 13, 200, 22), "发到房间…", smallStyle);
            if (GUI.Button(new Rect(card.x + card.width - 104, inputY, 82, 46), busy ? "…" : "发送", buttonStyle) && !busy)
                StartCoroutine(SendGroup());
        }

        if (mediaPicker) DrawMediaPicker();

        if (Event.current.type == EventType.KeyDown && Event.current.keyCode == KeyCode.Return && !busy)
        {
            if (groupMode && inRoom) StartCoroutine(SendGroup());
            else if (!groupMode) StartCoroutine(SendPrivate());
            Event.current.Use();
        }
    }

    void DrawMediaPicker()
    {
        var w = Mathf.Min(560f, Screen.width - 80f);
        var h = Mathf.Min(420f, Screen.height - 80f);
        var area = new Rect((Screen.width - w) / 2f, (Screen.height - h) / 2f, w, h);
        DrawRect(new Rect(0, 0, Screen.width, Screen.height), new Color(0f, 0f, 0f, 0.25f));
        DrawRect(area, new Color(0.975f, 0.955f, 0.915f, 0.99f));
        GUI.Label(new Rect(area.x + 20, area.y + 16, 220, 30), mediaKind == "sticker" ? "\u9009\u62e9\u8868\u60c5" : "\u9009\u62e9\u56fe\u7247", titleStyle);
        if (GUI.Button(new Rect(area.x + area.width - 78, area.y + 18, 58, 28), "\u5173\u95ed", buttonStyle)) mediaPicker = false;
        var cell = 108f;
        var pad = 14f;
        var perRow = Mathf.Max(1, Mathf.FloorToInt((area.width - 40 + pad) / (cell + pad)));
        var clickStyle = new GUIStyle();
        for (var i = 0; i < mediaItems.Length && i < 24; i++)
        {
            var col = i % perRow;
            var row = i / perRow;
            var r = new Rect(area.x + 20 + col * (cell + pad), area.y + 60 + row * (cell + pad), cell, cell);
            if (r.yMax > area.yMax - 44) break;
            DrawRect(r, new Color(0.9f, 0.93f, 0.97f, 1f));
            if (mediaItems[i] != null && mediaTextures.TryGetValue(mediaItems[i].url, out var tex))
                GUI.DrawTexture(r, tex, ScaleMode.ScaleToFit, true);
            else
                GUI.Label(r, "\u2026", smallStyle);
            if (GUI.Button(r, "", clickStyle))
            {
                var item = mediaItems[i];
                if (item != null) SendAttachment(item.kind == "sticker" ? "sticker" : "image", item.url);
            }
        }
        GUI.Label(new Rect(area.x + 20, area.y + area.height - 32, area.width - 40, 24), mediaStatus, smallStyle);
    }

    void roomTextReset()
    {
        roomId = roomToken = roomSecret = roomTitle = groupText = "";
        lastRoomAt = 0;
        roomStatus = "未加入房间";
    }

    IEnumerator Capture()
    {
        yield return new WaitForSeconds(3);
        ScreenCapture.CaptureScreenshot(Path.Combine(Application.persistentDataPath, "unity-shot.png"));
        Debug.Log("WHALE_SHOT");
    }
}
