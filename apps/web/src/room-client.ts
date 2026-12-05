import {
  decodeServerMessage,
  encodeClientMessage,
  type ClientTransportMessage,
  type LobbyServerMessage,
  type RosterEntry,
  type RoomOperation,
  type ServerTransportMessage,
  type WireCommand,
  type WireRunEvent
} from "@plantboy/protocol";
import { quantizeMoveVector } from "@plantboy/ui";
import { ClientPresentationStore, type PendingMovement, type PresentationStoreUpdate } from "./presentation-store.js";
import { BUNDLED_RUNTIME_VERSION } from "./build-revision.js";

export type RoomClientStatus = "idle" | "connecting" | "lobby" | "ready" | "reconnecting" | "reload-required" | "error";

export interface RuntimeVersion {
  readonly commit: string;
  readonly protocolMajor: number;
  readonly protocolMinor: number;
  readonly contentRevision: string;
  readonly tuningRevision: string;
  readonly assetVersion: string;
}

export interface RoomConnectOptions {
  readonly operation: RoomOperation;
  readonly roomCode?: string;
  readonly playerKey?: string;
  readonly displayName: string;
  readonly desiredSeed?: string;
  readonly seedCategory?: "first" | "random" | "daily";
  readonly startingLoadout?: "sproutling" | "radish" | "puffbean" | "rich_kid";
  readonly unlockedContentIds?: readonly string[];
}

export interface RoomWelcome {
  readonly roomId: string;
  readonly roomCode?: string;
  readonly resumeKey: string;
  readonly playerId: number;
  readonly role: "host" | "player";
  readonly roster: readonly RosterEntry[];
}

export interface RoomClientCallbacks {
  readonly onStatus: (status: RoomClientStatus, message?: string) => void;
  readonly onPresentation: (update: PresentationStoreUpdate) => void;
  readonly onEvents: (events: readonly WireRunEvent[]) => void;
  readonly onWelcome: (welcome: RoomWelcome) => void;
  readonly onLobby: (lobby: LobbyServerMessage) => void;
  readonly onRoster: (roster: readonly RosterEntry[]) => void;
  readonly onReloadRequired: (message: string) => void;
}

function websocketUrl(): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws`;
}

function socketFrame(value: unknown): Promise<Uint8Array> {
  if (value instanceof ArrayBuffer) {
    return Promise.resolve(new Uint8Array(value));
  }
  if (value instanceof Uint8Array) {
    return Promise.resolve(new Uint8Array(value));
  }
  if (value instanceof Blob) {
    return value.arrayBuffer().then((buffer) => new Uint8Array(buffer));
  }
  return Promise.reject(new TypeError("WebSocket frame is not binary"));
}

/**
 * Browser transport for a single co-op authority. It accepts server snapshots/deltas only;
 * prediction is restricted to replaying unacknowledged local movement over the presentation copy.
 */
export class RoomClient {
  readonly #callbacks: RoomClientCallbacks;
  readonly #store = new ClientPresentationStore();
  #socket: WebSocket | undefined;
  #connectOptions: RoomConnectOptions | undefined;
  #roomCode: string | undefined;
  #resumeKey: string | undefined;
  #nextClientSeq = 1;
  #helloAccepted = false;
  #runStarted = false;
  #manualClose = false;
  #pendingMovement: PendingMovement[] = [];
  #lastMove: { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1; readonly magnitudeBps: number } = { x: 0, y: 0, magnitudeBps: 10_000 };
  #heartbeat: number | undefined;
  #heartbeatNonce = 0;
  #retryTimer: number | undefined;
  #retryAttempt = 0;
  #expectedContentRevision: string | undefined;
  #expectedTuningRevision: string | undefined;
  #lastDeliveredEventSequence = 0;

  constructor(callbacks: RoomClientCallbacks) {
    this.#callbacks = callbacks;
  }

  get roomCode(): string | undefined {
    return this.#roomCode;
  }

  get resumeKey(): string | undefined {
    return this.#resumeKey;
  }

  get serverSeq(): number {
    return this.#store.serverSeq;
  }

  async connect(options: RoomConnectOptions): Promise<void> {
    this.disconnect(false);
    // A reconnect receives a fresh authority baseline. Do not replay prior-room prediction,
    // directional state, or feedback into that baseline.
    this.#store.reset();
    this.#pendingMovement = [];
    this.#lastMove = { x: 0, y: 0, magnitudeBps: 10_000 };
    this.#connectOptions = options;
    this.#roomCode = options.roomCode;
    this.#resumeKey = options.playerKey;
    this.#manualClose = false;
    this.#helloAccepted = false;
    this.#runStarted = false;
    this.#callbacks.onStatus("connecting", "Connecting this bundled garden revision…");
    const version: RuntimeVersion = BUNDLED_RUNTIME_VERSION;
    this.#lastDeliveredEventSequence = 0;
    this.#expectedContentRevision = version.contentRevision;
    this.#expectedTuningRevision = version.tuningRevision;
    const socket = new WebSocket(websocketUrl());
    socket.binaryType = "arraybuffer";
    this.#socket = socket;
    socket.addEventListener("open", () => {
      if (this.#socket !== socket) {
        return;
      }
      const hello = {
        kind: "hello" as const,
        protocolMajor: version.protocolMajor,
        protocolMinor: version.protocolMinor,
        buildCommit: version.commit,
        contentRevision: version.contentRevision,
        assetVersion: version.assetVersion,
        operation: options.operation,
        ...(options.roomCode === undefined ? {} : { roomCode: options.roomCode }),
        displayName: options.displayName,
        ...(options.playerKey === undefined ? {} : { playerKey: options.playerKey }),
        ...(options.desiredSeed === undefined ? {} : { desiredSeed: options.desiredSeed }),
        ...(options.seedCategory === undefined ? {} : { seedCategory: options.seedCategory }),
        ...(options.startingLoadout === undefined ? {} : { startingLoadout: options.startingLoadout }),
        ...(options.unlockedContentIds === undefined ? {} : { unlockedContentIds: options.unlockedContentIds }),
        capabilities: {
          localAvatarPrediction: true,
          touch: "ontouchstart" in window || navigator.maxTouchPoints > 0
        }
      };
      socket.send(JSON.stringify(hello));
    });
    socket.addEventListener("message", (event) => {
      if (this.#socket !== socket) {
        return;
      }
      void this.handleMessage(event.data);
    });
    socket.addEventListener("error", () => {
      if (this.#socket === socket) {
        this.#callbacks.onStatus("reconnecting", "The garden link hiccupped. Reconnecting safely…");
      }
    });
    socket.addEventListener("close", () => {
      if (this.#socket !== socket) {
        return;
      }
      this.#socket = undefined;
      this.stopHeartbeat();
      if (this.#manualClose) {
        this.#callbacks.onStatus("idle");
        return;
      }
      this.#callbacks.onStatus("reconnecting", "The room is keeping your gardener safe while this tab reconnects.");
      this.scheduleReconnect();
    });
  }

  disconnect(explicitLeave: boolean): void {
    this.stopHeartbeat();
    if (this.#retryTimer !== undefined) {
      window.clearTimeout(this.#retryTimer);
      this.#retryTimer = undefined;
    }
    const socket = this.#socket;
    if (explicitLeave && this.#helloAccepted && socket?.readyState === WebSocket.OPEN) {
      this.sendCommand({ kind: "leave" });
    }
    this.#socket = undefined;
    this.#manualClose = true;
    this.#runStarted = false;
    socket?.close(1000, "Client closed room session");
  }

  suspend(): void {
    this.disconnect(false);
  }

  resume(): void {
    if (this.#roomCode === undefined || this.#resumeKey === undefined || this.#connectOptions === undefined) {
      return;
    }
    void this.connect({
      operation: "resume",
      roomCode: this.#roomCode,
      playerKey: this.#resumeKey,
      displayName: this.#connectOptions.displayName
    });
  }

  startLobby(): boolean {
    return this.sendCommand({ kind: "lobby_start" });
  }

  sendMove(x: number, y: number): boolean {
    const move = quantizeMoveVector({ x, y });
    if (move.x === this.#lastMove.x && move.y === this.#lastMove.y && move.magnitudeBps === this.#lastMove.magnitudeBps) {
      return this.readyForInput();
    }
    this.#lastMove = move;
    return this.sendInput(move.x, move.y, move.magnitudeBps);
  }

  sendCommand(command: WireCommand): boolean {
    if (!this.readyForTraffic()) {
      return false;
    }
    const clientSeq = this.nextSequence();
    return this.send({ kind: "command", clientSeq, commandId: `web-${clientSeq.toString(36)}`, command });
  }

  requestResync(reason: "gap" | "hash_mismatch" | "on_demand" = "on_demand"): boolean {
    return this.readyForTraffic() && this.send({
      kind: "resync",
      ...(this.#store.serverSeq === 0 ? {} : { serverSeq: this.#store.serverSeq }),
      reason
    });
  }

  private async handleMessage(data: unknown): Promise<void> {
    if (typeof data === "string") {
      this.handleCompatibility(data);
      return;
    }
    if (!this.#helloAccepted) {
      this.#callbacks.onStatus("error", "The room sent game state before its compatibility hello.");
      this.#socket?.close(1002, "Protocol ordering error");
      return;
    }
    try {
      const message = decodeServerMessage(await socketFrame(data));
      this.handleServerMessage(message);
    } catch (error) {
      this.#callbacks.onStatus("error", error instanceof Error ? error.message : "The room sent an unreadable update.");
      this.requestResync("hash_mismatch");
    }
  }

  private handleCompatibility(data: string): void {
    let message: unknown;
    try {
      message = JSON.parse(data) as unknown;
    } catch {
      this.#callbacks.onStatus("error", "The room compatibility response was not JSON.");
      return;
    }
    if (typeof message !== "object" || message === null || Array.isArray(message)) {
      this.#callbacks.onStatus("error", "The room compatibility response was malformed.");
      return;
    }
    const record = message as Record<string, unknown>;
    if (record["kind"] === "hello" && record["accepted"] === true) {
      this.#helloAccepted = true;
      return;
    }
    const code = typeof record["code"] === "string" ? record["code"] : "room_handshake_failed";
    if (record["kind"] === "reload_required") {
      this.#callbacks.onStatus("reload-required", "This room has a newer build. Reload to join it safely.");
      this.#callbacks.onReloadRequired(code);
    } else {
      this.#callbacks.onStatus("error", `Room connection rejected: ${code}.`);
    }
    this.#manualClose = true;
    this.#socket?.close(4008, "Compatibility rejected");
  }

  private handleServerMessage(message: ServerTransportMessage): void {
    switch (message.kind) {
      case "welcome": {
        if (message.contentRevision !== this.#expectedContentRevision || message.tuningRevision !== this.#expectedTuningRevision) {
          this.requireReload("The room content revision changed. Reload before joining.");
          return;
        }
        if (message.snapshot !== undefined && !this.snapshotMatchesRoom(message.snapshot, message.contentRevision, message.tuningRevision)) {
          this.requireReload("The room snapshot revision changed. Reload before joining.");
          return;
        }
        this.#roomCode = message.roomCode ?? this.#roomCode;
        this.#resumeKey = message.resumeKey;
        this.#nextClientSeq = Math.max(1, message.nextClientSeq);
        this.#store.setLocalPlayer(message.playerId);
        this.#callbacks.onWelcome({
          roomId: message.roomId,
          ...(this.#roomCode === undefined ? {} : { roomCode: this.#roomCode }),
          resumeKey: message.resumeKey,
          playerId: message.playerId,
          role: message.role,
          roster: message.roster
        });
        this.#callbacks.onRoster(message.roster);
        if (message.snapshot !== undefined) {
          this.#runStarted = true;
          this.#retryAttempt = 0;
          const update = this.#store.replace(message.snapshot, message.snapshotServerSeq ?? 0, message.reconciliation, message.events ?? []);
          this.discardAcknowledged(message.reconciliation?.lastConsumedClientSeq);
          this.publish(update, message.events ?? []);
          this.ack(message.snapshotServerSeq ?? 0, message.snapshot.snapshotSequence);
          this.#callbacks.onStatus("ready", "Garden authority connected.");
        } else {
          this.#callbacks.onStatus("lobby", "Room lobby connected. The host can start when everyone is ready.");
        }
        return;
      }
      case "delta": {
        const update = this.#store.applyDelta(
          message.serverSeq,
          message.baseServerSeq,
          message.snapshotSeq,
          message.tick,
          message.patch,
          message.reconciliation,
          message.checksum,
          message.events
        );
        if (update === undefined) {
          this.requestResync("gap");
          return;
        }
        this.discardAcknowledged(message.ackClientSeq);
        this.publish(update, message.events);
        this.ack(message.serverSeq, message.snapshotSeq);
        return;
      }
      case "snapshot": {
        if (!this.snapshotMatchesRoom(message.snapshot)) {
          this.requireReload("The room snapshot revision changed. Reload before continuing.");
          return;
        }
        this.#runStarted = true;
        this.#retryAttempt = 0;
        const update = this.#store.replace(message.snapshot, message.serverSeq, message.reconciliation, message.events);
        this.discardAcknowledged(message.reconciliation.lastConsumedClientSeq);
        this.publish(update, message.events);
        this.ack(message.serverSeq, message.snapshot.snapshotSequence);
        this.#callbacks.onStatus("ready", "Garden authority connected.");
        return;
      }
      case "lobby":
        this.#callbacks.onLobby(message);
        return;
      case "error":
        this.#callbacks.onStatus("error", message.retryAfterMs === undefined ? message.code : `${message.code}; retry in ${Math.ceil(message.retryAfterMs / 1000)} seconds.`);
        return;
      case "reload_required":
        this.#callbacks.onStatus("reload-required", "This room's revisions changed. Reload before sending another intent.");
        this.#callbacks.onReloadRequired(message.code);
        this.#manualClose = true;
        this.#socket?.close(4008, "Reload required");
        return;
      case "emote":
        this.#callbacks.onEvents([{ sequence: 0, tick: 0, kind: `emote_${message.emote}`, playerId: message.playerId }]);
        return;
      case "roster":
        this.#callbacks.onRoster(message.players);
        return;
      case "pong":
        return;
    }
  }

  private publish(_update: PresentationStoreUpdate, events: readonly WireRunEvent[] = []): void {
    const presentation = this.#store.current(this.#pendingMovement);
    if (presentation.readModel.outcome?.kind === "collapsed") {
      this.#runStarted = false;
      this.stopHeartbeat();
    } else if (
      this.#runStarted &&
      (presentation.readModel.hud?.phase === "active" ||
        presentation.readModel.hud?.phase === "endless" ||
        presentation.readModel.hud?.phase === "festival")
    ) {
      this.startHeartbeat();
    } else {
      this.stopHeartbeat();
    }
    this.#callbacks.onPresentation({ snapshot: presentation.snapshot, readModel: presentation.readModel });
    if (events.length > 0) {
      const unseen = events.filter((event) => {
        if (event.sequence <= 0) return true;
        if (event.sequence <= this.#lastDeliveredEventSequence) return false;
        this.#lastDeliveredEventSequence = event.sequence;
        return true;
      });
      if (unseen.length > 0) {
        this.#callbacks.onEvents(unseen);
      }
    }
  }

  private sendInput(moveX: -1 | 0 | 1, moveY: -1 | 0 | 1, magnitudeBps: number): boolean {
    if (!this.readyForInput()) {
      return false;
    }
    const clientSeq = this.nextSequence();
    this.#pendingMovement.push({ clientSeq, moveX, moveY, magnitudeBps });
    const sent = this.send({ kind: "input", clientSeq, moveX, moveY, ...(magnitudeBps >= 10_000 ? {} : { magnitudeBps }) });
    if (!sent) {
      this.#pendingMovement = this.#pendingMovement.filter((input) => input.clientSeq !== clientSeq);
    } else if (this.#store.snapshot !== undefined) {
      this.publish(this.#store.current(this.#pendingMovement));
    }
    return sent;
  }

  private ack(serverSeq: number, snapshotSeq: number): void {
    if (this.readyForTraffic()) {
      this.send({ kind: "ack", serverSeq, snapshotSeq });
    }
  }

  private send(message: ClientTransportMessage): boolean {
    const socket = this.#socket;
    if (socket === undefined || socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    try {
      socket.send(encodeClientMessage(message));
      return true;
    } catch {
      return false;
    }
  }

  private readyForTraffic(): boolean {
    return this.#helloAccepted && this.#socket?.readyState === WebSocket.OPEN;
  }

  private readyForInput(): boolean {
    return this.#runStarted && this.readyForTraffic();
  }

  private nextSequence(): number {
    const next = this.#nextClientSeq;
    this.#nextClientSeq += 1;
    return next;
  }

  private discardAcknowledged(clientSeq: number | undefined): void {
    if (clientSeq === undefined) {
      return;
    }
    this.#pendingMovement = this.#pendingMovement.filter((input) => input.clientSeq > clientSeq);
  }

  private startHeartbeat(): void {
    if (this.#heartbeat !== undefined) {
      return;
    }
    this.#heartbeat = window.setInterval(() => {
      if (this.readyForTraffic()) {
        if (!this.#runStarted) {
          return;
        }
        this.#heartbeatNonce += 1;
        this.send({ kind: "ping", nonce: this.#heartbeatNonce });
      }
    }, 1000);
  }

  private stopHeartbeat(): void {
    if (this.#heartbeat !== undefined) {
      window.clearInterval(this.#heartbeat);
      this.#heartbeat = undefined;
    }
  }

  private scheduleReconnect(): void {
    if (this.#retryTimer !== undefined || this.#roomCode === undefined || this.#resumeKey === undefined || this.#connectOptions === undefined) {
      return;
    }
    const delay = Math.min(8_000, 500 * 2 ** this.#retryAttempt);
    this.#retryAttempt += 1;
    this.#retryTimer = window.setTimeout(() => {
      this.#retryTimer = undefined;
      this.resume();
    }, delay);
  }

  private snapshotMatchesRoom(snapshot: import("@plantboy/protocol").CanonicalSnapshotWire, contentRevision = this.#expectedContentRevision, tuningRevision = this.#expectedTuningRevision): boolean {
    return snapshot.contentRevision === contentRevision && snapshot.tuningRevision === tuningRevision;
  }

  private requireReload(message: string): void {
    this.#callbacks.onStatus("reload-required", message);
    this.#callbacks.onReloadRequired("revision_mismatch");
    this.#manualClose = true;
    this.#socket?.close(4008, "Revision mismatch");
  }
}
