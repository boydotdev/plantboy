import type { AuthorityCommand } from "./commands.js";
import type { AuthorityDispatchResult, SnapshotEnvelope } from "./protocol.js";

export type AuthorityMode = "solo" | "server";

export interface CreateRunRequest {
  readonly mode: AuthorityMode;
  readonly seed: string;
}

export interface AuthorityHost {
  readonly mode: AuthorityMode;
  initialize(request: CreateRunRequest): SnapshotEnvelope;
  dispatch(command: AuthorityCommand): AuthorityDispatchResult;
  snapshot(): SnapshotEnvelope;
}
