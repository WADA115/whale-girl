# 前置与放置位置

这里把所有外部依赖集中列出。路径是推荐位置；放在别处也可以，但要在
`config.json` / 环境变量 / Unity 项目里改到对应位置。

## 必装

### Windows

```text
Windows 10/11 x64
```

### Unity Hub / Unity Editor

- Hub: https://unity.com/download
- 版本归档：https://unity.com/releases/editor/archive
- 本项目版本：`2022.3.62f2c1`

推荐位置：

```text
<UnityInstall>\2022.3.62f2\Editor\Unity.exe
<UnityProject>
```

### Node.js

- https://nodejs.org/en/download
- 需要 `>= 22`

推荐位置：

```text
C:\Program Files\nodejs\node.exe
E:\WhaleGirl\bridge
```

安装依赖：

```powershell
cd E:\WhaleGirl\bridge
npm install
```

### Live2D Cubism SDK for Unity

- 下载：https://www.live2d.com/download/cubism-sdk/download-unity/
- 需要先接受 Live2D 的许可
- 本项目使用：`5-r.6.1`（Cubism 5.3 兼容）

放到 Unity 工程：

```text
<UnityProject>\Assets\Live2D\Cubism
```

公开源码包**不包含** SDK，也不包含模型。

## 可选

### Ollama（本地模型 / 向量）

- https://ollama.com/download/windows

推荐安装后拉模型：

```powershell
ollama pull qwen3:8b
ollama pull qwen3:4b
ollama pull qwen3-vl:4b
ollama pull qwen2.5vl:3b
ollama pull bge-m3
```

模型目录可以用：

```text
E:\ollama\models
```

### Python（ASR / 面捕等服务）

- https://www.python.org/downloads/windows/

推荐：

```text
<bridge>\venv\Scripts\python.exe
```

具体服务需要哪些包，以对应脚本的说明为准。

### Edge TTS

- https://pypi.org/project/edge-tts/

用于 `tts.scriptPath` 指向的 Edge TTS 脚本。

### FFmpeg

- https://ffmpeg.org/download.html

用于 ASR 转码。配置项：

```text
asr.ffmpegPath
```

推荐：

```text
E:\WhaleGirl\tools\ffmpeg\ffmpeg.exe
```

### DeepSeek API（可选）

- https://platform.deepseek.com/

API key 只放在：

```text
E:\WhaleGirl\bridge\state\secrets.json
```

不要提交到 git，也不要放进公开包。

### Git / 7-Zip（发布用）

- https://git-scm.com/download/win
- https://www.7-zip.org/download.html

## Live2D 模型

模型不随项目分发，自己找有授权的模型。放置：

```text
E:\WhaleGirl\app\WhaleModels\<模型名>\
```

目录里至少要有：

```text
xxx.model3.json
xxx.moc3
纹理目录 / 纹理 png
```

然后在应用「角色」页选择模型。

没有模型时，应用会显示：

```text
Assets/Resources/WhalePlaceholder.png
```

## 公开源码包里有什么

```text
bridge/src
bridge/docs
unity/Assets/Scripts
unity/Assets/Resources/WhalePlaceholder.png
LICENSES / notices
```

不包含：

```text
Cubism SDK
Live2D 模型
state / secrets / config.json
角色卡
QQ / SnowLuma
```

## 还需要注意

当前公开源码导出主要是 **Node 核心 + Unity 脚本 + 占位图**。  
它不包含完整 Unity 场景和 prefab；重建应用需要自己的 Unity 工程或
项目提供的完整工程。模型和 SDK 都要按上面的位置补齐。
