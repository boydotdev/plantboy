# Unity Web comparison spike

- Status: isolated source-level feasibility spike; not a production migration
- Repository path: `spikes/unity-web/`
- Comparison fixture: `PB-ENGINE-COMPARE-1`
- Date surveyed: 2026-08-05
- Project branch: `task/1347`

## Decision

The lowest-risk Unity architecture is a presentation/input island behind a one-way host bridge:

```text
existing TypeScript authority + protocol + React shell
                         |
             same-origin host bridge / DTO handoff
                         |
      Unity presentation buffer + glTFast + camera + input
```

Unity owns only the 3D scene, display-time interpolation, camera, and raw browser/device input in
this spike. It does not own simulation, fixed-point coordinates, collision, timers, RNG,
persistence, networking, MessagePack, or accessible product UI. The source-level `.jslib` bridge
calls an optional `window.plantboyUnityAuthorityBridge` hook and has a standalone same-origin echo
fallback, which makes the handoff inspectable without pretending that the fallback is the room
server.

This is intentionally not wired into the production React route. The full React DOM, accessibility
mirror, real Worker/room transports, and physical input-to-photon capture remain comparison gates
for a later host integration. Until those gates are run, this spike cannot establish that Unity is
a better production canvas backend.

## Toolchain and pinned settings

| Item | Pin or setting |
| --- | --- |
| Unity Editor | `6000.3.19f1`, Unity 6.3 LTS, changeset `7689f4515d75` |
| Current supported update observed | `6000.5.7f1`, released 2026-08-05; not selected for this spike because the LTS patch has a longer support window and is the stable comparison pin |
| glTF importer | `com.unity.cloud.gltfast` `6.19.0` |
| glTFast transitive pins | Burst `1.8.29`, Collections `2.6.6`, Mathematics `1.3.3`; package lock is checked in |
| Web build | WebGL / IL2CPP / Wasm; single-threaded C# (`webGLThreadsSupport: 0`) |
| Compression | Brotli (`webGLCompressionFormat: 2`); actual Unity output is not measured because the Editor is unavailable |
| Web memory | initial 64 MiB, maximum 1024 MiB, geometric growth with 16 MiB linear step |
| Web data cache | enabled; deployment must serve Unity's generated cacheable files correctly |
| Graphics | built-in renderer, orthographic camera, no URP dependency, no HDR, 1x MSAA |
| Display | `1280x720` default, v-sync enabled, no fixed-update rendering loop, no engine physics simulation |
| Input | legacy `UnityEngine.Input` in the standalone spike; keyboard, pointer/wheel, touch, pinch, and normalized bridge actions are present |
| Proof asset import | exact uncompressed GLB bytes copied from `art/3d/exports/`, loaded through glTFast from `StreamingAssets/Proof/` |

The version and project settings are in `spikes/unity-web/ProjectSettings/`,
`spikes/unity-web/Packages/manifest.json`, and `spikes/unity-web/Packages/packages-lock.json`.

Official release and support references consulted:

- [Unity 6000.3.19f1 release notes](https://unity.com/releases/editor/whats-new/6000.3.19f1)
- [Unity 6000.5.7f1 release notes](https://unity.com/releases/editor/whats-new/6000.5.7f1)
- [Unity 6 release support policy](https://unity.com/releases/unity-6/support)
- [Unity glTFast 6.19 runtime-loading documentation](https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@6.19/manual/ImportRuntime.html)

## Reproducible setup and build

No Unity Editor, Unity Hub, Web Build Support module, or Unity license was present in the
workspace on 2026-08-05. No login-gated global tool was installed. The following commands are the
reproducible path once a machine or CI runner has the pinned Editor and Web Build Support module:

```sh
SPIKE="$PWD/spikes/unity-web"
UNITY_EDITOR=/Applications/Unity/Hub/Editor/6000.3.19f1/Unity.app/Contents/MacOS/Unity

# Open once to resolve the pinned package graph and import the copied GLBs.
"$UNITY_EDITOR" -projectPath "$SPIKE"

# Headless WebGL build. A licensed runner must provide the Editor and Web Build Support.
"$UNITY_EDITOR" -quit -batchmode -nographics \
  -projectPath "$SPIKE" \
  -buildTarget WebGL \
  -executeMethod Plantboy.UnityWebSpike.Editor.BuildWeb.Build \
  -logFile "$SPIKE/Logs/webgl-build.log"

# Serve the output from the same origin; do not open index.html as file://.
python3 -m http.server 4178 --directory "$SPIKE/Builds/WebGL"
```

The Editor command-line build requires a license. A CI runner should use a pre-authorized Unity
license or the official activation-file/floating-license procedure; credentials and license files
must never be committed. Unity's command-line documentation describes `-batchmode`, `-nographics`,
manual activation, and license return. Unity Build Automation is a separate Dashboard service and
requires source-control authentication; it was not enabled for this spike.

The source-only payload check has no Unity dependency:

```sh
cd spikes/unity-web
node Tools/measure-payloads.mjs
```

## Implemented workload

`Assets/Fixtures/PB-ENGINE-COMPARE-1/fixture.json` pins the same workload contract as
`ENGINE_MIGRATION_SCOPE.md`. `PlantboySpikeTypes.cs` generates the render-only composition using
the fixed seed label and 20 Hz cadence; no Unity reducer is involved.

### Garden and tier counts

- A 10 by 14 garden contains exactly 140 static walkable tile positions, near the canonical map
  size. Meadow and tilled neutral GLBs alternate across the grid.
- L40: 2 actors, 25 plants, 6 devices, 3 hazards, 2 pickups, 1 VFX, and 1 indicator = 40.
- L100: 4 actors, 60 plants, 16 devices, 8 hazards, 4 pickups, 4 VFX, and 4 indicators = 100.
- Keys `1` and `2` rebuild the dynamic tier. The same eight proof GLBs are reused by asset ID;
  entity kind is a fixture/read-model property, not a second asset roster.

### Authority cadence and interpolation

- `FixtureAuthoritySource` emits snapshots every 50 ms (20 Hz), with a bounded four-sample
  catch-up loop.
- `PresentationBuffer` samples every Unity `Update` and linearly interpolates eligible positions
  with a 33 ms solo-shaped delay. A 100 ms room-shaped delay can be passed to the bootstrap for a
  paired subpass.
- `SpikeRenderer` applies only the sampled model. It never advances state, performs physics, or
  changes entity kind/state tokens.
- The production handoff point is `PlantboyAuthorityBridge`; the TypeScript host may send a
  presentation DTO/snapshot response through the same callback without porting authority code to
  C#.

### Camera, input, and bridge

- Orthographic isometric camera with zoom levels 2, 3, and 4.
- WASD/arrow movement pans; pointer drag pans; wheel and touch pinch zoom; pointer hover/select
  coordinates map back to the 10 by 14 tile plane; pointer/touch taps, 750 ms contextual holds,
  contextual Space, and `E`/two-finger emotes are normalized into bridge actions.
- `Assets/Plugins/WebGL/PlantboyBridge.jslib` performs one same-origin JavaScript bridge
  round-trip. It calls the host authority hook when present and otherwise returns a same-origin
  echo with an explicit `jslib-echo` transport label.
- `Integration/plantboy-unity-host.example.ts` shows the non-production TypeScript installation
  seam. The current app's protocol revision is preserved as v1.5, snapshot schema v5, and
  MessagePack schema v5 in bridge/fixture metadata; the Unity spike does not reimplement that
  codec.

## Proof payload measurements

The following are measured from the copied GLB bytes with the local Node `v25.2.1` executable's
built-in gzip level 9 and Brotli quality 11 compressor. The repository/toolchain contract remains
Node `24.11.1`; rerun the script with that pinned runtime for byte-for-byte CI evidence. They are
proof-asset payload sizes, not a Unity WebGL build size.

| Asset | Raw bytes | gzip bytes | Brotli bytes |
| --- | ---: | ---: | ---: |
| `char_plantboy_lod0.glb` | 71,288 | 8,433 | 6,546 |
| `dev_well_lod0.glb` | 45,708 | 4,049 | 3,056 |
| `plant_sproutling_husk_lod0.glb` | 23,192 | 3,536 | 2,739 |
| `plant_sproutling_s1_lod0.glb` | 35,164 | 4,127 | 3,107 |
| `plant_sproutling_s4_lod0.glb` | 36,188 | 4,461 | 3,432 |
| `plant_sproutling_wilt_lod0.glb` | 36,224 | 4,518 | 3,418 |
| `tile_meadow_ground_1_lod0.glb` | 2,816 | 1,026 | 855 |
| `tile_uni_tilled_dry_lod0.glb` | 7,616 | 1,331 | 1,100 |
| **Total** | **258,196** | **31,481** | **24,253** |

The source GLB hashes are pinned in `fixture.json` and match the dependency proof pack. Unity's
generated `.data`, `.wasm`, framework JavaScript, loader, compression headers, package import
overhead, and startup download are **unmeasured** until a licensed Web Build Support install
produces a build. The compressed figures above must not be reported as the eventual Unity build
size.

## Measurement status against the parent scope

`ENGINE_MIGRATION_SCOPE.md` explicitly records that its startup, frame, input, browser, device,
network, and memory runs were not performed; its values are acceptance thresholds, not observed
results. This task did not manufacture measurements from those thresholds.

| Requested result | Status | Evidence or next measurement |
| --- | --- | --- |
| Unity startup/cold-start | Unmeasured | Requires five fresh-profile WebGL builds/runs with the parent scope's cache protocol |
| Display frame pacing at L40/L100 | Unmeasured | Requires licensed WebGL build, browser, device, warm-up, 120 s window, and paired Pixi run |
| Input latency / input-to-photon | Unmeasured | Requires physical keyboard, pointer, and touch device plus capture equipment |
| 20 Hz to display-rate interpolation path | Source implemented | `FixtureAuthoritySource` + `PresentationBuffer`; no runtime execution available |
| 140-tile and 40/100 entity counts | Source checked | `fixture.json` and `WorkloadFixture`; GLB bytes copied/hash-checked |
| Bridge round trip | Source implemented | `.jslib` callback and Editor fallback exist; browser execution is unmeasured |
| Proof GLB raw/compressed payload | Measured | `node Tools/measure-payloads.mjs`; table above |
| Full WebGL payload/startup download | Unmeasured | Needs Unity Web Build Support and a same-origin server |
| React shell / accessible DOM obligations | Not integrated | Production route intentionally untouched; comparison remains invalid until host adapter work |

The source-only validation run checked the fixture counts, all eight copied GLB SHA-256 hashes,
the Unity/package pins, JavaScript syntax, the `.jslib` fallback and host callback paths, and the
absence of spike references in the production route/build paths. It did not execute C# or produce a
Unity player because the pinned Editor/Web Build Support/license were unavailable.

The parent acceptance workload still requires three paired repetitions per backend, L40 and L100,
the prescribed 15 s warm-up plus 120 s window, the cold five-run phase, live-authority/reconnect
subpasses, lifecycle/context recreation, and a full React DOM. None of those are claimed as done by
this source-only spike.

## Browser and mobile support constraints

The pinned Unity 6.3 Web documentation says supported desktop browsers must be WebGL 2 capable,
HTML5 standards-compliant, 64-bit, and support WebAssembly. It lists Chrome, Firefox, Safari on
macOS, and Chromium-based Edge on the desktop. It lists iOS Safari 15+ and Chrome 58+ on Android
for mobile Web applications, and recommends current browser versions. This is an engine support
floor, not a Plantboy performance guarantee; mobile memory/frame-pacing still require measurement.

Unity Web constraints relevant to the architecture:

- C# managed threads are not supported. Native C/C++ threading is conditional on secure context and
  cross-origin isolation headers (`COOP: same-origin`, `COEP: require-corp`, and `CORP` as required),
  so the spike uses a single-threaded Web export.
- Web is AOT; dynamic code generation through `System.Reflection.Emit` is unavailable.
- Web build output needs a real HTTP(S) server. Unity's basic Build and Run server does not provide
  data caching, so production hosting must configure caching and compression deliberately.
- The parent app is already same-origin HTTP/WebSocket. The bridge keeps that boundary and avoids a
  second Unity networking authority. A direct Unity-to-room WebSocket remains an unresolved option,
  not a hidden implementation.

Official constraints: [Unity 6.3 Web browser compatibility](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-browsercompatibility.html),
[Web technical limitations](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-technical-overview.html),
and [browser scripting interaction](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-interactingwithbrowserscripting.html).

## Licensing and CI friction

Measured locally: no `unity`, `unity-editor`, `Unity`, Unity Hub application, Web Build Support
module, or active Unity license was found. No credentialed install was attempted and no global
machine setup was changed.

Officially, Unity Personal is free for individuals/small organizations under the current revenue
and funding threshold shown by Unity; organization or CI use still needs the appropriate assigned
seat/license workflow. Headless builds use Unity's command-line activation/return flow, and Unity
Build Automation requires a Dashboard configuration plus source-control access. That creates real
CI friction for this repository: a reproducible Unity build lane needs a pinned Editor cache,
Web Build Support, license activation/seat management, package-registry access, and safe source
checkout credentials. Those are feasibility/cost inputs, not reasons to alter the production
release path for this task.

References: [Unity Personal](https://unity.com/products/unity-personal),
[Unity command-line arguments](https://docs.unity3d.com/6000.3/Documentation/Manual/EditorCommandLineArguments.html),
and [Unity Build Automation](https://docs.unity.com/en-us/build-automation).

## Unresolved risks and next gate

1. The default scene creates one GameObject wrapper per tile/entity and loads neutral GLB proof
   assets through glTFast. This is intentionally transparent, but not yet an optimized instancing,
   batching, culling, or material-sharing design.
2. The exact deterministic authority fixture/checksum stream is not generated here. The fixture is
   marked `render-only-composition`, which is the parent scope's allowed fallback when a natural
   authority run cannot produce the exact tier. The TypeScript authority and checksum validation
   remain the source of truth.
3. The standalone spike does not mount the production React shell or accessibility mirror. Any
   favorable frame result would be incomplete until a development-only host adapter renders the
   current DOM/HUD/touch/accessibility obligations alongside Unity.
4. The C# input router is a spike adapter. Production should either pass existing normalized
   `InputAction` values through the host or prove an equivalent mapping; it must not silently create
   a second command semantic.
5. Direct MessagePack/WebSocket integration, reconnect/ACK/resync, and real Worker/server lifecycle
   are not implemented. The JS bridge is the lowest-risk first seam, but its host callback contract
   and payload lifetime need a paired prototype with the real TypeScript read model.
6. Unity Web mobile support is conditional in practice on device memory, browser lifecycle, touch
   behavior, and asset download size. The official support table does not replace device runs.
7. Unity updates, glTFast package changes, package-registry availability, and license seat expiry
   can break CI even with the Editor pin; cache the Editor/package artifacts on a controlled runner.

The next decision gate is a licensed, development-only host build that feeds the real
`PresentationReadModel`/protocol adapter into this scene and runs the parent scope's paired Pixi
comparison. Until it shows a repeatable material smoothness improvement while retaining the full
React DOM and lifecycle gates, production remains on Pixi.
