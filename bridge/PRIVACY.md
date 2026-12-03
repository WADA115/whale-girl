# Privacy and local data

WhaleGirl is local-first. There is no project telemetry or analytics endpoint.

## What is stored locally

By default, the core writes operator data under:

```text
state/
  transcripts/     raw local/QQ conversation history
  media/           uploaded and generated images/audio
  story/           story state and episodes
  self-model.json  beliefs, concerns, relationship notes
  social.json      contact/relationship observations
  mind/            internal state
  logs/            runtime logs
  secrets.json     provider API keys and gateway tokens
```

The exact paths are configurable in `config.json`.

## What may leave the machine

Only what you configure:

- model provider API requests (DeepSeek/Zhipu/Ollama depending on config);
- image/vision requests;
- TTS and ASR requests;
- web search;
- explicitly enabled gateway transports.

There is no bundled QQ/OneBot transport in the open-source release.

## Secrets

Never commit or publish `state/`, `config.json`, `state/secrets.json`,
`state/panel.token`, `state/shutdown.token`, `state/bili-login-key.txt`, or
`scripts/local.paths.ps1`.

If a credential appeared in a public commit or release, rotate it at the
provider. Deleting the file does not revoke an already published key.

## Reset local data

Stop the core and app, back up anything you need, then remove `state/`.
Do not remove `state/` while the app is running if you need the current
conversation.

## Public repository rule

The public source repository must contain no `state/`, no operator character
card, no secrets and no generated media. See `docs/OPEN-SOURCE-READINESS.md`.
