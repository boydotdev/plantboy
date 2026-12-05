import {
  CONTENT_CATALOG,
  CONTENT_TUNING,
  biomeDefinition,
  hazardDefinition,
  plantDefinition
} from "@plantboy/content";
import type { HazardContentId } from "@plantboy/contracts";
import { BASIS_POINTS, chebyshevDistance, fixedToTile } from "./fixed.js";
import { creditBloom } from "./economy.js";
import type { HazardState, RunPlayer, RunState, TileState } from "./model.js";
import { addRot, hasHazardProtectionAt, regressPlantOneStage } from "./plants.js";
import { drawInteger, randomStreamByLabel } from "./random.js";
import {
  addFact,
  emitEvent,
  hasTeamCard,
  nextEntityId,
  sortedHazards,
  sortedPlants,
  tileById
} from "./state.js";
import { scarecrowProtectsTile } from "./devices.js";

function hazardDurationTicks(contentId: HazardContentId): number {
  switch (hazardDefinition(contentId).behavior) {
    case "drought_snap":
      return CONTENT_TUNING.hazards.droughtTicks;
    case "rot_bloom":
      return CONTENT_TUNING.hazards.rotBloomTicks;
    case "hailstorm":
      return CONTENT_TUNING.hazards.hailTicks;
    case "crow_raid":
      return CONTENT_TUNING.hazards.crowTicks;
    case "aphid_swarm":
      return CONTENT_TUNING.hazards.aphidTicks;
    case "gnawer_mole":
      return CONTENT_TUNING.hazards.moleTicks;
  }
}

function adjustedDurationTicks(state: RunState, contentId: HazardContentId): number {
  const base = hazardDurationTicks(contentId);
  const hasStormCellar = hasTeamCard(state, "storm_cellar");
  return hasStormCellar ? Math.max(1, Math.floor(base * CONTENT_TUNING.hazards.stormCellarDurationBps / BASIS_POINTS)) : base;
}

function ashlandFrequencyBps(state: RunState): number {
  const ashlandCount = state.map.tiles.filter((tile) => biomeDefinition(tile.biomeId).behavior === "ashland").length;
  const additionalBps = CONTENT_TUNING.hazards.ashlandHazardFrequencyBps - BASIS_POINTS;
  return BASIS_POINTS + Math.floor(ashlandCount * additionalBps / state.map.tiles.length);
}

function normalHazardCadence(state: RunState): number {
  const generation = state.shared.quota.generation;
  const unscaled = CONTENT_TUNING.hazards.lateCadenceTicks + Math.max(0, CONTENT_TUNING.effects.lateCadenceGeneration - generation) * CONTENT_TUNING.hazards.cadenceStepTicks;
  return Math.max(1, Math.floor(unscaled * BASIS_POINTS / ashlandFrequencyBps(state)));
}

export function scheduleHazardsForGeneration(state: RunState): void {
  const generation = state.shared.quota.generation;
  state.shared.hazardCountThisGeneration = 0;
  if (generation < CONTENT_TUNING.hazards.firstHazardGeneration) {
    state.shared.nextHazardGardenTick = Number.MAX_SAFE_INTEGER;
  } else if (generation === CONTENT_TUNING.hazards.firstHazardGeneration) {
    state.shared.nextHazardGardenTick = state.gardenTick + CONTENT_TUNING.hazards.generationThreeFirstHazardOffsetTicks;
  } else {
    state.shared.nextHazardGardenTick = state.gardenTick + normalHazardCadence(state);
  }
}

function eligibleHazardIds(state: RunState): HazardContentId[] {
  const weights = new Map<HazardContentId, number>();
  for (const hazard of CONTENT_CATALOG.hazards) {
    weights.set(hazard.id, 1);
  }
  for (const tile of state.map.tiles) {
    const biome = biomeDefinition(tile.biomeId);
    weights.set(biome.hazardBias, (weights.get(biome.hazardBias) ?? 0) + 1);
  }
  const expanded: HazardContentId[] = [];
  for (const [id, weight] of [...weights.entries()].sort(([left], [right]) => left.localeCompare(right))) {
    for (let count = 0; count < weight; count += 1) {
      expanded.push(id);
    }
  }
  return expanded;
}

function targetTiles(state: RunState, count: number, predicate: (tile: TileState) => boolean): TileState[] {
  const candidates = state.map.tiles.filter(predicate).sort((left, right) => left.id - right.id);
  const stream = randomStreamByLabel(state.streams, "hazards.targets");
  const selected: TileState[] = [];
  const mutable = [...candidates];
  while (selected.length < count && mutable.length > 0) {
    const tile = mutable.splice(drawInteger(stream, mutable.length), 1)[0];
    if (tile !== undefined) {
      selected.push(tile);
    }
  }
  return selected;
}

function targetPlantTiles(state: RunState, count: number, matureOnly: boolean): TileState[] {
  const plants = sortedPlants(state)
    .filter((plant) => plant.condition !== "withered" && (!matureOnly || plant.condition === "mature"))
    .map((plant) => tileById(state, plant.tileId))
    .filter((tile): tile is TileState => tile !== undefined)
    .filter((tile) => !scarecrowProtectsTile(state, tile));
  const stream = randomStreamByLabel(state.streams, "hazards.targets");
  const selected: TileState[] = [];
  const mutable = [...plants];
  while (selected.length < count && mutable.length > 0) {
    const tile = mutable.splice(drawInteger(stream, mutable.length), 1)[0];
    if (tile !== undefined) {
      selected.push(tile);
    }
  }
  return selected;
}

function createHazard(state: RunState, contentId: HazardContentId): HazardState | undefined {
  if (state.hazards.filter((hazard) => hazard.phase !== "resolved").length >= CONTENT_TUNING.map.maxHazardActors) {
    return undefined;
  }
  const hazard: HazardState = {
    id: nextEntityId(state),
    contentId,
    targetTileIds: [],
    createdGardenTick: state.gardenTick,
    startsGardenTick: state.gardenTick + CONTENT_TUNING.hazards.telegraphTicks,
    endsGardenTick: state.gardenTick + CONTENT_TUNING.hazards.telegraphTicks + adjustedDurationTicks(state, contentId),
    phase: "telegraph",
    affectedPlantIds: [],
    witherCountAtStart: state.plants.filter((plant) => plant.condition === "withered").length
  };
  state.hazards.push(hazard);
  emitEvent(state, "hazard_telegraph", { entityId: hazard.id, contentId, detail: "five_second_telegraph" });
  return hazard;
}

function chooseNextHazard(state: RunState): HazardContentId {
  const stream = randomStreamByLabel(state.streams, "hazards.schedule");
  const candidates = eligibleHazardIds(state);
  const selected = candidates[drawInteger(stream, candidates.length)];
  if (selected === undefined) {
    throw new Error("Hazard roster must remain non-empty");
  }
  return selected;
}

function scheduleNextHazard(state: RunState): void {
  state.shared.hazardCountThisGeneration += 1;
  if (state.shared.phase === "festival") {
    state.shared.nextHazardGardenTick = state.gardenTick + CONTENT_TUNING.hazards.festivalHazardCadenceTicks;
    return;
  }
  if (state.shared.quota.generation === CONTENT_TUNING.hazards.firstHazardGeneration && state.shared.hazardCountThisGeneration >= CONTENT_TUNING.hazards.generationThreeHazards) {
    state.shared.nextHazardGardenTick = Number.MAX_SAFE_INTEGER;
    return;
  }
  state.shared.nextHazardGardenTick = state.gardenTick + normalHazardCadence(state);
}

function firstInfestableAphidPlant(state: RunState) {
  return sortedPlants(state).find((plant) => {
    if (plant.condition === "withered" || plantDefinition(plant.contentId).behavior === "prickleberry") {
      return false;
    }
    const tile = tileById(state, plant.tileId);
    return tile !== undefined && !scarecrowProtectsTile(state, tile);
  });
}

function activateAphids(state: RunState, hazard: HazardState): boolean {
  const stream = randomStreamByLabel(state.streams, "hazards.targets");
  const count = CONTENT_TUNING.hazards.aphidMinimum + drawInteger(stream, CONTENT_TUNING.hazards.aphidMaximum - CONTENT_TUNING.hazards.aphidMinimum + 1);
  for (const tile of targetPlantTiles(state, count, false)) {
    const plant = tile.plantId === undefined ? undefined : state.plants.find((candidate) => candidate.id === tile.plantId);
    if (plant === undefined || plantDefinition(plant.contentId).behavior === "prickleberry") {
      if (plant !== undefined && plantDefinition(plant.contentId).behavior === "prickleberry") {
        creditBloom(state, BigInt(CONTENT_TUNING.hazards.prickleberryPestBloom));
      }
      continue;
    }
    plant.aphids += 1;
    hazard.affectedPlantIds.push(plant.id);
  }
  if (hazard.affectedPlantIds.length === 0) {
    // Preserve the original target draws above, then fall back without another draw when those
    // draws happened to land only on pest-eating Prickleberries. This guarantees honest
    // counterplay while keeping the hazard target stream aligned for every later hazard.
    const fallback = firstInfestableAphidPlant(state);
    if (fallback !== undefined) {
      fallback.aphids += 1;
      hazard.affectedPlantIds.push(fallback.id);
    }
  }
  return hazard.affectedPlantIds.length > 0;
}

function activateCrowRaid(state: RunState, hazard: HazardState): void {
  const stream = randomStreamByLabel(state.streams, "hazards.targets");
  const count = CONTENT_TUNING.hazards.crowMinimum + drawInteger(stream, CONTENT_TUNING.hazards.crowMaximum - CONTENT_TUNING.hazards.crowMinimum + 1);
  for (const tile of targetPlantTiles(state, count, true)) {
    const plant = tile.plantId === undefined ? undefined : state.plants.find((candidate) => candidate.id === tile.plantId);
    if (plant !== undefined) {
      plant.crowPeckAtGardenTick = state.gardenTick + CONTENT_TUNING.hazards.crowPeckTicks;
      hazard.affectedPlantIds.push(plant.id);
    }
  }
}

function activateRotBloom(state: RunState, hazard: HazardState): void {
  for (const tile of targetTiles(state, CONTENT_TUNING.effects.rotBloomTiles, (candidate) => candidate.rotLevel === 0 && candidate.plantId === undefined)) {
    if (addRot(state, tile)) {
      hazard.affectedPlantIds.push(tile.id);
    }
  }
}

function activateMole(state: RunState, hazard: HazardState): void {
  const stream = randomStreamByLabel(state.streams, "hazards.targets");
  const count = CONTENT_TUNING.hazards.moleMinimum + drawInteger(stream, CONTENT_TUNING.hazards.moleMaximum - CONTENT_TUNING.hazards.moleMinimum + 1);
  for (const tile of targetTiles(state, count, (candidate) => {
    if (candidate.kind !== "plot" || candidate.locked || candidate.molehill) {
      return false;
    }
    const plant = candidate.plantId === undefined ? undefined : state.plants.find((entry) => entry.id === candidate.plantId);
    return plant === undefined || plantDefinition(plant.contentId).behavior !== "prickleberry";
  })) {
    tile.molehill = true;
    tile.molehillTaps = 0;
    hazard.affectedPlantIds.push(tile.id);
  }
}

function scheduleHailImpact(state: RunState, hazard: HazardState): void {
  const candidates = state.map.tiles
    .filter((tile) => !tile.locked && (tile.kind === "ground" || tile.kind === "plot"))
    .sort((left, right) => left.id - right.id);
  if (candidates.length === 0) {
    return;
  }
  const stream = randomStreamByLabel(state.streams, "hazards.targets");
  const target = candidates[drawInteger(stream, candidates.length)];
  if (target === undefined) {
    return;
  }
  hazard.hailTargetTileId = target.id;
  hazard.hailImpactGardenTick = state.gardenTick + CONTENT_TUNING.hazards.hailImpactTelegraphTicks;
  emitEvent(state, "hazard_telegraph", { entityId: hazard.id, contentId: hazard.contentId, tile: { x: target.x, y: target.y }, detail: "hail_impact_shadow" });
}

function activateHazard(state: RunState, hazard: HazardState): void {
  hazard.phase = "active";
  switch (hazardDefinition(hazard.contentId).behavior) {
    case "aphid_swarm":
      if (!activateAphids(state, hazard)) {
        // A resolved hazard is removed at the end of this same hazard step. With no
        // hazard_started event and no active state, the UI never presents squash copy without
        // a target. The count/target draws above still keep later deterministic outcomes aligned.
        resolveHazard(state, hazard, "no_eligible_plants");
        return;
      }
      break;
    case "crow_raid":
      activateCrowRaid(state, hazard);
      break;
    case "rot_bloom":
      activateRotBloom(state, hazard);
      break;
    case "gnawer_mole":
      activateMole(state, hazard);
      break;
    case "hailstorm":
      scheduleHailImpact(state, hazard);
      break;
    case "drought_snap":
      break;
  }
  emitEvent(state, "hazard_started", { entityId: hazard.id, contentId: hazard.contentId });
}

function advanceCrowPecks(state: RunState, hazard: HazardState): void {
  for (const plantId of hazard.affectedPlantIds) {
    const plant = state.plants.find((candidate) => candidate.id === plantId);
    if (plant !== undefined && plant.crowPeckAtGardenTick !== undefined && state.gardenTick >= plant.crowPeckAtGardenTick) {
      plant.yieldPenaltyBps = CONTENT_TUNING.effects.crowYieldBps;
      plant.crowPeckAtGardenTick = undefined;
      emitEvent(state, "hazard_resolved", { entityId: hazard.id, contentId: hazard.contentId, detail: "crow_stole_half_yield" });
    }
  }
}

function advanceHail(state: RunState, hazard: HazardState): void {
  if (hazard.hailTargetTileId === undefined || hazard.hailImpactGardenTick === undefined || state.gardenTick < hazard.hailImpactGardenTick) {
    return;
  }
  const target = tileById(state, hazard.hailTargetTileId);
  if (target !== undefined) {
    const plant = target.plantId === undefined ? undefined : state.plants.find((candidate) => candidate.id === target.plantId);
    if (plant !== undefined && plant.condition !== "withered") {
      if (!hasHazardProtectionAt(state, target)) {
        regressPlantOneStage(state, plant);
      }
    } else if (target.resource === undefined && target.plantId === undefined) {
      target.resource = "ice_crystal";
      emitEvent(state, "hazard_resolved", { entityId: hazard.id, contentId: hazard.contentId, tile: { x: target.x, y: target.y }, detail: "hail_ice_crystal" });
    }
  }
  hazard.hailTargetTileId = undefined;
  hazard.hailImpactGardenTick = undefined;
  if (state.gardenTick + CONTENT_TUNING.hazards.hailImpactTelegraphTicks < hazard.endsGardenTick) {
    scheduleHailImpact(state, hazard);
  }
}

function resolveHazard(state: RunState, hazard: HazardState, detail?: string): void {
  hazard.phase = "resolved";
  if (hazard.contentId === "hailstorm" && state.shared.quota.generation >= CONTENT_TUNING.effects.hailstormUnlockGeneration && state.plants.filter((plant) => plant.condition === "withered").length === hazard.witherCountAtStart) {
    state.almanac.hailstormGenSixZeroWithers = true;
  }
  addFact(state.almanac.hazardsSurvived, hazard.contentId);
  emitEvent(state, "hazard_resolved", {
    entityId: hazard.id,
    contentId: hazard.contentId,
    ...(detail === undefined ? {} : { detail })
  });
}

export function advanceHazards(state: RunState): void {
  if ((state.shared.phase === "active" || state.shared.phase === "endless" || state.shared.phase === "festival") && state.gardenTick >= state.shared.nextHazardGardenTick) {
    const forced = state.shared.phase === "festival"
      ? CONTENT_CATALOG.hazards[state.shared.hazardCountThisGeneration % CONTENT_CATALOG.hazards.length]?.id
      : undefined;
    createHazard(state, forced ?? chooseNextHazard(state));
    scheduleNextHazard(state);
  }
  for (const hazard of [...sortedHazards(state)]) {
    if (hazard.phase === "telegraph" && state.gardenTick >= hazard.startsGardenTick) {
      activateHazard(state, hazard);
    }
    if (hazard.phase === "active") {
      if (hazard.contentId === "crow_raid") {
        advanceCrowPecks(state, hazard);
      }
      if (hazard.contentId === "hailstorm") {
        advanceHail(state, hazard);
      }
      if (state.gardenTick >= hazard.endsGardenTick) {
        resolveHazard(state, hazard);
      }
    }
  }
  const resolved = state.hazards.filter((hazard) => hazard.phase === "resolved");
  for (const hazard of resolved) {
    const index = state.hazards.findIndex((candidate) => candidate.id === hazard.id);
    if (index >= 0) {
      state.hazards.splice(index, 1);
    }
  }
}

export function applyBlight(state: RunState): void {
  state.shared.vitalityMilli = Math.max(0, state.shared.vitalityMilli - CONTENT_TUNING.vitality.blightHitMilli);
  const stream = randomStreamByLabel(state.streams, "hazards.targets");
  const count = CONTENT_TUNING.hazards.blightRotMinimum + drawInteger(stream, CONTENT_TUNING.hazards.blightRotMaximum - CONTENT_TUNING.hazards.blightRotMinimum + 1);
  const edgeTiles = state.map.tiles
    .filter((tile) => tile.plantId === undefined && tile.rotLevel === 0)
    .sort((left, right) => Math.max(Math.abs(right.x), Math.abs(right.y)) - Math.max(Math.abs(left.x), Math.abs(left.y)) || left.id - right.id);
  const selected = targetTiles(state, count, (tile) => edgeTiles.some((edge) => edge.id === tile.id));
  for (const tile of selected) {
    addRot(state, tile);
  }
  emitEvent(state, "vitality_changed", { amount: BigInt(CONTENT_TUNING.vitality.blightHitMilli), detail: "blight" });
}

export function shooHazards(state: RunState, player: RunPlayer): number {
  let cleared = 0;
  for (const hazard of state.hazards) {
    if (hazard.phase !== "active" || (hazard.contentId !== "aphid_swarm" && hazard.contentId !== "crow_raid")) {
      continue;
    }
    for (const plantId of [...hazard.affectedPlantIds]) {
      const plant = state.plants.find((candidate) => candidate.id === plantId);
      const tile = plant === undefined ? undefined : tileById(state, plant.tileId);
      if (plant === undefined || tile === undefined || chebyshevDistance(fixedToTile(player.x), fixedToTile(player.y), tile.x, tile.y) > CONTENT_TUNING.effects.shooRadiusTiles) {
        continue;
      }
      if (hazard.contentId === "aphid_swarm") {
        plant.aphids = 0;
      } else {
        plant.crowPeckAtGardenTick = undefined;
      }
      hazard.affectedPlantIds.splice(hazard.affectedPlantIds.indexOf(plantId), 1);
      cleared += 1;
    }
  }
  return cleared;
}

export function stompMolehill(state: RunState, tile: TileState, player: RunPlayer): boolean {
  if (!tile.molehill || tile.molehillTaps < 2) {
    return false;
  }
  tile.molehill = false;
  tile.molehillTaps = 0;
  const mole = state.hazards.find((hazard) => hazard.contentId === "gnawer_mole" && hazard.affectedPlantIds.includes(tile.id));
  if (mole !== undefined) {
    mole.affectedPlantIds.splice(mole.affectedPlantIds.indexOf(tile.id), 1);
    if (mole.affectedPlantIds.length === 0) {
      creditBloom(state, BigInt(CONTENT_TUNING.hazards.moleBloomPerGeneration * state.shared.quota.generation));
      emitEvent(state, "hazard_resolved", { playerId: player.id, entityId: mole.id, contentId: mole.contentId, detail: "mole_stomp_reward" });
    }
  }
  return true;
}
