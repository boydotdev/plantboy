import type { PlantContentId, TileCoordinate } from "@plantboy/contracts";
import { quantizeMoveVector } from "@plantboy/ui";
import type {
  CanonicalRunSnapshot,
  RunCheckpoint,
  RunEvent,
  TelemetryEvent
} from "@plantboy/sim";
import type { SoloRunCommand, SoloWorkerResponse } from "./solo-wire.js";

export type SnapshotListener = (snapshot: CanonicalRunSnapshot, events?: readonly RunEvent[]) => void;
export type StatusListener = (status: "idle" | "starting" | "ready" | "paused" | "error", message?: string) => void;
export type EventListener = (events: readonly RunEvent[]) => void;
export type CheckpointListener = (checkpoint: RunCheckpoint) => void;
export type TelemetryListener = (events: readonly TelemetryEvent[]) => void;

export interface SoloRunStartOptions {
  readonly unlockedContentIds?: readonly string[];
  readonly seedCategory?: "first" | "random" | "daily";
  readonly startingLoadout?: "sproutling" | "radish" | "puffbean" | "rich_kid";
}

export class SoloClient {
  #worker: Worker | undefined;
  #sequence = 0;
  /** Last vector actually sent to the worker authority. */
  #lastMove: { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1; readonly magnitudeBps: number } = { x: 0, y: 0, magnitudeBps: 10_000 };
  /** Latest keyboard/touch intent, collapsed to at most one worker post per animation frame. */
  #queuedMove: { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1; readonly magnitudeBps: number } | undefined;
  #moveFrame: number | undefined;
  readonly #onSnapshot: SnapshotListener;
  readonly #onStatus: StatusListener;
  readonly #onEvents: EventListener | undefined;
  readonly #onCheckpoint: CheckpointListener | undefined;
  readonly #onTelemetry: TelemetryListener | undefined;
  #checkpointRequest = 0;
  readonly #checkpointResolvers = new Map<number, (checkpoint: RunCheckpoint | undefined) => void>();

  constructor(onSnapshot: SnapshotListener, onStatus: StatusListener, onEvents?: EventListener, onCheckpoint?: CheckpointListener, onTelemetry?: TelemetryListener) {
    this.#onSnapshot = onSnapshot;
    this.#onStatus = onStatus;
    this.#onEvents = onEvents;
    this.#onCheckpoint = onCheckpoint;
    this.#onTelemetry = onTelemetry;
  }

  start(seed: string, checkpoint?: RunCheckpoint, options: SoloRunStartOptions = {}): void {
    this.stop();
    this.#sequence = 0;
    this.#lastMove = { x: 0, y: 0, magnitudeBps: 10_000 };
    this.#queuedMove = undefined;
    this.#onStatus("starting");
    const worker = new Worker(new URL("./solo-authority.worker.ts", import.meta.url), { type: "module" });
    this.#worker = worker;
    worker.addEventListener("message", (event: MessageEvent<SoloWorkerResponse>) => {
      if (this.#worker === worker) {
        this.handleResponse(event.data);
      }
    });
    worker.addEventListener("error", () => {
      if (this.#worker === worker) {
        this.#onStatus("error", "The local garden authority stopped unexpectedly.");
      }
    });
    worker.postMessage({
      kind: "create",
      seed,
      ...(checkpoint === undefined ? {} : { checkpoint }),
      ...(options.unlockedContentIds === undefined ? {} : { unlockedContentIds: options.unlockedContentIds }),
      ...(options.seedCategory === undefined ? {} : { seedCategory: options.seedCategory }),
      ...(options.startingLoadout === undefined ? {} : { startingLoadout: options.startingLoadout })
    });
  }

  move(vector: { readonly x: number; readonly y: number }): void {
    this.#queuedMove = quantizeMoveVector(vector);
    // Leading edge: the first intent change in a frame posts immediately, so a fresh
    // keypress never waits out an animation frame before the authority can queue it.
    // Later changes inside the same frame coalesce into one trailing post.
    if (this.#moveFrame === undefined) {
      this.#flushQueuedMove();
    }
  }

  #flushQueuedMove(): void {
    const queued = this.#queuedMove;
    this.#queuedMove = undefined;
    if (queued === undefined || (queued.x === this.#lastMove.x && queued.y === this.#lastMove.y && queued.magnitudeBps === this.#lastMove.magnitudeBps)) {
      return;
    }
    this.#lastMove = queued;
    this.dispatch({ kind: "move", moveX: queued.x, moveY: queued.y, ...(queued.magnitudeBps >= 10_000 ? {} : { magnitudeBps: queued.magnitudeBps }) });
    this.#moveFrame = window.requestAnimationFrame(() => {
      this.#moveFrame = undefined;
      this.#flushQueuedMove();
    });
  }

  contextual(target: TileCoordinate, selectedSeed: string): void {
    this.dispatch({ kind: "contextual", target, selectedSeed: selectedSeed as PlantContentId } as SoloRunCommand);
  }

  command(command: SoloRunCommand): void {
    this.dispatch(command);
  }

  setPaused(paused: boolean): void {
    this.#worker?.postMessage({ kind: "pause", paused });
    this.#onStatus(paused ? "paused" : "ready", paused ? "Solo authority and its tick clock are paused." : "Solo authority resumed.");
  }

  requestCheckpoint(): Promise<RunCheckpoint | undefined> {
    const worker = this.#worker;
    if (worker === undefined) {
      return Promise.resolve(undefined);
    }
    this.#checkpointRequest += 1;
    const requestId = this.#checkpointRequest;
    return new Promise((resolve) => {
      this.#checkpointResolvers.set(requestId, resolve);
      worker.postMessage({ kind: "checkpoint", requestId });
    });
  }

  stop(): void {
    if (this.#moveFrame !== undefined) {
      window.cancelAnimationFrame(this.#moveFrame);
      this.#moveFrame = undefined;
    }
    this.#queuedMove = undefined;
    for (const resolve of this.#checkpointResolvers.values()) {
      resolve(undefined);
    }
    this.#checkpointResolvers.clear();
    this.#worker?.postMessage({ kind: "stop" });
    this.#worker?.terminate();
    this.#worker = undefined;
  }

  private dispatch(command: SoloRunCommand): void {
    this.#sequence += 1;
    const complete = {
      ...command,
      commandId: `solo-${this.#sequence.toString(36)}`,
      clientSequence: this.#sequence,
      playerId: 1
    } as import("@plantboy/sim").RunCommand;
    this.#worker?.postMessage({ kind: "command", command: complete });
  }

  private handleResponse(response: SoloWorkerResponse): void {
    switch (response.kind) {
      case "ready":
        this.#sequence = response.nextClientSeq - 1;
        this.#onCheckpoint?.(response.checkpoint);
        this.#onSnapshot(response.snapshot, []);
        this.#onTelemetry?.(response.telemetry);
        this.#onStatus("ready");
        return;
      case "update":
        this.#onSnapshot(response.snapshot, response.events);
        this.#onEvents?.(response.events);
        this.#onTelemetry?.(response.telemetry);
        if (response.checkpoint !== undefined) {
          this.#onCheckpoint?.(response.checkpoint);
        }
        return;
      case "command":
        if (response.snapshot !== undefined) {
          this.#onSnapshot(response.snapshot);
        }
        this.#onEvents?.(response.events);
        if (response.telemetry !== undefined) {
          this.#onTelemetry?.(response.telemetry);
        }
        if (response.checkpoint !== undefined) {
          this.#onCheckpoint?.(response.checkpoint);
        }
        if (!response.submission.accepted) {
          const action = response.submission.command.kind.replaceAll("_", " ");
          const reason = (response.submission.reason ?? "invalid_state").replaceAll("_", " ");
          this.#onStatus("ready", `${action} was rejected: ${reason}.`);
        }
        return;
      case "checkpoint":
        this.#onCheckpoint?.(response.checkpoint);
        if (response.requestId !== undefined) {
          const resolve = this.#checkpointResolvers.get(response.requestId);
          this.#checkpointResolvers.delete(response.requestId);
          resolve?.(response.checkpoint);
        }
        return;
      case "error":
        this.#onStatus("error", response.message);
        return;
    }
  }
}
