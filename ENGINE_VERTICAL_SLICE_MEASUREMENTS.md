# Godot vertical-slice measurement note

## Answer

No smoothness gain was observed in the bounded exploratory pair. In this one local headless L40
run, Godot was slower than Pixi at p95 and p99, produced a higher long-frame rate, and incurred
substantially more main-thread long-task time. This is not a migration verdict: the capture does
not satisfy the environment, repetition, L100, device, latency, memory, startup, accessibility, or
lifecycle requirements in `ENGINE_MIGRATION_SCOPE.md`, so it cannot qualify or reject an engine.

## Paired capture

The production bundle at source commit `dfcab2e79249f40121c23527202c3ac6204e7197` was served from
Fastify on loopback. The order was Pixi then Godot. Each backend received the same checked-in
`PB-ENGINE-COMPARE-1` L40 stream, a 15-second unmeasured warm-up, a 120-second measured window,
33 ms solo presentation delay, and all 1,122 scripted input events through the existing normalized
input handlers. The capture runner required the selected backend to remain active and required all
renderer diagnostics to identify that backend; fallback results are rejected.

| Metric | Pixi 8.12.0 | Godot 4.7.1 | Godot minus Pixi |
| --- | ---: | ---: | ---: |
| Frame-interval samples | 8,666 | 8,099 | -567 |
| p95 frame interval | 25.2 ms | 26.6 ms | +1.4 ms (+5.56%) |
| p99 frame interval | 27.2 ms | 35.8 ms | +8.6 ms (+31.62%) |
| Long frames (>33.333 ms) | 12 (0.138%) | 86 (1.062%) | +0.923 percentage points |
| Severe frames (>50 ms) | 10 (0.115%) | 45 (0.556%) | +0.440 percentage points |
| Maximum frame interval | 226.0 ms | 1,989.3 ms | +1,763.3 ms |
| Main-thread long tasks | 4 | 36 | +32 |
| Total long-task time | 512 ms | 5,031 ms | +4,519 ms |
| Maximum long task | 207 ms | 1,912 ms | +1,705 ms |
| Input events applied | 1,122 / 1,122 | 1,122 / 1,122 | matched |

The scope's L40 no-regression limits allow Godot p95 to be no more than 0.5 ms slower and its
long-frame rate no more than 0.25 percentage points higher than paired Pixi. This exploratory pair
missed both limits. Godot also missed the standalone L40 p95, p99, long-frame, severe-frame, and
long-task thresholds. Those comparisons are diagnostic only because this was not a qualifying
environment or run set.

The final Godot diagnostic sample reported 8,459 presentation bridge calls, 630 rate-capped render
samples, 452,702,986 serialized bytes, 1,415.8 ms cumulative JSON encoding time, and 39,118.0 ms
cumulative synchronous bridge-crossing time. These counters identify bridge traffic as a candidate
for later profiling; they do not establish a cause by themselves.

## Workload identity

- Fixture baseline: `abef6155172667ff68bc445ff1083c342749b1b5`
- Fixture manifest SHA-256: `2722f6a87c48057cdaf6ad8689d30c60dd009be6fc5a74add2e5af72d4c9e7d6`
- Presentation stream SHA-256: `6f98a7986dcf8047e905c071e3f5cae702818eeae4fede1db6bff86d45188d73`
- Input trace SHA-256: `da65c4361b65841d9965530824b034482e58b39184a08d3c855c1fdda805cef1`
- Composition: 171 static records plus exactly 40 dynamic records: 2 actors, 25 plants,
  6 devices, 3 hazards, 2 pickups, 1 VFX, and 1 indicator.
- Revisions: protocol 1.5, snapshot schema 5, run-state schema 6,
  `content-604d738fd1bdfb710c3708b3`, `tuning-92d99687aee84360ef4e0894`, assets 1.0.0.
- Godot artifact: revision `6d444cd05a2aef89`, artifact source commit
  `6969e48d8e9cc0826d86f24d4e7f9145b9caa37b`, runtime-manifest SHA-256
  `8e47810637a2e259dde4aca755735ee46f142145bc2dd00a056ded853f91ce0e`.

## Environment and qualification

Both runs used a separate fresh temporary Chrome profile, local headless Chrome
151.0.7922.75 over CDP 1.3, a 1280 by 633 CSS-pixel viewport at DPR 1, and Node v25.2.1. Their
median rAF intervals implied 78.74 Hz for Pixi and 76.92 Hz for Godot; no physical display refresh
was configured or measured. The capture did not retain exact device/CPU/GPU/RAM/power/thermal,
full OS/driver, graphics-backend, physical-display, network/cache/DNS/service-worker, physical
input-to-photon, or browser/GPU memory records. The raw files therefore label themselves
`exploratory-only-environment-manifest-incomplete`.

Only this single L40 solo pair was captured for the vertical slice. Formal migration evidence still
requires three paired repetitions, L40 and L100, the full desktop/Android/iPhone matrix at measured
60 Hz, and the other phases and environment fields defined by `ENGINE_MIGRATION_SCOPE.md`.

Raw results, including every measured rAF timestamp, long-task entries, and renderer diagnostics:

- `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-pixi-solo-exploratory.json`
- `reports/engine-comparison/PB-ENGINE-COMPARE-1-L40-godot-solo-exploratory.json`
