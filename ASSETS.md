# Plantboy asset library

Version 1.0.0 · original Plantboy project assets · generated 2026-08-03

This library is the visual contract for Plantboy's first playable release. It uses the
binding geometry and palette in `ART_DIRECTION.md`; the native frames are transparent,
hard-edged PNG-32 assets and the web-facing atlas copies live under `public/assets`.
No renderer, simulation, UI logic, networking, or deployment code is included here.

## Source and visual language

The cohesive look-lock is `art/reference/plantboy_style_lock.png`. It was generated with the
built-in OpenAI imagegen tool from a structured Plantboy prompt and inspected before the native
pass. The website key art was generated from that reference, with the same tool, as
`art/reference/plantboy_key_art_source.png`; the optimized presentation copy is
`public/assets/brand/plantboy_key_art.webp`.

The native gameplay frames are produced by the dependency-free `art/tools/build_assets.js`.
Externally-authored frames can override any procedural draw via `art/src-authored/` and the
conform pipeline documented in `ART_IMPORT.md`.
That deterministic pixel pass preserves the imagegen look-lock while making every frame obey
the exact native dimensions, anchors, transparent backgrounds, and frozen palette required by
the game. All art in this task is original to Plantboy and contains no third-party characters,
logos, text, emoji, or copyrighted material.

## Geometry and rendering

- Projection is top-down isometric 2:1. A ground diamond is 32×16 on a 32×32 canvas, occupying
  y=16..31. The tile anchor is `(16,31)`.
- Plants, devices, and authored character frames are 32×48 with anchor `(16,47)`.
- Two-by-two structures use 64×64 with anchor `(32,63)`; the World Tree has a 64×96 source
  frame when the tall runtime version is needed.
- Icons are 24×24, emotes are 16×16, regular VFX are 32×32, and the beacon pulse is 64×64.
- Elevation steps are 8 px. Runtime display zooms are ×2, ×3, and ×4 only.
- Import all gameplay PNGs with nearest-neighbor filtering, no mipmaps, no texture smoothing,
  no rotation, and premultiplied-alpha behavior disabled unless the renderer requires otherwise.
- Sprites have transparent backgrounds. The blob shadow is a separate semi-transparent sprite;
  no gameplay sprite bakes a cast shadow into its background.
- World-to-screen remains `sx=(x-y)·16`, `sy=(x+y)·8`; z-sort by the recorded anchor `sy`.

## Plantboy 48 palette

`art/palette/plantboy48.gpl` and `art/palette/plantboy48.hex` freeze exactly 48 colors: eight
five-step ramps plus eight accents. The single light is from the top-left/NW at roughly 45°.
Exterior silhouettes use `outline-plum` (`#2b1b33`), never pure black. Ground far edges are
left open for seamless tiling; near edges use the darker lip. Gameplay frames avoid gradients,
anti-aliasing, and sub-pixel placement. The only intentional transparency is alpha on effects
and the shared shadow.

## Naming and frame metadata

All names are lowercase snake case and match the binding scheme:

- `char_p1_<anim>_<facing>_<f>.png`
- `plant_<slug>_<state>.png` and `produce_<slug>.png`
- `tile_<biome>_<ground|decor|node>_<variant>[_f<n>].png`
- `tile_uni_<piece>[_f<n>].png`
- `dev_<slug>_<idle|active|anim>[_<facing>_<f>].png`
- `haz_<slug>_<anim>_<f>.png`, `vfx_<slug>_f<f>.png`
- `icon_card_<slug>.png`, `icon_seed_<slug>.png`, `icon_device_<slug>.png`
- `ui_<piece>[_state].png`, `emote_<slug>.png`

Every atlas JSON contains, per frame, the rectangle, source size, pivot, anchor, collision,
footprint, direction, timing recommendation, and tags. The top-level `animations` map records
the frame sequence, fps, loop behavior, and shared collision/footprint data. Atlas placement is
deterministic alphabetical order with 1 px transparent padding, no rotation, and a fixed
1024×1024 RGBA canvas.

## Animation coverage

The hero has 88 authored frames: the 10 brief animations plus a four-frame `garden_death`
failure sequence, authored for SE and NE. Idle and nap are 8 fps, walk/carry-walk are 10 fps,
and action/failure animations are 12 fps. SW and NW are runtime horizontal mirrors, preserving
the canonical watering-can hand.
The P1 petal-warm outfit ramp and the exact palette indices eligible for P2 water, P3 sun, and
P4 rot swaps are recorded in every manifest and the character atlas JSON.

All 12 species include seed cue, sprout, young, budding, mature, harvest-ready (`s4b`),
empowered, wilting, damaged, and faceless withered-husk frames. The seven brief states remain
present as the core sequence; the explicit seed/empowered/damaged states are additive integration
frames requested for the gameplay state machine. Each species also has a produce bust. Moonmelon
has carried and two-frame dropped objects.

Universal tiles cover dry/wet/highlight plots, seed soil, rot stages, water/void edges and
corners, pond animation, molehill/ice-crystal/blocked/expansion/spawn/entrance cues, height
transitions, weather overlays, hazard warning, structures, and World Tree states. The World Tree
uses four 64×96 sway frames plus a 64×96 sapling frame; Bencho has five faces plus a two-frame
blink overlay. Each biome has four seamless ground variants, four readable props, and a
two-frame resource node.

Devices include idle/active states for the six full-size machines plus the Drip Line hose
segments, four-frame Harvest Gnome walk per facing plus two-frame grab, and empty/loaded
four-frame Barrow Bot roll per facing. Hazards and critters include aphid crawl/squash, crow flight/peck, hail
shadow/stone, mole emergence/smug, Drought Snap icon, Rot Bloom burst, bee, and Puffbean seed.
VFX follows the exact 62-frame budget from `ART_DIRECTION.md`.

## Counts and paths

The source-frame count is recorded in `ASSET_MANIFEST.json` and was generated in one run of the
forge:

| Group | Frames |
| --- | ---: |
| Character | 88 |
| Plants, produce, Moonmelon objects | 135 |
| Universal tiles and structures | 57 |
| Biome tiles/decor/nodes | 60 |
| Devices and mini devices | 42 |
| Hazards and critters | 23 |
| Icons and status markers | 66 |
| UI chrome, rarity frames, targeting | 45 |
| VFX | 62 |
| Brand/app-icon family | 6 |
| **Native total** | **584** |

The 483-frame brief budget is preserved as the core coverage; the difference is intentional,
documented additive coverage for the user's explicit seed/empowered/damaged states, produce
busts, universal traversal/weather cues, complete mini-device animations, the requested
garden-death sequence, correct World Tree dimensions/animation coverage, Bencho blink overlays,
status markers, rarity frames, and targeting marker.

`art/src/<category>/` keeps individual native files for integration and future edits.
`art/atlas/` contains the canonical packed PNG/JSON pairs. `public/assets/atlases/` is the
web-ready mirror, and `public/assets/sprites/<category>/` keeps individual PNGs available to
simple imports. `public/assets/brand/` contains the key art, favicon sizes, Apple touch icon,
512 px app icon, title ornament, and app-icon source sizes.

## Integration notes for Sol / Luna / Terra

1. Read `ASSET_MANIFEST.json` instead of reconstructing frame rectangles or anchors.
2. Load the atlas JSON before the PNG and use `frame.anchorX/anchorY` for placement and the
   recorded collision/footprint for world interaction.
3. Keep the art-facing state names stable (`s1`, `s2`, `s3`, `s4`, `s4b`, `wilt`, `husk` plus
   the additive states). `s4b` is the harvest-ready sparkle state.
4. Do not tint plants at runtime for wilt; the wilt frames are intentionally authored as a
   readable desaturated/drooped pose. Empowered frames use a small baked aura rim; larger pulses
   remain VFX.
5. Render SW/NW as horizontal mirrors of SE/NE. Do not hand-edit mirrored PNGs or introduce
   a second character identity.
6. Keep `public/assets/brand/plantboy_key_art.webp` out of gameplay sprite imports; it is a
   presentation asset. The PNG source is retained only for future art-directed crops.
7. UI pieces are intentionally text-free. Localized labels, large-number formatting, room codes,
   rarity names, and accessibility text belong to the later UI layer.
