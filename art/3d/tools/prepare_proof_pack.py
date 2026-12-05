"""Write the versioned proof-pack provenance and sidecar records.

The prompt strings are the exact built-in image_gen prompts used to make the
selected, committed concept and orthographic reference images.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path


REPO = Path(__file__).resolve().parents[3]
ART3D = REPO / "art" / "3d"
CONFIG = json.loads((ART3D / "tools" / "proof_assets.json").read_text())
MANIFEST = json.loads((REPO / "ASSET_MANIFEST.json").read_text())
CREATED_AT = datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


PROMPTS = {
    "char_plantboy": {
        "concept": """Use case: stylized-concept
Asset type: editable Blender modeling concept for the engine-neutral GLB proof asset char_plantboy
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the semantic-state reference, char_p1_idle_se_01.png.
Primary request: Create an original clean stylized 3D maquette concept for Plantboy, the friendly player gardener, at a final gameplay scale of approximately 0.80 m wide × 1.35 m tall × 0.65 m deep.
Scene/backdrop: uncluttered matte warm-light-gray studio background with a barely visible contact line; no environment.
Subject: a tiny childlike gardener with a big round head, tiny boots, green outfit, a wide straw hat with one sprout leaf emerging from the crown, and one oversized rounded copper watering can held in the right hand. The hat-plus-leaf-plus-can silhouette must remain unmistakable.
Style/medium: original handcrafted storybook low-poly 3D game maquette; chunky rounded toy-like forms, smooth faceted geometry, not pixel art.
Composition/framing: full body, neutral relaxed idle pose, standing squarely so all proportions and the complete silhouette are readable; three-quarter front is allowed only for this concept.
Lighting/mood: soft directional studio light from upper left/NW, cheerful and warm; no dramatic shadows.
Color palette: Plantboy leaf greens, soft cream/straw, soil brown, copper, petal-warm outfit accent, plum silhouette accents only as painted detail.
Materials/textures: matte cloth and straw, softly rough copper, simple painted eyes, gentle wood/soil warmth.
Text (verbatim): ""
Constraints: Preserve the supplied Plantboy identity; friendly face; watering can stays in the same modeled hand; no redesign of approved identity; no text, logo, watermark, extra props, extra characters, background scenery, weapons, third-party characters, or copyrighted inputs. Keep the contact point visible and do not hide it with a cast shadow.
Avoid: pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism, hard industrial design, platform, turntable, labels.""",
        "orthographic": """Use case: stylized-concept
Asset type: orthographic modeling reference sheet for the engine-neutral GLB proof asset char_plantboy
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the current native sprite semantic reference, char_p1_idle_se_01.png; Image 4 is the approved identity concept, concept_v001.png.
Primary request: Produce one coherent multi-view model sheet for exactly the same original Plantboy character shown in Image 4, for Blender modeling. Final gameplay scale is 0.80 m wide × 1.35 m tall × 0.65 m deep.
Scene/backdrop: a single solid warm-light-gray background with a subtle, thin common ground/contact line only.
Subject: the same childlike gardener with the same wide straw sprout-hat, same two green sprout leaves, same green outfit and petal-warm neckerchief, same tiny boots, same friendly dot eyes, and the same oversized rounded copper watering can held in the right hand.
Style/medium: clean original stylized low-poly 3D model sheet, not pixel art, not photorealism.
Composition/framing: one orderly five-view sheet: front, back, left, right, and top orthographic views. Every view uses the identical neutral standing pose, expression, proportions, hat, leaf count, watering can, material boundaries, equal scale, and aligned ground contact line. No perspective or three-quarter view.
Lighting/mood: flat neutral studio lighting sufficient to show form; no directional cast shadows.
Color palette: Plantboy leaf green, straw cream, soil brown, copper, petal-warm accent, soft skin, plum only as a restrained painted accent.
Materials/textures: matte straw and fabric, soft rough copper, simple painted eyes.
Text (verbatim): ""
Constraints: Preserve Image 4 identity exactly. All five views must be full silhouette and match each other; no labels, captions, arrows, measurements, text, logo, watermark, platform, turntable, cast shadow, extra prop, extra character, background scenery, weapons, third-party characters, or copyrighted inputs.
Avoid: perspective, inconsistent hand/can placement, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism, redesign."""
    },
    "plant_sproutling_s1": {
        "concept": """Use case: stylized-concept
Asset type: editable Blender modeling concept for the engine-neutral GLB proof asset plant_sproutling_s1
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the semantic-state reference, plant_sproutling_s1.png.
Primary request: Create an original clean stylized 3D maquette concept for Sproutling in its sprout state, a tiny happy leaf-ball just emerging from a tilled plot, at approximately 0.48 m wide × 0.42 m tall × 0.48 m deep.
Scene/backdrop: uncluttered matte warm-light-gray studio background with a thin visible contact line; no environment.
Subject: a small round soft leaf-green sprout body just breaking the soil surface, two tiny fresh leaves at the crown, a friendly suggestion of a face with two simple dark dot eyes, and only a compact circular soil-contact base.
Style/medium: original handcrafted storybook low-poly 3D game maquette; chunky rounded toy-like silhouette, smooth faceted geometry, not pixel art.
Composition/framing: full subject in a neutral upright sprout pose, front three-quarter concept view, fully visible silhouette.
Lighting/mood: gentle top-left/NW studio light, hopeful and warm, no obscuring shadow.
Color palette: Plantboy leaf green, soil/bark brown, cream highlight, restrained plum accent.
Materials/textures: matte leaf surface with a subtle vein suggestion; soft rough soil; no plastic gloss.
Text (verbatim): ""
Constraints: Preserve the supplied Sproutling sprout semantics: tiny, round, young, readable as a new plant; keep exactly two crown leaves and two simple eyes; no flower, fruit, arms, tools, pot, extra props, extra characters, background scenery, text, logo, watermark, platform, cast shadow, third-party character, or copyrighted input.
Avoid: mature oversized foliage, wilt posture, husk damage, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism.""",
        "orthographic": """Use case: stylized-concept
Asset type: orthographic modeling reference sheet for the engine-neutral GLB proof asset plant_sproutling_s1
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the current native sprite semantic reference, plant_sproutling_s1.png; Image 4 is the approved identity concept, concept_v001.png.
Primary request: Produce one coherent five-view model sheet for exactly the same original Sproutling sprout in Image 4 for Blender modeling, at 0.48 m wide × 0.42 m tall × 0.48 m deep.
Scene/backdrop: single solid warm-light-gray background with a thin common ground/contact line only.
Subject: same small round leaf-green sprout body, exactly two fresh crown leaves, same two dot eyes, and same compact soil-contact base.
Style/medium: clean original stylized low-poly 3D model sheet, not pixel art or photorealism.
Composition/framing: front, back, left, right, and top orthographic views only; same neutral upright pose, equal scale, same proportions, same leaf count, same face placement/material boundaries, and aligned contact lines in each view.
Lighting/mood: flat neutral studio lighting with no cast shadows.
Color palette: Plantboy leaf green, soil brown, cream highlights, restrained plum accent.
Materials/textures: matte leaf and soft rough soil.
Text (verbatim): ""
Constraints: Preserve Image 4 identity exactly; full silhouette per view; no labels, captions, arrows, measurements, text, logo, watermark, platform, turntable, extra props, extra characters, scenery, third-party characters, or copyrighted inputs.
Avoid: perspective, flower/fruit additions, mature/wilt/husk details, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism."""
    },
    "plant_sproutling_s4": {
        "concept": """Use case: stylized-concept
Asset type: editable Blender modeling concept for the engine-neutral GLB proof asset plant_sproutling_s4
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the semantic-state reference, plant_sproutling_s4.png.
Primary request: Create an original clean stylized 3D maquette concept for Sproutling in its mature state, a larger cheerful round leaf plant ready for a crown sparkle VFX socket, at approximately 0.78 m wide × 0.88 m tall × 0.78 m deep.
Scene/backdrop: uncluttered matte warm-light-gray studio background with a thin visible contact line; no environment.
Subject: a chunky round saturated leaf-green mature plant with a confident upright silhouette, two broad rounded leaves at the crown, a clearly readable friendly face with two simple dark dot eyes, a small crown/leaf junction reserved for a sparkle origin, and a compact circular soil-contact base.
Style/medium: original handcrafted storybook low-poly 3D game maquette; chunky rounded toy-like silhouette, smooth faceted geometry, not pixel art.
Composition/framing: full subject in a neutral upright mature pose, front three-quarter concept view, fully visible silhouette.
Lighting/mood: gentle top-left/NW studio light, alive and celebratory, no obscuring shadow.
Color palette: Plantboy leaf greens with soft cream accents, soil/bark browns, tiny optional glow-cyan sparkle cue only at the crown, restrained plum accent.
Materials/textures: matte broad leaves with subtle direction-neutral vein suggestions, soft rough soil; no plastic gloss.
Text (verbatim): ""
Constraints: Preserve the supplied Sproutling mature semantics: same species as the young state, clearly bigger and healthier, exactly two crown leaves and a friendly face; no flower, fruit, arms, tools, pot, extra props, extra characters, scenery, text, logo, watermark, platform, cast shadow, third-party character, or copyrighted input.
Avoid: wilt posture, faceless husk, thorns, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism.""",
        "orthographic": """Use case: stylized-concept
Asset type: orthographic modeling reference sheet for the engine-neutral GLB proof asset plant_sproutling_s4
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the current native sprite semantic reference, plant_sproutling_s4.png; Image 4 is the approved identity concept, concept_v001.png.
Primary request: Produce one coherent five-view model sheet for exactly the same original mature Sproutling in Image 4 for Blender modeling, at 0.78 m wide × 0.88 m tall × 0.78 m deep.
Scene/backdrop: one solid warm-light-gray background with a thin common ground/contact line only.
Subject: same round mature leaf-green body, same exactly two broad crown leaves, same friendly face, same crown junction for a sparkle socket, same compact soil-contact base.
Style/medium: clean original stylized low-poly 3D model sheet, not pixel art or photorealism.
Composition/framing: front, back, left, right, and top orthographic views only; same neutral upright pose, equal scale, same proportions, same leaf count, same face/material boundaries, and aligned contact lines in every view.
Lighting/mood: flat neutral studio lighting without cast shadows.
Color palette: Plantboy leaf greens, soft cream accents, soil browns, only a tiny cyan crown cue.
Materials/textures: matte leaf surface and soft rough soil.
Text (verbatim): ""
Constraints: Preserve Image 4 identity exactly. Full silhouette each view; no labels, captions, arrows, measurements, text, logo, watermark, platform, turntable, extra props, extra characters, scenery, third-party characters, or copyrighted inputs.
Avoid: perspective, flower/fruit/arms additions, wilt or husk posture, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism."""
    },
    "plant_sproutling_wilt": {
        "concept": """Use case: stylized-concept
Asset type: editable Blender modeling concept for the engine-neutral GLB proof asset plant_sproutling_wilt
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the semantic-state reference, plant_sproutling_wilt.png.
Primary request: Create an original clean stylized 3D maquette concept for Sproutling in its wilt state, still recognizably the mature round leaf plant but sorrowfully drooped, at approximately 0.78 m wide × 0.64 m tall × 0.78 m deep.
Scene/backdrop: uncluttered matte warm-light-gray studio background with a thin visible contact line; no environment.
Subject: the same round Sproutling species with its body gently sagged, exactly two broad crown leaves collapsed downward and outward, a small tired sad face still readable, muted/desaturated leaf greens with a restrained rot-shade tint, and the same compact circular soil-contact base.
Style/medium: original handcrafted storybook low-poly 3D game maquette; chunky rounded toy-like silhouette, smooth faceted geometry, not pixel art.
Composition/framing: full subject in a neutral still wilted pose, front three-quarter concept view, fully visible silhouette.
Lighting/mood: soft top-left/NW studio light, sympathetic but not scary, no obscuring shadow.
Color palette: dusty leaf green, muted soil brown, controlled rot/shade purple, subtle cream highlight; no black decay.
Materials/textures: matte leaf surface with direction-neutral subtle veins, soft rough soil.
Text (verbatim): ""
Constraints: Preserve Sproutling identity and approximately 80% of the mature silhouette while clearly collapsing the crown; exactly two drooped leaves; face remains but feels tired; no flower, fruit, arms, tools, pot, extra props, extra characters, scenery, text, logo, watermark, platform, cast shadow, third-party character, or copyrighted input.
Avoid: faceless husk, gore, rot tentacles, thorns, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism.""",
        "orthographic": """Use case: stylized-concept
Asset type: orthographic modeling reference sheet for the engine-neutral GLB proof asset plant_sproutling_wilt
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the current native sprite semantic reference, plant_sproutling_wilt.png; Image 4 is the approved identity concept, concept_v001.png.
Primary request: Produce one coherent five-view model sheet for exactly the same original wilted Sproutling in Image 4 for Blender modeling, at 0.78 m wide × 0.64 m tall × 0.78 m deep.
Scene/backdrop: one solid warm-light-gray background with a thin common ground/contact line only.
Subject: same drooped round Sproutling body, same exactly two broad collapsed crown leaves, same small tired readable face, same muted green/rot-shade material boundary, and same compact soil-contact base.
Style/medium: clean original stylized low-poly 3D model sheet, not pixel art or photorealism.
Composition/framing: front, back, left, right, and top orthographic views only; same still wilted pose, equal scale, same proportions, leaf count, face/material boundaries, and aligned contact lines in each view.
Lighting/mood: flat neutral studio lighting without cast shadows.
Color palette: dusty leaf green, soft soil brown, restrained rot-shade purple.
Materials/textures: matte leaf surface, soft rough soil.
Text (verbatim): ""
Constraints: Preserve Image 4 identity exactly. Full silhouette each view; no labels, captions, arrows, measurements, text, logo, watermark, platform, turntable, extra props, extra characters, scenery, third-party characters, or copyrighted inputs.
Avoid: perspective, living healthy posture, faceless husk, gore, rot tentacles, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism."""
    },
    "plant_sproutling_husk": {
        "concept": """Use case: stylized-concept
Asset type: editable Blender modeling concept for the engine-neutral GLB proof asset plant_sproutling_husk
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the semantic-state reference, plant_sproutling_husk.png.
Primary request: Create an original clean stylized 3D maquette concept for Sproutling in its withered husk state, a compact damaged remnant of the same plant species, at approximately 0.68 m wide × 0.72 m tall × 0.68 m deep.
Scene/backdrop: uncluttered matte warm-light-gray studio background with a thin visible contact line; no environment.
Subject: a small collapsed angular husk with a dry curled two-leaf crown, a cracked gray-plum and soil-brown surface, a low heavy silhouette rooted at a compact circular soil-contact base, and absolutely no eyes, mouth, face, or face suggestion.
Style/medium: original handcrafted storybook low-poly 3D game maquette; chunky readable toy-like damaged silhouette, smooth faceted geometry, not pixel art.
Composition/framing: full subject in a neutral still husk pose, front three-quarter concept view, fully visible silhouette.
Lighting/mood: soft top-left/NW studio light, sad but gentle, no obscuring shadow.
Color palette: Frost/Stone gray, rot/shade plum, dull soil brown, only a trace of drained leaf green.
Materials/textures: dry matte fibrous husk, soft rough soil; no wet rot or plastic gloss.
Text (verbatim): ""
Constraints: Preserve Sproutling species recognition through the two-leaf silhouette but make this a clearly faceless husk; no flower, fruit, arms, tools, pot, extra props, extra characters, scenery, text, logo, watermark, platform, cast shadow, third-party character, or copyrighted input.
Avoid: eyes, mouth, face, expressive character, gore, living green plant, thorns, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism.""",
        "orthographic": """Use case: stylized-concept
Asset type: orthographic modeling reference sheet for the engine-neutral GLB proof asset plant_sproutling_husk
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the current native sprite semantic reference, plant_sproutling_husk.png; Image 4 is the approved identity concept, concept_v001.png.
Primary request: Produce one coherent five-view model sheet for exactly the same original faceless Sproutling husk in Image 4 for Blender modeling, at 0.68 m wide × 0.72 m tall × 0.68 m deep.
Scene/backdrop: one solid warm-light-gray background with a thin common ground/contact line only.
Subject: same low compact collapsed husk, same exactly two dry curled crown leaves, same cracked gray-plum and soil-brown surface, same soil-contact base, and absolutely no eyes, mouth, face, or face suggestion in any view.
Style/medium: clean original stylized low-poly 3D model sheet, not pixel art or photorealism.
Composition/framing: front, back, left, right, and top orthographic views only; same still husk pose, equal scale, same proportions, leaf count, material boundaries, and aligned contact lines in every view.
Lighting/mood: flat neutral studio lighting without cast shadows.
Color palette: Frost/Stone gray, rot/shade plum, dull soil brown, trace drained leaf green.
Materials/textures: dry matte fibrous husk and soft rough soil.
Text (verbatim): ""
Constraints: Preserve Image 4 identity exactly. Full silhouette each view; no labels, captions, arrows, measurements, text, logo, watermark, platform, turntable, extra props, extra characters, scenery, eyes, mouth, face, third-party characters, or copyrighted inputs.
Avoid: perspective, healthy living plant, flower/fruit, gore, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism."""
    },
    "tile_meadow_ground_1": {
        "concept": """Use case: stylized-concept
Asset type: editable Blender modeling concept for the engine-neutral GLB proof asset tile_meadow_ground_1
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the semantic-state reference, tile_meadow_ground_1.png.
Primary request: Create an original clean stylized 3D maquette concept for a one-tile Meadow ground module at exactly 1.00 m × 1.00 m in X/Z and only 0.12 m thick, with the playable top surface at Y=0.
Scene/backdrop: uncluttered matte warm-light-gray studio background; no world environment.
Subject: one simple square low-profile modular meadow turf tile seen from a gentle three-quarter concept angle, with rounded grass-edge thickness, saturated leaf-green turf, a few tiny embedded daisies and a small amount of direction-neutral soil variation only on the vertical edge. The top must remain broadly walkable, plain, and able to meet seamless neighboring tiles.
Style/medium: original handcrafted storybook low-poly 3D game maquette; chunky rounded forms, simple faceted geometry, not pixel art.
Composition/framing: one isolated full tile, entire square silhouette visible and centered; contact with the studio ground is readable.
Lighting/mood: gentle top-left/NW studio light, warm and optimistic, no hiding shadow.
Color palette: Plantboy leaf greens, cream flower centers, petal-warm tiny blooms, soil/bark edge brown, restrained plum line accent.
Materials/textures: matte turf and soil, no baked cast shadow, no noisy photographic grass.
Text (verbatim): ""
Constraints: Preserve one-meter modular tile semantics; no prop, fence, rock, character, plant larger than a tiny embedded daisy, water, raised mound, extra tile, scenery, text, logo, watermark, platform, third-party character, or copyrighted input. No directional decoration that prevents rotation/seam tiling.
Avoid: diamond-only sprite treatment, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism, perspective distortion.""",
        "orthographic": """Use case: stylized-concept
Asset type: orthographic modeling reference sheet for the engine-neutral GLB proof asset tile_meadow_ground_1
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the current native sprite semantic reference, tile_meadow_ground_1.png; Image 4 is the approved identity concept, concept_v001.png.
Primary request: Produce one coherent five-view model sheet for exactly the same one-meter Meadow tile in Image 4 for Blender modeling: 1.00 m × 1.00 m in X/Z, 0.12 m thick, playable top at Y=0.
Scene/backdrop: one solid warm-light-gray background only.
Subject: same simple square low-profile turf tile, same shallow rounded grass edge, same sparse tiny embedded daisies, same small soil edge treatment, and a broadly plain seamless walkable top.
Style/medium: clean original stylized low-poly 3D model sheet, not pixel art or photorealism.
Composition/framing: top, front, back, left, and right orthographic views only. Equal scale, straight square edges, no perspective, and exact matching 1 m X/Z footprint in every view.
Lighting/mood: flat neutral studio lighting with no cast shadows.
Color palette: Plantboy leaf greens, cream and petal-warm tiny flowers, soil/bark edge brown.
Materials/textures: matte turf and soil, no baked lighting.
Text (verbatim): ""
Constraints: Preserve Image 4 identity exactly; no labels, captions, arrows, measurements, text, logo, watermark, platform, extra tile, props, characters, raised obstacles, scenery, third-party characters, or copyrighted inputs. Decoration remains sparse and direction-neutral for modular use.
Avoid: diamond-only sprite treatment, perspective, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism."""
    },
    "tile_uni_tilled_dry": {
        "concept": """Use case: stylized-concept
Asset type: editable Blender modeling concept for the engine-neutral GLB proof asset tile_uni_tilled_dry
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the semantic-state reference, tile_uni_tilled_dry.png.
Primary request: Create an original clean stylized 3D maquette concept for a one-tile dry tilled garden-plot module at exactly 1.00 m × 1.00 m in X/Z and only 0.10 m thick, with the playable top surface at Y=0.
Scene/backdrop: uncluttered matte warm-light-gray studio background; no world environment.
Subject: one simple square low-profile tilled soil tile seen from a gentle three-quarter concept angle, shallow rounded dark soil edge, broad orderly soft furrows across the top, small direction-neutral soil clumps, no sprouts and no water. It must read as a place to plant and meet seamless neighboring plots.
Style/medium: original handcrafted storybook low-poly 3D game maquette; chunky rounded forms, simple faceted geometry, not pixel art.
Composition/framing: one isolated full tile, entire square silhouette visible and centered; contact with studio ground readable.
Lighting/mood: gentle top-left/NW studio light, warm and welcoming, no hiding shadow.
Color palette: Plantboy rich soil/bark browns, cream dry-earth highlight, restrained plum crease accent.
Materials/textures: matte loose soil, no baked cast shadow, no photorealistic dirt noise.
Text (verbatim): ""
Constraints: Preserve one-meter modular tile semantics; no plant, pot, tool, watering can, fence, stone, character, water, raised mound, extra tile, scenery, text, logo, watermark, platform, third-party character, or copyrighted input. Furrows remain clean and rotation-friendly for modular use.
Avoid: diamond-only sprite treatment, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism, perspective distortion.""",
        "orthographic": """Use case: stylized-concept
Asset type: orthographic modeling reference sheet for the engine-neutral GLB proof asset tile_uni_tilled_dry
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the current native sprite semantic reference, tile_uni_tilled_dry.png; Image 4 is the approved identity concept, concept_v001.png.
Primary request: Produce one coherent five-view model sheet for exactly the same one-meter dry tilled plot in Image 4 for Blender modeling: 1.00 m × 1.00 m in X/Z, 0.10 m thick, playable top at Y=0.
Scene/backdrop: one solid warm-light-gray background only.
Subject: same square low-profile dry soil module, same shallow rounded soil edge, same broad evenly spaced soft furrows and sparse direction-neutral soil clumps, no plants or water.
Style/medium: clean original stylized low-poly 3D model sheet, not pixel art or photorealism.
Composition/framing: top, front, back, left, and right orthographic views only. Equal scale, straight square edges, no perspective, matching 1 m X/Z footprint in all views.
Lighting/mood: flat neutral studio lighting with no cast shadows.
Color palette: Plantboy soil/bark brown with cream dry-earth highlight and restrained plum crease.
Materials/textures: matte loose soil, no baked lighting.
Text (verbatim): ""
Constraints: Preserve Image 4 identity exactly; no labels, captions, arrows, measurements, text, logo, watermark, platform, extra tile, plants, water, props, characters, scenery, third-party characters, or copyrighted inputs. Furrows remain clean and modular.
Avoid: diamond-only sprite treatment, perspective, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism."""
    },
    "dev_well": {
        "concept": """Use case: stylized-concept
Asset type: editable Blender modeling concept for the engine-neutral GLB proof asset dev_well
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the semantic-state reference, dev_well_f1.png.
Primary request: Create an original clean stylized 3D maquette concept for the Plantboy garden Well, a readable single-tile structure with a 1.00 m × 1.00 m footprint and approximately 1.35 m total height.
Scene/backdrop: uncluttered matte warm-light-gray studio background with a thin visible contact line; no garden environment.
Subject: a compact friendly round gray-stone well on a square tile footprint, a thick wooden roof frame with a slightly curved shingle roof, a central wooden spindle/crank, a small rope and simple bucket, and a shallow blue water surface visible in the well. It should read as a handcrafted garden contraption, not an industrial machine.
Style/medium: original handcrafted storybook low-poly 3D game maquette; chunky rounded toy-like stone, wood, and copper/rope details, not pixel art.
Composition/framing: full structure in a clear front three-quarter concept view; whole silhouette and ground contact visible.
Lighting/mood: gentle top-left/NW studio light, cozy and useful, no hiding shadow.
Color palette: Frost/Stone gray, soil/bark brown, cream wood highlights, water blue/cyan, optional tiny copper fastening accents, restrained plum detail.
Materials/textures: matte stacked stone, soft rough wood, simple rope, calm water; no baked cast shadow, no gloss-heavy plastic.
Text (verbatim): ""
Constraints: Preserve the supplied Well identity and keep its roof, round stone basin, spindle, rope, bucket, and water readable; no character, no extra props, no plants beyond a tiny optional moss seam, no scenery, text, logo, watermark, platform, weapon, third-party character, or copyrighted input.
Avoid: modern pump, hard industrial machinery, photorealism, pixel-art rendering, voxel cubes, pixel stair-step outlines, giant structure, magical portal.""",
        "orthographic": """Use case: stylized-concept
Asset type: orthographic modeling reference sheet for the engine-neutral GLB proof asset dev_well
Input images: Image 1 is the primary style and silhouette reference, art/reference/plantboy_style_lock.png; Image 2 is the secondary environment, material, and mood reference, art/reference/plantboy_key_art_source.png; Image 3 is the current native sprite semantic reference, dev_well_f1.png; Image 4 is the approved identity concept, concept_v001.png.
Primary request: Produce one coherent five-view model sheet for exactly the same original Plantboy garden Well in Image 4 for Blender modeling, with a 1.00 m × 1.00 m footprint and 1.35 m height.
Scene/backdrop: one solid warm-light-gray background with a thin common ground/contact line only.
Subject: same compact round gray-stone basin, same wooden roof frame and low shingle roof, same horizontal spindle/crank, same rope and bucket, same shallow water surface. The root/anchor is the center of the authoritative tile, not the geometric roof center.
Style/medium: clean original stylized low-poly 3D model sheet, not pixel art or photorealism.
Composition/framing: front, back, left, right, and top orthographic views only; same proportions, material boundaries, roof, basin, crank, rope, bucket and water in every view; equal scale and aligned contact lines.
Lighting/mood: flat neutral studio lighting without cast shadows.
Color palette: Frost/Stone gray, soil/bark brown, cream wood highlight, water blue/cyan, optional copper accent.
Materials/textures: matte stone and wood, soft rope, calm water.
Text (verbatim): ""
Constraints: Preserve Image 4 identity exactly. Full silhouette each view; no labels, captions, arrows, measurements, text, logo, watermark, platform, characters, added garden props, scenery, magical portal, third-party characters, or copyrighted inputs.
Avoid: perspective, modern pump, hard industrial machinery, pixel-art rendering, voxel cubes, pixel stair-step outlines, photorealism."""
    }
}


INTERPRETATIONS = {
    "char_plantboy": "The model sheet varies the hat-leaf silhouette slightly between lateral views. The proof source preserves one wide straw brim, one centered sprout leaf, tiny boots, green outfit, and a copper can held in the modeled right hand. The GLB front is +Z after Blender's standard +Y-up export.",
    "plant_sproutling_s1": "The generated sheet introduces uneven leaf viewing angles. The source resolves this as exactly two small symmetrical crown leaves and two simple front dot eyes; the soil contact remains centered at the root pivot.",
    "plant_sproutling_s4": "The sheet's crown glow is treated only as a reference for the declared SOCKET_vfx_crown, never as a baked light or required emissive. The proof source uses two broad leaves, a round mature body, and two front eyes.",
    "plant_sproutling_wilt": "The source keeps the mature round body at a lower height and lowers two broad leaves independently. It retains a tired face for continuity while preserving the soil-contact pivot at Y=0.",
    "plant_sproutling_husk": "The source retains the two-leaf species silhouette but removes all eye and mouth geometry/material detail. It intentionally favors a compact faceless gray-plum husk over the sheet's more intricate cracks.",
    "tile_meadow_ground_1": "The reference's dense leaf edge would exceed the ground-tile proof budget. The source resolves it as a simple one-meter turf slab with a plain, seamless walkable top and no directional decoration.",
    "tile_uni_tilled_dry": "The source preserves the square one-meter plot and three broad shallow furrows while simplifying decorative pebbles. The top plane remains at the root pivot and the tile is rotation-friendly.",
    "dev_well": "The source simplifies the generated roof shingles and bucket rope into readable low-poly forms. It preserves the stone ring, wood frame, spindle, bucket, water surface, and single-tile anchor."
}


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def relative(path: Path) -> str:
    return path.relative_to(REPO).as_posix()


def write_json(path: Path, value: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n")


prompt_manifest_assets: list[dict] = []


for asset in CONFIG["assets"]:
    asset_id = asset["assetId"]
    concept = ART3D / "concepts" / asset_id / "concept_v001.png"
    orthographic = ART3D / "concepts" / asset_id / "orthographic_v001.png"
    style = REPO / "art" / "reference" / "plantboy_style_lock.png"
    key_art = REPO / "art" / "reference" / "plantboy_key_art_source.png"
    semantic_id = asset["source2dAssetIds"][0]
    semantic = REPO / MANIFEST["assets"][semantic_id]["path"]
    for required in (concept, orthographic, style, key_art, semantic):
        if not required.exists():
            raise RuntimeError("Missing required proof input: " + str(required))
    interpretation = ART3D / "concepts" / asset_id / "interpretation_v001.md"
    interpretation.write_text("# " + asset_id + " — interpretation v001\n\n" + INTERPRETATIONS[asset_id] + "\n")
    inputs = [
        {"path": relative(style), "role": "style_reference", "sha256": digest(style)},
        {"path": relative(key_art), "role": "mood_reference", "sha256": digest(key_art)},
        {"path": relative(semantic), "role": "semantic_state_reference", "sha256": digest(semantic)}
    ]
    tool = {
        "surface": "Codex built-in image_gen",
        "skill": "imagegen",
        "mode": "generate",
        "model": None,
        "seed": None,
        "toolPath": "functions.exec -> image_gen__imagegen"
    }
    common = {
        "schemaVersion": 1,
        "assetId": asset_id,
        "createdAt": CREATED_AT,
        "tool": tool,
        "interpretation": relative(interpretation),
        "approval": {"status": "approved", "by": None, "at": CREATED_AT, "basis": "task_1345_proof_pack_authorization"}
    }
    provenance_dir = ART3D / "provenance" / asset_id
    write_json(provenance_dir / "concept_v001.imagegen.json", {
        **common,
        "purpose": "approved_stylized_concept",
        "prompt": PROMPTS[asset_id]["concept"],
        "inputs": inputs,
        "output": {"path": relative(concept), "sha256": digest(concept)}
    })
    write_json(provenance_dir / "orthographic_v001.imagegen.json", {
        **common,
        "purpose": "orthographic_modeling_reference",
        "prompt": PROMPTS[asset_id]["orthographic"],
        "inputs": inputs + [{"path": relative(concept), "role": "identity_reference", "sha256": digest(concept)}],
        "output": {"path": relative(orthographic), "sha256": digest(orthographic)}
    })
    write_json(ART3D / "manifests" / (asset_id + ".asset.json"), {
        "schemaVersion": 1,
        "assetVersion": "0.1.0",
        "assetId": asset_id,
        "kind": asset["kind"],
        "budgetClass": asset["budgetClass"],
        "source2dAssetIds": asset["source2dAssetIds"],
        "source2dAnimationIds": asset["source2dAnimationIds"],
        "unit": "meter",
        "axes": {"up": "+Y", "forward": "+Z", "handedness": "right"},
        "dimensionsMeters": [0, 0, 0],
        "heightSteps": asset["heightSteps"],
        "pivot": asset["pivot"],
        "footprint": asset["footprint"],
        "collision": asset["collision"],
        "materials": asset["materials"],
        "textures": [],
        "rig": {"armature": "ARM_char_plantboy", "joints": ["JNT_root", "JNT_spine", "JNT_head", "JNT_hand_r"], "maxInfluences": 4, "rootMotion": False} if asset_id == "char_plantboy" else None,
        "clips": asset["clips"],
        "sockets": asset["sockets"],
        "lodExempt": True,
        "lods": [],
        "provenance": "art/3d/provenance/" + asset_id + "/orthographic_v001.imagegen.json",
        "rights": {"status": "project_original", "approved": True, "by": None, "at": CREATED_AT, "basis": "task_1345_proof_pack_authorization"},
        "sha256": {
            "styleReference": digest(style),
            "keyArtReference": digest(key_art),
            "semanticStateReference": digest(semantic),
            "concept": digest(concept),
            "orthographic": digest(orthographic)
        }
    })
    prompt_manifest_assets.append({
        "assetId": asset_id,
        "styleReferences": inputs,
        "calls": [
            {
                "purpose": "approved_stylized_concept",
                "tool": tool,
                "prompt": PROMPTS[asset_id]["concept"],
                "selectedOutput": relative(concept),
                "provenance": relative(provenance_dir / "concept_v001.imagegen.json"),
            },
            {
                "purpose": "orthographic_modeling_reference",
                "tool": tool,
                "prompt": PROMPTS[asset_id]["orthographic"],
                "selectedOutput": relative(orthographic),
                "provenance": relative(provenance_dir / "orthographic_v001.imagegen.json"),
            },
        ],
    })

write_json(ART3D / "provenance" / "PROMPT_MANIFEST.json", {
    "schemaVersion": 1,
    "createdAt": CREATED_AT,
    "generator": "art/3d/tools/prepare_proof_pack.py",
    "toolPath": "functions.exec -> image_gen__imagegen",
    "assets": prompt_manifest_assets,
})

write_json(ART3D / "TOOLCHAIN.json", {
    "schemaVersion": 1,
    "exportProfile": "plantboy_gltf_core_v1",
    "gltf": {"version": "2.0.1", "format": "glTF Binary (.glb)", "axes": "+Y up, +Z forward, right-handed", "unit": "meter"},
    "blender": {"version": "5.2.0 LTS", "platform": "macos-arm64", "installer": {"file": "blender-5.2.0-macos-arm64.dmg", "sha256": "ed4d8390166dec5ea0a2813a03db6221f206ce016442be7f59f41d760972568a", "source": "https://download.blender.org/release/Blender5.2/blender-5.2.0-macos-arm64.dmg"}},
    "node": {"version": "24.11.1", "npm": "11.6.2", "installer": {"file": "node-v24.11.1-darwin-arm64.tar.gz", "sha256": "b05aa3a66efe680023f930bd5af3fdbbd542794da5644ca2ad711d68cbd4dc35", "source": "https://nodejs.org/dist/v24.11.1/node-v24.11.1-darwin-arm64.tar.gz"}},
    "validator": {"package": "gltf-validator", "version": "2.0.0-dev.3.10", "integrity": "sha512-odJ4k0tRkGXiDGn78yDBg+fBbAIvBnXxh3RwAta0emSxGtyagFE8B4xELB1oYe3S5RD8Ci3uZAsZaascH2LAEQ=="},
    "compression": {"draco": False, "meshopt": False, "quantization": False, "ktx2": False, "webp": False},
    "generatedAt": CREATED_AT
})

print("Prepared {} asset sidecars and {} provenance records.".format(len(CONFIG["assets"]), len(CONFIG["assets"]) * 2))
