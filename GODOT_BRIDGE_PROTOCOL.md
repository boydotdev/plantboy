# Plantboy Godot bridge v2

## Status and ownership

`plantboy-godot-bridge-v2` is the browser/Godot **presentation** protocol. Its canonical TypeScript
types and hard bounds are in `packages/engine-client/src/godot-bridge-protocol.ts`; the producer is
`GodotScenePort` in `packages/engine-client/src/godot-port.ts`.

The browser remains the owner of the 20 Hz TypeScript authority, accepted read models, normalized
input, camera targeting, lifecycle, and Pixi fallback. Godot may buffer and interpolate accepted
presentation samples, but it must not run gameplay, emit input or commands, access the Worker or
room transport, or request an authority/network resync.

The Godot receiver in `engine/godot/src/main.gd` implements this contract and the committed Web
artifact identifies itself as v2. Pixi remains the immediate fallback for manifest, startup,
protocol, validation, or fatal receiver failures; publishing v2 does not authorize a production
cutover.

## Browser-to-Godot messages

Every message is UTF-8 JSON with `protocolVersion: "plantboy-godot-bridge-v2"` and one global,
positive, contiguous `sequence`. Control messages may precede the initial snapshot and interleave
with authority messages.

| `kind` | Contract |
| --- | --- |
| `snapshot` | Atomic replacement of the stable-ID record map. Carries `reason` (`initial`, `run_changed`, `resync`, or `resumed`), all authority fields, and sorted `records`. |
| `delta` | One newly accepted authority sample. Carries `baseAuthorityTick`, current authority fields, and sorted, disjoint `creates`, `updates`, and `removes`. |
| `resize` | Immediate CSS width, height, and DPR control. |
| `targeting` | Immediate nullable pointer `hoverTile`; authority focus and urgent targets also travel with authority samples. |
| `lifecycle` | Immediate `suspended`, `resumed`, or `destroyed` control. Resume is followed by a full `resumed` snapshot. |

The authority fields are `runId`, `authorityTick`, `readModelSchemaRevision`, acceptance-time
`sampleTimeMs`, `presentationDelayMs`, camera, viewport, targeting, `reducedMotion`, and strictly
increasing `events`. The configured delay remains 33 ms for solo and 100 ms for room-shaped
presentation. A Godot `present()` display-frame call is bookkeeping only: it never samples the
browser presentation buffer, advances the shared camera, stringifies a bridge message,
synchronously calls Godot, or causes a full scene apply. The browser advances the shared
`CameraController` once per accepted authority sample; Godot interpolates the received camera
states at its own render cadence.

Record identity is `${kind}:${entityId}`. A delta is valid only against its exact
`baseAuthorityTick`: creates name absent IDs, updates name present IDs, and removes name present
IDs, with no duplicate or cross-list ID. Empty C/U/R lists are valid when a new authority tick only
changes common state or advances time. Run changes use a full snapshot and reset sample and event
cursors.

## Godot-to-browser messages

Godot may emit only these bounded v2 messages:

| `kind` | Contract |
| --- | --- |
| `ready` | Identifies `engine: "Godot"` and its bounded `engineVersion`. |
| `metrics` | Cumulative parse/apply time, current visible/culled/pooled/effect/reject counters, and the engine-owned render-loop counters below. |
| `resync_request` | Reports `expectedSequence`, rejected `receivedSequence`, receiver `runId`, `lastAuthorityTick`, `lastEventSequence`, and a bounded `reason`. |
| `error` | Bounded `code`, `message`, and `fatal`; the browser fails the candidate closed. |

The `metrics` message also carries the engine-owned render-loop counters that prove the receiver
stayed active and rendered correctly: `renderFrameCount` and `lastRenderFrameTimeMs` show the
`_process` loop actually rendered; `acceptedAuthorityMessages`, `acceptedEventCount`,
`appliedEventCount`, and `lastEventSequence` show it consumed every ordered event once;
`lastRenderBeforeAuthorityTick`, `lastRenderAfterAuthorityTick`, and `lastRenderSampleTimeMs`
identify the latest valid authority pair the last frame interpolated between; and
`discreteStateApplyCount`, `lastDiscreteStateSampleTimeMs`, and `discreteStateEarlyApplies` prove
discrete boundaries are applied only when the delayed clock reaches their authority sample time.
All counter fields are optional so an artifact published before the repair still passes metrics
parsing; the browser surfaces them as `engine*` diagnostics fields.

A resync request repairs **renderer state only**. The browser validates that its cursors are not
behind the receiver, coalesces requests outside the synchronous crossing, and sends an atomic
`snapshot` with `reason: "resync"`. Because the producer sequence advances after every completed
synchronous call, a resync snapshot may jump over rejected messages; the receiver must accept that
snapshot as the new sequence baseline. Until it accepts the snapshot it must reject/freeze deltas,
while still allowing bounded lifecycle and resize controls. A run-ID mismatch resets the event
cursor instead of replaying events from another run.

## Hard bounds and failure behavior

The exported `GODOT_BRIDGE_LIMITS` object is authoritative:

| Limit | Value |
| --- | ---: |
| Records in state/snapshot | 1,024 |
| Total creates + updates + removes | 1,024 |
| Ordered events / urgent targets | 128 / 128 |
| Receiver authority-sample queue | 8 |
| Snapshot or delta UTF-8 bytes | 1,048,576 |
| Control or inbound UTF-8 bytes | 16,384 |
| Total synchronous crossings / rolling second | 120 |
| Identifier / run ID / event detail | 160 / 160 / 1,024 characters |
| Viewport dimension / presentation delay | 16,384 px / 1,000 ms |

All numeric fields must be finite; ticks, message/event sequences, schema revisions, IDs, layers,
and counters must be safe integers in their declared ranges. The producer rejects duplicate IDs,
regressed ticks, unordered events, non-finite values, overflow, oversized strings or messages,
call-rate overflow, and re-entrant crossings. Any malformed version, shape, cursor, or receiver
event fails the Godot candidate closed and preserves authority through the Pixi fallback.

## Receiver implementation

The receiver keeps the newest authority truth in a bounded dictionary keyed by stable record ID.
A snapshot validates into a temporary map before atomically replacing that truth; a delta validates
its exact base tick, disjoint sorted create/update/remove lists, resulting count, events, and common
authority fields before mutating the map. Nodes are acquired only for displayed records and are
reused from resource pools on removals, run changes, and resource swaps.

Each changed record retains a capped timeline of authority-stamped values. Godot advances those
timelines from its own process loop at `now - presentationDelayMs`: position and opacity may
interpolate between accepted samples, while resource, state, frame, animation, facing, palette,
layer, footprint, visibility, create, and remove boundaries change only when display time reaches
their authority sample. Static unchanged records are not rebuilt per display frame; only dirty
timelines, animated records, targeting/VFX, and thresholded camera culling receive frame work.

Ordered events enter a bounded delayed queue once and advance the accepted event cursor once. A run
change clears records, delayed transitions, targeting, effects, and event state before installing
the new snapshot. Sequence or authority-base gaps freeze deltas and coalesce one
`resync_request`; only a validated `resync` snapshot may jump the global sequence and establish a
new baseline. Resize and lifecycle controls remain bounded while resync is pending. Resume requires
its full snapshot, destroy clears receiver state, and fatal version/shape/size/count/number/schema
violations hide the candidate and emit a typed fatal error so the browser preserves authority and
falls back to Pixi.

The receiver emits cumulative parse/apply time, visible/culled/pooled/effect counts, rejected
message count, and the engine-owned render-loop counters in the typed metrics shape, so a later
comparison can prove Godot stayed active and rendered from the latest valid authority pair without
advancing discrete state early. The pinned single-threaded Godot Web export and manifest use
bridge v2. Performance requalification remains task 1357 and is not part of this implementation.

Producer diagnostics distinguish total bridge calls, full snapshots, deltas, controls, cumulative
creates/updates/removes, UTF-8 bytes, JSON encode time, synchronous crossing time, resync requests,
producer-plus-receiver rejects, authority samples received, display-frame calls, display-frame
bridge calls, and final producer/receiver sequence, authority-tick, and event cursors. They also
carry the loaded artifact protocol, revision, source commit, and first-playable raw/gzip/Brotli byte
totals. Existing renderer-neutral counters remain populated for the comparison collector.

For the immutable `PB-ENGINE-COMPARE-1` repair capture, schema 2 accepts Godot only when the actual
backend remains Godot with no fallback, all 2,700 authority samples are consumed as exactly one
initial snapshot plus 2,699 deltas, all 246 ordered events are accepted and applied through final
sequence 865, and the receiver reports no resync, rejection, drop, or early discrete-state apply.
Every bridge call must be classified and contiguous, while display-frame bridge calls must remain
zero. The capture preserves the raw authority, input, event, visibility, transition, periodic
diagnostic, and final diagnostic records needed to audit those conclusions. The complete fail-closed
capture contract, including immutable identities and foreground-browser safeguards, is
`ENGINE_VERTICAL_SLICE_REPAIR_CAPTURE.md`.
