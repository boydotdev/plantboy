import type {
  ClientSequence,
  CommandId,
  PlantContentId,
  PlayerId
} from "./ids.js";

export interface TileCoordinate {
  readonly x: number;
  readonly y: number;
}

export type ContextualVerb =
  | "plant"
  | "water"
  | "tend"
  | "harvest"
  | "uproot"
  | "inspect";

export interface ContextualIntent {
  readonly kind: "contextual_intent";
  readonly commandId: CommandId;
  readonly clientSequence: ClientSequence;
  readonly playerId: PlayerId;
  readonly target: TileCoordinate;
  readonly selectedSeed?: PlantContentId;
}

export type AuthorityCommand = ContextualIntent;
