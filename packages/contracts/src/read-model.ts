import type { ContextualVerb, TileCoordinate } from "./commands.js";
import type {
  CommandId,
  ContentRevision,
  NormalizedSeed,
  PlantContentId,
  RunId,
  Tick,
  TuningRevision
} from "./ids.js";
import type { BigIntWire } from "./wire.js";

export interface AcceptedContextualIntentReadModel {
  readonly commandId: CommandId;
  readonly verb: ContextualVerb;
  readonly target: TileCoordinate;
  readonly selectedSeed: PlantContentId;
}

export interface MinimalRunReadModel {
  readonly kind: "minimal_run";
  readonly runId: RunId;
  readonly normalizedSeed: NormalizedSeed;
  readonly tick: Tick;
  readonly contentRevision: ContentRevision;
  readonly tuningRevision: TuningRevision;
  readonly sharedBloom: BigIntWire;
  readonly vitalityMilli: number;
  readonly contextualVerb: ContextualVerb;
  readonly acceptedCommandCount: number;
  readonly lastAcceptedIntent?: AcceptedContextualIntentReadModel;
}

export type RunReadModel = MinimalRunReadModel;
