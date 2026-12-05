# Plantboy engine-client architecture

## Status

Godot 4.7.1-stable is an experimental browser presentation backend selected by
`ENGINE_MIGRATION_DECISION.md`. PixiJS 8.12.0 remains the production default and immediate
fallback. Milestone M2 adds the browser-playable Meadow vertical slice and the bounded L40
comparison harness. It does not authorize a production cutover, remove Pixi, or move gameplay
into Godot.

The implementation has two first-class source components:

- `packages/engine-client` owns the browser scene-port contract, backend selection, the Pixi
  adapter, and the versioned TypeScript-to-Godot bridge.
- `engine/godot` owns the pinned Godot project, canonical-asset staging, presentation-only
  GDScript, and the reproducible headless Web export.

## Ownership

| Concern | Authoritative owner | Engine access |
| --- | --- | --- |
| Deterministic simulation, fixed-point math, clocks, PRNG, collisions, economy, hazards | Existing TypeScript simulation at 20 Hz | None; Godot receives sampled presentation consequences only |
| Solo authority | Existing dedicated browser Worker and `SoloClient` | No Worker access |
| Room authority, ordered transport, ACK/resync, reconnect | Existing Node authority, `RoomClient`, MessagePack, and same-origin WebSocket | No socket or protocol access |
| Profiles, checkpoints, revisions, checksums, pause persistence | Existing IndexedDB/SQLite packages and shell lifecycle | No persistence access |
| Keyboard, pointer, wheel, touch, focus, remapping, normalized `InputAction` values | Existing React/TypeScript handlers | No engine input callback and no command output |
| Accessible controls, mirror, live regions, settings, touch dock | Existing React shell | Godot replaces no DOM |
| Presentation sampling, delay, camera/projection, screen-to-tile | Browser accepts/timestamps authority samples and owns `CameraController`; the v2 receiver may buffer presentation records only | Receives accepted samples and the 33 ms solo / 100 ms room delay; no authority ownership |
| Canvas resources, Godot scene nodes, materials, lighting, drawing | Selected `BrowserScenePort` backend | Godot's only ownership surface |

Destroying, failing, or recreating the Godot runtime cannot change authority state, request an
authority/transport resync, write a save, or emit a command. Bridge v2 may request only a full
presentation snapshot to repair its renderer state. The shell mounts Pixi against the newest
accepted read model if the candidate cannot continue.

## Browser scene port

Both backends implement the same lifecycle:

```ts
interface BrowserScenePort {
  mount(host: HTMLElement): Promise<SceneMountResult>;
  accept(model: PresentationReadModel, receivedAtMs: number): void;
  present(displayTimeMs: number): void;
  diagnostics(): BrowserSceneDiagnostics;
  screenToTile(clientX: number, clientY: number): TileCoordinate;
  setHoverTile(tile: TileCoordinate | undefined): void;
  resize(widthCssPx: number, heightCssPx: number, dprCap: 2): void;
  suspend(): void;
  resume(): void;
  destroy(): void;
}
```

`GameCanvas` owns the visible `requestAnimationFrame` loop and sends authority deliveries to
`accept`. Pixi uses that loop instead of an independent ticker. The Godot adapter, in contrast,
accepts authority-cadence state/control messages and lets the engine own eligible per-render
interpolation. The bridge-v2 producer retains a small TypeScript `PresentationBuffer` only for the
shell-owned camera path and advances the shared `CameraController` once per accepted authority
sample, never on display frames; it sends accepted authority samples and the configured 33 ms solo /
100 ms room presentation delay to Godot. A Godot `present()` display-frame call is bookkeeping only.

## Render-loop ownership

Pixi keeps host-driven `requestAnimationFrame` presentation: the browser `present()` call samples
the delayed presentation buffer, advances the shared `CameraController`, and paints the scene.

Godot is the opposite: the engine owns eligible per-render interpolation. The browser delivers
accepted authority samples and bounded controls at authority cadence (~20 Hz), and Godot's own
`_process` loop advances a delayed presentation clock from those samples, interpolating eligible
camera, position, and opacity values between the latest valid authority pair. Discrete
resource/state/frame/animation/facing/palette/visibility boundaries change only when the delayed
clock reaches their authority sample time. A browser display frame therefore never samples the
presentation buffer, advances the shared camera, stringifies records, performs a synchronous Godot
crossing, or causes a full scene apply for the Godot backend.

The shared `CameraController` remains the browser's screen-to-tile source and is advanced once per
accepted authority sample toward the delayed local actor; Godot renders the same authority-cadence
camera states and interpolates them at its own frame rate. This preserves the shared camera and
pointer-mapping semantics without duplicating display-loop ownership.

## `plantboy-godot-bridge-v2`

The browser installs one instance-scoped `window.PlantboyGodotBridge`; Godot registers one retained
callback and unregisters it on destruction. The v2 producer sends one bounded stable-ID snapshot,
then sorted create/update/remove deltas only from newly accepted authority samples (normally
20 Hz). Resize, pointer targeting, and lifecycle use bounded control messages. All lanes share one
contiguous sequence, and Godot display-frame `present()` work never stringifies, crosses JSON,
samples the browser presentation buffer, or advances the browser camera.

Snapshots and deltas include authority tick/schema, acceptance timestamp, presentation delay,
camera, viewport, focus/hover/urgent targeting, reduced motion, and ordered events. Run changes,
resume, and an explicit receiver `resync_request` use atomic full snapshots. Resync is strictly a
presentation-state repair; it cannot touch the Worker, room transport, simulation, persistence, or
input path. Exact shapes, bounds, failure rules, diagnostics, and receiver obligations are in
[`GODOT_BRIDGE_PROTOCOL.md`](GODOT_BRIDGE_PROTOCOL.md).

The producer reports total calls, full snapshots, deltas, controls, create/update/remove counts,
UTF-8 bytes, encode time, synchronous crossing time, resyncs, and producer-plus-receiver rejects,
while retaining the renderer-neutral comparison counters. Version, sequence, cursor, shape,
numeric, string, count, byte, call-rate, and re-entrancy violations fail the candidate closed.

The v2 receiver validates each message before mutation, maintains one bounded authoritative record
map, applies stable-ID creates/updates/removes incrementally, and keeps no more than eight
authority-stamped timeline values per changed record. Its presentation loop interpolates eligible
position and opacity values at the configured delay while discrete resource/state/frame/animation/
facing/palette/visibility boundaries stay on authority samples. Unchanged static records are not
validated or rebuilt on display frames. Sequence or base-tick gaps freeze deltas until one bounded
full resync replaces renderer state; fatal incompatibility hides the candidate and invokes the
browser's Pixi fallback without touching authority.

The receiver maps the real production read model onto the eight canonical proof GLBs: Meadow
ground, dry tilled soil, Plantboy, the proof well/structure, and four Sproutling lifecycle forms.
Bounded procedural geometry supplies warnings, pickups, VFX, and target rings where the proof pack
has no GLB. Godot pools nodes per resource, updates only dirty record properties, culls against the
shell camera with a fixed margin, seeks proof animation clips from delayed display time and
authority state tokens, applies actor palette cues, and consumes each ordered visual event once.
Its `_process` loop owns delayed presentation only; it has no input handler, gameplay physics, RNG,
networking, persistence, command output, or audio authority. Its metrics lane exposes engine-owned
render-loop counters so a later comparison can prove Godot stayed active (`renderFrameCount`,
`lastRenderFrameTimeMs`), consumed every ordered event once (`acceptedAuthorityMessages`,
`acceptedEventCount`, `appliedEventCount`, `lastEventSequence`), interpolated from the latest valid
authority pair (`lastRenderBeforeAuthorityTick`, `lastRenderAfterAuthorityTick`,
`lastRenderSampleTimeMs`), and never advanced discrete state before its authority sample time
(`discreteStateApplyCount`, `lastDiscreteStateSampleTimeMs`, `discreteStateEarlyApplies`).

## Playable vertical-slice loop and controls

Normal `/game-next` play uses the same `ProductionShell` as Pixi. `GameCanvas` normalizes input,
then `ProductionShell` sends movement and contextual intent to the real `SoloClient` Worker or
`RoomClient`. Plant, water, tend, harvest, healthy-uproot, device, and movement results return only
through canonical snapshots and ordered events. Godot renders those consequences; it never
predicts or completes a gameplay action. Existing TypeScript audio maps the same accepted events
to cues, while Godot adds only visual animation and event pulses.

The React HUD, quota, Vitality, context card, accessibility mirror, live regions, settings, and
touch dock remain mounted and screen-reader-readable. All keyboard entries below remain
user-remappable through the existing profile settings.

| Input | Default behavior |
| --- | --- |
| `W`/arrows, `S`, `A`, `D` | Move up, down, left, and right |
| `Space` | Perform the authority-selected contextual action |
| `1`–`6`, `Q`, `E` | Select or cycle the seed belt |
| `R`, `F`, `T` | Activate the two card slots or a manually triggered device |
| `G`, `H`, `Escape` | Emote, hold/toggle Hail Parasol, or pause |
| `-`, `=` | Step camera zoom through 2, 3, and 4 |
| Pointer | Hover targets immediately; click acts; wheel cycles the belt; Ctrl/Command-wheel zooms |
| Touch canvas | Drag the virtual movement gesture, tap to act, pinch to zoom, hold a healthy plant to uproot, or rest two fingers for emotes |
| Touch dock | Floating stick plus Act, Parasol, Pause, and Emote buttons; one-hand mirroring and CSS safe-area insets remain active |

## `PB-ENGINE-COMPARE-1` milestone instrumentation

M2 commits one immutable, backend-neutral L40 fixture under
`engine/godot/fixtures/PB-ENGINE-COMPARE-1/`. It contains 2,700 authority-derived 20 Hz samples
(15 seconds warm-up plus 120 seconds measured), 171 complete static presentation records including
the canonical 140 ground tiles, and exactly 40 dynamic records: 2 actors, 25 plants, 6 devices,
3 hazards, 2 pickups, 1 VFX, and 1 indicator. The scope's invalid literal seed is repaired by a
domain-separated SHA-256 derivation into the simulation's fixed five-word vocabulary; the fixture
records the requested literal, normalized seed, derivation digest, revisions, every snapshot
checksum, and a verified final checkpoint restore. The render-only composition fallback is
explicitly labeled and affects only the entity array.

The adjacent exact input trace is shared by both adapters. The comparison route applies it through
the existing normalized `InputAction` and production handler path after the warm-up. These strict
URLs select the same stream, shell, timestamps, trace, delay, and collector:

```text
/game-next?fixture=PB-ENGINE-COMPARE-1&tier=L40&backend=pixi&delay=solo
/game-next?fixture=PB-ENGINE-COMPARE-1&tier=L40&backend=godot&delay=solo
```

Use `delay=room` for the declared 100 ms room-shaped renderer subpass. The browser verifies the
fixture manifest, compressed stream, decompressed stream, and input-trace hashes before replay.
The hash-qualified stream must be served as stored `application/gzip` bytes without
`Content-Encoding`; a transparently decoded or mislabeled response is rejected. Replay uses one
shared epoch and routes all 2,700 samples, all 1,122 normalized inputs, and all 246 ordered
presentation events through the selected `BrowserScenePort` in fixture order, including overdue
samples after a delayed display frame.

`window.PlantboyEngineComparison.capture()` returns schema 2 with raw visible RAF timestamps,
p95/p99/max, long/severe-frame counts, long tasks, requested and actual backend transitions,
explicit fallback state, raw authority/input/event/visibility ledgers, periodic diagnostics, final
diagnostics, and immutable fixture and artifact identity. `status` becomes
`measured-window-complete` only when the
requested backend remains active, foreground RAF coverage spans the full measured window, every
fixture sample/input/event is accounted for, and backend-specific bridge invariants pass. Otherwise
it fails closed as `measured-window-invalid`; `.download()` saves the same JSON. The exact acceptance
relationships and foreground-target rules are recorded in
`ENGINE_VERTICAL_SLICE_REPAIR_CAPTURE.md`. Captures self-label as
`exploratory-only-environment-manifest-incomplete` whenever the required physical device, display,
browser graphics, network/cache, memory, and latency fields are unavailable. Such a capture cannot
approve migration or establish that Godot is smoother. The three-pair L40/L100 reference-device
matrix, physical latency, startup, memory, lifecycle, and cutover decision remain later milestones.

## Route, flag, and recovery

- `/`, `/r/:roomCode`, and missing or unknown configuration select Pixi.
- `/game-next` requests the bridge-v2 Godot artifact inside the complete production React shell;
  any manifest, startup, bridge, or fatal receiver failure mounts Pixi.
- During local development only, `VITE_PLANTBOY_SCENE_BACKEND=godot` selects Godot on the normal
  route; `pixi`, missing, and unknown values resolve to Pixi.
- Godot payload files are fetched only after the candidate route/flag mounts a game canvas.
- Manifest, loader, compatibility, startup, bridge, cap, and fatal runtime failures destroy the
  candidate and mount Pixi with an accessible status message. Authority and persisted state stay
  alive throughout the fallback.
- The comparison host records requested backend, actual mounted backend, lifecycle transitions,
  and a bounded fallback reason separately. A capture that observes fallback or backend mismatch is
  invalid even though the safe Pixi recovery remains interactive.
- Suspend sends one lifecycle message and zero presentation frames while hidden. Resume resets
  display timing without changing Worker, room reconnect, or checkpoint behavior. Every lifecycle
  method is idempotent and mount has a 30-second bound.

## Engine and export pin

- Engine: Godot `4.7.1-stable`.
- Renderer: Compatibility (`gl_compatibility`), WebGL 2, orthographic 3D.
- Web threading: single-threaded (`variant/thread_support=false`).
- Extensions/PWA/cross-origin isolation: disabled.
- Canonical asset coordinates: glTF 2.0, one meter per tile, +Y up, +Z forward.
- Editor and template URLs plus SHA-512 values: `engine/godot/toolchain/godot-4.7.1.json`.

The committed bootstrap currently pins the official macOS universal editor. It uses a
repository-local `.toolchain` cache and self-contained editor data; it does not mutate a global
Godot installation.

From a pinned Node/npm environment at the repository root:

```sh
npm run engine:godot:export
npm run engine:godot:check
npm run build
```

`engine:godot:export` verifies and stages the canonical GLB hashes, imports them headlessly,
exports the single-threaded Web target, hashes every emitted file, and publishes it under
`apps/web/vendor/godot/4.7.1/<artifactRevision>/`. The adjacent `manifest.json` records engine,
renderer, bridge, toolchain hashes, source commit, artifact revision, byte counts, and emitted-file
hashes. Generated `.godot`, `.toolchain`, GLB `.import` sidecars, and temporary export directories
are ignored; canonical project, script UID, and GLB inputs are tracked.

The ordinary build validates the committed Godot manifest/hashes and the comparison fixture but
does not download or run the Godot editor. Vite copies the artifact family to
`/engine/godot/4.7.1/` and the fixture to `/engine-fixtures/PB-ENGINE-COMPARE-1/` in the existing Web
distribution. Fastify serves mutable manifests with `no-store`, immutable payload files with
one-year immutable caching, Wasm as `application/wasm`, JavaScript as JavaScript, PCK as
`application/octet-stream`, and stored fixture `.json.gz` files as `application/gzip` without a
`Content-Encoding` header, plus same-origin resource policy and normal static range behavior. The
existing Docker build still produces one Node process, one port, one SQLite writer, and one Web
distribution; no engine CDN, process, port, database, or manual deployment path is added.

## Deliberate non-goals

This vertical slice does not implement the full 3D content roster, claim parity or performance,
change the production renderer default, modify MessagePack/WebSocket contracts, migrate saves,
delete Pixi, deploy, or approve cutover. Those remain gated by the later milestones in
`ENGINE_MIGRATION_DECISION.md`.
