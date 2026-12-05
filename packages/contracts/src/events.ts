import type { ContextualVerb, TileCoordinate } from "./commands.js";
import type {
  CommandId,
  EventSequence,
  PlantContentId,
  PlayerId,
  Tick
} from "./ids.js";

export interface ContextualIntentAcceptedEvent {
  readonly kind: "contextual_intent_accepted";
  readonly sequence: EventSequence;
  readonly tick: Tick;
  readonly commandId: CommandId;
  readonly playerId: PlayerId;
  readonly verb: ContextualVerb;
  readonly target: TileCoordinate;
  readonly selectedSeed: PlantContentId;
}

export interface IntentRejectedEvent {
  readonly kind: "intent_rejected";
  readonly commandId: CommandId;
  readonly reason: "out_of_order" | "unknown_player" | "invalid_target" | "missing_seed";
}

export type DomainEvent = ContextualIntentAcceptedEvent | IntentRejectedEvent;
