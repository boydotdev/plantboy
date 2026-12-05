# Plantboy engine vertical-slice repair measurements

REPAIR_REQUALIFICATION=STOP

## Outcome

The retained-timeline authority-boundary repair works, but it does not reopen the engine
migration. Both repaired Godot captures completed the bridge-v2 correctness contract with all
2,700 authority messages accepted, all 246 ordered presentation events accepted and applied once,
all 1,122 trace events applied, and zero dropped samples, resyncs, rejected messages, or early
discrete-state applies.

The repaired candidate still misses the L40 smoothness gates:

- On the real Pixel 7 Pro, Godot's 25.1 ms p95 is 8.3 ms slower than Pixi and its 0.377% long-frame
  rate is 0.363 percentage points higher. Those exceed the paired limits of +0.5 ms and +0.25
  percentage points. Godot also exceeds the 18.667 ms absolute p95 limit.
- In desktop headless Chrome, Godot is 0.6 ms slower at p95 and 0.299 percentage points higher in
  long-frame rate, so it misses both paired limits. Its 25.9 ms p95, 0.257% severe-frame rate, and
  main-thread long-task results also miss absolute limits.
- Artifact revision `ea787142ed51e9c7` contributes 7,267,916 Brotli bytes through first playable,
  which is 6,499,916 bytes over the unchanged 768,000-byte incremental allowance before adapter,
  manifest-response, or HTTP overhead.

`ENGINE_VERTICAL_SLICE_GATE.md` therefore remains `GATE=STOP`. Pixi remains the production default
and fallback. This document neither approves a migration nor expands the intentionally incomplete
qualification matrix.

## Repair and immutable build identity

The failing slow-device condition occurred when the bounded Godot timeline had already discarded
older samples and the current presentation time was still earlier than the first retained sample.
The renderer selected that first retained, future sample and applied discrete state before its
authority boundary. Commit `bd28ae47c2f21ea7fa8458e6681f56210950a25a` now holds the current
display state in that interval instead of selecting a future retained sample.

| Field | Requalified value |
| --- | --- |
| Source-fix commit | `bd28ae47c2f21ea7fa8458e6681f56210950a25a` |
| Built capture commit | `70fb7cf2441faffe657444e9b88b05e02f2c10c4` |
| Godot artifact revision | `ea787142ed51e9c7` |
| Bridge | `plantboy-godot-bridge-v2` |
| Godot / renderer / threads | 4.7.1-stable / Compatibility WebGL 2 / single-threaded |
| First-playable bytes | 40,030,294 raw / 10,351,792 gzip / 7,267,916 Brotli |
| Fixture | `PB-ENGINE-COMPARE-1`, schema 1, L40 render-only composition |
| Fixture manifest SHA-256 | `2722f6a87c48057cdaf6ad8689d30c60dd009be6fc5a74add2e5af72d4c9e7d6` |
| Stored stream SHA-256 | `6f98a7986dcf8047e905c071e3f5cae702818eeae4fede1db6bff86d45188d73` |
| Input trace SHA-256 | `da65c4361b65841d9965530824b034482e58b39184a08d3c855c1fdda805cef1` |
| Fixture archive delivery | `application/gzip`; no `Content-Encoding`; 826,952 bytes |

The pinned Node 24.11.1 `npm run build` passed for the full built capture commit. It validated the
2,700-sample fixture and immutable Godot export, completed TypeScript and content boot checks, and
emitted the Vite browser distribution. The same built Fastify process served `/version.json` as
commit `70fb7cf2441faffe657444e9b88b05e02f2c10c4` and served all four captures.

## Bounded paired method

Exactly one qualifying Pixi-then-Godot pair was retained for each requested environment. Each run
used `/game-next`, the same production React shell, fixture bytes, 33 ms solo presentation delay,
normalized input handlers, 15-second warm-up, and 120-second measured window. No raw timestamp or
event ledger was filtered.

| Environment | Pair conditions |
| --- | --- |
| Desktop Chrome | Chrome 151.0.7922.75, separate fresh headless profile per run, 1280 × 633 CSS px, DPR 1, built Fastify loopback origin |
| Pixel 7 Pro Chrome | Physical Google Pixel 7 Pro (`cheetah`), Chrome 150.0.7871.186, 411 × 770 CSS px, DPR 2.625, one owned foreground tab per run over dedicated ADB-reversed Fastify loopback |

Every retained result is schema 2, `measured-window-complete`, `validity.ok: true`, foreground for
the complete window, requested/active backend matched, and fallback-free. Each retains 2,700 raw
authority deliveries, 246 raw presentation events ending at sequence 865, 1,122 raw input
applications, every visible RAF timestamp, periodic backend-matched diagnostics, final diagnostics,
and the exact response metadata.

Two desktop Godot attempts were discarded before a raw result was written because the temporary
Chrome target reported `visibilityState: hidden`; one had reached 75 seconds and one failed during
startup. The qualifying retry stayed visible and focused throughout. The strict foreground rule
was not weakened.

All four raw records retain the required
`exploratory-only-environment-manifest-incomplete` qualification. In particular, desktop was not a
configured/measured physical 60 Hz display, and the capture schema does not contain every required
device, graphics, power, cache, network, latency, or memory field. The bounded evidence can retain
STOP on observed failures but cannot approve GO.

## L40 frame pacing

Long frames are intervals greater than 33.333 ms; severe frames are greater than 50.000 ms.
Percentages use each result's complete visible-frame sample count.

### Desktop Chrome

| Metric, 120-second measured window | Pixi | Godot | Godot minus Pixi | Gate result |
| --- | ---: | ---: | ---: | --- |
| Frame intervals | 8,298 | 8,545 | +247 | Complete ledgers |
| p95 interval | 25.3 ms | 25.9 ms | +0.6 ms | Godot fails 18.667 ms hard and +0.5 ms paired limits |
| p99 interval | 27.2 ms | 27.2 ms | 0.0 ms | Godot passes 33.333 ms hard limit |
| Maximum interval | 209.1 ms | 198.7 ms | -10.4 ms | No L40 maximum gate; retained without filtering |
| Long frames | 16 / 0.193% | 42 / 0.492% | +0.299 pp | Godot passes 1.0% hard, fails +0.25 pp paired limit |
| Severe frames | 8 / 0.096% | 22 / 0.257% | +0.161 pp | Godot fails 0.1% hard limit |
| Estimated animation cadence | 74.07 Hz | 80.00 Hz | +5.93 Hz | Diagnostic only; environment is not qualified 60 Hz hardware |
| Main-thread long tasks | 2 / 270 ms / 213 ms max | 19 / 1,706 ms / 225 ms max | +17 / +1,436 ms / +12 ms max | Godot fails count, 200 ms maximum, and paired count/blocked-time limits |
| Input trace events | 1,122 / 1,122 | 1,122 / 1,122 | 0 | Complete |

### Pixel 7 Pro Chrome

| Metric, 120-second measured window | Pixi | Godot | Godot minus Pixi | Gate result |
| --- | ---: | ---: | ---: | --- |
| Frame intervals | 7,156 | 6,904 | -252 | Godot presented fewer frames |
| p95 interval | 16.8 ms | 25.1 ms | +8.3 ms | Godot fails 18.667 ms hard and +0.5 ms paired limits |
| p99 interval | 16.9 ms | 25.2 ms | +8.3 ms | Godot passes 33.333 ms hard limit |
| Maximum interval | 33.5 ms | 50.3 ms | +16.8 ms | No L40 maximum gate; retained without filtering |
| Long frames | 1 / 0.014% | 26 / 0.377% | +0.363 pp | Godot passes 1.0% hard, fails +0.25 pp paired limit |
| Severe frames | 0 / 0.000% | 3 / 0.043% | +0.043 pp | Godot passes 0.1% hard limit |
| Estimated animation cadence | 59.52 Hz | 59.52 Hz | 0.00 Hz | Same cadence estimate |
| Main-thread long tasks | 0 / 0 ms | 0 / 0 ms | 0 | Passes available L40 task limits |
| Input trace events | 1,122 / 1,122 | 1,122 / 1,122 | 0 | Complete |

The Pixel result is sufficient to reject the repaired candidate under the L40 rule: one hard-gate
failure or one paired no-regression failure prohibits GO, and this result has all three.

## Repaired bridge proof and cost

| Final Godot diagnostic | Desktop | Pixel 7 Pro |
| --- | ---: | ---: |
| Display-frame calls / engine render frames | 9,700 / 9,621 | 7,703 / 7,699 |
| Bridge calls | 3,031 | 3,001 |
| Full snapshots + deltas + controls | 1 + 2,699 + 331 | 1 + 2,699 + 301 |
| Snapshot/delta creates + updates + removes | 0 + 9,866 + 0 | 0 + 9,866 + 0 |
| Encoded bytes | 4,576,860 | 4,573,406 |
| JavaScript encode time | 79.4 ms | 315.4 ms |
| Synchronous bridge crossing time | 857.9 ms | 3,239.1 ms |
| Godot parse/apply time | 620.7 ms | 2,484.3 ms |
| Accepted authority messages / final tick | 2,700 / 2,699 | 2,700 / 2,699 |
| Accepted + applied events / final sequence | 246 + 246 / 865 | 246 + 246 / 865 |
| Discrete-state applies / early applies | 14,386 / 0 | 14,523 / 0 |
| Drops / resyncs / rejects / display-loop crossings | 0 / 0 / 0 / 0 | 0 / 0 / 0 / 0 |

For both runs, `bridgeCalls = fullSnapshots + deltas + controls`, the final bridge sequence equals
the bridge-call count, and only authority-cadence messages plus bounded controls cross into Godot.
Godot owns rendering; `bridgeDisplayFrameCalls` remains zero while engine render frames are
nonzero.

Relative to the bridge-v1 measurements recorded in `ENGINE_VERTICAL_SLICE_GATE.md`, bridge-v2
reduced desktop calls by 64.2%, encoded bytes by 99.0%, encode time by 94.4%, and synchronous
crossing time by 97.8%. On Pixel it reduced calls by 42.5%, encoded bytes by 98.4%, encode time by
87.0%, and synchronous crossing time by 94.9%. Those reductions establish that the repair removed
the display-loop full-snapshot bottleneck. This cross-version accounting is diagnostic, not a
same-build paired frame comparison, and it does not override the paired L40 regressions above.

## Raw evidence ledger

### Qualifying repaired pairs

| Capture | Raw path | SHA-256 |
| --- | --- | --- |
| Desktop Pixi | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-pixi-solo-desktop-requalified.json` | `69307bafe8adfcc471c390b812fa329bfd76f042d4cd245f4bab67d8f4d7e0b7` |
| Desktop Godot | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-godot-solo-desktop-requalified.json` | `569f9a6a954b489b5cf41eddb142a2c62e092ab9c498b5150803564e976d9a85` |
| Pixel 7 Pro Pixi | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-pixi-solo-pixel7pro-requalified.json` | `c907f3275e90b852b51e7330052e91bdb2bf34c500f154aa3359edae5235ec1c` |
| Pixel 7 Pro Godot | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-godot-solo-pixel7pro-requalified.json` | `608576e92cd07923931ed1a0a5ce3c28e7e42ade777f845be3ab15c1b92dc7ff` |

### Superseded pre-fix attempts

These schema-2 records came from source `7d1a4500af1249be2285bb0a9d41412accc010ca` before the
authority-boundary fix. They are retained only as provenance and are not members of either final
pair. The corresponding pre-fix Pixel Godot attempt was rejected for applying discrete state before
its authority boundary, and the harness wrote no invalid raw file.

| Capture | Raw path | SHA-256 |
| --- | --- | --- |
| Desktop Pixi | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-pixi-solo-desktop-repair.json` | `0f537f0b36f77874c88dd3179d1e1395c9bc59e5e6f3cee12b53484a10591a47` |
| Desktop Godot | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-godot-solo-desktop-repair.json` | `f141ed6922161464c469e57395a66d5a8c722909229705f4d8916af13644c30b` |
| Pixel 7 Pro Pixi | `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-pixi-solo-pixel7pro-repair.json` | `7f43b72a4edab896034cc02e3454f46a851b0199a6bd111b71c14f8661c5a8f8` |

## Evidence boundary and decision

This bounded repair task did not collect the three alternating repetitions, L100, room shaping,
Mobile Safari, physical input-to-photon latency, five-run cold/warm startup, browser/GPU memory,
lifecycle/reconnect, formal accessibility transcript, or subjective handling checks required for
migration approval. No value is inferred for those unavailable areas.

The correction and incremental bridge are technically effective and reproducible. The repaired
candidate nevertheless fails the available L40 hard/no-regression checks and the download-size
constraint. The rollback/default-route posture remains configuration-level: keep Pixi selected and
retain `/game-next?backend=godot` only as the non-default candidate route. No production cutover,
push, deployment, or release rehearsal follows from these measurements.
