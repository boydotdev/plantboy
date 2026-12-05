# Plantboy engine cutover decision

CUTOVER=HOLD

- Decision date: 2026-08-05
- Evaluated production source: `611328bed2f37635ed967ed527207cd963a85a63`
- Evaluated source tree: `8575eef920691a713f879f54d8ed2b19c6c36d5f`
- Comparison contract: `ENGINE_MIGRATION_SCOPE.md`, workload `PB-ENGINE-COMPARE-1`
- Authoritative prior gates: `ENGINE_MIGRATION_DECISION.md` (`DECISION=STOP`) and
  `ENGINE_VERTICAL_SLICE_GATE.md` (`GATE=STOP`)
- Existing production default retained by this decision: `/` and `/r/:roomCode` render the React
  production shell with the PixiJS 8.12.0 `IsoScene`, WebGL preferred
- Production-shaped engine candidate: none in the evaluated tree
- New performance, browser, playtest, lifecycle, or release runs in this decision task: none

## Decision

Hold the engine cutover. The available evidence does not establish that an engine candidate
materially improves frame pacing or play feel over the legacy Pixi route, and it does not establish
preservation of the required product and operating contracts.

This is not a finding that Pixi is faster, smoother, or within every numeric budget. The paired
Pixi baseline was not collected either. It is a finding that the comparison cannot begin: there is
no engine-backed `/game-next` route, no `BrowserScenePort`, no candidate selector, no candidate in
the production React shell or Vite/Fastify build, and no canonical shared fixture accepted by the
current authority. Missing measurements receive no credit under the predeclared decision rule.

The Godot and Unity directories remain isolated feasibility spikes. Godot is the lower-risk
candidate for a future evidence task because it has a reproducible pinned Web export and a smaller
licensing/CI surface, but it is not a selected production engine. Unity has no Web player build.
Neither spike is a production-shaped candidate and neither can justify cutover.

## Evidence boundary

Only committed source and the already recorded task outcomes were used. This task did not run the
application, benchmarks, browser checks, playtests, device checks, lifecycle checks, release
rehearsals, or deployment checks. Thresholds below are requirements from
`ENGINE_MIGRATION_SCOPE.md`, not observations.

| Evidence area | Exact available evidence | Cutover implication |
| --- | --- | --- |
| Baseline and rubric | `ENGINE_MIGRATION_SCOPE.md` defines the identical fixture, shell, input trace, device matrix, repetition protocol, and numeric gates. It explicitly records zero runtime performance runs. | The rubric is binding, but no result may be inferred from its thresholds. |
| Engine selection | `ENGINE_MIGRATION_DECISION.md` records `DECISION=STOP`, approves no production engine, and keeps PixiJS 8.12.0 as the WebGL-preferred canvas backend. | There is no selected engine to promote. |
| Vertical slice | `ENGINE_VERTICAL_SLICE_GATE.md` records `GATE=STOP` and blocker `PB-ENGINE-VERTICAL-SLICE-ABSENT`. It records no engine route, adapter, integrated build, valid shared fixture, paired traces, iPhone, or physical latency equipment. | The mandatory paired-run preconditions did not exist. |
| Current route and renderer | `apps/web/src/main.tsx` always renders `ProductionShell`; `apps/web/src/game-canvas.tsx` imports and constructs `IsoScene`; `packages/renderer/src/scene.ts` imports Pixi and initializes with `preference: "webgl"`; `apps/server/src/index.ts` serves the SPA and `/r/:roomCode`, with no `/game-next`. | The legacy Pixi route is the only production route. |
| Candidate integration | The evaluated tree contains no `BrowserScenePort`, `VITE_PLANTBOY_SCENE_BACKEND`, production candidate dependency, engine-backed route, or engine artifact in the Vite/Fastify/Docker build. Root workspaces remain `apps/*` and `packages/*`; both engine projects remain under `spikes/`. | There is no production-shaped candidate to compare, canary, select, or roll back. |
| Godot feasibility | `GODOT_WEB_SPIKE.md` and `spikes/godot-web/BUILD_MEASUREMENTS.json` record Godot 4.7.1, a standalone single-threaded Compatibility export, 39,980,310 raw bytes, 10,250,859 gzip bytes, and 7,272,446 Brotli bytes across seven startup files. No controlled browser run or first-playable capture exists. | The build is real feasibility evidence. Its payload is an unresolved load risk, not a paired budget result or smoothness result. |
| Unity feasibility | `UNITY_WEB_SPIKE.md` records Unity 6000.3.19f1 source scaffolding and 258,196 raw / 31,481 gzip / 24,253 Brotli bytes for the eight shared proof GLBs. No Editor, Web Build Support module, license, compiled player, or player payload existed. | Shared GLB size is not Unity runtime evidence. Unity has the larger build, runtime, and operational evidence gap. |
| Assets and manifests | `ASSET_MANIFEST.json` and `public/assets/runtime-manifest.json` retain asset version `1.0.0`, 587 asset records, 584 native frames, 16 atlases, and 107 animations. The engine-neutral proof manifest contains only eight GLBs. `3D_ASSET_PIPELINE_DECISION.md` says the production endpoint is future work and does not generate the roster; `art/3d/IMPORT_NOTES.md` says the proof pack is not copied into the production renderer. | The canonical proof assets show portability, not complete or optimized engine content coverage. |
| Implementation coverage | Durable task outcomes for 1349 and 1350 record no-op foundation and playable-slice work after the STOP decision. Task 1355 records no-op full-presentation work. The evaluated source independently shows those integrations absent. | No full engine implementation exists. |
| Asset production and optimization | Durable task outcomes for 1352, 1353, and 1354 record no-op character/roster, world/device/effects, and Web optimization work after the STOP gate. No source assets or optimized engine manifests were added. | Content completeness, LOD/delivery variants, staged loading, and optimized transfer are unproved. |
| Product parity | Durable task outcome 1356 records a no-op for solo, co-op, UI, input, and persistence parity. Standalone spikes omit the production React accessibility shell, real solo Worker, `RoomClient`, reconnect, and IndexedDB checkpoint lifecycle. | Touch, accessibility, saves, rooms, and lifecycle parity are unproved. |
| Operations and rollback | The retired engine stays outside the production Docker and Vite build. |

## Smoothness and play-feel rubric

The comparison contract requires the same `PB-ENGINE-COMPARE-1` bytes and timestamps, production
React DOM, assets, viewport, DPR cap, 33 ms solo delay, 100 ms room delay, and input path for both
backends. Each L40 and L100 tier requires a 15-second warm-up and three paired 120-second runs per
backend on a reference desktop, real Android Chromium hardware, and real iPhone Mobile Safari
hardware. Cold startup requires five fresh-profile runs per backend. None of those paired runs
exists.

| Rubric area | Required result | Honestly recorded result | Gate |
| --- | --- | --- | --- |
| Valid pair | Identical fixture, entity/static records, event timestamps, React DOM, assets, delays, resolution, environment, and production build. | The literal fixture seed is rejected by the five-word authority seed contract; no canonical shared stream exists. The standalone scenes use different records, data paths, input handlers, and DOM work. | Not reached |
| L40 frame pacing | On desktop, Android, and iPhone: p95 at most 18.667 ms, p99 at most 33.333 ms, long frames at most 1.0%, severe frames at most 0.1%; candidate p95 no more than 0.5 ms slower and long-frame rate no more than 0.25 percentage points higher than Pixi. | No qualified Pixi or candidate trace. Godot diagnostics were instrumented but not collected; Unity has no player. | Unproved |
| L100 material gain | On all three environments: p95 at most 25.000 ms, p99 at most 50.000 ms, long frames at most 5.0%, severe frames at most 1.0%, no visible frame above 200 ms; candidate must reduce both p95 and p99 by at least 15%, or reduce long-frame rate by at least 25% and at least 0.5 percentage points, with no frame metric regressing more than 5%. | No qualified Pixi or candidate trace on any environment. | Material improvement unproved |
| Main-thread stalls | At most two 50 ms tasks per minute at L40 and six per minute at L100, none above 200 ms; candidate count and blocked time no more than 5% above Pixi. | No long-task or GC trace for either route. | Unproved |
| Immediate play feel | Keyboard movement, pointer hover/selection, and touch-stick physical input-to-photon p95 at most 50 ms and p99 at most 75 ms; candidate p95 regression at most 8 ms and 5%. Camera and movement must also pass the paired feel review. | No physical capture and no paired feel session. The gate records no 240 fps-or-faster camera or dedicated latency instrument. | Unproved |
| Authoritative latency | Solo p95/p99 at most 125/175 ms; room at shaped 80 ms RTT p95/p99 at most 300/400 ms; candidate p95 regression at most 8 ms and 5%, with presentation delays unchanged. | Neither standalone spike uses the real Worker and room transport end to end; no paired latency result exists. | Unproved |

The current Pixi source does contain display-time interpolation, a capped DPR, integer zoom,
viewport culling, sprite reuse, cached palette filters, and hidden-tab ticker suspension. It also
contains plausible allocation and sorting costs in `PresentationBuffer.sample()` and
`IsoScene.render()`. Those are source observations and hypotheses, not measured proof for or
against either backend.

## Startup, load, memory, and browser budgets

| Area | Required preservation | Available candidate evidence | Conclusion |
| --- | --- | --- | --- |
| First playable | Cold p95 of five runs at most 5.0 seconds; candidate median no more than 10% and 250 ms above Pixi; warm median no more than 100 ms above Pixi. | No integrated candidate first-playable event and no paired browser starts. Godot's 86.06-second first import/export and 67.09-second cached-source export are build times, not browser startup. | Unproved |
| Download | Through first playable, candidate no more than both 20% and 750 KiB above Pixi; same origin only. | Godot's standalone Brotli accounting is 7,272,446 bytes, but there is no paired production-route total or replaced-Pixi accounting. Unity has no player payload. | Unproved; Godot payload is a material risk |
| Memory | L40 addition at most both 20% and 32 MiB; L100 at most both 20% and 64 MiB; retained growth after five destroy/remount cycles at most 10 MiB; no eviction, reload, context loss, or low-memory kill. | No browser/process/JS/GPU memory or five-remount result for either candidate. Unity's configured 64 MiB initial heap is not an observation. | Unproved |
| Supported browsers | Hard gates on desktop, real Android Chromium, and real iPhone Mobile Safari. | The gate inventoried a desktop and Pixel 7 Pro but ran neither; no iPhone was available. Vendor support tables are feasibility claims only. | Unproved |
| Mobile behavior | L40 pacing/latency, all gestures, crisp zoom 2/3/4, orientation, reduced motion, background/resume, and five context recreations; L100 must not crash or lose context and must show material gain on Android and iPhone. | No integrated mobile run. | Unproved |

## Functional and operational preservation

The source proves that the legacy application has the contracts listed below. It does not prove
that an absent candidate preserves them, and this decision does not relabel source inspection as a
runtime parity test.

| Contract | Existing production source | Candidate status |
| --- | --- | --- |
| Touch and accessibility | `GameCanvas`, `ProductionShell`, and `packages/ui` retain normalized keyboard/pointer/wheel/touch actions, focus protection, pinch/hold/emote gestures, a one-handed touch dock, semantic controls, live regions, and the accessibility mirror. | Not integrated or compared. Standalone engine controls cannot substitute for the React DOM. |
| Solo saves | `SoloAuthorityClient`, the solo Worker, and `IndexedDbSoloCheckpointStore` retain canonical checkpoint request, validation, save, and restore paths. | No candidate-shell pause, hide/resume, checkpoint, terminate, or restore record. |
| One-to-four-player rooms | `packages/content/src/tuning.json` sets `maxPlayers` to 4; `RoomClient` and `RoomManager` retain revision checks, ACK/resync, resume identity, ordered events, and room retention. | No candidate integration, two-client reconnect, or all-client retention record. |
| Content completeness | The production read model and sprite runtime retain all 587 records / 584 native frames / 16 atlases / 107 animations and the existing content bindings. | The engine proof pack covers eight neutral GLBs, not the complete plants, biomes, devices, hazards, VFX, UI state, and player presentation roster. |
| Versioning | Protocol 1.5, snapshot schema 5, run-state schema 6, content/tuning revisions, asset-manifest schema 1, asset version `1.0.0`, bundled build commit, WebSocket hello, and `/version.json` remain fail-closed in TypeScript. | No integrated engine artifact participates in or has demonstrated those checks. |
| Operations | `npm ci` and `npm run build` feed one Vite distribution; Fastify serves HTTP, `/ws`, static assets, `/healthz`, `/readyz`, and `/version.json`; Docker runs one Node process and SQLite writer, with build revision and readiness endpoints. | No candidate build enters this path. Candidate MIME types, precompression, immutable hashes, staged loading, failure UI, cache-bust behavior, telemetry, and low-end settings are absent. |
| Rollback | `ENGINE_MIGRATION_DECISION.md` defines a safe prospective boundary: retain Pixi, change only a scene adapter, and avoid authority/schema/data migrations. | This is a design, not a tested-by-construction path. No production-capable selector or engine route exists, so a configuration/default-route rollback has not been built or exercised. |

## Known gaps and operational risks

1. There is no production-shaped engine candidate and no selected engine version approved for
   production.
2. The declared fixture seed cannot create the canonical authority capture, and no approved
   replacement stream or exact timestamped input trace exists.
3. No paired frame, long-task, physical-latency, play-feel, startup, transfer, memory, browser,
   touch, accessibility, lifecycle, reconnect, save, room, build, or deploy evidence exists.
4. There is no real-iPhone Mobile Safari evidence and no physical photon-latency equipment record.
5. The eight neutral GLBs are proof assets only. The full living roster, world, devices, hazards,
   VFX, UI states, LOD/delivery variants, optimized manifests, and staged-load plan were not built.
6. Godot adds a 39,980,310-byte raw / 7,272,446-byte Brotli standalone startup set before any
   paired production accounting. Its TypeScript/Wasm bridge cost, Safari/mobile behavior, memory,
   lifecycle, and same-origin production integration remain unknown.
7. Unity lacks a player build and adds licensed Editor/Web Support/IL2CPP/package operation, a
   second managed runtime, unmeasured per-snapshot allocation/GC, and an unresolved whole-page
   keyboard/focus interaction.
8. Neither engine has immutable production artifacts, compatibility failure handling, correct
   candidate cache/MIME/precompression policy, operational telemetry, or a canary/rollback control
   in the existing one-service release path.

## Rollback trigger and action

No rollback is active because no candidate is deployed or selectable. Pixi remains the default.

For any future production-capable candidate, the rollback trigger is the first occurrence of any
of the following during canary or rollout:

- a hard or material-gain threshold in `ENGINE_MIGRATION_SCOPE.md` is missed;
- an authority tick/checksum, command, protocol/content/tuning/asset revision, solo checkpoint,
  reconnect identity, ordered event, or room-retention mismatch occurs;
- a touch gesture, focus path, accessible name/state/order, live-region announcement, content
  binding, or visible gameplay state differs from Pixi;
- first-playable, download, memory, context-loss, crash, or browser-support behavior exceeds its
  budget; or
- `/healthz`, `/readyz`, `/version.json`, WebSocket admission, immutable cache behavior, telemetry,
  or exact-commit release proof regresses.

The required action is to stop candidate exposure and set the default scene adapter back to Pixi
through the reviewed configuration/default-route control. The rollback must require no source
rescue, save migration, protocol downgrade, database change, server topology change, or user-data
repair. That action must be demonstrated before cutover; it has not been demonstrated today.

## Bounded prerequisites for reconsideration

A future cutover decision may be requested only after all of the following are committed and
available for review:

1. **Repair the comparison input.** Approve a valid deterministic seed mechanism and commit one
   canonical `PB-ENGINE-COMPARE-1` presentation stream, exact static/dynamic records, checksums,
   revisions, and timestamped input trace used byte-for-byte by Pixi and one exact pinned engine
   candidate.
2. **Construct one fair candidate.** Add only the engine-neutral `BrowserScenePort` and a
   non-default candidate route/selector inside the complete production React shell. Preserve the
   TypeScript authority, normalized input, DOM accessibility, Worker, `RoomClient`, persistence,
   audio, 33/100 ms delays, resolution, and assets.
3. **Complete delivery content.** Supply the complete presentation roster and engine delivery
   manifests with immutable hashes, validated LOD/content mappings, compression and staged-loading
   choices, and exact accounting against the existing 587-record / 584-frame / 16-atlas /
   107-animation production contract. Missing states must be zero.
4. **Make the build production-shaped.** Generate the pinned candidate from a clean checkout via
   the existing build entry point and serve it from the same Vite/Fastify distribution, Node
   process, origin, port, Docker image, SQLite writer, and reconciler path. Record MIME,
   precompression, cache, CSP, startup failure, compatibility, version, health/readiness, telemetry,
   and low-end behavior without adding manual release steps.
5. **Build rollback before promotion.** Keep Pixi shipped and selectable; make missing/unknown
   configuration fail to Pixi; prove a candidate-to-Pixi default change against the same immutable
   release without save, protocol, schema, database, or user-data repair.
6. **Run the declared evidence matrix.** Retain all raw traces and complete environment manifests
   for three paired L40 and L100 runs and five paired cold starts on desktop, real Android Chromium,
   and real iPhone Mobile Safari, plus physical input-to-photon, long-task/GC, memory, five-remount,
   orientation/background, and paired play-feel results. Every hard gate and the L100 material-gain
   gate must pass.
7. **Prove product parity.** Record identical accessible-DOM transcripts, touch behavior, solo
   pause/checkpoint/restore checksums, one-to-four-player lobby/run behavior, two-client reconnect,
   all-client retention, content bindings, version rejection, and operational coexistence.
8. **Issue new gates.** Commit a new vertical-slice `GO` decision based on those results, then a
   separately reviewed migration decision selecting the exact candidate. A changed engine or
   version must rerun the complete matrix and may not inherit prior results.

These prerequisites are evidence tasks, not authorization in this decision to add a candidate,
change the default route, deploy, or remove Pixi.

## Why HOLD follows

The cutover rule is conjunctive: the candidate must be a valid paired production build, pass every
hard functional and delivery gate, and show a material L100 smoothness gain on desktop, Android,
and iPhone without an out-of-bounds regression. The first condition is absent, every comparative
metric is unavailable, functional parity work was a no-op, and rollback exists only as an intended
architecture. Therefore cutover is not supportable on the available evidence, and the only honest
decision is to retain the Pixi production default and hold reconsideration to the bounded gates
above.
