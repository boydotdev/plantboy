import { CONTENT_TUNING, biomeDefinition, plantDefinition } from "@plantboy/content";
import { chebyshevDistance, fixedToTile } from "./fixed.js";
import { bankHarvest, creditBloom, harvestYield } from "./economy.js";
import type { PickupState, PlantState, RunPlayer, RunState } from "./model.js";
import { drawChanceBps, randomStreamByLabel } from "./random.js";
import {
  emitEvent,
  nextEntityId,
  playerById,
  sortedPlants,
  tileById
} from "./state.js";
import { createPlant, flingPuffbeanSeed, removePlant, waterPlant } from "./plants.js";
import { hasCard, hasTeamCard } from "./state.js";

function amberChanceBps(state: RunState, plant: PlantState): number {
  const tile = tileById(state, plant.tileId);
  let chance = CONTENT_TUNING.economy.amberHarvestChanceBps;
  if (tile !== undefined && biomeDefinition(tile.biomeId).behavior === "ashland") {
    chance += CONTENT_TUNING.effects.ashlandAmberChanceBonusBps;
  }
  return Math.min(10_000, chance);
}

function awardAmberForHarvest(state: RunState, plant: PlantState, harvester: RunPlayer): void {
  const stream = randomStreamByLabel(state.streams, "drops.amber");
  if (drawChanceBps(stream, amberChanceBps(state, plant))) {
    harvester.amber += 1n;
    emitEvent(state, "plant_harvested", { playerId: harvester.id, entityId: plant.id, contentId: plant.contentId, detail: "amber_drop" });
  }
}

function beeLineWater(state: RunState, harvester: RunPlayer): void {
  if (!hasCard(state, harvester, "bee_line") || harvester.handHarvestCount % CONTENT_TUNING.draft.beeEveryHarvests !== 0) {
    return;
  }
  const nearest = sortedPlants(state)
    .filter((plant) => plant.condition === "thirsty" && tileById(state, plant.tileId) !== undefined)
    .sort((left, right) => {
      const leftTile = tileById(state, left.tileId);
      const rightTile = tileById(state, right.tileId);
      if (leftTile === undefined || rightTile === undefined) {
        return left.id - right.id;
      }
      const leftDistance = chebyshevDistance(fixedToTile(harvester.x), fixedToTile(harvester.y), leftTile.x, leftTile.y);
      const rightDistance = chebyshevDistance(fixedToTile(harvester.x), fixedToTile(harvester.y), rightTile.x, rightTile.y);
      return leftDistance - rightDistance || left.id - right.id;
    })[0];
  if (nearest !== undefined) {
    waterPlant(state, nearest, false);
  }
}

function replantPerennial(state: RunState, plant: PlantState): void {
  if (!hasTeamCard(state, "perennial_pact") || plantDefinition(plant.contentId).tier > 2) {
    return;
  }
  const tile = tileById(state, plant.tileId);
  if (tile !== undefined && tile.rotLevel === 0) {
    createPlant(state, plant.contentId, tile, plant.plantedByPlayerId, 0n, false);
  }
}

export function harvestPlant(
  state: RunState,
  plant: PlantState,
  harvester: RunPlayer | undefined,
  automated: boolean
): PickupState | undefined {
  if (plant.condition !== "mature") {
    return undefined;
  }
  const definition = plantDefinition(plant.contentId);
  const tile = tileById(state, plant.tileId);
  if (tile === undefined) {
    return undefined;
  }
  if (definition.behavior === "moonmelon") {
    const value = harvestYield(state, plant, harvester, automated);
    removePlant(state, plant);
    const pickup: PickupState = {
      id: nextEntityId(state),
      kind: "moonmelon",
      sourcePlantId: plant.id,
      tileId: tile.id,
      bloomValue: value,
      harvestedByPlayerId: harvester?.id ?? plant.plantedByPlayerId
    };
    state.pickups.push(pickup);
    emitEvent(state, "plant_harvested", {
      ...(harvester === undefined ? {} : { playerId: harvester.id }),
      entityId: plant.id,
      contentId: plant.contentId,
      detail: "moonmelon_dropped"
    });
    if (!automated && harvester !== undefined) {
      harvester.handHarvestCount += 1;
      harvester.generatedStats.tierThreeOrHigherHarvests += 1;
      awardAmberForHarvest(state, plant, harvester);
      beeLineWater(state, harvester);
    }
    return pickup;
  }

  const value = bankHarvest(state, plant, harvester, automated);
  removePlant(state, plant);
  emitEvent(state, "plant_harvested", {
    ...(harvester === undefined ? {} : { playerId: harvester.id }),
    entityId: plant.id,
    contentId: plant.contentId,
    amount: value
  });
  if (!automated && harvester !== undefined) {
    harvester.handHarvestCount += 1;
    awardAmberForHarvest(state, plant, harvester);
    beeLineWater(state, harvester);
  }
  flingPuffbeanSeed(state, plant);
  replantPerennial(state, plant);
  return undefined;
}

export function bankPickup(state: RunState, pickup: PickupState, player: RunPlayer | undefined): bigint {
  const index = state.pickups.findIndex((candidate) => candidate.id === pickup.id);
  if (
    index < 0 ||
    (pickup.carriedByPlayerId !== undefined && pickup.carriedByPlayerId !== player?.id) ||
    (pickup.carriedByDeviceId !== undefined && player !== undefined)
  ) {
    return 0n;
  }
  state.pickups.splice(index, 1);
  const carrier = state.players.find((candidate) => candidate.carriedPickupId === pickup.id);
  if (carrier !== undefined) {
    carrier.carriedPickupId = undefined;
  }
  creditBloom(state, pickup.bloomValue);
  state.shared.quota.grossHarvest += pickup.bloomValue;
  state.shared.totalGrossBloomHarvested += pickup.bloomValue;
  const recipient = player ?? playerById(state, pickup.harvestedByPlayerId);
  if (recipient !== undefined) {
    recipient.generatedStats.bloomHarvested += pickup.bloomValue;
  }
  emitEvent(state, "plant_harvested", {
    ...(recipient === undefined ? {} : { playerId: recipient.id }),
    entityId: pickup.id,
    amount: pickup.bloomValue,
    detail: "pickup_banked"
  });
  return pickup.bloomValue;
}

export function harvestConnectedMaturePlants(state: RunState, origin: PlantState, harvester: RunPlayer): void {
  if (!hasCard(state, harvester, "chain_harvest")) {
    return;
  }
  const seen = new Set<number>([origin.id]);
  const pending = [origin];
  while (pending.length > 0) {
    const current = pending.shift();
    if (current === undefined) {
      continue;
    }
    const tile = tileById(state, current.tileId);
    if (tile === undefined) {
      continue;
    }
    const neighbors = sortedPlants(state)
      .filter((candidate) => candidate.condition === "mature" && !seen.has(candidate.id))
      .filter((candidate) => {
        const candidateTile = tileById(state, candidate.tileId);
        return candidateTile !== undefined && chebyshevDistance(tile.x, tile.y, candidateTile.x, candidateTile.y) <= 1;
      });
    for (const neighbor of neighbors) {
      seen.add(neighbor.id);
      pending.push(neighbor);
      harvestPlant(state, neighbor, harvester, true);
    }
  }
}
