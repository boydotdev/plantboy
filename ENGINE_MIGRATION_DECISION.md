# Plantboy browser engine migration decision

DECISION=GO_GODOT

- Decision date: 2026-08-05
- Decision scope: experimental browser-renderer implementation; production cutover remains gated
- Authoritative resume override: Will message `#4962`
- Supersedes: the historical STOP committed as `8c9cf9cec333a66a287fb2bc1195afd7f5ee396c`
- Selected candidate: Godot 4.7.1-stable
- Candidate render path: Godot Compatibility renderer, WebGL 2, orthographic 3D
- Candidate threading: single-threaded Web export
- Production default and rollback backend: PixiJS 8.12.0, WebGL preferred
- Comparison contract: `ENGINE_MIGRATION_SCOPE.md`, workload `PB-ENGINE-COMPARE-1`
- Scope commit: `d04489d7f59acd85dca7b44bd52b99d05678504a`
- Godot spike commit: `03ce4ed6f80b90a00486eae412a9adeab4006278`
- Unity spike commit: `ea3ab932579d3eda435443b0d5483425e55b581d`
- Rerun source base containing the historical downstream gates: `0e0384bd4b9254cad2cd0620aa6250141b54b0e4`

## Decision

Select Godot 4.7.1-stable for Plantboy's experimental browser-renderer implementation chain.
Build the engine foundation, playable vertical slice, presentation/content coverage, Web
optimization, product parity, and reversible release integration needed to measure a real
candidate. Preserve Pixi as the production default and immediate fallback until the later paired
performance and cutover gates pass.

This is a concrete implementation selection. Missing paired performance evidence remains a
material risk, but it no longer prevents constructing the candidate needed to obtain that
evidence. Downstream implementation tasks must execute their Godot branch instead of treating the
historical STOP, `ENGINE_VERTICAL_SLICE_GATE.md`, or `ENGINE_CUTOVER_DECISION.md` as an instruction
to no-op. Those later documents accurately describe what was absent at their evaluated commits;
they must be rerun after the implementation exists.

The authorization is deliberately narrow. Godot replaces only the browser canvas presentation
backend behind `BrowserScenePort`. The deterministic TypeScript simulation, content, solo Worker,
room server and protocol, persistence, normalized input, audio semantics, and React accessibility
shell remain authoritative. No migration may move those responsibilities into Godot merely to
simplify the renderer.

GO does **not** make Godot the production default, approve removal of Pixi, or claim that Godot is
faster. It authorizes the actual implementation chain required to answer those questions. A later
gate may still hold cutover or abandon the candidate if it cannot beat the paired Pixi baseline
within the browser, accessibility, payload, memory, lifecycle, and release constraints.

## Selection basis

The rerun requires a concrete experimental engine even though the formal comparison matrix is
incomplete. Under that instruction, selection is based on demonstrated build feasibility,
integration risk, licensing and CI burden, browser-operational fit, and the cost of producing the
missing evidence. Godot wins that risk-adjusted implementation choice.

1. **Godot produced a real pinned Web export.** The 4.7.1 editor and templates have official URLs
   and SHA-512 pins, the bootstrap is self-contained, headless export completed, and native
   headless startup reached 120 frames. Unity source was written but no Editor, Web Build Support
   module, license, compiled player, or player payload existed.
2. **Godot's Web configuration fits the existing origin and headers.** Compatibility/WebGL 2 and
   a single-threaded export require neither COEP nor a second origin, process, or port. It can live
   beside the Vite application in the existing Fastify/Docker service.
3. **Godot has the smaller licensing and CI surface.** Its engine is MIT-licensed and the headless
   export toolchain can be hash-pinned without seat activation. Unity adds proprietary eligibility,
   editor-license provisioning, IL2CPP/Web Support installation, and package/editor lifecycle.
4. **The neutral GLB pipeline already imports in Godot.** All eight canonical proof assets are
   engine-neutral glTF 2.0.1 and imported in the spike without changing their source hashes.
5. **Godot's unresolved costs are measurable from a working artifact.** Its startup set and build
   times are known, and its browser bridge exists in minimal form. Unity's equivalent player costs
   are entirely unknown. Choosing Unity would first require solving toolchain and license access
   before any product integration could begin.
6. **Godot keeps the experimental surface compact.** GDScript and the engine scene graph remain a
   presentation-only layer. Unity would add C#, a second managed garbage-collected runtime,
   IL2CPP, glTFast, editor packages, templates, and license state to solve the same narrow renderer
   problem.

Godot therefore has the shortest credible path to an integrated, measurable candidate. That is a
foundation decision, not a substitute for the later performance gate.

## Evidence ledger and honest uncertainty

Unavailable measurements are not counted as favorable. They are explicit acceptance risks for
the implementation and cutover milestones.

| Evidence | Existing Pixi route | Godot 4.7.1 | Unity 6000.3.19f1 | Selection implication |
| --- | --- | --- | --- | --- |
| Browser frame pacing | Production source exists; no paired `PB-ENGINE-COMPARE-1` baseline was collected | No desktop, Android, or iPhone L40/L100 trace | No Web player and no trace | Unknown for both; must be measured after Godot integration |
| Physical input-to-photon | Not collected | Not collected | Not collected | Unknown; TypeScript input ownership is preserved to contain risk |
| Browser cold/warm startup | No paired first-playable capture | Not collected | Not collectable without a player | Unknown; Godot has the only artifact that can be integrated and measured |
| Browser memory/remount retention | Not collected | Not collected | Not collected | Unknown; hard later gate |
| Export/build | Existing npm/Vite/Fastify path is reproducible | First import/export 86.06 s; cached source export 67.09 s | No editor/toolchain execution | Godot wins build feasibility |
| Export bytes | No paired through-first-playable total | 39,980,310 raw; 10,250,859 gzip; 7,272,446 Brotli across seven startup files | Player/framework/data/WASM unavailable | Godot payload is a serious known risk; Unity risk is unbounded |
| Proof GLBs | Same canonical pack available | Imported unchanged | Source prepared for the same pack | Asset source compatibility is a tie |
| Browser/mobile execution | Existing product route only | Standalone Web build not run on the required matrix | No player | No candidate support gate passed |
| Accessible production shell | Present with Pixi | Not integrated in spike | Not integrated in spike | Mandatory implementation work, not optional benchmark work |
| Same-origin room and persistence seams | Production TypeScript owns them | Not exercised in spike | Not exercised in spike | Keep them outside either engine |

The Godot export byte total is not a paired first-playable result, because it does not account for
the integrated React route, removed Pixi bytes, Worker, manifests, staged content, HTTP transfer,
or caching. It is nevertheless large relative to the comparison contract's maximum candidate
increase of both 20% and 750 KiB. The implementation chain must attack and measure this risk; it
must not hide the runtime behind an uncounted preload or third-party origin.

The standalone scenes are not performance-comparable. They use different static records, dynamic
asset mixes, scene construction, inputs, local presentation generators, and DOM work. Neither
consumes the canonical production `PresentationReadModel` stream. Their diagnostics establish
feasibility only, so this decision does not rank frame pacing, latency, startup, or memory that was
never observed.

## Required comparison across product constraints

| Criterion | Godot selection assessment | Unity rejection assessment | Required implementation response |
| --- | --- | --- | --- |
| Observed frame pacing | Unmeasured; no inferred advantage | Unmeasured and no runnable player | Integrate the identical route first, then run the declared paired L40/L100 gate |
| Input latency | Manual spike input only; no physical measurement | Legacy Unity input and host messages only; no physical measurement | React/TypeScript remains the sole normalized-input owner; measure the full bridge path later |
| Startup/payload/memory | Working export with known 7.27 MB Brotli startup set; startup and memory unknown | Entire player payload, startup, and memory unknown; configured 64 MiB heap is not an observation | Stage Godot content, preserve same-origin caching, instrument first playable and memory, and keep Pixi rollback |
| Desktop browser support | Official Web export uses WebAssembly/WebGL 2 Compatibility; actual Plantboy matrix unrun | Official Web platform also targets major WebGL 2/64-bit Wasm browsers; actual product matrix unrun | Treat vendor matrices as feasibility only; gate real desktop browsers |
| Mobile browser support | Single-thread is Godot's preferred/default Web mode and avoids isolation headers; Android/iPhone unrun | Official mobile browser support exists; Android/iPhone unrun | Gate real Android Chromium and iPhone Mobile Safari before cutover |
| Touch | Godot spike has scene-local pointer/touch behavior, not the production gesture contract | Unity spike has touch/pinch/hold/emote scaffolding, not the production gesture contract | Keep stick, tap, pinch, hold, emote, focus, and 44 px targets in React/TypeScript |
| Accessible DOM | Standalone host omits the React accessibility shell | Standalone host omits it; Unity also captures whole-page keyboard by default unless disabled | Candidate must render inside the unchanged production shell and never replace semantic DOM with engine UI |
| Same-origin WebSocket | Godot Web can coexist with browser WebSocket clients, but no reason exists to bridge the room protocol | Unity Web networking also relies on browser APIs, with no demonstrated benefit | `RoomClient` retains same-origin URL, MessagePack, revisions, ACK/resync, identity, and reconnect |
| IndexedDB | Godot documents `user://` via IndexedDB, but using it would duplicate Plantboy persistence | Unity Data Caching uses IndexedDB for build data, not Plantboy checkpoints | Existing TypeScript stores retain profile/checkpoint/version/checksum/lifecycle ownership |
| JavaScript/Wasm bridge | Minimal `JavaScriptBridge` JSON callback round trip exists; cost unmeasured | `.jslib`/`SendMessage` and JSON parsing exist; cost unmeasured and adds C# allocations/GC | Use the bounded Godot bridge contract below and instrument it as part of frame/latency traces |
| Headless CI/export | Editor/templates/URLs/hashes and export script are working | Exact source pins exist but licensed Editor/Web Support execution is absent | Promote the existing Godot bootstrap into a clean, noninteractive build step |
| Licensing | MIT engine; include required engine and third-party notices | Proprietary editor/runtime terms; Unity Personal eligibility and build-seat operation require continuing administration | Godot minimizes ongoing compliance and CI state |
| Node/Docker fit | Single-thread output can be served by current Fastify origin without new headers/services | Theoretically same for single-thread output, but final player/Vite integration is unproved | Emit into the one Vite distribution and keep one Node process, port, SQLite writer, and release command |
| Long-term maintainability | Adds GDScript and Godot scenes/import metadata only in a presentation adapter; open toolchain and source reduce lock-in | Adds C#, IL2CPP, editor modules, packages, templates, glTFast, license state, and a second managed runtime | Keep Godot code renderer-only, schemas versioned, generated imports disposable, and Pixi shippable |

## Selected architecture

### Ownership boundary

| Concern | Authoritative owner | Godot access |
| --- | --- | --- |
| Deterministic simulation, clocks, fixed-point math, PRNG, commands, collisions, economy, hazards | Existing TypeScript simulation at 20 Hz | Read-only presentation consequences; never engine physics, RNG, timers, or reducers |
| Content, tuning, IDs, revisions, checksums | Existing TypeScript packages and manifests | Generated presentation lookup keyed by existing IDs; fail closed on unknown versions |
| Solo authority | Existing dedicated browser Worker | No direct Worker access |
| Rooms, protocol, reconnect, event ordering | Existing `RoomClient`, MessagePack protocol, Node authority, and server | No socket or protocol access |
| Profile/checkpoint/room persistence | Existing IndexedDB and SQLite packages | No persistence access |
| Keyboard, pointer, wheel, touch, focus, remapping | Existing React and TypeScript handlers | Receives presentation state only; screen-to-tile stays in the TypeScript adapter using the shared projection/camera contract |
| Accessible controls, mirror, live regions, settings, touch dock | Existing React shell | No Godot UI replacement and no hidden duplicate controls |
| Audio semantics | Existing event-driven TypeScript audio package | Optional visual timing only; no audio authority |
| Canvas resources, 3D scene nodes, materials, culling, animation playback, drawing | Godot renderer adapter | Sole new ownership surface |

The engine adapter must reconstruct all of its state from the newest accepted presentation model,
timestamps, and immutable asset tables. Destroying and recreating the Godot instance may not
change authority state, submit a command, force a room resync, or require a save migration.

### Engine, renderer, camera, and threading pin

- Use exactly Godot `4.7.1-stable` and the editor/export-template URLs and SHA-512 hashes in
  `spikes/godot-web/toolchain/godot-4.7.1.json`. An engine upgrade is a separate measured change.
- Use `gl_compatibility`, WebGL 2, and the Compatibility renderer. Do not use Forward+, Mobile,
  WebGPU, GDExtension, or native plugins in the browser candidate.
- Export single-threaded with `variant/thread_support=false`. Do not add COEP, SharedArrayBuffer,
  or cross-origin-isolation requirements. The solo authority remains in its existing Web Worker;
  renderer threading does not change simulation concurrency.
- Use an orthographic `Camera3D` and the proof pack's one-meter tiles, +Y up and +Z forward. Match
  the production 2:1 isometric composition, zoom 2/3/4 semantics, DPR cap of 2, camera bounds,
  screen-to-tile outcomes, sorting/readability, and reduced-motion behavior.
- Use core glTF metallic-roughness materials and deliberate Godot lighting/shadows as derived
  presentation choices. No gameplay collision, navigation, placement, reachability, or line-of-
  sight may use Godot physics.
- Drive visible presentation from browser display frames. Do not install an independent gameplay
  fixed-update loop or let engine animation advance discrete authority tokens.

### BrowserScenePort and JavaScript/Wasm bridge envelope

The React shell owns one `BrowserScenePort` implementation per backend. Pixi and Godot implement
the same lifecycle:

```ts
interface BrowserScenePort {
  mount(host: HTMLElement): Promise<SceneMountResult>;
  accept(model: PresentationReadModel, receivedAtMs: number): void;
  present(displayTimeMs: number): void;
  screenToTile(clientX: number, clientY: number): TileCoordinate;
  setHoverTile(tile: TileCoordinate | undefined): void;
  resize(widthCssPx: number, heightCssPx: number, dprCap: 2): void;
  suspend(): void;
  resume(): void;
  destroy(): void;
}
```

Pin the first integrated bridge as `plantboy-godot-bridge-v1`:

- TypeScript owns `PresentationBuffer`, monotonic display timestamps, the 33 ms solo delay, the
  100 ms room delay, local reconciliation, discrete-token timing, and construction of the sampled
  presentation frame. Godot receives no snapshots, deltas, commands, or persistence records.
- Send at most one inbound presentation message per visible `requestAnimationFrame`, capped at
  120 calls per second. Use a single latest-value slot: never queue frames, and discard a superseded
  visual sample before crossing the bridge.
- The initial foundation may use versioned JSON because that extends the proven bridge with the
  least machinery. Each message carries protocol version, monotonically increasing presentation
  sequence, display timestamp, camera state, and bounded render records using existing IDs. It
  must be rejected on unknown version, invalid shape, non-finite number, or entity-cap overflow.
- Godot may send only ready/error/metrics; it sends no per-frame state upstream and never creates
  an `InputAction` or command. The TypeScript adapter implements screen-to-tile from the shared
  projection/camera state. Input remains on the direct React/TypeScript-to-authority path.
- Hidden/suspended documents send zero presentation frames. Mount, resume, resize, and destroy are
  idempotent; callbacks are retained and released explicitly so stale Godot instances cannot
  receive frames.
- Instrument call count, serialized bytes, encode time, bridge/callback time, Godot parse/apply
  time, allocations, GC/long tasks, and dropped/superseded samples. The implementation budget is
  bridge encode/cross/parse/apply p95 at most 2 ms at L100 and no bridge-caused 50 ms long task.
  This is a gate target, not an observed result.
- Optimize the transport only from traces. A typed-array or binary bridge must retain the same
  ownership, sequence, bounds, and fail-closed semantics and requires a version bump; shared memory
  and threads are out of scope.

Godot owns reusable scene resources and applies sampled render records. It may pool nodes, batch
meshes, cull, choose LODs, cache materials, and play presentation clips from the supplied display
time. It may not keep hidden gameplay state or interpolate discrete state independently.

### Asset pipeline pin

- Canonical 3D source remains Blender 5.2.0 LTS and the repository's
  `plantboy_gltf_core_v1` exporter/validator profile.
- Canonical delivery inputs remain glTF 2.0.1 GLBs with +Y up, +Z forward, one meter per tile,
  core metallic-roughness PBR, and source manifests/sidecars carrying existing asset IDs,
  placement, sockets, LOD, collision-as-presentation, and animation metadata.
- The eight proof GLBs remain byte-identical. Godot `.import` files, `.godot/imported`, material
  overrides, mesh batches, texture transcodes, and `.pck` contents are derived artifacts and never
  replace Blender, GLB, or manifest sources of truth.
- Add a deterministic manifest-driven staging step that copies approved canonical GLBs into the
  Godot project and produces an ID-to-resource table. It must fail on missing/extra IDs, hash
  mismatch, unsupported extension, revision mismatch, or incomplete content mapping.
- Expand from the proof pack to the complete player, plant-state, world/biome, device, hazard,
  pickup, VFX, indicator, selection, warning, urgent-target, shadow, and construction presentation
  roster through downstream asset milestones. Preserve all current semantic states even where the
  visual becomes 3D.
- Compression, mesh merging, atlasing, LOD generation, staged loading, and delivery variants occur
  only as reproducible derived steps. Retain canonical GLBs and prove that optimization does not
  alter IDs, anchors, animation meaning, or readability.

### Build and export shape

Keep the existing release topology and make Godot another immutable asset family inside it:

1. Pinned Node 24.11.1 and npm 11.6.2 remain the root build environment.
2. A deterministic `npm run engine:godot:export` code-generation job invokes the existing
   bootstrap, downloads/verifies the exact editor and templates into a cacheable repository-local
   toolchain directory, and exports noninteractively.
3. That job writes the loader, JavaScript, Wasm, PCK, worklet/audio files, compressed variants,
   and an emitted-file manifest under `apps/web/vendor/godot/4.7.1/`. The immutable browser
   artifacts and manifest are committed; editor/template caches are not. CI regenerates them from
   source and rejects a hash diff, so they cannot silently drift.
4. The normal `npm run build` validates the committed manifest/hashes and lets Vite copy that
   immutable family to `/engine/godot/4.7.1/` in the same browser distribution as React. It does
   not install or run the Godot editor during every Docker release build. Generated files
   are never hand-edited or treated as canonical engine/asset source.
5. Fastify serves the same-origin artifacts with correct `application/wasm`, JavaScript, PCK,
   gzip/Brotli, cache, ETag, CSP, CORP, and range behavior. No runtime CDN, second origin, port,
   process, or manual upload is allowed.
6. The existing Dockerfile still produces one Node service with one SQLite writer.
   `/healthz`, `/readyz`, `/version.json`, exact-commit
   proof, room WebSocket admission, and immutable asset-version checks remain authoritative.
7. Build metadata records the Godot/editor/template hashes, bridge version, manifest hashes,
   source commit, emitted-file hashes, raw/compressed bytes, and whether the Pixi fallback is
   present. A missing or mismatched candidate artifact fails the candidate route without breaking
   the Pixi production route.

During early foundation work, the standalone `spikes/godot-web/tools/export-web.sh` remains the
reproducible source of the candidate export. The integration milestone wraps it in the pinned
code-generation job, commits its immutable delivery output, and adds stale-output verification to
CI. This keeps a clean checkout's ordinary build platform-neutral and preserves the existing
release entry point without accepting unaudited binary drift.

### Feature flag, route, and rollback

- Add `VITE_PLANTBOY_SCENE_BACKEND=pixi|godot` only for development and experimental builds.
  Missing, unknown, incompatible, or failed values resolve to `pixi`.
- Add `/game-next` as the explicit experimental Godot route inside the complete React production
  shell. `/`, `/r/:roomCode`, and normal production navigation remain Pixi until cutover approval.
- The selector changes only the `BrowserScenePort`. Both routes use the same authority, input,
  DOM, transport, persistence, audio, manifests, delays, viewport, and fixture.
- Load Godot's payload only when the candidate route/flag is selected. A Pixi session must not pay
  Godot startup or memory cost.
- Preserve Pixi source, assets, build output, and operational support throughout the implementation
  and canary chain. Do not use a save, protocol, content, database, or server-topology migration to
  select the renderer.
- On incompatibility, export/load failure, bridge rejection, context loss, hard-gate regression,
  accessibility mismatch, checksum/lifecycle anomaly, or operator rollback, destroy Godot and
  return to Pixi through the shell-owned selector. Provide an accessible failure/status message;
  never silently discard input or reset authority.
- A future production-capable selector must permit changing the default back to Pixi in the same
  immutable release without a source rescue or user-data repair. Removing Pixi requires a later
  explicit decision after sustained production evidence and is not authorized here.

## Why Unity lost

Unity remains technically plausible, but it is the wrong candidate for this implementation chain:

1. It produced no Web player, so payload, startup, memory, browser execution, and even successful
   C# compilation are unknown. Godot already crossed the export feasibility boundary.
2. Obtaining comparable evidence first requires an installed Unity 6000.3.19f1 editor, matching
   Web Build Support/IL2CPP modules, license activation suitable for noninteractive CI, and the
   locked package graph. Godot's equivalent toolchain is already hash-pinned and exercised.
3. Unity adds C#, IL2CPP, glTFast, a second managed runtime and end-of-frame garbage collection,
   editor/package templates, and proprietary license state to the same presentation-only seam.
4. The spike's snapshot path parses JSON and creates arrays/objects without any frame or GC
   measurement. Its 64 MiB configured initial heap is not observed memory and creates an immediate
   mobile budget concern.
5. Unity captures all page keyboard input by default unless
   `WebGLInput.captureAllKeyboardInput` is disabled. That is a concrete integration hazard for
   React text fields, focus, remapping, and accessible controls that the spike did not resolve.
6. Unity Personal's published revenue/funding eligibility threshold and automated editor
   licensing introduce continuing operational administration absent from Godot's MIT toolchain.
7. The reported 258,196 raw / 31,481 gzip / 24,253 Brotli bytes cover only the shared proof GLBs,
   not Unity. They cannot offset the missing player and integration evidence.

Unity therefore loses on implementation readiness, operational surface, and evidence-acquisition
cost. It is not retained as a parallel implementation. Parallel engine foundations would double
the very integration work needed to obtain one fair comparison and would weaken the smallest-
architecture requirement.

## Downstream implementation milestones

These milestones are now authorized in order. Missing performance evidence is a risk to be
measured as the implementation matures, not a reason to turn foundation or slice tasks into no-op
reports.

### M1 — Godot browser foundation

- Promote the pinned Godot project from isolated spike to the candidate source tree without
  changing production routes.
- Add `BrowserScenePort`, the Pixi adapter, the Godot adapter, the experimental selector, and
  `/game-next` inside the full React shell.
- Establish bridge versioning, lifecycle/error handling, immutable artifact metadata, and the
  same-origin candidate load path.
- Keep the route visually minimal but prove a real `PresentationReadModel` can reach Godot while
  all authority/input/DOM ownership stays in TypeScript.

### M2 — playable vertical slice

- Repair the invalid literal fixture seed through an approved deterministic mechanism and commit
  one canonical `PB-ENGINE-COMPARE-1` stream and exact timestamped input trace shared with Pixi.
- Render the canonical 140-tile island, complete static records, exact L40 composition, player
  movement, camera, focus/selection, warnings, urgent target, essential animation, and input
  feedback in the production shell.
- Exercise real solo Worker and room presentation paths without moving their logic into Godot.
- Collect only the instrumentation required by the milestone; formal browser/device acceptance
  remains a later gate unless explicitly requested.

### M3 — production 3D character and living roster

- Produce and integrate the complete character and plant-state presentation roster, semantic
  animations, palette/identity treatment, attachments, readable silhouettes, and deterministic
  ID/resource mappings from canonical GLBs.
- Retain animation/state meaning from TypeScript and validate missing mappings fail closed.

### M4 — world, devices, hazards, and effects

- Complete biomes, tiles, plots, structures, devices, hazards, pickups, VFX, shadows, selection,
  placement, warning, urgent-target, and construction presentation.
- Add deterministic batching, pooling, culling, LOD, and material reuse without engine gameplay
  state.

### M5 — full presentation and Web optimization

- Reach zero missing production presentation states and preserve every accessibility-visible state.
- Reduce and stage Godot transfer, parse, scene creation, shader, and memory costs; emit complete
  raw/gzip/Brotli accounting and bridge diagnostics.
- Add low-end settings and compatibility failure behavior without changing authority or hiding
  DOM work from comparisons.

### M6 — product parity

- Complete solo pause/checkpoint/restore, one-to-four-player rooms, reconnect/retention, touch,
  keyboard/focus, accessible DOM transcript, settings, audio, lifecycle, orientation, and five
  context recreations through the Godot route.
- Preserve exact protocol, snapshot, run-state, content, tuning, asset, and build revisions.

### M7 — production-shaped export and reversible rollout

- Put the pinned export in the normal clean build, Vite/Fastify distribution, Docker image,
  health/version contract, telemetry, and container release path.
- Keep Pixi selectable, prove candidate-load failure and operator rollback, and ensure candidate
  assets are lazy on Pixi sessions.
- Do not change the production default in this milestone.

### M8 — paired engine and cutover gates

- Run the predeclared three paired 120-second L40/L100 repetitions and five paired cold starts on
  the named desktop, real Android Chromium, and real iPhone Mobile Safari environments.
- Capture raw frame/long-task/GC, physical input-to-photon, startup/transfer, browser/process
  memory, bridge, touch, accessible DOM, lifecycle, reconnect, build, deploy, and play-feel
  evidence with complete environment manifests.
- Require every functional/hard gate and the material L100 gain. Missing evidence still receives
  no credit at this gate.
- If Godot fails, keep Pixi and either repair a bounded measured cause or abandon the candidate.
  Do not switch to Unity without a new selection decision and complete implementation/evidence
  chain.
- If Godot passes, issue a separate cutover decision before changing the default. Removing Pixi
  remains a still-later decision based on sustained rollout evidence.

## Acceptance risks carried forward

1. Godot's current standalone startup set is 7,272,446 Brotli bytes, far above the allowed 750 KiB
   absolute candidate increase unless replaced Pixi bytes, staging, caching, and optimization
   change the paired result substantially.
2. No candidate has demonstrated a material L100 frame-pacing gain, L40 non-regression, physical
   latency, acceptable memory, or browser/mobile stability.
3. The exact shared fixture and input trace do not yet exist because the specified seed violates
   the current five-lowercase-word seed contract.
4. The React-to-Godot bridge may consume enough encode/parse/allocation time to erase renderer
   gains. The versioned latest-only envelope makes that cost visible and replaceable.
5. Safari and mobile behavior, background/resume, context restoration, audio policy, WebGL limits,
   and IndexedDB/cache interactions are untested for the integrated route.
6. The proof pack contains eight GLBs, not the full 587-record / 584-frame / 16-atlas /
   107-animation production presentation contract. Full 3D content may increase payload and scene
   complexity materially.
7. Godot adds GDScript, scene/resource imports, a Wasm runtime, and another release artifact family.
   The strict presentation-only boundary and generated-artifact rules are required to contain
   long-term maintenance cost.

These risks can stop later cutover. They do not reverse the current instruction to construct the
Godot candidate needed to measure them.

## Repository evidence reviewed

- `ENGINE_MIGRATION_SCOPE.md`
- `GODOT_WEB_SPIKE.md` and `spikes/godot-web`
- `UNITY_WEB_SPIKE.md` and `spikes/unity-web`
- `3D_ASSET_PIPELINE_DECISION.md`, `art/3d/IMPORT_NOTES.md`, the proof GLBs, manifests,
  validators, reports, and round-trip results
- `ENGINE_VERTICAL_SLICE_GATE.md` and `ENGINE_CUTOVER_DECISION.md` as historical records of the
  candidate absence caused by the superseded STOP
- Production React shell, `GameCanvas`, presentation store/read model/buffer, renderer, normalized
  input and accessibility packages, solo Worker/client, room client/protocol, persistence, server,
  Docker and release source

The proof pack remains valid engine-neutral source evidence: its eight canonical GLBs retain their
recorded hashes, contract validators have no errors or warnings, and round-trip checks pass. That
supports selecting a candidate pipeline; it is not performance or full-content evidence.

## Current official documentation consulted

Godot:

- [Godot 4.7.1 maintenance release](https://godotengine.org/article/maintenance-release-godot-4-7-1/)
- [Godot release policy](https://docs.godotengine.org/en/stable/about/release_policy.html)
- [Exporting for the Web](https://docs.godotengine.org/en/stable/tutorials/export/exporting_for_web.html)
- [JavaScriptBridge](https://docs.godotengine.org/en/stable/classes/class_javascriptbridge.html)
- [Command-line and headless export](https://docs.godotengine.org/en/latest/tutorials/editor/command_line_tutorial.html)
- [Godot license compliance](https://docs.godotengine.org/en/stable/about/complying_with_licenses.html)

Unity:

- [Unity 6000.3.19f1 release](https://unity.com/releases/editor/whats-new/6000.3.19f1)
- [Unity 6 support lifecycle](https://unity.com/releases/unity-6/support)
- [Web browser compatibility](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-browsercompatibility.html)
- [Web technical limitations](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-technical-overview.html)
- [Web input](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-input.html)
- [Web memory](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-memory.html)
- [Browser scripting integration](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-interactingwithbrowserscripting.html)
- [Web networking](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-networking.html)
- [Web deployment and compression](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-deploying.html)
- [Web caching](https://docs.unity3d.com/6000.3/Documentation/Manual/webgl-caching.html)
- [Editor command-line arguments](https://docs.unity3d.com/6000.3/Documentation/Manual/EditorCommandLineArguments.html)
- [Unity Personal eligibility](https://unity.com/products/unity-personal)
- [glTFast 6.19 runtime loading](https://docs.unity3d.com/Packages/com.unity.cloud.gltfast@6.19/manual/ImportRuntime.html)

These official sources were checked on 2026-08-05. They establish capabilities, support policies,
and operating constraints. They do not replace Plantboy's missing paired browser measurements.
