# Plantboy Technical Plan

This plan turns the approved design into implementation boundaries. It does not replace the
game design. If this document and `GAME_DESIGN.md` disagree about player-visible behavior, the
game design wins unless the discrepancy appears in [Necessary technical resolutions](#necessary-technical-resolutions).

## 1. Decisions at a glance

| Concern | Decision |
|---|---|
| Language and repository | Strict TypeScript in an npm workspace, with one lockfile and independently owned app/package directories |
| Client shell | React for accessible DOM menus/HUD; PixiJS for the isometric game canvas |
| Production process | One Node 24 process serves the built client, HTTP endpoints, WebSocket rooms, and SQLite persistence |
| Simulation | Shared DOM-free deterministic kernel, fixed at 20 ticks/s; authoritative server for co-op and a Web Worker authority for solo |
| Economy | Integer/rational arithmetic with `bigint`; no floating-point currency or quota math |
| Randomness | One normalized run seed with named, independently checkpointed PRNG streams for map, hazards, resources, and each player's draft |
| Networking | Same-origin WebSocket; versioned MessagePack envelopes; intent inputs, 10 Hz deltas, periodic/on-demand full snapshots, acknowledgements, and resync |
| Room durability | In-memory live rooms with bounded SQLite checkpoints on a single persistent replica |
| Local durability | Versioned local profile document plus an IndexedDB solo checkpoint; no account or server-side metaprogression in MVP |
| Art | Runtime consumes immutable sprite atlases through a validated, versioned asset manifest; nearest-neighbor integer scaling only |
| Release | One Node process serving HTTPS through a WebSocket-compatible reverse proxy |

The design's five pillars remain architectural constraints: workload follows player greed,
automation removes solved chores, economic scale never grants more hands, failure stays readable,
and multiplayer creates coordination rather than four isolated gardens.

## 2. Source-of-truth order

Use this precedence when implementing:

1. `GAME_DESIGN.md`, especially §15's ten preserved decisions.
2. `ART_DIRECTION.md` for geometry, palette, naming, frame coverage, and atlas layout.
3. This document for implementation choices and ownership.
4. Content/tuning files committed by implementation tasks, provided they do not silently change
   a design invariant.

The MVP is the full design roster: 12 plants, 26 cards, 8 devices, 6 biomes, 6 hazards,
10 generations plus endless, 1–4 player rooms, seeded/daily runs, the Almanac, 12 unlocks,
and keyboard/mouse/touch parity. Post-launch seams are not permission to omit MVP content.

## 3. Necessary technical resolutions

These resolve ambiguity or machine-representation constraints; they are not balance changes.

### 3.1 Fixed tick quantization

The authoritative kernel runs at **20 Hz** (`TICK_MS = 50`). Every design duration converts to an
integer deadline tick: 20 s thirsty grace = 400 ticks, 12 s wilt rescue = 240, 15 s husk spread =
300, 0.6 s planting = 12, and 0.5 s watering/harvesting = 10. Generation clocks, cooldowns,
telegraphs, AFK windows, and reconnect grace use the same tick clock. Rendering remains display-rate
independent and normally targets 60 fps.

This makes timing deterministic without perceptibly changing any specified duration.

### 3.2 Exact economic arithmetic and rounding

- Store Bloom, quotas, yields, costs, gross harvest, and lifetime totals as `bigint` whole Bloom.
- Store Vitality as integer milli-Vitality (`100 Vitality = 100_000`) so all stated per-second
  rates divide exactly at 20 Hz.
- Represent percentage multipliers as integer ratios/basis points. Apply each distinct card factor
  multiplicatively, combine additive terms inside that card, then apply plant/biome, team-card, and
  hand-tend factors. Round **once**, half up, when the harvest is banked.
- Compute base quota exactly as
  `roundHalfUp(40 × 11^(g−1) / 5^(g−1))`. Combine the multiplayer factor
  `(20 + 13 × (activePlayers−1)) / 20` before the final rounding. A missed generation stores half
  of that generation's final required quota, rounded half up, as the next-generation carryover.
- Serialize large integers as canonical base-10 strings (`0` or a non-zero digit followed by
  digits) at persistence/protocol boundaries. UI suffix formatting never feeds values back into
  the simulation.

This preserves the printed quota series and prevents late/endless runs from crossing JavaScript's
safe-integer ceiling.

### 3.3 Draft rarity weights

The listed per-generation rarity shifts do not continue summing to exactly 100, and Legendary is
locked before generation 4. Treat the four listed values as **weights**: set Legendary to zero
before generation 4, apply the generation shifts, clamp every weight non-negative, then normalize
the eligible weights for the draw. Pity and smart-bag guarantees run after rarity selection and
remain authoritative. This is the only probability normalization; it must be visible in the
content documentation and telemetry's tuning revision.

### 3.4 Determinism claim

"Same seed + same picks = same run" means the same generated island, biome/resource layout,
hazard schedule, and per-player draft streams. Player inputs still determine the resulting garden.
Every replay/checkpoint therefore includes the seed, named stream states, roster, content revision,
and ordered accepted commands.

### 3.5 Solo authority

Co-op cannot trust a browser, but solo must truly pause and resume locally for 24 hours. The same
kernel therefore has two authority hosts:

- **Solo:** a dedicated browser Web Worker owns the kernel and checkpoint. Hidden-tab or explicit
  pause stops ticks.
- **Co-op:** the server owns the kernel. Browsers predict only their local avatar's motion and
  never predict economy, plant state, purchases, drafts, hazards, or death.

Solo runs are deliberately not server-attested. Future competitive leaderboards must use
server-hosted runs rather than trusting local checkpoints.

## 4. Repository and dependency layout

The foundation task creates this layout. Names are contracts; later tasks stay inside their owned
paths unless they are the named convergence owner.

```text
plantboy/
├── apps/
│   ├── web/                 React shell, Pixi scene, browser workers and input
│   └── server/              HTTP/WS process, room host and production static serving
├── packages/
│   ├── contracts/           stable IDs, commands/events, DTOs and protocol versioning
│   ├── content/             validated roster data, tuning.json and content revision
│   ├── sim/                 deterministic state, systems, PRNG and solo/server adapters
│   ├── protocol/            codecs, snapshot/delta schemas and compatibility policy
│   ├── persistence/         SQLite and browser checkpoint/profile adapters
│   ├── renderer/            isometric projection, layers, atlas loader and presentation models
│   ├── engine-client/       Pixi-only browser scene-port lifecycle adapter
│   ├── ui/                  formatting, accessibility and input-action abstractions
│   └── audio/               procedural/original cues and adaptive presentation
├── engine/godot/            retired Godot experiment source, fixtures and audit-only tooling
├── public/assets/           shippable atlas outputs consumed from task/1259
├── art/                     task/1259 source frames, manifests, palette and contact sheets
├── bin/                     development and reconciler-only release entry points
├── Dockerfile
├── package.json
├── package-lock.json
├── tsconfig.base.json
├── GAME_DESIGN.md
├── ART_DIRECTION.md
└── TECHNICAL_PLAN.md
```

Use explicit package exports. `packages/sim` may import only `contracts` and `content`; it must not
import DOM, Pixi, React, WebSocket, Node filesystem, wall-clock time, or persistence. Renderer/UI
consume read models and emitted events rather than mutating simulation objects. Server and solo
worker are thin authority adapters around the same commands and tick function.

The foundation owns the root workspace files and predeclares the selected dependencies so parallel
tasks do not concurrently rewrite `package-lock.json`. A branch needing an unplanned dependency
records it in its handoff; the convergence owner makes the root change once.

## 5. Runtime topology

```text
keyboard / pointer / touch
           │
           ▼
  normalized InputAction
           │
     ┌─────┴───────────────┐
     │                     │
 solo Web Worker      same-origin WebSocket
 (authoritative)             │
     │                       ▼
     │                 room host (server)
     │                 authoritative kernel
     │                       │
     └──── snapshot/delta ───┘
                 │
                 ▼
       client presentation store
          │                  │
       Pixi canvas      accessible DOM HUD
```

The browser never has two authorities for one run. Switching solo/co-op starts a new room/run; it
does not upload a mutable local run into multiplayer.

Production is one same-origin application:

- `GET /` and immutable hashed assets: built web client.
- `GET /healthz`: process liveness only.
- `GET /readyz`: SQLite writable, room scheduler responsive, and migrations complete.
- `GET /version.json`: exact reconciler-supplied commit, protocol major, content revision, and
  asset version; never cached.
- `GET /api/daily-seed`: date-scoped public seed descriptor.
- `POST /api/telemetry`: bounded anonymous gameplay events.
- `GET /ws`: room protocol upgrade, Origin checked.

No separate API hostname, CORS surface, account service, Redis, or external database is needed for
MVP.

### 5.1 Retired browser-engine experiment

`ENGINE_VERTICAL_SLICE_GATE.md` records `GATE=STOP` for Godot 4.7.1 artifact
`ea787142ed51e9c7`. PixiJS 8.12.0 is the only shipped `BrowserScenePort`; `/` and
`/r/:roomCode` are the only production SPA routes. There is no `/game-next` route, scene-backend
environment selector, Godot dynamic import, or fixture-capture path in the browser application.

The Vite build neither serves nor copies `apps/web/vendor/godot` or `engine/godot/fixtures`, and
the Docker context excludes the retired source, Web payload, spike, and raw comparison reports.
Normal `npm run build` performs no Godot artifact check or export. The explicit
`archive:godot:*` commands and the files under `engine/godot`, `apps/web/vendor/godot`, and
`reports/engine-comparison` exist only to preserve the experiment and its evidence; they are not a
release lane.

The deterministic TypeScript simulation, solo Worker, room protocol/server, persistence, input,
accessibility, audio, and presentation-store seams remain unchanged. A future browser-engine effort
is a new product decision, not a continuation of this candidate: it requires any payload-budget
revision to be explicit, a new candidate or newly isolated causal hypothesis, and a fresh gate.

## 6. Deterministic simulation

### 6.1 State representation

Use normalized plain data with numeric IDs, typed tile arrays, and stable iteration order rather
than a framework ECS. A `RunState` contains:

- schema/content/tuning revisions, run mode, normalized seed and current tick;
- named PRNG stream states and deterministic ID counters;
- island dimensions, tile kind/biome/elevation/lock/rot state, expansion groups and resource nodes;
- plants, devices, hazards, pickups, automation jobs and scheduled deadlines keyed by `u32` ID;
- players, connection/AFK state, fixed-point positions, personal Amber/cards and attribution;
- shared Bloom/Vitality, quota/generation/draft/festival/endless state;
- Almanac/run-summary events needed for the local profile; and
- monotonic event sequence and accepted-command sequence.

World position uses fixed-point tile units: **1 tile = 1024 units**. Collision footprints and tool
reach are integer grid/fixed-point comparisons. No simulation path calls `Math.random()`, `Date`,
locale APIs, or frame time.

### 6.2 Tick order

Every tick uses one documented order:

1. Apply scheduled join/shelf/AFK/quota-scaling transitions.
2. Sort and latch accepted commands by `(effectiveTick, playerJoinOrdinal, clientSequence)`.
3. Resolve movement, collision, facing and auto-step targeting.
4. Advance/cancel contextual action channels and lock contested targets.
5. Advance plant growth, watering gates, thirsty/wilt/wither deadlines and rot.
6. Run automation jobs in stable device-ID order.
7. Advance hazards, tending effects, critters and pickups.
8. Resolve harvests, shared-wallet purchases, refunds, expansions and atomic undo windows.
9. Resolve quota, Blight/carryover, golden hour, drafts, Vitality, Festival Bell and run end.
10. Emit ordered domain/presentation events and checkpoint-dirty markers.

Systems return events; they do not trigger audio, particles, storage, or network calls directly.
The renderer may drop cosmetic events under load, but never simulation events.

### 6.3 Random streams

Normalize the five-word seed to lowercase single-spaced ASCII. Derive a 128-bit state for each
label from `SHA-256("plantboy:v1\0" + normalizedSeed + "\0" + label)` and run an explicitly
versioned xoshiro128** implementation with unsigned 32-bit operations. Required labels are:

- `map.shape`, `map.biomes`, `map.expansions`, `map.resources`;
- `hazards.schedule`, `hazards.targets`;
- `ambient.weeds`, `ambient.pests`, `drops.amber`; and
- `draft.<playerStreamId>` for each player.

Named streams prevent a new cosmetic/resource draw from changing draft hands or hazards. Persist
all four words and a draw count per stream. Room codes and player keys use cryptographic randomness
and are never drawn from the run seed.

Map generation must enforce the design validators: roughly 140 walkable tiles, required starter
structures/3×3 patch, first-ever run pure Meadow, generation 1–2 watering-safe starter conditions,
and no Ashland starter patch. Reject-and-retry uses a deterministic attempt suffix so every valid
seed resolves identically.

### 6.4 Content and tuning

All roster entries are declarative records with stable lowercase IDs, tags, numeric parameters,
unlock rules, asset frame IDs and behavior discriminator. Complex behavior is implemented by a
closed set of kernel effects; content files never contain executable expressions.

`tuning.json` holds every value marked *(knob)* plus explicit defaults needed by the kernel. A
canonical serialization of all content JSON and tuning produces `contentRevision`. Server welcome,
solo checkpoints, room checkpoints, telemetry, and `/version.json` carry that revision. A client
whose major protocol/content revision differs must reload; a checkpoint with no registered
migration is rejected with a clear expired-run message rather than partially loaded.

Preserve these economic semantics exactly:

- gross in-generation harvest advances quota; spending never reduces quota progress;
- surplus Bloom remains in the one shared wallet;
- Amber/cards remain personal;
- one free reroll, 3 Amber later rerolls, +2 Amber/+3% next-quota grace on skip;
- draft pause freezes plant and hazard deadlines;
- duplicate non-stacking cards leave the personal pool;
- hand-tended harvest is ×1.5 and automation remains ×1.0;
- metaprogression widens choices and never changes base quota, hazards, or death; and
- hazards receive a 5 s telegraph and cannot directly one-shot a healthy plant.

## 7. Isometric renderer and camera

### 7.1 Projection

Logical ground coordinates are integer `(x, y, elevation)`. At native resolution:

```text
screenX = (x - y) * 16
screenY = (x + y) * 8 - elevation * 8
```

Fixed-point actor positions use the same transform after division by 1024. Every sprite has a
bottom-center world anchor from the atlas. A multi-tile structure declares a footprint and a
front-most sort anchor in manifest metadata; its visual canvas does not define collision.

### 7.2 Layers and depth

Use explicit render layers:

1. water/void and ground diamonds;
2. plot/rot/wet/highlight overlays;
3. ground decals and blob shadows;
4. anchored plants, actors, devices, structures, hazards and pickups;
5. above-object VFX, bubbles, selection and off-screen indicators;
6. DOM HUD/menus.

Layer 4 is stable-sorted when an entity changes tile/elevation. The key is
`(anchorScreenY, elevationBand, anchorScreenX, typeBias, entityId)`, ascending. `typeBias` is a
small documented tie-breaker only; it cannot place a north object over a south object. Tall art is
still sorted by its ground anchor. This handles characters walking behind plants and 2×2 structures
without sorting by texture bounds.

### 7.3 Pixi contract

- Use PixiJS with WebGL as the production baseline; do not require WebGPU.
- Set every atlas texture to nearest-neighbor, round display coordinates, disable mipmaps for
  pixel atlases, and show only ×2/×3/×4 integer world zooms.
- Keep DOM UI scale independent at 100/125/150%.
- Cull by visible tile bounds plus one tall-sprite margin; pool particles, flyouts and warning
  arrows; cap number flyouts at the design's five and fold overflow.
- Static ground may be grouped by biome/chunk, but dynamic plot/rot states remain independently
  addressable. The MVP island is small enough that correctness beats premature chunk complexity.
- Interpolate remote/local presentation between authoritative samples. Never interpolate a state
  transition past its authoritative tick; thirsty, wilt, mature, hazard and death cues fire from
  sequenced events.

The camera has a soft leash around the local avatar, clamps to island bounds, supports the three
integer zooms, and converts pointer coordinates through the inverse projection before target
selection. Edge indicators are computed in screen space from authoritative world targets.

## 8. Input, interaction, UI and accessibility

All devices feed one `InputAction` layer: movement vector, contextual act, selected belt slot,
active-card slots, device trigger, emote, zoom, pause and cancel. UI code never synthesizes a
different game command for touch than for keyboard.

- Keyboard: WASD/arrows, Space, click-to-move, 1–6/Q/E/wheel, R/T, G, zoom and Esc as designed.
- Pointer: inverse-isometric hover/tap targeting, auto-step, and a visible faced/selected diamond.
- Touch: floating left stick; right-thumb contextual/belt/active controls; tap-to-act;
  two-second long-press for healthy uproot; two-finger emote; pinch selects an integer zoom.
- Gamepad is an extension seam, not an MVP requirement.

The server/kernel decides the one contextual verb from plot state, selected seed, reach and locks.
The client may preview that decision but sends an intent, never a claimed result. Action channels
are cancelable by movement/damage/range loss and are timed in ticks.

React owns menus, lobby, room-code plaque, HUD, shop, draft, onboarding, Almanac, settings and run
summary. Canvas state has a DOM accessibility mirror for the focused plot, current contextual verb,
quota/generation/Vitality, active hazards and urgent off-screen plants. Critical announcements use
a throttled polite/assertive live-region policy so hundreds of plant events do not flood a screen
reader.

Required options are persisted locally: complete remapping, hold-to-toggle, UI scale,
screen-shake, flash, reduced motion, cue/music volumes, one-handed touch mirroring and color-safe
contrast. Shape/pose and texture must carry state independently of color. Minimum touch targets are
44 CSS px, layouts work at 320 CSS px width, safe-area insets are honored, and no essential action
depends on hover.

Large-number formatting is one shared pure package: raw through 9,999; three significant digits
for k/m/b/t; alphabetic suffixes from 1e15; no conversion through `Number`. Hover/long-press rate
context uses a rolling authoritative harvest window.

## 9. Multiplayer protocol

### 9.1 Transport and compatibility

Use `wss://plant.boy.dev/ws` through the same origin. The first handshake is a small JSON envelope
so version failures remain debuggable; all accepted session traffic uses MessagePack tuples with a
one-byte message kind and versioned field order. Disable per-message deflate initially: bounded
garden snapshots are small, while compression adds CPU and backpressure risk.

Handshake fields:

- protocol major/minor, build commit, content revision and asset version;
- operation (`create`, `join`, `resume`), normalized 5-letter room code where applicable;
- display name, opaque 128-bit player key for resume, and client capability flags; and
- desired run seed only while creating an unstarted lobby.

The raw player key is stored in that browser's local profile and sent only inside the TLS WebSocket
message, never in URL/query/logs. The server stores a keyed hash. Share URLs contain only
`/r/CODE`.

### 9.2 Client messages

- `INPUT {clientSeq, tickHint, moveX:i8, moveY:i8, buttons:u16, targetTile?}` at up to 20 Hz,
  change-driven plus heartbeat.
- `COMMAND {clientSeq, kind, payload}` for plant/buy/place/repack/trigger/draft/reroll/skip,
  lobby, emote, undo, vote-kick, explicit leave and resync.
- `ACK {serverSeq, snapshotSeq}` for delta retention/backpressure.
- `PING/PONG` with no game state.

Clients send intentions only. The server checks room phase, ownership/scope, funds, range,
channel duration, cooldown, target state and monotonic sequence. It assigns each accepted command
to an effective tick and orders simultaneous commands by join ordinal and client sequence.

### 9.3 Server messages

- `WELCOME`: room/player IDs, role, tick rate, revisions, roster and initial full snapshot.
- `DELTA`: base snapshot sequence, server tick/sequence, changed entities/tiles/scalars, removals,
  ordered events and the highest consumed client sequence.
- `SNAPSHOT`: complete canonical state required to resume rendering; sent on join/reconnect,
  every 5 seconds as a new baseline, or immediately after a gap/hash mismatch.
- `ROSTER`, `LOBBY`, `ERROR`, `RELOAD_REQUIRED` and `PONG` control messages.

Broadcast deltas at **10 Hz** (every two sim ticks). Keep at least 10 seconds of deltas per room.
A client applies a delta only to its named base, acknowledges it, and requests a full snapshot on
any gap. The server never accepts a client snapshot. Full snapshots and deltas have hard encoded
size limits; exceeding them is a server defect/admission failure, not permission to send an
unbounded frame.

Local-avatar movement prediction replays unacknowledged movement inputs after authoritative
correction and eases small visual error. Contextual actions and all garden/economy state wait for
authority. Other avatars interpolate roughly 100 ms behind server time.

### 9.4 Room lifecycle

- Generate codes from a 24-character ambiguity-free alphabet with CSPRNG; reject collisions.
- 1–4 players; host is lobby ownership only. On host loss, promote the lowest active join ordinal.
- Disconnect: avatar naps immediately, becomes non-blocking, and is shelved after 60 seconds.
  Reconnect with the player key restores the same player, cards, Amber, position and stream at any
  time before run end.
- AFK: after 90 seconds without input, transition on a tick to nap and remove the player from live
  quota scaling. Any valid input starts the specified 10-second scaling ramp before full weight.
- Late join is accepted through generation 6 and creates the designed maximum-three common/rare
  catch-up picks from that player's independent stream.
- Explicit leave invalidates that session key and removes personal effects; team-scoped effects and
  placed devices remain according to the design. Network disconnect is not explicit leave.
- With zero connected players, checkpoint and retain the room for 10 minutes, with no advancing
  ticks. Expire after that TTL. A server restart restores unexpired rooms in the same paused state.
- Solo uses the identical quota ×1.0, content and systems, but never opens a room WebSocket.

Anti-grief semantics live in authority code: healthy uproot is a validated 2-second hold and
refund with a 5/min player limit; >30% wallet spend creates an atomic five-second undo record;
unanimous other-player vote-kick; devices become team property; personal cards leave with an
explicit leaver; and AFK quota scaling cannot oscillate faster than its ramp.

## 10. Persistence and metaprogression

### 10.1 Browser

Keep a small versioned `ProfileDocument` in localStorage, as the design promises. It contains a
random local profile/player ID, display/settings/cosmetic choices, tutorial flags, Almanac facts,
achievements, unlocks, lifetime counters, daily-seed history and room resume keys. Validate and
migrate it on load; preserve the last valid backup on migration failure.

Solo checkpoints are larger and live in IndexedDB. Write at most once per second after a dirty
tick and on visibility/page lifecycle signals. A checkpoint is `{schema, revisions, savedAt,
expiresAt, state, eventSeq, checksum}` and expires after 24 hours. Resume restores exact PRNG/timers;
there is one active solo run, so refreshing cannot roll hazards or drafts.

### 10.2 Server

Use Node 24's built-in SQLite binding in WAL mode at `/data/plantboy.sqlite`, one writer/process.
Tables are version-migrated and bounded:

- `rooms`: internal room ID, code hash/index, status, expiry, revisions and compressed/encoded
  checkpoint blob;
- `room_players`: room ID, player ID, player-key hash, shelf/leave state and resume metadata;
- `run_summaries`: anonymous tuning outcomes needed for balance aggregates; and
- `telemetry_events`: bounded design events with no player key, display name or room code.

Checkpoint live co-op rooms no more than once per second when dirty, transactionally with their
player resume rows. On graceful shutdown, stop admission, checkpoint rooms, checkpoint the WAL and
close. Purge expired room/player rows and raw telemetry on a scheduled bounded batch. Keep aggregate
balance data separately so retention does not grow without limit.

There are no server accounts or cross-device profiles in MVP. Co-op completion returns a signed-by-
process result summary only for display; each browser decides its local Almanac/unlocks from the
authoritative result. Since those unlocks widen rather than strengthen, a locally edited profile
cannot harm a room or change its fixed quota/death rules.

## 11. Security, privacy and abuse limits

### 11.1 Trust boundary

- Validate the WebSocket `Origin` against production or an explicit development allowlist.
- Runtime-validate every handshake/message; reject unknown message kinds and incompatible major
  versions. Never deserialize executable content.
- Escape display names and room-feed text as text, cap them by Unicode grapheme/byte length, and
  never use user content in HTML, filenames, SQL, metrics labels or logs.
- Use prepared SQLite statements and immutable content IDs.
- Set CSP to self-only (`connect-src 'self' wss:`, required worker/blob allowances only),
  `frame-ancestors 'none'`, nosniff, strict referrer policy and a restrictive Permissions Policy.
- No cookies are required. Never put player keys or mutable actions in GET URLs.
- Accept `CF-Connecting-IP` only on the known tunnel-origin path; otherwise use the socket address.
  Logs use a short rotating keyed IP hash, not raw IP.

### 11.2 Bounds

Initial hard limits, all exposed as operational tuning rather than game balance:

| Resource | Limit/action |
|---|---|
| Players | 4/room; 8 simultaneous sockets/IP; one active socket/player key |
| Creation/join | 6 room creates/IP/hour; 30 join attempts/IP/minute; exponential temporary backoff on misses |
| Client frame | 4 KiB; close on malformed/oversized data |
| Input/command | 30 input frames/s; 10 commands/s; 3 emotes/s; excess is dropped then connection closed |
| Backpressure | stop deltas and send a fresh baseline once drained; close at 1 MiB queued bytes |
| Garden | generated tile cap 256; planted plots 160; devices 64; concurrent hazard actors 128 |
| Snapshot/delta | 256 KiB full snapshot; 32 KiB delta; overflow blocks admission and emits an operational error |
| Rooms | configurable active-room ceiling plus event-loop-lag admission shedding; inactive TTL 10 min |
| Telemetry | 32 events/request, 16 KiB request, allowlisted fields, no arbitrary strings |

Action spam never advances more simulation work than these entity bounds. Shared-wallet mutations
are atomic. Replayed/out-of-window client sequences, impossible movement, premature channel
completion, fabricated amounts and unknown content IDs are ignored and counted. Do not build a
general chat system for MVP; the eight fixed emotes avoid an unnecessary moderation surface.

## 12. Asset and audio contract

Task #1259 owns original source art on `task/1259`. The later asset-integration task must depend on
both #1259 and the renderer branch; it imports the **exact delivered commit**, not whatever happens
to be in the canonical checkout.

The required runtime manifest is a versioned superset of `ART_DIRECTION.md`'s TexturePacker-style
sidecars:

```text
assetVersion
paletteVersion
atlases[] { id, image, width, height, sha256, frames{} }
frame { x, y, w, h, anchorX, anchorY, sourceW, sourceH, footprint?, sortAnchor? }
animations[] { id, frames[], fps, loop, facings, mirrorFacings? }
contentBindings { plant/device/hazard/card/biome IDs -> frame/animation IDs }
```

Integration rejects duplicate/missing frame IDs, rectangles outside 1024×1024 PNG-32 atlases,
rotation, non-integer pivots, wrong category canvases, missing one-pixel transparent padding,
unbound production content, palette/version mismatch, and manifest/image hash mismatch. Runtime
never repacks or rescales source art. `art/src`, palette files and contact sheets remain source
material; `public/assets` contains web-delivery atlases, manifests, key art and icons.

Production has no placeholder sprites, emoji icons, remote fonts/assets, or debug diamonds. A
development-only debug renderer may exist behind a build-time flag that is false and tree-shaken
from production. Any constraint-driven equivalent from #1259 must be recorded in `ASSETS.md` and,
when it changes the binding contract, explicitly reconciled into `ART_DIRECTION.md` before use.

Audio is an independent presentation package driven by sequenced domain events. Use original local
audio and/or deterministic Web Audio synthesis; no remote sounds. Implement the designed layered
warning cues, separate cue/music controls, pentatonic harvest streaks, spatial attenuation and
reduced sensory mode. Audio starts only after a user gesture, caps simultaneous voices, pools nodes,
and treats playback failure as cosmetic.

## 13. Mobile and performance budget

The shipping target remains 60 fps on a mid-range phone at ×2 with 40 plants, 6 devices and an
active hazard. Architecture budgets:

- main-thread frame work: 12 ms typical, 16.7 ms hard target;
- solo simulation runs off-main-thread and completes a 20 Hz tick within 5 ms typical;
- no per-frame React state updates from entities—bridge summarized HUD state at at most 10 Hz;
- reuse sprites/particles/flyouts; no allocation-heavy sort or object cloning every frame;
- cap device pixel ratio at 2, pause cosmetic animation when hidden, and degrade particles/shake
  before lowering simulation fidelity;
- preload look-lock/Meadow/character UI needed for first interaction, then stream later atlases by
  generation/biome with a bounded loading screen before the run starts;
- immutable hashed atlases receive long cache lifetimes; HTML, service metadata and version receive
  no-cache/no-store as appropriate; and
- disconnect/reconnect on mobile page suspension is normal, not an exceptional flow.

## 14. Build, operations and launch layout

### 14.1 Development and production build

The foundation pins Node 24, npm, TypeScript and package versions. Vite builds `apps/web`; TypeScript
builds server/workers/packages. The production server serves hashed static output and the WS/API
surface from one origin.

Use a multi-stage `node:24-alpine` Dockerfile. The non-root runtime includes only production
dependencies, built server/client/assets, migrations and a generated commit/version file. It
listens on port 80, writes only `/data`, has a container healthcheck, handles SIGTERM, and never
contains `.env`, credentials, art scratch output, test reports or local databases.

The retired Godot experiment is outside this build boundary. `.dockerignore` excludes its source,
fixtures, raw comparison reports, spike, and immutable Web payload from the Docker build context
and runtime image; Vite has no artifact-copy plugin and Fastify has no candidate route or special
asset headers.

Production uses one replica with a persistent, runtime-writable volume at `/data`.
Terminate TLS at a reverse proxy that supports WebSockets. Back up SQLite with its WAL state
using a consistent snapshot.

## 15. Observability and tuning

Emit structured JSON logs with timestamp, level, build/content/tuning revision, event name,
internal room hash, player count, tick duration, delta/snapshot sizes and close/error code. Never log
room codes, player keys, display names, raw IPs, draft hands before reveal, or full state blobs.

Operational signals:

- active/paused rooms and sockets;
- tick p50/p95/max, catch-up ticks, event-loop lag and admission shedding;
- inbound rejects/rate limits, WS close reasons and reconnect success;
- snapshot/delta bytes, resync count and backpressure disconnects;
- checkpoint latency/failure, SQLite size/WAL size and expiry backlog; and
- process memory, uncaught errors, health/readiness and exact deployed commit.

Gameplay telemetry implements the allowlisted events in `GAME_DESIGN.md` §14: run start,
generation end, wilt/wither, draft, purchase, death, win and disconnect/reconnect. Attach anonymous
run ID, mode/player count, generation, seed category (random/shared/daily), and revisions—not a
profile identifier. Keep the final-60-second Vitality timeline bounded and numeric. The tuning
dashboard must support quota clear rate, card pick/win deltas, wither causes, run duration,
economy growth and touch-vs-keyboard progression without collecting chat or personal data.

All balance changes edit `tuning.json`, receive a new tuning revision, and preserve §15 invariants.
The adversarial playtests may tune values marked *(knob)* within the design's ±30% envelope. A
change outside it or to a preserved invariant requires an explicit design-doc amendment, never a
quiet constant edit.

## 16. Completion boundary

Feature implementation is complete only when one cumulative branch contains the entire designed
run and production packaging, finished assets, solo and co-op authority paths, local/server
persistence, responsive inputs/UI/accessibility, telemetry/tuning seams, and no placeholder art.
