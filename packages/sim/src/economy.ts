import {
  CONTENT_TUNING,
  biomeDefinition,
  deviceDefinition,
  plantDefinition
} from "@plantboy/content";
import type { DeviceContentId, PlantContentId } from "@plantboy/contracts";
import { applyRatioHalfUp, chebyshevDistance, fixedToTile, multiplyRatios, powBigInt, ratio, roundHalfUp, type Ratio } from "./fixed.js";
import type { PlantState, RunPlayer, RunState } from "./model.js";
import { activePlayers, hasCard, hasTeamCard, playerById, tileById } from "./state.js";

export function quotaPlayerWeightBps(state: RunState, player: RunPlayer): number {
  if (player.shelved || player.afk || !player.connected) {
    return 0;
  }
  if (player.wakeRampStartedTick === undefined) {
    return CONTENT_TUNING.economy.quotaPlayerWeightBps;
  }
  const elapsed = Math.max(0, state.gardenTick - player.wakeRampStartedTick);
  return Math.min(
    CONTENT_TUNING.economy.quotaPlayerWeightBps,
    Math.floor(elapsed * CONTENT_TUNING.economy.quotaPlayerWeightBps / CONTENT_TUNING.multiplayer.wakeRampTicks)
  );
}

export function regularQuotaForGeneration(state: RunState, generation: number): bigint {
  if (!Number.isSafeInteger(generation) || generation < 1) {
    throw new RangeError("Generation must be a positive safe integer");
  }
  const exponent = generation - 1;
  const baseNumerator = BigInt(CONTENT_TUNING.economy.quotaBase) * powBigInt(BigInt(CONTENT_TUNING.economy.quotaGrowthNumerator), exponent);
  const baseDenominator = powBigInt(BigInt(CONTENT_TUNING.economy.quotaGrowthDenominator), exponent);
  const activeWeight = Math.max(
    CONTENT_TUNING.economy.quotaPlayerWeightBps,
    state.players.reduce((total, player) => total + quotaPlayerWeightBps(state, player), 0)
  );
  const playerMultiplierNumerator = BigInt(
    CONTENT_TUNING.economy.quotaMultiplayerBase * CONTENT_TUNING.economy.quotaPlayerWeightBps +
    CONTENT_TUNING.economy.quotaMultiplayerAdditionalPerPlayer * (activeWeight - CONTENT_TUNING.economy.quotaPlayerWeightBps)
  );
  const playerMultiplierDenominator = BigInt(CONTENT_TUNING.economy.quotaMultiplayerBase * CONTENT_TUNING.economy.quotaPlayerWeightBps);
  const ratios: Ratio[] = [
    { numerator: baseNumerator, denominator: baseDenominator },
    { numerator: playerMultiplierNumerator, denominator: playerMultiplierDenominator }
  ];
  if (hasTeamCard(state, "crown_of_seasons")) {
    ratios.push(ratio(CONTENT_TUNING.economy.crownOfSeasonsQuotaBps, 10_000));
  }
  if (state.shared.quota.currentGraceBps > 0) {
    ratios.push(ratio(10_000 - state.shared.quota.currentGraceBps, 10_000));
  }
  const combined = multiplyRatios(ratios);
  return roundHalfUp(combined.numerator, combined.denominator);
}

export function quotaForGeneration(state: RunState, generation: number): bigint {
  return regularQuotaForGeneration(state, generation) + state.shared.quota.carryover;
}

export function seedCostForPlant(state: RunState, plantId: PlantContentId, quickBuy: boolean): bigint {
  const plant = plantDefinition(plantId);
  const ratios: Ratio[] = [];
  if (hasTeamCard(state, "thrifty_pockets")) {
    ratios.push(ratio(CONTENT_TUNING.economy.thriftyPocketsBps, 10_000));
  }
  if (quickBuy) {
    ratios.push(ratio(CONTENT_TUNING.economy.quickBuyMarkupBps, 10_000));
  }
  if (ratios.length === 0) {
    return BigInt(plant.seedCost);
  }
  return applyRatioHalfUp(BigInt(plant.seedCost), multiplyRatios(ratios));
}

export function tierUnlockFee(state: RunState, plantId: PlantContentId, quickBuy = false): bigint {
  const plant = plantDefinition(plantId);
  if (plant.tier === 1 || state.unlockedTiers.includes(plant.tier)) {
    return 0n;
  }
  const fee = BigInt(plant.seedCost * CONTENT_TUNING.economy.tierUnlockFeeMultiplier);
  return quickBuy ? applyRatioHalfUp(fee, ratio(CONTENT_TUNING.economy.quickBuyMarkupBps, 10_000)) : fee;
}

export function deviceCost(state: RunState, deviceId: DeviceContentId, quickBuy: boolean): bigint {
  const definition = deviceDefinition(deviceId);
  const copies = state.devices.filter((device) => device.contentId === deviceId).length;
  const raw = BigInt(definition.baseCost) * powBigInt(BigInt(CONTENT_TUNING.economy.deviceCopyGrowthNumerator), copies);
  const denominator = powBigInt(BigInt(CONTENT_TUNING.economy.deviceCopyGrowthDenominator), copies);
  const withCopies = roundHalfUp(raw, denominator);
  return quickBuy
    ? applyRatioHalfUp(withCopies, ratio(CONTENT_TUNING.economy.quickBuyMarkupBps, 10_000))
    : withCopies;
}

export function expansionCost(state: RunState, expansionGroupId: number, quickBuy: boolean): bigint {
  const group = state.map.expansionGroups.find((candidate) => candidate.id === expansionGroupId);
  if (group === undefined) {
    throw new RangeError("Unknown expansion group");
  }
  const exponent = group.purchaseIndex;
  const raw = BigInt(CONTENT_TUNING.economy.expansionBaseCost) * powBigInt(BigInt(CONTENT_TUNING.economy.expansionGrowthNumerator), exponent);
  const denominator = powBigInt(BigInt(CONTENT_TUNING.economy.expansionGrowthDenominator), exponent);
  const ratios: Ratio[] = [{ numerator: raw, denominator }];
  if (biomeDefinition(group.biomeId).behavior === "sunscorch") {
    ratios.push(ratio(CONTENT_TUNING.effects.sunscorchExpansionBps, 10_000));
  }
  if (quickBuy) {
    ratios.push(ratio(CONTENT_TUNING.economy.quickBuyMarkupBps, 10_000));
  }
  const combined = multiplyRatios(ratios);
  return roundHalfUp(combined.numerator, combined.denominator);
}

export function canSpendBloom(state: RunState, amount: bigint): boolean {
  return amount >= 0n && state.shared.bloom >= amount;
}

export function spendBloom(state: RunState, amount: bigint): boolean {
  if (!canSpendBloom(state, amount)) {
    return false;
  }
  state.shared.bloom -= amount;
  return true;
}

export function creditBloom(state: RunState, amount: bigint): void {
  if (amount < 0n) {
    throw new RangeError("Bloom credits cannot be negative");
  }
  state.shared.bloom += amount;
  if (state.shared.bloom > state.shared.peakBloom) {
    state.shared.peakBloom = state.shared.bloom;
  }
}

function sunpetalNeighbors(state: RunState, plant: PlantState): number {
  const tile = tileById(state, plant.tileId);
  if (tile === undefined) {
    return 0;
  }
  return state.plants.filter((candidate) => {
    if (candidate.id === plant.id || candidate.condition === "withered") {
      return false;
    }
    const candidateTile = tileById(state, candidate.tileId);
    return candidate.contentId === plant.contentId && candidateTile !== undefined && chebyshevDistance(tile.x, tile.y, candidateTile.x, candidateTile.y) <= 1;
  }).length;
}

function crownroseAura(state: RunState, harvestingPlant: PlantState): boolean {
  return state.plants.some((candidate) => candidate.id !== harvestingPlant.id && candidate.condition === "mature" && plantDefinition(candidate.contentId).behavior === "crownrose");
}

function worldTreeAura(state: RunState, plant: PlantState): boolean {
  const tile = tileById(state, plant.tileId);
  if (tile === undefined) {
    return false;
  }
  return state.devices.some((device) => {
    if (device.contentId !== "world_tree") {
      return false;
    }
    const deviceTile = tileById(state, device.tileId);
    return deviceTile !== undefined && chebyshevDistance(tile.x, tile.y, deviceTile.x, deviceTile.y) <= CONTENT_TUNING.effects.worldTreeRadiusTiles;
  });
}

function biomeYieldRatio(state: RunState, plant: PlantState): Ratio {
  const tile = tileById(state, plant.tileId);
  if (tile === undefined) {
    return ratio(1, 1);
  }
  const biome = biomeDefinition(tile.biomeId).behavior;
  const plantBehavior = plantDefinition(plant.contentId).behavior;
  if (biome === "sunscorch") {
    return ratio(CONTENT_TUNING.effects.sunscorchYieldBps, 10_000);
  }
  if (biome === "shadegrove" && plantBehavior === "glowcap") {
    return ratio(CONTENT_TUNING.effects.glowcapShadeYieldBps, 10_000);
  }
  if (biome === "ashland" && plantBehavior === "emberchili") {
    return ratio(CONTENT_TUNING.effects.emberchiliAshlandYieldBps, 10_000);
  }
  return ratio(1, 1);
}

export function harvestYield(state: RunState, plant: PlantState, harvester: RunPlayer | undefined, automated: boolean): bigint {
  const definition = plantDefinition(plant.contentId);
  const ratios: Ratio[] = [biomeYieldRatio(state, plant), ratio(plant.yieldPenaltyBps, 10_000)];
  if (definition.behavior === "adjacent_sunpetal") {
    ratios.push(ratio(
      10_000 + Math.min(CONTENT_TUNING.effects.sunpetalMaximumNeighbors, sunpetalNeighbors(state, plant)) * CONTENT_TUNING.effects.sunpetalAdjacencyYieldBps,
      10_000
    ));
  }
  if (hasTeamCard(state, "rich_compost")) {
    ratios.push(ratio(CONTENT_TUNING.economy.richCompostBps, 10_000));
  }
  if (crownroseAura(state, plant)) {
    ratios.push(ratio(CONTENT_TUNING.effects.crownroseYieldBps, 10_000));
  }
  if (worldTreeAura(state, plant)) {
    ratios.push(ratio(CONTENT_TUNING.effects.worldTreeYieldBps, 10_000));
  }
  if (state.shared.activeGoldenHourUntilGardenTick > state.gardenTick) {
    ratios.push(ratio(CONTENT_TUNING.economy.goldenHourYieldBps, 10_000));
  }
  const overgrowth = Math.max(0, state.plants.filter((candidate) => candidate.condition !== "withered").length - CONTENT_TUNING.economy.overgrowthStartPlants);
  if (overgrowth > 0) {
    ratios.push(ratio(powBigInt(BigInt(CONTENT_TUNING.economy.overgrowthYieldBps), overgrowth), powBigInt(10_000n, overgrowth)));
  }
  if (!automated && harvester !== undefined && plant.handTended) {
    ratios.push(hasCard(state, harvester, "green_fingers")
      ? ratio(CONTENT_TUNING.economy.greenFingersNumerator, CONTENT_TUNING.economy.greenFingersDenominator)
      : ratio(CONTENT_TUNING.economy.handTendNumerator, CONTENT_TUNING.economy.handTendDenominator));
  }
  return applyRatioHalfUp(BigInt(definition.baseYield), multiplyRatios(ratios));
}

export function bankHarvest(state: RunState, plant: PlantState, harvester: RunPlayer | undefined, automated: boolean): bigint {
  const yieldValue = harvestYield(state, plant, harvester, automated);
  creditBloom(state, yieldValue);
  state.shared.quota.grossHarvest += yieldValue;
  state.shared.totalGrossBloomHarvested += yieldValue;
  if (harvester !== undefined) {
    harvester.generatedStats.bloomHarvested += yieldValue;
    if (plantDefinition(plant.contentId).tier >= 3) {
      harvester.generatedStats.tierThreeOrHigherHarvests += 1;
    }
  }
  return yieldValue;
}

export function bloomBankInterest(state: RunState): bigint {
  if (!hasTeamCard(state, "bloom_bank")) {
    return 0n;
  }
  const interest = applyRatioHalfUp(state.shared.bloom, ratio(CONTENT_TUNING.economy.interestBps, 10_000));
  const cap = state.shared.quota.target * BigInt(CONTENT_TUNING.economy.interestQuotaCapMultiplier);
  const credited = interest > cap ? cap : interest;
  creditBloom(state, credited);
  return credited;
}

export function huskUprootRefund(state: RunState, plant: PlantState): bigint {
  let refund = 0n;
  if (hasTeamCard(state, "mulch_layer")) {
    refund += applyRatioHalfUp(plant.seedCostPaid, ratio(CONTENT_TUNING.economy.mulchHuskRefundBps, 10_000));
  }
  const owner = playerById(state, plant.plantedByPlayerId);
  if (owner !== undefined && hasCard(state, owner, "rot_alchemy")) {
    refund += applyRatioHalfUp(BigInt(plantDefinition(plant.contentId).baseYield), ratio(CONTENT_TUNING.economy.rotAlchemyHuskValueBps, 10_000));
  }
  return refund;
}

export function compostValue(plant: PlantState): bigint {
  return applyRatioHalfUp(BigInt(plantDefinition(plant.contentId).baseYield), ratio(CONTENT_TUNING.economy.compostHuskValueBps, 10_000));
}

export function nearbyPlayer(state: RunState, tileId: number): RunPlayer | undefined {
  const tile = tileById(state, tileId);
  if (tile === undefined) {
    return undefined;
  }
  return activePlayers(state)
    .filter((player) => chebyshevDistance(fixedToTile(player.x), fixedToTile(player.y), tile.x, tile.y) <= CONTENT_TUNING.effects.rotAlchemyRadiusTiles)
    .sort((left, right) => left.joinOrdinal - right.joinOrdinal)[0];
}
