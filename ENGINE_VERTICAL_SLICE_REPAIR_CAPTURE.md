# Plantboy repaired vertical-slice capture contract

CAPTURE_CONTRACT=PB-ENGINE-REPAIR-1

## Scope

This contract is the bounded handoff from the bridge repair to the later desktop/Pixel
requalification. It does not approve migration, revise `ENGINE_MIGRATION_SCOPE.md`, run the full
device matrix, or authorize deployment. Pixi remains the production default and immediate
fallback; a fallback capture is evidence of failure, not a Pixi result relabeled as Godot.

The only qualifying URLs are the built Fastify production routes below:

```text
/game-next?fixture=PB-ENGINE-COMPARE-1&tier=L40&backend=pixi&delay=solo
/game-next?fixture=PB-ENGINE-COMPARE-1&tier=L40&backend=godot&delay=solo
```

Both use the same `ProductionShell`, React/DOM accessibility surfaces, camera controller, 33 ms
delay, normalized input handlers, lifecycle path, fixture bytes, and monotonic capture epoch.

## Immutable workload identity

| Field | Required value |
| --- | --- |
| Fixture | `PB-ENGINE-COMPARE-1`, schema 1, L40, render-only composition |
| Source baseline | `abef6155172667ff68bc445ff1083c342749b1b5` |
| Manifest SHA-256 | `2722f6a87c48057cdaf6ad8689d30c60dd009be6fc5a74add2e5af72d4c9e7d6` |
| Stored presentation-stream SHA-256 | `6f98a7986dcf8047e905c071e3f5cae702818eeae4fede1db6bff86d45188d73` |
| Input-trace SHA-256 | `da65c4361b65841d9965530824b034482e58b39184a08d3c855c1fdda805cef1` |
| Authority cadence | 2,700 samples at 50 ms: 15 seconds warm-up plus 120 seconds measured |
| Ordered presentation events | 246 unique events, first sequence 1 and final sequence 865 |
| Input trace | 1,122 events over the measured 120 seconds |
| Composition | 171 static plus 40 dynamic records: 2 actors, 25 plants, 6 devices, 3 hazards, 2 pickups, 1 VFX, 1 indicator |

The browser loads the no-store manifest first, then requests the stream and input trace under cache
keys containing their declared SHA-256 values. It validates response metadata, stored and
decompressed byte counts, both hashes, every authority sample cursor/tick/checksum, ordered event
identity, and input ordering before installing the collector.

## Capture schema and validity

`window.PlantboyEngineComparison.capture()` returns schema 2. A usable result must have:

- `status: "measured-window-complete"` and `validity.ok: true`;
- `runtime.requestedAdapter` and `runtime.activeAdapter` equal to the URL backend;
- `runtime.fallback.occurred: false`, with no `fallback` or `blocked` transition;
- `fixtureReplay.consumedAuthoritySamples: 2700` and a raw 0–2,699 sample ledger;
- `fixtureReplay.consumedPresentationEvents: 246`, ending at sequence 865;
- `inputTrace.appliedEvents: 1122` and a raw 0–1,121 application ledger;
- `visibility.remainedForeground: true` and no hidden visibility transition;
- a complete visible-frame ledger spanning the measured window;
- nonempty periodic `rendererDiagnostics` plus backend-matched `finalRendererDiagnostics`; and
- the unchanged incomplete-environment qualification label unless every field required by the
  larger migration scope was separately and honestly collected.

The raw capture retains every measured RAF timestamp, every delivered authority sample with
delivery lag, every first-seen ordered presentation event, every applied input trace event, long
tasks, backend transitions, visibility transitions, periodic diagnostics, and final diagnostics.
Do not replace these ledgers with aggregates.

### Godot incremental-bridge proof

The Godot result is valid only when its final diagnostics establish all of the following:

| Counter relationship | Required result |
| --- | --- |
| Producer authority shape | 1 full snapshot + 2,699 deltas = 2,700 authority messages |
| Producer sequence | `bridgeCalls = snapshots + deltas + controls` and `bridgeLastSequence = bridgeCalls` |
| Producer cursors | final authority tick 2,699; final ordered event sequence 865 |
| Receiver authority | 2,700 accepted authority messages; final tick 2,699 |
| Receiver events | 246 accepted and 246 applied exactly once; final sequence 865 |
| Repair behavior | zero dropped samples, resyncs, rejected messages, and early discrete applies |
| Display ownership | engine render frames greater than zero; `bridgeDisplayFrameCalls = 0` |
| Raw costs | calls, snapshots, deltas, controls, creates, updates, removes, encoded bytes, encode time, synchronous crossing time, parse/apply time, render cursors, and discrete-state counters retained |

`displayFrameCalls` is browser bookkeeping for both adapters. For Godot it must be much larger than
zero while `bridgeDisplayFrameCalls` remains zero; the bridge is allowed to cross only authority-
cadence snapshot/delta messages and bounded controls. A full JSON message per display frame fails
this contract even if frame percentiles look better.

### Artifact identity

The Godot diagnostics and `runtime.artifact` must identify the committed bridge-v2 payload:

| Field | Required value |
| --- | --- |
| Bridge | `plantboy-godot-bridge-v2` |
| Artifact revision | `ea787142ed51e9c7` |
| Artifact source commit | `bd28ae47c2f21ea7fa8458e6681f56210950a25a` |
| First-playable raw bytes | 40,030,294 |
| First-playable gzip bytes | 10,351,792 |
| First-playable Brotli bytes | 7,267,916 |

These are deterministic committed-file facts, not observed transfer or startup timing. The source
commit at the capture root must also be retained separately as `sourceCommit`.

## Serving and cache safeguards

Use the built Fastify application, never Vite preview, for evidence. The stored fixture file
`l40.presentation-stream.json.gz` is itself a gzip archive and must be served as:

```text
Content-Type: application/gzip
Content-Encoding: (absent)
Content-Length: 826952
```

Setting `Content-Encoding: gzip` on that URL makes Chrome transparently decode the stored archive
before the fixture verifier sees it. That was the prior cache/content-encoding failure and must be
rejected, not measured. The schema-2 capture records the final response URLs, media types,
encodings, and available lengths. Hash-qualified cache keys prevent an older fixture body from
being accepted under a newer manifest.

This rule is specific to the stored fixture archive. Negotiated `.wasm`, `.js`, and `.pck`
responses may correctly use `Content-Encoding: br` or `gzip` while retaining the media type of the
raw resource. The mutable fixture and runtime manifests remain `no-store`; content-addressed
payloads remain immutable.

## Desktop procedure

Build and serve one exact source commit through Fastify, then capture Pixi and Godot symmetrically.
The repository runner creates a separate temporary Chrome profile for each invocation, brings the
page target to the foreground, requires two visible RAF callbacks before capture, rejects backend
mismatch/fallback/background/incomplete diagnostics, writes the raw schema-2 result, and removes
only its own temporary profile:

```text
node engine/godot/tools/capture-browser-comparison.mjs <loopback-comparison-url> <output.json>
```

Use the same viewport, DPR, Chrome build, origin, source commit, run order declaration, and server
process for the pair. Do not reuse an output path or edit a raw result after capture.

## Pixel 7 Pro foreground-target procedure

The real-Android capture may use the existing Chrome profile, but it must not mutate unrelated
browser state:

1. Serve the same built Fastify commit on a dedicated loopback port and expose only that port with
   `adb reverse`. Record the exact origin and reverse mapping.
2. Inventory the currently active Chrome target ID. Create a new Plantboy comparison tab rather
   than navigating an existing user tab.
3. Activate that exact target through CDP (`Target.activateTarget` / `Page.bringToFront`) before
   the capture epoch. Require `document.visibilityState === "visible"` and at least two advancing
   RAF callbacks.
4. Poll the exact target ID, not whichever page happens to be first in `/json/list`. Abort on a
   target change, hidden state, zero-frame window, backend mismatch, fallback, or invalid schema-2
   completion.
5. Capture Pixi and Godot with the same orientation, viewport, DPR, origin, source, power state,
   and procedure. Close only the newly created Plantboy tab after each run.
6. Reactivate the target that was visible before the pair. Remove only the dedicated `adb reverse`
   mapping when finished.

Do not run `pm clear`, clear Chrome's global cache/storage, close unrelated tabs, change the user's
default browser state, or use a background tab as a proxy. The hash-qualified fixture URLs and a
dedicated origin provide capture isolation without erasing user data.

## Reject, do not repair during evidence collection

Reject the result if any requested/active backend differs; fallback occurred; fixture response
encoding is unsafe; any of 2,700 authority samples, 246 presentation events, or 1,122 inputs is
missing; the window is incomplete; the page was hidden; diagnostics are absent/mixed; Godot used a
display-loop bridge call, resync, reject, or dropped sample; or immutable artifact identity differs.

The later evidence task records the raw failed attempt only if useful for explaining the stop. It
must not patch source, substitute another workload, clear unrelated browser state, or silently
turn the failure into a qualifying pair.
