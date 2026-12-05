import type { AssetFrameId, EventSequence, PlayerId, RunId } from "@plantboy/contracts";
import {
  CONTENT_CATALOG,
  CONTENT_TUNING,
  availablePlants,
  biomeRenderFrame,
  deviceRenderBinding,
  environmentRenderFrame,
  hazardRenderBinding,
  plantRenderFrame
} from "@plantboy/content";
import type {
  CanonicalSnapshotWire,
  LocalAvatarReconciliation,
  StateDeltaPatch,
  WireRecord,
  WireRunEvent,
  WireValue
} from "@plantboy/protocol";
import { verifyCanonicalSnapshot, type RunEvent } from "@plantboy/sim";
import {
  withEntityLayer,
  type Facing,
  type PresentationEntity,
  type PresentationReadModel,
  type WorldBounds,
  type WorldPosition
} from "@plantboy/renderer";

const FIXED_POINT_PER_TILE = 1024;
/** Prediction must step exactly as far as the authority does per tick, or reconciliation snaps. */
const LOCAL_PREDICTION_UNITS = CONTENT_TUNING.movement.baseUnitsPerTick;
/**
 * FAB5-002: device-attributed `action_completed` details that earn a visible pulse on the
 * acting device sprite. Barrow steps are excluded — the bot pulses only at pickup/bank, not
 * every travel tile.
 */
const DEVICE_ACT_DETAILS: ReadonlySet<string> = new Set([
  "device_watered",
  "device_planted",
  "device_harvested",
  "device_composted",
  "barrow_pickup",
  "barrow_banked",
  "beacon_pulse"
]);
/** How long a device act keeps its pulse visible, in sim ticks (20 Hz → 1.2 s). */
const DEVICE_ACT_PULSE_TICKS = 24;
const ACTIVE_CARD_IDS = new Set(["pocket_sprinkler", "shoo", "golden_hour", "world_tree_seed"]);

export interface PendingMovement {
  readonly clientSeq: number;
  readonly moveX: -1 | 0 | 1;
  readonly moveY: -1 | 0 | 1;
  readonly magnitudeBps: number;
}

export interface PresentationStoreUpdate {
  readonly snapshot: CanonicalSnapshotWire;
  readonly readModel: PresentationReadModel;
}

function asRecord(value: WireValue | undefined): WireRecord | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as WireRecord : undefined;
}

function asRecords(value: WireValue | undefined): readonly WireRecord[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is WireRecord => asRecord(entry) !== undefined)
    : [];
}

function asStrings(value: WireValue | undefined): readonly string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function firstNumber(value: WireValue | undefined, fallback = -1): number {
  return Array.isArray(value) && typeof value[0] === "number" && Number.isSafeInteger(value[0])
    ? value[0]
    : fallback;
}

function numberValue(value: WireValue | undefined, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function bigintString(value: WireValue | undefined, fallback = "0"): string {
  if (typeof value === "string" && /^(?:0|[1-9][0-9]*)$/u.test(value)) {
    return value;
  }
  return fallback;
}

function stringValue(value: WireValue | undefined, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function booleanValue(value: WireValue | undefined): boolean {
  return value === true;
}

function phaseLabel(phase: string, generation: number): string {
  switch (phase) {
    case "golden_hour":
      return "Golden Hour";
    case "draft":
      return "Generation Draft";
    case "festival":
      return "Festival Bell";
    case "endless":
      return "Endless";
    case "won":
      return "Garden Won";
    case "collapsed":
      return "Garden Collapsed";
    default:
      return generation <= 2 ? "Sprout" : generation <= 5 ? "Bloom" : generation <= 8 ? "Overgrowth" : "Full Bloom";
  }
}

function safeBigInt(value: WireValue | undefined): bigint {
  const normalized = bigintString(value);
  try {
    return BigInt(normalized);
  } catch {
    return 0n;
  }
}

function ratioBasisPoints(current: string, target: string): number {
  const denominator = safeBigInt(target);
  if (denominator <= 0n) {
    return 0;
  }
  const numerator = safeBigInt(current) * 10_000n;
  const ratio = numerator / denominator;
  return Number(ratio > 10_000n ? 10_000n : ratio);
}

function eventAmount(event: WireRecord): string | undefined {
  const value = event["amount"];
  return typeof value === "string" && /^(?:0|[1-9][0-9]*)$/u.test(value) ? value : undefined;
}

function eventModel(event: WireRecord): NonNullable<PresentationReadModel["recentEvents"]>[number] {
  const tile = asRecord(event["tile"]);
  const amount = eventAmount(event);
  return {
    sequence: numberValue(event["sequence"]),
    tick: numberValue(event["tick"]),
    kind: stringValue(event["kind"]),
    ...(stringValue(event["detail"]).length === 0 ? {} : { detail: stringValue(event["detail"]) }),
    ...(stringValue(event["contentId"]).length === 0 ? {} : { contentId: stringValue(event["contentId"]) }),
    ...(amount === undefined ? {} : { amount }),
    ...(numberValue(event["playerId"], -1) < 0 ? {} : { playerId: numberValue(event["playerId"]) }),
    ...(tile === undefined ? {} : { tile: { x: numberValue(tile["x"]), y: numberValue(tile["y"]) } })
  };
}

function cloneWireValue(value: WireValue): WireValue {
  if (Array.isArray(value)) {
    return value.map(cloneWireValue);
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, cloneWireValue(entry)])) as WireRecord;
  }
  return value;
}

function cloneRecord(record: WireRecord): Record<string, WireValue> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => [key, cloneWireValue(value)]));
}

function recordId(record: WireRecord): number | undefined {
  const value = record["id"];
  return typeof value === "number" && Number.isSafeInteger(value) ? value : undefined;
}

function mergeEntityRecords(
  current: readonly WireRecord[],
  changed: readonly WireRecord[],
  removedIds: readonly number[]
): readonly WireRecord[] {
  const records = new Map<number, WireRecord>();
  for (const record of current) {
    const id = recordId(record);
    if (id !== undefined) {
      records.set(id, record);
    }
  }
  for (const record of changed) {
    const id = recordId(record);
    if (id !== undefined) {
      records.set(id, cloneRecord(record));
    }
  }
  for (const id of removedIds) {
    records.delete(id);
  }
  return [...records.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, record]) => record);
}

/**
 * Deltas never replace an entire snapshot. This applies their declared scalar/entity/tile patch
 * to a cloned canonical baseline, preserving all fields unknown to the current presentation.
 */
export function applyStateDelta(
  previous: CanonicalSnapshotWire,
  patch: StateDeltaPatch,
  snapshotSequence: number,
  tick: number,
  checksum: string
): CanonicalSnapshotWire {
  const state = cloneRecord(previous.state);
  // `map` metadata is scalar-replaced without its large tiles array. Keep the old tile baseline
  // before applying that scalar so an expansion/metadata update cannot discard unchanged tiles.
  const previousTiles = asRecords(asRecord(state["map"])?.["tiles"]);
  for (const key of patch.removedScalars) {
    delete state[key];
  }
  for (const [key, value] of Object.entries(patch.scalars)) {
    state[key] = cloneWireValue(value);
  }
  for (const [collection, records] of Object.entries(patch.entities)) {
    state[collection] = mergeEntityRecords(
      asRecords(state[collection]),
      records,
      patch.removedEntityIds[collection] ?? []
    );
  }
  for (const [collection, removedIds] of Object.entries(patch.removedEntityIds)) {
    if (patch.entities[collection] === undefined) {
      state[collection] = mergeEntityRecords(asRecords(state[collection]), [], removedIds);
    }
  }
  const map = cloneRecord(asRecord(state["map"]) ?? {});
  map["tiles"] = mergeEntityRecords(previousTiles, patch.tiles, patch.removedTileIds);
  state["map"] = map;
  const gardenTick = numberValue(state["gardenTick"], previous.gardenTick);
  return {
    ...previous,
    snapshotSequence,
    tick,
    gardenTick,
    state,
    checksum
  };
}

function compassFacing(value: string): Facing {
  switch (value) {
    case "north":
      return "ne";
    case "east":
      return "se";
    case "south":
      return "sw";
    case "west":
      return "nw";
    default:
      return "se";
  }
}

function playerAnimation(player: WireRecord): string {
  if (!booleanValue(player["left"]) && (booleanValue(player["shelved"]) || booleanValue(player["afk"]))) {
    return "char_p1_nap";
  }
  const action = asRecord(player["action"]);
  const actionKind = stringValue(action?.["kind"]);
  switch (actionKind) {
    case "water":
    case "refill":
      return "char_p1_water";
    case "plant":
      return "char_p1_plant";
    case "harvest":
      return "char_p1_harvest";
    case "tend":
    case "uproot":
    case "clean_rot":
    case "repack":
      return "char_p1_tend_uproot";
    default:
      return numberValue(player["moveX"]) !== 0 || numberValue(player["moveY"]) !== 0
        ? "char_p1_walk"
        : "char_p1_idle";
  }
}

function plantFrame(plant: WireRecord): AssetFrameId {
  const contentId = stringValue(plant["contentId"], "sproutling");
  const condition = stringValue(plant["condition"], "growing");
  const growthTicks = Math.max(0, numberValue(plant["growthTicks"]));
  const state = (() => {
    switch (condition) {
      case "mature":
        return "s4b";
      case "thirsty":
        return "damaged";
      case "wilting":
        return "wilt";
      case "withered":
        return "husk";
      default: {
        const growTicks = CONTENT_CATALOG.plants.find((candidate) => candidate.id === contentId)?.growTicks ?? 1;
        const ratio = Math.max(0, Math.min(1, growthTicks / growTicks));
        return `s${Math.max(1, Math.min(4, Math.ceil(ratio * 4)))}`;
      }
    }
  })();
  return plantRenderFrame(contentId, state);
}

function deviceVisual(device: WireRecord): { readonly frame: AssetFrameId; readonly animation?: string } {
  return deviceRenderBinding(stringValue(device["contentId"]), device["carriedPickupId"] !== undefined);
}

function hazardVisual(contentId: string): { readonly frame: AssetFrameId; readonly animation?: string } {
  return hazardRenderBinding(contentId);
}

function tileFrame(tile: WireRecord): AssetFrameId {
  const biome = stringValue(tile["biomeId"], "meadow");
  const variation = Math.abs(numberValue(tile["id"])) % 4 + 1;
  return biomeRenderFrame(biome, variation);
}

function resourceFrame(resource: string): AssetFrameId | undefined {
  return environmentRenderFrame(resource);
}

function requiredEnvironmentFrame(key: string): AssetFrameId {
  const frame = environmentRenderFrame(key);
  if (frame === undefined) {
    throw new TypeError(`Missing versioned environment render binding ${key}`);
  }
  return frame;
}

function entityAt(
  id: string | number,
  kind: PresentationEntity["kind"],
  anchor: WorldPosition,
  frame: AssetFrameId,
  extras: Omit<PresentationEntity, "id" | "kind" | "anchor" | "frame" | "layer"> = {}
): PresentationEntity {
  return withEntityLayer({ id, kind, anchor, frame, ...extras });
}

function eventRecord(event: WireRunEvent | RunEvent): WireRecord {
  const tile: WireRecord | undefined = event.tile === undefined ? undefined : { x: event.tile.x, y: event.tile.y };
  return {
    sequence: event.sequence,
    tick: event.tick,
    kind: event.kind,
    ...(event.playerId === undefined ? {} : { playerId: event.playerId }),
    ...(event.entityId === undefined ? {} : { entityId: event.entityId }),
    ...(event.contentId === undefined ? {} : { contentId: event.contentId }),
    ...(tile === undefined ? {} : { tile }),
    ...(event.amount === undefined ? {} : { amount: typeof event.amount === "bigint" ? event.amount.toString(10) : event.amount }),
    ...(event.detail === undefined ? {} : { detail: event.detail })
  };
}

function worldBounds(tiles: readonly WireRecord[]): WorldBounds {
  if (tiles.length === 0) {
    return { minX: -16, maxX: 16, minY: -16, maxY: 16 };
  }
  const xs = tiles.map((tile) => numberValue(tile["x"]));
  const ys = tiles.map((tile) => numberValue(tile["y"]));
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys)
  };
}

/**
 * Mirrors the kernel's single-tile device footprint rule (`canOccupyFootprint`) for Bench copy.
 * This narrates authoritative tile state; the kernel still validates every buy command itself.
 */
function devicePlacementAt(
  tiles: readonly WireRecord[],
  coordinate: { readonly x: number; readonly y: number }
): "valid" | "occupied" | "locked" | "unsuitable" {
  const tile = tiles.find((candidate) => numberValue(candidate["x"]) === coordinate.x && numberValue(candidate["y"]) === coordinate.y);
  if (tile === undefined) {
    return "unsuitable";
  }
  if (booleanValue(tile["locked"])) {
    return "locked";
  }
  if (numberValue(tile["deviceId"], -1) >= 0 || numberValue(tile["plantId"], -1) >= 0 || booleanValue(tile["molehill"])) {
    return "occupied";
  }
  return ["ground", "plot"].includes(stringValue(tile["kind"])) ? "valid" : "unsuitable";
}

function focusedPlot(state: WireRecord, localPlayerId: number | undefined, tiles: readonly WireRecord[]): PresentationReadModel["focusedPlot"] {
  const player = localPlayerId === undefined
    ? undefined
    : asRecords(state["players"]).find((entry) => numberValue(entry["id"], -1) === localPlayerId);
  const action = asRecord(player?.["action"]);
  const pending = asRecord(player?.["pendingContextual"]);
  const focus = asRecord(player?.["contextualFocus"]);
  const target = asRecord(action?.["target"]) ?? asRecord(pending?.["target"]) ?? asRecord(focus?.["target"]);
  const coordinate = target === undefined
    ? undefined
    : { x: numberValue(target["x"]), y: numberValue(target["y"]) };
  if (coordinate === undefined) {
    return undefined;
  }
  // This is a display of an authority-selected channel or auto-step intent, never client-side
  // gameplay inference. The target-only command is deliberately re-evaluated at execution time.
  const verb = stringValue(action?.["kind"] ?? pending?.["verb"] ?? focus?.["verb"], "contextual");
  const finishesAt = numberValue(action?.["finishesGardenTick"]);
  const startedAt = numberValue(action?.["startedGardenTick"]);
  const gardenTick = numberValue(state["gardenTick"]);
  const duration = Math.max(0, finishesAt - startedAt);
  // FAB4-006: surface the faced plant's hazard state so the context card can name the tend
  // counterplay and its bounty. Display-only mirror of completeTendAction's payout
  // (aphids × tier × aphidBloomPerTier); the kernel stays the sole validator and payer.
  const focusedTile = tiles.find((tile) => numberValue(tile["x"]) === coordinate.x && numberValue(tile["y"]) === coordinate.y);
  const focusedTileId = focusedTile === undefined ? -1 : numberValue(focusedTile["id"], -1);
  const focusedPlant = focusedTileId < 0
    ? undefined
    : asRecords(state["plants"]).find((plant) => numberValue(plant["tileId"], -2) === focusedTileId);
  const focusedAphids = focusedPlant === undefined ? 0 : numberValue(focusedPlant["aphids"]);
  const focusedPeck = focusedPlant !== undefined && numberValue(focusedPlant["crowPeckAtGardenTick"], -1) >= 0;
  const focusedTier = focusedPlant === undefined
    ? undefined
    : CONTENT_CATALOG.plants.find((candidate) => candidate.id === stringValue(focusedPlant["contentId"]))?.tier;
  const hazardCounterplay = focusedPlant === undefined || stringValue(focusedPlant["condition"]) === "withered"
    ? undefined
    : focusedAphids > 0
      ? {
        kind: "aphids" as const,
        ...(focusedTier === undefined ? {} : { bloomBounty: focusedAphids * focusedTier * CONTENT_TUNING.hazards.aphidBloomPerTier })
      }
      : focusedPeck
        ? { kind: "crow" as const }
        : undefined;
  return {
    target: coordinate,
    contextualVerb: verb,
    reachable: true,
    devicePlacement: devicePlacementAt(tiles, coordinate),
    ...(hazardCounterplay === undefined ? {} : { hazardCounterplay }),
    ...(booleanValue(focus?.["healthyUprootAvailable"]) ? { healthyUprootAvailable: true } : {}),
    ...(duration === 0 ? {} : { channel: { progress: Math.max(0, Math.min(1, (gardenTick - startedAt) / duration)), durationTicks: duration } })
  };
}

/** Maps only authority snapshot data to real manifest frame IDs; it never invents simulation state. */
export function presentationFromCanonicalSnapshot(
  snapshot: CanonicalSnapshotWire,
  localPlayerId?: number,
  transportEvents: readonly (WireRunEvent | RunEvent)[] = []
): PresentationReadModel {
  const state = snapshot.state;
  const map = asRecord(state["map"]) ?? {};
  const tiles = asRecords(map["tiles"]);
  const tileById = new Map(tiles.map((tile) => [numberValue(tile["id"], -1), tile]));
  const entities: PresentationEntity[] = [];
  const urgentTargets: WorldPosition[] = [];
  const eventRecords = transportEvents.length > 0
    ? transportEvents.map(eventRecord)
    : [...asRecords(state["events"])];
  // FAB5-002: the newest recent attributed act per device drives a brief pulse on its sprite.
  // Keyed by the act's tick so the renderer's stateToken restart replays the vfx per act.
  const simTick = numberValue(state["tick"], snapshot.tick);
  const deviceActByEntity = new Map<number, { readonly tick: number; readonly detail: string }>();
  for (const event of eventRecords) {
    const detail = stringValue(event["detail"]);
    if (stringValue(event["kind"]) !== "action_completed" || !DEVICE_ACT_DETAILS.has(detail)) {
      continue;
    }
    const entityId = numberValue(event["entityId"], -1);
    const tick = numberValue(event["tick"], -1);
    if (entityId < 0 || tick < 0 || simTick - tick > DEVICE_ACT_PULSE_TICKS) {
      continue;
    }
    const existing = deviceActByEntity.get(entityId);
    if (existing === undefined || tick > existing.tick) {
      deviceActByEntity.set(entityId, { tick, detail });
    }
  }

  for (const tile of tiles) {
    const id = numberValue(tile["id"]);
    const anchor = { x: numberValue(tile["x"]), y: numberValue(tile["y"]), elevation: numberValue(tile["elevation"]) };
    entities.push(entityAt(`ground-${id}`, "ground", anchor, tileFrame(tile)));
    if (stringValue(tile["kind"]) === "plot") {
      entities.push(entityAt(`plot-${id}`, "plot", anchor, booleanValue(tile["locked"]) ? "clay_plot_locked" as AssetFrameId : numberValue(tile["plantId"], -1) > 0 ? requiredEnvironmentFrame("plot_wet") : requiredEnvironmentFrame("plot_dry")));
    }
    const rotLevel = numberValue(tile["rotLevel"]);
    if (rotLevel > 0) {
      const stage = Math.min(3, rotLevel);
      entities.push(entityAt(`rot-${id}`, "plot", anchor, requiredEnvironmentFrame(`rot_${stage}`), { animation: `tile_uni_rot_stage${stage}` }));
    }
    if (stringValue(tile["kind"]) === "well") {
      entities.push(entityAt(`well-${id}`, "structure", anchor, requiredEnvironmentFrame("well"), { animation: "dev_well" }));
    }
    if (stringValue(tile["kind"]) === "bench") {
      entities.push(entityAt(`bench-${id}`, "structure", anchor, requiredEnvironmentFrame("bench"), { animation: "struct_potting_bench_blink", sortAnchor: { x: anchor.x + 0.3, y: anchor.y + 0.3, elevation: anchor.elevation } }));
    }
    if (booleanValue(tile["weed"])) {
      entities.push(entityAt(`weed-${id}`, "indicator", anchor, requiredEnvironmentFrame("weed"), { stateToken: "weed" }));
    }
    if (booleanValue(tile["molehill"])) {
      entities.push(entityAt(`molehill-${id}`, "indicator", anchor, requiredEnvironmentFrame("molehill"), { stateToken: `mole-${numberValue(tile["molehillTaps"])}` }));
    }
    const resource = resourceFrame(stringValue(tile["resource"]));
    if (resource !== undefined) {
      entities.push(entityAt(`resource-${id}`, "structure", anchor, resource));
    }
  }

  // Scenery is deterministic decoration on the outer ground, never a hidden collision.
  const tileKeys = new Set(tiles.map(tile => `${numberValue(tile["x"])},${numberValue(tile["y"])}`));
  const treeAnchors: WorldPosition[] = [];
  for (const tile of tiles) {
    const x=numberValue(tile["x"]), y=numberValue(tile["y"]);
    if (stringValue(tile["kind"]) !== "ground" || numberValue(tile["deviceId"],-1)>0 || stringValue(tile["resource"])!=="" || Math.max(Math.abs(x),Math.abs(y))<3) continue;
    const edge = !tileKeys.has(`${x-1},${y}`) || !tileKeys.has(`${x},${y-1}`) || !tileKeys.has(`${x+1},${y}`) || !tileKeys.has(`${x},${y+1}`);
    const hash = Math.abs(x*73856093 ^ y*19349663);
    let frame: string | undefined;
    if (edge && treeAnchors.length<5 && hash%3===0 && treeAnchors.every(a=>Math.hypot(a.x-x,a.y-y)>3)) { frame=`tree_${hash%3}`; treeAnchors.push({x,y}); }
    else if (edge && hash%3===0) frame="rock";
    else if (hash%4===0) frame="tuft";
    else if (hash%5===0) frame="flowers";
    if(frame!==undefined) entities.push(entityAt(`scenery-${x}-${y}`,"structure",{x,y},`clay_${frame}` as AssetFrameId));
  }

  for (const plant of asRecords(state["plants"])) {
    const id = numberValue(plant["id"]);
    const tile = tileById.get(numberValue(plant["tileId"], -1));
    if (tile === undefined) {
      continue;
    }
    const anchor = { x: numberValue(tile["x"]), y: numberValue(tile["y"]), elevation: numberValue(tile["elevation"]) };
    const condition = stringValue(plant["condition"]);
    entities.push(entityAt(`plant-${id}`, "plant", anchor, plantFrame(plant), { stateToken: `${condition}-${numberValue(plant["growthTicks"])}` }));
    if (condition === "thirsty" || condition === "wilting") {
      urgentTargets.push(anchor);
    }
    // FAB4-006: individually infested/pecked plants carry their own marker so the tend
    // counterplay has a visible target — the area hazard sprite alone marks only one tile.
    // Offsetting toward the camera keeps the plant art readable under the overlay. Husks are
    // skipped to match completeTendAction's withered guard: their one clear action is uproot.
    const aphids = condition === "withered" ? 0 : numberValue(plant["aphids"]);
    if (aphids > 0) {
      const aphidVisual = hazardVisual("aphid_swarm");
      entities.push(entityAt(`plant-aphids-${id}`, "indicator", { x: anchor.x + 0.25, y: anchor.y + 0.25, elevation: anchor.elevation }, aphidVisual.frame, {
        ...(aphidVisual.animation === undefined ? {} : { animation: aphidVisual.animation }),
        stateToken: `aphids-${aphids}`
      }));
    }
    const crowPeckAt = condition === "withered" ? -1 : numberValue(plant["crowPeckAtGardenTick"], -1);
    if (crowPeckAt >= 0) {
      entities.push(entityAt(`plant-peck-${id}`, "indicator", { x: anchor.x - 0.25, y: anchor.y - 0.25, elevation: anchor.elevation }, "haz_crow_peck_01" as AssetFrameId, {
        animation: "haz_crow_peck",
        stateToken: `peck-${crowPeckAt}`
      }));
    }
  }

  for (const player of asRecords(state["players"])) {
    const id = numberValue(player["id"]);
    const facing = compassFacing(stringValue(player["facing"]));
    entities.push(entityAt(`actor-${id}`, "actor", {
      x: numberValue(player["x"]) / FIXED_POINT_PER_TILE - .5,
      y: numberValue(player["y"]) / FIXED_POINT_PER_TILE - .5
    }, "char_p1_idle_se_01" as AssetFrameId, {
      animation: playerAnimation(player),
      facing,
      paletteSwap: `player${Math.max(1, Math.min(4, id))}`,
      opacity: booleanValue(player["left"]) ? 0 : 1,
      // The token deliberately excludes lastClientSequence: every accepted command bumping it
      // restarted the current animation at frame one, pinning short action anims under rapid
      // input. Direction and action kind are what actually change the pose.
      stateToken: `${numberValue(player["moveX"])}-${numberValue(player["moveY"])}-${stringValue(asRecord(player["action"])?.["kind"], "none")}`
    }));
  }

  for (const device of asRecords(state["devices"])) {
    const id = numberValue(device["id"]);
    const tile = tileById.get(numberValue(device["tileId"], -1));
    if (tile === undefined) {
      continue;
    }
    const visual = deviceVisual(device);
    const anchor = stringValue(device["contentId"]) === "barrow_bot"
      ? { x: numberValue(device["barrowX"], numberValue(tile["x"])), y: numberValue(device["barrowY"], numberValue(tile["y"])), elevation: numberValue(tile["elevation"]) }
      : { x: numberValue(tile["x"]), y: numberValue(tile["y"]), elevation: numberValue(tile["elevation"]) };
    const act = deviceActByEntity.get(id);
    entities.push(entityAt(`device-${id}`, "device", anchor, visual.frame, {
      ...(visual.animation === undefined ? {} : { animation: visual.animation }),
      facing: compassFacing(stringValue(device["orientation"])),
      ...(act === undefined ? {} : { stateToken: `act-${act.tick}` })
    }));
    // FAB5-002: a device that just acted carries a short vfx pulse over its sprite — the
    // plant-aphids-<id> indicator precedent, offset toward the camera to keep the device
    // art readable. Water-type acts splash; the rest sparkle.
    if (act !== undefined) {
      const watering = act.detail === "device_watered" || act.detail === "beacon_pulse";
      entities.push(entityAt(`device-act-${id}`, "indicator", { x: anchor.x + 0.25, y: anchor.y + 0.25, elevation: anchor.elevation }, (watering ? "vfx_droplet_splash_f1" : "vfx_mature_sparkle_f1") as AssetFrameId, {
        animation: watering ? "vfx_droplet_splash" : "vfx_mature_sparkle",
        stateToken: `act-${act.tick}`
      }));
    }
  }

  for (const hazard of asRecords(state["hazards"])) {
    const id = numberValue(hazard["id"]);
    const numericTargetId = firstNumber(hazard["targetTileIds"]);
    const tile = tileById.get(numericTargetId) ?? tileById.get(numberValue(hazard["hailTargetTileId"], -1));
    if (tile === undefined) {
      continue;
    }
    const contentId = stringValue(hazard["contentId"]);
    const visual = hazardVisual(contentId);
    const anchor = { x: numberValue(tile["x"]), y: numberValue(tile["y"]), elevation: numberValue(tile["elevation"]) };
    entities.push(entityAt(`hazard-${id}`, "hazard", anchor, visual.frame, { ...(visual.animation === undefined ? {} : { animation: visual.animation }), stateToken: stringValue(hazard["phase"]) }));
    if (stringValue(hazard["phase"]) !== "resolved") {
      urgentTargets.push(anchor);
    }
  }

  for (const pickup of asRecords(state["pickups"])) {
    const id = numberValue(pickup["id"]);
    const tile = tileById.get(numberValue(pickup["tileId"], -1));
    if (tile === undefined) {
      continue;
    }
    const moonmelon = stringValue(pickup["kind"]) === "moonmelon";
    entities.push(entityAt(`pickup-${id}`, "pickup", { x: numberValue(tile["x"]), y: numberValue(tile["y"]), elevation: numberValue(tile["elevation"]) }, requiredEnvironmentFrame(moonmelon ? "moonmelon_pickup" : "hazard_salvage")));
  }

  const shared = asRecord(state["shared"]) ?? {};
  const quota = asRecord(shared["quota"]);
  const phase = stringValue(shared["phase"]);
  const localDraft = asRecord(state["draft"]);
  const localPlayer = localPlayerId === undefined
    ? undefined
    : asRecords(state["players"]).find((player) => numberValue(player["id"], -1) === localPlayerId);
  const localOffer = localDraft === undefined || localPlayerId === undefined
    ? undefined
    : asRecords(localDraft["offers"]).find((offer) => numberValue(offer["playerId"], -1) === localPlayerId);
  const hand = asRecord(localOffer?.["hand"]);
  const almanac = asRecord(state["almanac"]);
  const runId = stringValue(state["runId"]);
  const generation = numberValue(quota?.["generation"], 1);
  const focus = focusedPlot(state, localPlayerId, tiles);
  // Bench proximity mirrors the kernel's `nearBench` gate (floor-to-tile Chebyshev distance)
  // so the Bench screen can explain remote-shopping refusals before the command is sent.
  const benchTile = tiles.find((tile) => stringValue(tile["kind"]) === "bench");
  const nearBench = localPlayer === undefined || benchTile === undefined
    ? undefined
    : Math.max(
      Math.abs(Math.floor(numberValue(localPlayer["x"]) / FIXED_POINT_PER_TILE) - numberValue(benchTile["x"])),
      Math.abs(Math.floor(numberValue(localPlayer["y"]) / FIXED_POINT_PER_TILE) - numberValue(benchTile["y"]))
    ) <= CONTENT_TUNING.effects.benchReachTiles;
  const gardenTick = numberValue(state["gardenTick"], snapshot.gardenTick);
  const phaseClock = phase === "draft" || phase === "golden_hour" ? snapshot.tick : gardenTick;
  const phaseEndTick = phase === "draft"
    ? numberValue(localDraft?.["endsTick"])
    : phase === "festival"
      ? numberValue(quota?.["festivalEndsGardenTick"])
      : phase === "golden_hour"
        ? numberValue(quota?.["goldenHourEndsTick"])
        : numberValue(quota?.["generationEndsGardenTick"]);
  const secondsRemaining = phaseEndTick > phaseClock
    ? Math.ceil((phaseEndTick - phaseClock) / 20)
    : 0;
  const playerRecords = asRecords(state["players"]);
  const playerReadModels = playerRecords.map((player) => {
    const generatedStats = asRecord(player["generatedStats"]);
    return {
      id: numberValue(player["id"], -1),
      connected: booleanValue(player["connected"]),
      afk: booleanValue(player["afk"]),
      shelved: booleanValue(player["shelved"]),
      left: booleanValue(player["left"]),
      amber: bigintString(player["amber"]),
      canCharges: numberValue(player["canCharges"]),
      cards: asStrings(player["cards"]),
      bloomHarvested: bigintString(generatedStats?.["bloomHarvested"]),
      plantsRescued: numberValue(generatedStats?.["plantsRescued"]),
      rotShoveled: numberValue(generatedStats?.["rotShoveled"]),
      tierThreeOrHigherHarvests: numberValue(generatedStats?.["tierThreeOrHigherHarvests"]),
      withersDuringHail: numberValue(generatedStats?.["withersDuringHail"]),
      carriedPickup: numberValue(player["carriedPickupId"], -1) >= 0
    };
  }).filter((player) => player.id > 0);
  const hazardReadModels = asRecords(state["hazards"]).map((hazard) => {
    const startsAt = numberValue(hazard["startsGardenTick"]);
    const endsAt = numberValue(hazard["endsGardenTick"]);
    const hailImpact = numberValue(hazard["hailImpactGardenTick"], -1);
    return {
      id: numberValue(hazard["id"], -1),
      contentId: stringValue(hazard["contentId"]),
      phase: stringValue(hazard["phase"]),
      ...(startsAt > gardenTick ? { secondsUntilStart: Math.ceil((startsAt - gardenTick) / 20) } : {}),
      ...(endsAt > gardenTick ? { secondsUntilEnd: Math.ceil((endsAt - gardenTick) / 20) } : {}),
      targetCount: asRecords(hazard["targetTileIds"]).length || (Array.isArray(hazard["targetTileIds"]) ? hazard["targetTileIds"].length : 0),
      ...(hailImpact >= gardenTick && hailImpact >= 0 ? { hailImpactSeconds: Math.ceil((hailImpact - gardenTick) / 20) } : {})
    };
  }).filter((hazard) => hazard.id >= 0);
  const deviceReadModels = asRecords(state["devices"]).map((device) => {
    const expiresAt = numberValue(device["expiresGardenTick"], -1);
    const rechargeAt = numberValue(device["rechargeGardenTick"], 0);
    return {
      entityId: numberValue(device["id"], -1),
      contentId: stringValue(device["contentId"]),
      placedByPlayerId: numberValue(device["placedByPlayerId"], -1),
      ...(rechargeAt > gardenTick ? { secondsUntilRecharge: Math.ceil((rechargeAt - gardenTick) / 20) } : {}),
      temporary: expiresAt >= 0,
      ...(asRecord(shared["lastLargeSpendUndo"])?.["kind"] === "device" && numberValue(asRecord(shared["lastLargeSpendUndo"])?.["entityId"], -1) === numberValue(device["id"], -2) && numberValue(asRecord(shared["lastLargeSpendUndo"])?.["expiresTick"], -1) >= snapshot.tick ? { pendingUndo: true } : {})
    };
  }).filter((device) => device.entityId >= 0 && device.contentId.length > 0);
  const expansionReadModels = asRecords(map["expansionGroups"]).map((group) => ({
    id: numberValue(group["id"], -1),
    biomeId: stringValue(group["biomeId"], "meadow"),
    purchased: booleanValue(group["purchased"]),
    purchaseIndex: numberValue(group["purchaseIndex"]),
    tileCount: Array.isArray(group["tileIds"]) ? group["tileIds"].length : 0
  })).filter((group) => group.id >= 0);
  const recentEvents = eventRecords
    // Move-accept bookkeeping is transport truth, not player-facing news: every direction
    // change would otherwise print "asked the garden to move" in the feedback ticker.
    .filter((event) => !(stringValue(event["kind"]) === "command_accepted" && stringValue(event["detail"]).startsWith("move@")))
    .sort((left, right) => numberValue(left["sequence"]) - numberValue(right["sequence"]))
    .slice(-24)
    .map(eventModel);
  const currentPlayerTile = localPlayer === undefined
    ? undefined
    : tiles
      .map((tile) => ({ tile, distance: Math.abs(numberValue(tile["x"]) - Math.round(numberValue(localPlayer["x"]) / FIXED_POINT_PER_TILE)) + Math.abs(numberValue(tile["y"]) - Math.round(numberValue(localPlayer["y"]) / FIXED_POINT_PER_TILE)) }))
      .sort((left, right) => left.distance - right.distance)[0]?.tile;
  const plantRecords = asRecords(state["plants"]);
  const plantCounts = plantRecords.reduce<{ mature: number; growing: number; withered: number }>((counts, plant) => {
    const condition = stringValue(plant["condition"]);
    if (condition === "mature") counts.mature += 1;
    else if (condition === "growing") counts.growing += 1;
    else if (condition === "withered") counts.withered += 1;
    return counts;
  }, { mature: 0, growing: 0, withered: 0 });
  const rotTiles = tiles.filter((tile) => numberValue(tile["rotLevel"]) > 0).length;
  const harvestWindowTicks = 20 * 20;
  const harvestedRecently = eventRecords
    .filter((event) => {
      const age = snapshot.tick - numberValue(event["tick"]);
      return stringValue(event["kind"]) === "plant_harvested" && age >= 0 && age <= harvestWindowTicks;
    })
    .reduce((total, event) => total + safeBigInt(event["amount"]), 0n);
  const harvestRatePerSecond = (harvestedRecently / 20n).toString(10);
  const localCards = localPlayer === undefined ? [] : asStrings(localPlayer["cards"]);
  const activeHazards = hazardReadModels.filter((hazard) => hazard.phase !== "resolved");
  const rawUndo = asRecord(shared["lastLargeSpendUndo"]);
  const undoExpiresAt = numberValue(rawUndo?.["expiresTick"], -1);
  const undoKind = stringValue(rawUndo?.["kind"]);
  const largeSpendUndo: PresentationReadModel["largeSpendUndo"] = rawUndo === undefined || undoExpiresAt < snapshot.tick || (undoKind !== "device" && undoKind !== "expansion")
    ? undefined
    : {
      id: numberValue(rawUndo["id"], -1),
      kind: undoKind as "device" | "expansion",
      cost: bigintString(rawUndo["cost"]),
      secondsRemaining: Math.max(0, Math.ceil((undoExpiresAt - snapshot.tick) / 20))
    };
  const catchUpOffers = localPlayer === undefined
    ? []
    : (Array.isArray(localPlayer["catchUpOffers"])
      ? localPlayer["catchUpOffers"].map((offer) => asStrings(offer as WireValue)).filter((offer) => offer.length > 0)
      : []);

  return {
    kind: "presentation",
    schemaRevision: snapshot.schemaRevision,
    tick: snapshot.tick,
    ...(runId.length === 0 ? {} : { runId: runId as RunId }),
    ...(localPlayerId === undefined ? {} : { localPlayerId: localPlayerId as PlayerId }),
    worldBounds: worldBounds(tiles),
    entities,
    biome: stringValue(currentPlayerTile?.["biomeId"] ?? tiles[0]?.["biomeId"], "meadow"),
    availableSeedIds: availablePlants(new Set(asStrings(state["unlockedContentIds"]))).map((plant) => plant.id),
    ...(focus === undefined ? {} : { focusedPlot: focus }),
    ...(nearBench === undefined ? {} : { nearBench }),
    hud: {
      bloom: stringValue(shared["bloom"], "0"),
      ...(localPlayer === undefined ? {} : { amber: bigintString(localPlayer["amber"]) }),
      quota: stringValue(quota?.["target"], "0"),
      grossHarvest: stringValue(quota?.["grossHarvest"], "0"),
      generation,
      vitalityMilli: numberValue(shared["vitalityMilli"], 100_000),
      phase,
      phaseLabel: phaseLabel(phase, generation),
      phaseSecondsRemaining: secondsRemaining,
      quotaProgressBps: ratioBasisPoints(stringValue(quota?.["grossHarvest"], "0"), stringValue(quota?.["target"], "0")),
      quotaMet: (phase === "active" || phase === "endless") && safeBigInt(stringValue(quota?.["grossHarvest"], "0")) >= safeBigInt(stringValue(quota?.["target"], "0")),
      quotaGraceBps: numberValue(quota?.["currentGraceBps"]),
      rotTiles,
      witheredPlants: plantCounts.withered,
      growingPlants: plantCounts.growing,
      maturePlants: plantCounts.mature,
      harvestRatePerSecond,
      activeHazards: activeHazards.map((hazard) => hazard.contentId),
      eventSequence: numberValue(state["eventSequence"]) as EventSequence
    },
    players: playerReadModels,
    hazards: hazardReadModels,
    teamDevices: deviceReadModels,
    expansions: expansionReadModels,
    recentEvents,
    currentBiome: stringValue(currentPlayerTile?.["biomeId"] ?? tiles[0]?.["biomeId"], "meadow"),
    ...(localPlayer === undefined ? {} : {
      activeCardIds: localCards.filter((cardId) => ACTIVE_CARD_IDS.has(cardId)),
      ownedDevices: deviceReadModels
        .filter((device) => device.placedByPlayerId === localPlayerId)
        .map((device) => ({ entityId: device.entityId, contentId: device.contentId }))
        .filter((device) => device.entityId >= 0 && device.contentId.length > 0)
    }),
    ...(largeSpendUndo === undefined || largeSpendUndo.id < 0 ? {} : { largeSpendUndo }),
    ...(catchUpOffers.length === 0 ? {} : { catchUpOffers }),
    ...(hand === undefined ? {} : {
      draft: {
        generation,
        cards: asStrings(hand["cards"]),
        rerollsUsed: numberValue(hand["rerollsUsed"]),
        freeRerollsRemaining: numberValue(hand["freeRerollsRemaining"]),
        secondsRemaining: Math.max(0, Math.ceil((numberValue(localDraft?.["endsTick"]) - snapshot.tick) / 20)),
        resolved: booleanValue(localOffer?.["resolved"])
      }
    }),
    ...((phase === "won" || phase === "collapsed") ? {
      outcome: {
        kind: phase === "won" ? "won" as const : "collapsed" as const,
        generation,
        grossBloom: stringValue(shared["totalGrossBloomHarvested"], "0"),
        unlockFacts: asStrings(almanac?.["unlockFacts"]),
        plants: asStrings(almanac?.["plantMatured"]),
        cards: asStrings(almanac?.["cardsPicked"]),
        biomes: asStrings(almanac?.["biomesVisited"]),
        hazards: asStrings(almanac?.["hazardsSurvived"]),
        phase,
        reason: stringValue(eventRecords.find((event) => stringValue(event["kind"]) === (phase === "won" ? "run_won" : "run_collapsed"))?.["detail"]),
        players: playerReadModels,
        seedCategory: stringValue(state["seedCategory"]),
        ...(stringValue(state["seedCategory"]) === "daily" ? { dailyIdentity: `daily:${stringValue(state["normalizedSeed"])}` } : {})
      }
    } : {}),
    urgentTargets
  };
}

function withReconciliation(snapshot: CanonicalSnapshotWire, reconciliation: LocalAvatarReconciliation): CanonicalSnapshotWire {
  const state = cloneRecord(snapshot.state);
  const players = asRecords(state["players"]).map((player) => {
    if (numberValue(player["id"], -1) !== reconciliation.playerId) {
      return player;
    }
    return {
      ...cloneRecord(player),
      x: reconciliation.x,
      y: reconciliation.y,
      facing: reconciliation.facing,
      lastClientSequence: reconciliation.lastConsumedClientSeq
    } as WireRecord;
  });
  state["players"] = players;
  return { ...snapshot, state };
}

function predictedSnapshot(
  snapshot: CanonicalSnapshotWire,
  playerId: number | undefined,
  pending: readonly PendingMovement[]
): CanonicalSnapshotWire {
  if (playerId === undefined || pending.length === 0) {
    return snapshot;
  }
  const state = cloneRecord(snapshot.state);
  state["players"] = asRecords(state["players"]).map((player) => {
    if (numberValue(player["id"], -1) !== playerId) {
      return player;
    }
    let x = numberValue(player["x"]);
    let y = numberValue(player["y"]);
    let facing = stringValue(player["facing"], "south");
    for (const input of pending) {
      const units = Math.max(1, Math.floor(LOCAL_PREDICTION_UNITS * Math.min(10_000, Math.max(1, input.magnitudeBps)) / 10_000));
      x += input.moveX * units;
      y += input.moveY * units;
      if (input.moveX > 0) facing = "east";
      else if (input.moveX < 0) facing = "west";
      else if (input.moveY > 0) facing = "south";
      else if (input.moveY < 0) facing = "north";
    }
    return { ...cloneRecord(player), x, y, facing } as WireRecord;
  });
  return { ...snapshot, state };
}

/** Keeps the network baseline canonical while yielding an overlay for local-avatar prediction only. */
export class ClientPresentationStore {
  #snapshot: CanonicalSnapshotWire | undefined;
  #serverSeq = 0;
  #localPlayerId: number | undefined;
  // Reconciliation is an authority-provided display correction. It must never alter the stored
  // canonical baseline, because the next checksum-verified delta is based on that exact state.
  #reconciliation: LocalAvatarReconciliation | undefined;
  #events: WireRunEvent[] = [];
  #eventSequences = new Set<number>();

  get serverSeq(): number {
    return this.#serverSeq;
  }

  get snapshot(): CanonicalSnapshotWire | undefined {
    return this.#snapshot;
  }

  reset(): void {
    this.#snapshot = undefined;
    this.#serverSeq = 0;
    this.#localPlayerId = undefined;
    this.#reconciliation = undefined;
    this.#events = [];
    this.#eventSequences.clear();
  }

  setLocalPlayer(playerId: number): void {
    this.#localPlayerId = playerId;
  }

  replace(snapshot: CanonicalSnapshotWire, serverSeq: number, reconciliation?: LocalAvatarReconciliation, events: readonly WireRunEvent[] = []): PresentationStoreUpdate {
    if (!verifyCanonicalSnapshot(snapshot as unknown as import("@plantboy/sim").CanonicalRunSnapshot)) {
      throw new Error("Authority snapshot checksum mismatch");
    }
    this.recordEvents(events);
    this.#snapshot = snapshot;
    this.#reconciliation = reconciliation;
    this.#serverSeq = serverSeq;
    return this.current();
  }

  applyDelta(
    serverSeq: number,
    baseServerSeq: number,
    snapshotSeq: number,
    tick: number,
    patch: StateDeltaPatch,
    reconciliation: LocalAvatarReconciliation,
    checksum: string,
    events: readonly WireRunEvent[] = []
  ): PresentationStoreUpdate | undefined {
    if (this.#snapshot === undefined || this.#serverSeq !== baseServerSeq) {
      return undefined;
    }
    const canonical = applyStateDelta(this.#snapshot, patch, snapshotSeq, tick, checksum);
    if (!verifyCanonicalSnapshot(canonical as unknown as import("@plantboy/sim").CanonicalRunSnapshot)) {
      return undefined;
    }
    this.recordEvents(events);
    this.#snapshot = canonical;
    this.#reconciliation = reconciliation;
    this.#serverSeq = serverSeq;
    return this.current();
  }

  current(pending: readonly PendingMovement[] = []): PresentationStoreUpdate {
    if (this.#snapshot === undefined) {
      throw new Error("A full authority snapshot is required before presentation");
    }
    const reconciledSnapshot = this.#reconciliation === undefined
      ? this.#snapshot
      : withReconciliation(this.#snapshot, this.#reconciliation);
    const displaySnapshot = predictedSnapshot(reconciledSnapshot, this.#localPlayerId, pending);
    return {
      snapshot: displaySnapshot,
      readModel: presentationFromCanonicalSnapshot(displaySnapshot, this.#localPlayerId, this.#events)
    };
  }

  private recordEvents(events: readonly WireRunEvent[]): void {
    for (const event of events) {
      if (event.sequence <= 0 || this.#eventSequences.has(event.sequence)) {
        continue;
      }
      this.#eventSequences.add(event.sequence);
      this.#events.push(event);
    }
    this.#events.sort((left, right) => left.sequence - right.sequence);
    while (this.#events.length > 128) {
      const removed = this.#events.shift();
      if (removed !== undefined) {
        this.#eventSequences.delete(removed.sequence);
      }
    }
  }
}
