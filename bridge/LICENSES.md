# WhaleGirl 许可证说明

这个项目不是单一许可证，必须分开看。

## 1. 代码

以下代码按 MIT 发布，详见 `LICENSE`：

```text
qq-bridge-v2/src
qq-bridge-v2/scripts/package-release.ps1
Unity 项目中自行编写的 Assets/Scripts（不含第三方 SDK）
```

允许商用、修改、再发布，保留版权与许可声明。

## 2. 鲸鱼娘角色形象与 Live2D 模型

这部分**不是 MIT**，按 **CC BY-NC-SA 4.0** 发布：

```text
Assets/Models/Whale-v2
Assets/Models/Whale-v2/Whale-v2.2048
```

当前事实：

```text
原图 / 角色原型：上善无形（上善）— 原创 OC「溟月」
Bilibili：https://space.bilibili.com/4456176
二次生成：Krene / Krea 类 AI 工具
切图 / 补图 / Live2D 绑定：本项目作者自制
```

如果原图使用了 DeepSeek 女仆鲸鱼娘设计，另需署名：

```text
DeepSeek 女仆二创设计：ZipZipPipe
Bilibili：https://space.bilibili.com/4168597
```

许可要求：

```text
原图与角色形象归原作者
AI 二次生成不等于原创
本项目仅作非商业使用
禁止转售
公开再分发前必须确认原作者授权范围并保留署名
```

模型被本项目绑定使用，但 CC BY-NC-SA 不允许额外附加“只能随本项目使用”的限制。
下游只能在同样的非商业、署名、相同方式共享条件下再分发。

## 3. 原图来源仍待补充

当前模型是 AI 辅助切图 + 手工补图 + 自行绑定，  
但**原图作者/生成方式还没有明确记录**。

如果原图来自网络画师作品：

```text
必须补充原图作者与来源
否则不能安全地宣称“完全干净的开源”
```

如果原图由本项目作者用 AI 从零生成：

```text
请记录生成平台、提示词和生成时间
```

## 4. Live2D Cubism SDK

```text
Assets/Live2D/Cubism
Assets/Live2D/Cubism/Plugins
```

属于 Live2D Inc. 的 Cubism SDK，按 Live2D 自己的许可发布，  
**不是 MIT，也不是 CC BY-NC-SA**。

因此整个 Unity 工程不能只挂一个 MIT 许可证。  
公开仓库时应当：

```text
把 Cubism SDK 作为第三方依赖单独说明
或让使用者自行从 Live2D 官方下载
不要把 Cubism SDK 重新授权成 MIT/开源
```

## 5. 不包含在开源仓库中的内容

```text
state/
config.json
secrets
panel.token
QQ 群号/私聊号
聊天记录
角色卡里的个人数据
```

这些是运行数据，不是开源代码的一部分。

## 6. 桌宠交互模式借鉴（设计层面）

Unity 桌宠的交互模式（悬停激活/移开穿透、气泡翻向、位置 clamp、
点击重入锁等）借鉴 WhaleIsle 的行为规格：

```text
WhaleIsle — ChisaAlter（MIT License, Copyright (c) 2026 Chisa）
https://github.com/ChisaAlter/WhaleIsle
spec: docs/features/desktop-live2d-pet.md
```

本项目自行实现代码、不复制其代码文本；如将来照搬代码段，
需随该代码段保留其版权与 MIT 许可声明。相关 Unity 脚本头部
已标注来源致谢。
