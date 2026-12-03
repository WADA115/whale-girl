# Open-source readiness audit

Date: 2026-11-23  
Scope: bridge repository + Unity project publication

## Decision

The project can be published as an experimental, non-commercial,
source-available project. It cannot honestly be described as one
single-license "fully open source" repository while it contains:

- the Live2D Cubism SDK;
- third-party character artwork/model assets;
- operator state and secrets in the development tree.

Use split licensing and a clean public repository.

---

## 1. Downgraded for the experimental project

These are no longer release blockers:

```text
self-contained installer
auto-update
tray polish
first-run wizard polish
chat image exact-position rendering
Live2D motion/expression mapping
100-turn long test
```

Reason: experimental users accept manual configuration if the README is clear.

Still recommended:

```text
one smoke test from a clean checkout
one local end-to-end run of the documented start order
```

---

## 2. Must fix before public upload

### 2.1 Cubism SDK must not be redistributed blindly

Local file:

```text
Assets/Live2D/Cubism/Plugins/LICENSE.md
```

Live2D's proprietary license says the SDK is Live2D confidential/proprietary
software, and restricts distribution/bundling except for designated
Redistributable Code. Do not put the SDK source in a public MIT repository and
do not describe it as MIT/open source.

Required before public release:

```text
Option A: exclude Assets/Live2D/Cubism from the public repo
          and tell users to install it from Live2D themselves.
Option B: verify current Live2D terms and include only permitted
          Redistributable Code with the required notices.
```

Official agreement:

https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_en.html

Also note: publishing a derivative work made with the SDK may require the
Live2D Publication License Agreement unless the general-user/small-scale
exemption applies. Verify the current terms.

Status: **documented, not yet excluded**.

### 2.2 Split licensing must be directory-level

Added:

```text
LICENSES.md
Assets/Models/LICENSE.md
Assets/Live2D/Cubism/THIRD_PARTY_NOTICE.md
THIRD_PARTY_NOTICES.md
LIVE2D-CREDITS.txt
```

Code: MIT.  
Character/model assets: not MIT.  
Cubism SDK: Live2D proprietary.  
Do not imply that the repository's MIT license covers assets or SDK.

### 2.3 Repository hygiene

Current repository:

```text
git ls-files: no state/, config.json, secrets, local paths
git history: no config.json/secrets/state paths found
git history: characters/小鲸鱼.json existed in many commits
```

Action already taken:

```text
characters/小鲸鱼.json removed from the index
characters/ and roles/ ignored
```

Remaining:

```text
The personal character card is still in old git history.
The cleanest public release is a fresh repository with no history,
not a history-preserving migration.
```

If any key was ever committed elsewhere, rotate it.

### 2.4 Secret scanning

Added:

```text
.gitleaks.toml
.github/workflows/secret-scan.yml
```

This scans future pushes and pull requests.  
It does not replace rotating keys that were already public.

### 2.5 Secure defaults

Audited:

```text
bridge health server   127.0.0.1
model gateway          127.0.0.1
ASR                    127.0.0.1
face capture           127.0.0.1
room server            was 0.0.0.0, now 127.0.0.1 by default
```

Room LAN hosting is opt-in via `ROOM_HOST`.

Added `SECURITY.md` stating:

```text
no default authentication
loopback only
do not expose 3198/3199/3201/3202
panel/shutdown tokens are not public auth
```

Status: **fixed defaults, still no authentication by design**.

### 2.6 Documentation

Added:

```text
README-OPEN-SOURCE.md
SECURITY.md
CHANGELOG.md
THIRD_PARTY_NOTICES.md
docs/PROJECT-REPORT.md
docs/RELEASE-SECURITY-AUDIT.md
```

Still needs before upload:

```text
actual repository URL
Unity project source publication decision
SDK exclusion/install instructions in the repo
tested clean-checkout build instructions
```

### 2.7 Release method

Use:

```text
git tag v0.x.y
GitHub Releases
CHANGELOG.md
```

Do not rely on timestamped zip files as the only release record.

---

## 3. Current status

| Area | Status |
|---|---|
| Code license | MIT documented |
| Art/model license | split notice documented |
| Cubism SDK | documented, **must exclude or verify before public repo** |
| Personal character card | untracked, still in history |
| Secrets in current tree | not tracked, packaged exclusion works |
| Secret scanning | workflow added, not yet run on GitHub |
| Default bind | loopback fixed |
| README for strangers | added |
| Release tags | policy documented, no tag created yet |
| Smoke test | targeted tests pass; clean-checkout run pending |

## 4. Recommended public-release order

```text
1. Rotate secrets that have ever left this machine.
2. Create a fresh public repository with no old .git history.
3. Copy code, tests, docs, example config and notices.
4. Exclude Assets/Live2D/Cubism or document official install.
5. Put Assets/Models under its own license notice.
6. Run gitleaks locally/CI.
7. Tag v0.1.0 and publish a GitHub Release from a clean checkout.
8. Run the documented smoke test from the clean checkout.
```
