import { CONTENT_TUNING, deviceDefinition, plantDefinition } from "@plantboy/content";
import { chebyshevDistance } from "./fixed.js";
import { compostValue, creditBloom, seedCostForPlant, spendBloom } from "./economy.js";
import { bankPickup, harvestPlant } from "./harvest.js";
import type { DeviceOrientation, DeviceState, RunPlayer, RunState, TileState } from "./model.js";
import { createPlant, waterPlant } from "./plants.js";
import {
  deviceById,
  emitEvent,
  nextEntityId,
  sortedDevices,
  sortedPlants,
  tileById
} from "./state.js";
import { hasTeamCard } from "./state.js";
import { isDevicePendingUndo } from "./undo.js";

function isDroughtActive(state: RunState): boolean {
  return state.hazards.some((hazard) => hazard.phase === "active" && hazard.contentId === "drought_snap");
}

function footprintFor(state: RunState, tile: TileState, contentId: DeviceState["contentId"]): TileState[] | undefined {
  if (contentId !== "world_tree") {
    return [tile];
  }
  const coordinates = [
    { x: tile.x, y: tile.y },
    { x: tile.x + 1, y: tile.y },
    { x: tile.x, y: tile.y + 1 },
    { x: tile.x + 1, y: tile.y + 1 }
  ];
  const tiles = coordinates.map((coordinate) => state.map.tiles.find((candidate) => candidate.x === coordinate.x && candidate.y === coordinate.y));
  if (tiles.some((candidate) => candidate === undefined)) {
    return undefined;
  }
  return tiles as TileState[];
}

function canOccupyFootprint(tiles: readonly TileState[], contentId: DeviceState["contentId"]): boolean {
  return tiles.every((tile) => {
    if (tile.locked || tile.deviceId !== undefined || tile.plantId !== undefined || tile.molehill) {
      return false;
    }
    return contentId === "world_tree" ? tile.kind === "ground" : tile.kind === "ground" || tile.kind === "plot";
  });
}

function baseInterval(contentId: DeviceState["contentId"]): number {
  switch (contentId) {
    case "sprinkler_totem":
    case "pocket_sprinkler":
      return CONTENT_TUNING.devices.sprinklerIntervalTicks;
    case "drip_line":
      return CONTENT_TUNING.devices.dripIntervalTicks;
    case "seed_slinger":
      return CONTENT_TUNING.devices.seedSlingerIntervalTicks;
    case "harvest_gnome":
      return CONTENT_TUNING.devices.harvestGnomeIntervalTicks;
    case "compost_bin":
      return CONTENT_TUNING.devices.compostIntervalTicks;
    case "barrow_bot":
      return CONTENT_TUNING.devices.barrowIntervalTicks;
    case "scarecrow":
    case "bloom_beacon":
      return Number.MAX_SAFE_INTEGER;
    case "world_tree":
      return CONTENT_TUNING.devices.sprinklerIntervalTicks;
    default:
      throw new RangeError(`Unknown automation device ${contentId}`);
  }
}

function intervalFor(state: RunState, contentId: DeviceState["contentId"]): number {
  const base = baseInterval(contentId);
  return hasTeamCard(state, "gnome_union")
    ? Math.max(1, Math.floor(base * CONTENT_TUNING.devices.gnomeUnionIntervalBps / 10_000))
    : base;
}

function radiusFor(state: RunState, device: DeviceState): number {
  if (device.contentId === "pocket_sprinkler") {
    return 1 + (hasTeamCard(state, "gnome_union") ? CONTENT_TUNING.devices.gnomeUnionExtraRadius : 0);
  }
  if (device.contentId === "world_tree") {
    return CONTENT_TUNING.effects.worldTreeRadiusTiles;
  }
  const base = deviceDefinition(device.contentId).radius;
  return base + (hasTeamCard(state, "gnome_union") ? CONTENT_TUNING.devices.gnomeUnionExtraRadius : 0);
}

export function createDevice(
  state: RunState,
  contentId: DeviceState["contentId"],
  tile: TileState,
  playerId: number,
  purchaseIndex: number,
  orientation: DeviceOrientation,
  expiresGardenTick?: number
): DeviceState | undefined {
  if (state.devices.length >= CONTENT_TUNING.map.maxDevices) {
    return undefined;
  }
  const footprint = footprintFor(state, tile, contentId);
  if (footprint === undefined || !canOccupyFootprint(footprint, contentId)) {
    return undefined;
  }
  const device: DeviceState = {
    id: nextEntityId(state),
    contentId,
    tileId: tile.id,
    footprintTileIds: footprint.map((candidate) => candidate.id),
    placedByPlayerId: playerId,
    purchaseIndex,
    orientation,
    nextActGardenTick: state.gardenTick + intervalFor(state, contentId),
    ...(expiresGardenTick === undefined ? {} : { expiresGardenTick }),
    rechargeGardenTick: 0,
    storedRot: false,
    ...(contentId === "barrow_bot" ? { barrowX: tile.x, barrowY: tile.y } : {})
  };
  for (const footprintTile of footprint) {
    footprintTile.deviceId = device.id;
  }
  state.devices.push(device);
  return device;
}

export function removeDevice(state: RunState, device: DeviceState): void {
  const index = state.devices.findIndex((candidate) => candidate.id === device.id);
  if (index >= 0) {
    state.devices.splice(index, 1);
  }
  for (const tileId of device.footprintTileIds) {
    const tile = tileById(state, tileId);
    if (tile?.deviceId === device.id) {
      tile.deviceId = undefined;
    }
  }
}

export function moveDevice(state: RunState, deviceId: number, target: TileState, orientation: DeviceOrientation): boolean {
  const device = deviceById(state, deviceId);
  if (device === undefined) {
    return false;
  }
  const footprint = footprintFor(state, target, device.contentId);
  if (footprint === undefined || !canOccupyFootprint(footprint, device.contentId)) {
    return false;
  }
  for (const tileId of device.footprintTileIds) {
    const oldTile = tileById(state, tileId);
    if (oldTile?.deviceId === device.id) {
      oldTile.deviceId = undefined;
    }
  }
  for (const tile of footprint) {
    tile.deviceId = device.id;
  }
  // Tile/footprint identifiers are intentionally immutable, so a repack becomes replacement.
  const replacement: DeviceState = {
    ...device,
    tileId: target.id,
    footprintTileIds: footprint.map((tile) => tile.id),
    orientation
  };
  const index = state.devices.findIndex((candidate) => candidate.id === device.id);
  if (index >= 0) {
    state.devices[index] = replacement;
  }
  return true;
}

function plantsInRange(state: RunState, device: DeviceState, predicate: (plant: RunState["plants"][number]) => boolean): RunState["plants"] {
  const origin = tileById(state, device.tileId);
  if (origin === undefined) {
    return [];
  }
  const radius = radiusFor(state, device);
  return sortedPlants(state).filter((plant) => {
    const tile = tileById(state, plant.tileId);
    return tile !== undefined && chebyshevDistance(origin.x, origin.y, tile.x, tile.y) <= radius && predicate(plant);
  });
}

function plantsInDripLine(state: RunState, device: DeviceState): RunState["plants"] {
  const origin = tileById(state, device.tileId);
  if (origin === undefined) {
    return [];
  }
  const horizontal = device.orientation === "east" || device.orientation === "west";
  return sortedPlants(state).filter((plant) => {
    const tile = tileById(state, plant.tileId);
    if (tile === undefined) {
      return false;
    }
    return horizontal
      ? tile.y === origin.y && Math.abs(tile.x - origin.x) <= CONTENT_TUNING.effects.dripLineHalfLength
      : tile.x === origin.x && Math.abs(tile.y - origin.y) <= CONTENT_TUNING.effects.dripLineHalfLength;
  });
}

function isProtectedByScarecrow(state: RunState, tile: TileState): boolean {
  return state.devices.some((device) => {
    if (device.contentId !== "scarecrow" || isDevicePendingUndo(state, device.id)) {
      return false;
    }
    const origin = tileById(state, device.tileId);
    return origin !== undefined && chebyshevDistance(origin.x, origin.y, tile.x, tile.y) <= radiusFor(state, device);
  });
}

export function scarecrowProtectsTile(state: RunState, tile: TileState): boolean {
  return isProtectedByScarecrow(state, tile);
}

/**
 * FAB5-002: every device act announces itself with the acting device's entity and content ID,
 * mirroring the barrow/beacon `action_completed` shape. Purely additive on existing event
 * vocabulary (free-string `detail`), so no wire schema revision is required, and emission is
 * driven only by deterministic sim state.
 */
function emitDeviceAct(state: RunState, device: DeviceState, detail: string, tile?: TileState): void {
  emitEvent(state, "action_completed", {
    entityId: device.id,
    contentId: device.contentId,
    ...(tile === undefined ? {} : { tile: { x: tile.x, y: tile.y } }),
    detail
  });
}

function runSprinkler(state: RunState, device: DeviceState): void {
  const target = plantsInRange(state, device, (plant) => plant.condition === "thirsty" || plant.condition === "wilting")[0];
  if (target !== undefined && waterPlant(state, target, false)) {
    emitDeviceAct(state, device, "device_watered", tileById(state, target.tileId));
  }
}

function runDripLine(state: RunState, device: DeviceState): void {
  for (const plant of plantsInDripLine(state, device)) {
    if (plant.condition === "thirsty" || plant.condition === "wilting") {
      if (waterPlant(state, plant, false, undefined, "drip")) {
        emitDeviceAct(state, device, "device_watered", tileById(state, plant.tileId));
      }
    }
  }
}

function runSeedSlinger(state: RunState, device: DeviceState): void {
  const origin = tileById(state, device.tileId);
  if (origin === undefined) {
    return;
  }
  const target = state.map.tiles
    .filter((tile) => tile.kind === "plot" && !tile.locked && tile.plantId === undefined && tile.deviceId === undefined && tile.rotLevel === 0 && tile.lastPlantContentId !== undefined && chebyshevDistance(origin.x, origin.y, tile.x, tile.y) <= radiusFor(state, device))
    .sort((left, right) => left.id - right.id)[0];
  if (target?.lastPlantContentId === undefined || plantDefinition(target.lastPlantContentId).tier > 2) {
    return;
  }
  const cost = seedCostForPlant(state, target.lastPlantContentId, false);
  if (spendBloom(state, cost)) {
    if (createPlant(state, target.lastPlantContentId, target, device.placedByPlayerId, cost, false) !== undefined) {
      emitDeviceAct(state, device, "device_planted", target);
    }
  }
}

function runHarvestGnome(state: RunState, device: DeviceState): void {
  const target = plantsInRange(state, device, (plant) => plant.condition === "mature")[0];
  if (target === undefined) {
    return;
  }
  const tile = tileById(state, target.tileId);
  harvestPlant(state, target, undefined, true);
  // harvestPlant declines silently on a missing tile; attribute only a real harvest.
  if (tile !== undefined && !state.plants.some((candidate) => candidate.id === target.id)) {
    emitDeviceAct(state, device, "device_harvested", tile);
  }
}

function runCompostBin(state: RunState, device: DeviceState): void {
  const target = plantsInRange(state, device, (plant) => plant.condition === "withered")[0];
  if (target === undefined) {
    return;
  }
  const tile = tileById(state, target.tileId);
  if (tile === undefined) {
    return;
  }
  creditBloom(state, compostValue(target));
  const index = state.plants.findIndex((candidate) => candidate.id === target.id);
  if (index >= 0) {
    state.plants.splice(index, 1);
  }
  tile.plantId = undefined;
  emitEvent(state, "plant_harvested", { entityId: target.id, contentId: target.contentId, detail: "composted" });
  emitDeviceAct(state, device, "device_composted", tile);
}

function barrowNextTile(state: RunState, fromX: number, fromY: number, to: TileState): TileState | undefined {
  const coordinateKey = (x: number, y: number): string => `${x},${y}`;
  const tilesByCoordinate = new Map(
    state.map.tiles
      .filter((tile) => !tile.locked)
      .map((tile) => [coordinateKey(tile.x, tile.y), tile] as const)
  );
  const start = tilesByCoordinate.get(coordinateKey(fromX, fromY));
  if (start === undefined || !tilesByCoordinate.has(coordinateKey(to.x, to.y))) {
    return undefined;
  }
  const queue: Array<{ readonly tile: TileState; readonly firstStep?: TileState }> = [{ tile: start }];
  const visited = new Set<number>([start.id]);
  for (let index = 0; index < queue.length; index += 1) {
    const current = queue[index];
    if (current === undefined) continue;
    for (const neighbor of [
      tilesByCoordinate.get(coordinateKey(current.tile.x, current.tile.y - 1)),
      tilesByCoordinate.get(coordinateKey(current.tile.x + 1, current.tile.y)),
      tilesByCoordinate.get(coordinateKey(current.tile.x, current.tile.y + 1)),
      tilesByCoordinate.get(coordinateKey(current.tile.x - 1, current.tile.y))
    ].filter((tile): tile is TileState => tile !== undefined).sort((left, right) => left.id - right.id)) {
      if (visited.has(neighbor.id)) continue;
      const firstStep = current.firstStep ?? neighbor;
      if (neighbor.id === to.id) {
        return firstStep;
      }
      visited.add(neighbor.id);
      queue.push({ tile: neighbor, firstStep });
    }
  }
  return undefined;
}

/** The Barrow Bot travels one traversable map tile per act, picks up at the source, then banks at Bencho. */
function runBarrowBot(state: RunState, device: DeviceState): void {
  const home = tileById(state, device.tileId);
  if (home === undefined) {
    return;
  }
  const x = device.barrowX ?? home.x;
  const y = device.barrowY ?? home.y;
  const carried = device.carriedPickupId === undefined
    ? undefined
    : state.pickups.find((pickup) => pickup.id === device.carriedPickupId && pickup.carriedByDeviceId === device.id);
  if (device.carriedPickupId !== undefined && carried === undefined) {
    device.carriedPickupId = undefined;
  }
  type BarrowTarget = {
    readonly pickup: RunState["pickups"][number];
    readonly tile: TileState;
    readonly next: TileState | undefined;
  };
  const target: BarrowTarget | undefined = carried === undefined
    ? state.pickups
      .filter((pickup) => pickup.carriedByPlayerId === undefined && pickup.carriedByDeviceId === undefined)
      .sort((left, right) => left.id - right.id)
      .map((pickup) => {
        const tile = tileById(state, pickup.tileId);
        const next = tile === undefined || (x === tile.x && y === tile.y) ? undefined : barrowNextTile(state, x, y, tile);
        return { pickup, tile, next };
      })
      .find((entry): entry is BarrowTarget =>
        entry.tile !== undefined && (x === entry.tile.x && y === entry.tile.y || entry.next !== undefined))
    : (() => {
      const tile = state.map.tiles.find((candidate) => candidate.kind === "bench");
      return tile === undefined ? undefined : {
        pickup: carried,
        tile,
        next: x === tile.x && y === tile.y ? undefined : barrowNextTile(state, x, y, tile)
      };
    })();
  if (target === undefined) {
    return;
  }
  if (x === target.tile.x && y === target.tile.y) {
    if (carried === undefined) {
      target.pickup.carriedByDeviceId = device.id;
      device.carriedPickupId = target.pickup.id;
      emitEvent(state, "action_completed", { entityId: device.id, detail: "barrow_pickup" });
    } else if (bankPickup(state, carried, undefined) > 0n) {
      device.carriedPickupId = undefined;
      emitEvent(state, "action_completed", { entityId: device.id, detail: "barrow_banked" });
    }
    return;
  }
  const next = target.next ?? barrowNextTile(state, x, y, target.tile);
  if (next !== undefined) {
    device.barrowX = next.x;
    device.barrowY = next.y;
    emitEvent(state, "action_completed", { entityId: device.id, detail: "barrow_step" });
  }
}

function runWorldTree(state: RunState, device: DeviceState): void {
  for (const plant of plantsInRange(state, device, (plant) => plant.condition === "thirsty" || plant.condition === "wilting")) {
    if (waterPlant(state, plant, false)) {
      emitDeviceAct(state, device, "device_watered", tileById(state, plant.tileId));
    }
  }
}

function runDevice(state: RunState, device: DeviceState): void {
  if (device.expiresGardenTick !== undefined && state.gardenTick >= device.expiresGardenTick) {
    removeDevice(state, device);
    return;
  }
  if (state.gardenTick < device.nextActGardenTick) {
    return;
  }
  const droughtDisabled = device.contentId === "sprinkler_totem" || device.contentId === "pocket_sprinkler" || device.contentId === "drip_line";
  if (!(droughtDisabled && isDroughtActive(state))) {
    switch (device.contentId) {
      case "sprinkler_totem":
      case "pocket_sprinkler":
        runSprinkler(state, device);
        break;
      case "drip_line":
        runDripLine(state, device);
        break;
      case "seed_slinger":
        runSeedSlinger(state, device);
        break;
      case "harvest_gnome":
        runHarvestGnome(state, device);
        break;
      case "compost_bin":
        runCompostBin(state, device);
        break;
      case "barrow_bot":
        runBarrowBot(state, device);
        break;
      case "world_tree":
        runWorldTree(state, device);
        break;
      case "scarecrow":
      case "bloom_beacon":
        break;
    }
  }
  device.nextActGardenTick = state.gardenTick + intervalFor(state, device.contentId);
}

export function advanceDevices(state: RunState): void {
  for (const device of [...sortedDevices(state)]) {
    if (isDevicePendingUndo(state, device.id)) {
      continue;
    }
    runDevice(state, device);
  }
}

export function activateBloomBeacon(state: RunState, device: DeviceState, player: RunPlayer): boolean {
  if (
    device.contentId !== "bloom_beacon" ||
    state.gardenTick < device.rechargeGardenTick ||
    isDevicePendingUndo(state, device.id)
  ) {
    return false;
  }
  for (const plant of sortedPlants(state)) {
    if (plant.condition === "thirsty" || plant.condition === "wilting") {
      waterPlant(state, plant, false);
    }
  }
  state.shared.beaconProtectionUntilGardenTick = state.gardenTick + CONTENT_TUNING.plantHealth.beaconProtectionTicks;
  device.rechargeGardenTick = state.gardenTick + CONTENT_TUNING.devices.bloomBeaconRechargeTicks;
  emitEvent(state, "action_completed", { playerId: player.id, entityId: device.id, contentId: "bloom_beacon", detail: "beacon_pulse" });
  return true;
}

export function storeRotInNearbyCompost(state: RunState, tile: TileState): boolean {
  const device = sortedDevices(state).find((candidate) => {
    if (candidate.contentId !== "compost_bin" || candidate.storedRot || isDevicePendingUndo(state, candidate.id)) {
      return false;
    }
    const origin = tileById(state, candidate.tileId);
    return origin !== undefined && chebyshevDistance(origin.x, origin.y, tile.x, tile.y) <= 1;
  });
  if (device === undefined) {
    return false;
  }
  device.storedRot = true;
  return true;
}
