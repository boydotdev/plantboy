import type { AuthorityCommand } from "./commands.js";
import type { DomainEvent } from "./events.js";
import type { SnapshotId, Tick } from "./ids.js";
import type { ProtocolRevision } from "./revisions.js";
import type { RunReadModel } from "./read-model.js";

export interface SnapshotEnvelope<ReadModel extends RunReadModel = RunReadModel> {
  readonly kind: "snapshot";
  readonly protocol: ProtocolRevision;
  readonly snapshotSchemaRevision: number;
  readonly snapshotId: SnapshotId;
  readonly tick: Tick;
  readonly state: ReadModel;
}

export interface DeltaEnvelope {
  readonly kind: "delta";
  readonly protocol: ProtocolRevision;
  readonly baseSnapshotId: SnapshotId;
  readonly snapshotId: SnapshotId;
  readonly tick: Tick;
  readonly events: readonly DomainEvent[];
}

export interface AuthorityDispatchResult {
  readonly accepted: boolean;
  readonly command: AuthorityCommand;
  readonly events: readonly DomainEvent[];
  readonly snapshot: SnapshotEnvelope;
}
