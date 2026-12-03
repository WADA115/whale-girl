# WhaleGirl / 鱼鱼 — Open Source Runbook

Repository: https://github.com/WADA115/whale-girl

This is an experimental, local-first Windows desktop character project.
It is not production software and is not a hosted service.

## Requirements

```text
Windows 10/11 x64
Unity 2022.3.62f2c1
Node.js >= 22
Ollama / model provider (optional, for the local model)
Live2D Cubism SDK for Unity 5-r.6.1 (not redistributed; see docs/CUBISM_SDK.md)
All download links and install locations: docs/PREREQUISITES.md
```

## Repository layout

```text
bridge/                Node core (src), tests, docs, release scripts, CI config
unity/Assets/Scripts   Unity-owned C# scripts
unity/Assets/Models    model license/credit notices (no model binaries)
unity/Assets/Live2D    Cubism SDK notice (SDK excluded from this repo)
.github/workflows      CI + secret scan
```

The Unity project is maintained separately in the development environment.
Build output locations are local choices and should not be committed.

## Models

No Live2D model is included in the open-source export. Put a model you have
the right to use under `WhaleModels/` next to the app, then pick it on the
character page. If no model is installed, the app shows
`Assets/Resources/WhalePlaceholder.png` instead of a bundled character.

Do not redistribute another person's model without permission.

## Run locally

1. Create a local config from `config.example.json`.
2. Put secrets in `state/secrets.json` (never commit it).
3. Start the core from the bridge directory:

   ```powershell
   node src/index.js
   ```

4. Start the model gateway and optional services in the order documented by
   your local configuration.
5. Open the built `WhaleGirl.exe`.

The open-source release does not contain QQ/OneBot, SnowLuma or their
dependencies. To integrate a transport, use `bridge/release/GATEWAY-ADAPTER.md`
and replace `src/gateway/onebot.js`.

## Security defaults

All services are intended to bind to loopback only. See `SECURITY.md`.
Do not expose ports 3198, 3199, 3201 or 3202 to the network.

## Privacy

Conversation history, memory, media and API keys are local operator data.
See `PRIVACY.md`. There is no analytics or telemetry endpoint.

## Tests

```powershell
node tests/run.mjs
```

The full suite may call a real model provider and is not suitable for every CI
environment. Split the offline tests for CI.

## Licensing

This repository contains multiple licenses:

```text
bridge/src, unity/Assets/Scripts   MIT unless stated otherwise
unity/Assets/Models/               character/model terms, not MIT
unity/Assets/Live2D/Cubism         Live2D Cubism SDK terms, not open source
```

Read:

```text
bridge/LICENSES.md
bridge/release/LIVE2D-CREDITS.txt
unity/Assets/Models/LICENSE.md
unity/Assets/Live2D/Cubism/THIRD_PARTY_NOTICE.md
```

Before publishing a repository, decide whether the Cubism SDK may be
redistributed at all. The safest public-repository layout is to exclude the SDK
and tell users to install it from Live2D under their own acceptance of the
Live2D license.

## Release

Use git tags and GitHub Releases, not timestamped zips alone:

```text
v0.x.y
```

See `CHANGELOG.md`. Release archives must be built by a release script that
excludes state, secrets, generated media and screenshots.
