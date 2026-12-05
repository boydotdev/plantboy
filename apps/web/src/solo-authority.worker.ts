import { createRunAuthority, type DeterministicAuthorityHost, type TelemetryEvent } from "@plantboy/sim";
import type { SoloWorkerRequest, SoloWorkerResponse } from "./solo-wire.js";

type WorkerScope = {
  addEventListener(type: "message", listener: (event: MessageEvent<SoloWorkerRequest>) => void): void;
  postMessage(message: SoloWorkerResponse): void;
};

const workerScope = self as unknown as WorkerScope;
let authority: DeterministicAuthorityHost | undefined;
let paused = false;
// ReturnType keeps this portable now that the vitest test file pulls Node's timer types
// into this project's type program (browser number vs Node Timeout).
let timer: ReturnType<typeof setInterval> | undefined;
let ticksSinceCheckpoint = 0;
let ticksSinceSnapshot = 0;
let fallbackRunOrdinal = 0;
let lastTickAt = 0;
let pendingTelemetry: TelemetryEvent[] = [];
const SOLO_TICK_MS = 50;
const MAX_CATCH_UP_TICKS = 4;

/** A local opaque identifier is metadata only; simulation randomness remains seed-stream based. */
function createSoloRunId(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `run-${globalThis.crypto.randomUUID().toLowerCase()}`;
  }
  fallbackRunOrdinal += 1;
  return `run-${Date.now().toString(36)}-${fallbackRunOrdinal.toString(36)}`;
}

function publish(message: SoloWorkerResponse): void {
  workerScope.postMessage(message);
}

function requireAuthority(): DeterministicAuthorityHost {
  if (authority === undefined) {
    throw new Error("A solo run must be initialized before it can receive intents.");
  }
  return authority;
}

function stopTimer(): void {
  if (timer !== undefined) {
    globalThis.clearInterval(timer);
    timer = undefined;
  }
}

function checkpoint(requestId?: number): void {
  publish({ kind: "checkpoint", checkpoint: requireAuthority().checkpoint(), ...(requestId === undefined ? {} : { requestId }) });
  ticksSinceCheckpoint = 0;
}

function tickOnce(forceSnapshot = false): void {
  const host = requireAuthority();
  const result = host.tick(1);
  pendingTelemetry.push(...result.telemetry);
  if (pendingTelemetry.length > 512) {
    pendingTelemetry.splice(0, pendingTelemetry.length - 512);
  }
  ticksSinceCheckpoint += 1;
  ticksSinceSnapshot += 1;
  const collapsed = result.state.shared.phase === "collapsed";
  // Solo publishes a snapshot every tick: this worker serves exactly one local client, and a
  // 2-tick cadence quantized input feedback to 100ms on top of the presentation buffer.
  const shouldSnapshot = forceSnapshot || collapsed || result.events.length > 0 || ticksSinceSnapshot >= 1;
  const shouldCheckpoint = !collapsed && ticksSinceCheckpoint >= 20;
  if (!shouldSnapshot && !shouldCheckpoint) {
    return;
  }
  const snapshot = shouldSnapshot ? host.snapshot() : undefined;
  const saved = shouldCheckpoint ? host.checkpoint() : undefined;
  if (shouldCheckpoint) {
    ticksSinceCheckpoint = 0;
  }
  if (shouldSnapshot) {
    ticksSinceSnapshot = 0;
    const telemetry = pendingTelemetry;
    pendingTelemetry = [];
    publish({ kind: "update", snapshot: snapshot as NonNullable<typeof snapshot>, events: result.events, telemetry, ...(saved === undefined ? {} : { checkpoint: saved }) });
  } else if (saved !== undefined) {
    publish({ kind: "checkpoint", checkpoint: saved });
  }
  if (collapsed) {
    stopTimer();
  }
}

function startTimer(): void {
  stopTimer();
  lastTickAt = globalThis.performance?.now() ?? Date.now();
  timer = globalThis.setInterval(() => {
    if (!paused && authority !== undefined) {
      try {
        const now = globalThis.performance?.now() ?? Date.now();
        const due = Math.min(MAX_CATCH_UP_TICKS, Math.floor(Math.max(0, now - lastTickAt) / SOLO_TICK_MS));
        if (due < 1) {
          return;
        }
        lastTickAt += due * SOLO_TICK_MS;
        for (let index = 0; index < due && authority !== undefined && !paused; index += 1) {
          tickOnce();
        }
      } catch (error) {
        publish({ kind: "error", message: error instanceof Error ? error.message : "Solo authority tick failed." });
        stopTimer();
      }
    }
  }, 50);
}

workerScope.addEventListener("message", (event) => {
  try {
    switch (event.data.kind) {
      case "create": {
        stopTimer();
        authority = createRunAuthority("solo");
        paused = false;
        ticksSinceCheckpoint = 0;
        ticksSinceSnapshot = 0;
        pendingTelemetry = [];
        const snapshot = event.data.checkpoint === undefined
          ? authority.initialize({
            mode: "solo",
            seed: event.data.seed,
            runId: createSoloRunId(),
            ...(event.data.unlockedContentIds === undefined ? {} : { unlockedContentIds: event.data.unlockedContentIds }),
            ...(event.data.seedCategory === undefined ? {} : { seedCategory: event.data.seedCategory }),
            ...(event.data.startingLoadout === undefined ? {} : { startingLoadout: event.data.startingLoadout })
          })
          : authority.restore(event.data.checkpoint);
        const nextClientSeq = authority.currentState().players.find((player) => player.id === 1)?.lastClientSequence ?? 0;
        publish({ kind: "ready", snapshot, checkpoint: authority.checkpoint(), nextClientSeq: nextClientSeq + 1, telemetry: authority.currentState().telemetry });
        if (authority.currentState().shared.phase !== "collapsed") {
          startTimer();
        }
        return;
      }
      case "command": {
        const host = requireAuthority();
        const submission = host.submit(event.data.command);
        if (!submission.accepted) {
          publish({ kind: "command", submission, events: [] });
          return;
        }
        // Submission queues an intent for its scheduled deterministic tick. It must never advance
        // the simulation clock early, or manufacture a full snapshot per input. The fixed tick
        // cadence publishes the applied result, which keeps a held key from starving the worker.
        publish({ kind: "command", submission, events: [] });
        return;
      }
      case "pause":
        paused = event.data.paused;
        if (paused) {
          checkpoint();
        } else {
          lastTickAt = globalThis.performance?.now() ?? Date.now();
        }
        return;
      case "checkpoint":
        checkpoint(event.data.requestId);
        return;
      case "stop":
        stopTimer();
        authority = undefined;
        pendingTelemetry = [];
        return;
    }
  } catch (error) {
    publish({ kind: "error", message: error instanceof Error ? error.message : "Unknown solo authority error." });
  }
});
