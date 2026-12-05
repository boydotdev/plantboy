# Server and protocol convergence notes

This lane owns the authoritative Node 24 co-op host, the wire codec, and the SQLite room adapter.
It intentionally does not change the browser renderer, browser persistence, root manifests, deployment,
or asset integration.

## Fixed compatibility surface

| Contract | Current value |
| --- | ---: |
| Protocol major/minor | `1.0` |
| MessagePack tuple schema | `1` |
| Snapshot schema | `1` |
| Run-state/checkpoint schema | `1` |
| SQLite migration schema | `1` |
| Persistence-blob schema | `1` |
| Server simulation rate | `20 Hz` (`50 ms`) |
| Delta cadence | `10 Hz` (every two simulation ticks) |
| Periodic snapshot cadence | every `100` simulation ticks / five seconds |

The first WebSocket message is a bounded JSON `hello` compatibility envelope. It must match the
server's protocol major/minor, deployed build commit, content revision, and asset version before the
server replies with JSON acceptance. Every accepted frame thereafter is MessagePack:

```text
[messageKind:u8, tupleSchemaRevision:1, orderedPayloadTuple]
```

Client kinds are `1=input`, `2=command`, `3=ack`, `4=resync`, and `5=ping`. Server kinds are
`32=welcome`, `33=delta`, `34=snapshot`, `35=roster`, `36=lobby`, `37=error`,
`38=reload_required`, `39=pong`, and `40=emote`. Optional tuple fields occupy `null`; clients must
not infer a field position from object enumeration. `encodeClientMessage` and
`decodeClientMessage` in `@plantboy/protocol` are the only intended browser adapter boundary.

The client payload tuples are, in order:

```text
INPUT   [clientSeq, moveX, moveY]
COMMAND [clientSeq, commandId, commandTuple]
ACK     [serverSeq, snapshotSeq]
RESYNC  [serverSeq|null, "gap"|"hash_mismatch"|"on_demand"]
PING    [nonce]
```

`commandTuple` starts with the command kind and has a fixed per-kind ordering in
`wireCommandTuple`; it covers contextual actions, device/expansion purchase and repack, device/card
activation, draft/catch-up picks, reroll/skip, undo, endless choice, explicit leave, lobby start,
vote-kick, and the fixed emotes. The server payload tuple order is fixed in `serverPayload`:
`WELCOME` includes room/player/role/reconnect/tick/revisions, next sequence, complete roster,
reconciliation, snapshot sequence/full snapshot, and late-join offers; `DELTA` is
`[serverSeq, baseServerSeq, snapshotSeq, tick, patch, events, ackClientSeq, reconciliation]`; and
`SNAPSHOT` is `[serverSeq, snapshot, reconciliation]`.

`DELTA` carries its `serverSeq`, exact `baseServerSeq`, snapshot sequence, tick, state patch,
ordered events, highest consumed client sequence, and local-avatar reconciliation tuple.
`SNAPSHOT` carries its `serverSeq`, full canonical snapshot, and the same reconciliation tuple.
The client applies only a delta whose base matches its current server sequence, ACKs accepted
frames, and requests `resync` for a gap or hash mismatch. The server retains up to 10 seconds / 256
frames and otherwise supplies an immediate full snapshot.

## Room and checkpoint lifecycle

- A CSPRNG five-letter code uses the 24-character ambiguity-free alphabet. The runtime retains the
  code only in memory; persistence indexes the HMAC code hash, allowing recovery lookup without
  storing a raw room code.
- Rooms allow one to four players. The host is a lobby permission only and migrates to the lowest
  active join ordinal when needed. Reconnect replaces a duplicate session and closes the displaced
  socket with `4001`.
- Disconnect queues the shared kernel's connection command, which immediately naps the avatar and
  shelves it after the tuning-defined 1,200 ticks (60 seconds). Resume with the 128-bit reconnect
  key restores the same player before run end. Explicit leave and unanimous connected-player
  vote-kick become server-submitted kernel leave commands.
- Empty rooms pause and retain their checkpoint for 10 minutes. Live dirty rooms checkpoint at most
  once per second, plus forced pause, leave/departure, shutdown, and recovery checkpoints. Restart
  recovery rejects incompatible revisions, restores valid checkpoints, marks recovered players
  disconnected/AFK, and resumes when a player reconnects.
- SQLite defaults to `/data/plantboy.sqlite`, sets WAL/foreign keys/normal sync/busy timeout, and
  migrates transactionally. `rooms` and `room_players` are saved in one transaction; bounded
  `run_summaries` and seven-day raw `telemetry_events` are kept separately. Graceful close stops
  admission, persists paused rooms, checkpoints WAL, then closes SQLite.

## Security and bounds

- WebSocket Origin is an exact production/development allowlist; the server has no CORS surface.
  The `CF-Connecting-IP` header is trusted only for configured tunnel peer addresses.
- Raw player keys, room codes, display names, and IPs never enter logs or telemetry. SQLite stores
  keyed room/player hashes; rate-limit keys and logs use keyed hashes only.
- Bounds: 4 KiB client frame, 2 KiB hello, 256 KiB snapshot, 32 KiB delta, 1 MiB persistence blob,
  30 input/s, 10 commands/s, 3 emotes/s, 6 room creates/IP/hour, 30 joins/IP/minute with
  exponential miss backoff, 8 sockets/IP, 128 resident rooms by default, and 1 MiB outbound
  backpressure disconnect threshold.
- State-changing game commands are runtime validated and then submitted to the exact server-mode
  shared simulation host. That host supplies anti-replay sequencing, range/channel/cooldown and
  ownership checks, atomic shared-wallet/undo handling, healthy-uproot limits, team-device rules,
  AFK handling, and the 10-second quota-scaling wake ramp.

## Required convergence work

1. `apps/web` must add the browser transport adapter: send the JSON hello, switch to
   `encodeClientMessage`, decode the versioned server tuples, keep ACK/resync state, apply delta
   patches, and replay only unacknowledged local movement after reconciliation. It must not predict
   economy, hazards, purchases, drafts, or garden state.
2. The root/package owner must split `@plantboy/persistence` into browser-safe and Node-only exports
   (for example a `./sqlite` server subpath or conditional export). This lane exports the Node 24
   SQLite adapter from the package root to make server source resolution work, but the renderer lane
   must not bundle the `node:sqlite` import. This needs the one authorized root manifest/export
   reconciliation; no root manifest was changed here.
3. Asset integration must replace `assetVersion: "unbound"` in `apps/server/src/version.ts` with the
   immutable asset-manifest version, then make the web hello use that exact value. The static web
   build belongs under `apps/web/dist` for the same-origin server to serve.
4. The convergence owner should merge this exact server head with the renderer/asset heads and retain
   this adapter boundary. Solo remains the browser Worker authority using the same `createRunAuthority`
   kernel; it does not contact this server or gain server-side metaprogression.
