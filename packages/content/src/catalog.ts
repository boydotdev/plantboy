import {
  ASSET_MANIFEST_SCHEMA_REVISION,
  CONTENT_MANIFEST_SCHEMA_REVISION,
  assetFrameId,
  biomeContentId,
  cardContentId,
  contentRevision,
  deviceContentId,
  hazardContentId,
  plantContentId,
  tuningRevision,
  type AssetFrameId,
  type BiomeContentId,
  type CardContentId,
  type ContentManifest,
  type ContentRevision,
  type DeviceContentId,
  type HazardContentId,
  type PlantContentId,
  type TuningRevision
} from "@plantboy/contracts";
import { canonicalJson, sha256Hex } from "./canonical.js";
import { CONTENT_LORE, HEADLINE_SYNERGIES, UNLOCK_LORE } from "./lore.js";
import { TUNING, type Tuning } from "./tuning.js";

export type ContentTag =
  | "auto"
  | "basic"
  | "burst"
  | "critter"
  | "defense"
  | "fast"
  | "rot"
  | "safe"
  | "shade"
  | "spread"
  | "support"
  | "tend"
  | "yield";

export type PlantBehavior =
  | "baseline"
  | "fast_cycle"
  | "adjacent_sunpetal"
  | "fling_seed"
  | "honeyroot_aura"
  | "glowcap"
  | "prickleberry"
  | "chimebloom"
  | "emberchili"
  | "frostfern"
  | "moonmelon"
  | "crownrose";

export interface PlantDefinition {
  readonly id: PlantContentId;
  readonly displayName: string;
  readonly assetBinding: AssetFrameId;
  readonly tags: readonly ContentTag[];
  readonly behavior: PlantBehavior;
  readonly tier: 1 | 2 | 3 | 4 | 5 | 6;
  readonly seedCost: number;
  readonly baseYield: number;
  readonly growTicks: number;
  readonly waterings: number;
  readonly availableByDefault: boolean;
}

export type CardRarity = "common" | "rare" | "epic" | "legendary";
export type CardScope = "personal" | "team";
export type CardBehavior =
  | "long_arms"
  | "deep_roots"
  | "big_can"
  | "swift_boots"
  | "rich_compost"
  | "thrifty_pockets"
  | "morning_dew"
  | "green_fingers"
  | "pocket_sprinkler"
  | "shoo"
  | "chain_harvest"
  | "golden_hour"
  | "mulch_layer"
  | "bee_line"
  | "overplanter"
  | "twin_seeds"
  | "storm_cellar"
  | "bloom_bank"
  | "photosynthesis_overdrive"
  | "gnome_union"
  | "perennial_pact"
  | "rot_alchemy"
  | "symphony_of_chimes"
  | "second_wind"
  | "crown_of_seasons"
  | "world_tree_seed";

export interface CardDefinition {
  readonly id: CardContentId;
  readonly displayName: string;
  readonly assetBinding: AssetFrameId;
  readonly tags: readonly ContentTag[];
  readonly behavior: CardBehavior;
  readonly rarity: CardRarity;
  readonly scope: CardScope;
  readonly active: boolean;
  readonly requiresPlant?: PlantContentId;
}

export type DeviceBehavior =
  | "sprinkler"
  | "drip_line"
  | "seed_slinger"
  | "harvest_gnome"
  | "compost_bin"
  | "scarecrow"
  | "barrow_bot"
  | "bloom_beacon";

export interface DeviceDefinition {
  readonly id: DeviceContentId;
  readonly displayName: string;
  readonly assetBinding: AssetFrameId;
  readonly tags: readonly ContentTag[];
  readonly behavior: DeviceBehavior;
  readonly baseCost: number;
  readonly radius: number;
}

export type BiomeBehavior =
  | "meadow"
  | "marsh"
  | "sunscorch"
  | "shadegrove"
  | "frostfield"
  | "ashland";

export interface BiomeDefinition {
  readonly id: BiomeContentId;
  readonly displayName: string;
  readonly assetBinding: AssetFrameId;
  readonly tags: readonly ContentTag[];
  readonly behavior: BiomeBehavior;
  readonly availableByDefault: boolean;
  readonly hazardBias: HazardContentId;
}

export type HazardBehavior =
  | "aphid_swarm"
  | "crow_raid"
  | "drought_snap"
  | "rot_bloom"
  | "hailstorm"
  | "gnawer_mole";

export interface HazardDefinition {
  readonly id: HazardContentId;
  readonly displayName: string;
  readonly assetBinding: AssetFrameId;
  readonly tags: readonly ContentTag[];
  readonly behavior: HazardBehavior;
}

export interface ContentCatalog {
  readonly plants: readonly PlantDefinition[];
  readonly cards: readonly CardDefinition[];
  readonly devices: readonly DeviceDefinition[];
  readonly biomes: readonly BiomeDefinition[];
  readonly hazards: readonly HazardDefinition[];
}

const plants: readonly PlantDefinition[] = [
  {
    id: plantContentId("sproutling"),
    displayName: "Sproutling",
    assetBinding: assetFrameId("plant_sproutling_s1"),
    tags: ["basic"],
    behavior: "baseline",
    tier: 1,
    seedCost: 5,
    baseYield: 12,
    growTicks: 160,
    waterings: 1,
    availableByDefault: true
  },
  {
    id: plantContentId("dewdrop_radish"),
    displayName: "Dewdrop Radish",
    assetBinding: assetFrameId("plant_dewdrop_radish_s1"),
    tags: ["fast"],
    behavior: "fast_cycle",
    tier: 1,
    seedCost: 5,
    baseYield: 10,
    growTicks: 100,
    waterings: 1,
    availableByDefault: true
  },
  {
    id: plantContentId("sunpetal"),
    displayName: "Sunpetal",
    assetBinding: assetFrameId("plant_sunpetal_s1"),
    tags: ["yield"],
    behavior: "adjacent_sunpetal",
    tier: 2,
    seedCost: 30,
    baseYield: 72,
    growTicks: 240,
    waterings: 2,
    availableByDefault: true
  },
  {
    id: plantContentId("puffbean"),
    displayName: "Puffbean",
    assetBinding: assetFrameId("plant_puffbean_s1"),
    tags: ["spread", "critter"],
    behavior: "fling_seed",
    tier: 2,
    seedCost: 30,
    baseYield: 54,
    growTicks: 180,
    waterings: 1,
    availableByDefault: true
  },
  {
    id: plantContentId("honeyroot"),
    displayName: "Honeyroot",
    assetBinding: assetFrameId("plant_honeyroot_s1"),
    tags: ["support"],
    behavior: "honeyroot_aura",
    tier: 3,
    seedCost: 180,
    baseYield: 432,
    growTicks: 400,
    waterings: 2,
    availableByDefault: true
  },
  {
    id: plantContentId("glowcap"),
    displayName: "Glowcap",
    assetBinding: assetFrameId("plant_glowcap_s1"),
    tags: ["shade", "rot"],
    behavior: "glowcap",
    tier: 3,
    seedCost: 180,
    baseYield: 390,
    growTicks: 360,
    waterings: 0,
    availableByDefault: true
  },
  {
    id: plantContentId("prickleberry"),
    displayName: "Prickleberry",
    assetBinding: assetFrameId("plant_prickleberry_s1"),
    tags: ["defense"],
    behavior: "prickleberry",
    tier: 4,
    seedCost: 1080,
    baseYield: 2592,
    growTicks: 440,
    waterings: 2,
    availableByDefault: true
  },
  {
    id: plantContentId("chimebloom"),
    displayName: "Chimebloom",
    assetBinding: assetFrameId("plant_chimebloom_s1"),
    tags: ["support", "critter"],
    behavior: "chimebloom",
    tier: 4,
    seedCost: 1080,
    baseYield: 2300,
    growTicks: 400,
    waterings: 2,
    availableByDefault: true
  },
  {
    id: plantContentId("emberchili"),
    displayName: "Emberchili",
    assetBinding: assetFrameId("plant_emberchili_s1"),
    tags: ["fast", "burst"],
    behavior: "emberchili",
    tier: 5,
    seedCost: 6480,
    baseYield: 18662,
    growTicks: 400,
    waterings: 3,
    availableByDefault: false
  },
  {
    id: plantContentId("frostfern"),
    displayName: "Frostfern",
    assetBinding: assetFrameId("plant_frostfern_s1"),
    tags: ["safe"],
    behavior: "frostfern",
    tier: 5,
    seedCost: 6480,
    baseYield: 14000,
    growTicks: 600,
    waterings: 1,
    availableByDefault: false
  },
  {
    id: plantContentId("moonmelon"),
    displayName: "Moonmelon",
    assetBinding: assetFrameId("plant_moonmelon_s1"),
    tags: ["burst"],
    behavior: "moonmelon",
    tier: 6,
    seedCost: 38880,
    baseYield: 93312,
    growTicks: 600,
    waterings: 4,
    availableByDefault: false
  },
  {
    id: plantContentId("crownrose"),
    displayName: "Crownrose",
    assetBinding: assetFrameId("plant_crownrose_s1"),
    tags: ["yield", "support"],
    behavior: "crownrose",
    tier: 6,
    seedCost: 38880,
    baseYield: 46656,
    growTicks: 560,
    waterings: 3,
    availableByDefault: false
  }
];

const cards: readonly CardDefinition[] = [
  { id: cardContentId("long_arms"), displayName: "Long Arms", assetBinding: assetFrameId("icon_card_long_arms"), tags: ["tend"], behavior: "long_arms", rarity: "common", scope: "personal", active: false },
  { id: cardContentId("deep_roots"), displayName: "Deep Roots", assetBinding: assetFrameId("icon_card_deep_roots"), tags: ["safe"], behavior: "deep_roots", rarity: "common", scope: "team", active: false },
  { id: cardContentId("big_can"), displayName: "Big Can", assetBinding: assetFrameId("icon_card_big_can"), tags: ["tend", "auto"], behavior: "big_can", rarity: "common", scope: "personal", active: false },
  { id: cardContentId("swift_boots"), displayName: "Swift Boots", assetBinding: assetFrameId("icon_card_swift_boots"), tags: ["tend", "fast"], behavior: "swift_boots", rarity: "common", scope: "personal", active: false },
  { id: cardContentId("rich_compost"), displayName: "Rich Compost", assetBinding: assetFrameId("icon_card_rich_compost"), tags: ["yield"], behavior: "rich_compost", rarity: "common", scope: "team", active: false },
  { id: cardContentId("thrifty_pockets"), displayName: "Thrifty Pockets", assetBinding: assetFrameId("icon_card_thrifty_pockets"), tags: ["yield"], behavior: "thrifty_pockets", rarity: "common", scope: "team", active: false },
  { id: cardContentId("morning_dew"), displayName: "Morning Dew", assetBinding: assetFrameId("icon_card_morning_dew"), tags: ["safe", "auto"], behavior: "morning_dew", rarity: "common", scope: "team", active: false },
  { id: cardContentId("green_fingers"), displayName: "Green Fingers", assetBinding: assetFrameId("icon_card_green_fingers"), tags: ["tend"], behavior: "green_fingers", rarity: "common", scope: "personal", active: false },
  { id: cardContentId("pocket_sprinkler"), displayName: "Pocket Sprinkler", assetBinding: assetFrameId("icon_card_pocket_sprinkler"), tags: ["auto"], behavior: "pocket_sprinkler", rarity: "common", scope: "personal", active: true },
  { id: cardContentId("shoo"), displayName: "Shoo!", assetBinding: assetFrameId("icon_card_shoo"), tags: ["defense"], behavior: "shoo", rarity: "common", scope: "personal", active: true },
  { id: cardContentId("chain_harvest"), displayName: "Chain Harvest", assetBinding: assetFrameId("icon_card_chain_harvest"), tags: ["burst", "fast"], behavior: "chain_harvest", rarity: "rare", scope: "personal", active: false },
  { id: cardContentId("golden_hour"), displayName: "Golden Hour", assetBinding: assetFrameId("icon_card_golden_hour"), tags: ["burst"], behavior: "golden_hour", rarity: "rare", scope: "personal", active: true },
  { id: cardContentId("mulch_layer"), displayName: "Mulch Layer", assetBinding: assetFrameId("icon_card_mulch_layer"), tags: ["rot", "safe"], behavior: "mulch_layer", rarity: "rare", scope: "team", active: false },
  { id: cardContentId("bee_line"), displayName: "Bee Line", assetBinding: assetFrameId("icon_card_bee_line"), tags: ["critter", "auto"], behavior: "bee_line", rarity: "rare", scope: "personal", active: false },
  { id: cardContentId("overplanter"), displayName: "Overplanter", assetBinding: assetFrameId("icon_card_overplanter"), tags: ["rot"], behavior: "overplanter", rarity: "rare", scope: "personal", active: false },
  { id: cardContentId("twin_seeds"), displayName: "Twin Seeds", assetBinding: assetFrameId("icon_card_twin_seeds"), tags: ["spread", "yield"], behavior: "twin_seeds", rarity: "rare", scope: "personal", active: false },
  { id: cardContentId("storm_cellar"), displayName: "Storm Cellar", assetBinding: assetFrameId("icon_card_storm_cellar"), tags: ["defense", "safe"], behavior: "storm_cellar", rarity: "rare", scope: "team", active: false },
  { id: cardContentId("bloom_bank"), displayName: "Bloom Bank", assetBinding: assetFrameId("icon_card_bloom_bank"), tags: ["yield", "burst"], behavior: "bloom_bank", rarity: "rare", scope: "team", active: false },
  { id: cardContentId("photosynthesis_overdrive"), displayName: "Photosynthesis Overdrive", assetBinding: assetFrameId("icon_card_photosynthesis_overdrive"), tags: ["fast", "burst"], behavior: "photosynthesis_overdrive", rarity: "epic", scope: "team", active: false },
  { id: cardContentId("gnome_union"), displayName: "Gnome Union", assetBinding: assetFrameId("icon_card_gnome_union"), tags: ["auto"], behavior: "gnome_union", rarity: "epic", scope: "team", active: false },
  { id: cardContentId("perennial_pact"), displayName: "Perennial Pact", assetBinding: assetFrameId("icon_card_perennial_pact"), tags: ["auto", "spread"], behavior: "perennial_pact", rarity: "epic", scope: "team", active: false },
  { id: cardContentId("rot_alchemy"), displayName: "Rot Alchemy", assetBinding: assetFrameId("icon_card_rot_alchemy"), tags: ["rot", "yield"], behavior: "rot_alchemy", rarity: "epic", scope: "personal", active: false },
  { id: cardContentId("symphony_of_chimes"), displayName: "Symphony of Chimes", assetBinding: assetFrameId("icon_card_symphony_of_chimes"), tags: ["critter", "auto", "support"], behavior: "symphony_of_chimes", rarity: "epic", scope: "personal", active: false, requiresPlant: plantContentId("chimebloom") },
  { id: cardContentId("second_wind"), displayName: "Second Wind", assetBinding: assetFrameId("icon_card_second_wind"), tags: ["safe"], behavior: "second_wind", rarity: "legendary", scope: "team", active: false },
  { id: cardContentId("crown_of_seasons"), displayName: "Crown of Seasons", assetBinding: assetFrameId("icon_card_crown_of_seasons"), tags: ["yield", "safe"], behavior: "crown_of_seasons", rarity: "legendary", scope: "team", active: false },
  { id: cardContentId("world_tree_seed"), displayName: "World Tree Seed", assetBinding: assetFrameId("icon_card_world_tree_seed"), tags: ["support", "auto", "critter"], behavior: "world_tree_seed", rarity: "legendary", scope: "team", active: true }
];

const devices: readonly DeviceDefinition[] = [
  { id: deviceContentId("sprinkler_totem"), displayName: "Sprinkler Totem", assetBinding: assetFrameId("dev_sprinkler_totem_idle"), tags: ["auto"], behavior: "sprinkler", baseCost: 35, radius: 1 },
  { id: deviceContentId("drip_line"), displayName: "Drip Line", assetBinding: assetFrameId("dev_drip_line_idle"), tags: ["auto", "safe"], behavior: "drip_line", baseCost: 50, radius: 2 },
  { id: deviceContentId("seed_slinger"), displayName: "Seed Slinger", assetBinding: assetFrameId("dev_seed_slinger_idle"), tags: ["auto", "spread"], behavior: "seed_slinger", baseCost: 120, radius: 1 },
  { id: deviceContentId("harvest_gnome"), displayName: "Harvest Gnome", assetBinding: assetFrameId("dev_harvest_gnome_walk_se_01"), tags: ["auto", "critter"], behavior: "harvest_gnome", baseCost: 180, radius: 2 },
  { id: deviceContentId("compost_bin"), displayName: "Compost Bin", assetBinding: assetFrameId("dev_compost_bin_idle"), tags: ["rot", "yield"], behavior: "compost_bin", baseCost: 250, radius: 1 },
  { id: deviceContentId("scarecrow"), displayName: "Scarecrow", assetBinding: assetFrameId("dev_scarecrow_idle"), tags: ["defense"], behavior: "scarecrow", baseCost: 200, radius: 2 },
  { id: deviceContentId("barrow_bot"), displayName: "Barrow Bot", assetBinding: assetFrameId("dev_barrow_bot_roll_se_empty_01"), tags: ["auto", "burst"], behavior: "barrow_bot", baseCost: 500, radius: 99 },
  { id: deviceContentId("bloom_beacon"), displayName: "Bloom Beacon", assetBinding: assetFrameId("dev_bloom_beacon_idle"), tags: ["safe", "auto"], behavior: "bloom_beacon", baseCost: 900, radius: 99 }
];

const hazards: readonly HazardDefinition[] = [
  { id: hazardContentId("aphid_swarm"), displayName: "Aphid Swarm", assetBinding: assetFrameId("haz_aphid_crawl_01"), tags: ["defense"], behavior: "aphid_swarm" },
  { id: hazardContentId("crow_raid"), displayName: "Crow Raid", assetBinding: assetFrameId("haz_crow_fly_01"), tags: ["defense", "burst"], behavior: "crow_raid" },
  { id: hazardContentId("drought_snap"), displayName: "Drought Snap", assetBinding: assetFrameId("haz_drought_snap_icon"), tags: ["tend", "safe"], behavior: "drought_snap" },
  { id: hazardContentId("rot_bloom"), displayName: "Rot Bloom", assetBinding: assetFrameId("haz_rot_bloom_burst_01"), tags: ["rot"], behavior: "rot_bloom" },
  { id: hazardContentId("hailstorm"), displayName: "Hailstorm", assetBinding: assetFrameId("haz_hail_shadow_01"), tags: ["defense"], behavior: "hailstorm" },
  { id: hazardContentId("gnawer_mole"), displayName: "Gnawer Mole", assetBinding: assetFrameId("haz_mole_emerge_01"), tags: ["defense"], behavior: "gnawer_mole" }
];

const biomes: readonly BiomeDefinition[] = [
  { id: biomeContentId("meadow"), displayName: "Meadow", assetBinding: assetFrameId("tile_meadow_ground_1"), tags: ["basic"], behavior: "meadow", availableByDefault: true, hazardBias: hazardContentId("aphid_swarm") },
  { id: biomeContentId("marsh"), displayName: "Marsh", assetBinding: assetFrameId("tile_marsh_ground_1"), tags: ["auto", "rot"], behavior: "marsh", availableByDefault: true, hazardBias: hazardContentId("rot_bloom") },
  { id: biomeContentId("sunscorch"), displayName: "Sunscorch", assetBinding: assetFrameId("tile_sunscorch_ground_1"), tags: ["burst"], behavior: "sunscorch", availableByDefault: true, hazardBias: hazardContentId("drought_snap") },
  { id: biomeContentId("shadegrove"), displayName: "Shadegrove", assetBinding: assetFrameId("tile_shadegrove_ground_1"), tags: ["shade"], behavior: "shadegrove", availableByDefault: false, hazardBias: hazardContentId("gnawer_mole") },
  { id: biomeContentId("frostfield"), displayName: "Frostfield", assetBinding: assetFrameId("tile_frostfield_ground_1"), tags: ["safe"], behavior: "frostfield", availableByDefault: false, hazardBias: hazardContentId("hailstorm") },
  { id: biomeContentId("ashland"), displayName: "Ashland", assetBinding: assetFrameId("tile_ashland_ground_1"), tags: ["burst"], behavior: "ashland", availableByDefault: false, hazardBias: hazardContentId("aphid_swarm") }
];

export const CONTENT_CATALOG: ContentCatalog = { plants, cards, devices, biomes, hazards };

/**
 * Versioned render bindings live beside the content catalog so a new content ID cannot quietly
 * require an unrelated client-side switch statement. Static frames come from the catalog's
 * `assetBinding`; this layer owns only the stateful alternate frames and animation aliases.
 */
export interface ContentRenderBinding {
  readonly frame: AssetFrameId;
  readonly animation?: string;
  readonly loadedFrame?: AssetFrameId;
  readonly loadedAnimation?: string;
}

function catalogRenderBindings(definitions: readonly { readonly id: string; readonly assetBinding: AssetFrameId }[]): Record<string, ContentRenderBinding> {
  return Object.fromEntries(definitions.map((definition) => [definition.id, { frame: definition.assetBinding }]));
}

export const CONTENT_RENDER_BINDINGS: Readonly<{
  readonly devices: Readonly<Record<string, ContentRenderBinding>>;
  readonly hazards: Readonly<Record<string, ContentRenderBinding>>;
  readonly environment: Readonly<Record<string, AssetFrameId>>;
}> = Object.freeze({
  devices: Object.freeze({
    ...catalogRenderBindings(CONTENT_CATALOG.devices),
    pocket_sprinkler: { frame: assetFrameId("dev_sprinkler_totem_active") },
    world_tree: { frame: assetFrameId("struct_world_tree_sway_f1"), animation: "struct_world_tree_sway" },
    harvest_gnome: { frame: deviceDefinition(deviceContentId("harvest_gnome")).assetBinding, animation: "dev_harvest_gnome_walk" },
    barrow_bot: {
      frame: deviceDefinition(deviceContentId("barrow_bot")).assetBinding,
      animation: "dev_barrow_bot_roll_se_empty",
      loadedFrame: assetFrameId("dev_barrow_bot_roll_se_loaded_01"),
      loadedAnimation: "dev_barrow_bot_roll_se_loaded"
    }
  }),
  hazards: Object.freeze({
    ...catalogRenderBindings(CONTENT_CATALOG.hazards),
    aphid_swarm: { frame: hazardDefinition(hazardContentId("aphid_swarm")).assetBinding, animation: "haz_aphid_crawl" },
    crow_raid: { frame: hazardDefinition(hazardContentId("crow_raid")).assetBinding, animation: "haz_crow_fly" },
    gnawer_mole: { frame: hazardDefinition(hazardContentId("gnawer_mole")).assetBinding, animation: "haz_mole_emerge" }
  }),
  environment: Object.freeze({
    plot_dry: assetFrameId("tile_uni_tilled_dry"),
    plot_wet: assetFrameId("tile_uni_tilled_wet"),
    rot_1: assetFrameId("tile_uni_rot_stage1_f1"),
    rot_2: assetFrameId("tile_uni_rot_stage2_f1"),
    rot_3: assetFrameId("tile_uni_rot_stage3_f1"),
    well: assetFrameId("dev_well_f1"),
    bench: assetFrameId("struct_potting_bench_neutral"),
    weed: assetFrameId("tile_meadow_decor_daisy"),
    molehill: assetFrameId("tile_uni_molehill"),
    reed_clump: assetFrameId("tile_marsh_node_reed_clump_f1"),
    sun_baked_clay: assetFrameId("tile_sunscorch_node_clay_cache_f1"),
    mushroom_ring: assetFrameId("tile_shadegrove_node_mushroom_ring_f1"),
    ice_crystal: assetFrameId("tile_frostfield_node_ice_crystal_f1"),
    ember_vent: assetFrameId("tile_ashland_node_ember_vent_f1"),
    moonmelon_pickup: assetFrameId("plant_moonmelon_dropped_f1"),
    hazard_salvage: assetFrameId("tile_uni_ice_crystal_chunk")
  })
});

export function plantRenderFrame(contentId: string, state: string): AssetFrameId {
  const definition = CONTENT_CATALOG.plants.find((candidate) => candidate.id === contentId) ?? CONTENT_CATALOG.plants[0];
  const firstStage = definition?.assetBinding ?? assetFrameId("plant_sproutling_s1");
  return assetFrameId(firstStage.replace(/_s1$/u, `_${state}`));
}

export function biomeRenderFrame(biomeId: string, variation: number): AssetFrameId {
  const definition = CONTENT_CATALOG.biomes.find((candidate) => candidate.id === biomeId) ?? CONTENT_CATALOG.biomes[0];
  const firstVariation = definition?.assetBinding ?? assetFrameId("tile_meadow_ground_1");
  return assetFrameId(firstVariation.replace(/_[1-4]$/u, `_${Math.max(1, Math.min(4, variation))}`));
}

export function deviceRenderBinding(contentId: string, loaded = false): ContentRenderBinding {
  const binding = CONTENT_RENDER_BINDINGS.devices[contentId] ?? CONTENT_RENDER_BINDINGS.devices["sprinkler_totem"];
  if (binding === undefined) throw new TypeError("Content render bindings are missing a device fallback");
  return loaded && binding.loadedFrame !== undefined
    ? { frame: binding.loadedFrame, ...(binding.loadedAnimation === undefined ? {} : { animation: binding.loadedAnimation }) }
    : binding;
}

export function hazardRenderBinding(contentId: string): ContentRenderBinding {
  const binding = CONTENT_RENDER_BINDINGS.hazards[contentId] ?? CONTENT_RENDER_BINDINGS.hazards["drought_snap"];
  if (binding === undefined) throw new TypeError("Content render bindings are missing a hazard fallback");
  return binding;
}

export function environmentRenderFrame(key: string): AssetFrameId | undefined {
  return CONTENT_RENDER_BINDINGS.environment[key];
}

export const UNLOCK_FACTS = [
  "unlock_emberchili",
  "unlock_frostfern",
  "unlock_moonmelon",
  "unlock_crownrose",
  "unlock_shadegrove",
  "unlock_frostfield",
  "unlock_ashland",
  "unlock_radish_start",
  "unlock_puffbean_start",
  "unlock_rich_kid_start",
  "hat_bloom_crown",
  "hat_daily_top_three",
  "hat_almanac_half"
] as const;

export type UnlockFact = (typeof UNLOCK_FACTS)[number];

function ensureUnique(label: string, values: readonly { readonly id: string }[]): void {
  const ids = new Set<string>();
  for (const value of values) {
    if (ids.has(value.id)) {
      throw new TypeError(`Duplicate ${label} ID ${value.id}`);
    }
    ids.add(value.id);
  }
}

function assertCatalog(catalog: ContentCatalog): void {
  if (catalog.plants.length !== 12 || catalog.cards.length !== 26 || catalog.devices.length !== 8 || catalog.biomes.length !== 6 || catalog.hazards.length !== 6) {
    throw new TypeError("Plantboy MVP roster count does not match the design contract");
  }
  ensureUnique("plant", catalog.plants);
  ensureUnique("card", catalog.cards);
  ensureUnique("device", catalog.devices);
  ensureUnique("biome", catalog.biomes);
  ensureUnique("hazard", catalog.hazards);

  const rarityCounts = new Map<CardRarity, number>();
  for (const card of catalog.cards) {
    rarityCounts.set(card.rarity, (rarityCounts.get(card.rarity) ?? 0) + 1);
  }
  if (rarityCounts.get("common") !== 10 || rarityCounts.get("rare") !== 8 || rarityCounts.get("epic") !== 5 || rarityCounts.get("legendary") !== 3) {
    throw new TypeError("Draft rarity roster must remain 10/8/5/3");
  }

  for (const plant of catalog.plants) {
    if (plant.growTicks <= 0 || plant.waterings < 0 || plant.waterings > 4 || plant.seedCost <= 0 || plant.baseYield <= 0) {
      throw new TypeError(`Invalid plant tuning for ${plant.id}`);
    }
    const expectedSeedCost = TUNING.economy.seedCostBase * TUNING.economy.seedCostTierRatio ** (plant.tier - 1);
    if (plant.seedCost !== expectedSeedCost) {
      throw new TypeError(`Plant ${plant.id} does not match the locked tier seed-cost curve`);
    }
  }
  for (let tier = 1; tier <= 6; tier += 1) {
    if (catalog.plants.filter((plant) => plant.tier === tier).length !== 2) {
      throw new TypeError("Plantboy's MVP must retain exactly two plants in every tier");
    }
  }
}

assertCatalog(CONTENT_CATALOG);

const revisionInput = {
  catalog: CONTENT_CATALOG,
  renderBindings: CONTENT_RENDER_BINDINGS,
  lore: CONTENT_LORE,
  headlineSynergies: HEADLINE_SYNERGIES,
  unlockLore: UNLOCK_LORE,
  unlockFacts: UNLOCK_FACTS,
  tuning: TUNING
};

export const TUNING_REVISION: TuningRevision = tuningRevision(`tuning-${sha256Hex(canonicalJson(TUNING)).slice(0, 24)}`);
export const CONTENT_REVISION: ContentRevision = contentRevision(`content-${sha256Hex(canonicalJson(revisionInput)).slice(0, 24)}`);

export const CONTENT_MANIFEST: ContentManifest = {
  schemaRevision: CONTENT_MANIFEST_SCHEMA_REVISION,
  contentRevision: CONTENT_REVISION,
  tuningRevision: TUNING_REVISION,
  plants,
  cards,
  devices,
  biomes,
  hazards
};

function lookup<Id extends string, Definition extends { readonly id: Id }>(
  definitions: readonly Definition[],
  id: Id
): Definition {
  const definition = definitions.find((candidate) => candidate.id === id);
  if (definition === undefined) {
    throw new RangeError(`Unknown Plantboy content ID ${id}`);
  }
  return definition;
}

export function plantDefinition(id: PlantContentId): PlantDefinition {
  return lookup(plants, id);
}

export function cardDefinition(id: CardContentId): CardDefinition {
  return lookup(cards, id);
}

export function deviceDefinition(id: DeviceContentId): DeviceDefinition {
  return lookup(devices, id);
}

export function biomeDefinition(id: BiomeContentId): BiomeDefinition {
  return lookup(biomes, id);
}

export function hazardDefinition(id: HazardContentId): HazardDefinition {
  return lookup(hazards, id);
}

export function availablePlants(unlocked: ReadonlySet<string>): readonly PlantDefinition[] {
  return plants.filter((plant) => plant.availableByDefault || unlocked.has(`unlock_${plant.id}`));
}

export function availableBiomes(unlocked: ReadonlySet<string>): readonly BiomeDefinition[] {
  return biomes.filter((biome) => biome.availableByDefault || unlocked.has(`unlock_${biome.id}`));
}

export const CONTENT_ASSET_MANIFEST_SCHEMA_REVISION = ASSET_MANIFEST_SCHEMA_REVISION;
export const CONTENT_TUNING: Tuning = TUNING;
