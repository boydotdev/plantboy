# Plantboy integration ledger

## Merged heads

- Integration branch: `task/1269`
- Convergence merge: `8a5401dd8862cc17a538bc32e435b7bfba523992`
- Server/protocol parent (#1267): `45570bf65958d986b0a00b6ab81a11b7ffcd5732`
- Renderer/assets parent (#1268): `926441d196297853fcfa505a639743064e0b73a8`
- Asset lane's recorded source-art lineage merge: `474c712d1002f9044c3c0ac27df28916ae7a39b1`

The sole merge conflict was `packages/persistence/src/index.ts`. It is resolved as a browser-safe
package root plus an explicit Node-only `@plantboy/persistence/sqlite` subpath; server imports use
the latter and Vite cannot pull `node:sqlite` into the web bundle.

## Resolved root contracts

- The authoritative kernel is the only source of run/economy state. Solo uses the Worker host;
  rooms use the server host; browser code emits only sequenced intent, acknowledgement, resync,
  and local-avatar movement prediction.
- Checkpoints retain full canonical state and checksums. Browser IndexedDB records protocol,
  snapshot, content, and tuning revisions; terminal solo collapse clears the resumable checkpoint.
- Each production authority writes a stable canonical run ID (server room identity or Worker-local
  opaque identity), so terminal profile outcomes remain de-duplicated across reconnect, reload,
  and checkpoint restoration without putting economy state in the browser.
- MessagePack server decoding validates exact tuples and compatible snapshot schemas. Deltas now
  carry every canonical non-entity field, including command queues, locks, event history, and
  telemetry. A delta that exceeds its cap becomes a full baseline rather than a partial state.
- Room create/join/resume/deep links persist opaque local resume keys, gate static/server asset,
  build, content, and tuning agreement, recover with resync/reconnect, and handle page suspension.
- Profile unlock facts are bounded to the content allowlist and supplied only when a host creates a
  room (or a local solo Worker starts). They widen the actual available seed roster without
  accepting any client currency, quota, damage, or world-state value.
- The presentation store derives renderer/UI models only from canonical state and maps them to the
  immutable manifest's real frames. Its profile outcome write is authority-derived and bounded by
  a durable run-ID de-duplication record. A generation-ten win can enter Endless; only collapse is
  terminal for transport/checkpoint activity.

## Revisions

| Contract | Value |
| --- | --- |
| Protocol | `1.0` |
| MessagePack tuple schema | `1` |
| Snapshot / run-state schema | `1` / `2` |
| SQLite / persistence-blob schema | `1` / `1` |
| Browser profile schema | `2` |
| Content revision | `content-48f6c4106fe9a791dde35ff1` |
| Tuning revision | `tuning-d091cfa2487a7e6074f807dc` |
| Asset manifest schema / version | `1` / `1.0.0` |
| Asset manifest SHA-256 | `ad4b4d873327c2dc1bb1176e4df304c71328c40bdf3448d17dcac491eaa0cff9` |
| Asset source commit | `ef490e37ffbb0e143d6e79203e298ea0175365d1` |

## Production package and operations seam

`apps/server/src/index.ts` serves same-origin static/WS traffic with strict response headers,
revision endpoints, health/readiness, cache policy, migrations, and graceful shutdown.
`apps/server/src/version.ts` fails closed when the immutable runtime asset manifest is absent or
invalid. The Docker build produces a multi-stage, non-root runtime image.

## Luna player-facing acceptance constraints

1. Author and tune the player-facing copy, onboarding beats, run-summary presentation, and
   discoverability polish against the already authoritative 12 plants, 26 cards, 8 devices,
   6 biomes, 6 hazards, co-op, and Endless state.
2. Perform balance work only through the content/tuning contract and telemetry interpretation;
   preserve GAME_DESIGN.md section 15 (gross quota curve, Blight/wilt pipeline, manual-versus-
   automation multiplier, determinism, telegraphs, and non-power metaprogression).
3. Add the designed feedback/juice pass through the existing sequenced audio/event interface:
   harvest/water/wilt/rot feedback, quota/Festival Bell, bounded flyouts, reduced-sensory-safe
   motion, and real local art/audio only—no placeholder production art.
4. Make the product decision recorded by `packages/sim/CONVERGENCE.md`: the design labels the
   Almanac as 12 unlocks while its named roster contains 13 facts (including the externally
   attested daily-top-three hat). Do not silently delete a fact or change simulation semantics.

## Luna Max content-facing release candidate (#1270)

- Branch: `task/1270`; exact base: systems convergence #1269 commit
  `aeb1a8d9db60660088b1eba7f8cc9e3e4d4310bb`.
- Content revision: `content-48f6c4106fe9a791dde35ff1`. The revision now includes the full
  player-facing lore table, five headline synergies, and the 12 core plus separately attested
  daily-top-three unlock facts. Tuning remains `tuning-d091cfa2487a7e6074f807dc`.
- Knob ledger: no numeric knobs changed in this pass. The canonical start (10 Bloom, 0 Amber,
  100 Vitality, 3x3 starter patch), quota curve, 20/12/15-second plant pipeline, vitality drain/
  regen, Blight, manual x1.5 versus automation x1.0, hazard telegraphs, shared/personal split,
  draft covenant, and widening-only metaprogression remain the #1269 values. The intent of the
  content revision is explanation, attribution, and authored presentation—not balance drift.
- Roster coverage: the Almanac and live seed belt surface all 12 plants; drafts and the Almanac
  surface all 26 cards with rarity/scope/mechanics; Bench and Almanac surface all 8 devices;
  weather pages surface all 6 biomes and 6 hazards; the Almanac surfaces all 13 persisted unlock
  facts while explicitly labelling the design's 12-core plus daily-hat split. The five designed
  headline synergies are written into the catalog revision and shown in the Almanac.
- Run/presentation coverage: Sprout, Bloom, Overgrowth, Full Bloom, Golden Hour, misses/Blight,
  Festival Bell, win/collapse, and Endless are represented in the phase read model, countdown,
  hazard strip, recent-event ticker, Bencho state, team roster, personal Amber, quota grace,
  device/expansion Bench, draft timer, attributed run summary, and profile pages. The same
  read-model path covers room roster state, reconnect/AFK/shelving, off-screen warning counts,
  narrow/safe-area touch layout, screen-reader mirror, bounded hazard/Blight shake and flash
  variants, reduced motion, color-safe contrast, and separate cue/music controls.
- Audio coverage: gesture-unlocked local Web Audio provides contextual plant/water/tend/harvest/
  rot cues, pentatonic harvest streaks, priority hazard/wilt/Blight/Festival cues, adaptive
  intensity, rot ambience, reduced-sensory suppression for non-urgent voices, and a 16-voice cap.
- Reviewer entry points (unprovisioned/local only): `npm run dev` starts the Vite web client for
  solo/Worker review; `npm run dev:server` starts the same-origin room authority, used alongside
  `npm run dev` for create/join/reconnect review. No deploy, host, or external state is created by
  this task.
