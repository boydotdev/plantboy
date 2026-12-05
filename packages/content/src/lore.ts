import type { ContentTag } from "./catalog.js";

/**
 * Player-facing copy is kept beside the declarative catalog so every piece of MVP content has
 * one short, useful explanation in the Almanac, shop, and draft surfaces. These descriptions are
 * intentionally mechanical: a player should be able to make a choice without remembering a
 * wiki page.
 */
export interface ContentLore {
  readonly summary: string;
  readonly mechanic: string;
  readonly role: string;
  readonly tags: readonly ContentTag[];
}

export const CONTENT_LORE: Readonly<Record<string, ContentLore>> = {
  sproutling: {
    summary: "A sturdy first promise.",
    mechanic: "The baseline plant: one watering, 8 seconds to mature, 12 Bloom on harvest.",
    role: "Reliable rows and the Perennial Pact engine.",
    tags: ["basic"]
  },
  dewdrop_radish: {
    summary: "Small, quick, and always useful when the quota is close.",
    mechanic: "One watering and the fastest cycle in the garden: 5 seconds for 10 Bloom.",
    role: "Quota-panic filler and Chain Harvest starter.",
    tags: ["fast"]
  },
  sunpetal: {
    summary: "A little sun is worth more when its neighbors agree.",
    mechanic: "Each adjacent Sunpetal adds 10% yield, up to three neighbors.",
    role: "A tidy formation with a tempting monoculture risk.",
    tags: ["yield"]
  },
  puffbean: {
    summary: "A seed with a mischievous sense of direction.",
    mechanic: "Harvests have a 35% chance to fling a free Puffbean seed into an adjacent empty plot.",
    role: "A self-expanding hedge and the Twin Seeds partner.",
    tags: ["spread", "critter"]
  },
  honeyroot: {
    summary: "The warm root that gives a greedy garden room to breathe.",
    mechanic: "Adjacent plants wilt 30% slower while Honeyroot is alive.",
    role: "Mid-run scaffolding for ambitious rows.",
    tags: ["support"]
  },
  glowcap: {
    summary: "A quiet lantern that likes damp, dark, complicated soil.",
    mechanic: "Needs no water, grows on Shadegrove/Marsh tiles or beside rot, and yields 25% more in Shadegrove.",
    role: "The safe entry to a profitable Wildcraft garden.",
    tags: ["shade", "rot"]
  },
  prickleberry: {
    summary: "A thorny answer to anything with too many legs.",
    mechanic: "Pests ignore it; pests that touch it pop for +5 Bloom.",
    role: "A hazard anchor that doubles as passive income.",
    tags: ["defense"]
  },
  chimebloom: {
    summary: "The garden's little alarm bell, with petals.",
    mechanic: "Pings everyone when a plant within two tiles turns thirsty.",
    role: "Attention prosthetic; Symphony of Chimes makes the ping water too.",
    tags: ["support", "critter"]
  },
  emberchili: {
    summary: "A hot, fast harvest that drinks twice as hard.",
    mechanic: "Three waterings, 20 seconds to mature, and a 2x thirsty drain.",
    role: "Waterworks safety or Green Thumb speedrun.",
    tags: ["fast", "burst"]
  },
  frostfern: {
    summary: "The plant you can trust while the rest of the garden panics.",
    mechanic: "Thirst pauses growth but never starts a wilt timer.",
    role: "An AFK-proof anchor with a patient ceiling.",
    tags: ["safe"]
  },
  moonmelon: {
    summary: "A harvest event large enough to need a chaperone.",
    mechanic: "Four waterings; harvest drops a melon that must be hauled to the Bench.",
    role: "The endgame burst and Barrow Bot's reason to exist.",
    tags: ["burst"]
  },
  crownrose: {
    summary: "A golden egg that asks you to wait.",
    mechanic: "While mature and unharvested, it adds 15% yield to the whole garden.",
    role: "The keep-or-cash decision at the heart of Endless.",
    tags: ["yield", "support"]
  },

  long_arms: {
    summary: "Reach the plot before the wilt reaches the plant.",
    mechanic: "Contextual actions reach two tiles instead of one.",
    role: "A clean Green Thumb quality-of-life pick.",
    tags: ["tend"]
  },
  deep_roots: {
    summary: "A little more time to notice what the garden is saying.",
    mechanic: "Adds 8 seconds to every plant's thirsty grace window for the team.",
    role: "Safe slack while the field learns to grow wider.",
    tags: ["safe"]
  },
  big_can: {
    summary: "One pour, two relieved plants.",
    mechanic: "A manual watering also waters one adjacent thirsty plant.",
    role: "Turns careful positioning into soft automation.",
    tags: ["tend", "auto"]
  },
  swift_boots: {
    summary: "Plantboy's legs, upgraded by optimism.",
    mechanic: "Move 15% faster.",
    role: "The sprint half of the Green Thumb headline build.",
    tags: ["tend", "fast"]
  },
  rich_compost: {
    summary: "Good soil makes every harvest count.",
    mechanic: "All harvests give the team 15% more Bloom.",
    role: "A universal multiplier that never asks you to change your route.",
    tags: ["yield"]
  },
  thrifty_pockets: {
    summary: "Keep the seed money moving.",
    mechanic: "Team seed costs are 15% lower.",
    role: "Makes wider early fields and automation easier to afford.",
    tags: ["yield"]
  },
  morning_dew: {
    summary: "Every generation begins with a fresh morning.",
    mechanic: "Fully waters every existing plant when a generation starts.",
    role: "A reliable reset for a growing garden.",
    tags: ["safe", "auto"]
  },
  green_fingers: {
    summary: "Hands still matter when the machines are humming.",
    mechanic: "Raises your hand-tended harvest bonus from x1.5 to x1.75.",
    role: "The artisan core of Green Thumb.",
    tags: ["tend"]
  },
  pocket_sprinkler: {
    summary: "A pocket-sized answer to one dangerous corner.",
    mechanic: "Active: deploys a 60-second 3x3 mini-sprinkler; 45-second cooldown.",
    role: "Emergency coverage before the first real Totem.",
    tags: ["auto"]
  },
  shoo: {
    summary: "Firmly, politely, leave the plants alone.",
    mechanic: "Active: clears Aphids and Crows within five tiles; 20-second cooldown.",
    role: "A small button that turns a hazard telegraph into a decision.",
    tags: ["defense"]
  },
  chain_harvest: {
    summary: "One ripe plant can start a whole row singing.",
    mechanic: "Harvesting a mature plant also harvests connected mature plants, without tend bonuses.",
    role: "Burst cashflow for fast, deliberate routes.",
    tags: ["burst", "fast"]
  },
  golden_hour: {
    summary: "The season gives you ten seconds of impossible weather.",
    mechanic: "Active: for 10 seconds, all yields double and plants cannot wilt; once per generation.",
    role: "Spend it on a harvest burst or a rescue window.",
    tags: ["burst"]
  },
  mulch_layer: {
    summary: "Decay does not have to be in a hurry.",
    mechanic: "Team rot spreads 50% slower; husk uproots refund half their seed cost.",
    role: "The safety rail for Wildcraft and recovery runs.",
    tags: ["rot", "safe"]
  },
  bee_line: {
    summary: "Three harvests and the bees clock in.",
    mechanic: "Every third hand harvest sends a bee to water the nearest thirsty plant.",
    role: "A friendly bridge between tending and automation.",
    tags: ["critter", "auto"]
  },
  overplanter: {
    summary: "Planting in the wrong place is sometimes the right plan.",
    mechanic: "You may plant on rot; the plot is cleansed when that plant matures.",
    role: "A risk-taking Wildcraft lever.",
    tags: ["rot"]
  },
  twin_seeds: {
    summary: "One purchase, two promises.",
    mechanic: "Planting has a 20% chance to sow a free duplicate beside it.",
    role: "A Puffbean hedge amplifier and a width gamble.",
    tags: ["spread", "yield"]
  },
  storm_cellar: {
    summary: "Take shelter; keep the season moving.",
    mechanic: "Team hazard durations are 40% shorter.",
    role: "A broad answer to the late-game weather stack.",
    tags: ["defense", "safe"]
  },
  bloom_bank: {
    summary: "Let unspent Bloom earn its keep.",
    mechanic: "Team Bloom earns 10% interest at generation end, capped at twice that quota.",
    role: "The patient half of a Moonmelon burst build.",
    tags: ["yield", "burst"]
  },
  photosynthesis_overdrive: {
    summary: "Faster growth, faster thirst: the honest accelerator.",
    mechanic: "Team growth is 35% faster, but water drains 25% faster too.",
    role: "A high-attention engine for burst builders.",
    tags: ["fast", "burst"]
  },
  gnome_union: {
    summary: "The little workers negotiate better coverage together.",
    mechanic: "Team devices act twice as fast and cover one extra tile of radius.",
    role: "The Waterworks multiplier and Chimebloom partner.",
    tags: ["auto"]
  },
  perennial_pact: {
    summary: "The smallest plants learn to come back.",
    mechanic: "Tier 1-2 plants replant themselves for free after harvest.",
    role: "A self-perpetuating Puffbean or Sproutling hedge.",
    tags: ["auto", "spread"]
  },
  rot_alchemy: {
    summary: "Even a bad patch can pay rent.",
    mechanic: "Nearby rot oozes Amber over time; husk uproots return 25% of plant value.",
    role: "The economy-facing Wildcraft payoff.",
    tags: ["rot", "yield"]
  },
  symphony_of_chimes: {
    summary: "A warning bell that learned the watering route.",
    mechanic: "Your Chimeblooms auto-water one pinged plant per ring, with an 8-second cooldown.",
    role: "The Chimebloom + Gnome Union self-mothering engine.",
    tags: ["critter", "auto", "support"]
  },
  second_wind: {
    summary: "One last breath for the garden.",
    mechanic: "Once per run, 0 Vitality restores to 40 and clears all rot and husks.",
    role: "A recovery line, not permission to ignore the warning.",
    tags: ["safe"]
  },
  crown_of_seasons: {
    summary: "A gentler season with the same rules underneath.",
    mechanic: "All future quotas are 20% lower for the team.",
    role: "A rare way to buy time without changing the death rule.",
    tags: ["yield", "safe"]
  },
  world_tree_seed: {
    summary: "Plant a centerpiece the garden cannot lose.",
    mechanic: "Active once per run: an unkillable 2x2 tree auto-waters and adds 10% yield nearby.",
    role: "A visual anchor and the final automation dream.",
    tags: ["support", "auto", "critter"]
  },

  sprinkler_totem: {
    summary: "A dependable 3x3 watering rhythm.",
    mechanic: "Waters one thirsty plant in range every 3 seconds. Place it in an empty bed or on grass.",
    role: "A first-season helper you can afford after the starter harvest.",
    tags: ["auto"]
  },
  drip_line: {
    summary: "A slow, forgiving line of water.",
    mechanic: "Auto-waters each plant in its five-tile row once per planting (later thirst is yours to water) and slows wilting along the row.",
    role: "Row coverage for players who want safer geometry.",
    tags: ["auto", "safe"]
  },
  seed_slinger: {
    summary: "Replanting, now with a satisfying little thunk.",
    mechanic: "Auto-replants harvested tier 1-2 plots in range using team Bloom.",
    role: "The answer to repeating the early loop by hand.",
    tags: ["auto", "spread"]
  },
  harvest_gnome: {
    summary: "A tiny employee with a very clear job description.",
    mechanic: "Harvests mature plants in a 5x5 area at x1.0 yield, one trip at a time.",
    role: "Buys bandwidth while preserving the hand-tend premium.",
    tags: ["auto", "critter"]
  },
  compost_bin: {
    summary: "Turn a husk into one more chance.",
    mechanic: "Consumes adjacent husks over 8 seconds for 30% of their plant value.",
    role: "The first recovery purchase after a Blight.",
    tags: ["rot", "yield"]
  },
  scarecrow: {
    summary: "A friendly face the crows take seriously.",
    mechanic: "Pests and Crows will not enter its 5x5 range.",
    role: "Passive defense for hazard-heavy rows.",
    tags: ["defense"]
  },
  barrow_bot: {
    summary: "The melon-hauling specialist.",
    mechanic: "Carries dropped Moonmelons and hazard salvage to the Bench, one at a time.",
    role: "The safe way to cash out a Boombloom garden.",
    tags: ["auto", "burst"]
  },
  bloom_beacon: {
    summary: "A whole-garden breath held in a lantern.",
    mechanic: "Manual trigger: waters everything and halts wilt for 5 seconds; recharges in 90 seconds.",
    role: "The late-run rescue lever.",
    tags: ["safe", "auto"]
  },

  meadow: {
    summary: "Warm grass, daisies, and the baseline rules.",
    mechanic: "No mechanical modifier. Every first run begins here.",
    role: "Learn the loop before the island asks for a specialty.",
    tags: ["basic"]
  },
  marsh: {
    summary: "Helpful puddles with an appetite for rot.",
    mechanic: "Plants self-water once per cycle, but rot spreads twice as fast.",
    role: "A generous shortcut with a visible cleanup bill.",
    tags: ["auto", "rot"]
  },
  sunscorch: {
    summary: "Big harvests under an unforgiving sun.",
    mechanic: "+50% yield and 2x water drain; expansions are 30% cheaper here.",
    role: "The place to lean into burst, if you can keep the can moving.",
    tags: ["burst"]
  },
  shadegrove: {
    summary: "Violet moss and the mushrooms Glowcaps prefer.",
    mechanic: "Normal plants grow 25% slower; Glowcaps grow 25% faster and can be planted here.",
    role: "A slow, safe invitation to Wildcraft.",
    tags: ["shade"]
  },
  frostfield: {
    summary: "A quiet blue patch where every clock takes its time.",
    mechanic: "Growth, wilt, and wither timers are all 30% slower.",
    role: "A breathing room biome for careful builders.",
    tags: ["safe"]
  },
  ashland: {
    summary: "Charcoal soil, ember vents, and richer drops.",
    mechanic: "Hazards arrive 50% more often; harvests have +20% Amber chance.",
    role: "Risk converted into personal draft agency.",
    tags: ["burst"]
  },

  aphid_swarm: {
    summary: "Tiny mouths, very large scheduling problem.",
    mechanic: "Aphids pause growth and double water drain until squashed - tend an infested plant to squash them for a Bloom bounty.",
    role: "Tap them, shelter them with a Scarecrow, or let Prickleberry collect.",
    tags: ["defense"]
  },
  crow_raid: {
    summary: "The crows wait until the plant is worth stealing.",
    mechanic: "Mature plants lose half their yield after six seconds of pecking - tend the marked plant (or Shoo!) to scare the crow off.",
    role: "Harvest early, Shoo!, or protect the row.",
    tags: ["defense", "burst"]
  },
  drought_snap: {
    summary: "The machines go quiet. Your hands do not have to.",
    mechanic: "For 20 seconds, sprinklers/drips go offline and water drains 50% faster.",
    role: "Hand-water for the x1.5 flag or fire the Bloom Beacon.",
    tags: ["tend", "safe"]
  },
  rot_bloom: {
    summary: "The soil remembers every shortcut.",
    mechanic: "Three rot tiles erupt and existing rot spreads twice as fast for 15 seconds.",
    role: "Shovel, mulch, or make the Wildcraft economy sing.",
    tags: ["rot"]
  },
  hailstorm: {
    summary: "The shadow lands before the hail does.",
    mechanic: "For 12 seconds, telegraphed impacts regress a plant one stage, never below sprout.",
    role: "Stand with the Parasol, use Storm Cellar, or collect ice on empty tiles.",
    tags: ["defense"]
  },
  gnawer_mole: {
    summary: "A molehill is a to-do list with a face at the end.",
    mechanic: "Three to five plots are blocked until stomped twice; the mole pays Bloom.",
    role: "Stomp promptly and let Prickleberry keep the lane clear.",
    tags: ["defense"]
  }
};

export interface HeadlineSynergy {
  readonly name: string;
  readonly pieces: readonly string[];
  readonly summary: string;
}

export const HEADLINE_SYNERGIES: readonly HeadlineSynergy[] = [
  { name: "Green Thumb sprint", pieces: ["green_fingers", "swift_boots", "chain_harvest"], summary: "Move fast, tend the premium harvest, and let one ripe plot pull a row behind it." },
  { name: "Perpetual hedge", pieces: ["perennial_pact", "puffbean", "twin_seeds"], summary: "Low-tier plants replant themselves while Puffbean and Twin Seeds widen the living edge." },
  { name: "Rot farm", pieces: ["rot_alchemy", "overplanter", "glowcap"], summary: "Plant into rot, turn the decay into Amber, and harvest the dark where other builds retreat." },
  { name: "Banked Moonmelon", pieces: ["bloom_bank", "golden_hour", "moonmelon"], summary: "Save the pool, open Golden Hour, then escort one enormous melon to the Bench." },
  { name: "Self-mothering garden", pieces: ["symphony_of_chimes", "chimebloom", "gnome_union"], summary: "Chimebloom notices thirst, Symphony answers it, and Gnome Union keeps the rest of the machines humming." }
];

export interface UnlockLore {
  readonly id: string;
  readonly name: string;
  readonly requirement: string;
  readonly reward: string;
  readonly core: boolean;
}

/** The design names 12 unlocks and separately attests the daily top-three hat. Keep both facts visible. */
export const UNLOCK_LORE: readonly UnlockLore[] = [
  { id: "unlock_emberchili", name: "Emberchili", requirement: "Harvest 100 tier-3+ plants lifetime.", reward: "Tier 5 fast/burst seed.", core: true },
  { id: "unlock_frostfern", name: "Frostfern", requirement: "Survive a generation 6+ Hailstorm with zero withers.", reward: "Tier 5 safe seed.", core: true },
  { id: "unlock_moonmelon", name: "Moonmelon", requirement: "Bank 50,000 Bloom in one run.", reward: "Tier 6 burst seed.", core: true },
  { id: "unlock_crownrose", name: "Crownrose", requirement: "Win a run through the Festival Bell.", reward: "Tier 6 yield/support seed.", core: true },
  { id: "unlock_shadegrove", name: "Shadegrove", requirement: "Reach generation 4 lifetime best.", reward: "A dark biome and Glowcap habitat.", core: true },
  { id: "unlock_frostfield", name: "Frostfield", requirement: "Reach generation 6 lifetime best.", reward: "A slow, forgiving biome.", core: true },
  { id: "unlock_ashland", name: "Ashland", requirement: "Reach generation 8 lifetime best.", reward: "A hazard-rich Amber biome.", core: true },
  { id: "unlock_radish_start", name: "Radish Start", requirement: "Earn the starting-loadout page.", reward: "Begin with Dewdrop Radish seeds.", core: true },
  { id: "unlock_puffbean_start", name: "Puffbean Start", requirement: "Earn the starting-loadout page.", reward: "Begin with Puffbean seeds.", core: true },
  { id: "unlock_rich_kid_start", name: "Rich Kid Start", requirement: "Earn the starting-loadout page.", reward: "Start with 25 Bloom, but one fewer free reroll.", core: true },
  { id: "hat_bloom_crown", name: "Bloom Crown", requirement: "Win a run.", reward: "A victory hat.", core: true },
  { id: "hat_daily_top_three", name: "Daily Top-Three Hat", requirement: "Place in the daily-seed friends top three.", reward: "A bragging-rights hat.", core: false },
  { id: "hat_almanac_half", name: "Almanac Half Hat", requirement: "Ink half of the Almanac facts.", reward: "A completion hat.", core: true }
];

export function loreFor(contentId: string): ContentLore | undefined {
  return CONTENT_LORE[contentId];
}
