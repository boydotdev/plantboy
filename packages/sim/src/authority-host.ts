import {
  CURRENT_PROTOCOL_REVISION,
  RUN_STATE_SCHEMA_REVISION,
  SNAPSHOT_SCHEMA_REVISION,
  type AuthorityCommand,
  type AuthorityDispatchResult,
  type AuthorityHost,
  type AuthorityMode,
  type CreateRunRequest,
  type DomainEvent,
  type MinimalRunReadModel,
  type SnapshotEnvelope,
  eventSequence,
  runId,
  snapshotId,
  tick,
  toBigIntWire
} from "@plantboy/contracts";
import { CONTENT_REVISION, TUNING_REVISION } from "@plantboy/content";
import {
  createDeterministicRun,
  stepRun,
  submitRunCommand
} from "./kernel.js";
import type {
  CommandSubmission,
  CreateRunOptions,
  RunCommand,
  RunPlayerConfig,
  RunState,
  TickResult
} from "./model.js";
import {
  createCanonicalSnapshot,
  createRunCheckpoint,
  restoreRunCheckpoint,
  type CanonicalRunSnapshot,
  type RunCheckpoint
} from "./snapshot.js";
import { hashNormalizedSeed } from "./seed.js";
import { createLateJoinCatchUpOffers } from "./draft.js";
import { addLatePlayer } from "./state.js";

export interface DeterministicAuthorityHost {
  readonly mode: AuthorityMode;
  initialize(options: CreateRunOptions): CanonicalRunSnapshot;
  submit(command: RunCommand): CommandSubmission;
  tick(ticks?: number): TickResult;
  snapshot(): CanonicalRunSnapshot;
  checkpoint(): RunCheckpoint;
  restore(checkpoint: RunCheckpoint): CanonicalRunSnapshot;
  joinLatePlayer(player: RunPlayerConfig): readonly (readonly string[])[];
  currentState(): RunState;
}

/**
 * The kernel never schedules itself. A solo Worker or server room owns the clock and invokes
 * this neutral host with exactly the same run commands and fixed tick count.
 */
export class FixedStepAuthorityHost implements DeterministicAuthorityHost {
  readonly mode: AuthorityMode;
  #state: RunState | undefined;
  #snapshotSequence = 0;

  constructor(mode: AuthorityMode) {
    this.mode = mode;
  }

  initialize(options: CreateRunOptions): CanonicalRunSnapshot {
    if (options.mode !== this.mode) {
      throw new TypeError(`Authority mode ${this.mode} cannot initialize ${options.mode}`);
    }
    this.#state = createDeterministicRun(options);
    this.#snapshotSequence = 0;
    return this.nextSnapshot();
  }

  submit(command: RunCommand): CommandSubmission {
    return submitRunCommand(this.requireState(), command);
  }

  tick(ticks = 1): TickResult {
    return stepRun(this.requireState(), ticks);
  }

  snapshot(): CanonicalRunSnapshot {
    return this.nextSnapshot();
  }

  checkpoint(): RunCheckpoint {
    return createRunCheckpoint(this.requireState(), this.#snapshotSequence);
  }

  restore(checkpoint: RunCheckpoint): CanonicalRunSnapshot {
    const state = restoreRunCheckpoint(checkpoint, {
      schemaRevision: RUN_STATE_SCHEMA_REVISION,
      contentRevision: CONTENT_REVISION,
      tuningRevision: TUNING_REVISION
    });
    if (state.mode !== this.mode) {
      throw new TypeError(`Checkpoint mode ${state.mode} cannot restore into ${this.mode} authority`);
    }
    this.#state = state;
    this.#snapshotSequence = checkpoint.snapshot.snapshotSequence;
    return this.nextSnapshot();
  }

  joinLatePlayer(player: RunPlayerConfig): readonly (readonly string[])[] {
    const state = this.requireState();
    const joined = addLatePlayer(state, player);
    if (joined === undefined) {
      throw new RangeError("Late join is not available for this run");
    }
    return createLateJoinCatchUpOffers(state, joined);
  }

  currentState(): RunState {
    return this.requireState();
  }

  private requireState(): RunState {
    if (this.#state === undefined) {
      throw new Error("Authority host has not been initialized");
    }
    return this.#state;
  }

  private nextSnapshot(): CanonicalRunSnapshot {
    this.#snapshotSequence += 1;
    return createCanonicalSnapshot(this.requireState(), this.#snapshotSequence);
  }
}

export function createRunAuthority(mode: AuthorityMode): DeterministicAuthorityHost {
  return new FixedStepAuthorityHost(mode);
}

function foundationReadModel(state: RunState): MinimalRunReadModel {
  const hash = hashNormalizedSeed(state.normalizedSeed).toString(36).padStart(7, "0");
  return {
    kind: "minimal_run",
    runId: runId(`run-${hash}`),
    normalizedSeed: state.normalizedSeed,
    tick: tick(state.tick),
    contentRevision: state.contentRevision,
    tuningRevision: state.tuningRevision,
    sharedBloom: toBigIntWire(state.shared.bloom),
    vitalityMilli: state.shared.vitalityMilli,
    contextualVerb: "plant",
    acceptedCommandCount: state.commandSequence
  };
}

function foundationSnapshot(state: RunState): SnapshotEnvelope<MinimalRunReadModel> {
  const snapshot = createCanonicalSnapshot(state);
  return {
    kind: "snapshot",
    protocol: CURRENT_PROTOCOL_REVISION,
    snapshotSchemaRevision: SNAPSHOT_SCHEMA_REVISION,
    snapshotId: snapshotId(snapshot.snapshotSequence),
    tick: tick(snapshot.tick),
    state: foundationReadModel(state)
  };
}

function rejection(command: AuthorityCommand, reason: Extract<DomainEvent, { readonly kind: "intent_rejected" }>["reason"]): AuthorityDispatchResult {
  return {
    accepted: false,
    command,
    events: [{ kind: "intent_rejected", commandId: command.commandId, reason }],
    snapshot: {
      kind: "snapshot",
      protocol: CURRENT_PROTOCOL_REVISION,
      snapshotSchemaRevision: SNAPSHOT_SCHEMA_REVISION,
      snapshotId: snapshotId(0),
      tick: tick(0),
      state: {
        kind: "minimal_run",
        runId: runId("run-pending"),
        normalizedSeed: "alpha bravo charlie delta echo" as MinimalRunReadModel["normalizedSeed"],
        tick: tick(0),
        contentRevision: CONTENT_REVISION,
        tuningRevision: TUNING_REVISION,
        sharedBloom: toBigIntWire(0n),
        vitalityMilli: 0,
        contextualVerb: "inspect",
        acceptedCommandCount: 0
      }
    }
  };
}

/**
 * Compatibility adapter for the thin #1264 Worker/server seam. New server code should consume
 * `createRunAuthority`; the adapter maps the old contextual plant intent onto the full kernel.
 */
export class CompatibilityAuthorityHost implements AuthorityHost {
  readonly mode: AuthorityMode;
  #authority: DeterministicAuthorityHost;

  constructor(mode: AuthorityMode) {
    this.mode = mode;
    this.#authority = createRunAuthority(mode);
  }

  initialize(request: CreateRunRequest): SnapshotEnvelope {
    this.#authority.initialize({ mode: request.mode, seed: request.seed });
    return foundationSnapshot(this.#authority.currentState());
  }

  dispatch(command: AuthorityCommand): AuthorityDispatchResult {
    if (command.selectedSeed === undefined) {
      return rejection(command, "missing_seed");
    }
    const submission = this.#authority.submit({
      kind: "contextual",
      commandId: command.commandId,
      playerId: command.playerId,
      clientSequence: command.clientSequence,
      target: command.target,
      selectedSeed: command.selectedSeed
    });
    if (!submission.accepted) {
      const reason = submission.reason === "out_of_order" ? "out_of_order" : submission.reason === "unknown_player" ? "unknown_player" : "invalid_target";
      return rejection(command, reason);
    }
    // This compatibility adapter has no scheduler of its own. Like the production solo worker
    // and room manager, it admits only a queued intent; its caller must advance fixed time.
    const state = this.#authority.currentState();
    const acceptedEvent: DomainEvent = {
      kind: "contextual_intent_accepted",
      sequence: eventSequence(state.eventSequence),
      tick: tick(state.tick),
      commandId: command.commandId,
      playerId: command.playerId,
      verb: "plant",
      target: command.target,
      selectedSeed: command.selectedSeed
    };
    return {
      accepted: true,
      command,
      events: [acceptedEvent],
      snapshot: foundationSnapshot(state)
    };
  }

  snapshot(): SnapshotEnvelope {
    return foundationSnapshot(this.#authority.currentState());
  }
}

/** Source-compatible name retained for foundation callers while the full host is adopted. */
export class InMemoryAuthorityHost extends CompatibilityAuthorityHost {}

export function createAuthorityHost(mode: AuthorityMode): AuthorityHost {
  return new CompatibilityAuthorityHost(mode);
}
