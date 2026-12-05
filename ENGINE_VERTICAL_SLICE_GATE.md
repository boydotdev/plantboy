# Plantboy repaired engine vertical-slice reopening gate

GATE=STOP

- Decision date: 2026-08-05 America/Los_Angeles (2026-08-06 UTC)
- Reopening authority: Will's parent answer `#4985` selected bounded repair and requalification
- Evaluated repository commit: `e871afc34b28d1f23226da7e6b3a1545fe536642`
- Evaluated repository tree: `addaa06a48613bb7db1ed17b524f70f4d5ca4f18`
- Requalification evidence commit: `2dbc201e388dae0cb2928f35099b0ac74c772c6e`
- Source repair: `bd28ae47c2f21ea7fa8458e6681f56210950a25a`
- Built capture commit: `70fb7cf2441faffe657444e9b88b05e02f2c10c4`
- Candidate: Godot 4.7.1-stable, Compatibility/WebGL 2, single-threaded
- Candidate artifact: revision `ea787142ed51e9c7`, bridge `plantboy-godot-bridge-v2`
- Comparison contract: `ENGINE_MIGRATION_SCOPE.md`, fixture `PB-ENGINE-COMPARE-1`, L40 solo
- Production/default/fallback backend: PixiJS 8.12.0
- Candidate route: non-default `/game-next`; normal `/` and `/r/:roomCode` remain Pixi
- New measurements collected by this decision task: none

## Decision

Do not reopen the browser-engine migration. Retire this Godot candidate under the current product
contract and keep Pixi as the production default and fallback.

The bounded repair succeeded technically: bridge-v2 moved presentation transfer from browser
display cadence to authority cadence, Godot now owns its render loop, and the retained-timeline fix
prevents discrete state from appearing before its authority boundary. Both capture-valid desktop
and Pixel pairs completed every authority message, ordered presentation event, and scripted input
without fallback, drop, resync, rejection, or early discrete-state application.

Those correctness results are necessary but not sufficient. The repaired candidate still fails the
original L40 hard and paired no-regression limits on both available pairs, shows no credible
material smoothness value, and exceeds the unchanged incremental first-playable allowance by
6,499,916 Brotli bytes before adapter, manifest-response, or HTTP overhead. No message in this
task revises that allowance.

Another narrow repair is not justified. The previously measured display-frame bridge bottleneck
was removed by orders of magnitude, yet end-to-end Godot frame pacing remains worse. The repaired
evidence does not isolate a new bounded source defect whose correction could plausibly clear both
frame pacing and payload. The supported payload alternative is a custom Godot runtime build with a
new Emscripten/SCons/profile/provenance lane, not a narrow repair, and `size_extra` may trade away
runtime speed while frame pacing is already failing.

## Reopening rule applied

The reopening rule is conjunctive. Failure of any row prohibits reopening.

| Requirement | Repaired evidence | Result |
| --- | --- | --- |
| Valid available pairs | One capture-valid Pixi/Godot pair on desktop Chrome and one on a physical Pixel 7 Pro; each used the built Fastify route, full React shell, identical fixture, 15-second warm-up, 120-second measured window, 33 ms delay, and all 1,122 inputs. | Satisfied for the bounded decision |
| L40 hard limits | Candidate p95 at most 18.667 ms, p99 at most 33.333 ms, long frames at most 1.0%, severe frames at most 0.1%, and L40 long-task limits. | Failed: desktop Godot p95, severe frames, and long tasks fail; Pixel Godot p95 fails |
| Paired L40 no-regression | Candidate p95 no more than 0.5 ms slower and long-frame rate no more than 0.25 percentage points higher than paired Pixi. | Failed on both pairs and both metrics |
| Material smoothness value | A credible improvement in end-to-end frame pacing/play feel, not merely work moved outside the browser recorder. | Failed: repaired Godot is slower at p95 and worse for long frames on both pairs; no positive subjective result exists |
| Authority and input semantics | Identical authority/input ownership, complete ordered delivery, no early discrete state, and engine-owned display interpolation. | Satisfied by the repaired bridge contract on both pairs |
| Fallback and accessibility architecture | Pixi remains default/fallback; the candidate changes only `BrowserScenePort`; React DOM, mirror, normalized input, Worker/room authority, persistence, and audio remain owned by the existing application. | Preserved by current source; formal runtime accessibility parity remains outside this bounded evidence |
| Incremental payload | Candidate increment no more than 750 KiB (768,000 bytes), with the existing 20% condition unchanged. | Failed: candidate startup artifacts are 7,267,916 Brotli bytes, at least 6,499,916 bytes over |

## Repaired L40 results

All percentages use the complete visible-frame ledgers in
`ENGINE_VERTICAL_SLICE_REPAIR_MEASUREMENTS.md`. Long frames are greater than 33.333 ms; severe
frames are greater than 50.000 ms.

| Environment and metric | Pixi | Repaired Godot | Godot minus Pixi | Gate effect |
| --- | ---: | ---: | ---: | --- |
| Desktop p95 | 25.3 ms | 25.9 ms | +0.6 ms | Fails 18.667 ms hard and +0.5 ms paired limits |
| Desktop p99 | 27.2 ms | 27.2 ms | 0.0 ms | Passes 33.333 ms hard limit |
| Desktop long frames | 16 / 0.193% | 42 / 0.492% | +0.299 pp | Fails +0.25 pp paired limit |
| Desktop severe frames | 8 / 0.096% | 22 / 0.257% | +0.161 pp | Fails 0.1% hard limit |
| Desktop long tasks | 2 / 270 ms | 19 / 1,706 ms | +17 / +1,436 ms | Fails count, maximum, and paired limits |
| Pixel p95 | 16.8 ms | 25.1 ms | +8.3 ms | Fails 18.667 ms hard and +0.5 ms paired limits |
| Pixel p99 | 16.9 ms | 25.2 ms | +8.3 ms | Passes 33.333 ms hard limit |
| Pixel long frames | 1 / 0.014% | 26 / 0.377% | +0.363 pp | Fails +0.25 pp paired limit |
| Pixel severe frames | 0 / 0.000% | 3 / 0.043% | +0.043 pp | Passes 0.1% hard limit |
| Pixel long tasks | 0 / 0 ms | 0 / 0 ms | 0 | Passes available L40 task limits |

The Pixel p95 gap is 16.8 to 25.1 ms on the same physical device and route procedure. The desktop
pair independently misses both paired caps. These are end-to-end visible-frame measurements while
the active adapter is Godot, fallback is false, and Godot reports nonzero engine render frames;
they cannot be explained as Pixi fallback or merely moving work out of the browser recorder.

## What the repair changed causally

### Bridge-v2 removed the display-loop snapshot bottleneck

The earlier adapter sampled and serialized the complete 211-record presentation on browser display
frames. The repaired `GodotScenePort.accept()` now emits one initial snapshot, 2,699 authority-
cadence deltas, and bounded controls. `GodotScenePort.present()` performs bookkeeping only: no
presentation sampling, camera advancement, JSON encoding, synchronous bridge crossing, or scene
application occurs there. Godot's `_process()` owns per-render camera/entity interpolation and
effect updates from the accepted timeline.

The final diagnostics prove that ownership rather than inferring it:

| Bridge-v2 diagnostic | Desktop | Pixel 7 Pro |
| --- | ---: | ---: |
| Browser display-frame calls / Godot render frames | 9,700 / 9,621 | 7,703 / 7,699 |
| Bridge calls | 3,031 | 3,001 |
| Full snapshots + deltas + controls | 1 + 2,699 + 331 | 1 + 2,699 + 301 |
| Encoded bytes | 4,576,860 | 4,573,406 |
| JavaScript encode time | 79.4 ms | 315.4 ms |
| Synchronous bridge time | 857.9 ms | 3,239.1 ms |
| Godot parse/apply time | 620.7 ms | 2,484.3 ms |
| Display-loop bridge crossings | 0 | 0 |

Relative to bridge-v1, bridge-v2 reduced encoded bytes by 99.0% on desktop and 98.4% on Pixel, and
synchronous crossing time by 97.8% and 94.9% respectively. The major known bottleneck was therefore
actually removed. The remaining paired regressions are the repaired route's outcome, not the old
bridge cost replayed.

### The authority-boundary defect is fixed

On a slow Pixel frame, the bounded eight-sample timeline could discard older entries while the
current presentation time was still earlier than the first retained entry. The renderer then
selected that future entry and exposed discrete state early. The repaired
`_render_record_timeline()` now keeps the currently presented or absent state until the retained
entry's authority time. Both final runs report:

- 2,700 accepted authority messages through tick 2,699;
- 246 accepted and exactly-once applied ordered events through sequence 865;
- 1,122 applied inputs;
- zero drops, resyncs, rejected messages, display-loop crossings, and early discrete-state applies;
  and
- one full snapshot plus 2,699 deltas, with contiguous producer/receiver cursors.

This closes the correctness defect that triggered the repair. It does not convert the remaining
frame distribution into a pass.

## Payload blocker

The immutable schema-v2 artifact manifest and `GODOT_WEB_PAYLOAD_FEASIBILITY.md` record:

| First-playable component | Brotli bytes |
| --- | ---: |
| `plantboy.js` loader | 59,857 |
| `plantboy.pck` project pack | 113,431 |
| `plantboy.wasm` official runtime | 7,094,628 |
| **Candidate startup total** | **7,267,916** |
| Unchanged incremental allowance | 768,000 |
| **Minimum gap** | **6,499,916** |

The standard runtime alone is 6,326,628 bytes over the entire allowance. The candidate adapter,
mutable manifest response, and HTTP overhead can only increase the total. Existing reductions have
already removed the standalone HTML, splash, Web Audio worklets, unrelated resources, and unused
texture variants; the remaining supported route is a custom runtime build or an explicit product-
constraint revision. Neither exists in the authoritative thread, and neither is credited here.

## Architecture preservation and evidence limits

The repaired source preserves the intended boundary:

- `selectBrowserSceneBackend()` selects Pixi for normal production paths and Godot only for the
  explicit candidate route (or development configuration).
- `createBrowserScenePort()` dynamically imports the Godot adapter only when selected, so the
  default route does not request the candidate runtime.
- `GameCanvas` mounts Godot behind the shared port and immediately mounts Pixi if Godot blocks or
  fails, preserving authority state.
- `ProductionShell` remains the owner of the accessibility mirror, live regions, semantic UI,
  normalized input, solo Worker, room client, persistence, and audio.
- The valid captures ran the full shared React shell and reported requested/active Godot with no
  fallback.

The bounded evidence did not collect three repetitions, L100, room shaping, Mobile Safari,
physical input-to-photon latency, cold/warm startup timings, browser/GPU memory, lifecycle/reconnect,
a formal accessibility transcript, or subjective handling. No credit or failure is imputed to
those fields. They are unnecessary to this STOP because the repaired slice already fails required
L40 and payload conditions.

## Raw evidence identity

| Capture | Path | SHA-256 |
| --- | --- | --- |
| Desktop Pixi | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-pixi-solo-desktop-requalified.json` | `69307bafe8adfcc471c390b812fa329bfd76f042d4cd245f4bab67d8f4d7e0b7` |
| Desktop Godot | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-godot-solo-desktop-requalified.json` | `569f9a6a954b489b5cf41eddb142a2c62e092ab9c498b5150803564e976d9a85` |
| Pixel Pixi | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-pixi-solo-pixel7pro-requalified.json` | `c907f3275e90b852b51e7330052e91bdb2bf34c500f154aa3359edae5235ec1c` |
| Pixel Godot | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-godot-solo-pixel7pro-requalified.json` | `608576e92cd07923931ed1a0a5ce3c28e7e42ade777f845be3ab15c1b92dc7ff` |

Every retained result is schema 2, `measured-window-complete`, `validity.ok: true`, foreground for
the complete window, requested/active backend matched, and fallback-free. Their environment label
remains `exploratory-only-environment-manifest-incomplete`, which permits rejection on observed
failures but cannot support approval.

## Bounded closure

Retire Godot 4.7.1 artifact `ea787142ed51e9c7` as Plantboy's migration candidate under the current
contract. Preserve its source, non-default route, immutable artifact, raw evidence, and repair
documents as an auditable experiment, but do not fund another bridge/renderer repair, the L100/full
device matrix, engine content migration, custom-template toolchain, rollout, or cutover.

Keep Pixi as the production default and fallback. This report does not change routes or delete the
candidate; any later cleanup is separately scoped. A future engine effort would require a new
product decision (including any explicit payload-budget revision), a new candidate or newly
isolated causal hypothesis, and a fresh gate. It is not a continuation authorized by this repair
sequence.
