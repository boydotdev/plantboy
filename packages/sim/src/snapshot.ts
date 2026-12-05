import { canonicalJson, sha256Hex } from "@plantboy/content";
import { SNAPSHOT_SCHEMA_REVISION, type ContentRevision, type TuningRevision } from "@plantboy/contracts";
import type { RunState } from "./model.js";
import { REQUIRED_STREAM_LABELS } from "./random.js";

export type CanonicalWireValue = null | boolean | number | string | CanonicalWireArray | CanonicalWireObject;

export interface CanonicalWireArray extends ReadonlyArray<CanonicalWireValue> {}

export interface CanonicalWireObject {
  readonly [key: string]: CanonicalWireValue;
}

export interface CanonicalRunSnapshot {
  readonly kind: "plantboy_snapshot";
  readonly schemaRevision: typeof SNAPSHOT_SCHEMA_REVISION;
  readonly contentRevision: ContentRevision;
  readonly tuningRevision: TuningRevision;
  readonly snapshotSequence: number;
  readonly tick: number;
  readonly gardenTick: number;
  readonly state: CanonicalWireObject;
  readonly checksum: string;
}

export interface RunCheckpoint {
  readonly kind: "plantboy_checkpoint";
  readonly schemaRevision: number;
  readonly contentRevision: ContentRevision;
  readonly tuningRevision: TuningRevision;
  readonly checkpointTick: number;
  readonly snapshot: CanonicalRunSnapshot;
  readonly checksum: string;
}

const BIGINT_FIELD_NAMES = new Set([
  "amount",
  "amber",
  "bloom",
  "bloomHarvested",
  "bloomValue",
  "carryover",
  "cost",
  "grossBloom",
  "grossHarvest",
  "peakBloom",
  "seedCostPaid",
  "totalGrossBloomHarvested",
  "target"
]);

function canonicalWire(value: unknown): CanonicalWireValue {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return value;
  }
  if (typeof value === "bigint") {
    if (value < 0n) {
      throw new RangeError("Plantboy snapshots never serialize negative bigint values");
    }
    return value.toString(10);
  }
  if (Array.isArray(value)) {
    return value.map(canonicalWire);
  }
  if (typeof value === "object") {
    const result: Record<string, CanonicalWireValue> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const member = (value as Record<string, unknown>)[key];
      if (member !== undefined) {
        result[key] = canonicalWire(member);
      }
    }
    return result;
  }
  throw new TypeError("Canonical snapshots cannot contain functions, symbols, or undefined array entries");
}

function snapshotState(state: RunState): CanonicalWireObject {
  // Presentation events and telemetry travel in their own acknowledged streams. Keeping their
  // retained histories in every canonical state caused every delta to grow with the whole run.
  const { events: _events, telemetry: _telemetry, ...durableState } = state;
  const presentation = {
    ...durableState,
    streams: [...state.streams].sort((left, right) => left.label.localeCompare(right.label)),
    map: {
      ...state.map,
      tiles: [...state.map.tiles].sort((left, right) => left.id - right.id),
      expansionGroups: [...state.map.expansionGroups].sort((left, right) => left.id - right.id)
    },
    players: [...state.players].sort((left, right) => left.joinOrdinal - right.joinOrdinal || left.id - right.id),
    plants: [...state.plants].sort((left, right) => left.id - right.id),
    devices: [...state.devices].sort((left, right) => left.id - right.id),
    hazards: [...state.hazards].sort((left, right) => left.id - right.id),
    pickups: [...state.pickups].sort((left, right) => left.id - right.id),
    targetLocks: [...state.targetLocks].sort((left, right) => left.target.y - right.target.y || left.target.x - right.target.x || left.playerId - right.playerId),
    queuedCommands: [...state.queuedCommands].sort((left, right) => left.effectiveTick - right.effectiveTick || left.playerJoinOrdinal - right.playerJoinOrdinal || left.command.clientSequence - right.command.clientSequence || left.acceptedSequence - right.acceptedSequence)
  };
  const wire = canonicalWire(presentation);
  if (typeof wire !== "object" || wire === null || Array.isArray(wire)) {
    throw new Error("Run-state wire serializer returned a non-object root");
  }
  return wire as CanonicalWireObject;
}

function snapshotPayload(snapshot: Omit<CanonicalRunSnapshot, "checksum">): string {
  return canonicalJson(snapshot);
}

export function createCanonicalSnapshot(state: RunState, snapshotSequence = 0): CanonicalRunSnapshot {
  if (!Number.isSafeInteger(snapshotSequence) || snapshotSequence < 0) {
    throw new RangeError("Snapshot sequences must be non-negative safe integers");
  }
  const withoutChecksum = {
    kind: "plantboy_snapshot" as const,
    schemaRevision: SNAPSHOT_SCHEMA_REVISION,
    contentRevision: state.contentRevision,
    tuningRevision: state.tuningRevision,
    snapshotSequence,
    tick: state.tick,
    gardenTick: state.gardenTick,
    state: snapshotState(state)
  };
  return {
    ...withoutChecksum,
    checksum: sha256Hex(snapshotPayload(withoutChecksum))
  };
}

function reviveWire(value: CanonicalWireValue, key?: string): unknown {
  if (typeof value === "string" && key !== undefined && BIGINT_FIELD_NAMES.has(key)) {
    if (!/^(?:0|[1-9][0-9]*)$/u.test(value)) {
      throw new TypeError(`Checkpoint bigint field ${key} is not canonical`);
    }
    return BigInt(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => reviveWire(item));
  }
  if (typeof value === "object" && value !== null) {
    const revived: Record<string, unknown> = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      revived[childKey] = reviveWire(childValue, childKey);
    }
    return revived;
  }
  return value;
}

export function verifyCanonicalSnapshot(snapshot: CanonicalRunSnapshot): boolean {
  const { checksum: _checksum, ...withoutChecksum } = snapshot;
  return sha256Hex(snapshotPayload(withoutChecksum)) === snapshot.checksum;
}

export function createRunCheckpoint(state: RunState, snapshotSequence = 0): RunCheckpoint {
  const snapshot = createCanonicalSnapshot(state, snapshotSequence);
  const withoutChecksum = {
    kind: "plantboy_checkpoint" as const,
    schemaRevision: state.schemaRevision,
    contentRevision: state.contentRevision,
    tuningRevision: state.tuningRevision,
    checkpointTick: state.tick,
    snapshot
  };
  return {
    ...withoutChecksum,
    checksum: sha256Hex(canonicalJson(withoutChecksum))
  };
}

export function restoreRunCheckpoint(
  checkpoint: RunCheckpoint,
  expected: { readonly schemaRevision: number; readonly contentRevision: ContentRevision; readonly tuningRevision: TuningRevision }
): RunState {
  const { checksum: _checksum, ...withoutChecksum } = checkpoint;
  if (sha256Hex(canonicalJson(withoutChecksum)) !== checkpoint.checksum || !verifyCanonicalSnapshot(checkpoint.snapshot)) {
    throw new TypeError("Checkpoint checksum mismatch");
  }
  if (checkpoint.schemaRevision !== expected.schemaRevision || checkpoint.contentRevision !== expected.contentRevision || checkpoint.tuningRevision !== expected.tuningRevision) {
    throw new TypeError("Checkpoint revision has no registered migration");
  }
  if (checkpoint.snapshot.schemaRevision !== SNAPSHOT_SCHEMA_REVISION || checkpoint.snapshot.tick !== checkpoint.checkpointTick) {
    throw new TypeError("Checkpoint snapshot tick does not match checkpoint metadata");
  }
  const revived = reviveWire(checkpoint.snapshot.state);
  if (typeof revived !== "object" || revived === null || Array.isArray(revived)) {
    throw new TypeError("Checkpoint state is malformed");
  }
  // Event and telemetry histories are deliberately excluded from canonical durable state. They
  // resume as empty acknowledged streams, rather than leaving a restored authority with missing
  // arrays that the next tick would mutate.
  const state = validatedRunState({ ...(revived as Record<string, unknown>), events: [], telemetry: [] }, expected);
  if (state.schemaRevision !== expected.schemaRevision || state.contentRevision !== expected.contentRevision || state.tuningRevision !== expected.tuningRevision) {
    throw new TypeError("Checkpoint state revisions are incompatible");
  }
  return state;
}

const MAX_CHECKPOINT_COLLECTION = 4_096;
const MAX_CHECKPOINT_MAP_EXTENT = 256;
const MAX_CHECKPOINT_COORDINATE = 512;
const MAX_CHECKPOINT_FIXED_COORDINATE = 1_048_576;
const ACTION_KINDS = new Set(["plant", "water", "tend", "harvest", "uproot", "clean_rot", "refill", "repack", "haul", "stomp_mole"]);
const COMMAND_KINDS = new Set(["move", "contextual", "buy_device", "buy_expansion", "repack_device", "activate_device", "draft_pick", "draft_reroll", "draft_skip", "catchup_pick", "activate_card", "connection", "leave", "choose_endless", "undo_large_spend", "parasol"]);
const RUN_PHASES = new Set(["active", "golden_hour", "draft", "festival", "won", "endless", "collapsed"]);
const PLANT_CONDITIONS = new Set(["growing", "thirsty", "wilting", "withered", "mature"]);
const TILE_KINDS = new Set(["ground", "plot", "well", "bench"]);
const ORIENTATIONS = new Set(["north", "east", "south", "west"]);
const HAZARD_PHASES = new Set(["telegraph", "active", "resolved"]);
const SEED_CATEGORIES = new Set(["first", "random", "daily", "shared"]);
const STARTING_LOADOUTS = new Set(["sproutling", "radish", "puffbean", "rich_kid"]);

type UnknownRecord = Record<string, unknown>;

function checkpointRecord(value: unknown, label: string): UnknownRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new TypeError(`Checkpoint ${label} must be an object`);
  }
  return value as UnknownRecord;
}

function checkpointArray(value: unknown, label: string, maximum = MAX_CHECKPOINT_COLLECTION): unknown[] {
  if (!Array.isArray(value) || value.length > maximum) {
    throw new TypeError(`Checkpoint ${label} must be a bounded array`);
  }
  return value;
}

function checkpointInteger(value: unknown, label: string, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new TypeError(`Checkpoint ${label} must be a safe integer in range`);
  }
  return value;
}

function checkpointBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new TypeError(`Checkpoint ${label} must be a boolean`);
  }
  return value;
}

function checkpointString(value: unknown, label: string, maximum = 128): string {
  if (typeof value !== "string" || value.length === 0 || value.length > maximum) {
    throw new TypeError(`Checkpoint ${label} must be a bounded non-empty string`);
  }
  return value;
}

function checkpointToken(value: unknown, label: string): string {
  const token = checkpointString(value, label);
  if (!/^[a-z0-9_-]+$/u.test(token)) {
    throw new TypeError(`Checkpoint ${label} is not a stable content token`);
  }
  return token;
}

function checkpointBigint(value: unknown, label: string): bigint {
  if (typeof value !== "bigint" || value < 0n) {
    throw new TypeError(`Checkpoint ${label} must be a non-negative bigint`);
  }
  return value;
}

function checkpointOptionalInteger(record: UnknownRecord, key: string, label: string, minimum = 0, maximum = Number.MAX_SAFE_INTEGER): void {
  const value = record[key];
  if (value !== undefined) checkpointInteger(value, label, minimum, maximum);
}

function checkpointOptionalToken(record: UnknownRecord, key: string, label: string): void {
  if (record[key] !== undefined) checkpointToken(record[key], label);
}

function checkpointCoordinate(value: unknown, label: string): UnknownRecord {
  const coordinate = checkpointRecord(value, label);
  checkpointInteger(coordinate["x"], `${label}.x`, -MAX_CHECKPOINT_COORDINATE, MAX_CHECKPOINT_COORDINATE);
  checkpointInteger(coordinate["y"], `${label}.y`, -MAX_CHECKPOINT_COORDINATE, MAX_CHECKPOINT_COORDINATE);
  return coordinate;
}

function checkpointStringArray(value: unknown, label: string, maximum = MAX_CHECKPOINT_COLLECTION): void {
  for (const [index, item] of checkpointArray(value, label, maximum).entries()) {
    checkpointToken(item, `${label}[${index}]`);
  }
}

function checkpointIdSet(values: readonly unknown[], label: string): Set<number> {
  const ids = new Set<number>();
  for (const [index, value] of values.entries()) {
    const entry = checkpointRecord(value, `${label}[${index}]`);
    const id = checkpointInteger(entry["id"], `${label}[${index}].id`, 1);
    if (ids.has(id)) {
      throw new TypeError(`Checkpoint ${label} contains a duplicate identifier`);
    }
    ids.add(id);
  }
  return ids;
}

function checkpointAction(value: unknown, label: string): void {
  const action = checkpointRecord(value, label);
  const kind = checkpointString(action["kind"], `${label}.kind`);
  if (!ACTION_KINDS.has(kind)) {
    throw new TypeError(`Checkpoint ${label}.kind is unknown`);
  }
  checkpointCoordinate(action["target"], `${label}.target`);
  checkpointInteger(action["startedGardenTick"], `${label}.startedGardenTick`);
  checkpointInteger(action["finishesGardenTick"], `${label}.finishesGardenTick`);
  checkpointOptionalToken(action, "seedId", `${label}.seedId`);
  checkpointOptionalInteger(action, "deviceId", `${label}.deviceId`, 1);
  if (action["orientation"] !== undefined && !ORIENTATIONS.has(checkpointString(action["orientation"], `${label}.orientation`))) {
    throw new TypeError(`Checkpoint ${label}.orientation is invalid`);
  }
  if (action["quickBuy"] !== undefined) checkpointBoolean(action["quickBuy"], `${label}.quickBuy`);
  if (action["healthyUproot"] !== undefined) checkpointBoolean(action["healthyUproot"], `${label}.healthyUproot`);
}

function checkpointQueuedCommand(value: unknown, label: string, playerIds: ReadonlySet<number>): void {
  const queued = checkpointRecord(value, label);
  checkpointInteger(queued["effectiveTick"], `${label}.effectiveTick`);
  checkpointInteger(queued["playerJoinOrdinal"], `${label}.playerJoinOrdinal`, 1, 4);
  checkpointInteger(queued["acceptedSequence"], `${label}.acceptedSequence`, 1);
  const command = checkpointRecord(queued["command"], `${label}.command`);
  const kind = checkpointString(command["kind"], `${label}.command.kind`);
  if (!COMMAND_KINDS.has(kind)) throw new TypeError(`Checkpoint ${label}.command.kind is unknown`);
  checkpointString(command["commandId"], `${label}.command.commandId`, 160);
  const playerId = checkpointInteger(command["playerId"], `${label}.command.playerId`, 1, 4);
  if (!playerIds.has(playerId)) throw new TypeError(`Checkpoint ${label}.command references no player`);
  checkpointInteger(command["clientSequence"], `${label}.command.clientSequence`);
  checkpointOptionalInteger(command, "effectiveTick", `${label}.command.effectiveTick`);
  if (kind === "move") {
    checkpointInteger(command["moveX"], `${label}.command.moveX`, -1, 1);
    checkpointInteger(command["moveY"], `${label}.command.moveY`, -1, 1);
    checkpointOptionalInteger(command, "magnitudeBps", `${label}.command.magnitudeBps`, 1, 10_000);
  }
  if (kind === "contextual" || kind === "buy_device" || kind === "repack_device") {
    checkpointCoordinate(command["target"], `${label}.command.target`);
  }
  if (kind === "contextual") {
    checkpointOptionalToken(command, "selectedSeed", `${label}.command.selectedSeed`);
    if (command["healthyUproot"] !== undefined) {
      const intent = checkpointString(command["healthyUproot"], `${label}.command.healthyUproot`);
      if (intent !== "start" && intent !== "cancel") throw new TypeError("Checkpoint healthy uproot intent is invalid");
    }
  }
  if (kind === "buy_device") checkpointToken(command["deviceId"], `${label}.command.deviceId`);
  if (kind === "connection") checkpointBoolean(command["connected"], `${label}.command.connected`);
  if (kind === "parasol") checkpointBoolean(command["holding"], `${label}.command.holding`);
}

/** Checkpoint revival is intentionally conservative: an arbitrary decoded object never becomes live simulation state. */
function validatedRunState(
  value: unknown,
  expected: { readonly schemaRevision: number; readonly contentRevision: ContentRevision; readonly tuningRevision: TuningRevision }
): RunState {
  const state = checkpointRecord(value, "state");
  if (state["schemaRevision"] !== expected.schemaRevision || state["contentRevision"] !== expected.contentRevision || state["tuningRevision"] !== expected.tuningRevision) {
    throw new TypeError("Checkpoint state revisions are incompatible");
  }
  checkpointString(state["runId"], "state.runId", 128);
  const seed = checkpointString(state["normalizedSeed"], "state.normalizedSeed", 128);
  if (!/^[a-z]+(?: [a-z]+){4}$/u.test(seed)) throw new TypeError("Checkpoint normalized seed is invalid");
  if (!SEED_CATEGORIES.has(checkpointString(state["seedCategory"], "state.seedCategory"))) throw new TypeError("Checkpoint seed category is invalid");
  if (!STARTING_LOADOUTS.has(checkpointString(state["startingLoadout"], "state.startingLoadout"))) throw new TypeError("Checkpoint starting loadout is invalid");
  const mode = checkpointString(state["mode"], "state.mode");
  if (mode !== "solo" && mode !== "server") throw new TypeError("Checkpoint authority mode is invalid");
  const tick = checkpointInteger(state["tick"], "state.tick");
  checkpointInteger(state["gardenTick"], "state.gardenTick");
  const idCounter = checkpointInteger(state["idCounter"], "state.idCounter", 1);
  checkpointInteger(state["eventSequence"], "state.eventSequence");
  checkpointInteger(state["commandSequence"], "state.commandSequence");
  checkpointArray(state["events"], "state.events", 0);
  checkpointArray(state["telemetry"], "state.telemetry", 0);

  const map = checkpointRecord(state["map"], "state.map");
  const width = checkpointInteger(map["width"], "state.map.width", 1, MAX_CHECKPOINT_MAP_EXTENT);
  const height = checkpointInteger(map["height"], "state.map.height", 1, MAX_CHECKPOINT_MAP_EXTENT);
  const tiles = checkpointArray(map["tiles"], "state.map.tiles");
  if (tiles.length === 0 || tiles.length > width * height) throw new TypeError("Checkpoint map tile count is invalid");
  const tileIds = checkpointIdSet(tiles, "state.map.tiles");
  const tileCoordinates = new Set<string>();
  let benchCount = 0;
  let wellCount = 0;
  for (const [index, rawTile] of tiles.entries()) {
    const tile = checkpointRecord(rawTile, `state.map.tiles[${index}]`);
    const x = checkpointInteger(tile["x"], `state.map.tiles[${index}].x`, -MAX_CHECKPOINT_COORDINATE, MAX_CHECKPOINT_COORDINATE);
    const y = checkpointInteger(tile["y"], `state.map.tiles[${index}].y`, -MAX_CHECKPOINT_COORDINATE, MAX_CHECKPOINT_COORDINATE);
    const coordinate = `${x},${y}`;
    if (tileCoordinates.has(coordinate)) throw new TypeError("Checkpoint map has duplicate tile coordinates");
    tileCoordinates.add(coordinate);
    const kind = checkpointString(tile["kind"], `state.map.tiles[${index}].kind`);
    if (!TILE_KINDS.has(kind)) throw new TypeError("Checkpoint map tile kind is invalid");
    if (kind === "bench") benchCount += 1;
    if (kind === "well") wellCount += 1;
    checkpointToken(tile["biomeId"], `state.map.tiles[${index}].biomeId`);
    checkpointInteger(tile["elevation"], `state.map.tiles[${index}].elevation`, -64, 64);
    checkpointBoolean(tile["locked"], `state.map.tiles[${index}].locked`);
    checkpointInteger(tile["rotLevel"], `state.map.tiles[${index}].rotLevel`, 0, 3);
    checkpointBoolean(tile["weed"], `state.map.tiles[${index}].weed`);
    checkpointBoolean(tile["molehill"], `state.map.tiles[${index}].molehill`);
    checkpointInteger(tile["molehillTaps"], `state.map.tiles[${index}].molehillTaps`, 0, 2);
    checkpointOptionalInteger(tile, "plantId", `state.map.tiles[${index}].plantId`, 1);
    checkpointOptionalInteger(tile, "deviceId", `state.map.tiles[${index}].deviceId`, 1);
    checkpointOptionalInteger(tile, "expansionGroupId", `state.map.tiles[${index}].expansionGroupId`, 1);
    checkpointOptionalInteger(tile, "rotSpreadAtGardenTick", `state.map.tiles[${index}].rotSpreadAtGardenTick`);
    checkpointOptionalToken(tile, "lastPlantContentId", `state.map.tiles[${index}].lastPlantContentId`);
    checkpointOptionalToken(tile, "resource", `state.map.tiles[${index}].resource`);
  }
  if (benchCount !== 1 || wellCount < 1) throw new TypeError("Checkpoint map is missing its required bench or well");
  const expansionGroups = checkpointArray(map["expansionGroups"], "state.map.expansionGroups", 32);
  const expansionIds = checkpointIdSet(expansionGroups, "state.map.expansionGroups");
  const expansionTileIds = new Set<number>();
  for (const [index, rawGroup] of expansionGroups.entries()) {
    const group = checkpointRecord(rawGroup, `state.map.expansionGroups[${index}]`);
    const groupId = checkpointInteger(group["id"], `state.map.expansionGroups[${index}].id`, 1);
    checkpointToken(group["biomeId"], `state.map.expansionGroups[${index}].biomeId`);
    checkpointBoolean(group["purchased"], `state.map.expansionGroups[${index}].purchased`);
    checkpointInteger(group["purchaseIndex"], `state.map.expansionGroups[${index}].purchaseIndex`);
    for (const tileId of checkpointArray(group["tileIds"], `state.map.expansionGroups[${index}].tileIds`, 64)) {
      const parsed = checkpointInteger(tileId, `state.map.expansionGroups[${index}].tileId`, 1);
      if (!tileIds.has(parsed) || expansionTileIds.has(parsed)) throw new TypeError("Checkpoint expansion references invalid or duplicate tile");
      expansionTileIds.add(parsed);
      const tile = checkpointRecord(tiles.find((candidate) => checkpointRecord(candidate, "state.map.tile")["id"] === parsed), "state.map.expansionTile");
      if (tile["expansionGroupId"] !== groupId) throw new TypeError("Checkpoint expansion tile ownership is inconsistent");
    }
  }

  const players = checkpointArray(state["players"], "state.players", 4);
  if (players.length === 0) throw new TypeError("Checkpoint requires at least one player");
  const playerIds = checkpointIdSet(players, "state.players");
  const playerRecords = new Map<number, UnknownRecord>();
  const joinOrdinals = new Set<number>();
  const playerStreams = new Set<string>();
  for (const [index, rawPlayer] of players.entries()) {
    const player = checkpointRecord(rawPlayer, `state.players[${index}]`);
    const playerId = checkpointInteger(player["id"], `state.players[${index}].id`, 1, 4);
    playerRecords.set(playerId, player);
    const joinOrdinal = checkpointInteger(player["joinOrdinal"], `state.players[${index}].joinOrdinal`, 1, 4);
    const streamId = checkpointToken(player["streamId"], `state.players[${index}].streamId`);
    if (joinOrdinals.has(joinOrdinal) || playerStreams.has(streamId)) throw new TypeError("Checkpoint player ordering or streams are duplicated");
    joinOrdinals.add(joinOrdinal);
    playerStreams.add(streamId);
    checkpointInteger(player["x"], `state.players[${index}].x`, -MAX_CHECKPOINT_FIXED_COORDINATE, MAX_CHECKPOINT_FIXED_COORDINATE);
    checkpointInteger(player["y"], `state.players[${index}].y`, -MAX_CHECKPOINT_FIXED_COORDINATE, MAX_CHECKPOINT_FIXED_COORDINATE);
    checkpointInteger(player["moveX"], `state.players[${index}].moveX`, -1, 1);
    checkpointInteger(player["moveY"], `state.players[${index}].moveY`, -1, 1);
    checkpointInteger(player["moveMagnitudeBps"], `state.players[${index}].moveMagnitudeBps`, 1, 10_000);
    checkpointOptionalInteger(player, "channelMoveGraceSinceGardenTick", `state.players[${index}].channelMoveGraceSinceGardenTick`);
    if (!ORIENTATIONS.has(checkpointString(player["facing"], `state.players[${index}].facing`))) throw new TypeError("Checkpoint player facing is invalid");
    checkpointInteger(player["canCharges"], `state.players[${index}].canCharges`, 0, 32);
    for (const key of ["connected", "left", "afk", "shelved", "parasolHeld"] as const) checkpointBoolean(player[key], `state.players[${index}].${key}`);
    for (const key of ["afkSinceTick", "wakeRampStartedTick", "disconnectedAtTick", "lastInputTick", "lastClientSequence", "parasolUntilGardenTick", "handHarvestCount", "rarePickPity", "rotAlchemyNextGardenTick", "chimeNextGardenTick"] as const) checkpointOptionalInteger(player, key, `state.players[${index}].${key}`);
    checkpointBigint(player["amber"], `state.players[${index}].amber`);
    checkpointStringArray(player["cards"], `state.players[${index}].cards`, 64);
    checkpointStringArray(player["freeSeeds"], `state.players[${index}].freeSeeds`, 64);
    for (const [offerIndex, offer] of checkpointArray(player["catchUpOffers"], `state.players[${index}].catchUpOffers`, 8).entries()) checkpointStringArray(offer, `state.players[${index}].catchUpOffers[${offerIndex}]`, 8);
    for (const [cooldownIndex, rawCooldown] of checkpointArray(player["cardCooldowns"], `state.players[${index}].cardCooldowns`, 64).entries()) {
      const cooldown = checkpointRecord(rawCooldown, `state.players[${index}].cardCooldowns[${cooldownIndex}]`);
      checkpointToken(cooldown["cardId"], `state.players[${index}].cardCooldowns[${cooldownIndex}].cardId`);
      checkpointInteger(cooldown["availableGardenTick"], `state.players[${index}].cardCooldowns[${cooldownIndex}].availableGardenTick`);
      checkpointInteger(cooldown["usedGeneration"], `state.players[${index}].cardCooldowns[${cooldownIndex}].usedGeneration`);
    }
    for (const [tickIndex, healthyTick] of checkpointArray(player["healthyUprootTicks"], `state.players[${index}].healthyUprootTicks`, 256).entries()) checkpointInteger(healthyTick, `state.players[${index}].healthyUprootTicks[${tickIndex}]`);
    checkpointOptionalInteger(player, "carriedPickupId", `state.players[${index}].carriedPickupId`, 1);
    if (player["action"] !== undefined) checkpointAction(player["action"], `state.players[${index}].action`);
    if (player["pendingContextual"] !== undefined) {
      const pending = checkpointRecord(player["pendingContextual"], `state.players[${index}].pendingContextual`);
      if (!ACTION_KINDS.has(checkpointString(pending["verb"], `state.players[${index}].pendingContextual.verb`))) throw new TypeError("Checkpoint pending action is invalid");
      checkpointCoordinate(pending["target"], `state.players[${index}].pendingContextual.target`);
      checkpointOptionalToken(pending, "seedId", `state.players[${index}].pendingContextual.seedId`);
    }
    if (player["contextualFocus"] !== undefined) {
      const focus = checkpointRecord(player["contextualFocus"], `state.players[${index}].contextualFocus`);
      checkpointCoordinate(focus["target"], `state.players[${index}].contextualFocus.target`);
      if (focus["verb"] !== undefined && !ACTION_KINDS.has(checkpointString(focus["verb"], `state.players[${index}].contextualFocus.verb`))) {
        throw new TypeError("Checkpoint contextual focus verb is invalid");
      }
      checkpointBoolean(focus["healthyUprootAvailable"], `state.players[${index}].contextualFocus.healthyUprootAvailable`);
    }
    if (player["queuedContextual"] !== undefined) {
      const queued = checkpointRecord(player["queuedContextual"], `state.players[${index}].queuedContextual`);
      checkpointCoordinate(queued["target"], `state.players[${index}].queuedContextual.target`);
      checkpointOptionalToken(queued, "seedId", `state.players[${index}].queuedContextual.seedId`);
      if (queued["quickBuy"] !== undefined) checkpointBoolean(queued["quickBuy"], `state.players[${index}].queuedContextual.quickBuy`);
    }
    if (player["autoStepTarget"] !== undefined) checkpointCoordinate(player["autoStepTarget"], `state.players[${index}].autoStepTarget`);
    const stats = checkpointRecord(player["generatedStats"], `state.players[${index}].generatedStats`);
    checkpointBigint(stats["bloomHarvested"], `state.players[${index}].generatedStats.bloomHarvested`);
    for (const key of ["plantsRescued", "rotShoveled", "tierThreeOrHigherHarvests", "withersDuringHail"] as const) checkpointInteger(stats[key], `state.players[${index}].generatedStats.${key}`);
  }

  const plants = checkpointArray(state["plants"], "state.plants");
  const plantIds = checkpointIdSet(plants, "state.plants");
  const devices = checkpointArray(state["devices"], "state.devices");
  const deviceIds = checkpointIdSet(devices, "state.devices");
  const deviceRecords = new Map<number, UnknownRecord>();
  const hazards = checkpointArray(state["hazards"], "state.hazards");
  const hazardIds = checkpointIdSet(hazards, "state.hazards");
  const pickups = checkpointArray(state["pickups"], "state.pickups");
  const pickupIds = checkpointIdSet(pickups, "state.pickups");
  const pickupRecords = new Map<number, UnknownRecord>();
  const tileById = new Map<number, UnknownRecord>(tiles.map((tile) => {
    const record = checkpointRecord(tile, "state.map.tile");
    return [checkpointInteger(record["id"], "state.map.tile.id", 1), record];
  }));
  for (const [index, rawPlant] of plants.entries()) {
    const plant = checkpointRecord(rawPlant, `state.plants[${index}]`);
    checkpointToken(plant["contentId"], `state.plants[${index}].contentId`);
    const tileId = checkpointInteger(plant["tileId"], `state.plants[${index}].tileId`, 1);
    const owner = checkpointInteger(plant["plantedByPlayerId"], `state.plants[${index}].plantedByPlayerId`, 1, 4);
    if (!tileIds.has(tileId) || !playerIds.has(owner) || tileById.get(tileId)?.["plantId"] !== plant["id"]) throw new TypeError("Checkpoint plant ownership is inconsistent");
    if (!PLANT_CONDITIONS.has(checkpointString(plant["condition"], `state.plants[${index}].condition`))) throw new TypeError("Checkpoint plant condition is invalid");
    checkpointBigint(plant["seedCostPaid"], `state.plants[${index}].seedCostPaid`);
    for (const key of ["plantedGardenTick", "growthTicks", "growthRemainderBps", "waterGateIndex", "yieldPenaltyBps", "aphids"] as const) checkpointInteger(plant[key], `state.plants[${index}].${key}`);
    for (const key of ["marshAutoWaterUsed", "dripAutoWaterUsed", "handTended", "overplanterCleanse", "lastWaterWasManual"] as const) checkpointBoolean(plant[key], `state.plants[${index}].${key}`);
    for (const key of ["thirstyAtGardenTick", "wiltAtGardenTick", "witherAtGardenTick", "huskRotAtGardenTick", "crowPeckAtGardenTick"] as const) checkpointOptionalInteger(plant, key, `state.plants[${index}].${key}`);
  }
  for (const tile of tileById.values()) if (tile["plantId"] !== undefined && !plantIds.has(checkpointInteger(tile["plantId"], "state.map.tile.plantId", 1))) throw new TypeError("Checkpoint tile references no plant");
  for (const [index, rawDevice] of devices.entries()) {
    const device = checkpointRecord(rawDevice, `state.devices[${index}]`);
    const deviceId = checkpointInteger(device["id"], `state.devices[${index}].id`, 1);
    deviceRecords.set(deviceId, device);
    checkpointToken(device["contentId"], `state.devices[${index}].contentId`);
    const tileId = checkpointInteger(device["tileId"], `state.devices[${index}].tileId`, 1);
    const owner = checkpointInteger(device["placedByPlayerId"], `state.devices[${index}].placedByPlayerId`, 1, 4);
    if (!tileIds.has(tileId) || !playerIds.has(owner)) throw new TypeError("Checkpoint device ownership is inconsistent");
    const footprint = checkpointArray(device["footprintTileIds"], `state.devices[${index}].footprintTileIds`, 16);
    if (footprint.length === 0 || !footprint.some((id) => id === tileId)) throw new TypeError("Checkpoint device footprint is invalid");
    for (const footprintId of footprint) {
      const parsed = checkpointInteger(footprintId, `state.devices[${index}].footprintTileId`, 1);
      if (!tileIds.has(parsed) || tileById.get(parsed)?.["deviceId"] !== device["id"]) throw new TypeError("Checkpoint device footprint ownership is inconsistent");
    }
    checkpointInteger(device["purchaseIndex"], `state.devices[${index}].purchaseIndex`);
    if (!ORIENTATIONS.has(checkpointString(device["orientation"], `state.devices[${index}].orientation`))) throw new TypeError("Checkpoint device orientation is invalid");
    for (const key of ["nextActGardenTick", "rechargeGardenTick"] as const) checkpointInteger(device[key], `state.devices[${index}].${key}`);
    checkpointOptionalInteger(device, "expiresGardenTick", `state.devices[${index}].expiresGardenTick`);
    checkpointBoolean(device["storedRot"], `state.devices[${index}].storedRot`);
    checkpointOptionalInteger(device, "barrowX", `state.devices[${index}].barrowX`, -MAX_CHECKPOINT_COORDINATE, MAX_CHECKPOINT_COORDINATE);
    checkpointOptionalInteger(device, "barrowY", `state.devices[${index}].barrowY`, -MAX_CHECKPOINT_COORDINATE, MAX_CHECKPOINT_COORDINATE);
    checkpointOptionalInteger(device, "carriedPickupId", `state.devices[${index}].carriedPickupId`, 1);
  }
  for (const tile of tileById.values()) if (tile["deviceId"] !== undefined && !deviceIds.has(checkpointInteger(tile["deviceId"], "state.map.tile.deviceId", 1))) throw new TypeError("Checkpoint tile references no device");
  for (const [index, rawHazard] of hazards.entries()) {
    const hazard = checkpointRecord(rawHazard, `state.hazards[${index}]`);
    const contentId = checkpointToken(hazard["contentId"], `state.hazards[${index}].contentId`);
    if (!HAZARD_PHASES.has(checkpointString(hazard["phase"], `state.hazards[${index}].phase`))) throw new TypeError("Checkpoint hazard phase is invalid");
    for (const key of ["createdGardenTick", "startsGardenTick", "endsGardenTick", "witherCountAtStart"] as const) checkpointInteger(hazard[key], `state.hazards[${index}].${key}`);
    for (const tileId of checkpointArray(hazard["targetTileIds"], `state.hazards[${index}].targetTileIds`, 128)) if (!tileIds.has(checkpointInteger(tileId, `state.hazards[${index}].targetTileId`, 1))) throw new TypeError("Checkpoint hazard target is invalid");
    const affectedReferenceIds = checkpointArray(hazard["affectedPlantIds"], `state.hazards[${index}].affectedPlantIds`, 128);
    const affectedReferenceSet = contentId === "rot_bloom" || contentId === "gnawer_mole" ? tileIds : plantIds;
    for (const referenceId of affectedReferenceIds) {
      if (!affectedReferenceSet.has(checkpointInteger(referenceId, `state.hazards[${index}].affectedPlantId`, 1))) {
        throw new TypeError("Checkpoint hazard affected reference is invalid");
      }
    }
    checkpointOptionalInteger(hazard, "hailTargetTileId", `state.hazards[${index}].hailTargetTileId`, 1);
    checkpointOptionalInteger(hazard, "hailImpactGardenTick", `state.hazards[${index}].hailImpactGardenTick`);
  }
  for (const [index, rawPickup] of pickups.entries()) {
    const pickup = checkpointRecord(rawPickup, `state.pickups[${index}]`);
    const pickupId = checkpointInteger(pickup["id"], `state.pickups[${index}].id`, 1);
    pickupRecords.set(pickupId, pickup);
    const kind = checkpointString(pickup["kind"], `state.pickups[${index}].kind`);
    if (kind !== "moonmelon" && kind !== "hazard_salvage") throw new TypeError("Checkpoint pickup kind is invalid");
    const tileId = checkpointInteger(pickup["tileId"], `state.pickups[${index}].tileId`, 1);
    const owner = checkpointInteger(pickup["harvestedByPlayerId"], `state.pickups[${index}].harvestedByPlayerId`, 1, 4);
    if (!tileIds.has(tileId) || !playerIds.has(owner)) throw new TypeError("Checkpoint pickup ownership is inconsistent");
    checkpointBigint(pickup["bloomValue"], `state.pickups[${index}].bloomValue`);
    // Moonmelon preserves its harvested plant ID as provenance after that plant is removed, so
    // this is a bounded historical reference rather than a live plant relationship.
    checkpointOptionalInteger(pickup, "sourcePlantId", `state.pickups[${index}].sourcePlantId`, 1);
    const carriedByPlayerId = pickup["carriedByPlayerId"] === undefined
      ? undefined
      : checkpointInteger(pickup["carriedByPlayerId"], `state.pickups[${index}].carriedByPlayerId`, 1, 4);
    const carriedByDeviceId = pickup["carriedByDeviceId"] === undefined
      ? undefined
      : checkpointInteger(pickup["carriedByDeviceId"], `state.pickups[${index}].carriedByDeviceId`, 1);
    if (carriedByPlayerId !== undefined && !playerIds.has(carriedByPlayerId)) throw new TypeError("Checkpoint pickup player carrier is invalid");
    if (carriedByDeviceId !== undefined && !deviceIds.has(carriedByDeviceId)) throw new TypeError("Checkpoint pickup device carrier is invalid");
    if (pickup["carriedByPlayerId"] !== undefined && pickup["carriedByDeviceId"] !== undefined) throw new TypeError("Checkpoint pickup has conflicting carriers");
    if (carriedByPlayerId !== undefined && playerRecords.get(carriedByPlayerId)?.["carriedPickupId"] !== pickupId) throw new TypeError("Checkpoint pickup player carrier is inconsistent");
    if (carriedByDeviceId !== undefined && deviceRecords.get(carriedByDeviceId)?.["carriedPickupId"] !== pickupId) throw new TypeError("Checkpoint pickup device carrier is inconsistent");
  }
  for (const player of players) {
    const record = checkpointRecord(player, "state.player");
    if (record["carriedPickupId"] !== undefined) {
      const id = checkpointInteger(record["carriedPickupId"], "state.player.carriedPickupId", 1);
      if (!pickupIds.has(id)) throw new TypeError("Checkpoint player carries no pickup");
      if (pickupRecords.get(id)?.["carriedByPlayerId"] !== record["id"]) throw new TypeError("Checkpoint player pickup link is inconsistent");
    }
  }
  for (const device of devices) {
    const record = checkpointRecord(device, "state.device");
    if (record["carriedPickupId"] !== undefined) {
      const id = checkpointInteger(record["carriedPickupId"], "state.device.carriedPickupId", 1);
      if (!pickupIds.has(id)) throw new TypeError("Checkpoint device carries no pickup");
      if (pickupRecords.get(id)?.["carriedByDeviceId"] !== record["id"]) throw new TypeError("Checkpoint device pickup link is inconsistent");
    }
  }

  const streams = checkpointArray(state["streams"], "state.streams", 32);
  const expectedStreams = new Set<string>([...REQUIRED_STREAM_LABELS, ...[...playerStreams].map((streamId) => `draft.${streamId}`)]);
  if (streams.length !== expectedStreams.size) throw new TypeError("Checkpoint random stream count is invalid");
  const seenStreams = new Set<string>();
  for (const [index, rawStream] of streams.entries()) {
    const stream = checkpointRecord(rawStream, `state.streams[${index}]`);
    const label = checkpointString(stream["label"], `state.streams[${index}].label`);
    if (!expectedStreams.has(label) || seenStreams.has(label)) throw new TypeError("Checkpoint random stream label is invalid");
    seenStreams.add(label);
    for (const key of ["s0", "s1", "s2", "s3"] as const) checkpointInteger(stream[key], `state.streams[${index}].${key}`, 0, 0xffff_ffff);
    checkpointInteger(stream["draws"], `state.streams[${index}].draws`);
  }

  for (const [index, rawLock] of checkpointArray(state["targetLocks"], "state.targetLocks", 1_024).entries()) {
    const lock = checkpointRecord(rawLock, `state.targetLocks[${index}]`);
    checkpointCoordinate(lock["target"], `state.targetLocks[${index}].target`);
    if (!playerIds.has(checkpointInteger(lock["playerId"], `state.targetLocks[${index}].playerId`, 1, 4))) throw new TypeError("Checkpoint target lock references no player");
    checkpointInteger(lock["untilGardenTick"], `state.targetLocks[${index}].untilGardenTick`);
  }
  for (const [index, queued] of checkpointArray(state["queuedCommands"], "state.queuedCommands", 1_024).entries()) checkpointQueuedCommand(queued, `state.queuedCommands[${index}]`, playerIds);

  const almanac = checkpointRecord(state["almanac"], "state.almanac");
  for (const key of ["plantMatured", "cardsPicked", "biomesVisited", "hazardsSurvived", "unlockFacts"] as const) checkpointStringArray(almanac[key], `state.almanac.${key}`);
  checkpointBoolean(almanac["hailstormGenSixZeroWithers"], "state.almanac.hailstormGenSixZeroWithers");
  checkpointStringArray(state["unlockedContentIds"], "state.unlockedContentIds");
  const tiers = checkpointArray(state["unlockedTiers"], "state.unlockedTiers", 16);
  for (const [index, tier] of tiers.entries()) checkpointInteger(tier, `state.unlockedTiers[${index}]`, 1, 16);

  if (state["draft"] !== undefined) {
    const draft = checkpointRecord(state["draft"], "state.draft");
    checkpointInteger(draft["generation"], "state.draft.generation", 1);
    checkpointInteger(draft["endsTick"], "state.draft.endsTick", tick);
    for (const [index, rawOffer] of checkpointArray(draft["offers"], "state.draft.offers", 4).entries()) {
      const offer = checkpointRecord(rawOffer, `state.draft.offers[${index}]`);
      if (!playerIds.has(checkpointInteger(offer["playerId"], `state.draft.offers[${index}].playerId`, 1, 4))) throw new TypeError("Checkpoint draft offer references no player");
      checkpointBoolean(offer["resolved"], `state.draft.offers[${index}].resolved`);
      checkpointOptionalToken(offer, "pickedCardId", `state.draft.offers[${index}].pickedCardId`);
      const hand = checkpointRecord(offer["hand"], `state.draft.offers[${index}].hand`);
      checkpointStringArray(hand["cards"], `state.draft.offers[${index}].hand.cards`, 8);
      checkpointInteger(hand["rerollsUsed"], `state.draft.offers[${index}].hand.rerollsUsed`);
      checkpointInteger(hand["freeRerollsRemaining"], `state.draft.offers[${index}].hand.freeRerollsRemaining`);
    }
  }

  const shared = checkpointRecord(state["shared"], "state.shared");
  for (const key of ["bloom", "peakBloom", "totalGrossBloomHarvested"] as const) checkpointBigint(shared[key], `state.shared.${key}`);
  checkpointInteger(shared["vitalityMilli"], "state.shared.vitalityMilli", 0, 100_000);
  if (!RUN_PHASES.has(checkpointString(shared["phase"], "state.shared.phase"))) throw new TypeError("Checkpoint shared phase is invalid");
  for (const key of ["activeGoldenHourUntilGardenTick", "beaconProtectionUntilGardenTick", "nextHazardGardenTick", "hazardCountThisGeneration"] as const) checkpointInteger(shared[key], `state.shared.${key}`);
  checkpointBoolean(shared["secondWindUsed"], "state.shared.secondWindUsed");
  checkpointStringArray(shared["retainedTeamCards"], "state.shared.retainedTeamCards", 64);
  const quota = checkpointRecord(shared["quota"], "state.shared.quota");
  checkpointInteger(quota["generation"], "state.shared.quota.generation", 1);
  for (const key of ["target", "grossHarvest", "carryover"] as const) checkpointBigint(quota[key], `state.shared.quota.${key}`);
  for (const key of ["consecutiveMisses", "pendingGraceBps", "currentGraceBps", "generationEndsGardenTick"] as const) checkpointInteger(quota[key], `state.shared.quota.${key}`);
  checkpointOptionalInteger(quota, "goldenHourEndsTick", "state.shared.quota.goldenHourEndsTick");
  checkpointOptionalInteger(quota, "festivalEndsGardenTick", "state.shared.quota.festivalEndsGardenTick");
  if (shared["lastLargeSpendUndo"] !== undefined) {
    const undo = checkpointRecord(shared["lastLargeSpendUndo"], "state.shared.lastLargeSpendUndo");
    checkpointInteger(undo["id"], "state.shared.lastLargeSpendUndo.id", 1);
    if (!playerIds.has(checkpointInteger(undo["playerId"], "state.shared.lastLargeSpendUndo.playerId", 1, 4))) throw new TypeError("Checkpoint undo references no player");
    checkpointBigint(undo["cost"], "state.shared.lastLargeSpendUndo.cost");
    const kind = checkpointString(undo["kind"], "state.shared.lastLargeSpendUndo.kind");
    if (kind !== "device" && kind !== "expansion") throw new TypeError("Checkpoint undo kind is invalid");
    const entityId = checkpointInteger(undo["entityId"], "state.shared.lastLargeSpendUndo.entityId", 1);
    if (kind === "device" ? !deviceIds.has(entityId) : !expansionIds.has(entityId)) throw new TypeError("Checkpoint undo references no owned object");
    checkpointInteger(undo["expiresTick"], "state.shared.lastLargeSpendUndo.expiresTick", tick);
  }

  const largestEntityId = Math.max(0, ...plantIds, ...deviceIds, ...hazardIds, ...pickupIds);
  if (idCounter <= largestEntityId) throw new TypeError("Checkpoint entity counter is stale");
  return state as unknown as RunState;
}
