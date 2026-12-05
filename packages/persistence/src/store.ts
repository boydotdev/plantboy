import type { SnapshotEnvelope } from "@plantboy/contracts";

/** The browser checkpoint seam shared with the later server-side adapter. */
export interface SnapshotStore<Snapshot = SnapshotEnvelope> {
  load(): Promise<Snapshot | undefined>;
  save(snapshot: Snapshot): Promise<void>;
  clear(): Promise<void>;
}
