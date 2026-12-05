import type { CanonicalSnapshotWire, StateDeltaPatch, WireRecord, WireValue } from "./codec.js";

const ENTITY_COLLECTIONS = ["players", "plants", "devices", "hazards", "pickups"] as const;

function isRecord(value: WireValue | undefined): value is WireRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asRecord(value: WireValue | undefined): WireRecord {
  return isRecord(value) ? value : {};
}

function asRecords(value: WireValue | undefined): readonly WireRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(isRecord);
}

function stableValue(value: WireValue | undefined): string {
  if (value === undefined) {
    return "undefined";
  }
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableValue).join(",")}]`;
  }
  const record = value as WireRecord;
  return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableValue(record[key])}`).join(",")}}`;
}

function equal(left: WireValue | undefined, right: WireValue | undefined): boolean {
  return stableValue(left) === stableValue(right);
}

function indexedById(values: readonly WireRecord[]): Map<number, WireRecord> {
  const indexed = new Map<number, WireRecord>();
  for (const value of values) {
    const id = value["id"];
    if (typeof id === "number" && Number.isSafeInteger(id) && id >= 0) {
      indexed.set(id, value);
    }
  }
  return indexed;
}

function changedEntities(previous: readonly WireRecord[], next: readonly WireRecord[]): {
  readonly changed: readonly WireRecord[];
  readonly removed: readonly number[];
} {
  const before = indexedById(previous);
  const after = indexedById(next);
  const changed: WireRecord[] = [];
  for (const [id, value] of [...after.entries()].sort(([left], [right]) => left - right)) {
    if (!equal(before.get(id), value)) {
      changed.push(value);
    }
  }
  const removed = [...before.keys()].filter((id) => !after.has(id)).sort((left, right) => left - right);
  return { changed, removed };
}

function mapWithoutTiles(state: WireRecord): WireRecord {
  const map = asRecord(state["map"]);
  const result: Record<string, WireValue> = {};
  for (const key of Object.keys(map).sort()) {
    if (key !== "tiles") {
      const value = map[key];
      if (value !== undefined) {
        result[key] = value;
      }
    }
  }
  return result;
}

/**
 * Entity-array patches are intentionally keyed by stable kernel IDs. A consumer applies scalar
 * replacement first, upserts changed entities/tiles, then removes the listed IDs.
 */
export function diffCanonicalSnapshots(
  previous: CanonicalSnapshotWire,
  next: CanonicalSnapshotWire
): StateDeltaPatch {
  const before = previous.state;
  const after = next.state;
  const scalars: Record<string, WireValue> = {};
  const removedScalars: string[] = [];
  // Events and telemetry are retained/acknowledged on dedicated transport paths. They must never
  // turn every delta into a replacement of the run's complete history.
  const reservedKeys = new Set<string>(["map", "events", "telemetry", ...ENTITY_COLLECTIONS]);
  const scalarKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
  for (const key of [...scalarKeys].sort()) {
    if (reservedKeys.has(key)) {
      continue;
    }
    const previousValue = before[key];
    const nextValue = after[key];
    if (nextValue === undefined) {
      if (previousValue !== undefined) {
        removedScalars.push(key);
      }
    } else if (!equal(previousValue, nextValue)) {
      scalars[key] = nextValue;
    }
  }

  const previousMap = mapWithoutTiles(before);
  const nextMap = mapWithoutTiles(after);
  if (!equal(previousMap, nextMap)) {
    scalars["map"] = nextMap;
  }

  const entities: Record<string, readonly WireRecord[]> = {};
  const removedEntityIds: Record<string, readonly number[]> = {};
  for (const collection of ENTITY_COLLECTIONS) {
    const change = changedEntities(asRecords(before[collection]), asRecords(after[collection]));
    if (change.changed.length > 0) {
      entities[collection] = change.changed;
    }
    if (change.removed.length > 0) {
      removedEntityIds[collection] = change.removed;
    }
  }

  const previousTiles = asRecords(asRecord(before["map"])["tiles"]);
  const nextTiles = asRecords(asRecord(after["map"])["tiles"]);
  const tileChange = changedEntities(previousTiles, nextTiles);
  return {
    scalars,
    removedScalars,
    entities,
    removedEntityIds,
    tiles: tileChange.changed,
    removedTileIds: tileChange.removed
  };
}
