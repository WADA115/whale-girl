# Key rotation and local privacy checklist

This file contains no key values.

## 1. Rotate at the provider

Rotate/revoke every credential that may have appeared in a public location:

```text
DeepSeek API key
Zhipu API key
SnowLuma HTTP token
SnowLuma WebSocket token
Bilibili login credential
```

Rotating locally is not enough: a published key remains valid until the
provider revokes it.

## 2. Remove local copies after rotating

Safe order:

```text
1. Stop WhaleGirl and all bridge services.
2. Back up anything needed to an offline/private location.
3. Delete state/secrets.json after the new keys are stored elsewhere.
4. Delete state/panel.token and state/shutdown.token; they regenerate.
5. Delete state/bili-login-key.txt and state/bilibili.json if no longer needed.
6. Never put the new values in config.example.json or a git commit.
```

## 3. Selectively preserve local history

Personal conversation data lives under `state/`.
If it is not needed, remove only after a backup:

```text
state/transcripts/
state/media/
state/story/
state/mind/
state/logs/
state/self-model.json
state/social.json
```

## 4. Publish from a clean tree

Do not publish this development repository with its history.

Use the clean export:

```text
scripts/export-public.ps1
```

Then create a new repository from that export, not from the old `.git`.

## 5. Scan before every push

```text
gitleaks detect --source .
```

The CI workflow also runs gitleaks.
