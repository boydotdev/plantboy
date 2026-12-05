# PLANTBOY — Canonical Game Design Specification

**Version 1.0 · 2026-08-02 · Design seed for https://plant.boy.dev**

This document is the single source of truth for Plantboy's game design. Later workers
(technical planner, gameplay implementer, netcode, art/imagegen) build **this** game, not a
variation of it. Anything not specified here is an implementation detail; anything specified
here is a product decision. Numbers marked *(knob)* are tuning targets with a defined intent —
implementers may adjust them ±30% during playtesting but must preserve the stated intent.
The art-production brief lives in [ART_DIRECTION.md](ART_DIRECTION.md); it is part of this spec.

## September 2026 playability overhaul

This revision follows Will's request to rebuild the core loop and bring the game toward a Blender clay-art target. It supersedes the original pixel-art requirement, timing/price tables, input gestures, and menu behavior below. Those older sections remain design history; the executable numbers are in `packages/content/src/tuning.json` and `catalog.ts`.

Every run starts with three real Sproutlings: one mature, one thirsty, one growing. The initial purse is 25 Bloom and the can holds ten charges. Planting and watering take 0.2 seconds; harvesting takes 0.15 seconds; refilling takes 0.4 seconds. The first two crops mature in 8 and 5 seconds. Faster opening rewards create the choice between reinvesting in crops and buying a 35-Bloom sprinkler. Higher tiers retain larger costs and rewards, with no hidden first-seed tier fee or field surcharge.

Clicking a crop performs its current action. Holding Space or Care prioritizes nearby rescue, harvest, water, pests, and cleanup, and refills an empty can at the well. It never plants or uproots healthy crops. Healthy uprooting requires Shift plus a deliberate two-second hold. A first manual tend also advances growing crops by 20% of their growth time; repeating it cannot farm progress. Click-to-approach routes through available tiles, and WASD/touch input follows screen directions.

Select machines at the Bench, then place them on an empty unlocked bed or grass tile. A bed occupied by a machine cannot also receive seeds. This lets a central sprinkler support eight surrounding crops, trading one planting position for automation. Copies still increase in price. Expansion and seed spending remain shared authority decisions.

The season timer is 100 seconds early and 130 seconds late; players can ring immediately on meeting quota. Golden hour lasts two seconds, followed by a 45-second draft with plants resting. Quotas double each season. Solo shopping, settings, and other menus pause the run; a multiplayer room continues for its other gardeners.

The garden occupies the full play screen, with an always-visible seed pouch, crop price, purse, water, quota, and Care control. Mature crops have gold rings and thirsty crops have blue droplets. The art target and editable Blender pipeline are in [art/clay/README.md](art/clay/README.md). The live browser renderer remains Pixi; its local interpolation delay spans one 50 ms simulation tick so movement can interpolate on display frames.

Mobile is the primary use case. Portrait starts at zoom 3 so crops can be read and tapped directly on their visible silhouettes. The seed pouch scrolls horizontally and shows the selected crop's name, growth time, water needs, and yield. A large Care button and responsive movement stick share the thumb row; Settings can mirror them. Active powers and the hail parasol are available in that row when relevant. Garden → Remove healthy crops enables a deliberate two-second hold without a keyboard. Touch drags stop on release or cancellation; pinch gestures cannot also plant. The Bench and draft use compact mobile cards, and opening a menu resets its scroll position.

---



## Table of contents

1. [Fantasy & pillars](#1-fantasy--pillars)
2. [The core loop](#2-the-core-loop)
3. [Run structure: generations & the Season Quota](#3-run-structure-generations--the-season-quota)
4. [Garden health & death](#4-garden-health--death)
5. [Economy](#5-economy)
6. [The generation draft](#6-the-generation-draft)
7. [Content roster — plants](#7-content-roster--plants)
8. [Content roster — draft cards (powerups)](#8-content-roster--draft-cards-powerups)
9. [Content roster — automation devices](#9-content-roster--automation-devices)
10. [Biomes & hazards](#10-biomes--hazards)
11. [Multiplayer rooms](#11-multiplayer-rooms)
12. [Controls, camera, UI, feel](#12-controls-camera-ui-feel)
13. [Variety, seeding & metaprogression](#13-variety-seeding--metaprogression)
14. [MVP boundary, risks, telemetry, acceptance](#14-mvp-boundary-risks-telemetry-acceptance)
15. [Decisions later workers must preserve](#15-decisions-later-workers-must-preserve)

---

## 1. Fantasy & pillars

### The fantasy

You are a **Plantboy** — a palm-sized gardener sprite with a watering can bigger than your
head — keeper of a tiny living garden that *wants* to grow faster than you can keep up.
Every seed you plant makes the garden richer, louder, and hungrier. The garden is
simultaneously your score engine and your threat: growth compounds, and so does neglect.
A great run ends with a screen-filling jungle humming with sprinklers, gnomes, and bees you
built — barely, gloriously, under control. A failed run ends with you sprinting between
wilting rows you planted five minutes ago in a fit of greed.

**Player promise:** *"Everything you plant is a promise you have to keep."* The game never
kills you; your own ambition does. Cuteness is the surface; the tension of an
over-leveraged portfolio of living things is the substance.

### Design pillars (tiebreakers for all later decisions)

1. **Greed is the difficulty slider.** The player chooses their own pressure by choosing
   how much to plant. All danger must trace back to a player choice.
2. **Attention climbs the stack.** Automation absorbs solved chores (watering → routing →
   triage → strategy). The game keeps moving the player's focus upward, never asks them to
   grind a solved task.
3. **Exponential numbers, linear hands.** The economy accelerates like Cookie Clicker; the
   avatar stays one small body that can only be in one place. The gap between those two is
   the game.
4. **Cute, never soft.** Presentation is plush and friendly; consequences are real. Wilting
   is drawn adorably and it will still end your run.
5. **Friends multiply chaos, not just throughput.** Multiplayer adds coordination texture
   (roles, rescues, cross-player combos), not silent parallel grinding.

### Genre & format

Top-down **isometric pixel-art web roguelite**, session-based runs of **25–35 minutes**
*(knob)*, 1–4 players in a shared room, playable solo without compromise. Desktop
keyboard+mouse first-class; touch fully supported. No accounts required for MVP (local
profile + room codes).

---

## 2. The core loop

### Minute-to-minute (the 10-second loop)

`PLANT → WATER → TEND → HARVEST → REINVEST`

1. **PLANT** — Stand adjacent to an empty tilled plot, select a seed from the seed belt,
   plant it (0.4 s channel). Seed cost is deducted from **Bloom** (shared team currency).
   The seed sprouts and begins its growth timer.
2. **WATER** — Each plant requires water at specific growth stages (see §7). A thirsty
   plant shows a droplet bubble and pauses growth. Watering (0.4 s channel, can holds
   5 charges *(knob)*, refill 0.8 s at any Well tile) resumes growth. Ignore it and it
   **wilts**, then **withers** (§4).
3. **TEND** — Contextual micro-interactions that reward presence: pluck weeds (spawn
   randomly, slow growth 25% while present), squash pests, prop up storm-bent stems.
   Tending is never *required* to survive — it is the yield-optimization layer:
   a **hand-tended** plant (player performed its final water or any tend action) harvests
   at **×1.5 Bloom** *(knob)*. This keeps manual play valuable even in a fully automated
   late game.
4. **HARVEST** — A mature plant sparkles. Harvest (0.4 s channel) pops Bloom into the
   shared pool with a satisfying fountain of petal particles. The plot becomes empty
   (some plants self-reseed — see roster).
5. **REINVEST** — Spend Bloom at the **Potting Bench** (a fixed structure near spawn, also
   accessible via radial quick-buy anywhere with a 10% convenience markup *(knob)*):
   seeds, plot expansions, automation devices, refills. Every purchase makes the garden
   bigger and hungrier. GOTO 1.

### The one-run arc

| Phase | Generations | Player experience |
|---|---|---|
| **Sprout** | 1–2 | Tutorial-by-doing. 4–8 plants, hand-water everything, learn wilt timing. Comfortable quotas. |
| **Bloom** | 3–5 | First automation (sprinklers), first expansion, first build-defining draft picks. Quota starts to bite; first deliberate "how much do I dare plant?" decisions. |
| **Overgrowth** | 6–8 | Garden exceeds manual control. Player is a triage medic sprinting to whatever automation can't cover. Hazards layer on. Numbers go vertical (thousands → tens of thousands). |
| **Full Bloom** | 9–10 | Finale. Quota demands the whole engine firing. Generation 10 ends with the **Festival Bell**: survive its 60-second all-hazards crescendo and the run is a **win**. |
| **Endless** (post-win) | 11+ | Optional score-chase; quota keeps compounding until inevitable collapse. Leaderboard-of-friends fodder. |

A standard win takes **~25 minutes** solo *(knob)*: generations are 130 s each in gens 1–5
and 180 s in gens 6–10 *(knob)*, plus draft pauses.

---

## 3. Run structure: generations & the Season Quota

A run is divided into **generations** (waves). Each generation `g`:

1. **Season begins.** Banner shows the generation number, biome weather, and the
   **Season Quota** `Q(g)` — total Bloom the team must *harvest* (gross, not net) before
   the season timer ends. A quota progress bar lives at top-center of the HUD at all times.
2. **Play** for the generation duration (150 s / 180 s, above). Hazards may fire (§10).
3. **Season ends.**
   - **Quota met:** short 8-second golden-hour breather (plants can't wilt), then each
     player picks from the **generation draft** (§6). Surplus above quota is *kept* (it is
     the same Bloom pool — quota measures gross harvest, it does not confiscate). Once the
     quota is met, any gardener may **ring the season bell** to end the season immediately
     (golden hour → draft) — surplus farming stays a choice, never an obligation. This is
     the player's lever against the fixed season clock: meet the quota, and the draft is
     one bell-ring away.
   - **Quota missed:** **Blight** strikes (§4). No draft this generation — the missed draft
     is the economic penalty; the Blight is the survival penalty. The *same* quota rolls
     into the next generation **added to** that generation's quota ×0.5 *(knob)* — failure
     compounds but is recoverable exactly once; missing two consecutive quotas triggers
     **Collapse Bloom** (vitality drain doubles until a quota is met).

**Why this shape:** the quota is the exponential forcing function. It converts "idle-game
number goes up" into a roguelite deadline, makes overplanting *rational* (pillar 1), and
gives multiplayer a shared scoreboard mid-run. The draft-on-success (not on time) means the
reward cadence is earned, and skipping the draft as the miss-penalty punishes economy
without adding a chore.

---

## 4. Garden health & death

### The state machine of a plant

`SEED → STAGE 1..N (growing) ⇄ THIRSTY → WILTING → WITHERED`

- **Thirsty:** growth paused, droplet bubble. No harm yet. Grace period before wilting:
  **20 s** base *(knob)*, modified by plant traits and biome.
- **Wilting:** visibly drooping, exclamation bubble, desaturating. Lasts **12 s** *(knob)*.
  Watering during wilting fully rescues the plant (growth resumes; small "phew" sparkle).
- **Withered:** the plant dies into a gray husk. It cannot be revived (except by specific
  cards). The husk **occupies its plot** until uprooted (1.5 s channel, yields nothing by
  default). **15 s** after withering, and every 15 s thereafter, the husk spreads **Rot**
  to one random adjacent plot *(knob)*.
- **Rot tile:** a purple-brown creeping stain. Rot tiles cannot be planted, slow walking
  ×0.7, and make adjacent plants' water drain **25% faster**. Cleansing rot: shovel it
  (2 s channel), or cover via specific cards/devices. Rot left alone spreads to *its*
  neighbors every 20 s *(knob)* — untreated rot is exponential too. That symmetry is
  intentional: the death spiral mirrors the growth spiral.

### Garden Vitality (the death rule)

The garden shares one **Vitality** meter, 0–100, shown as a ring of leaves around the
quota bar.

- **Drain:** −0.8/s per withered husk, −0.4/s per rot tile, −35 one-time hit when a
  quota is missed (the Blight also spawns 3–6 rot tiles at random garden edges). *(knobs)*
- **Regen:** +2.0/s whenever the garden has **zero** husks and **zero** rot; +0.5/s when
  it has ≤2 total blemishes. Otherwise no regen. *(knobs)*
- **Vitality 0 = run over.** The garden exhales, colors drain, petals blow away — a
  gentle, readable, 4-second death animation into the run-summary screen.

### Reading and recovering from danger

Danger must be legible at three ranges:

1. **Per-plant:** droplet bubble (thirsty) → bouncing exclamation + droop animation
   (wilting) → gray husk (withered). Distinct silhouettes at all zoom levels (art brief
   requires wilt/wither states for every plant).
2. **Per-screen:** wilting plants emit a soft rising chime; rot has a low squelch ambience
   that gets louder with tile count. Off-screen wilting shows edge-of-screen droplet arrows.
3. **Global:** the Vitality leaf-ring visibly sheds leaves at 70 (amber), 40 (garden
   ambient light desaturates 20%, slow heartbeat drum), 15 (red pulse, alarm chime, all
   players get a screen-edge vignette). Thresholds are also announced by the garden itself:
   a giant sleepy face on the Potting Bench ("Bencho") changes expression — the game's
   emotional barometer and mascot.

**Recovery levers,** in escalating cost order: water the wilting (free, needs presence) →
uproot husks before rot spawns (time) → shovel rot (more time) → **Compost Bin** device
converts adjacent husks into Bloom (turns disaster into economy) → **Bloom Beacon** device
emits a one-shot garden-wide cleanse+water pulse (expensive, 90 s recharge) → the
**Second Wind** legendary card (once per run, survive 0 Vitality). A cornered team always
has a theoretical line back; executing it under pressure is the drama.

### Why death feels earned

Every husk traces to a plant *the player chose to plant* and then failed to keep — with a
20 s grace, a 12 s rescue window, two audio warnings, and visible staging. Hazards never
kill plants instantly (they accelerate drains or add work; see §10), so there are no
"lightning bolt deleted my garden" moments. Pressure ramps because *the player's own
economy* demands more plants per generation, not because timers secretly shrink. The
anti-chore guarantee: any task the player has performed ~50 times has a purchasable or
draftable automation that absorbs it (§9), and hand-play stays relevant through the ×1.5
tend bonus rather than through mandatory repetition.

---

## 5. Economy

### Currencies

| Currency | Icon | Scope | Source | Sinks |
|---|---|---|---|---|
| **Bloom** | 🌸 pink petal-coin | shared (team) | harvesting plants, Compost Bin, some cards | seeds, expansions, devices, quick-buy markup, rerolls (late) |
| **Amber** | 🟡 hard sap drop | personal | ~8% drop chance per harvest *(knob)*, hazard cleanup bonuses, Ashland biome, skipped drafts | draft rerolls (3 Amber), draft skip-banking, cosmetic unlock pledges |
| **Vitality** | 🍃 leaf ring | shared | regen (clean garden) | husks, rot, missed quotas |

Bloom is deliberately **shared** in multiplayer (§11); Amber is **personal** so draft
agency is never griefable.

### Starting state

- **10 Bloom**, 0 Amber, 100 Vitality.
- Garden: a procedurally shaped island of ~**140 walkable tiles** *(knob)* containing a
  **3×3 tilled starter patch**, 1 **Well**, the **Potting Bench**, and 4–6 locked
  **expansion plots** visible as overgrown outlines.
- Seed belt stocked with Sproutling seeds (∞ supply — Sproutling is never gated by
  purchase queue, only by its 5-Bloom cost).

### Core formulas

All exponential curves use per-generation compounding; `g` = generation number (1-based),
`t` = plant tier (1–6), `n` = count of prior purchases of the same thing.

| Quantity | Formula | Values |
|---|---|---|
| **Season Quota** | `Q(g) = 40 × 2.2^(g−1)` *(knob: base 40, ratio 2.2)* | 40, 88, 194, 426, 937, 2 061, 4 535, 9 977, 21 949, **48 288** |
| **Seed cost** | `C(t) = 5 × 6^(t−1)` | 5, 30, 180, 1 080, 6 480, 38 880 |
| **Base yield** | `Y(t) = 2.4 × C(t)` *(knob: ratio 2.4)* | 12, 72, 432, 2 592, 15 552, 93 312 |
| **Plot expansion** | `E(n) = 25 × 1.9^n` per 4-plot cluster | 25, 48, 90, 171, 326, 619, 1 176 … |
| **Device cost** | flat per device (§9), 2nd+ copy ×1.6^n | — |
| **Tier unlock** | first seed of tier t also pays a one-time `2 × C(t)` bench fee | 10, 60, 360, 2 160, 12 960, 77 760 |
| **Multiplayer quota** | `Q × (1 + 0.65 × (players − 1))` *(knob)* | ×1.0 / 1.65 / 2.3 / 2.95 |

Grow times are deliberately **flat-ish** (8–30 s across all tiers, §7): scale comes from
tier yield, plot count, and multipliers — never from waiting longer. That is what makes the
curve *feel* like acceleration rather than idle waiting.

### Compounding sources

1. **Tier ladder** — each tier is a ×6 capital step returning ×6 income (ratio held at 2.4).
2. **Plot count** — more simultaneous plants; gated by expansion cost *and* by tending
   bandwidth (the real soft cap).
3. **Draft multipliers** — additive +% within a card, multiplicative across cards
   (e.g., Rich Compost ×1.15 × Golden Hour ×2). Total draft yield multiplier reachable by
   gen 10 in a focused build: ~×4–6 *(knob)*.
4. **Hand-tend bonus** — ×1.5 on tended harvests; drafts can raise it.
5. **Bloom Bank** card — 10% interest on held Bloom per generation (capped, §8).

### Sinks & friction

Recurring: **seeds are consumed on every planting** (the economy's metronome — income is
always net of reseeding). One-time: expansions, tier bench fees, devices. Convenience tax:
radial quick-buy +10%. Failure: uprooted husks refund nothing (base). Rot cleanup costs
time, which is the scarcest currency of all.

### Soft caps & diminishing returns

- **Tending bandwidth** — one player can sustain roughly **10 thirsty-events/minute**
  (measured: ~1.5 s per water + travel). Watering demand per minute ≈
  `plants × waterings_per_cycle / cycle_minutes`. Beyond ~8–10 active plants, manual play
  degrades — this is the intended wall that sells the first Sprinkler at 150 Bloom
  (affordable in gen 2–3). Every automation device has a stated coverage number so the
  "next wall" is always visible.
- **Late-tier service envelope** — Emberchili's 20 s / 3-water cycle asks for **9 gates/min**
  from one plant (a 5 s gate cadence), deliberately just under the solo tending ceiling;
  its halved 10 s thirsty grace still punishes a missed round. Moonmelon's 30 s / 4-water
  cycle asks for 8 gates/min before its haul, while Crownrose asks for ~6.4 gates/min before
  becoming a hold-or-cash asset. These are single-specimen workloads: rows require Drip
  Lines, Sprinklers, or another gardener.
- **Quota outpaces plots** — quota ratio 2.2 vs. plot-expansion affordability ~1.9 means
  raw expansion alone falls behind by gen 5; the player must climb tiers and draft
  multipliers. This is the anti-"just build wider" pressure.
- **Overgrowth tax** *(knob, may ship disabled)* — beyond 40 simultaneous planted plots,
  each additional plot's plant yields ×0.97 compounding. A gentle ceiling against
  degenerate mega-fields in endless mode; MVP tuning should rarely hit it before gen 10.
- **Same-card stacking** — duplicate draft cards are removed from the pool (no stacking),
  so multiplier growth comes from *breadth*, forcing build decisions.

### Automation breakpoints (intended purchase timeline, solo)

| ~Gen | Purchase | What chore it absorbs |
|---|---|---|
| 2–3 | Sprinkler Totem (150) | watering a 3×3 |
| 3–4 | 2nd Sprinkler / Drip Line (90) | watering rows |
| 4–5 | Seed Slinger (400) | replanting tier ≤2 |
| 5–6 | Harvest Gnome (600) | harvesting (at ×1.0, no tend bonus) |
| 6–7 | Compost Bin (250), Scarecrow (200) | husk cleanup, pest hazard |
| 7–8 | Barrow Bot (500) | hauling harvest bursts to the bench (see Moonmelon) |
| 8–10 | Bloom Beacon (900), 2nd copies | rescue, redundancy |

### Worked examples

**Early (gen 1, quota 40).** Start 10 Bloom → plant 2 Sproutlings (−10). Water once each;
harvest at ~12 s: +24 (24/40 quota). Replant 4 (−20), harvest ~t=28 s: +48 (72/40 ✓).
Comfortable — gen 1 teaches the loop with ~40 s of slack. End of gen 1: ~50 Bloom on hand,
buy first expansion (25).

**Mid (gen 5, quota 937).** Typical solo state: 17 plots, 2 Sprinklers, tier-3 Honeyroots
(cost 180, yield 432 base) as backbone with a tier-4 anchor. 8 Honeyroots per 20 s wave =
3 456 gross × ~×1.4 draft multipliers ≈ 4 800/cycle → quota met in ~2 cycles with slack
that goes to the tier-4 bench fee (2 160) and a Harvest Gnome. Reseeding costs
8×180 = 1 440/cycle — roughly 30% of gross, keeping the "do I expand or bank?" question live.

**Late (gen 10, quota 48 288).** Engine state: ~30 plots, full device suite,
2 Moonmelons (tier 6: cost 38 880, yield 93 312) as harvest events plus tier-4/5 rows for
cashflow, draft multiplier ~×4. One tended Moonmelon harvest = 93 312 × 1.5 × 4 ≈ 560k…
that overshoots wildly *by design* — reaching a tier-6 plant at all requires having risked
a 38 880 seed staying alive for 30 s in the most hazardous phase. The realistic gen-10
clear is tier-4/5 rows producing ~15–25k per 25 s cycle plus one Moonmelon event. Numbers
peak in the **hundreds of thousands**; UI must format to millions gracefully (§12).

**Difficulty scaling over a run** comes from: quota ratio (2.2), hazard cadence (§10:
0 → every ~35 s by gen 9), water-drain biome modifiers, and generation length +20% after
gen 5 (more time, but proportionally more hazard exposure). No enemy-HP-style stat
inflation exists; pressure is always workload, never bullet-sponge.

---

## 6. The generation draft

At each quota-met season end, **each player** (personal choice, simultaneous, 20 s timer
*(knob)*) picks **one of three cards**. Cards are powerups (§8) — passives, actives, or
device grants. The garden pauses during the draft (plants frozen).

### Rarity & odds

| Rarity | Border | Base odds | Shift |
|---|---|---|---|
| Common | leaf-green | 60% | −3%/gen |
| Rare | dew-blue | 30% | +2%/gen |
| Epic | sunset-orange | 9% | +1%/gen |
| Legendary | moonlight-pink | 1% | +0.15%/gen, unlocks at gen 4 |

**Pity rules:** guaranteed ≥1 Rare-or-better card *offered* by gen 3; guaranteed ≥1
Epic-or-better *offered* by gen 6; a player who has gone 3 drafts without *picking* Rare+
gets a full Rare+ hand next draft. *(knobs)*

### Rerolls & skips

- **1 free reroll per draft** (rerolls the whole hand). Additional rerolls: **3 Amber** each.
- **Skip** is always offered: banks **+2 Amber** and a token **+3% quota grace** for next
  generation *(knob)* — skipping is a real choice for Amber-hungry builds, never a trap.

### Dead-choice safeguards

1. **Smart bag:** at least one offered card always matches the player's most-used tag this
   run (tags tracked from picks + behavior, e.g. lots of hand-harvesting → `tend` tag).
2. **No duplicates:** owned non-stacking cards leave the pool (per player).
3. **Relevance filters:** cards referencing content not present this run (e.g. Chimebloom
   synergy when Chimebloom is biome-locked out) are excluded.
4. **No strictly-dead commons:** every Common is globally useful (movement, cost, grace).
5. In multiplayer, hands are drawn per-player (different hands), so two players are never
   forced to fight over one good card.

### Build archetypes (the draft's gravity wells)

| Archetype | Tag | Fantasy | Key cards/devices | Anti-synergy pressure |
|---|---|---|---|---|
| **Green Thumb** | `tend` | the artisan — hands beat machines | Green Fingers, Chain Harvest, Long Arms, Swift Boots | wants few, precious plants; clashes with wide auto-fields (gnomes harvest at ×1.0, "wasting" tend value) |
| **Waterworks** | `auto` | the engineer — the garden runs itself | Sprinklers, Gnome Union, Perennial Pact, Seed Slinger | devices are Bloom-hungry early; low hand-bonus income; vulnerable to power-style hazards (Drought Snap) |
| **Wildcraft** | `rot` | the witch — decay is a resource | Rot Alchemy, Mulch Layer, Overplanter, Compost Bin | deliberately courts danger near the Vitality drain; terrifying with hazard-heavy biomes |
| **Boombloom** | `burst` | the gambler — few giant harvests | Moonmelon line, Golden Hour, Bloom Bank, Barrow Bot | cashflow gaps between bursts; a lost Moonmelon is a catastrophe |
| **Menagerie** | `critter` | the friend-to-all — living helpers | Bee Line, Symphony of Chimes, Scarecrow, World Tree | helpers are stochastic; weakest against tight quota deadlines |

Archetypes are emergent (tags on cards), not chosen classes. Cross-archetype picks are
normal; the anti-synergies above are soft economic tensions, not lockouts — this is the
"surprising build combinations" engine. In multiplayer, archetypes map naturally onto
division of labor (§11).

---

## 7. Content roster — plants

**12 plants, 6 tiers, 2 per tier.** Every plant has: 4 growth stages (sprout → young →
budding → mature) + **thirsty/wilting** overlay pose + **withered** husk (art brief §
ART_DIRECTION). "Waterings" = number of stage-gates requiring water. Yields/costs from §5
formulas unless noted. All numbers *(knobs)* with intent stated in *Role*.

| # | Plant | Tier | Cost | Yield | Grow | Waterings | Trait | Tags | Role & combos |
|---|---|---|---|---|---|---|---|---|---|
| 1 | **Sproutling** | 1 | 5 | 12 | 12 s | 1 | none — the baseline | `basic` | teaches the loop; Perennial Pact turns rows of these into a free engine |
| 2 | **Dewdrop Radish** | 1 | 5 | 10 | 8 s | 1 | fastest cycle in game | `fast` | quota-panic filler; Chain Harvest's best friend |
| 3 | **Sunpetal** | 2 | 30 | 72 | 16 s | 2 | +10% yield to *itself* per adjacent Sunpetal (max +30%) | `yield` | first "arrange your field" lesson; monoculture risk vs reward |
| 4 | **Puffbean** | 2 | 30 | 54 | 14 s | 1 | on harvest, 35% chance to fling a free seed to a random adjacent empty plot | `spread`, `critter` | self-expanding hedge; Seed Slinger substitute for the poor |
| 5 | **Honeyroot** | 3 | 180 | 432 | 20 s | 2 | aura: adjacent plants wilt 30% slower | `support` | the mid-game backbone; safe scaffolding for greedy fields |
| 6 | **Glowcap** | 3 | 180 | 390 | 18 s | 0* | needs **no water** but only grows on Shadegrove/Marsh tiles or adjacent to rot | `shade`, `rot` | Wildcraft staple; the only water-free income |
| 7 | **Prickleberry** | 4 | 1 080 | 2 592 | 22 s | 2 | immune to pests; pests that touch it pop for +5 Bloom | `defense` | passive Scarecrow with income; anchors hazard-heavy biomes |
| 8 | **Chimebloom** | 4 | 1 080 | 2 300 | 20 s | 2 | aura: rings a global chime + pings HUD when any plant within 2 tiles turns thirsty | `support`, `critter` | attention prosthetic for big fields; Symphony of Chimes upgrades it to auto-water |
| 9 | **Emberchili** | 5 | 6 480 | 18 662 (×1.2 base) | 20 s | 3 | fastest high-tier cycle but drinks 2× (thirsty grace halved) | `fast`, `burst` | APM-royalty; Waterworks makes it safe, Green Thumb makes it rich |
| 10 | **Frostfern** | 5 | 6 480 | 14 000 | 30 s | 1 | never wilts — thirsty merely pauses it indefinitely | `safe` | the AFK-proof anchor; low ceiling, zero risk — the "sleep well" pick |
| 11 | **Moonmelon** | 6 | 38 880 | 93 312 | 30 s | 4 | harvest drops a physical melon that must be **hauled** to the Potting Bench (carry slows you 40%) to bank | `burst` | the endgame event plant; Barrow Bot automates the haul; losing one to wither is the game's biggest gut-punch |
| 12 | **Crownrose** | 6 | 38 880 | 46 656 | 28 s | 3 | while mature **and left unharvested**, aura ×1.15 yield to entire garden (harvesting it cashes out and ends the aura) | `yield`, `support` | the "goose vs golden egg" decision incarnate; endless-mode capstone |

*Glowcap: 0 waterings but placement-constrained — its cost:yield holds the 2.4 ratio minus
a convenience discount.

Unlock state: plants 1–8 available from the first run. Emberchili, Frostfern, Moonmelon,
Crownrose unlock via metaprogression (§13) — the first run's ceiling is tier 4, which
comfortably clears a first win at reduced quota difficulty? **No** — quota is fixed;
instead the first-run roster is balanced to clear gen 10 with tier-4 rows + drafts
(harder, honest), and tier 5–6 unlocks make later wins *faster and flashier*, not merely
possible. *(Preserve this: unlocks widen, they do not gate the win.)*

---

## 8. Content roster — draft cards (powerups)

**26 cards: 10 Common, 8 Rare, 5 Epic, 3 Legendary.** (P) passive, (A) active with
cooldown. Personal unless marked (team). Tuning values *(knobs)*.

### Commons

| # | Card | Type | Effect | Tags |
|---|---|---|---|---|
| C1 | **Long Arms** | P | tool reach +1 tile (act on plots 2 away) | `tend` |
| C2 | **Deep Roots** | P (team) | all plants' thirsty grace +8 s | `safe` |
| C3 | **Big Can** | P | watering also waters 1 adjacent thirsty plant | `tend`,`auto` |
| C4 | **Swift Boots** | P | move speed +15% | `tend`,`fast` |
| C5 | **Rich Compost** | P (team) | all harvests +15% Bloom | `yield` |
| C6 | **Thrifty Pockets** | P (team) | seed costs −15% | `yield` |
| C7 | **Morning Dew** | P (team) | at each generation start, every plant is fully watered | `safe`,`auto` |
| C8 | **Green Fingers** | P | your hand-tend bonus ×1.5 → ×1.75 | `tend` |
| C9 | **Pocket Sprinkler** | A | deploy a 60 s mini-sprinkler (1×1 + neighbors); 45 s cd | `auto` |
| C10 | **Shoo!** | A | scare all pests/crows in a 5-tile radius; 20 s cd | `defense` |

### Rares

| # | Card | Type | Effect | Tags |
|---|---|---|---|---|
| R1 | **Chain Harvest** | P | harvesting a mature plant auto-harvests connected mature plants (no tend bonus on chained ones) | `burst`,`fast` |
| R2 | **Golden Hour** | A | 10 s: all yields ×2 and nothing can wilt; once per generation | `burst` |
| R3 | **Mulch Layer** | P (team) | rot spreads 50% slower; uprooting a husk refunds 50% of its seed cost | `rot`,`safe` |
| R4 | **Bee Line** | P | every 3rd harvest you make releases a bee that waters the nearest thirsty plant | `critter`,`auto` |
| R5 | **Overplanter** | P | you may plant on rot tiles; the plot is cleansed when that plant matures | `rot` |
| R6 | **Twin Seeds** | P | 20% chance planting sows a free duplicate seed on an adjacent empty plot | `spread`,`yield` |
| R7 | **Storm Cellar** | P (team) | hazard durations −40% | `defense`,`safe` |
| R8 | **Bloom Bank** | P (team) | unspent Bloom earns 10% interest at generation end (interest capped at 2× current quota) | `yield`,`burst` |

### Epics

| # | Card | Type | Effect | Tags |
|---|---|---|---|---|
| E1 | **Photosynthesis Overdrive** | P (team) | all growth +35% faster, all water drains +25% faster | `fast`,`burst` |
| E2 | **Gnome Union** | P (team) | all devices act twice as fast / cover +1 tile radius | `auto` |
| E3 | **Perennial Pact** | P (team) | tier ≤2 plants replant themselves free on harvest | `auto`,`spread` |
| E4 | **Rot Alchemy** | P | rot tiles within 4 tiles of you ooze 1 Amber/25 s; uprooting a husk yields 25% of its plant's full value | `rot`,`yield` |
| E5 | **Symphony of Chimes** | P | your Chimeblooms also auto-water one pinged plant per ring (8 s internal cd each) | `critter`,`auto`,`support` |

### Legendaries

| # | Card | Type | Effect | Tags |
|---|---|---|---|---|
| L1 | **Second Wind** | P (team) | once per run: at 0 Vitality, the garden instead restores to 40, all rot and husks cleansed in a burst of petals | `safe` |
| L2 | **Crown of Seasons** | P (team) | all future quotas −20% | `yield`,`safe` |
| L3 | **World Tree Seed** | A (once) | plant an unkillable World Tree (2×2): auto-waters and +10% yield in a 5×5 around it; becomes the garden's visual centerpiece | `support`,`auto`,`critter` |

Intended headline combos (design-verified, preserve them): C8+C4+R1 (Green Thumb sprint
harvester) · E3+#4 Puffbean+R6 (self-perpetuating hedge that plants itself) · E4+R5+#6
Glowcap (rot farm that profits from the death mechanic) · R8+R2+#11 Moonmelon (banked
burst gambling) · E5+#8 Chimebloom+E2 (a garden that mothers itself).

---

## 9. Content roster — automation devices

Devices are placeable structures bought at the Potting Bench (1 tile unless noted; placed
like plants on any non-plot walkable tile; movable with a 3 s repack channel). Copies cost
×1.6^n. All act at **×1.0 yield** (no tend bonus) — automation buys bandwidth, not premium.

| # | Device | Cost | Effect | Coverage | Tags |
|---|---|---|---|---|---|
| D1 | **Sprinkler Totem** | 150 | waters any thirsty plant in range every 6 s (1 per tick) | 3×3 | `auto` |
| D2 | **Drip Line** | 90 | slow-waters a straight row: plants in line wilt 50% slower and self-water once per cycle | 1×5 row | `auto`,`safe` |
| D3 | **Seed Slinger** | 400 | auto-replants harvested plots in range with the seed type that was there (draws from team Bloom) | 3×3 | `auto`,`spread` |
| D4 | **Harvest Gnome** | 600 | waddles to mature plants in range and harvests (×1.0), 4 s per trip | 5×5 | `auto`,`critter` |
| D5 | **Compost Bin** | 250 | consumes adjacent husks (8 s each) → 30% of the dead plant's value as Bloom; also stores 1 shovel-load of rot | adjacent | `rot`,`yield` |
| D6 | **Scarecrow** | 200 | pests/crows will not enter range | 5×5 | `defense` |
| D7 | **Barrow Bot** | 500 | hauls dropped harvest objects (Moonmelons, hazard salvage) to the Potting Bench, 1 at a time | whole garden | `auto`,`burst` |
| D8 | **Bloom Beacon** | 900 | manual trigger: garden-wide pulse waters everything and halts wilt for 5 s; 90 s recharge; glows when ready | global | `safe`,`auto` |

Device intent to preserve: each device maps 1:1 to a chore from §2's loop
(plant→D3, water→D1/D2, tend→D6, harvest→D4, haul→D7, rescue→D8, death-cleanup→D5).
The loop verb list and the device list must stay in sync as content grows.

---

## 10. Biomes & hazards

### Garden generation

Each run's garden is a seeded island (~140 walkable tiles, organic blob with bays and a
pond) assembled from **2–3 biome patches** for gens 1+ (first-ever run: pure Meadow).
Expansion plots may open into a different biome patch — expansion is also exploration.
Biome mix, island shape, expansion layout, and hazard schedule all derive from the run
seed (§13).

### Biomes (6)

| # | Biome | Ground identity | Mechanical modifier | Resource hook | Hazard bias |
|---|---|---|---|---|---|
| B1 | **Meadow** | warm green grass, daisies | baseline | — | balanced |
| B2 | **Marsh** | teal mud, reeds, puddle shine | plants self-water once per cycle (−1 effective watering) but rot spreads here 2× fast | reed clumps: +Amber on clear | Rot Bloom |
| B3 | **Sunscorch** | golden cracked clay, poppies | +50% yield, water drains 2× | sun-baked clay: expansions −30% here | Drought Snap |
| B4 | **Shadegrove** | deep violet-green moss, giant mushrooms | −25% growth speed for normal plants; Glowcaps thrive (+25% yield) and are plantable | mushroom rings: free Glowcap seed | Gnawer Mole |
| B5 | **Frostfield** | pale blue frost grass, crystals | everything 30% slower **including** wilt/wither timers — the slow-motion biome | ice crystals: shatter for Bloom | Hailstorm |
| B6 | **Ashland** | charcoal soil, ember flecks | hazards 50% more frequent here; every harvest +20% Amber chance; Emberchili +25% yield | ember vents: warm 3×3 (grow +15%) | Aphid Swarm, everything |

### Hazards (6)

Hazards fire on a seeded schedule: none in gen 1–2, one light hazard in gen 3, scaling to
one event ~every 35 s by gen 9 *(knob)*. Every hazard is **pre-telegraphed 5 s** (shadow,
rumble, forecast icon on the HUD strip) and **never destroys a healthy plant outright** —
hazards add drain, workload, or blockage. Each has a counter and a greed-reward.

| # | Hazard | Behavior | Counterplay | Greed reward |
|---|---|---|---|---|
| H1 | **Aphid Swarm** | 4–8 aphids latch onto plants; a latched plant's growth pauses and water drains 2× until squashed (tap) | squash (instant), Scarecrow range, Prickleberry pops them | each squashed aphid: +2 Bloom ×tier |
| H2 | **Crow Raid** | 2–4 crows circle, then peck **mature** unharvested plants — 6 s of pecking steals 50% of that plant's yield | harvest before they land; Shoo!; Scarecrow | scaring a mid-peck crow drops a feather: +5 Amber chance |
| H3 | **Drought Snap** | 20 s: sprinklers/drip lines offline, water drains +50% | hand-water through it (Green Thumb shines); Bloom Beacon ignores it | plants hand-watered during drought are auto-tended (×1.5 flagged) |
| H4 | **Rot Bloom** | 3 rot tiles erupt at seeded spots + existing rot spread rate ×2 for 15 s | pre-shovel rot, Mulch Layer, Overplanter | Rot Alchemy/Compost economies feast |
| H5 | **Hailstorm** | 12 s of falling hail; each impact tile shows a 1.2 s shadow; hit plants regress one growth stage (never below sprout) | stand over plants with the Parasol tool-stance (hold), Storm Cellar shortens | hailstones on empty tiles freeze into ice: +Bloom pickup |
| H6 | **Gnawer Mole** | burrows under 3–5 random plots leaving molehills; molehill plots can't be planted/watered until stomped (×2 tap) | stomp promptly; Prickleberry plots are skipped | stomping the mole itself (appears on last hill): +25 Bloom ×gen |

---

## 11. Multiplayer rooms

### Structure

- Rooms hold **1–4 players**. A solo run is just a room of 1 — identical rules, identical
  content, quota ×1.0. **Solo is a first-class way to play, not a degraded mode.**
- **Create room** → shareable 5-letter room code + URL (`plant.boy.dev/r/CODE`). Joining
  mid-lobby is instant; the host picks (or randomizes) the run seed and presses Grow.
- **Reconnect:** each browser holds a per-room player key (localStorage). A dropped player
  has 60 s as a sleeping sprite (invulnerable, non-blocking) before being shelved;
  rejoining with the same key restores avatar, cards, Amber, and position any time until
  run end.
- **Late join:** allowed through gen 6 *(knob)*. A late joiner picks a **catch-up draft**:
  one card per elapsed generation (max 3 picks, commons/rares only) so they land relevant
  but not ahead.
- **Leaving:** a departed player's *personal* passives keep working only if flagged (team)
  — personal-scope cards leave with them. Their placed devices remain (devices are team
  property the moment they're placed).

### Shared vs personal

| Shared (team) | Personal |
|---|---|
| Bloom pool, Vitality, quota, garden tiles, plants, devices | Amber, draft cards, seed-belt selection, tend bonus attribution, cosmetics |

One wallet avoids "who pays" friction and makes quota genuinely cooperative; personal
drafts keep individual identity and prevent draft-griefing.

### Division of labor & why friends beat parallel cursors

The draft's archetypes (§6) are natural roles: a Green Thumb harvests premium rows while a
Waterworks engineer lays coverage, a Wildcraft player *wants* to be near the rot the
others flee, and Boombloom's Moonmelon hauls need a Barrow-Bot-less friend to escort
melons through a hailstorm. Cross-player synergies are explicit: Chimebloom pings
everyone's HUD; Bee Line bees water anyone's plants; Golden Hour is team-wide for its 10 s.
Emergent rescue drama — "I'm out of can charges, SOMEBODY water row 3" — is voice-chat
fuel. Scaling guarantees friction: quota ×1.65/2.3/2.95 means 4 players must *coordinate*
coverage, not just quadruple-plant (device copies still cost ×1.6^n from one shared wallet).

Additional social glue: a per-player end-screen (Bloom harvested, plants rescued, rot
shoveled, "MVP of watering") and 8 quick-chat emotes (❗💧🌸😱🐝👍🏃🎉) with a radial —
usable on touch, no keyboard needed.

### Grief resistance & AFK

- Uprooting a **healthy** plant requires a 2 s hold with a distinct "are you sure" ring,
  refunds 100% of the seed cost to the team pool, and is logged in the room feed
  ("Miko uprooted a Honeyroot"). Withered husks uproot with a plain quick action.
- Spending over 30% of the current Bloom pool in one purchase raises a 5 s team toast with
  an undo *(knob)* — soft friction, not a veto system.
- **Vote-kick** (unanimous among others) removes a player and their personal effects;
  their share of nothing (Bloom is shared) means no economy hostage-taking.
- **AFK:** 90 s without input → sprite visibly naps (zzz bubble); napping players don't
  count toward quota scaling *(preserve: quota re-scales live so an AFK friend is never a
  liability)*. Any input wakes them and restores scaling after a 10 s ramp.

---

## 12. Controls, camera, UI, feel

### Controls

| Action | Keyboard/Mouse | Touch |
|---|---|---|
| Move | WASD / arrows (click-to-move also supported) | left-thumb floating virtual stick |
| Contextual act (plant/water/tend/harvest on faced or clicked plot) | **Space** or left-click plot | tap plot |
| Tool/seed belt | 1–6 keys, Q/E cycle, mouse wheel | bottom belt, tap to select |
| Active card / device trigger | R / T, or click HUD button | HUD buttons (right thumb) |
| Uproot healthy | hold Space 2 s | long-press 2 s |
| Emote radial | G / middle-click | two-finger tap |
| Zoom | scroll / +− | pinch |
| Pause menu | Esc | ⚙ button |

**Plot targeting:** the faced plot is highlighted with a soft white diamond outline;
clicking/tapping any visible plot within reach (1 tile base, +Long Arms) acts on it
directly — the avatar auto-steps and turns. One contextual verb per plot state keeps the
interaction surface to effectively one button; the seed belt is the only modal choice.

### Camera

Isometric 2:1, smooth-follow with a soft leash, three zoom steps (art-locked to integer
scales: ×2/×3/×4 of native pixels — see ART_DIRECTION). Screen-edge arrows for off-screen
wilt/hazard events. In multiplayer, optional picture-in-picture ping when a teammate
triggers an SOS emote.

### Onboarding

No separate tutorial level. Generation 1 *is* the tutorial: Bencho (the Potting Bench
face) speech-bubbles exactly five beats — plant, water, harvest, buy, "the season asks
for 40 🌸" — each gated on the player doing it. Later mechanics teach on first contact
(first wilt triggers a 1-time slow-mo callout; first draft explains rarity; first hazard
is pre-announced with an extra-long telegraph). All callouts are dismissible and never
repeat across runs (localStorage).

### Feedback & juice (implementation checklist)

Harvest petal-fountain + count-up flyout · watering arc with droplet particles + soil
darkening · plant *squash-and-stretch* on every interaction · stage-up "pop" with a leaf
ring · quota bar fills with a liquid shimmer and **rings the Festival Bell** on quota met ·
Bloom counter odometer-rolls · wilt = drooping bones animation + desaturation, not just an
icon · rot creeps with animated edge tendrils · screen-shake budget: only Moonmelon
harvests, hazard arrivals, and death (small, 4 px) · every sound has a pitch-up variant
ladder for streaks (harvest combo climbs a pentatonic scale — the garden literally makes
music when the engine hums).

### Big-number legibility

Format: 0–9 999 raw; then k/m/b/t with 3 significant digits (12.4k, 1.05m); no scientific
notation below 1e15 (endless-mode only: aa/ab suffixes). All economy popups show *rate*
context on hover/long-press ("+432 🌸 · ~14/s garden total"). The quota bar always shows
`harvested / Q(g)` in the same suffix system. Damage-to-legibility rule: never more than 5
simultaneous number flyouts — excess folds into one summed flyout.

### Accessibility

Colorblind-safe state cues (every plant state changes **shape/pose**, not just hue; rot
has texture, not just color) · full remapping · hold-to-toggle option for all holds ·
screen-shake and flash toggles · UI scale 100/125/150% · audio-cue slider separate from
music · reduced-motion mode swaps particle fountains for simple flyouts · one-handed
touch layout mirror option.

### Pause & reconnect behavior

Solo: pause truly pauses (roguelite integrity: no closing the tab to dodge a hazard —
state autosaves each second to localStorage and one run may be resumed any time within
24 h; the hazard schedule is seeded so re-rolling by refresh is impossible). Multiplayer:
no hard pause; the draft screen is the natural breather. Host migration: any remaining
client can be promoted (server-authoritative sim makes the "host" only a lobby-owner
concept). Room state persists server-side 10 min after the last player drops, enabling
whole-team reconnects after a crash.

---

## 13. Variety, seeding & metaprogression

### Seeded runs

A run seed (5-word phrase, shareable, shown on the end screen) deterministically derives:
island shape, biome mix, expansion layout, hazard schedule, draft card streams (per-player
stream index), and resource node placement. Same seed + same picks = same run. Daily seed
("Today's Garden") is the same for everyone and feeds a friends-leaderboard (score =
total gross Bloom at death/win). *(MVP ships seeds + daily seed; global leaderboards are
post-launch.)*

### Run-to-run variety sources

Biome mix (20 combinations of 2–3 from 6) × island shape × hazard schedule × draft
streams × unlock loadout. Target: two consecutive runs should differ visibly in map and
materially in at least one economic pressure (e.g., Marsh's free watering vs Sunscorch's
drain) without any run being unwinnable-by-seed (generation floor rules: gen 1–2 patches
always include Meadow-or-better watering conditions; validator rejects seeds whose
starter patch is Ashland).

### Metaprogression (widen, don't strengthen)

Persistent progress must never add raw power to a fresh run — it adds **options**:

- **The Almanac** — collection book: every plant (grown to maturity ✓), card (picked ✓),
  biome (visited ✓), hazard (survived ✓) gets an inked page with flavor text. Pure
  collection joy + the de-facto encyclopedia UI.
- **Unlocks (12 at MVP):** Emberchili (harvest 100 tier-3+ plants lifetime), Frostfern
  (survive a gen ≥6 Hailstorm with zero withers), Moonmelon (bank 50k Bloom in one run),
  Crownrose (win a run), Shadegrove & Frostfield & Ashland biomes (reach gen 4/6/8
  lifetime bests), starting-loadout choices: Radish Start / Puffbean Start / 25-Bloom
  "Rich Kid" Start *(this last one trades: −1 free reroll per draft — options, not power)*,
  3 cosmetic hats (win, daily-seed top-3-friends, Almanac 50%).
- **Achievements** only where they teach or dare: "Dry Run" (win a gen with zero device
  waterings — teaches Green Thumb), "Necromancer" (hold 10+ rot tiles and still meet
  quota — teaches Wildcraft), "Full Belt" (all 6 seed types planted in one gen). No
  daily-login, no grind-counters that don't map to a skill or a build.

The roguelite covenant *(preserve)*: a brand-new profile and a 100%-Almanac profile face
the **same quota curve, same hazards, same death rule.** Mastery and knowledge are the
only permanent upgrades that matter.

---

## 14. MVP boundary, risks, telemetry, acceptance

### MVP (v1.0 at plant.boy.dev) — everything in this document, precisely:

12 plants · 26 cards · 8 devices · 6 biomes · 6 hazards · 1–4 player rooms with
codes/reconnect/late-join · 10-generation win + endless · seeds + daily seed ·
Almanac + 12 unlocks · keyboard/mouse/touch · the full art manifest in ART_DIRECTION.md.

### Post-launch (explicitly out of MVP; seams already exist)

Global leaderboards & spectating (seam: seeded deterministic sim) · weekly mutator seeds
(seam: hazard/modifier tables are data) · plant tiers 7+ and prestige "Reseed" meta-layer
(seam: formulas are parametric) · competitive splits (seam: per-player attribution already
tracked) · accounts/cross-device profiles (seam: localStorage profile is a plain document)
· sound-pack cosmetics · mod-friendly content JSON.

### Major risks & mitigations

1. **The economy's twin exponentials (quota 2.2 vs player growth) drift apart in
   playtesting.** Mitigation: all curve constants live in one tuning file; telemetry
   below; the *ratio* is the knob, the shape is the contract.
2. **Multiplayer sync of hundreds of growth timers.** Mitigation: the sim is deterministic
   and seeded — netcode ships inputs + authoritative snapshots, not per-plant chatter.
   (Product requirement, not implementation prescription: two clients must show the same
   wilt at the same second.)
3. **Touch parity.** The one-contextual-verb design exists *for* touch; if any mechanic
   needs a second simultaneous input, redesign it (Parasol hold is the only hold-verb and
   it's stationary).
4. **Cute-but-toothless failure mode.** If playtesters never die by gen 6+, raise hazard
   cadence before touching quota (deaths must stay attributable to workload).
5. **Draft feels samey by run 10.** The 26-card pool is the thinnest roster; first
   content patch should be cards (cheap: no art beyond an icon).

### Tuning knobs & telemetry

Single `tuning.json` holding every *(knob)* above. Telemetry events (anonymous, per-run):
`run_start{seed, players}`, `gen_end{g, quota, harvested, vitality, plants_by_tier,
devices, deaths}`, `wilt{plant, rescued?}`, `wither{plant, cause_context}`,
`draft{offered, picked, rerolled, skipped}`, `purchase{item, gen}`, `death{g, vitality_
timeline_last_60s}`, `win{duration}`, `disconnect/reconnect`. Dashboards to watch: quota
clear-rate per gen (target: 95% gen 1 → ~35% gen 10 first-month solo *(knob)*), pick-rate
and win-rate per card (dead-card detector: pick-rate <8% or win-delta < −5%), wither
causes, session length histogram.

### Exploit cases (design-time answers)

- **Refresh-scumming a bad hazard/draft:** seeded schedule + autosave restores the same
  state; draft hands are drawn from the seeded per-player stream index.
- **Quota surfing (harvest hoarding across the boundary):** quota counts gross harvest
  *in-generation*; mature-but-unharvested plants carry over naturally — that's the
  Crownrose tension, intended.
- **Bloom Bank + hoard-forever:** interest capped at 2× current quota; quota compounding
  outruns any hoard.
- **AFK-leeching in multiplayer:** nap-scaling removes the leech from quota math; the
  leech gains nothing personal (Amber requires harvesting).
- **Device-stacking one super-tile:** device copies ×1.6^n cost + coverage overlap gives
  no stacking benefit (a plant is watered once).
- **Uproot-refund laundering:** healthy-uproot refunds 100% seed cost but not the bench
  fee or elapsed growth — no profit loop; refund events are rate-limited (5/min) against
  plant-spam toggling with Thrifty Pockets rounding.

### Acceptance criteria (the run must demonstrably deliver)

1. A first-time solo player reaches gen 3+ and understands why they died with no external
   explanation (exit-survey phrasing test).
2. A competent solo player wins by run ~5–10; a first-run win is possible but rare.
3. Gen-10 economy shows ≥1000× gen-1 income (verified from telemetry) while the player
   still makes ≥1 meaningful spend decision per generation.
4. Every card has ≥8% pick-rate or a redesign ticket.
5. A 4-player room with one mid-run disconnect+reconnect finishes with consistent state.
6. 60 fps on a mid-range phone at zoom ×2 with 40 plants + 6 devices + a hazard active.
7. Touch-only players clear gen 6+ at no worse than 70% of keyboard players' rate.

### Adversarial playtest questions

- Where were you looking during gen 7, and did anything off-screen kill you unfairly?
- Did you ever water out of boredom rather than need? (chore detector)
- Name the moment you knew the run was lost. Was it a decision you made?
- Which draft did you not want any card from? (smart-bag failure)
- Did automation make the game play itself? What did *you* still do at gen 9?
- In multiplayer: what did your friend do that a bot couldn't have?
- Did you ever not know what a number meant, or how big it really was?
- What did you *want* to plant but never dared? (greed dial health-check)

---

## 15. Decisions later workers must preserve

The compact contract for the technical planner and asset worker:

1. **One shared Bloom wallet + personal Amber/cards** — the multiplayer economy hinges on it.
2. **Quota = gross harvest per generation, `40 × 2.2^(g−1)`, miss = Blight + rolled-over
   half-quota + skipped draft** — the run's skeleton.
3. **Wilt pipeline with fixed windows** (20 s thirsty grace → 12 s wilting rescue →
   husk → 15 s rot spread) and **Vitality drain/regen rates** — the death rule.
4. **Hand-tend ×1.5 vs automation ×1.0** — the manual-play covenant.
5. **Seeded determinism end-to-end** (map, hazards, drafts) — required by reconnect,
   anti-scumming, daily seed, and future spectating.
6. **Hazards telegraph 5 s and never one-shot healthy plants.**
7. **Metaprogression widens, never strengthens** — fixed quota curve for all profiles;
   tier 5–6 unlocks accelerate wins, never gate them.
8. **One contextual verb per plot state; touch is a design constraint, not a port.**
9. **Loop-verb ↔ device 1:1 mapping** (§9) — future content keeps them in sync.
10. **Art contract**: native 32×16 iso tiles, ×2/×3/×4 integer zooms, per-state plant
    silhouettes — full brief and manifest in [ART_DIRECTION.md](ART_DIRECTION.md);
    its file-naming and atlas scheme is binding for the imagegen worker.
