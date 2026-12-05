declare const brand: unique symbol;

export type Branded<Value, Name extends string> = Value & {
  readonly [brand]: Name;
};

export type RunId = Branded<string, "RunId">;
export type RoomId = Branded<string, "RoomId">;
export type PlayerId = Branded<number, "PlayerId">;
export type EntityId = Branded<number, "EntityId">;
export type CommandId = Branded<string, "CommandId">;
export type ClientSequence = Branded<number, "ClientSequence">;
export type EventSequence = Branded<number, "EventSequence">;
export type SnapshotId = Branded<number, "SnapshotId">;
export type Tick = Branded<number, "Tick">;
export type NormalizedSeed = Branded<string, "NormalizedSeed">;
export type ContentId<Kind extends string = string> = Branded<string, `ContentId:${Kind}`>;
export type PlantContentId = ContentId<"plant">;
export type CardContentId = ContentId<"card">;
export type DeviceContentId = ContentId<"device">;
export type BiomeContentId = ContentId<"biome">;
export type HazardContentId = ContentId<"hazard">;
export type AssetFrameId = Branded<string, "AssetFrameId">;
export type ContentRevision = Branded<string, "ContentRevision">;
export type TuningRevision = Branded<string, "TuningRevision">;
export type AssetVersion = Branded<string, "AssetVersion">;

const opaqueIdPattern = /^[a-z][a-z0-9-]*$/u;
const contentIdPattern = /^[a-z][a-z0-9_]*$/u;
const revisionPattern = /^[a-z0-9][a-z0-9._-]*$/u;

function opaqueId<Value extends string, Name extends string>(
  value: Value,
  label: string
): Branded<Value, Name> {
  if (!opaqueIdPattern.test(value)) {
    throw new TypeError(`${label} must be lowercase kebab-case`);
  }
  return value as Branded<Value, Name>;
}

function sequence<Name extends string>(value: number, label: string): Branded<number, Name> {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new TypeError(`${label} must be a non-negative safe integer`);
  }
  return value as Branded<number, Name>;
}

function revision<Name extends string>(value: string, label: string): Branded<string, Name> {
  if (!revisionPattern.test(value)) {
    throw new TypeError(`${label} must be a lowercase revision token`);
  }
  return value as Branded<string, Name>;
}

export function runId(value: string): RunId {
  return opaqueId<string, "RunId">(value, "Run ID");
}

export function roomId(value: string): RoomId {
  return opaqueId<string, "RoomId">(value, "Room ID");
}

export function commandId(value: string): CommandId {
  return opaqueId<string, "CommandId">(value, "Command ID");
}

export function playerId(value: number): PlayerId {
  return sequence<"PlayerId">(value, "Player ID");
}

export function entityId(value: number): EntityId {
  return sequence<"EntityId">(value, "Entity ID");
}

export function clientSequence(value: number): ClientSequence {
  return sequence<"ClientSequence">(value, "Client sequence");
}

export function eventSequence(value: number): EventSequence {
  return sequence<"EventSequence">(value, "Event sequence");
}

export function snapshotId(value: number): SnapshotId {
  return sequence<"SnapshotId">(value, "Snapshot ID");
}

export function tick(value: number): Tick {
  return sequence<"Tick">(value, "Tick");
}

export function normalizedSeed(value: string): NormalizedSeed {
  if (!/^[a-z]+(?: [a-z]+){4}$/u.test(value)) {
    throw new TypeError("Normalized seed must contain five lowercase ASCII words");
  }
  return value as NormalizedSeed;
}

export function contentId(value: string): ContentId {
  if (!contentIdPattern.test(value)) {
    throw new TypeError("Content ID must be lowercase snake_case");
  }
  return value as ContentId;
}

export function plantContentId(value: string): PlantContentId {
  return contentId(value) as ContentId<"plant">;
}

export function cardContentId(value: string): CardContentId {
  return contentId(value) as ContentId<"card">;
}

export function deviceContentId(value: string): DeviceContentId {
  return contentId(value) as ContentId<"device">;
}

export function biomeContentId(value: string): BiomeContentId {
  return contentId(value) as ContentId<"biome">;
}

export function hazardContentId(value: string): HazardContentId {
  return contentId(value) as ContentId<"hazard">;
}

export function assetFrameId(value: string): AssetFrameId {
  if (!contentIdPattern.test(value)) {
    throw new TypeError("Asset frame ID must be lowercase snake_case");
  }
  return value as AssetFrameId;
}

export function contentRevision(value: string): ContentRevision {
  return revision<"ContentRevision">(value, "Content revision");
}

export function tuningRevision(value: string): TuningRevision {
  return revision<"TuningRevision">(value, "Tuning revision");
}

export function assetVersion(value: string): AssetVersion {
  return revision<"AssetVersion">(value, "Asset version");
}
