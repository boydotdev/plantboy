import {
  CURRENT_PROTOCOL_REVISION,
  RUN_STATE_SCHEMA_REVISION,
  SNAPSHOT_SCHEMA_REVISION,
  type AuthorityCommand,
  type AuthorityDispatchResult,
  type ContextualIntent,
  type ContextualVerb,
  type DomainEvent,
  type MinimalRunReadModel,
  type NormalizedSeed,
  type PlayerId,
  type SnapshotEnvelope,
  type Tick,
  clientSequence,
  eventSequence,
  playerId,
  runId,
  snapshotId,
  tick,
  toBigIntWire
} from "@plantboy/contracts";
import {
  FOUNDATION_CONTENT_REVISION,
  FOUNDATION_TUNING_REVISION
} from "@plantboy/content";
import { hashNormalizedSeed } from "./seed.js";

export interface MinimalRunState {
  readonly schemaRevision: typeof RUN_STATE_SCHEMA_REVISION;
  readonly normalizedSeed: NormalizedSeed;
  readonly runId: ReturnType<typeof runId>;
  readonly tick: Tick;
  readonly localPlayerId: PlayerId;
  readonly contentRevision: typeof FOUNDATION_CONTENT_REVISION;
  readonly tuningRevision: typeof FOUNDATION_TUNING_REVISION;
  readonly sharedBloom: bigint;
  readonly vitalityMilli: number;
  readonly acceptedCommandCount: number;
  readonly eventSequence: number;
  readonly lastClientSequence: ReturnType<typeof clientSequence>;
  readonly lastContextualVerb: ContextualVerb;
  readonly lastAcceptedIntent?: ContextualIntent;
}

export interface MinimalRunReduction {
  readonly state: MinimalRunState;
  readonly accepted: boolean;
  readonly events: readonly DomainEvent[];
}

export function createMinimalRunState(seed: NormalizedSeed): MinimalRunState {
  const hash = hashNormalizedSeed(seed).toString(36).padStart(7, "0");

  return {
    schemaRevision: RUN_STATE_SCHEMA_REVISION,
    normalizedSeed: seed,
    runId: runId(`run-${hash}`),
    tick: tick(0),
    localPlayerId: playerId(1),
    contentRevision: FOUNDATION_CONTENT_REVISION,
    tuningRevision: FOUNDATION_TUNING_REVISION,
    sharedBloom: 10n,
    vitalityMilli: 100_000,
    acceptedCommandCount: 0,
    eventSequence: 0,
    lastClientSequence: clientSequence(0),
    lastContextualVerb: "plant"
  };
}

function rejected(
  state: MinimalRunState,
  command: ContextualIntent,
  reason: Extract<DomainEvent, { kind: "intent_rejected" }>["reason"]
): MinimalRunReduction {
  return {
    state,
    accepted: false,
    events: [
      {
        kind: "intent_rejected",
        commandId: command.commandId,
        reason
      }
    ]
  };
}

/**
 * The foundation reducer intentionally accepts one real contextual plant intent without
 * inventing the full plant/economy system. Later systems extend this function's state and
 * event contract rather than routing around authority.
 */
export function reduceMinimalRun(
  state: MinimalRunState,
  command: AuthorityCommand
): MinimalRunReduction {
  if (command.playerId !== state.localPlayerId) {
    return rejected(state, command, "unknown_player");
  }

  if (command.clientSequence <= state.lastClientSequence) {
    return rejected(state, command, "out_of_order");
  }

  if (command.target.x !== 0 || command.target.y !== 0) {
    return rejected(state, command, "invalid_target");
  }

  if (command.selectedSeed === undefined) {
    return rejected(state, command, "missing_seed");
  }

  const nextEventSequence = state.eventSequence + 1;
  const event: DomainEvent = {
    kind: "contextual_intent_accepted",
    sequence: eventSequence(nextEventSequence),
    tick: state.tick,
    commandId: command.commandId,
    playerId: command.playerId,
    verb: "plant",
    target: command.target,
    selectedSeed: command.selectedSeed
  };

  return {
    accepted: true,
    events: [event],
    state: {
      ...state,
      acceptedCommandCount: state.acceptedCommandCount + 1,
      eventSequence: nextEventSequence,
      lastClientSequence: command.clientSequence,
      lastContextualVerb: "plant",
      lastAcceptedIntent: command
    }
  };
}

export function createMinimalReadModel(state: MinimalRunState): MinimalRunReadModel {
  const lastAcceptedIntent = state.lastAcceptedIntent;

  return {
    kind: "minimal_run",
    runId: state.runId,
    normalizedSeed: state.normalizedSeed,
    tick: state.tick,
    contentRevision: state.contentRevision,
    tuningRevision: state.tuningRevision,
    sharedBloom: toBigIntWire(state.sharedBloom),
    vitalityMilli: state.vitalityMilli,
    contextualVerb: state.lastContextualVerb,
    acceptedCommandCount: state.acceptedCommandCount,
    ...(lastAcceptedIntent === undefined
      ? {}
      : {
          lastAcceptedIntent: {
            commandId: lastAcceptedIntent.commandId,
            verb: "plant" as const,
            target: lastAcceptedIntent.target,
            selectedSeed: lastAcceptedIntent.selectedSeed as NonNullable<
              ContextualIntent["selectedSeed"]
            >
          }
        })
  };
}

export function createMinimalSnapshot(state: MinimalRunState): SnapshotEnvelope<MinimalRunReadModel> {
  return {
    kind: "snapshot",
    protocol: CURRENT_PROTOCOL_REVISION,
    snapshotSchemaRevision: SNAPSHOT_SCHEMA_REVISION,
    snapshotId: snapshotId(state.acceptedCommandCount),
    tick: state.tick,
    state: createMinimalReadModel(state)
  };
}

export function reduceToAuthorityResult(
  state: MinimalRunState,
  command: AuthorityCommand
): AuthorityDispatchResult & { readonly nextState: MinimalRunState } {
  const reduction = reduceMinimalRun(state, command);

  return {
    accepted: reduction.accepted,
    command,
    events: reduction.events,
    snapshot: createMinimalSnapshot(reduction.state),
    nextState: reduction.state
  };
}
