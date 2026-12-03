# Security model

WhaleGirl is an experimental local-first project.

## Default posture

- All control and data services bind to `127.0.0.1` by default.
- No authentication is provided by default.
- Do **not** expose ports 3198, 3199, 3201 or 3202 to a LAN or the public internet.
- Room hosting defaults to loopback. If you need LAN room hosting, set `ROOM_HOST`
  explicitly and understand that the room server has no production authentication.
- Panel token and shutdown token are local files under `state/`; they are not
  authorization to expose the service publicly.

## Secrets

Never commit or publish:

```text
state/
config.json
state/secrets.json
state/panel.token
state/shutdown.token
state/bili-login-key.txt
scripts/local.paths.ps1
```

If a key ever appeared in a public commit or release:

1. Rotate the key at the provider.
2. Add the file to `.gitignore`.
3. Run a secret scan over the full git history.
4. Rebuild the release from a clean repository.

## Reporting

This is an experimental project. Please open an issue with the affected file,
version and reproduction steps. Do not include real keys in an issue.
