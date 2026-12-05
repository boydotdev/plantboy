import {
  CONTENT_REVISION,
  CONTENT_TUNING,
  TUNING_REVISION,
  UNLOCK_FACTS
} from "@plantboy/content";
import { performance } from "node:perf_hooks";
import {
  CURRENT_PROTOCOL_REVISION,
  PROTOCOL_MAJOR,
  PROTOCOL_MINOR,
  RUN_STATE_SCHEMA_REVISION,
  SNAPSHOT_SCHEMA_REVISION,
  TICK_MS,
  TICK_RATE_HZ,
  type CardContentId,
  type DeviceContentId,
  type PlantContentId
} from "@plantboy/contracts";
import {
  DEFAULT_ROOM_RETENTION_MS,
  SQLITE_PERSISTENCE_SCHEMA_REVISION,
  SqliteRoomPersistence,
  type AnonymousRunSummary,
  type AnonymousTelemetryEvent,
  type PersistedRoomPlayer,
  type PersistedRoomRecord,
  type PersistedRoomStatus
} from "@plantboy/persistence/sqlite";
import {
  MAX_DELTA_BYTES,
  MAX_SNAPSHOT_BYTES,
  PROTOCOL_MAJOR as WIRE_PROTOCOL_MAJOR,
  diffCanonicalSnapshots,
  encodeServerMessage,
  type CanonicalSnapshotWire,
  type ClientHello,
  type ClientTransportMessage,
  type EmoteWireCommand,
  type LobbyServerMessage,
  type LocalAvatarReconciliation,
  type RosterEntry,
  type ServerTransportMessage,
  type StateDeltaPatch,
  type WireCommand,
  type WireRunEvent
} from "@plantboy/protocol";
import {
  type CanonicalRunSnapshot,
  type DeterministicAuthorityHost,
  type RunCheckpoint,
  type RunCommand,
  type RunEvent,
  type RunPlayer,
  type SeedCategory,
  type StartingLoadout,
  type RunState,
  runOutcomeFacts
} from "@plantboy/sim";
import { createServerAuthority } from "./authority.js";
import { currentDailySeed } from "./daily.js";
import {
  createInternalRoomId,
  createPlayerResumeKey,
  createRoomCode,
  internalRoomHash,
  playerKeyHash,
  roomCodeHash
} from "./crypto.js";
import type { ServerConfig } from "./config.js";
import { SlidingWindowLimiter } from "./limits.js";
import { OperationalCounters, PrivateLogger } from "./observability.js";

const DELTA_INTERVAL_TICKS = 2;
const SNAPSHOT_INTERVAL_TICKS = TICK_RATE_HZ * 5;
const DELTA_RETENTION_MS = 10 * 1000;
const CHECKPOINT_INTERVAL_MS = 1000;
const MAX_CATCH_UP_TICKS = 4;
const BACKPRESSURE_PAUSE_BYTES = 256 * 1024;
const BACKPRESSURE_RESUME_BYTES = 64 * 1024;
const BACKPRESSURE_CLOSE_BYTES = 1024 * 1024;
const MAX_SOCKETS_PER_IP = 8;
const MAX_TOTAL_SOCKETS = 256;
const MAX_RATE_VIOLATIONS = 3;
const KNOWN_UNLOCK_FACTS = new Set<string>(UNLOCK_FACTS);

type RoomStatus = PersistedRoomStatus;

export interface SocketTransport {
  readonly id: string;
  readonly ipHash: string;
  readonly displayName: string;
  bufferedAmount(): number;
  send(frame: Uint8Array): boolean;
  close(code: number, reason: string): void;
}

export interface ActiveRoomSession {
  readonly id: string;
  readonly roomId: string;
  readonly playerId: number;
}

interface RuntimeSession extends ActiveRoomSession {
  readonly transport: SocketTransport;
  readonly inputLimiter: SlidingWindowLimiter;
  readonly commandLimiter: SlidingWindowLimiter;
  readonly emoteLimiter: SlidingWindowLimiter;
  closed: boolean;
  awaitingBaseline: boolean;
  acknowledgedServerSeq: number;
  rateViolations: number;
}

interface RuntimePlayer {
  readonly id: number;
  readonly joinOrdinal: number;
  readonly keyHash: string;
  displayName: string;
  lastClientSequence: number;
  acknowledgedServerSeq: number;
  leftAt?: number;
  session?: RuntimeSession;
}

interface LobbyState {
  readonly schemaRevision: 1;
  readonly seed: string;
  readonly seedCategory?: Exclude<SeedCategory, "shared">;
  readonly startingLoadout?: StartingLoadout;
  readonly unlockedContentIds: readonly string[];
  readonly hostPlayerId?: number;
  readonly nextPlayerId: number;
}

interface RetainedSnapshotFrame {
  readonly kind: "snapshot";
  readonly serverSeq: number;
  readonly createdAt: number;
  readonly snapshot: CanonicalSnapshotWire;
  readonly events: readonly WireRunEvent[];
}

interface RetainedDeltaFrame {
  readonly kind: "delta";
  readonly serverSeq: number;
  readonly baseServerSeq: number;
  readonly createdAt: number;
  readonly snapshotSeq: number;
  readonly tick: number;
  readonly patch: StateDeltaPatch;
  readonly events: readonly WireRunEvent[];
  readonly checksum: string;
}

type RetainedFrame = RetainedSnapshotFrame | RetainedDeltaFrame;

interface RoomRuntime {
  readonly id: string;
  readonly codeHash: string;
  code?: string;
  status: RoomStatus;
  readonly createdAt: number;
  updatedAt: number;
  expiresAt?: number;
  pausedAt?: number;
  readonly players: Map<number, RuntimePlayer>;
  hostPlayerId?: number;
  nextPlayerId: number;
  seed: string;
  seedCategory: Exclude<SeedCategory, "shared">;
  startingLoadout: StartingLoadout;
  readonly unlockedContentIds: readonly string[];
  authority?: DeterministicAuthorityHost;
  latestSnapshot?: CanonicalSnapshotWire;
  serverSeq: number;
  lastFullSnapshotTick: number;
  readonly retainedFrames: RetainedFrame[];
  readonly pendingEvents: RunEvent[];
  dirty: boolean;
  pendingLifecycleTick: boolean;
  lastCheckpointAt: number;
  summaryStored: boolean;
}

export class RoomAdmissionError extends Error {
  readonly code: string;
  readonly retryAfterMs?: number;

  constructor(code: string, retryAfterMs?: number) {
    super(code);
    this.name = "RoomAdmissionError";
    this.code = code;
    if (retryAfterMs !== undefined) {
      this.retryAfterMs = retryAfterMs;
    }
  }
}

function asWireSnapshot(snapshot: CanonicalRunSnapshot): CanonicalSnapshotWire {
  return snapshot as unknown as CanonicalSnapshotWire;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function recordNumber(value: Readonly<Record<string, unknown>>, key: string): number | undefined {
  const candidate = value[key];
  return typeof candidate === "number" && Number.isSafeInteger(candidate) ? candidate : undefined;
}

function recordString(value: Readonly<Record<string, unknown>>, key: string): string | undefined {
  const candidate = value[key];
  return typeof candidate === "string" ? candidate : undefined;
}

/** Local profile facts may widen available content, never alter economy/tuning or arbitrary state. */
function normalizedUnlockFacts(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value) || value.length > KNOWN_UNLOCK_FACTS.size) {
    return undefined;
  }
  const facts = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string" || !KNOWN_UNLOCK_FACTS.has(entry)) {
      return undefined;
    }
    facts.add(entry);
  }
  return [...facts].sort();
}

function parseLobby(value: unknown): LobbyState | undefined {
  if (!isRecord(value) || value["schemaRevision"] !== 1) {
    return undefined;
  }
  const seed = recordString(value, "seed");
  const nextPlayerId = recordNumber(value, "nextPlayerId");
  const hostPlayerId = recordNumber(value, "hostPlayerId");
  const unlockedContentIds = value["unlockedContentIds"] === undefined ? [] : normalizedUnlockFacts(value["unlockedContentIds"]);
  const rawSeedCategory = recordString(value, "seedCategory");
  const rawStartingLoadout = recordString(value, "startingLoadout");
  const seedCategory = rawSeedCategory === undefined ? undefined : rawSeedCategory === "first" || rawSeedCategory === "random" || rawSeedCategory === "daily" ? rawSeedCategory : undefined;
  const startingLoadout = rawStartingLoadout === undefined ? undefined : rawStartingLoadout === "sproutling" || rawStartingLoadout === "radish" || rawStartingLoadout === "puffbean" || rawStartingLoadout === "rich_kid" ? rawStartingLoadout : undefined;
  if ((rawSeedCategory !== undefined && seedCategory === undefined) || (rawStartingLoadout !== undefined && startingLoadout === undefined)) {
    return undefined;
  }
  if (seed === undefined || seed.length === 0 || seed.length > 96 || nextPlayerId === undefined || nextPlayerId < 1 || unlockedContentIds === undefined) {
    return undefined;
  }
  return {
    schemaRevision: 1,
    seed,
    ...(seedCategory === undefined ? {} : { seedCategory }),
    ...(startingLoadout === undefined ? {} : { startingLoadout }),
    unlockedContentIds,
    ...(hostPlayerId === undefined ? {} : { hostPlayerId }),
    nextPlayerId
  };
}

function isRunCheckpoint(value: unknown): value is RunCheckpoint {
  return isRecord(value) && value["kind"] === "plantboy_checkpoint" && isRecord(value["snapshot"]);
}

function playerFromState(state: RunState, playerId: number): RunPlayer | undefined {
  return state.players.find((player) => player.id === playerId);
}

function wireEvent(event: RunEvent): WireRunEvent {
  return {
    sequence: event.sequence,
    tick: event.tick,
    kind: event.kind,
    ...(event.playerId === undefined ? {} : { playerId: event.playerId }),
    ...(event.entityId === undefined ? {} : { entityId: event.entityId }),
    ...(event.contentId === undefined ? {} : { contentId: event.contentId }),
    ...(event.tile === undefined ? {} : { tile: event.tile }),
    ...(event.amount === undefined ? {} : { amount: event.amount.toString(10) }),
    ...(event.detail === undefined ? {} : { detail: event.detail })
  };
}

function shelfState(player: RunPlayer | undefined): PersistedRoomPlayer["shelfState"] {
  if (player === undefined || player.left) {
    return "left";
  }
  if (player.shelved) {
    return "shelved";
  }
  if (!player.connected || player.afk) {
    return "napping";
  }
  return "active";
}

function isTerminalState(state: RunState): boolean {
  return state.shared.phase === "collapsed";
}

function toRunCommand(playerId: number, clientSequence: number, commandId: string, command: WireCommand): RunCommand | undefined {
  const base = { playerId, clientSequence, commandId };
  switch (command.kind) {
    case "contextual":
      return {
        ...base,
        kind: "contextual",
        target: command.target,
        ...(command.selectedSeed === undefined ? {} : { selectedSeed: command.selectedSeed as PlantContentId }),
        ...(command.quickBuy === undefined ? {} : { quickBuy: command.quickBuy }),
        ...(command.healthyUproot === undefined ? {} : { healthyUproot: command.healthyUproot })
      };
    case "buy_device":
      return {
        ...base,
        kind: "buy_device",
        deviceId: command.deviceId as DeviceContentId,
        target: command.target,
        ...(command.orientation === undefined ? {} : { orientation: command.orientation }),
        ...(command.quickBuy === undefined ? {} : { quickBuy: command.quickBuy })
      };
    case "buy_expansion":
      return { ...base, kind: "buy_expansion", expansionGroupId: command.expansionGroupId, ...(command.quickBuy === undefined ? {} : { quickBuy: command.quickBuy }) };
    case "repack_device":
      return {
        ...base,
        kind: "repack_device",
        deviceEntityId: command.deviceEntityId,
        target: command.target,
        ...(command.orientation === undefined ? {} : { orientation: command.orientation })
      };
    case "activate_device":
      return { ...base, kind: "activate_device", deviceEntityId: command.deviceEntityId };
    case "draft_pick":
      return { ...base, kind: "draft_pick", cardId: command.cardId as CardContentId };
    case "draft_reroll":
      return { ...base, kind: "draft_reroll" };
    case "draft_skip":
      return { ...base, kind: "draft_skip" };
    case "catchup_pick":
      return { ...base, kind: "catchup_pick", offerIndex: command.offerIndex, cardId: command.cardId as CardContentId };
    case "activate_card":
      return { ...base, kind: "activate_card", cardId: command.cardId as CardContentId, ...(command.target === undefined ? {} : { target: command.target }) };
    case "undo_large_spend":
      return { ...base, kind: "undo_large_spend", undoId: command.undoId };
    case "choose_endless":
      return { ...base, kind: "choose_endless" };
    case "ring_season_bell":
      return { ...base, kind: "ring_season_bell" };
    case "leave":
      return { ...base, kind: "leave" };
    case "parasol":
      return { ...base, kind: "parasol", holding: command.holding };
    case "lobby_start":
    case "vote_kick":
    case "emote":
      return undefined;
  }
}

/**
 * Owns live room state, fixed-step simulation scheduling, socket lifecycle, persistence, and
 * backpressure. The only way a browser changes game state is a validated intent passed to sim.
 */
export class RoomManager {
  readonly #config: ServerConfig;
  readonly #persistence: SqliteRoomPersistence;
  readonly #logger: PrivateLogger;
  readonly #counters: OperationalCounters;
  readonly #roomsById = new Map<string, RoomRuntime>();
  readonly #roomsByCodeHash = new Map<string, RoomRuntime>();
  readonly #admissionLimiter = new SlidingWindowLimiter();
  readonly #joinMisses = new Map<string, { count: number; until: number }>();
  readonly #socketsByIp = new Map<string, number>();
  readonly #reservedSocketsByIp = new Map<string, number>();
  #socketCount = 0;
  readonly #kickVotes = new Map<string, Map<number, Set<number>>>();
  #timer: ReturnType<typeof setInterval> | undefined;
  #lastSchedulerAt = 0;
  #lastPurgeAt = 0;
  #accepting = true;

  constructor(config: ServerConfig, persistence: SqliteRoomPersistence, logger: PrivateLogger, counters: OperationalCounters) {
    this.#config = config;
    this.#persistence = persistence;
    this.#logger = logger;
    this.#counters = counters;
    this.recoverRooms();
  }

  get ready(): boolean {
    return this.#persistence.migrationsComplete && this.#persistence.isWritable() && this.#lastSchedulerAt > 0;
  }

  get activeRoomCount(): number {
    return this.#roomsById.size;
  }

  get pausedRoomCount(): number {
    return [...this.#roomsById.values()].filter((room) => room.pausedAt !== undefined).length;
  }

  get activeSocketCount(): number {
    let count = 0;
    for (const room of this.#roomsById.values()) {
      for (const player of room.players.values()) {
        if (player.session !== undefined && !player.session.closed) {
          count += 1;
        }
      }
    }
    return count;
  }

  start(): void {
    if (this.#timer !== undefined) {
      return;
    }
    this.#timer = setInterval(() => this.schedulerTick(), TICK_MS);
  }

  close(): void {
    this.#accepting = false;
    if (this.#timer !== undefined) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
    const now = Date.now();
    for (const room of this.#roomsById.values()) {
      for (const player of room.players.values()) {
        if (player.session !== undefined) {
          const session = player.session;
          this.detachSession(room, player, session, false);
          session.transport.close(1012, "Server shutting down");
        }
      }
      if (room.authority !== undefined) {
        const state = room.authority.currentState();
        for (const statePlayer of state.players) {
          if (!statePlayer.left) {
            statePlayer.connected = false;
            statePlayer.afk = true;
            statePlayer.disconnectedAtTick = state.gardenTick;
          }
        }
      }
      room.pausedAt = now;
      room.expiresAt = now + DEFAULT_ROOM_RETENTION_MS;
      room.dirty = true;
      this.persistRoom(room, now, true);
    }
    this.#persistence.checkpointWal(true);
  }

  /** Reserve the complete pre-hello budget before parsing untrusted protocol input. */
  reserveSocket(ipHash: string): boolean {
    if (this.#socketCount >= MAX_TOTAL_SOCKETS || this.socketCountForIp(ipHash) >= MAX_SOCKETS_PER_IP) {
      return false;
    }
    this.#socketCount += 1;
    this.#reservedSocketsByIp.set(ipHash, (this.#reservedSocketsByIp.get(ipHash) ?? 0) + 1);
    return true;
  }

  releaseSocketReservation(ipHash: string): void {
    const reserved = this.#reservedSocketsByIp.get(ipHash) ?? 0;
    if (reserved <= 0) {
      return;
    }
    if (reserved === 1) {
      this.#reservedSocketsByIp.delete(ipHash);
    } else {
      this.#reservedSocketsByIp.set(ipHash, reserved - 1);
    }
    this.#socketCount = Math.max(0, this.#socketCount - 1);
  }

  open(hello: ClientHello, transport: SocketTransport, reservationAlreadyHeld = false): ActiveRoomSession {
    if (!this.#accepting) {
      throw new RoomAdmissionError("server_shutting_down");
    }
    if (!reservationAlreadyHeld && !this.reserveSocket(transport.ipHash)) {
      throw new RoomAdmissionError("socket_capacity");
    }
    let reservationHeld = true;
    const now = Date.now();
    try {
      this.checkAdmissionRate(hello.operation, transport.ipHash, now);
      let room: RoomRuntime;
      let player: RuntimePlayer;
      let resumeKey: string;
      let lateJoinOffers: readonly (readonly string[])[] | undefined;
      let resumed = false;
      try {
        switch (hello.operation) {
          case "create": {
            ({ room, player, resumeKey } = this.createRoom(hello, now));
            break;
          }
          case "join": {
            ({ room, player, resumeKey, lateJoinOffers } = this.joinRoom(hello, now));
            break;
          }
          case "resume": {
            ({ room, player, resumeKey } = this.resumeRoom(hello, now));
            resumed = true;
            break;
          }
        }
      } catch (error) {
        this.noteJoinMiss(hello.operation, transport.ipHash, now);
        throw error;
      }
      this.attachSession(room, player, transport);
      reservationHeld = false;
      if (resumed) {
        this.#counters.increment("reconnect_success");
      }
      delete room.expiresAt;
      delete room.pausedAt;
      room.updatedAt = now;
      room.dirty = true;
      this.refreshHost(room);

      if (room.authority !== undefined) {
        const statePlayer = playerFromState(room.authority.currentState(), player.id);
        // Always queue a newer connected lifecycle command for resume. A close and resume can land
        // in the same scheduler window; deterministic client sequences make the newest truth win.
        if (statePlayer !== undefined && resumed) {
          this.queueConnection(room, player, true);
        }
        const frame = this.captureSnapshot(room, now);
        this.broadcastSnapshot(room, frame, player.id);
        const welcomeEvents = resumed && player.session !== undefined
          ? this.replayEvents(room, player.session, frame.serverSeq)
          : frame.events;
        this.sendWelcome(room, player, resumeKey, frame.snapshot, frame.serverSeq, welcomeEvents, lateJoinOffers);
        if (!resumed && player.session !== undefined) {
          player.acknowledgedServerSeq = frame.serverSeq;
          player.session.acknowledgedServerSeq = frame.serverSeq;
        }
      } else {
        this.sendWelcome(room, player, resumeKey, undefined, undefined, undefined, lateJoinOffers);
      }
      this.broadcastRoster(room);
      this.broadcastLobby(room);
      return { id: player.session?.id ?? transport.id, roomId: room.id, playerId: player.id };
    } finally {
      if (reservationHeld) {
        this.releaseSocketReservation(transport.ipHash);
      }
    }
  }

  receive(sessionHandle: ActiveRoomSession, message: ClientTransportMessage): void {
    const located = this.findSession(sessionHandle);
    if (located === undefined) {
      return;
    }
    const { room, player, session } = located;
    switch (message.kind) {
      case "input":
        this.handleInput(room, player, session, message.clientSeq, message.moveX, message.moveY, message.magnitudeBps);
        return;
      case "command":
        this.handleCommand(room, player, session, message.clientSeq, message.commandId, message.command);
        return;
      case "ack":
        if (message.serverSeq <= room.serverSeq) {
          session.acknowledgedServerSeq = Math.max(session.acknowledgedServerSeq, message.serverSeq);
          player.acknowledgedServerSeq = Math.max(player.acknowledgedServerSeq, session.acknowledgedServerSeq);
        }
        return;
      case "resync":
        this.handleResync(room, player, session, message.serverSeq);
        return;
      case "ping":
        this.send(session, {
          kind: "pong",
          nonce: message.nonce,
          serverTick: room.authority?.currentState().tick ?? 0
        });
        return;
    }
  }

  closeSession(sessionHandle: ActiveRoomSession): void {
    const located = this.findSession(sessionHandle, true);
    if (located === undefined) {
      return;
    }
    const { room, player, session } = located;
    this.detachSession(room, player, session, true);
    this.refreshHost(room);
    this.broadcastRoster(room);
    this.broadcastLobby(room);
  }

  recordAnonymousTelemetry(runHash: string, events: readonly AnonymousTelemetryEvent[]): number {
    try {
      const count = this.#persistence.writeTelemetry(events.map((event) => ({ ...event, runHash })));
      this.#counters.increment("anonymous_telemetry", count);
      return count;
    } catch {
      this.#counters.increment("telemetry_rejected");
      return 0;
    }
  }

  private createRoom(hello: ClientHello, now: number): { room: RoomRuntime; player: RuntimePlayer; resumeKey: string } {
    if (this.#roomsById.size >= this.#config.activeRoomLimit) {
      throw new RoomAdmissionError("room_capacity");
    }
    let code: string | undefined;
    let codeHash: string | undefined;
    for (let attempts = 0; attempts < 32; attempts += 1) {
      const candidate = createRoomCode();
      const candidateHash = roomCodeHash(this.#config.privacyKey, candidate);
      if (!this.#roomsByCodeHash.has(candidateHash)) {
        code = candidate;
        codeHash = candidateHash;
        break;
      }
    }
    if (code === undefined || codeHash === undefined) {
      throw new RoomAdmissionError("room_code_unavailable");
    }
    const unlockedContentIds = normalizedUnlockFacts(hello.unlockedContentIds ?? []);
    if (unlockedContentIds === undefined) {
      throw new RoomAdmissionError("invalid_profile_unlocks");
    }
    const resumeKey = createPlayerResumeKey();
    const room: RoomRuntime = {
      id: createInternalRoomId(),
      codeHash,
      code,
      status: "lobby",
      createdAt: now,
      updatedAt: now,
      players: new Map(),
      hostPlayerId: 1,
      nextPlayerId: 2,
      seed: hello.seedCategory === "daily" ? currentDailySeed() : hello.desiredSeed ?? createInternalRoomId(),
      seedCategory: hello.seedCategory ?? "random",
      startingLoadout: hello.startingLoadout ?? "sproutling",
      unlockedContentIds,
      serverSeq: 0,
      lastFullSnapshotTick: 0,
      retainedFrames: [],
      pendingEvents: [],
      dirty: true,
      pendingLifecycleTick: false,
      lastCheckpointAt: 0,
      summaryStored: false
    };
    const player: RuntimePlayer = {
      id: 1,
      joinOrdinal: 1,
      keyHash: playerKeyHash(this.#config.privacyKey, resumeKey),
      displayName: hello.displayName,
      lastClientSequence: 0,
      acknowledgedServerSeq: 0
    };
    room.players.set(player.id, player);
    this.registerRoom(room);
    this.#counters.increment("rooms_created");
    this.#logger.info("room_created", {
      roomHash: internalRoomHash(this.#config.privacyKey, room.id),
      playerCount: 1
    });
    return { room, player, resumeKey };
  }

  private joinRoom(hello: ClientHello, now: number): {
    room: RoomRuntime;
    player: RuntimePlayer;
    resumeKey: string;
    lateJoinOffers?: readonly (readonly string[])[];
  } {
    const room = this.roomForCode(hello.roomCode);
    if (room === undefined || this.isExpired(room, now)) {
      throw new RoomAdmissionError("room_not_found");
    }
    if (room.players.size >= CONTENT_TUNING.multiplayer.maxPlayers) {
      throw new RoomAdmissionError("room_full");
    }
    const resumeKey = createPlayerResumeKey();
    const player: RuntimePlayer = {
      id: room.nextPlayerId,
      joinOrdinal: Math.max(0, ...[...room.players.values()].map((candidate) => candidate.joinOrdinal)) + 1,
      keyHash: playerKeyHash(this.#config.privacyKey, resumeKey),
      displayName: hello.displayName,
      lastClientSequence: 0,
      acknowledgedServerSeq: 0
    };
    room.nextPlayerId += 1;
    room.players.set(player.id, player);
    let lateJoinOffers: readonly (readonly string[])[] | undefined;
    if (room.authority !== undefined) {
      const state = room.authority.currentState();
      if (state.shared.quota.generation > CONTENT_TUNING.multiplayer.lateJoinLastGeneration) {
        room.players.delete(player.id);
        throw new RoomAdmissionError("late_join_closed");
      }
      try {
        lateJoinOffers = room.authority.joinLatePlayer({
          playerId: player.id,
          joinOrdinal: player.joinOrdinal,
          streamId: `p${player.id}`
        });
      } catch {
        room.players.delete(player.id);
        throw new RoomAdmissionError("late_join_closed");
      }
    }
    room.updatedAt = now;
    room.dirty = true;
    return { room, player, resumeKey, ...(lateJoinOffers === undefined ? {} : { lateJoinOffers }) };
  }

  private resumeRoom(hello: ClientHello, now: number): { room: RoomRuntime; player: RuntimePlayer; resumeKey: string } {
    const room = this.roomForCode(hello.roomCode);
    if (room === undefined || this.isExpired(room, now) || hello.playerKey === undefined) {
      throw new RoomAdmissionError("resume_not_found");
    }
    const keyHash = playerKeyHash(this.#config.privacyKey, hello.playerKey);
    const player = [...room.players.values()].find((candidate) => candidate.keyHash === keyHash);
    if (player === undefined || player.leftAt !== undefined) {
      throw new RoomAdmissionError("resume_not_found");
    }
    return { room, player, resumeKey: hello.playerKey };
  }

  private roomForCode(roomCode: string | undefined): RoomRuntime | undefined {
    return roomCode === undefined ? undefined : this.#roomsByCodeHash.get(roomCodeHash(this.#config.privacyKey, roomCode));
  }

  private attachSession(room: RoomRuntime, player: RuntimePlayer, transport: SocketTransport): void {
    const existing = player.session;
    if (existing !== undefined) {
      this.detachSession(room, player, existing, false);
      existing.transport.close(4001, "Session replaced");
    }
    const currentIpCount = this.#socketsByIp.get(transport.ipHash) ?? 0;
    const reserved = this.#reservedSocketsByIp.get(transport.ipHash) ?? 0;
    if (reserved <= 0) {
      throw new RoomAdmissionError("socket_reservation_missing");
    }
    if (reserved === 1) {
      this.#reservedSocketsByIp.delete(transport.ipHash);
    } else {
      this.#reservedSocketsByIp.set(transport.ipHash, reserved - 1);
    }
    const session: RuntimeSession = {
      id: transport.id,
      roomId: room.id,
      playerId: player.id,
      transport,
      inputLimiter: new SlidingWindowLimiter(),
      commandLimiter: new SlidingWindowLimiter(),
      emoteLimiter: new SlidingWindowLimiter(),
      closed: false,
      awaitingBaseline: false,
      acknowledgedServerSeq: player.acknowledgedServerSeq,
      rateViolations: 0
    };
    player.displayName = transport.displayName;
    player.session = session;
    this.#socketsByIp.set(transport.ipHash, currentIpCount + 1);
  }

  private detachSession(room: RoomRuntime, player: RuntimePlayer, session: RuntimeSession, queueDisconnect: boolean): void {
    if (player.session?.id !== session.id) {
      return;
    }
    session.closed = true;
    player.acknowledgedServerSeq = Math.max(player.acknowledgedServerSeq, session.acknowledgedServerSeq);
    delete player.session;
    const ipCount = this.#socketsByIp.get(session.transport.ipHash) ?? 0;
    if (ipCount <= 1) {
      this.#socketsByIp.delete(session.transport.ipHash);
    } else {
      this.#socketsByIp.set(session.transport.ipHash, ipCount - 1);
    }
    this.#socketCount = Math.max(0, this.#socketCount - 1);
    if (queueDisconnect && room.authority !== undefined) {
      this.queueConnection(room, player, false);
      room.pendingLifecycleTick = true;
      room.dirty = true;
    }
  }

  private sendWelcome(
    room: RoomRuntime,
    player: RuntimePlayer,
    resumeKey: string,
    snapshot: CanonicalSnapshotWire | undefined,
    snapshotServerSeq: number | undefined,
    events: readonly WireRunEvent[] | undefined,
    lateJoinOffers: readonly (readonly string[])[] | undefined
  ): void {
    const session = player.session;
    if (session === undefined) {
      return;
    }
    const reconciliation = snapshot === undefined ? undefined : this.reconciliation(room, player.id);
    this.send(session, {
      kind: "welcome",
      roomId: room.id,
      ...(room.code === undefined ? {} : { roomCode: room.code }),
      playerId: player.id,
      role: room.hostPlayerId === player.id ? "host" : "player",
      resumeKey,
      tickRateHz: TICK_RATE_HZ,
      protocol: CURRENT_PROTOCOL_REVISION,
      snapshotSchemaRevision: SNAPSHOT_SCHEMA_REVISION,
      contentRevision: CONTENT_REVISION,
      tuningRevision: TUNING_REVISION,
      nextClientSeq: player.lastClientSequence + 1,
      roster: this.rosterEntries(room),
      ...(reconciliation === undefined ? {} : { reconciliation }),
      ...(snapshotServerSeq === undefined ? {} : { snapshotServerSeq }),
      ...(snapshot === undefined ? {} : { snapshot }),
      ...(events === undefined ? {} : { events }),
      ...(lateJoinOffers === undefined ? {} : { lateJoinOffers })
    });
  }

  private handleInput(room: RoomRuntime, player: RuntimePlayer, session: RuntimeSession, clientSeq: number, moveX: -1 | 0 | 1, moveY: -1 | 0 | 1, magnitudeBps?: number): void {
    const rate = session.inputLimiter.consume("input", 30, 1000);
    if (!rate.allowed) {
      this.rejectRateViolation(session, "input_rate_limited", rate.retryAfterMs);
      return;
    }
    if (room.authority === undefined) {
      this.reject(session, "run_not_started");
      return;
    }
    const submission = room.authority.submit({
      kind: "move",
      commandId: `input-${clientSeq}`,
      playerId: player.id,
      clientSequence: clientSeq,
      moveX,
      moveY,
      ...(magnitudeBps === undefined ? {} : { magnitudeBps })
    });
    if (!submission.accepted) {
      this.reject(session, submission.reason ?? "command_rejected");
      return;
    }
    player.lastClientSequence = clientSeq;
    room.dirty = true;
  }

  private handleCommand(room: RoomRuntime, player: RuntimePlayer, session: RuntimeSession, clientSeq: number, commandId: string, command: WireCommand): void {
    const limit = command.kind === "emote" ? session.emoteLimiter.consume("emote", 3, 1000) : session.commandLimiter.consume("command", 10, 1000);
    if (!limit.allowed) {
      this.rejectRateViolation(session, command.kind === "emote" ? "emote_rate_limited" : "command_rate_limited", limit.retryAfterMs);
      return;
    }
    if (command.kind === "lobby_start") {
      if (!this.claimSpecialSequence(room, player, clientSeq)) {
        this.reject(session, "out_of_order");
        return;
      }
      this.startLobby(room, player, session);
      return;
    }
    if (command.kind === "vote_kick") {
      if (!this.claimSpecialSequence(room, player, clientSeq)) {
        this.reject(session, "out_of_order");
        return;
      }
      this.voteKick(room, player, session, command.targetPlayerId);
      return;
    }
    if (command.kind === "emote") {
      if (!this.claimSpecialSequence(room, player, clientSeq)) {
        this.reject(session, "out_of_order");
        return;
      }
      this.broadcastEmote(room, player.id, command.emote);
      return;
    }
    if (room.authority === undefined && command.kind === "leave") {
      if (!this.claimSpecialSequence(room, player, clientSeq)) {
        this.reject(session, "out_of_order");
        return;
      }
      this.removeLobbyPlayer(room, player, true);
      return;
    }
    if (room.authority === undefined) {
      this.reject(session, "run_not_started");
      return;
    }
    const mapped = toRunCommand(player.id, clientSeq, commandId, command);
    if (mapped === undefined) {
      this.reject(session, "invalid_command");
      return;
    }
    const submission = room.authority.submit(mapped);
    if (!submission.accepted) {
      this.reject(session, submission.reason ?? "command_rejected");
      return;
    }
    player.lastClientSequence = clientSeq;
    room.dirty = true;
    if (mapped.kind === "leave") {
      this.detachSession(room, player, session, false);
      session.transport.close(1000, "Left room");
      room.pendingLifecycleTick = true;
    }
  }

  private claimSpecialSequence(room: RoomRuntime, player: RuntimePlayer, clientSeq: number): boolean {
    const statePlayer = room.authority === undefined ? undefined : playerFromState(room.authority.currentState(), player.id);
    const current = Math.max(player.lastClientSequence, statePlayer?.lastClientSequence ?? 0);
    if (!Number.isSafeInteger(clientSeq) || clientSeq <= current) {
      return false;
    }
    player.lastClientSequence = clientSeq;
    if (statePlayer !== undefined) {
      statePlayer.lastClientSequence = clientSeq;
      statePlayer.lastInputTick = room.authority?.currentState().tick ?? statePlayer.lastInputTick;
    }
    room.dirty = true;
    return true;
  }

  private startLobby(room: RoomRuntime, player: RuntimePlayer, session: RuntimeSession): void {
    if (room.status !== "lobby" || room.hostPlayerId !== player.id) {
      this.reject(session, "not_lobby_host");
      return;
    }
    if (room.players.size < 1 || room.players.size > CONTENT_TUNING.multiplayer.maxPlayers) {
      this.reject(session, "invalid_player_count");
      return;
    }
    const authority = createServerAuthority();
    const players = [...room.players.values()]
      .sort((left, right) => left.joinOrdinal - right.joinOrdinal)
      .map((candidate) => ({ playerId: candidate.id, joinOrdinal: candidate.joinOrdinal, streamId: `p${candidate.id}` }));
    authority.initialize({
      mode: "server",
      seed: room.seed,
      runId: `run-${room.id}`,
      seedCategory: room.seedCategory,
      players,
      unlockedContentIds: room.unlockedContentIds,
      startingLoadout: room.startingLoadout
    });
    for (const runtimePlayer of room.players.values()) {
      const statePlayer = playerFromState(authority.currentState(), runtimePlayer.id);
      if (statePlayer !== undefined) {
        statePlayer.lastClientSequence = runtimePlayer.lastClientSequence;
        if (runtimePlayer.session === undefined) {
          statePlayer.connected = false;
          statePlayer.afk = true;
          statePlayer.disconnectedAtTick = authority.currentState().gardenTick;
        }
      }
    }
    room.authority = authority;
    room.status = "active";
    room.updatedAt = Date.now();
    room.dirty = true;
    const frame = this.captureSnapshot(room, room.updatedAt);
    this.broadcastSnapshot(room, frame);
    this.broadcastRoster(room);
    this.broadcastLobby(room);
  }

  private voteKick(room: RoomRuntime, voter: RuntimePlayer, session: RuntimeSession, targetPlayerId: number): void {
    if (room.authority === undefined || voter.id === targetPlayerId) {
      this.reject(session, "invalid_vote");
      return;
    }
    const target = room.players.get(targetPlayerId);
    if (target === undefined) {
      this.reject(session, "invalid_vote_target");
      return;
    }
    const eligible = [...room.players.values()]
      .filter((candidate) => candidate.id !== targetPlayerId && candidate.session !== undefined)
      .map((candidate) => candidate.id)
      .sort((left, right) => left - right);
    if (eligible.length === 0 || !eligible.includes(voter.id)) {
      this.reject(session, "invalid_vote");
      return;
    }
    const roomVotes = this.#kickVotes.get(room.id) ?? new Map<number, Set<number>>();
    const votes = roomVotes.get(targetPlayerId) ?? new Set<number>();
    votes.add(voter.id);
    roomVotes.set(targetPlayerId, votes);
    this.#kickVotes.set(room.id, roomVotes);
    if (!eligible.every((playerId) => votes.has(playerId))) {
      return;
    }
    this.#kickVotes.delete(room.id);
    const statePlayer = playerFromState(room.authority.currentState(), target.id);
    if (statePlayer === undefined) {
      this.reject(session, "invalid_vote_target");
      return;
    }
    const nextSequence = Math.max(target.lastClientSequence, statePlayer.lastClientSequence) + 1;
    const submission = room.authority.submit({
      kind: "leave",
      commandId: `server-kick-${nextSequence}`,
      playerId: target.id,
      clientSequence: nextSequence
    });
    if (!submission.accepted) {
      this.reject(session, "kick_unavailable");
      return;
    }
    target.lastClientSequence = nextSequence;
    if (target.session !== undefined) {
      const targetSession = target.session;
      this.detachSession(room, target, targetSession, false);
      targetSession.transport.close(4003, "Vote kick accepted");
    }
    room.pendingLifecycleTick = true;
    room.dirty = true;
  }

  private removeLobbyPlayer(room: RoomRuntime, player: RuntimePlayer, explicit: boolean): void {
    if (player.session !== undefined) {
      const session = player.session;
      this.detachSession(room, player, session, false);
      if (explicit) {
        session.transport.close(1000, "Left room");
      }
    }
    player.leftAt = Date.now();
    room.players.delete(player.id);
    if (room.players.size === 0) {
      this.expireRoom(room);
      return;
    }
    this.refreshHost(room);
    room.dirty = true;
    this.persistRoom(room, Date.now(), true);
    this.broadcastRoster(room);
    this.broadcastLobby(room);
  }

  private queueConnection(room: RoomRuntime, player: RuntimePlayer, connected: boolean): void {
    if (room.authority === undefined) {
      return;
    }
    const statePlayer = playerFromState(room.authority.currentState(), player.id);
    if (statePlayer === undefined || statePlayer.left) {
      return;
    }
    const clientSequence = Math.max(player.lastClientSequence, statePlayer.lastClientSequence) + 1;
    const submission = room.authority.submit({
      kind: "connection",
      commandId: `server-connection-${clientSequence}`,
      playerId: player.id,
      clientSequence,
      connected
    });
    if (submission.accepted) {
      player.lastClientSequence = clientSequence;
      room.pendingLifecycleTick = true;
    }
  }

  private handleResync(room: RoomRuntime, player: RuntimePlayer, session: RuntimeSession, serverSeq: number | undefined): void {
    this.#counters.increment("resync_requests");
    if (room.authority === undefined) {
      this.reject(session, "run_not_started");
      return;
    }
    if (serverSeq !== undefined) {
      const retained = room.retainedFrames.filter((frame) => frame.serverSeq > serverSeq);
      const first = retained[0];
      if (first !== undefined && first.kind === "delta" && first.baseServerSeq === serverSeq) {
        for (const frame of retained) {
          if (frame.kind === "snapshot") {
            this.sendSnapshotFrame(room, player, session, frame);
          } else {
            this.sendDeltaFrame(room, player, session, frame);
          }
        }
        return;
      }
    }
    const frame = this.captureSnapshot(room, Date.now());
    this.sendSnapshotFrame(room, player, session, frame);
  }

  private schedulerTick(): void {
    const now = Date.now();
    const elapsed = this.#lastSchedulerAt === 0 ? TICK_MS : now - this.#lastSchedulerAt;
    if (this.#lastSchedulerAt !== 0) {
      this.#counters.observe("event_loop_lag_ms", Math.max(0, elapsed - TICK_MS));
    }
    this.#lastSchedulerAt = now;
    const ticksToAdvance = Math.min(MAX_CATCH_UP_TICKS, Math.max(1, Math.floor(elapsed / TICK_MS)));
    if (ticksToAdvance > 1) {
      this.#counters.increment("catch_up_ticks", ticksToAdvance - 1);
    }
    for (const room of [...this.#roomsById.values()]) {
      if (this.isExpired(room, now) && !this.hasLiveSessions(room)) {
        this.expireRoom(room);
        continue;
      }
      for (let index = 0; index < ticksToAdvance; index += 1) {
        if (room.authority === undefined || (!this.hasLiveSessions(room) && !room.pendingLifecycleTick)) {
          break;
        }
        this.advanceRoom(room, now);
      }
      if (!this.hasLiveSessions(room) && !room.pendingLifecycleTick) {
        this.pauseRoom(room, now);
      }
      if (room.dirty && now - room.lastCheckpointAt >= CHECKPOINT_INTERVAL_MS) {
        this.persistRoom(room, now, false);
      }
    }
    if (now - this.#lastPurgeAt >= 60 * 1000) {
      this.#persistence.purgeExpired(now, 100);
      this.#lastPurgeAt = now;
    }
  }

  private advanceRoom(room: RoomRuntime, now: number): void {
    const authority = room.authority;
    if (authority === undefined) {
      return;
    }
    const startedAt = performance.now();
    const result = authority.tick(1);
    this.#counters.observe("tick_duration_ms", performance.now() - startedAt);
    this.#counters.increment("ticks");
    room.pendingLifecycleTick = false;
    room.updatedAt = now;
    room.dirty = true;
    room.pendingEvents.push(...result.events);
    if (room.pendingEvents.length > 512) {
      room.pendingEvents.splice(0, room.pendingEvents.length - 512);
    }
    this.persistKernelTelemetry(room, result.telemetry, now);
    const departed = this.reconcileDepartedPlayers(room);
    const state = result.state;
    if (state.tick - room.lastFullSnapshotTick >= SNAPSHOT_INTERVAL_TICKS) {
      const snapshot = this.captureSnapshot(room, now);
      this.broadcastSnapshot(room, snapshot);
    } else if (state.tick % DELTA_INTERVAL_TICKS === 0) {
      if (this.hasRecoverableBackpressure(room)) {
        const snapshot = this.captureSnapshot(room, now);
        this.broadcastSnapshot(room, snapshot);
      } else {
        const frame = this.captureDelta(room, room.pendingEvents, now);
        room.pendingEvents.splice(0, room.pendingEvents.length);
        if (frame.kind === "snapshot") {
          this.broadcastSnapshot(room, frame);
        } else {
          this.broadcastDelta(room, frame);
        }
      }
    }
    if (isTerminalState(state)) {
      room.status = "ended";
      this.storeRunSummary(room, now);
    }
    if (departed) {
      this.refreshHost(room);
      this.persistRoom(room, now, true);
    }
    this.refreshHost(room);
  }

  private captureSnapshot(room: RoomRuntime, now: number): RetainedSnapshotFrame {
    if (room.authority === undefined) {
      throw new Error("Cannot snapshot a lobby");
    }
    const snapshot = asWireSnapshot(room.authority.snapshot());
    room.latestSnapshot = snapshot;
    room.serverSeq += 1;
    room.lastFullSnapshotTick = snapshot.tick;
    const frame: RetainedSnapshotFrame = {
      kind: "snapshot",
      serverSeq: room.serverSeq,
      createdAt: now,
      snapshot,
      events: room.pendingEvents.map(wireEvent)
    };
    this.retain(room, frame, now);
    room.pendingEvents.splice(0, room.pendingEvents.length);
    return frame;
  }

  private captureDelta(room: RoomRuntime, events: readonly RunEvent[], now: number): RetainedDeltaFrame | RetainedSnapshotFrame {
    if (room.authority === undefined) {
      throw new Error("Cannot create a delta for a lobby");
    }
    const next = asWireSnapshot(room.authority.snapshot());
    const previous = room.latestSnapshot;
    if (previous === undefined) {
      throw new Error("Active rooms require a full snapshot before emitting deltas");
    }
    const baseServerSeq = room.serverSeq;
    const candidate: RetainedDeltaFrame = {
      kind: "delta",
      serverSeq: baseServerSeq + 1,
      baseServerSeq,
      createdAt: now,
      snapshotSeq: next.snapshotSequence,
      tick: next.tick,
      patch: diffCanonicalSnapshots(previous, next),
      events: events.map(wireEvent),
      checksum: next.checksum
    };
    if (!this.deltaFits(candidate)) {
      const frame: RetainedSnapshotFrame = {
        kind: "snapshot",
        serverSeq: baseServerSeq + 1,
        createdAt: now,
        snapshot: next,
        events: events.map(wireEvent)
      };
      room.latestSnapshot = next;
      room.serverSeq = frame.serverSeq;
      room.lastFullSnapshotTick = next.tick;
      this.retain(room, frame, now);
      return frame;
    }
    room.latestSnapshot = next;
    room.serverSeq = candidate.serverSeq;
    this.retain(room, candidate, now);
    return candidate;
  }

  /** Oversized complete-state deltas fall back to a bounded full snapshot, never a partial state. */
  private deltaFits(frame: RetainedDeltaFrame): boolean {
    try {
      return encodeServerMessage({
        kind: "delta",
        serverSeq: frame.serverSeq,
        baseServerSeq: frame.baseServerSeq,
        snapshotSeq: frame.snapshotSeq,
        tick: frame.tick,
        patch: frame.patch,
        events: frame.events,
        checksum: frame.checksum,
        // Use max-width MessagePack integers so the preflight cannot undercount a real
        // player's reconciliation/ack payload near its sequence or coordinate limits.
        ackClientSeq: Number.MAX_SAFE_INTEGER,
        reconciliation: {
          playerId: Number.MAX_SAFE_INTEGER,
          x: -Number.MAX_SAFE_INTEGER,
          y: -Number.MAX_SAFE_INTEGER,
          facing: "south",
          lastConsumedClientSeq: Number.MAX_SAFE_INTEGER,
          serverTick: Number.MAX_SAFE_INTEGER
        }
      }).byteLength <= MAX_DELTA_BYTES;
    } catch {
      return false;
    }
  }

  private retain(room: RoomRuntime, frame: RetainedFrame, now: number): void {
    room.retainedFrames.push(frame);
    while ((room.retainedFrames[0]?.createdAt ?? now) < now - DELTA_RETENTION_MS) {
      this.evictRetainedFrame(room);
    }
    while (room.retainedFrames.length > 256) {
      this.evictRetainedFrame(room);
    }
  }

  /**
   * Ordered domain events may not be silently discarded for a live session. If the bounded
   * replay window is about to evict an unacknowledged event frame, close that stalled transport
   * before the eviction; reconnect then receives a fresh authority baseline instead of a
   * deceptively complete stream with a hidden event hole.
   */
  private evictRetainedFrame(room: RoomRuntime): void {
    const evicted = room.retainedFrames.shift();
    if (evicted === undefined || evicted.events.length === 0) {
      return;
    }
    for (const player of room.players.values()) {
      const session = player.session;
      if (session === undefined || session.closed || session.acknowledgedServerSeq >= evicted.serverSeq) {
        continue;
      }
      session.closed = true;
      this.#counters.increment("event_retention_closes");
      this.#logger.warn("event_retention_close", {
        roomHash: internalRoomHash(this.#config.privacyKey, room.id),
        playerId: player.id,
        acknowledgedServerSeq: session.acknowledgedServerSeq,
        evictedServerSeq: evicted.serverSeq,
        closeCode: 1013
      });
      session.transport.close(1013, "Ordered event retention exceeded");
    }
  }

  private broadcastSnapshot(room: RoomRuntime, frame: RetainedSnapshotFrame, excludePlayerId?: number): void {
    for (const player of room.players.values()) {
      if (player.id !== excludePlayerId && player.session !== undefined) {
        this.sendSnapshotFrame(room, player, player.session, frame);
      }
    }
  }

  private broadcastDelta(room: RoomRuntime, frame: RetainedDeltaFrame): void {
    for (const player of room.players.values()) {
      if (player.session !== undefined) {
        this.sendDeltaFrame(room, player, player.session, frame);
      }
    }
  }

  /** Rebuild the ordered event stream from retained frames for one acknowledged session. */
  private replayEvents(room: RoomRuntime, session: RuntimeSession, throughServerSeq: number): readonly WireRunEvent[] {
    const bySequence = new Map<number, WireRunEvent>();
    for (const frame of room.retainedFrames) {
      if (frame.serverSeq <= session.acknowledgedServerSeq || frame.serverSeq > throughServerSeq) {
        continue;
      }
      for (const event of frame.events) {
        bySequence.set(event.sequence, event);
      }
    }
    return [...bySequence.values()].sort((left, right) => left.sequence - right.sequence);
  }

  private sendSnapshotFrame(room: RoomRuntime, player: RuntimePlayer, session: RuntimeSession, frame: RetainedSnapshotFrame): void {
    const reconciliation = this.reconciliation(room, player.id);
    if (reconciliation === undefined) {
      return;
    }
    this.send(session, {
      kind: "snapshot",
      serverSeq: frame.serverSeq,
      snapshot: frame.snapshot,
      reconciliation,
      events: this.replayEvents(room, session, frame.serverSeq)
    });
  }

  private sendDeltaFrame(room: RoomRuntime, player: RuntimePlayer, session: RuntimeSession, frame: RetainedDeltaFrame): void {
    if (session.awaitingBaseline || session.transport.bufferedAmount() > BACKPRESSURE_PAUSE_BYTES) {
      session.awaitingBaseline = true;
      this.#counters.increment("backpressure_pauses");
      return;
    }
    const reconciliation = this.reconciliation(room, player.id);
    if (reconciliation === undefined) {
      return;
    }
    this.send(session, {
      kind: "delta",
      serverSeq: frame.serverSeq,
      baseServerSeq: frame.baseServerSeq,
      snapshotSeq: frame.snapshotSeq,
      tick: frame.tick,
      patch: frame.patch,
      events: frame.events,
      checksum: frame.checksum,
      ackClientSeq: player.lastClientSequence,
      reconciliation
    });
  }

  private reconciliation(room: RoomRuntime, playerId: number): LocalAvatarReconciliation | undefined {
    const state = room.authority?.currentState();
    const player = state === undefined ? undefined : playerFromState(state, playerId);
    if (state === undefined || player === undefined) {
      return undefined;
    }
    return {
      playerId,
      x: player.x,
      y: player.y,
      facing: player.facing,
      lastConsumedClientSeq: player.lastClientSequence,
      serverTick: state.tick
    };
  }

  private send(session: RuntimeSession, message: ServerTransportMessage): void {
    if (session.closed) {
      return;
    }
    const buffered = session.transport.bufferedAmount();
    if (buffered >= BACKPRESSURE_CLOSE_BYTES) {
      this.#counters.increment("backpressure_disconnects");
      session.closed = true;
      this.#logger.warn("backpressure_disconnect", {
        roomHash: internalRoomHash(this.#config.privacyKey, session.roomId),
        playerId: session.playerId,
        bufferedBytes: buffered,
        closeCode: 1013
      });
      session.transport.close(1013, "Outbound backpressure limit");
      return;
    }
    if ((message.kind === "delta" || message.kind === "snapshot") && buffered > BACKPRESSURE_PAUSE_BYTES) {
      session.awaitingBaseline = true;
      return;
    }
    try {
      const encoded = encodeServerMessage(message);
      const limit = message.kind === "snapshot" || message.kind === "welcome" ? MAX_SNAPSHOT_BYTES : MAX_DELTA_BYTES;
      if (encoded.byteLength > limit) {
        throw new RangeError("Outbound frame exceeded its declared protocol limit");
      }
      if (!session.transport.send(encoded)) {
        session.awaitingBaseline = true;
        return;
      }
      if (message.kind === "snapshot") {
        session.awaitingBaseline = false;
        this.#counters.increment("snapshot_bytes", encoded.byteLength);
      } else if (message.kind === "delta") {
        this.#counters.increment("delta_bytes", encoded.byteLength);
      }
    } catch {
      this.#counters.increment("outbound_frame_failures");
      session.closed = true;
      this.#logger.warn("outbound_frame_failed", {
        roomHash: internalRoomHash(this.#config.privacyKey, session.roomId),
        playerId: session.playerId,
        closeCode: 1011
      });
      session.transport.close(1011, "Outbound protocol limit");
    }
  }

  private reject(session: RuntimeSession, code: string, retryAfterMs?: number): void {
    this.#counters.increment("inbound_rejects");
    this.send(session, { kind: "error", code, ...(retryAfterMs === undefined ? {} : { retryAfterMs }) });
  }

  /** A brief burst gets a typed rejection; sustained abuse loses the transport deterministically. */
  private rejectRateViolation(session: RuntimeSession, code: string, retryAfterMs: number): void {
    this.reject(session, code, retryAfterMs);
    session.rateViolations += 1;
    if (session.rateViolations < MAX_RATE_VIOLATIONS || session.closed) {
      return;
    }
    this.#counters.increment("rate_limit_closes");
    session.closed = true;
    session.transport.close(1008, "Repeated rate-limit violations");
  }

  private broadcastRoster(room: RoomRuntime): void {
    const entries = this.rosterEntries(room);
    for (const player of room.players.values()) {
      if (player.session !== undefined) {
        this.send(player.session, { kind: "roster", ...(room.hostPlayerId === undefined ? {} : { hostPlayerId: room.hostPlayerId }), players: entries });
      }
    }
  }

  private rosterEntries(room: RoomRuntime): readonly RosterEntry[] {
    const state = room.authority?.currentState();
    return [...room.players.values()]
      .sort((left, right) => left.joinOrdinal - right.joinOrdinal)
      .map((player) => {
        const statePlayer = state === undefined ? undefined : playerFromState(state, player.id);
        return {
          playerId: player.id,
          joinOrdinal: player.joinOrdinal,
          role: room.hostPlayerId === player.id ? "host" as const : "player" as const,
          connected: statePlayer?.connected ?? player.session !== undefined,
          afk: statePlayer?.afk ?? false,
          shelved: statePlayer?.shelved ?? false,
          displayName: player.displayName
        };
      });
  }

  private broadcastLobby(room: RoomRuntime): void {
    const phase: LobbyServerMessage["phase"] = room.status === "lobby"
      ? "lobby"
      : room.pausedAt === undefined
        ? room.status === "ended" ? "ended" : "active"
        : "paused";
    const message = {
      kind: "lobby" as const,
      phase,
      ...(room.hostPlayerId === undefined ? {} : { hostPlayerId: room.hostPlayerId }),
      playerCount: room.players.size,
      maxPlayers: CONTENT_TUNING.multiplayer.maxPlayers as 4,
      canStart: room.status === "lobby" && room.hostPlayerId !== undefined && room.players.size >= 1
    };
    for (const player of room.players.values()) {
      if (player.session !== undefined) {
        this.send(player.session, message);
      }
    }
  }

  private broadcastEmote(room: RoomRuntime, playerId: number, emote: EmoteWireCommand["emote"]): void {
    for (const player of room.players.values()) {
      if (player.session !== undefined) {
        this.send(player.session, { kind: "emote", playerId, emote });
      }
    }
  }

  private hasLiveSessions(room: RoomRuntime): boolean {
    return [...room.players.values()].some((player) => player.session !== undefined && !player.session.closed);
  }

  private hasRecoverableBackpressure(room: RoomRuntime): boolean {
    return [...room.players.values()].some((player) => {
      const session = player.session;
      return session !== undefined && session.awaitingBaseline && session.transport.bufferedAmount() <= BACKPRESSURE_RESUME_BYTES;
    });
  }

  private pauseRoom(room: RoomRuntime, now: number): void {
    if (room.expiresAt !== undefined) {
      return;
    }
    room.pausedAt = now;
    room.expiresAt = now + DEFAULT_ROOM_RETENTION_MS;
    room.updatedAt = now;
    room.dirty = true;
    this.persistRoom(room, now, true);
    this.#counters.increment("rooms_paused");
    this.#logger.info("room_paused", {
      roomHash: internalRoomHash(this.#config.privacyKey, room.id),
      playerCount: room.players.size
    });
  }

  private isExpired(room: RoomRuntime, now: number): boolean {
    return room.expiresAt !== undefined && room.expiresAt <= now;
  }

  private expireRoom(room: RoomRuntime): void {
    for (const player of room.players.values()) {
      if (player.session !== undefined) {
        const session = player.session;
        this.detachSession(room, player, session, false);
        session.transport.close(1001, "Room expired");
      }
    }
    this.#persistence.deleteRoom(room.id);
    this.#roomsById.delete(room.id);
    this.#roomsByCodeHash.delete(room.codeHash);
    this.#kickVotes.delete(room.id);
    this.#counters.increment("rooms_expired");
    this.#logger.info("room_expired", {
      roomHash: internalRoomHash(this.#config.privacyKey, room.id),
      playerCount: room.players.size
    });
  }

  private reconcileDepartedPlayers(room: RoomRuntime): boolean {
    const state = room.authority?.currentState();
    if (state === undefined) {
      return false;
    }
    let departed = false;
    for (const player of [...room.players.values()]) {
      const statePlayer = playerFromState(state, player.id);
      if (statePlayer?.left) {
        if (player.session !== undefined) {
          this.detachSession(room, player, player.session, false);
        }
        player.leftAt = Date.now();
        room.players.delete(player.id);
        room.dirty = true;
        departed = true;
      } else if (statePlayer !== undefined) {
        player.lastClientSequence = Math.max(player.lastClientSequence, statePlayer.lastClientSequence);
      }
    }
    return departed;
  }

  private refreshHost(room: RoomRuntime): void {
    const current = room.hostPlayerId === undefined ? undefined : room.players.get(room.hostPlayerId);
    if (current?.session !== undefined && !current.session.closed) {
      return;
    }
    const active = [...room.players.values()]
      .filter((candidate) => candidate.session !== undefined && !candidate.session.closed)
      .sort((left, right) => left.joinOrdinal - right.joinOrdinal || left.id - right.id)[0];
    if (active !== undefined) {
      room.hostPlayerId = active.id;
      room.dirty = true;
      return;
    }
    const fallback = [...room.players.values()].sort((left, right) => left.joinOrdinal - right.joinOrdinal || left.id - right.id)[0];
    if (fallback === undefined) {
      delete room.hostPlayerId;
    } else {
      room.hostPlayerId = fallback.id;
    }
  }

  private persistKernelTelemetry(room: RoomRuntime, telemetry: readonly { readonly kind: string; readonly tick: number; readonly generation: number; readonly playerCount: number; readonly fields: Readonly<Record<string, string | number>> }[], now: number): void {
    if (telemetry.length === 0) {
      return;
    }
    const runHash = internalRoomHash(this.#config.privacyKey, room.id);
    const events = telemetry.slice(0, 32).map((event) => ({
      occurredAt: now,
      runHash,
      kind: event.kind,
      payload: this.sanitizeTelemetryPayload(event)
    }));
    try {
      this.#persistence.writeTelemetry(events);
      this.#counters.increment("kernel_telemetry", events.length);
    } catch {
      this.#counters.increment("telemetry_rejected");
    }
  }

  private sanitizeTelemetryPayload(event: { readonly tick: number; readonly generation: number; readonly playerCount: number; readonly fields: Readonly<Record<string, string | number>> }): Readonly<Record<string, string | number>> {
    const allowed = new Set([
      "seed_category",
      "quota",
      "harvested",
      "vitality",
      "plants_by_tier",
      "devices",
      "deaths",
      "plant",
      "rescued",
      "cause_context",
      "offered",
      "picked",
      "rerolled",
      "skipped",
      "item",
      "gen",
      "vitality_timeline_last_60s",
      "duration",
      "mode",
      "explicit_leave",
      "content_revision",
      "tuning_revision",
      "input_category"
    ]);
    const fields: Record<string, string | number> = {
      tick: event.tick,
      generation: event.generation,
      player_count: Math.max(1, Math.min(4, event.playerCount))
    };
    for (const [key, value] of Object.entries(event.fields)) {
      if (!allowed.has(key)) {
        continue;
      }
      if (typeof value === "number" && Number.isFinite(value)) {
        fields[key] = value;
      } else if (typeof value === "string" && value.length <= 128 && /^[a-z0-9_,.-]*$/iu.test(value)) {
        fields[key] = value;
      }
    }
    return fields;
  }

  private storeRunSummary(room: RoomRuntime, now: number): void {
    if (room.summaryStored || room.authority === undefined) {
      return;
    }
    const state = room.authority.currentState();
    const outcome = runOutcomeFacts(state);
    const summary: AnonymousRunSummary = {
      runHash: internalRoomHash(this.#config.privacyKey, room.id),
      completedAt: now,
      contentRevision: state.contentRevision,
      tuningRevision: state.tuningRevision,
      payload: {
        schemaRevision: SQLITE_PERSISTENCE_SCHEMA_REVISION,
        mode: state.mode,
        seedCategory: state.seedCategory,
        playerCount: Math.max(1, Math.min(4, state.players.filter((player) => !player.left).length)),
        generationReached: outcome.generationReached,
        grossBloom: outcome.grossBloom.toString(10),
        won: outcome.won,
        endless: outcome.endless
      }
    };
    try {
      this.#persistence.writeRunSummary(summary);
      room.summaryStored = true;
      this.#counters.increment("run_summaries");
    } catch {
      this.#counters.increment("run_summary_failures");
    }
  }

  private persistRoom(room: RoomRuntime, now: number, force: boolean): void {
    if (!force && !room.dirty) {
      return;
    }
    const state = room.authority?.currentState();
    const checkpoint = room.authority?.checkpoint();
    const lobby: LobbyState = {
      schemaRevision: 1,
      seed: room.seed,
      seedCategory: room.seedCategory,
      startingLoadout: room.startingLoadout,
      unlockedContentIds: room.unlockedContentIds,
      ...(room.hostPlayerId === undefined ? {} : { hostPlayerId: room.hostPlayerId }),
      nextPlayerId: room.nextPlayerId
    };
    const players: PersistedRoomPlayer[] = [...room.players.values()]
      .sort((left, right) => left.joinOrdinal - right.joinOrdinal)
      .map((player) => {
        const statePlayer = state === undefined ? undefined : playerFromState(state, player.id);
        return {
          roomId: room.id,
          playerId: player.id,
          joinOrdinal: player.joinOrdinal,
          playerKeyHash: player.keyHash,
          shelfState: shelfState(statePlayer),
          ...(player.leftAt === undefined ? {} : { leftAt: player.leftAt }),
          resumeMetadata: {
            schemaRevision: 1,
            lastClientSequence: Math.max(player.lastClientSequence, statePlayer?.lastClientSequence ?? 0)
          },
          updatedAt: now
        };
      });
    try {
      const startedAt = performance.now();
      this.#persistence.saveRoom({
        room: {
          id: room.id,
          codeHash: room.codeHash,
          status: room.status,
          createdAt: room.createdAt,
          updatedAt: now,
          ...(room.expiresAt === undefined ? {} : { expiresAt: room.expiresAt }),
          ...(room.pausedAt === undefined ? {} : { pausedAt: room.pausedAt }),
          protocolMajor: WIRE_PROTOCOL_MAJOR,
          protocolMinor: PROTOCOL_MINOR,
          snapshotSchemaRevision: SNAPSHOT_SCHEMA_REVISION,
          runStateSchemaRevision: RUN_STATE_SCHEMA_REVISION,
          contentRevision: CONTENT_REVISION,
          tuningRevision: TUNING_REVISION,
          ...(checkpoint === undefined ? {} : { checkpoint }),
          lobby
        },
        players
      });
      room.lastCheckpointAt = now;
      room.dirty = false;
      this.#counters.increment("checkpoints");
      this.#counters.observe("checkpoint_latency_ms", performance.now() - startedAt);
    } catch {
      this.#counters.increment("checkpoint_failures");
      this.#logger.error("checkpoint_failed", {
        roomHash: internalRoomHash(this.#config.privacyKey, room.id),
        playerCount: room.players.size
      });
    }
  }

  private recoverRooms(): void {
    const now = Date.now();
    let records: readonly PersistedRoomRecord[];
    try {
      records = this.#persistence.loadUnexpiredRooms(now);
    } catch {
      this.#counters.increment("recovery_load_failures");
      return;
    }
    for (const record of records) {
      try {
        if (!this.compatiblePersistedRoom(record)) {
          this.#persistence.deleteRoom(record.room.id);
          this.#counters.increment("recovery_expired_revision");
          continue;
        }
        const lobby = parseLobby(record.room.lobby);
        if (lobby === undefined) {
          this.#persistence.deleteRoom(record.room.id);
          this.#counters.increment("recovery_invalid_lobby");
          continue;
        }
        const players = new Map<number, RuntimePlayer>();
        for (const persistedPlayer of record.players) {
          const metadata = isRecord(persistedPlayer.resumeMetadata) ? persistedPlayer.resumeMetadata : {};
          const sequence = recordNumber(metadata, "lastClientSequence") ?? 0;
          if (persistedPlayer.shelfState !== "left") {
            players.set(persistedPlayer.playerId, {
              id: persistedPlayer.playerId,
              joinOrdinal: persistedPlayer.joinOrdinal,
              keyHash: persistedPlayer.playerKeyHash,
              displayName: `Gardener ${persistedPlayer.joinOrdinal}`,
              lastClientSequence: sequence,
              acknowledgedServerSeq: 0,
              ...(persistedPlayer.leftAt === undefined ? {} : { leftAt: persistedPlayer.leftAt })
            });
          }
        }
        if (players.size === 0) {
          this.#persistence.deleteRoom(record.room.id);
          continue;
        }
        const room: RoomRuntime = {
          id: record.room.id,
          codeHash: record.room.codeHash,
          status: record.room.status,
          createdAt: record.room.createdAt,
          updatedAt: now,
          expiresAt: now + DEFAULT_ROOM_RETENTION_MS,
          pausedAt: now,
          players,
          ...(lobby.hostPlayerId === undefined ? {} : { hostPlayerId: lobby.hostPlayerId }),
          nextPlayerId: lobby.nextPlayerId,
          seed: lobby.seed,
          seedCategory: lobby.seedCategory ?? "random",
          startingLoadout: lobby.startingLoadout ?? "sproutling",
          unlockedContentIds: lobby.unlockedContentIds,
          serverSeq: 0,
          lastFullSnapshotTick: 0,
          retainedFrames: [],
          pendingEvents: [],
          dirty: true,
          pendingLifecycleTick: false,
          lastCheckpointAt: 0,
          summaryStored: record.room.status === "ended"
        };
        if (record.room.status !== "lobby") {
          if (!isRunCheckpoint(record.room.checkpoint)) {
            this.#persistence.deleteRoom(record.room.id);
            continue;
          }
          const authority = createServerAuthority();
          authority.restore(record.room.checkpoint);
          const state = authority.currentState();
          for (const player of state.players) {
            if (!player.left) {
              player.connected = false;
              player.afk = true;
              player.disconnectedAtTick = state.gardenTick;
              const runtime = players.get(player.id);
              if (runtime !== undefined) {
                runtime.lastClientSequence = Math.max(runtime.lastClientSequence, player.lastClientSequence);
              }
            }
          }
          room.authority = authority;
          room.latestSnapshot = asWireSnapshot(authority.snapshot());
          room.lastFullSnapshotTick = room.latestSnapshot.tick;
        }
        this.registerRoom(room);
        this.refreshHost(room);
        this.persistRoom(room, now, true);
        this.#counters.increment("rooms_recovered");
        this.#logger.info("room_recovered", {
          roomHash: internalRoomHash(this.#config.privacyKey, room.id),
          playerCount: room.players.size
        });
      } catch {
        this.#persistence.deleteRoom(record.room.id);
        this.#counters.increment("recovery_invalid_checkpoint");
      }
    }
  }

  private compatiblePersistedRoom(record: PersistedRoomRecord): boolean {
    return record.room.protocolMajor === PROTOCOL_MAJOR &&
      record.room.protocolMinor === PROTOCOL_MINOR &&
      record.room.snapshotSchemaRevision === SNAPSHOT_SCHEMA_REVISION &&
      record.room.runStateSchemaRevision === RUN_STATE_SCHEMA_REVISION &&
      record.room.contentRevision === CONTENT_REVISION &&
      record.room.tuningRevision === TUNING_REVISION;
  }

  private registerRoom(room: RoomRuntime): void {
    this.#roomsById.set(room.id, room);
    this.#roomsByCodeHash.set(room.codeHash, room);
  }

  private checkAdmissionRate(operation: ClientHello["operation"], ipHash: string, now: number): void {
    const miss = this.#joinMisses.get(ipHash);
    if (operation !== "create" && miss !== undefined && miss.until > now) {
      throw new RoomAdmissionError("join_backoff", miss.until - now);
    }
    const decision = operation === "create"
      ? this.#admissionLimiter.consume(`create:${ipHash}`, 6, 60 * 60 * 1000, now)
      : this.#admissionLimiter.consume(`join:${ipHash}`, 30, 60 * 1000, now);
    if (!decision.allowed) {
      this.#counters.increment("admission_rate_limited");
      throw new RoomAdmissionError("admission_rate_limited", decision.retryAfterMs);
    }
  }

  private socketCountForIp(ipHash: string): number {
    return (this.#socketsByIp.get(ipHash) ?? 0) + (this.#reservedSocketsByIp.get(ipHash) ?? 0);
  }

  private noteJoinMiss(operation: ClientHello["operation"], ipHash: string, now: number): void {
    if (operation === "create") {
      return;
    }
    const previous = this.#joinMisses.get(ipHash);
    const count = Math.min(8, (previous?.count ?? 0) + 1);
    const backoff = Math.min(60 * 1000, 250 * (2 ** count));
    this.#joinMisses.set(ipHash, { count, until: now + backoff });
    if (this.#joinMisses.size > 4096) {
      for (const [candidate, miss] of this.#joinMisses) {
        if (miss.until <= now || this.#joinMisses.size > 4096) {
          this.#joinMisses.delete(candidate);
        }
        if (this.#joinMisses.size <= 4096) {
          break;
        }
      }
    }
  }

  private findSession(handle: ActiveRoomSession, includeClosed = false): { room: RoomRuntime; player: RuntimePlayer; session: RuntimeSession } | undefined {
    const room = this.#roomsById.get(handle.roomId);
    const player = room?.players.get(handle.playerId);
    const session = player?.session;
    if (room === undefined || player === undefined || session === undefined || session.id !== handle.id || (!includeClosed && session.closed)) {
      return undefined;
    }
    return { room, player, session };
  }
}
