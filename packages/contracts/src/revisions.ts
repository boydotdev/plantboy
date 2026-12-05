export const TICK_RATE_HZ = 20 as const;
export const TICK_MS = 50 as const;
export const PROTOCOL_MAJOR = 1 as const;
/** Protocol v1.5 adds the optional analog movement magnitude to the input message. */
export const PROTOCOL_MINOR = 5 as const;
/** Snapshot v5 adds analog move magnitude, channel-cancel grace, and queued contextual player state. */
export const SNAPSHOT_SCHEMA_REVISION = 5 as const;
/** Run-state v6 is intentionally non-migrating so durable state cannot silently change action semantics. */
export const RUN_STATE_SCHEMA_REVISION = 6 as const;
export const CONTENT_MANIFEST_SCHEMA_REVISION = 1 as const;
export const ASSET_MANIFEST_SCHEMA_REVISION = 1 as const;
export const PROFILE_SCHEMA_REVISION = 2 as const;

export interface ProtocolRevision {
  readonly major: typeof PROTOCOL_MAJOR;
  readonly minor: typeof PROTOCOL_MINOR;
}

export const CURRENT_PROTOCOL_REVISION: ProtocolRevision = {
  major: PROTOCOL_MAJOR,
  minor: PROTOCOL_MINOR
};
