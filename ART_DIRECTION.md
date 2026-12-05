# PLANTBOY — Art Direction & Asset-Production Brief

**Version 1.0 · 2026-08-02 · Binding brief for the Luna/imagegen asset task.**
Companion to [GAME_DESIGN.md](GAME_DESIGN.md) (content roster: §7 plants, §9 devices,
§10 biomes/hazards, §8 cards). Every named roster item there maps to entries in the
manifest below. This file defines geometry, palette, naming, and the complete MVP
manifest; deviations require updating this file first.

## September 2026 art revision

Will's Plantboy overhaul replaces the world pixel-art brief below with a warm sculpted miniature garden. [The imagegen targets](art/concepts/overhaul) establish the straw-hat gardener, matte clay crops, sage grass, warm terracotta soil, soft light, and rounded foliage. [The Blender pipeline](art/clay/README.md) is the current production specification and contains the editable source and reproducible tools.

World sprites now use full-color transparent Blender renders at three pixels per logical pixel, with linear filtering. The 2:1 grid, semantic frame IDs, deterministic gameplay, and hash validation are preserved. Existing UI icons, hazards, weather, and effects retain their original atlas contracts and Plantboy 48 palette. The native-size/nearest-only and global 48-color rules below apply to those legacy assets, not the clay world atlas. Player colors are shown with colored ground markers in rooms; the clay gardener is not passed through the pixel-palette swap shader.

The model library covers all twelve crop species and their six growth/health states, gardener poses, all permanent machines, well, bench, terrain biomes, and scenery. After comparing actual screenshots with the target, the second pass softened tile colors, deepened and rounded soil edges, broadened leaf shapes, warmed the light, and replaced the large pixel target crosshair with a subtle bed outline. Runtime shadows use a pooled shared texture, and care markers use simple flat geometry to support 60 fps.

---



## 1. Technical geometry (non-negotiable)

- **Projection:** top-down isometric **2:1** (each ground diamond twice as wide as tall).
- **Native ground tile:** **32×16 px diamond** on a **32×32 px canvas**, diamond occupying
  the **bottom half** (y 16–31); the top half is for tall content anchored to that tile.
  Tile origin/anchor = bottom-center of the diamond (16, 31).
- **Elevation step** (cliff/edge pieces): 8 px.
- **Canvas sizes by category:** ground/overlay tiles 32×32 · plants & devices 32×48
  (anchor bottom-center 16, 47) · character 32×48 · 2×2 structures (Potting Bench, World
  Tree) 64×64 · icons 24×24 · emotes 16×16 · VFX 32×32 (except beacon pulse 64×64).
- **Scaling:** assets are authored at native size only. Runtime displays at integer zooms
  **×2 / ×3 / ×4** with **nearest-neighbor** filtering. Never author at display size,
  never anti-alias edges, no sub-pixel gradients.
- **Transparency:** every sprite/tile ships as **PNG-32 with a fully transparent
  background**. No matte colors, no baked drop shadows on the background (shadows are
  separate — see §4).
- **Grid math for implementers:** world→screen `sx = (x−y)·16, sy = (x+y)·8`; sprites
  z-sort by anchor `sy`.

## 2. Palette & lighting rules

- **Master palette: "Plantboy 48"** — exactly 48 colors, indexed, shared by every asset.
  Structure: 8 ramps × 5 steps + 8 free accents. Ramps (dark→light anchor hexes, imagegen
  may refine within hue intent but the final palette file is then frozen):
  1. **Leaf** `#1e4a2e → #2e7d46 → #4caf6a → #7ed491 → #b8f0c2`
  2. **Soil/Bark** `#3d2b23 → #5d4033 → #8a614a → #b98a63 → #e6c79c`
  3. **Petal-warm** (pinks/reds) `#7a2440 → #b23a5e → #e85d7a → #ff96a8 → #ffd0d8`
  4. **Sun** (yellow/orange) `#8a4d1c → #c97a24 → #f2a933 → #ffd166 → #fff0b8`
  5. **Water/Sky** `#1c3a5e → #2a6496 → #3fa7d6 → #7fd3f0 → #d4f1fa`
  6. **Rot/Shade** (purples) `#241430 → #3a2440 → #5e3a6e → #8f5da8 → #c9a0dd`
  7. **Frost/Stone** (cool grays) `#2e3440 → #4c566a → #7b88a1 → #aeb9cc → #e5e9f0`
  8. **Cream/UI** `#4a3b30 → #7d6752 → #b09b7e → #ddcbaa → #fff6e0`
  Accents: Amber `#ffb428`, Bloom-pink `#ff7bac`, alert-red `#e64545`, heal-mint
  `#7dffc4`, glow-cyan `#59ffe6`, night-indigo `#151233`, pure-white `#ffffff`,
  outline-plum `#2b1b33`.
- **Outline:** 1 px **outline-plum `#2b1b33`** around every sprite's exterior silhouette
  (NOT pure black). Interior lines use the darkest ramp step of the local hue
  (selective/soft interior outlining). Ground tiles have **no** outline on the two
  "far" diamond edges (top-left/top-right) so tiles butt seamlessly; the two near edges
  carry a 1 px darker soil lip.
- **Lighting:** single sun from **top-left (NW), ~45°**. Top/left faces lightest step,
  right/bottom faces darkest. No cast-shadow baked into sprites (see §4 blob shadow).
  Specular: max 1–2 px highlight dots, `pure-white` only on glass/dew/eyes.
- **Mood:** saturated pastel storybook — plush, round, bouncy shapes; nothing angular
  except devices (devices read as gentle wood/copper machines). Cute rule: every living
  thing has a face or the *suggestion* of one (dot eyes on plants at mature stage);
  withered husks lose the face (that's the emotional gut-punch, keep it).
- **Dithering:** none, except ≤2-step checker dither allowed on large ground areas and
  sky/water gradients.

## 3. Character — the Plantboy sprite

- Canvas 32×48; body ~**24 px tall**, big round head (~40% of height), tiny legs,
  oversized copper watering can. Readable at ×2 zoom against every biome ground.
- **Silhouette contract:** wide-brim sprout-hat (one leaf poking through) + can — the
  hat+can outline must be identifiable in pure black silhouette at 50% scale.
- **4 facings: SE, SW, NE, NW.** Author **SE and NE only**; SW/NW are runtime
  horizontal mirrors (design keeps the can in whichever hand mirrors to — asymmetry is
  acceptable and canonized).
- **Player palette swaps:** 4 players = 4 outfit ramps (petal-warm / water / sun / rot
  ramp clothing). Author player 1 (petal-warm); other 3 are index-swaps of the 5 outfit
  indices (document which palette indices are "outfit" in the sheet's sidecar JSON).
- **Animation set (frames per authored facing ×2 facings):**

| Anim | Frames | Notes |
|---|---|---|
| idle | 4 | breathing bob, hat leaf twitches on f3 |
| walk | 6 | bouncy 2-step, can swings |
| water | 4 | can tips, arc handled by VFX |
| plant | 4 | kneel-and-pat |
| harvest | 4 | pluck-and-hoist, ends in mini pose |
| tend/uproot | 4 | two-hand tug (shared by weed/husk/stomp) |
| carry-walk | 6 | melon overhead, knees bent (walk retimed) |
| nap | 2 | sitting, zzz handled by emote |
| ouch | 2 | hazard flinch |
| celebrate | 4 | jump + hat pops off 1 px |

  Total: 40 frames ×2 facings = **80 character frames**. 8 fps for idle/nap, 10 fps walk,
  12 fps actions.

## 4. Universal pieces

- **Blob shadow:** one 24×12 px soft ellipse sprite (40% opacity black), shared by
  character, gnome, crows, carried objects.
- **Plot states (overlay tiles, 32×32):** tilled-dry, tilled-wet (darker + 2 dew dots),
  tilled-highlight (white diamond selection), rot ×3 spread stages (animated tendril
  edges, 2 frames each), molehill, ice-crystal chunk, expansion outline (overgrown
  dashed diamond).
- **Structures:** Well (32×48, 2 frames — idle/ripple) · **Potting Bench "Bencho"**
  (64×64, face states: happy / neutral / worried / alarm / asleep — 5 frames + 2-frame
  blink overlay) · World Tree (64×64 canvas ×2 tall = 64×96, 4-frame gentle sway +
  planted-sapling frame).

## 5. Plants (12 — GAME_DESIGN §7)

Per plant, on 32×48 canvases: **stage 1 (sprout), stage 2 (young), stage 3 (budding),
stage 4 (mature) + mature sway frame 2, wilting (drooped, desaturated ramp shift, drawn
— not a runtime tint), withered husk (gray-plum, faceless)** = **7 sprites × 12 plants
= 84**. Requirements:
- Stage silhouettes must be distinguishable per-plant *and* per-stage at ×2 zoom;
  stage 4 of every plant gets dot-eyes + sparkle-ready crown.
- Wilting keeps ~80% of the mature silhouette but collapses the crown — readable as
  "same plant, suffering."
- Species visual hooks (match roster traits): Sproutling = single happy leaf-ball ·
  Dewdrop Radish = pink rump poking out · Sunpetal = mini sunflower, face in the disc ·
  Puffbean = pea-pod that visibly swells · Honeyroot = amber-dripping carrot-top,
  faint warm aura ring baked as 1 px rim light · Glowcap = teal-glow mushroom
  (glow-cyan accents, self-lit: ignore NW sun rule for its cap) · Prickleberry = smug
  cactus-berry with 1 px thorns · Chimebloom = bluebell cluster with tiny bell clappers
  · Emberchili = chili with ember-flecks (sun ramp) · Frostfern = crystalline fern
  (frost ramp) · Moonmelon = huge cream-glowing melon, vine face · Crownrose = regal
  rose with a tiny gold crown (aura is VFX, not baked).
- **Extra objects:** carried Moonmelon (24×24), dropped Moonmelon (32×32, 2-frame glint).

## 6. Biome tiles & decor (6 biomes — GAME_DESIGN §10)

Per biome: **ground ×4 variants** (32×32, seamless within biome and edge-compatible with
neighbors via the shared near-edge lip) · **decor ×4** (32×48 non-blocking props) ·
**resource node ×1** (2 frames). Universal island set: **water/void edge ×8** pieces
(N/S/E/W edges + 4 corners, animated shoreline 2 frames each) + pond tile ×2 frames.

Biome identity anchors: Meadow (leaf ramp + daisies, butterflies decor) · Marsh (teal
mud, reeds, puddle shine spots, dragonfly) · Sunscorch (sun ramp cracked clay, poppies,
heat-shimmer handled by VFX) · Shadegrove (rot-ramp mosses, giant mushrooms, fireflies)
· Frostfield (frost ramp, crystals, breath-fog handled by VFX) · Ashland (soil-ramp
charcoal + ember accent flecks, obsidian shards, ember vent 2-frame node).

Biome math: 6×(4+4+2) + 8×2 + 2 = **78 tiles/props**.

## 7. Devices, hazards, critters

- **Devices (8, 32×48, idle + active frame = 2 each; Gnome and Barrow Bot instead get
  mini-sprites):** Sprinkler Totem (active = spray pose; spray arc is VFX) · Drip Line
  (1 emitter + 1 repeatable hose segment tile) · Seed Slinger · Harvest Gnome **walking
  mini-sprite 24×24, 4-frame walk ×2 facings + 2-frame grab** · Compost Bin (chomp
  frame) · Scarecrow (flap frame) · Barrow Bot **24×24, 4-frame roll ×2 facings, empty +
  loaded variants** · Bloom Beacon (charged glow frame + dim frame). ≈ **34 frames**.
- **Hazard actors:** aphid 16×16 (2f crawl + squash pop 2f) · crow 32×32 (fly 4f, peck
  2f) · hail shadow 16×8 + hailstone 8×8 (fall 2f + shatter 2f) · mole 24×24 (emerge 2f,
  smug 1f) · Drought Snap = HUD icon + palette-shift, no sprite · Rot Bloom uses rot
  tiles + burst VFX. ≈ **18 frames**.
- **Friendly critters:** bee 16×16 (2f) · Puffbean flung-seed 8×8 (2f spin). **4 frames.**

## 8. Icons & UI motifs

- **Card icons: 26** (24×24, on the card-frame rarity borders: leaf-green / dew-blue /
  sunset-orange / moonlight-pink — 4 border frames at 96×128 for the draft screen).
- **Device shop icons: 8** · **seed-belt icons: 12** (each = stylized seed packet with
  the plant's face) · **currency: Bloom petal-coin + Amber drop, 2 sizes (24, 16)** ·
  **emotes: 8** (16×16: ❗💧🌸😱🐝👍🏃🎉 as drawn pixel icons, not unicode) · **tool
  cursors: 4** (water/plant/harvest/shovel).
- **UI chrome:** 9-slice parchment panel (cream ramp, 48×48 source) · 9-slice button ×2
  states · quota bar (liquid-fill, 3-slice + shimmer overlay 4f) · Vitality leaf-ring
  (24 leaves; states full/amber/red as 3 tints of 1 leaf sprite + shed-leaf VFX) ·
  hazard-forecast strip icons ×6 · off-screen droplet arrow · room-code plaque ·
  Festival Bell (32×48, 3f ring).
- Icon count: 26+4+8+12+4+8+4 + ~20 chrome pieces ≈ **86 UI assets**.

## 9. VFX sprites (32×32 unless noted)

petal fountain 6f · droplet splash 4f · water arc 4f · soil-darken stain 1f · mature
sparkle 4f · stage-up leaf ring 4f · rescue "phew" 4f · rot burst 6f · compost chomp
dust 4f · beacon pulse 64×64 6f · golden-hour overlay tint (screen shader spec, no
sprite) · bell shockwave 4f · zzz bubble 2f · thirst droplet bubble 2f · wilt
exclamation bubble 2f · heat shimmer 3f · breath fog 2f · confetti 4f ≈ **62 frames**.

## 10. Sprite sheets, naming, delivery

- **Atlases:** pack per category into **1024×1024 PNG-32** sheets, **1 px transparent
  padding** between frames, no rotation, POT dimensions. Target sheets:
  `atlas_char.png`, `atlas_plants_a.png`/`_b.png`, `atlas_tiles_meadow.png` … one per
  biome, `atlas_tiles_universal.png`, `atlas_devices.png`, `atlas_hazards.png`,
  `atlas_vfx.png`, `atlas_ui.png`, `atlas_icons.png`. Each atlas ships with a sidecar
  JSON (`same-name.json`, TexturePacker-style hash format: frame name → {x,y,w,h,
  anchorX,anchorY}).
- **Frame naming (also the individual-file naming pre-packing), all lowercase snake:**
  - `char_p1_<anim>_<facing>_<f>.png` → `char_p1_walk_se_03.png`
  - `plant_<slug>_s<1-4|4b>|wilt|husk.png` → `plant_moonmelon_s4.png`
  - `tile_<biome>_<ground|decor|node>_<n>[_f<n>].png` → `tile_marsh_ground_2.png`
  - `tile_uni_<piece>[_f<n>].png` (plots, rot, edges, molehill…)
  - `dev_<slug>_<idle|active|f#>.png`, `haz_<slug>_<anim>_<f>.png`,
    `vfx_<slug>_<f>.png`, `icon_card_<slug>.png`, `icon_seed_<slug>.png`,
    `ui_<piece>[_state].png`, `emote_<slug>.png`
  - Slugs = roster names lowercased, e.g. `honeyroot`, `bloom_beacon`, `crow_raid`.
- **Deliverables:** individual native PNGs in `art/src/<category>/`, packed atlases +
  JSON in `art/atlas/`, the frozen 48-color palette as `art/palette/plantboy48.gpl`
  (+ `.hex` list), and a contact-sheet PNG per category for human review.

## 11. Complete MVP asset manifest (summary of §3–§9)

| Category | Assets/frames |
|---|---|
| Character (1 body, 2 authored facings, 10 anims) | 80 frames (+3 outfit index-swap specs) |
| Universal pieces (shadow, plots, rot, structures, Bencho, World Tree) | ~34 |
| Plants (12 × 7 states) + melon objects | 87 |
| Biome tiles/decor/nodes + island edges | 78 |
| Devices (+ gnome & barrow mini-sprites) | 34 |
| Hazard actors + friendly critters | 22 |
| Icons & UI chrome | 86 |
| VFX | 62 |
| **Total** | **≈ 483 native frames** |

Production order for the imagegen worker (each phase is independently reviewable):
① palette freeze + Meadow ground + plots + Sproutling 7-state + character idle/walk/water
(the vertical slice look-lock) → ② remaining character anims + plants 2–8 → ③ devices +
universal structures → ④ remaining biomes + hazards → ⑤ plants 9–12 + VFX → ⑥ UI/icons.
Look-lock rule: nothing past phase ① starts until a composed mock screenshot (assembled
from phase-① assets at ×3 zoom) is approved.

## 12. Runtime integration reconciliation

The runtime delivery manifest is an additive, versioned superset of the native library. It
preserves the source ASSET_MANIFEST.json, all native frames, the Plantboy 48 palette,
transparent PNG-32 atlases, one-pixel padding, no rotation, and the authored pivots. It adds
same-origin atlas paths, SHA-256 image hashes, animation aliases for mirrored SW/NW facings,
roster bindings, biome streaming metadata, and cache/version metadata; it does not change
simulation state names or art geometry.

For multi-tile footprints, the renderer may derive a sortAnchor at the front-most declared
footprint tile (width - 1, height - 1) for depth sorting. This is presentation metadata
only: the recorded native anchor, footprint, collision, and interaction rules remain
authoritative. All UI labels and accessibility copy remain DOM text; art files supply motifs,
icons, and key art without baked labels, emoji, remote assets, runtime repacking, or
placeholder visuals.
