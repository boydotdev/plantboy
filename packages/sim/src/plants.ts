import { CONTENT_TUNING, biomeDefinition, plantDefinition } from "@plantboy/content";
import type { PlantContentId } from "@plantboy/contracts";
import { BASIS_POINTS, chebyshevDistance, fixedToTile } from "./fixed.js";
import type { PlantState, RunPlayer, RunState, TileState } from "./model.js";
import { drawChanceBps, drawInteger, randomStreamByLabel } from "./random.js";
import {
  addFact,
  emitEvent,
  emitTelemetry,
  hasCard,
  hasTeamCard,
  nextEntityId,
  plantById,
  playerById,
  sortedPlants,
  tileById
} from "./state.js";
import { isDevicePendingUndo } from "./undo.js";

export function isPlantAlive(plant: PlantState): boolean {
  return plant.condition !== "withered";
}

export function isPlantMature(plant: PlantState): boolean {
  return plant.condition === "mature";
}

export function plantAtTile(state: RunState, tile: TileState): PlantState | undefined {
  return tile.plantId === undefined ? undefined : plantById(state, tile.plantId);
}

export function removePlant(state: RunState, plant: PlantState): void {
  const index = state.plants.findIndex((candidate) => candidate.id === plant.id);
  if (index >= 0) {
    state.plants.splice(index, 1);
  }
  const tile = tileById(state, plant.tileId);
  if (tile !== undefined && tile.plantId === plant.id) {
    tile.plantId = undefined;
  }
}

export function createPlant(
  state: RunState,
  plantId: PlantContentId,
  tile: TileState,
  plantedByPlayerId: number,
  seedCostPaid: bigint,
  overplanterCleanse: boolean
): PlantState | undefined {
  if (state.plants.length >= CONTENT_TUNING.map.maxPlants || tile.plantId !== undefined || tile.deviceId !== undefined || tile.kind !== "plot" || tile.locked) {
    return undefined;
  }
  const definition = plantDefinition(plantId);
  if (definition.behavior === "glowcap") {
    const hasAdjacentRot = state.map.tiles.some((candidate) => candidate.rotLevel > 0 && chebyshevDistance(tile.x, tile.y, candidate.x, candidate.y) <= 1);
    const biome = biomeDefinition(tile.biomeId).behavior;
    if (!hasAdjacentRot && biome !== "shadegrove" && biome !== "marsh") {
      return undefined;
    }
  }
  if (tile.rotLevel > 0 && !overplanterCleanse) {
    return undefined;
  }
  const plant: PlantState = {
    id: nextEntityId(state),
    contentId: plantId,
    plantedByPlayerId,
    tileId: tile.id,
    seedCostPaid,
    plantedGardenTick: state.gardenTick,
    condition: "growing",
    growthTicks: 0,
    growthRemainderBps: 0,
    waterGateIndex: 0,
    marshAutoWaterUsed: false,
    dripAutoWaterUsed: false,
    handTended: false,
    overplanterCleanse,
    yieldPenaltyBps: BASIS_POINTS,
    aphids: 0,
    lastWaterWasManual: false
  };
  state.plants.push(plant);
  tile.plantId = plant.id;
  tile.lastPlantContentId = plantId;
  return plant;
}

function plantTimerBps(state: RunState, plant: PlantState): number {
  const tile = tileById(state, plant.tileId);
  if (tile === undefined) {
    return BASIS_POINTS;
  }
  let timerBps = BASIS_POINTS;
  if (biomeDefinition(tile.biomeId).behavior === "frostfield") {
    timerBps = Math.floor(timerBps * CONTENT_TUNING.plantHealth.frostTimerBps / BASIS_POINTS);
  }
  return timerBps;
}

function hasHoneyrootProtection(state: RunState, plant: PlantState): boolean {
  const tile = tileById(state, plant.tileId);
  if (tile === undefined) {
    return false;
  }
  return state.plants.some((candidate) => {
    if (candidate.id === plant.id || candidate.condition === "withered" || plantDefinition(candidate.contentId).behavior !== "honeyroot_aura") {
      return false;
    }
    const candidateTile = tileById(state, candidate.tileId);
    return candidateTile !== undefined && chebyshevDistance(tile.x, tile.y, candidateTile.x, candidateTile.y) <= 1;
  });
}

function hasDripProtection(state: RunState, plant: PlantState): boolean {
  const tile = tileById(state, plant.tileId);
  if (tile === undefined) {
    return false;
  }
  return state.devices.some((device) => {
    if (device.contentId !== "drip_line" || isDevicePendingUndo(state, device.id)) {
      return false;
    }
    const deviceTile = tileById(state, device.tileId);
    if (deviceTile === undefined) {
      return false;
    }
    const horizontal = device.orientation === "east" || device.orientation === "west";
    return horizontal
      ? tile.y === deviceTile.y && Math.abs(tile.x - deviceTile.x) <= CONTENT_TUNING.effects.dripLineHalfLength
      : tile.x === deviceTile.x && Math.abs(tile.y - deviceTile.y) <= CONTENT_TUNING.effects.dripLineHalfLength;
  });
}

function activeDrought(state: RunState): boolean {
  return state.hazards.some((hazard) => hazard.phase === "active" && hazard.contentId === "drought_snap");
}

function thirstyGraceTicks(state: RunState, plant: PlantState): number {
  const tile = tileById(state, plant.tileId);
  let grace = CONTENT_TUNING.plantHealth.thirstyGraceTicks;
  if (hasTeamCard(state, "deep_roots")) {
    grace += CONTENT_TUNING.plantHealth.deepRootsGraceTicks;
  }
  if (hasHoneyrootProtection(state, plant)) {
    grace = Math.floor(grace * CONTENT_TUNING.effects.honeyrootGraceBps / BASIS_POINTS);
  }
  if (hasDripProtection(state, plant)) {
    grace = Math.floor(grace * CONTENT_TUNING.plantHealth.dripWiltGraceBps / BASIS_POINTS);
  }
  let drainBps = BASIS_POINTS;
  if (tile !== undefined && state.map.tiles.some((candidate) => candidate.rotLevel > 0 && chebyshevDistance(tile.x, tile.y, candidate.x, candidate.y) <= 1)) {
    drainBps = Math.floor(drainBps * CONTENT_TUNING.plantHealth.rotAdjacentWaterDrainBps / BASIS_POINTS);
  }
  if (plantDefinition(plant.contentId).behavior === "emberchili") {
    drainBps = Math.floor(drainBps * CONTENT_TUNING.plantHealth.emberchiliWaterDrainBps / BASIS_POINTS);
  }
  if (tile !== undefined && biomeDefinition(tile.biomeId).behavior === "sunscorch") {
    drainBps = Math.floor(drainBps * CONTENT_TUNING.effects.sunscorchWaterDrainBps / BASIS_POINTS);
  }
  if (activeDrought(state)) {
    drainBps = Math.floor(drainBps * CONTENT_TUNING.hazards.droughtWaterDrainBps / BASIS_POINTS);
  }
  if (hasTeamCard(state, "photosynthesis_overdrive")) {
    drainBps = Math.floor(drainBps * CONTENT_TUNING.effects.photosynthesisWaterDrainBps / BASIS_POINTS);
  }
  if (plant.aphids > 0) {
    drainBps = Math.floor(drainBps * CONTENT_TUNING.effects.aphidWaterDrainBps / BASIS_POINTS);
  }
  grace = Math.max(1, Math.floor(grace * BASIS_POINTS / drainBps));
  return Math.max(1, Math.floor(grace * plantTimerBps(state, plant) / BASIS_POINTS));
}

function wiltingDurationTicks(state: RunState, plant: PlantState): number {
  return Math.max(1, Math.floor(CONTENT_TUNING.plantHealth.wiltingTicks * plantTimerBps(state, plant) / BASIS_POINTS));
}

function growthRateBps(state: RunState, plant: PlantState): number {
  const tile = tileById(state, plant.tileId);
  let bps = BASIS_POINTS;
  if (tile?.weed === true) {
    bps = Math.floor(bps * CONTENT_TUNING.plantHealth.weedGrowthBps / BASIS_POINTS);
  }
  if (hasTeamCard(state, "photosynthesis_overdrive")) {
    bps = Math.floor(bps * CONTENT_TUNING.effects.photosynthesisGrowthBps / BASIS_POINTS);
  }
  if (tile !== undefined) {
    const biome = biomeDefinition(tile.biomeId).behavior;
    if (biome === "shadegrove" && plantDefinition(plant.contentId).behavior !== "glowcap") {
      bps = Math.floor(bps * CONTENT_TUNING.effects.shadegroveGrowthBps / BASIS_POINTS);
    }
    if (biome === "frostfield") {
      bps = Math.floor(bps * BASIS_POINTS / CONTENT_TUNING.plantHealth.frostTimerBps);
    }
    if (biome === "ashland" && state.map.tiles.some((candidate) => candidate.resource === "ember_vent" && chebyshevDistance(tile.x, tile.y, candidate.x, candidate.y) <= 1)) {
      bps = Math.floor(bps * CONTENT_TUNING.effects.emberVentGrowthBps / BASIS_POINTS);
    }
  }
  if (plant.aphids > 0) {
    return 0;
  }
  return bps;
}

function gateTicks(plant: PlantState): number {
  const definition = plantDefinition(plant.contentId);
  if (definition.waterings === 0) {
    return Number.MAX_SAFE_INTEGER;
  }
  return Math.floor(definition.growTicks * (plant.waterGateIndex + 1) / (definition.waterings + 1));
}

function makeThirsty(state: RunState, plant: PlantState): void {
  if (plantDefinition(plant.contentId).behavior === "frostfern") {
    plant.condition = "thirsty";
    plant.thirstyAtGardenTick = state.gardenTick;
    plant.wiltAtGardenTick = undefined;
    return;
  }
  plant.condition = "thirsty";
  plant.thirstyAtGardenTick = state.gardenTick;
  plant.wiltAtGardenTick = state.gardenTick + thirstyGraceTicks(state, plant);
  emitEvent(state, "plant_state_changed", { entityId: plant.id, contentId: plant.contentId, detail: "thirsty" });
  triggerChimebloom(state, plant);
}

export function waterPlant(state: RunState, plant: PlantState, manual: boolean, player?: RunPlayer, source: "drip" | "other" = "other"): boolean {
  if (plant.condition !== "thirsty" && plant.condition !== "wilting") {
    return false;
  }
  if (source === "drip" && plant.dripAutoWaterUsed) {
    return false;
  }
  const wasWilting = plant.condition === "wilting";
  const definition = plantDefinition(plant.contentId);
  plant.condition = "growing";
  plant.thirstyAtGardenTick = undefined;
  plant.wiltAtGardenTick = undefined;
  plant.witherAtGardenTick = undefined;
  if (plant.waterGateIndex < definition.waterings) {
    plant.waterGateIndex += 1;
  }
  if (source === "drip") {
    plant.dripAutoWaterUsed = true;
  }
  if (manual && plant.waterGateIndex >= definition.waterings) {
    plant.handTended = true;
    plant.lastWaterWasManual = true;
  }
  if (wasWilting && player !== undefined) {
    player.generatedStats.plantsRescued += 1;
  }
  emitEvent(state, "plant_state_changed", { entityId: plant.id, contentId: plant.contentId, detail: wasWilting ? "rescued" : "watered" });
  return true;
}

function witherPlant(state: RunState, plant: PlantState): void {
  const tile = tileById(state, plant.tileId);
  plant.condition = "withered";
  plant.witherAtGardenTick = state.gardenTick;
  plant.huskRotAtGardenTick = state.gardenTick + huskRotSpreadInterval(state, tile);
  plant.thirstyAtGardenTick = undefined;
  plant.wiltAtGardenTick = undefined;
  emitEvent(state, "plant_withered", { entityId: plant.id, contentId: plant.contentId });
  emitTelemetry(state, "wither", { plant: plant.contentId, cause_context: plant.aphids > 0 ? "aphids" : "neglect" });
  const owner = playerById(state, plant.plantedByPlayerId);
  if (owner !== undefined && state.hazards.some((hazard) => hazard.phase === "active" && hazard.contentId === "hailstorm")) {
    owner.generatedStats.withersDuringHail += 1;
  }
}

function huskRotSpreadInterval(state: RunState, tile: TileState | undefined): number {
  let ticks = CONTENT_TUNING.plantHealth.huskRotSpreadTicks;
  if (hasTeamCard(state, "mulch_layer")) {
    ticks = Math.floor(ticks * CONTENT_TUNING.effects.mulchRotSpreadIntervalBps / BASIS_POINTS);
  }
  if (tile !== undefined && biomeDefinition(tile.biomeId).behavior === "marsh") {
    ticks = Math.max(1, Math.floor(ticks * CONTENT_TUNING.effects.marshRotSpreadIntervalBps / BASIS_POINTS));
  }
  if (tile !== undefined && biomeDefinition(tile.biomeId).behavior === "frostfield") {
    ticks = Math.floor(ticks * CONTENT_TUNING.plantHealth.frostTimerBps / BASIS_POINTS);
  }
  return Math.max(1, ticks);
}

function advancePlantCondition(state: RunState, plant: PlantState): void {
  if (plant.condition === "withered") {
    if (plant.huskRotAtGardenTick !== undefined && state.gardenTick >= plant.huskRotAtGardenTick) {
      const tile = tileById(state, plant.tileId);
      if (tile !== undefined) {
        // A husk remains on its plot until a player or Compost Bin clears it. It seeds rot to
        // one adjacent eligible tile on each 15-second interval instead of disappearing into a
        // single rot tile, preserving the designed recovery pressure.
        spreadRotFrom(state, tile);
        plant.huskRotAtGardenTick += huskRotSpreadInterval(state, tile);
      }
    }
    return;
  }
  if (plant.condition === "thirsty") {
    if (state.shared.beaconProtectionUntilGardenTick > state.gardenTick || state.shared.activeGoldenHourUntilGardenTick > state.gardenTick) {
      return;
    }
    if (plant.wiltAtGardenTick !== undefined && state.gardenTick >= plant.wiltAtGardenTick) {
      plant.condition = "wilting";
      plant.witherAtGardenTick = state.gardenTick + wiltingDurationTicks(state, plant);
      emitEvent(state, "plant_state_changed", { entityId: plant.id, contentId: plant.contentId, detail: "wilting" });
      emitTelemetry(state, "wilt", { plant: plant.contentId, rescued: 0 });
    }
    return;
  }
  if (plant.condition === "wilting") {
    if (state.shared.beaconProtectionUntilGardenTick > state.gardenTick || state.shared.activeGoldenHourUntilGardenTick > state.gardenTick) {
      return;
    }
    if (plant.witherAtGardenTick !== undefined && state.gardenTick >= plant.witherAtGardenTick) {
      witherPlant(state, plant);
    }
  }
}

function advanceGrowingPlant(state: RunState, plant: PlantState): void {
  if (plant.condition !== "growing") {
    return;
  }
  const definition = plantDefinition(plant.contentId);
  const rate = growthRateBps(state, plant);
  plant.growthRemainderBps += rate;
  const gainedTicks = Math.floor(plant.growthRemainderBps / BASIS_POINTS);
  plant.growthRemainderBps %= BASIS_POINTS;
  plant.growthTicks = Math.min(definition.growTicks, plant.growthTicks + gainedTicks);
  if (plant.waterGateIndex < definition.waterings && plant.growthTicks >= gateTicks(plant)) {
    const tile = tileById(state, plant.tileId);
    if (tile !== undefined && biomeDefinition(tile.biomeId).behavior === "marsh" && !plant.marshAutoWaterUsed) {
      plant.waterGateIndex += 1;
      plant.marshAutoWaterUsed = true;
      emitEvent(state, "plant_state_changed", { entityId: plant.id, contentId: plant.contentId, detail: "marsh_self_water" });
    } else {
      makeThirsty(state, plant);
      return;
    }
  }
  if (plant.growthTicks >= definition.growTicks && plant.waterGateIndex >= definition.waterings) {
    plant.condition = "mature";
    const tile = tileById(state, plant.tileId);
    if (tile !== undefined && plant.overplanterCleanse) {
      clearRot(tile);
    }
    addFact(state.almanac.plantMatured, plant.contentId);
    emitEvent(state, "plant_state_changed", { entityId: plant.id, contentId: plant.contentId, detail: "mature" });
  }
}

export function advancePlants(state: RunState): void {
  for (const plant of [...sortedPlants(state)]) {
    advancePlantCondition(state, plant);
    advanceGrowingPlant(state, plant);
  }
  advanceRot(state);
  advanceWeeds(state);
}

function weedCandidates(state: RunState): TileState[] {
  return state.map.tiles
    .filter((tile) => tile.kind === "plot" && !tile.locked && !tile.weed && tile.rotLevel === 0 && !tile.molehill)
    .sort((left, right) => left.id - right.id);
}

function addWeed(state: RunState, tile: TileState): boolean {
  if (tile.weed || tile.rotLevel > 0 || tile.locked || tile.kind !== "plot") {
    return false;
  }
  tile.weed = true;
  emitEvent(state, "plant_state_changed", { tile: { x: tile.x, y: tile.y }, detail: "weed_grew" });
  return true;
}

export function clearWeed(tile: TileState): boolean {
  if (!tile.weed) {
    return false;
  }
  tile.weed = false;
  return true;
}

/** Ambient weeds use the predeclared named stream, never wall-clock randomness. */
function advanceWeeds(state: RunState): void {
  const stream = randomStreamByLabel(state.streams, "ambient.weeds");
  if (state.gardenTick > 0 && state.gardenTick % CONTENT_TUNING.plantHealth.weedSpawnIntervalTicks === 0) {
    const candidates = weedCandidates(state);
    if (candidates.length > 0) {
      const target = candidates[drawInteger(stream, candidates.length)];
      if (target !== undefined) {
        addWeed(state, target);
      }
    }
  }
}

export function addRot(state: RunState, tile: TileState): boolean {
  if (tile.rotLevel > 0 || (tile.plantId !== undefined && plantAtTile(state, tile)?.condition !== "withered")) {
    return false;
  }
  tile.rotLevel = 1;
  tile.rotSpreadAtGardenTick = state.gardenTick + rotSpreadInterval(state, tile);
  emitEvent(state, "rot_spread", { tile: { x: tile.x, y: tile.y }, detail: "spawn" });
  return true;
}

function rotSpreadInterval(state: RunState, source?: TileState): number {
  let ticks = CONTENT_TUNING.plantHealth.rotSpreadTicks;
  if (hasTeamCard(state, "mulch_layer")) {
    ticks = Math.floor(ticks * CONTENT_TUNING.effects.mulchRotSpreadIntervalBps / BASIS_POINTS);
  }
  if (state.hazards.some((hazard) => hazard.phase === "active" && hazard.contentId === "rot_bloom")) {
    ticks = Math.max(1, Math.floor(ticks * CONTENT_TUNING.effects.rotBloomSpreadIntervalBps / BASIS_POINTS));
  }
  if (source !== undefined && biomeDefinition(source.biomeId).behavior === "marsh") {
    ticks = Math.max(1, Math.floor(ticks * CONTENT_TUNING.effects.marshRotSpreadIntervalBps / BASIS_POINTS));
  }
  if (source !== undefined && biomeDefinition(source.biomeId).behavior === "frostfield") {
    ticks = Math.floor(ticks * CONTENT_TUNING.plantHealth.frostTimerBps / BASIS_POINTS);
  }
  return ticks;
}

export function clearRot(tile: TileState): boolean {
  if (tile.rotLevel === 0) {
    return false;
  }
  tile.rotLevel = 0;
  tile.rotSpreadAtGardenTick = undefined;
  return true;
}

export function spreadRotFrom(state: RunState, source: TileState): boolean {
  const candidates = state.map.tiles
    .filter((tile) => tile.id !== source.id && tile.rotLevel === 0 && chebyshevDistance(source.x, source.y, tile.x, tile.y) === 1)
    .filter((tile) => tile.plantId === undefined || plantAtTile(state, tile)?.condition === "withered")
    .sort((left, right) => left.id - right.id);
  if (candidates.length === 0) {
    return false;
  }
  const stream = randomStreamByLabel(state.streams, "rot.spread");
  const target = candidates[drawInteger(stream, candidates.length)];
  return target === undefined ? false : addRot(state, target);
}

function advanceRot(state: RunState): void {
  for (const tile of state.map.tiles) {
    if (tile.rotLevel === 0 || tile.rotSpreadAtGardenTick === undefined || state.gardenTick < tile.rotSpreadAtGardenTick) {
      continue;
    }
    spreadRotFrom(state, tile);
    tile.rotSpreadAtGardenTick += rotSpreadInterval(state, tile);
  }
}

export function regressPlantOneStage(state: RunState, plant: PlantState): void {
  const definition = plantDefinition(plant.contentId);
  const regression = Math.max(1, Math.ceil(definition.growTicks / CONTENT_TUNING.effects.plantStages));
  plant.growthTicks = Math.max(0, plant.growthTicks - regression);
  if (plant.condition === "mature") {
    plant.condition = "growing";
  }
  emitEvent(state, "plant_state_changed", { entityId: plant.id, contentId: plant.contentId, detail: "hail_regress" });
}

export function flingPuffbeanSeed(state: RunState, plant: PlantState): void {
  if (plantDefinition(plant.contentId).behavior !== "fling_seed") {
    return;
  }
  const stream = randomStreamByLabel(state.streams, "plants.spread");
  if (!drawChanceBps(stream, CONTENT_TUNING.effects.puffbeanFlingChanceBps)) {
    return;
  }
  const source = tileById(state, plant.tileId);
  if (source === undefined) {
    return;
  }
  const candidates = state.map.tiles
    .filter((tile) => tile.kind === "plot" && !tile.locked && tile.plantId === undefined && tile.rotLevel === 0 && chebyshevDistance(source.x, source.y, tile.x, tile.y) === 1)
    .sort((left, right) => left.id - right.id);
  const target = candidates.length === 0 ? undefined : candidates[drawInteger(stream, candidates.length)];
  if (target !== undefined) {
    createPlant(state, plant.contentId, target, plant.plantedByPlayerId, 0n, false);
  }
}

export function tryTwinSeed(state: RunState, player: RunPlayer, plant: PlantState): void {
  if (!hasCard(state, player, "twin_seeds")) {
    return;
  }
  const stream = randomStreamByLabel(state.streams, "plants.spread");
  if (!drawChanceBps(stream, CONTENT_TUNING.effects.twinSeedsChanceBps)) {
    return;
  }
  const source = tileById(state, plant.tileId);
  if (source === undefined) {
    return;
  }
  const candidates = state.map.tiles
    .filter((tile) => tile.kind === "plot" && !tile.locked && tile.plantId === undefined && (tile.rotLevel === 0 || hasCard(state, player, "overplanter")) && chebyshevDistance(source.x, source.y, tile.x, tile.y) === 1)
    .sort((left, right) => left.id - right.id);
  const target = candidates.length === 0 ? undefined : candidates[drawInteger(stream, candidates.length)];
  if (target !== undefined) {
    createPlant(state, plant.contentId, target, player.id, 0n, hasCard(state, player, "overplanter"));
  }
}

function triggerChimebloom(state: RunState, thirstyPlant: PlantState): void {
  const targetTile = tileById(state, thirstyPlant.tileId);
  if (targetTile === undefined) {
    return;
  }
  for (const chime of state.plants.filter((candidate) => plantDefinition(candidate.contentId).behavior === "chimebloom" && candidate.condition !== "withered")) {
    const chimeTile = tileById(state, chime.tileId);
    if (chimeTile === undefined || chebyshevDistance(chimeTile.x, chimeTile.y, targetTile.x, targetTile.y) > CONTENT_TUNING.effects.chimebloomRadiusTiles) {
      continue;
    }
    const owner = playerById(state, chime.plantedByPlayerId);
    if (owner !== undefined && hasCard(state, owner, "symphony_of_chimes") && owner.chimeNextGardenTick <= state.gardenTick) {
      const candidate = sortedPlants(state).find((plant) => plant.condition === "thirsty");
      if (candidate !== undefined && waterPlant(state, candidate, false)) {
        owner.chimeNextGardenTick = state.gardenTick + CONTENT_TUNING.draft.sympathyChimeCooldownTicks;
      }
    }
    emitEvent(state, "plant_state_changed", { entityId: chime.id, contentId: chime.contentId, detail: "chime" });
  }
}

export function clearAllRotAndHusks(state: RunState): void {
  for (const tile of state.map.tiles) {
    clearRot(tile);
  }
  for (const plant of [...state.plants]) {
    if (plant.condition === "withered") {
      removePlant(state, plant);
    }
  }
}

export function hasHazardProtectionAt(state: RunState, tile: TileState): boolean {
  return state.players.some((player) => player.parasolHeld && player.parasolUntilGardenTick > state.gardenTick && fixedToTile(player.x) === tile.x && fixedToTile(player.y) === tile.y);
}
