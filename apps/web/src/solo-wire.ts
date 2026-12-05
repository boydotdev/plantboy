import type {
  CanonicalRunSnapshot,
  CommandSubmission,
  RunCheckpoint,
  RunCommand,
  RunEvent,
  TelemetryEvent
} from "@plantboy/sim";

type WithoutAuthorityEnvelope<Command> = Command extends unknown
  ? Omit<Command, "commandId" | "clientSequence" | "playerId">
  : never;

export type SoloRunCommand = WithoutAuthorityEnvelope<RunCommand>;

export type SoloWorkerRequest =
  | {
      readonly kind: "create";
      readonly seed: string;
      readonly checkpoint?: RunCheckpoint;
      readonly unlockedContentIds?: readonly string[];
      readonly seedCategory?: "first" | "random" | "daily";
      readonly startingLoadout?: "sproutling" | "radish" | "puffbean" | "rich_kid";
    }
  | { readonly kind: "command"; readonly command: RunCommand }
  | { readonly kind: "pause"; readonly paused: boolean }
  | { readonly kind: "checkpoint"; readonly requestId?: number }
  | { readonly kind: "stop" };

export type SoloWorkerResponse =
  | { readonly kind: "ready"; readonly snapshot: CanonicalRunSnapshot; readonly checkpoint: RunCheckpoint; readonly nextClientSeq: number; readonly telemetry: readonly TelemetryEvent[] }
  | { readonly kind: "update"; readonly snapshot: CanonicalRunSnapshot; readonly events: readonly RunEvent[]; readonly telemetry: readonly TelemetryEvent[]; readonly checkpoint?: RunCheckpoint }
  | { readonly kind: "command"; readonly submission: CommandSubmission; readonly snapshot?: CanonicalRunSnapshot; readonly events: readonly RunEvent[]; readonly telemetry?: readonly TelemetryEvent[]; readonly checkpoint?: RunCheckpoint }
  | { readonly kind: "checkpoint"; readonly checkpoint: RunCheckpoint; readonly requestId?: number }
  | { readonly kind: "error"; readonly message: string };
