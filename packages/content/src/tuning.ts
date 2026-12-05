import { z } from "zod";
import tuningSource from "./tuning.json" with { type: "json" };

const positiveInteger = z.int().positive();
const nonNegativeInteger = z.int().nonnegative();

export const tuningSchema = z
  .object({
    schemaRevision: z.literal(1),
    tickRateHz: z.literal(20),
    fixedPointPerTile: z.literal(1024),
    run: z.object({
      generationSecondsEarly: positiveInteger,
      generationSecondsLate: positiveInteger,
      goldenHourSeconds: positiveInteger,
      draftSeconds: positiveInteger,
      festivalSeconds: positiveInteger,
      lateGenerationStartsAt: positiveInteger,
      festivalGeneration: positiveInteger
    }),
    map: z.object({
      walkableTiles: positiveInteger,
      starterPatchWidth: positiveInteger,
      expansionGroups: positiveInteger,
      plotsPerExpansion: positiveInteger,
      maxTiles: positiveInteger,
      maxPlants: positiveInteger,
      maxDevices: positiveInteger,
      maxHazardActors: positiveInteger,
      generationAttempts: positiveInteger,
      organicAxisRadius: positiveInteger,
      organicManhattanRadius: positiveInteger,
      organicGrowthRetryMultiplier: positiveInteger
    }),
    movement: z.object({
      baseUnitsPerTick: positiveInteger,
      longArmsReachTiles: positiveInteger,
      baseReachTiles: positiveInteger,
      swiftBootsBps: positiveInteger
    }),
    actions: z.object({
      plantTicks: positiveInteger,
      waterTicks: positiveInteger,
      harvestTicks: positiveInteger,
      uprootHealthyTicks: positiveInteger,
      uprootHuskTicks: positiveInteger,
      cleanRotTicks: positiveInteger,
      refillTicks: positiveInteger,
      repackTicks: positiveInteger,
      canCharges: positiveInteger,
      healthyUprootsPerMinute: positiveInteger,
      channelMoveCancelGraceTicks: positiveInteger
    }),
    plantHealth: z.object({
      thirstyGraceTicks: positiveInteger,
      wiltingTicks: positiveInteger,
      huskRotSpreadTicks: positiveInteger,
      rotSpreadTicks: positiveInteger,
      weedGrowthBps: positiveInteger,
      weedSpawnIntervalTicks: positiveInteger,
      rotAdjacentWaterDrainBps: positiveInteger,
      emberchiliWaterDrainBps: positiveInteger,
      frostTimerBps: positiveInteger,
      dripWiltGraceBps: positiveInteger,
      deepRootsGraceTicks: nonNegativeInteger,
      beaconProtectionTicks: positiveInteger
    }),
    vitality: z.object({
      maximumMilli: positiveInteger,
      witherDrainMilliPerTick: positiveInteger,
      rotDrainMilliPerTick: positiveInteger,
      cleanRegenMilliPerTick: positiveInteger,
      minorBlemishRegenMilliPerTick: positiveInteger,
      minorBlemishLimit: nonNegativeInteger,
      blightHitMilli: positiveInteger,
      secondWindMilli: positiveInteger,
      collapseDrainBps: positiveInteger
    }),
    economy: z.object({
      startingBloom: nonNegativeInteger,
      richKidStartingBloom: nonNegativeInteger,
      quotaBase: positiveInteger,
      quotaGrowthNumerator: positiveInteger,
      quotaGrowthDenominator: positiveInteger,
      quotaMultiplayerBase: positiveInteger,
      quotaMultiplayerAdditionalPerPlayer: nonNegativeInteger,
      quotaPlayerWeightBps: positiveInteger,
      carryoverNumerator: positiveInteger,
      carryoverDenominator: positiveInteger,
      seedCostBase: positiveInteger,
      seedCostTierRatio: positiveInteger,
      seedYieldNumerator: positiveInteger,
      seedYieldDenominator: positiveInteger,
      tierUnlockFeeMultiplier: nonNegativeInteger,
      expansionBaseCost: positiveInteger,
      expansionGrowthNumerator: positiveInteger,
      expansionGrowthDenominator: positiveInteger,
      deviceCopyGrowthNumerator: positiveInteger,
      deviceCopyGrowthDenominator: positiveInteger,
      quickBuyMarkupBps: positiveInteger,
      handTendNumerator: positiveInteger,
      handTendDenominator: positiveInteger,
      greenFingersNumerator: positiveInteger,
      greenFingersDenominator: positiveInteger,
      thriftyPocketsBps: positiveInteger,
      richCompostBps: positiveInteger,
      overgrowthStartPlants: nonNegativeInteger,
      overgrowthYieldBps: positiveInteger,
      amberHarvestChanceBps: nonNegativeInteger,
      interestBps: nonNegativeInteger,
      interestQuotaCapMultiplier: positiveInteger,
      mulchHuskRefundBps: nonNegativeInteger,
      rotAlchemyHuskValueBps: nonNegativeInteger,
      compostHuskValueBps: nonNegativeInteger,
      quotaGracePerSkipBps: nonNegativeInteger,
      quotaGraceCapBps: nonNegativeInteger,
      crownOfSeasonsQuotaBps: positiveInteger,
      goldenHourYieldBps: positiveInteger
    }),
    draft: z.object({
      commonWeight: positiveInteger,
      rareWeight: positiveInteger,
      epicWeight: positiveInteger,
      legendaryWeight: positiveInteger,
      commonShiftPerGeneration: z.int(),
      rareShiftPerGeneration: z.int(),
      epicShiftPerGeneration: z.int(),
      legendaryShiftPerGenerationBps: positiveInteger,
      legendaryUnlockGeneration: positiveInteger,
      rareOfferGuaranteeGeneration: positiveInteger,
      epicOfferGuaranteeGeneration: positiveInteger,
      rarePickPityDrafts: positiveInteger,
      freeRerolls: nonNegativeInteger,
      richKidFreeRerollPenalty: nonNegativeInteger,
      rerollAmberCost: positiveInteger,
      skipAmber: nonNegativeInteger,
      pocketSprinklerDurationTicks: positiveInteger,
      pocketSprinklerCooldownTicks: positiveInteger,
      shooCooldownTicks: positiveInteger,
      goldenHourActiveTicks: positiveInteger,
      goldenHourUsesPerGeneration: positiveInteger,
      beeEveryHarvests: positiveInteger,
      sympathyChimeCooldownTicks: positiveInteger,
      rotAlchemyAmberTicks: positiveInteger
    }),
    devices: z.object({
      sprinklerIntervalTicks: positiveInteger,
      dripIntervalTicks: positiveInteger,
      seedSlingerIntervalTicks: positiveInteger,
      harvestGnomeIntervalTicks: positiveInteger,
      compostIntervalTicks: positiveInteger,
      barrowIntervalTicks: positiveInteger,
      bloomBeaconRechargeTicks: positiveInteger,
      gnomeUnionIntervalBps: positiveInteger,
      gnomeUnionExtraRadius: nonNegativeInteger
    }),
    hazards: z.object({
      telegraphTicks: positiveInteger,
      firstHazardGeneration: positiveInteger,
      generationThreeHazards: positiveInteger,
      lateCadenceTicks: positiveInteger,
      cadenceStepTicks: positiveInteger,
      generationThreeFirstHazardOffsetTicks: positiveInteger,
      festivalHazardCadenceTicks: positiveInteger,
      aphidTicks: positiveInteger,
      crowTicks: positiveInteger,
      moleTicks: positiveInteger,
      droughtTicks: positiveInteger,
      rotBloomTicks: positiveInteger,
      hailTicks: positiveInteger,
      crowPeckTicks: positiveInteger,
      hailImpactTelegraphTicks: positiveInteger,
      stormCellarDurationBps: positiveInteger,
      ashlandHazardFrequencyBps: positiveInteger,
      droughtWaterDrainBps: positiveInteger,
      blightRotMinimum: positiveInteger,
      blightRotMaximum: positiveInteger,
      aphidMinimum: positiveInteger,
      aphidMaximum: positiveInteger,
      crowMinimum: positiveInteger,
      crowMaximum: positiveInteger,
      moleMinimum: positiveInteger,
      moleMaximum: positiveInteger,
      aphidBloomPerTier: positiveInteger,
      prickleberryPestBloom: positiveInteger,
      moleBloomPerGeneration: positiveInteger,
      iceCrystalBloom: positiveInteger,
      reedClearAmber: positiveInteger,
      crowFeatherAmberChanceBps: nonNegativeInteger
    }),
    multiplayer: z.object({
      maxPlayers: positiveInteger,
      afkTicks: positiveInteger,
      wakeRampTicks: positiveInteger,
      disconnectShelfTicks: positiveInteger,
      lateJoinLastGeneration: positiveInteger,
      lateJoinCatchUpMaximum: positiveInteger,
      undoWindowTicks: positiveInteger,
      largeSpendBps: positiveInteger,
      maxQueuedCommands: positiveInteger
    }),
    progression: z.object({
      tierThreeHarvestsForEmberchili: positiveInteger,
      grossBloomForMoonmelon: positiveInteger,
      shadegroveGeneration: positiveInteger,
      frostfieldGeneration: positiveInteger,
      ashlandGeneration: positiveInteger
    }),
    effects: z.object({
      benchReachTiles: positiveInteger,
      shooRadiusTiles: positiveInteger,
      parasolRefreshTicks: positiveInteger,
      rotAlchemyRadiusTiles: positiveInteger,
      diagonalMoveBps: positiveInteger,
      sunscorchExpansionBps: positiveInteger,
      sunscorchYieldBps: positiveInteger,
      glowcapShadeYieldBps: positiveInteger,
      emberchiliAshlandYieldBps: positiveInteger,
      sunpetalAdjacencyYieldBps: positiveInteger,
      sunpetalMaximumNeighbors: positiveInteger,
      crownroseYieldBps: positiveInteger,
      worldTreeYieldBps: positiveInteger,
      honeyrootGraceBps: positiveInteger,
      photosynthesisGrowthBps: positiveInteger,
      shadegroveGrowthBps: positiveInteger,
      emberVentGrowthBps: positiveInteger,
      puffbeanFlingChanceBps: positiveInteger,
      twinSeedsChanceBps: positiveInteger,
      crowYieldBps: positiveInteger,
      sunscorchWaterDrainBps: positiveInteger,
      aphidWaterDrainBps: positiveInteger,
      ashlandAmberChanceBonusBps: nonNegativeInteger,
      lateCadenceGeneration: positiveInteger,
      rotBloomTiles: positiveInteger,
      hailstormUnlockGeneration: positiveInteger,
      almanacHalfFacts: positiveInteger,
      dripLineHalfLength: positiveInteger,
      worldTreeRadiusTiles: positiveInteger,
      chimebloomRadiusTiles: positiveInteger,
      mulchRotSpreadIntervalBps: positiveInteger,
      rotBloomSpreadIntervalBps: positiveInteger,
      marshRotSpreadIntervalBps: positiveInteger,
      photosynthesisWaterDrainBps: positiveInteger,
      plantStages: positiveInteger,
      moonmelonCarrySpeedBps: positiveInteger
    })
  })
  .strict();

export type Tuning = z.infer<typeof tuningSchema>;

/** Throws during module initialization if a committed tuning knob becomes malformed. */
function validateTuning(tuning: Tuning): Tuning {
  if (tuning.map.walkableTiles > tuning.map.maxTiles) {
    throw new TypeError("walkableTiles may not exceed the hard map tile cap");
  }
  if (tuning.map.starterPatchWidth % 2 === 0 || tuning.map.starterPatchWidth < 3) {
    throw new TypeError("The starter patch must be an odd square at least three tiles wide");
  }
  if (!Number.isInteger(Math.sqrt(tuning.map.plotsPerExpansion))) {
    throw new TypeError("Expansion plot count must form a square patch");
  }
  if (tuning.hazards.blightRotMinimum > tuning.hazards.blightRotMaximum || tuning.hazards.aphidMinimum > tuning.hazards.aphidMaximum || tuning.hazards.crowMinimum > tuning.hazards.crowMaximum || tuning.hazards.moleMinimum > tuning.hazards.moleMaximum) {
    throw new TypeError("Hazard minimums may not exceed their maximums");
  }
  if (tuning.economy.quotaGrowthDenominator === 0 || tuning.economy.carryoverDenominator === 0 || tuning.economy.handTendDenominator === 0 || tuning.economy.greenFingersDenominator === 0) {
    throw new TypeError("Economic denominators must be non-zero");
  }
  if (tuning.multiplayer.maxPlayers > 4) {
    throw new TypeError("Plantboy's authority contract supports at most four players");
  }
  if (tuning.economy.quotaGracePerSkipBps > tuning.economy.quotaGraceCapBps || tuning.economy.richKidStartingBloom < tuning.economy.startingBloom) {
    throw new TypeError("Economy tuning has an invalid grace cap or Rich Kid starting wallet");
  }
  for (const chance of [
    tuning.economy.amberHarvestChanceBps,
    tuning.hazards.crowFeatherAmberChanceBps,
    tuning.effects.puffbeanFlingChanceBps,
    tuning.effects.twinSeedsChanceBps
  ]) {
    if (chance > 10_000) {
      throw new TypeError("Probability tuning must be expressed in zero to ten-thousand basis points");
    }
  }
  return tuning;
}

export const TUNING: Tuning = validateTuning(tuningSchema.parse(tuningSource));
