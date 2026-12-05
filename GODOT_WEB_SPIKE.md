# Plantboy Godot Web spike

## Result

An isolated, non-production Godot 4 Web spike now lives in
[`spikes/godot-web`](./spikes/godot-web). It exports as a standalone page and does not change the
Vite application, Fastify routes, TypeScript authority, protocol, renderer, deployment files, or
default production route.

The experiment establishes the lowest-risk candidate boundary:

```text
existing TypeScript authority / Worker / RoomClient
        │ canonical snapshots, deltas, normalized input
        ▼
future page-host adapter (validate + serialize only)
        │ same-origin JavaScriptBridge callback
        ▼
Godot Web: 3D nodes, camera, selection, rendering, input feedback
```

Godot is deliberately not an authority. It has no game physics, tick scheduler, persistence,
randomness, checksum ownership, or protocol implementation.

## Reproduce

The source pins **Godot 4.7.1-stable** (published 2026-07-14) in
[`toolchain/godot-4.7.1.json`](./spikes/godot-web/toolchain/godot-4.7.1.json): official macOS
universal editor and export-template URLs, plus their SHA-512 values. The local bootstrap downloads
and verifies them in `spikes/godot-web/.toolchain/` and places Godot in self-contained mode, so it
does not write export templates to the normal user-wide Application Support directory.

```sh
# From the Plantboy repository root.
spikes/godot-web/tools/export-web.sh
cd spikes/godot-web/build
python3 -m http.server 4178
```

Open `http://localhost:4178/`. The emitted directory is ignored; the reproducible byte-accounting
record is committed at
[`spikes/godot-web/BUILD_MEASUREMENTS.json`](./spikes/godot-web/BUILD_MEASUREMENTS.json).

The successful initial build used macOS 15.5 on arm64, Node 24.11.1, npm 11.6.2, and the exact
source base `4a2cfca4d8710629fcbf86c14da25bde033cb6ec`. Its first import/export took 86.06 seconds;
the final cached-source export took 67.09 seconds. Godot also completed a 120-frame native headless
startup without a script error. Neither timing is a browser cold-start measurement.

The root package strictly requires Node 24.11.1; Node 25.2.1 was rejected by `npm ci`. Use the
pinned Node version when running the optional TypeScript fixture capture.

## What the spike contains

| Capability | Implementation |
| --- | --- |
| Neutral proof assets | Eight task-1345 GLBs are copied byte-for-byte into `res://assets`; source paths and SHA-256 values are in [`ASSET_MANIFEST.json`](./spikes/godot-web/assets/ASSET_MANIFEST.json). The copied assets total 264 KiB. |
| Isometric garden | A 14 × 10 grid gives exactly 140 one-meter ground records, overlaid with nine dry starter plots, a well, selection, warning, urgent-target, and shadow markers. |
| L40 | 2 actors, 25 plants, 6 devices, 3 hazards, 2 pickups, 1 VFX, and 1 indicator: exactly 40 dynamic entities. |
| L100 | 4 actors, 60 plants, 16 devices, 8 hazards, 4 pickups, 4 VFX, and 4 indicators: exactly 100 dynamic entities. |
| Presentation cadence | `_process()` accumulates 50 ms samples (20 Hz), retains previous/next authority-shaped positions, and lerps only those positions on display updates. Discrete rotations change only at a sample boundary. No Godot fixed-update loop is installed. |
| Camera and input | Orthographic isometric camera; WASD/arrows pan; Q/E, wheel, and pinch use zoom 2/3/4; pointer/tap selects a tile; one-finger drag pans; two-finger drag pinches. UI buttons are at least 44 CSS-like pixels high. |
| Browser bridge | The custom Web shell exposes same-origin `window.PlantboyGodotBridge`. `JavaScriptBridge.get_interface()` and a retained `create_callback()` call send a JSON request and return an origin-labelled acknowledgement. R or **Bridge round trip** invokes it. |
| Workload description | [`PB-ENGINE-COMPARE-1.json`](./spikes/godot-web/fixtures/PB-ENGINE-COMPARE-1.json) records the two tiers, 120-second trace phases, delays, static record counts, and diagnostic definitions. |

The selected export preset has `variant/thread_support=false`, no GDExtensions, no PWA, and the
Web-compatible `gl_compatibility` renderer. It does not request COOP/COEP headers and it does not
add a process, port, CDN, WebSocket endpoint, or deployment path.

## TypeScript authority fixture provenance

[`capture-authority-fixture.ts`](./spikes/godot-web/tools/capture-authority-fixture.ts) imports the
existing `FixedStepAuthorityHost` and existing `presentationFromCanonicalSnapshot` adapter. Given an
approved authority seed, it records 40 samples at 50 ms intervals with snapshot checksums and
PresentationReadModel digests. A run at the scope baseline confirms this path works: an explicitly
non-canonical five-word smoke seed produced ticks 0–40, 40 samples, and a verified final checksum.

The required scope literal, `engine-migration-scope-v1`, cannot currently initialize that authority:
the existing seed validator only accepts exactly five lowercase ASCII words. The checked-in
[`PB-ENGINE-COMPARE-1.authority-capture.json`](./spikes/godot-web/fixtures/PB-ENGINE-COMPARE-1.authority-capture.json)
records the clean baseline commit `abef6155172667ff68bc445ff1083c342749b1b5`, the literal input,
and the precise rejection. The tool refuses to invent a replacement. A future paired comparison
needs an approved, recorded normalization before it can claim a canonical fixture or checksum
stream.

## Payload record

The build emits seven startup files and no third-party runtime origin. Source maps are excluded, as
the parent scope requires. The values below are the reproducible accounting method from
`measure-web-build.mjs`: each emitted file independently compressed with gzip level 9 (mtime zero)
and Brotli quality 11. Actual HTTP `Content-Encoding` remains a server choice.

| Payload | Uncompressed | Gzip accounting | Brotli accounting |
| --- | ---: | ---: | ---: |
| `index.wasm` | 39,513,091 B | 10,054,500 B | 7,094,628 B |
| `index.pck` | 151,660 B | 103,373 B | 94,466 B |
| HTML, loader JS, splash, and two audio worklets | 315,559 B | 92,986 B | 83,352 B |
| **Total** | **39,980,310 B (38.13 MiB)** | **10,250,859 B (9.78 MiB)** | **7,272,446 B (6.94 MiB)** |

There is no Pixi paired payload in this spike, so no claim about the parent scope’s +20% / +750 KiB
download gate is possible. The 38.13 MiB uncompressed WebAssembly payload is an immediate risk that
must be compared with an identical production shell and delivery setup before a migration can be
considered.

## Startup, frame, and input record

The exported HTML has a progress overlay. Once Godot has built the scene, installed the UI and
input handling, and queued its first JavaScript bridge request, the bridge acknowledgement includes
a `performance.now()` startup value and presents it in the HUD. This is instrumentation, not an
observed browser first-playable result.

`main.gd` holds a 120-second rolling diagnostic window for display-loop deltas, p95/p99, counts over
33.333 ms (long) and 50 ms (severe), plus input-callback-to-next-display-loop p95. It also labels
the parent trace’s 0–30 keyboard, 30–60 pointer, 60–90 touch, and 90–120 mixed phases. These values
are intentionally labelled **diagnostic** in the UI:

| Parent measurement | Spike status |
| --- | --- |
| L40 p95 ≤ 18.667 ms; p99 ≤ 33.333 ms; long ≤ 1.0%; severe ≤ 0.1% | Instrumented only; no controlled desktop/Android/iPhone trace collected. |
| L100 p95 ≤ 25 ms; p99 ≤ 50 ms; long ≤ 5.0%; severe ≤ 1.0%; no visible frame > 200 ms | Instrumented only; no controlled trace collected. |
| Keyboard/pointer/touch physical input-to-photon p95 ≤ 50 ms, p99 ≤ 75 ms | Not measured. Engine callback-to-next-display is not photon timing. The required 240 fps-or-better capture is absent. |
| Solo accepted action p95 ≤ 125 ms / p99 ≤ 175 ms; room p95 ≤ 300 ms / p99 ≤ 400 ms under the specified shaper | Not measured. The spike has no real Worker/RoomClient transport. |
| Five-run cold first-playable p95 ≤ 5.0 s | Not measured. No fresh-profile browser matrix was available. |
| Main-thread long tasks, memory, lifecycle, reconnect, accessibility parity | Not measured and not claimed. |

The in-app browser control surface was unavailable in this task environment, so no live browser
round-trip, browser start time, pointer/touch trace, or visual result is reported as observed. The
export parses, imports, packs, and runs headlessly; the Web bridge itself remains a deliberately
small runtime check for the next developer who opens the standalone build.

## Official Web and mobile constraints

The implementation and risk record use the current official Godot documentation:

- [Godot’s release archive](https://godotengine.org/download/archive/) identifies 4.7.1 as the
  current stable 4.x release when this spike was made.
- [Exporting for the Web](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html)
  requires WebAssembly and WebGL 2.0. Web exports use Compatibility; Forward+/Mobile and WebGPU are
  not available. Safari/WebGL 2 has known caveats.
- That guide identifies single-threaded export as the default/preferred mode since Godot 4.3. Thread
  support requires full cross-origin isolation and compatible server headers; avoiding it is both
  lower-risk and better for macOS/iOS compatibility here.
- Mobile Web is materially slower than native and needs payload/feature optimization. The guide also
  says an inactive browser tab pauses process callbacks; that is a direct risk for authoritative
  networking and reconnect behavior.
- Browser networking is limited to HTTP, WebSocket client, and WebRTC, with same-origin restrictions
  for HTTP APIs. A later room integration must retain the existing same-origin TypeScript
  `RoomClient` rather than move protocol logic into Godot.
- [JavaScriptBridge](https://docs.godotengine.org/en/stable/classes/class_javascriptbridge.html) is
  Web-export-only. Official templates enable it, and callbacks must retain their bridge reference
  and receive exactly one argument array—the pattern used by this spike.

## Integration friction and unresolved risks

1. **Seed contradiction:** the scope’s literal seed is not accepted by the authoritative engine.
   The capture record is blocked until a canonical five-word normalization is approved.
2. **Not a valid migration comparison yet:** the production React shell, accessibility mirror,
   Worker/RoomClient, real network timing, full DOM, and lifecycle behavior are deliberately absent.
   Replacing them with Godot controls would invalidate PB-ENGINE-COMPARE-1.
3. **Bridge proof is narrow:** the same-origin JavaScript bridge is implemented and packaged, but it
   is not a WebSocket transport and has not been exercised against the production server. The future
   host adapter must validate schema/revision data in TypeScript before Godot sees it.
4. **Performance remains unknown:** this uses individual `Node3D` instances and proof assets, not
   batching, culling analysis, a paired Pixi run, or real mobile hardware. The emitted WASM payload
   is large enough to make download/startup a likely concern.
5. **Web/mobile behavior remains unqualified:** no actual Android Chromium or Mobile Safari run,
   orientation change, context recreation, background/resume, touch trace, or physical latency
   capture was performed.
6. **Build integration is intentionally absent:** the production build/release contract remains
   untouched. A later scoped change may mount this adapter behind a development-only selector only
   after the fixture and full React DOM are available.

This spike therefore provides a runnable 3D presentation and integration seam, not evidence to
migrate the production renderer and not authorization to deploy.
