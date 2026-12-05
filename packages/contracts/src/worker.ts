import type { CreateRunRequest } from "./authority.js";
import type { AuthorityCommand } from "./commands.js";
import type { AuthorityDispatchResult, SnapshotEnvelope } from "./protocol.js";

export type SoloWorkerRequest =
  | {
      readonly kind: "create_run";
      readonly request: CreateRunRequest;
    }
  | {
      readonly kind: "dispatch";
      readonly command: AuthorityCommand;
    }
  | {
      readonly kind: "snapshot";
    };

export type SoloWorkerResponse =
  | {
      readonly kind: "initialized";
      readonly snapshot: SnapshotEnvelope;
    }
  | {
      readonly kind: "dispatched";
      readonly result: AuthorityDispatchResult;
    }
  | {
      readonly kind: "snapshot";
      readonly snapshot: SnapshotEnvelope;
    }
  | {
      readonly kind: "error";
      readonly message: string;
    };
