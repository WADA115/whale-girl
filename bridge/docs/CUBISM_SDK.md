# Live2D Cubism SDK

The public source tree does **not** contain the Cubism SDK source.

```text
Assets/Live2D/Cubism/   -> excluded from public export
```

The official **Cubism SDK for Unity** must be obtained by whoever builds the
project, from Live2D's download page, under Live2D's own license:

- Download: https://www.live2d.com/download/cubism-sdk/download-unity/
- Project SDK version: `5-r.6.1`
- Cubism Core: `5.3` compatible
- Unity project: `2022.3.62f2c1`, URP

## Import

1. Download the Cubism SDK for Unity 5 package.
2. Import/open it so the SDK lives at:

```text
<UnityProject>\Assets\Live2D\Cubism
```

3. Make sure the project still has the `com.unity.inputsystem` package and URP
   configured.
4. Open `<UnityProject>` in Unity and build with the existing
   `BuildWhalePlayer.Run` editor method.

Do not copy the SDK into a public fork, release zip, or model pack. Do not
redistribute the SDK files separately.

## Release packages

- Public source export: SDK excluded, third-party notice included.
- Public application package: compiled build only, no SDK source.
- Private model package: compiled build + operator model; model redistribution
  remains governed by the model's own license.

The SDK is licensed by Live2D, not by this project. Follow the license that
applies to your use, including the Cubism SDK Release License when required.
