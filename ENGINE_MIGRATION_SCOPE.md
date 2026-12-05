# Plantboy browser engine migration scope

- Status: architecture scope and prospective comparison contract
- Source baseline: commit `abef6155172667ff68bc445ff1083c342749b1b5`
- Target: browser, with the existing React application and authoritative TypeScript game stack

## Decision summary

Plantboy already has the separation that an engine migration needs. Game state is owned by a
DOM-free, deterministic TypeScript simulation running at 20 Hz in either the solo Worker or the
Node room server. Pixi consumes a presentation read model; it does not own economy, collision,
timers, randomness, command validation, persistence, networking, or recovery. Nothing found in
the reviewed source justifies moving those responsibilities into an engine.

A candidate engine should therefore replace only the browser canvas backend: Pixi application and
render-loop setup, scene containers, sprites, texture objects, palette shader, culling, and
renderer-side resource pooling. It should consume the same `PresentationReadModel`, the same
runtime asset manifest, the same normalized inputs, and the same display-time interpolation rules.
The React shell and its accessible DOM remain present in every comparison.

This is not approval to migrate. A later spike must show a material, repeatable smoothness gain on
the fair workload below while meeting every functional and browser-delivery gate. If it cannot,
Plantboy should keep Pixi and optimize the existing narrow renderer seam.

No runtime performance measurements were taken for this document. All numeric performance values
below are acceptance thresholds for future measurements, not observed results.

## Scope and source evidence

The review covered:

- product and art contracts in `README.md`, `GAME_DESIGN.md`, `TECHNICAL_PLAN.md`,
  `ART_DIRECTION.md`, `ASSET_MANIFEST.json`, and `public/assets/runtime-manifest.json`;
- the React client, `GameCanvas`, production shell, presentation store, solo Worker/client, and room
  client under `apps/web/src`;
- all simulation, content, contract, protocol, renderer, UI, browser persistence, and SQLite
  persistence source under `packages`;
- the Fastify/WebSocket entry point and complete room manager under `apps/server/src`; and
- `package.json`, workspace package manifests, Vite configuration, dependency-boundary checker,
  `Dockerfile` and boot gate.

The source establishes these comparison-relevant facts:

- `TICK_RATE_HZ` is 20 and `TICK_MS` is 50. The simulation is integer/fixed-point and uses named,
  serialized PRNG streams.
- `CONTENT_TUNING.map.walkableTiles` is 140. The hard caps are 256 tiles, 160 plants, 64 devices,
  and 128 hazard actors.
- The solo Worker emits an authoritative snapshot after every tick. The room server advances the
  same authority at 20 Hz, normally emits a delta every two ticks (10 Hz), and emits a full
  snapshot every five seconds.
- The current presentation buffer renders positions at display rate without inventing authority
  state transitions. Its default room delay is 100 ms; the solo canvas uses 33 ms.
- The art contract is engine-neutral: 2:1 isometric projection, a 32 by 16 ground diamond inside a
  32 by 32 tile, integer zooms of 2, 3, and 4, nearest-neighbor sampling, explicit anchors,
  collisions, footprints, frame timing, and stable frame IDs.
- Asset version `1.0.0` declares 584 native frames, 16 1024 by 1024 atlases, and 107 animations.
  The manifest has 587 asset records; this distinction must be preserved rather than normalized
  away by an engine importer.
- The design target includes 60 frames per second on a mid-range phone at zoom 2 with 40
  plants, six devices, and an active hazard. The 100-entity tier below contains at least that
  authored load.

### Measurement ledger for this scope

| Item | Value |
| --- | --- |
| Reviewed source commit | `abef6155172667ff68bc445ff1083c342749b1b5` |
| Runtime performance runs | Not performed |
| Browser and version | Not applicable; no browser measurements were taken |
| Device, CPU, GPU, RAM, OS, display | Not applicable; no device measurements were taken |
| Network and cache profile | Not applicable; no startup or room measurements were taken |
| Observed frame, latency, size, or memory results | Unavailable and intentionally not estimated |
| Toolchain contract visible in source | Node 24.11.1, npm 11.6.2, TypeScript 5.9.3, Vite 7.1.7, React 19.1.1, Pixi 8.12.0 |

## Current authority and presentation boundary

```text
keyboard / pointer / touch
          |
          v
normalized InputAction + React production shell ----------------------+
          |                                                           |
          +--> solo Worker --> deterministic authority (20 Hz)        |
          |                                                           |
          +--> RoomClient --> WebSocket --> Node room authority        |
                                      (20 Hz; 10 Hz normal deltas)     |
                                                                      |
canonical snapshots / deltas / reconciliation                         |
          |                                                           |
          v                                                           |
ClientPresentationStore --> PresentationReadModel --> canvas backend  |
          |                                         (Pixi today)      |
          +--> HUD, focused plot, alerts, menus, live regions, <-------+
               accessibility mirror, settings, touch controls
```

Only the final canvas-backend box is an engine replacement surface. The read model is a one-way
view of authority. A candidate engine must never become a second reducer or a source of canonical
coordinates, state transitions, timers, physics outcomes, random values, or commands.

## Reuse and replacement inventory

### Remain authoritative and reusable

| Area and concrete source | Disposition | Contract that remains authoritative |
| --- | --- | --- |
| `packages/contracts/src` | Keep unchanged | Branded IDs, commands, events, tick and schema revisions, snapshot envelopes, asset-manifest types, and protocol compatibility values. |
| `packages/content/src` | Keep unchanged | Catalog, balance/tuning, render-frame bindings, unlock facts, and deterministic content/tuning revision hashes. An engine may index these values but may not reinterpret them. |
| `packages/sim/src` | Keep unchanged | Fixed 20 Hz kernel, fixed-point math, command ordering and revalidation, movement/collision, economy, plants, devices, hazards, drafts, named PRNG streams, canonical snapshots/checkpoints, and checksum/restore validation. Do not use engine physics, clocks, RNG, scripting, or entity state. |
| `apps/web/src/solo-authority.worker.ts`, `solo-client.ts`, and `solo-wire.ts` | Keep unchanged | Solo authority remains off the main thread, with bounded catch-up, checkpoint cadence, command sequencing, and pause/checkpoint behavior. |
| `packages/protocol/src` | Keep unchanged | Strict MessagePack tuples, hello compatibility, frame bounds, complete snapshots, checksum-verified deltas, ACK/resync, and persistence-blob limits. |
| `apps/web/src/room-client.ts` | Keep unchanged | Same-origin WebSocket transport, revision checks, snapshot/delta application, local avatar reconciliation, ACK/resync, and 500 ms through 8 s reconnect backoff. |
| `apps/server/src/authority.ts`, `room-manager.ts`, and `index.ts` | Keep unchanged | The Node server owns room admission and the same deterministic authority, 20 Hz scheduling, 10 Hz normal deltas, snapshots, event retention, backpressure, reconnect, room pause/expiry, and protocol validation. |
| `packages/persistence/src/profile.ts`, `indexeddb.ts`, `lifecycle.ts`, and `sqlite.ts` | Keep unchanged | Versioned local profile, bounded local backup, 24-hour solo checkpoint, visibility lifecycle, transactional SQLite rooms/players/checkpoints, 10-minute room retention, WAL, and recovery compatibility checks. |
| `apps/web/src/presentation-store.ts` | Keep unchanged | Canonical snapshot/delta merge and checksum checks, local movement prediction/reconciliation, content-to-frame mapping, and construction of the complete `PresentationReadModel` and DOM-facing read models. |
| `packages/ui/src` | Keep unchanged | Normalized keyboard/pointer/wheel/touch actions, remapping, gesture quantization, settings, BigInt formatting, accessible mirror, and throttled announcements. |
| `apps/web/src/production-shell.tsx` and `styles.css` | Keep, except for selecting a canvas adapter | React continues to own lobby, HUD, shop, draft, almanac, settings, summary, pause dialog, touch dock, status/alerts, and all semantic DOM. No comparison may omit this work. |
| `packages/audio/src` | Keep unchanged | Audio remains driven by authoritative/presentation events and user settings rather than engine state. |
| `ASSET_MANIFEST.json`, runtime manifest, atlas PNG/JSON, and authored content | Keep byte-identical in a comparison | Frame IDs, animation timing, anchors, footprints, hashes, palette ramps, source geometry, nearest-neighbor rules, and asset-version compatibility remain the source of truth. |
| Fastify static serving, Vite build, Docker image, and reconciler release path | Keep as the delivery contract | The browser bundle, HTTP API, and WebSocket rooms remain one same-origin Node application with one SQLite writer and the existing immutable-commit/version checks. |

### Reuse behind an engine-neutral boundary

| Current source | Preserve | Candidate-specific part |
| --- | --- | --- |
| `packages/renderer/src/read-model.ts` | The complete `PresentationReadModel`, entity kinds, world bounds, HUD/focus/urgent-target data, and frame/animation IDs. | None. This is the candidate input contract. |
| `projection.ts` | 2:1 world/screen transforms, tile snapping, anchors, and integer pixel geometry. | Engine camera transforms may call or faithfully wrap this math; they may not introduce a different world coordinate system. |
| `depth.ts` | Layer ordering and stable anchor/type-bias tie-break contract. | The engine may implement its own sort mechanism only if output order is identical. |
| `camera.ts` | Pan, zoom 2/3/4, bounds, viewport behavior, and screen-to-world semantics. | Canvas lifecycle and engine camera objects may replace the current object implementation. |
| `interpolation.ts` | Timestamped `PresentationBuffer`, 33 ms solo and 100 ms room delays, positional interpolation, correction smoothing, and holding discrete state at authority boundaries. | The engine render loop calls the buffer at display time; engine animation systems may not interpolate game state independently. |
| `atlas.ts` | Manifest fetch/validation, immutable version/hash rules, atlas/frame/animation registry data, aliases, anchors, and timing. This pure portion should be split from Pixi imports. | Replace `TextureResolver`, Pixi `Assets`, Pixi `Texture` construction, and Pixi subtexture registry with one candidate loader/texture registry. |
| `pool.ts` | Bounded reuse is a performance behavior worth retaining. | Prefer the engine's pool/batch lifecycle if it meets the same bounded-allocation behavior; the current Pixi sprite pool itself is not authoritative. |
| `apps/web/src/game-canvas.tsx` | React host element, canvas ARIA label/role, normalized input routing, keyboard focus, pointer/wheel semantics, touch stick/tap/pinch/hold/emote gestures, resize, and cleanup. | Replace direct `IsoScene` construction and renderer-specific pointer mapping with a `BrowserScenePort`. |

### Replace in an engine spike

The replacement surface is `packages/renderer/src/scene.ts` plus the Pixi-specific half of
`atlas.ts`:

- `pixi.js/unsafe-eval`, `Application`, `Container`, `Sprite`, `Texture`, `Filter`, and `GlProgram`;
- Pixi ticker/application ownership and canvas creation;
- Pixi scene layers, sprite records, sprite allocation/recycling, visibility/culling application,
  and render-list mutation;
- Pixi subtexture creation, atlas loading, and texture lifetime;
- the Pixi GLSL palette-swap filter and its binding to player sprites;
- selection, hover, warning, VFX, and animated-sprite drawing; and
- implementation-specific camera, resize, context-loss, suspend/resume, and destruction hooks.

After a successful migration, the `pixi.js` dependency can be removed. It must remain in the
production route throughout a spike and comparison. No engine package may enter simulation,
content, protocol, persistence, UI, server, or Worker dependencies.

### Explicitly outside the engine

A candidate is out of scope if it requires any of the following:

- porting simulation code to another language or engine scene graph;
- using engine physics, navigation, collision, RNG, clocks, networking, persistence, UI widgets,
  audio authority, or multiplayer services;
- changing the 20 Hz tick, command semantics, snapshot/delta schemas, checksums, content/tuning
  revisions, SQLite schema, IndexedDB checkpoint, or room recovery policy to improve a graph;
- replacing React or moving visible/accessible UI into the canvas;
- converting, scaling, or recompressing art differently between candidates; or
- adding a second service, CDN-only runtime, native wrapper, non-browser target, or alternate
  production route.

## Candidate adapter contract

A later spike should introduce one engine-neutral interface at the current `IsoScene` call site.
The exact name is not important; the responsibilities are:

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

The adapter receives monotonic timestamps from the shell. It may cache render resources and
interpolated presentation positions. It may not mutate the input model, submit commands, access
the Worker or WebSocket, read persistence, query content outside declared frame bindings, or keep
gameplay state that cannot be reconstructed from the latest model plus presentation timestamps.

Both Pixi and a candidate must be selectable only in a development/spike build. Production keeps
Pixi until the decision gates pass and a separately scoped migration is approved.

## Fair comparison workload: PB-ENGINE-COMPARE-1

This is one versioned workload with cold-start, steady-render, input, and lifecycle phases. Both
backends run the same production React shell and receive the same fixture bytes and event times.
Changing the fixture, art, DOM, delays, resolution, cache, or input rate invalidates a paired run.

### Fixture and load tiers

Create a checked-in `PB-ENGINE-COMPARE-1` fixture during the spike, not in this scope. Generate it
from the deterministic authority at implementation baseline commit
`abef6155172667ff68bc445ff1083c342749b1b5` using the literal seed
`engine-migration-scope-v1`, then capture the canonical snapshot/checksum and the resulting
20 Hz `PresentationReadModel` stream. Record the protocol, snapshot, content, tuning, and asset
revisions in the fixture header. A fixture is invalid if restoring it does not reproduce its final
tick and checksum.

The visible world is the canonical 140-walkable-tile island at zoom 2. Include every ground, plot,
structure, expansion, shadow, selection, warning, and urgent-target record produced by the current
presentation store. Count and record those static records, but do not include them in the dynamic
load-tier number. Baseline and candidate counts must match on every frame.

| Tier | Exact dynamic entity composition, in addition to the island | Purpose |
| --- | --- | --- |
| L40 | 2 actors, 25 plants, 6 devices, 3 hazards, 2 pickups, 1 VFX, and 1 indicator = 40 | Normal representative play with animation, sorting, palette swap, culling, warnings, and pickups. |
| L100 | 4 actors, 60 plants, 16 devices, 8 hazards, 4 pickups, 4 VFX, and 4 indicators = 100 | Stress tier. It includes more than the design's 40-plant, six-device, active-hazard phone target. |

If the natural deterministic run cannot produce an exact composition without changing gameplay,
derive only the entity-array portion from valid content/frame IDs at the read-model boundary. Mark
the fixture `render-only-composition`, keep authority timestamps/checksums alongside it, and feed
the identical serialized array to both backends. Do not add candidate-specific scene objects.

Each tier has a 15-second unmeasured warm-up followed by a 120-second measured window. Run three
paired repetitions per backend. On the first reference device use Pixi/candidate,
candidate/Pixi, Pixi/candidate; reverse that order pattern on the next device and record the order
on every run. Use medians of the three run-level statistics; retain every raw frame timestamp.
Cold startup is a separate five-run phase with a fresh browser profile and empty HTTP cache for
every run.

### Authority and presentation cadence

- Advance or replay authority samples every 50.000 ms (20 Hz) using the same timestamps and bytes
  for both backends.
- Request presentation only from `requestAnimationFrame`; record actual display refresh. Do not
  install an independent engine fixed-update loop.
- Use the current 33 ms presentation delay for the solo subpass and 100 ms for the room-shaped
  subpass. Discrete state/frame tokens change only on an authority sample; only eligible positions
  interpolate.
- Keep camera path, viewport, DPR cap of 2, integer zoom, culling margin, animation start time,
  palette swaps, visibility flags, and opacity identical.
- The pure renderer pass injects the captured stream locally so network jitter cannot masquerade
  as rendering performance. The later reconnect phase uses the real Worker and room transports.

### Camera and input trace

Run the same 120-second trace at both L40 and L100. The fixture stores all event timestamps.

1. Seconds 0-30: keyboard movement alternates the four cardinal inputs every two seconds;
   contextual action is pressed at 2 Hz; zoom steps through 2, 3, 4, and 2 at seconds 6, 12, 18,
   and 24.
2. Seconds 30-60: pointer moves across the 3 by 3 starter plots at 10 Hz, clicks at 2 Hz, and
   emits one wheel zoom step every five seconds. Hover, focus, screen-to-tile mapping, selection,
   and contextual commands remain active.
3. Seconds 60-90: touch virtual-stick samples arrive at 20 Hz along the same movement path; taps
   occur at 2 Hz; one pinch zoom, one 750 ms healthy-uproot hold, and one two-finger emote occur in
   each ten-second block.
4. Seconds 90-120: repeat the mixed camera path with hazards, warnings, VFX, palette-swapped
   actors, pickups, and urgent-target indicators visible. Rotate pan direction every five seconds.

Use the existing `InputAction` normalization and production handlers. Synthetic DOM dispatch is
acceptable for repeatable frame-pacing runs. Run latency as a separate live-authority subpass so a
physical keyboard, pointer, or touch event can affect the real Worker/server stream rather than a
prerecorded outcome. Physical input-to-photon checks are required for latency acceptance. Record
the exact input device and capture equipment.

### Accessible DOM obligations during every run

The comparison is invalid unless the current React DOM remains mounted, visible or offscreen as
designed, and receives the same data at the same cadence. It includes:

- lobby, roster, HUD, shop/Bench, draft, almanac, settings, result summary, pause dialog, feedback,
  touch dock, and canvas name/role;
- the accessibility mirror for focused coordinates, contextual action/reachability, selected seed,
  quota, generation, vitality, hazards, urgent targets, device placement, and counterplay;
- status and alert live regions with their current throttling;
- remappable keyboard actions, hold-to-toggle behavior, reduced-motion/flash/shake settings,
  100/125/150 percent UI scaling, separate cue/music controls, and mirrored one-hand touch layout;
  and
- 44 by 44 CSS-pixel targets and a usable 320 CSS-pixel-wide layout.

No canvas-only or engine-UI run may be compared with the current full application.

### Lifecycle phase

After each steady-render pair:

1. Solo: pause, hide the document for five seconds, show it, and resume the same Worker authority.
   Verify that the exact checkpoint requested on suspension was saved, then terminate and restore
   a fresh Worker from that checkpoint. Record ticks/checksums before pause, after resume, and after
   restore.
2. Room with a second connected client: disconnect the measured client for two seconds while the
   server continues, then resume with its stored key and verify the first full baseline and ordered
   events.
3. All-client room: disconnect every client, reconnect once before the 10-minute retention
   deadline using the real server clock, and verify checkpoint identity.
4. Recreate the canvas context five times from the latest read model. Authority state must not
   change and retained memory is measured after the fifth destruction.

## Measurement definitions and acceptance thresholds

Configure reference displays to 60 Hz and record measured refresh. Let `F = 16.667 ms`. A frame
interval is the difference between consecutive visible `requestAnimationFrame` timestamps during
the measured window. A long frame is greater than `2F` (33.333 ms); a severe frame is greater than
`3F` (50.000 ms). Background/hidden intervals and the declared warm-up are excluded, but no visible
interval may be removed as an outlier.

All percent comparisons use the paired Pixi result on the same device and run position. "No more
than X percent or Y absolute" means the candidate must satisfy both caps.

"First playable" means that the runtime manifest and core atlases have validated, the first
non-empty island frame has been submitted, the solo Worker's initial authoritative snapshot has
been accepted, canvas focus/input handlers are installed, and the corresponding accessible DOM
controls and mirror are interactive. The minimum reference matrix is one desktop browser, one real
Android device running Chromium, and one real iPhone running Mobile Safari; every device and full
software version must be named in the environment record.

| Area | Hard acceptance gate | Material-gain or no-regression gate |
| --- | --- | --- |
| L40 frame pacing | On desktop, Android Chromium, and Mobile Safari: p95 frame interval at most 18.667 ms; p99 at most 33.333 ms; long-frame rate at most 1.0%; severe-frame rate at most 0.1%. | Candidate p95 may be at most 0.5 ms slower and long-frame rate at most 0.25 percentage points higher than Pixi. |
| L100 frame pacing | On all three reference environments: p95 at most 25.000 ms; p99 at most 50.000 ms; long-frame rate at most 5.0%; severe-frame rate at most 1.0%; no single visible frame above 200 ms. | On every reference environment, candidate must either reduce both p95 and p99 by at least 15%, or reduce long-frame rate by at least 25% and at least 0.5 percentage points. No frame metric may regress by more than 5%. |
| Main-thread long tasks | During L40, at most 2 tasks of 50 ms or longer per minute; during L100, at most 6 per minute; none may exceed 200 ms. | Candidate count and total blocked time may not exceed Pixi by more than 5%. Record GC separately when tooling identifies it. |
| Immediate local-feedback latency | For keyboard movement, pointer hover/selection, and touch-stick feedback separately: physical input to first changed photon p95 at most 50 ms and p99 at most 75 ms. | Candidate p95 may regress by at most 8 ms and 5%. |
| Solo authoritative action latency | Input to the first frame reflecting the accepted 20 Hz authority state: p95 at most 125 ms and p99 at most 175 ms for every input class. | Candidate p95 may regress by at most 8 ms and 5%. Presentation delay must remain 33 ms. |
| Room authoritative action latency | With exactly 80 ms round-trip latency, 10 Mbit/s down, 2 Mbit/s up, zero configured loss, and the current 10 Hz normal delta cadence: p95 at most 300 ms and p99 at most 400 ms. | Candidate p95 may regress by at most 8 ms and 5%. Presentation delay must remain 100 ms. |
| Cold startup | On that same shaped network, navigation start to first playable frame and interactive accessible controls: p95 of five runs at most 5.0 s. | Candidate median may exceed Pixi by no more than 10% and 250 ms. Warm-start median may exceed Pixi by no more than 100 ms. |
| Download size | Count compressed transfer bytes for HTML, CSS, JS, WASM, worker, manifest, and core atlases through first playable; source maps are excluded because production does not request them. | Candidate total may exceed Pixi by no more than 20% and 750 KiB. The candidate may not load code or assets from a third-party origin. |
| Memory | Measure browser-process resident memory and, where supported, JS/DOM memory at the end of warm-up, peak L40, peak L100, and after five destroy/remount cycles. No tab eviction, reload, GPU-context loss, or OS low-memory kill is allowed. | L40 candidate may add at most 20% and 32 MiB; L100 at most 20% and 64 MiB. Retained memory after five cycles may exceed the first post-destroy value by at most 10 MiB. |
| Mobile behavior | Real hardware at 320 CSS-pixel width and DPR capped at 2 must pass L40 pacing/latency, all touch gestures, zoom 2/3/4 pixel crispness, orientation resize, reduced motion, background/resume, and five context recreations. L100 must not crash or lose context. | No touch target, focus path, announcement, gesture, or visual-state regression. Candidate must meet the L100 material-smoothness gate on at least one Android Chromium device and one Mobile Safari device. |
| Accessible DOM | For every scripted authority state, both backends expose the same required controls, roles, accessible names, focus order, values/states, mirror text, and status/alert announcements; all required touch targets remain at least 44 by 44 CSS pixels at 320 CSS-pixel width. Zero missing, duplicate, or canvas-only replacements are allowed. | DOM mutation/update work remains included in performance traces and may not be throttled differently. Candidate has zero semantic or announcement differences from Pixi for the workload transcript. |
| Pause and reconnect | Solo advances zero authority ticks while paused/hidden and restores the same checkpoint checksum/PRNG state. A resumed room accepts the stored identity and sequence, applies a complete checksum-valid baseline, and delivers every retained ordered event exactly once. All-drop retention remains 10 minutes. | First canvas frame from an already available resumed model p95 at most 250 ms. From accepted room `welcome` to the first matching authoritative frame p95 at most 500 ms. Engine context recreation may not cause resync or a command. |
| Build and deploy | A clean checkout still uses `npm ci` and `npm run build`; Vite emits one browser distribution; Fastify serves it with the existing API/WebSocket; the Dockerfile produces the same single Node service; health, readiness, exact-commit version, CSP, cache, and immutable asset-version contracts remain intact. | Median of three clean, nonincremental `npm run build` invocations after identical `npm ci` installs may exceed Pixi by no more than 25% and 60 s. No new port, process, database schema, release command, manual step, runtime CDN, CSP relaxation, or platform-specific build is allowed. |

### Latency measurement note

Browser marks from `event.timeStamp` to the first submitted changed frame are useful diagnostics but
are not photon measurements. The latency gates require at least 50 physical events per input class
captured with a 240 fps or faster camera or a dedicated latency instrument. Record its make, model,
capture rate, trigger method, display region, and analysis procedure. Report the browser-mark proxy
separately and never relabel it as input-to-photon latency.

### Memory measurement note

Browser memory APIs are not equally available. Record the exact API/tool and its scope. On Android,
an OS process measurement such as a documented `dumpsys meminfo` capture may provide the comparable
resident value. On desktop, use the same browser tracing/process method for both backends. If GPU
memory is unavailable, mark it unavailable; do not infer it from texture dimensions or substitute a
different metric for only one backend.

## Required environment record for every result

Every raw result bundle must contain the following. A comparison with an unknown or mismatched
field is exploratory only and cannot approve migration.

| Category | Required exact values |
| --- | --- |
| Source | Full 40-character commit, dirty diff hash or `clean`, adapter/backend identifier, engine name and exact version, fixture version and hash. |
| Contracts | Protocol/snapshot/run-state revisions, content revision, tuning revision, asset version, runtime-manifest hash, and atlas hashes. |
| Build | Production command, build mode, Node/npm/TypeScript/Vite versions, lockfile hash, generated bundle file names, compressed byte accounting method. |
| Device | Manufacturer and model, CPU/SoC, GPU, physical RAM, power source, battery level, thermal state, and background-process policy. |
| OS | Product name, full version/build, kernel where available, graphics driver, and power/performance mode. |
| Browser | Product/channel, full version/build, engine version, command-line flags/experiments, hardware-acceleration state, graphics backend, and fresh-profile identifier. |
| Display | Physical display/model, configured and measured refresh rate, resolution, CSS viewport, device-pixel ratio, render resolution, orientation, and zoom. |
| Network/cache | Server origin and commit, local or remote placement, exact shaper/tool and version, RTT/down/up/loss, DNS state, HTTP-cache state, and service-worker state. |
| Workload | L40/L100, solo/room delay, warm-up and measured timestamps, run order, fixture entity counts per kind, static entity count, visible/cull counts, and input-trace hash. |
| Instrumentation | Frame/long-task collector version, memory tool/API and scope, latency equipment and rate, clock synchronization, trace settings, and raw output paths. |

Raw traces and an environment manifest must accompany summaries. Report each run, median, p95, p99,
counts, rates, and sample sizes; do not report only the best run. Never fill an unavailable field by
guessing from marketing specifications.

## Decision rule

An engine qualifies for a separately reviewed migration only when:

1. the fixture, DOM, assets, input, environment, and production-build conditions are paired and
   valid;
2. every hard gate passes on both reference desktop and real mobile hardware;
3. the L100 material-smoothness gate passes on desktop, Android Chromium, and Mobile Safari, while
   L40, input latency, startup, download, memory, accessibility, lifecycle, and release gates do
   not regress beyond their stated limits;
4. deterministic ticks, checksums, commands, reconnect identity, pause/checkpoint behavior, and
   content/asset revisions are identical; and
5. the gain is attributable to the canvas backend rather than lower resolution, missing DOM,
   fewer entities/effects, shorter presentation delay, altered art, or a different workload.

If any functional contract fails, the candidate is rejected regardless of frame results. If all
hard gates pass but the material-smoothness gate does not, there is no evidence for migration; keep
Pixi and use the traces to target culling, batching, allocation, shader, React-update, or asset-load
hot spots within the current architecture.

## Bounded follow-on spike

The later spike may add the versioned fixture, instrumentation, one `BrowserScenePort` adapter, and
one candidate backend behind a non-production development selector. It may collect the workload
above and write a comparison report. It may not delete Pixi, change the default route, modify
authority/protocol/persistence, deploy, or merge a migration. Those actions require a new task after
the decision rule is satisfied.
