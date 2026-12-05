# Plantboy 3D asset pipeline decision

- Status: accepted production contract for future 3D asset work
- Decision date: 2026-08-05
- Output target: engine-neutral glTF 2.0.1 Binary (`.glb`)
- Current runtime impact: none
- Scope: decide the path and its contracts; do not generate the roster

## Decision

Plantboy will use the installed Codex built-in `imagegen` skill for original concept art and
multi-view modeling references, then use a human-directed Blender 5.2.0 LTS production pass to
model, retopologize, UV, texture, rig, animate, author LODs and collision metadata, and export
core glTF 2.0.1 GLB files. The selected images, editable Blender source, texture sources, asset
sidecar, provenance record, export log, and validated GLBs are retained in the repository.

No automatic image-to-3D or image-to-Blender stage is selected. None is installed or callable in
the current environment, and therefore none can presently demonstrate acceptable topology,
multi-view consistency, UVs, rigs, provenance, licensing, or repeatability. A future converter may
only replace the Blender blockout step through a new decision after passing the trust gate in this
document; its output would still be Blender-reviewed source rather than a shippable asset.

The production endpoint is a self-contained, core-profile GLB for each asset and LOD. Canonical
GLBs use no required glTF extension, no engine-specific shader, no embedded camera or light, and
no geometry or texture extension compression. This is a deliberate portability choice. A later
renderer spike may derive separately named compressed delivery variants only after all target
loaders have been selected and measured; it may not replace the canonical GLB.

This decision does **not** approve a browser-engine migration. `ENGINE_MIGRATION_SCOPE.md` remains
binding: game authority stays in the deterministic TypeScript simulation, the React DOM remains,
and an engine may only replace the canvas presentation backend after its comparison gates pass.
Collision data in 3D files is presentation/placement metadata and never authorizes engine physics
to become gameplay authority.

## Why this path

The installed image generator is useful for fast, original exploration and consistent reference
iterations. It is not a geometry system: a generated turntable can contradict itself between
views, hide surfaces, or invent asymmetric details. Treating pixels as direct mesh truth would
make those errors structural. Blender supplies the explicit decisions that a production asset
needs: dimensions, topology, pivots, UVs, materials, skeletons, clips, LODs, collision proxies,
names, and a versioned export.

GLB is the handoff because glTF is an API-neutral runtime asset delivery format, defines meters
and a right-handed coordinate system, carries PBR materials, skins, and animation, and is supported
by neutral validators and viewers. One binary file also prevents a model from becoming detached
from its buffers or textures. Editable `.blend` and texture sources remain the authoring truth;
GLB is the immutable runtime delivery truth.

## Evidence reviewed

This decision is based on the dependency handoff from task 1343 and direct review of:

- `ENGINE_MIGRATION_SCOPE.md`;
- `ART_DIRECTION.md`;
- all top-level contracts and the complete record schema of `ASSET_MANIFEST.json`, including its
  587 records, 584 native frames, 16 atlases, and 107 animations;
- `ASSETS.md`;
- `art/reference/plantboy_style_lock.png` at 1536 x 1024;
- `art/reference/plantboy_key_art_source.png` at 1774 x 887; and
- the optimized `public/assets/brand/plantboy_key_art.webp` presentation copy.

The reviewed reference hashes are `bc93c88ed2fd16f94a722b31e749e69d3a2e65f7a7c478861bd7d231f15c89f4`
for the style-lock PNG, `850aa4d7e7c212391e080f6038d91ad8ac002da7b589ce50b904ec62a8bec520`
for the key-art source PNG, and
`8738bc11e323ee238dc37756d8e1be199bd114a40e8080a6aad05cdbdc3700c9` for the WebP copy.

The manifest distinction between 584 native frames and 587 total records is intentional and must
not be normalized away. The three non-native records are the style lock, key-art source, and WebP
key art. The current 2D manifest remains byte-stable and authoritative for the shipped renderer;
future 3D manifests add mappings rather than rewriting it.

### Visual identity observed in the actual references

The style lock is not merely a palette sample. It combines an isometric garden vignette, Plantboy
pose and action studies, and healthy, wilted, and faceless plant-state studies. The key art expands
that language into a floating garden island at sunset with the World Tree, well, workbench,
wood-and-copper devices, water and cyan glow accents, and the plant roster in situ.

The 3D translation must retain these characteristics:

- chunky, rounded, toy-like silhouettes with oversized leaves, hats, flowers, and readable tools;
- friendly wood, soil, cream, leaf, copper, pink, water, frost, and indigo color families;
- the Plantboy hat-leaf-and-watering-can silhouette;
- faces or face suggestions on living mature plants, and the deliberate loss of the face on husks;
- clear silhouette and posture changes for growth, wilt, damage, and empowerment;
- gentle handmade/storybook surfaces, selective cyan or amber glow, and a top-left/NW lighting
  intention; and
- devices that feel like compact garden contraptions rather than hard industrial machinery.

The hot-magenta panel backgrounds in the style sheet are presentation/matting fields, not a
material mandate. The key-art PNG, not the WebP derivative, is the secondary mood reference.

Plantboy 48 remains the approved color script and swatch library. It does **not** turn 3D into
voxel art, quantized vertex positions, indexed-color textures, one-pixel bevels, or modeled pixel
outlines. Base colors may use the 48 swatches directly or carefully interpolate around them for
material response. Plum silhouette accents may be painted or implemented later as a renderer
effect, but outline shells and pixel stair-stepping are forbidden as default geometry. Directional
light and cast shadows are not baked into base-color textures.

## Tooling inventory and pins

Inventory was performed on 2026-08-05 from the callable tool registry, installed Codex skill and
plugin catalogs, project dependencies, global Node and Python packages, `PATH`, and macOS
applications. Primary documentation and release sources were checked at the links below.

| Capability | Current state | Decision |
| --- | --- | --- |
| Codex `imagegen` skill and built-in `image_gen` tool | Installed and callable. Built-in mode requires no `OPENAI_API_KEY`; project-bound outputs are copied from Codex storage into the repository. The skill supports generation with reference images and deliberate one-change iterations. | Selected for concepts and multi-view reference sheets. Do not use the API/CLI fallback. |
| Image-to-3D / image-to-Blender tool | No matching callable tool, skill, plugin, application, executable, global package, Python package, or project package was found. | No automatic conversion stage. |
| Blender | Not installed in `PATH` or Applications. | A follow-on implementation installs and locks free Blender **5.2.0 LTS**, released 2026-07-14 and supported through July 2028. The current macOS ARM64 installer SHA-256 is `ed4d8390166dec5ea0a2813a03db6221f206ce016442be7f59f41d760972568a`. |
| Blender glTF importer/exporter | Not available until Blender is installed. It is bundled with Blender and supports GLB, core metallic-roughness materials, extras/custom properties, skins, animation, and +Y-up export. | Selected exporter, driven headlessly by a checked-in script in the implementation task. |
| glTF validator | No validator executable or package is installed. The Khronos validator's current npm package is `gltf-validator@2.0.0-dev.3.10`, integrity `sha512-odJ4k0tRkGXiDGn78yDBg+fBbAIvBnXxh3RwAta0emSxGtyagFE8B4xELB1oYe3S5RD8Ci3uZAsZaascH2LAEQ==`. | Add that exact package to the project lockfile in the implementation task and run it under the repository's Node 24.11.1 toolchain. |
| glTF transform/compression tools | No `gltf-transform`, `gltfpack`, Assimp, Draco encoder, BasisU, or `toktx` installation was found. | Not required by canonical production. Do not add one merely to shrink the first GLBs. |
| Three.js | Not a project dependency, global package, or installed CLI. The official `GLTFLoader` supports core glTF and several optional extensions, but decoder setup is required for compressed extensions. | Not required by asset production and not selected as an engine. A later engine comparison may choose it independently. |
| Current Plantboy renderer | Pixi 8.12.0, sprite atlases, and the engine-neutral presentation read model. | Unchanged. There is no 3D runtime dependency in this task. |
| `/usr/bin/usdcat` | Installed USD inspection utility; it is not a glTF authoring or validation path. | Excluded. USD is not an intermediate format in this pipeline. |

The future `art/3d/TOOLCHAIN.json` must repeat the Blender version and installer hashes for every
supported authoring platform, the glTF specification version, validator package version and npm
integrity, and an `exportProfile` value of `plantboy_gltf_core_v1`. It must never use `latest`.

## Production flow

```text
ART_DIRECTION + ASSET_MANIFEST + style-lock PNG + key-art source PNG
                               |
                               v
              built-in imagegen concept exploration
                               |
                 approved concept + exact prompt record
                               |
                               v
           built-in imagegen multi-view reference sheet
                               |
         human consistency check and recorded interpretation notes
                               |
                               v
     Blender 5.2.0 LTS blockout -> production mesh -> UV/material
                  -> rig/clips -> LODs -> collision/sockets
                               |
                   headless locked export profile
                               |
                               v
             core glTF 2.0.1 GLB + manifest + hashes
                               |
                               v
         Khronos validation + budget/contract validation
```

### 1. Select the semantic asset

Start from a stable current slug and state, not from a free-form filename. Record the current 2D
frame or animation IDs that the new asset represents. Examples are `char_plantboy`,
`plant_sproutling_s4`, `dev_bloom_beacon`, `struct_world_tree`, and
`tile_meadow_ground_01`.

One independently loadable semantic variant is one asset ID. A deformation of one topology belongs
in an animation clip. A state that changes topology or material set materially is a separate asset
ID. Do not ship hidden alternative meshes in one scene and depend on engine-specific visibility.

### 2. Generate and approve a concept

Use built-in `image_gen` with the `stylized-concept` use-case slug in the prompt. Load the
repository reference PNGs so they are actually visible to the tool, then label their roles:

- Image 1: primary style and silhouette reference,
  `art/reference/plantboy_style_lock.png`;
- Image 2: secondary environment, material, and mood reference,
  `art/reference/plantboy_key_art_source.png`; and
- Image 3, when applicable: the current native sprite/contact-sheet crop as the semantic-state
  reference.

The concept prompt must state the asset ID, gameplay role, target dimensions in tiles/meters,
required silhouette, materials, Plantboy color families, face/state rules, and forbidden additions.
Ask for a clean stylized 3D maquette or model-design rendering, not pixel art. Require a neutral
background, full silhouette, no text, no watermark, no logos, no extra props, no cast shadow that
hides the contact point, and no redesign of approved identity.

Issue one built-in call per asset or variant. Do not silently switch to the API/CLI image generator,
which would add an API-key dependency. Iterate one targeted change at a time and repeat identity
invariants on every edit.

### 3. Generate the multi-view sheet

After one concept is approved, use it as the identity reference for a new model sheet. Require:

- front, back, left, right, and top orthographic views;
- the same neutral pose, expression, proportions, clothing, leaf/flower count, tools, and material
  boundaries in every view;
- equal scale and aligned ground/contact lines;
- flat neutral lighting and an uncluttered solid background;
- no perspective, three-quarter views, text, labels, turntable platform, cast shadow, or added
  detail; and
- a separate close detail image only when the modeler cannot resolve a required feature.

Generated views are evidence, not measurements. A human must mark inconsistencies and write the
chosen interpretation before modeling. The sheet may not be photogrammetrically reconstructed or
fed into an unapproved converter.

Built-in image generation does not expose a stable seed or promise byte-identical regeneration.
Pipeline reproducibility therefore starts at the approved, committed image bytes. The exact prompt,
input hashes, output hash, tool surface, and approval are retained; downstream modeling/export is
version-pinned and repeatable from those selected inputs.

### 4. Model in Blender

Create the blockout at final scale around the asset pivot. Use the orthographic sheet as image
planes, but continuously compare the model under an orthographic isometric camera and in silhouette.
Resolve generated contradictions intentionally. Retopologize for deformation and the post-export
triangle budgets; do not ship a sculpt, remesh, neural reconstruction, or unapplied procedural
stack as the production mesh.

The `.blend` file must contain collections named `SOURCE`, `EXPORT`, `COLLISION`, `SOCKETS`, and
`REFERENCE`. Only `EXPORT`, declared collision meshes, declared sockets, the deform skeleton, and
declared animation actions may reach GLB. High-poly sculpts, image planes, control rigs, cameras,
lights, and render-only helpers remain source-only.

### 5. Author materials, rig, clips, LODs, collision, and sockets

Use only the contracts below. The checked-in headless export script, created in the first
implementation task, must reject an asset that lacks its sidecar or exceeds a budget. Manual export
from an artist's remembered settings is not a production path.

### 6. Export and validate

Export each LOD to its own self-contained GLB, create a machine-readable report, run the Khronos
validator and Plantboy contract validator, and hash the final bytes. Only validated files may be
copied byte-for-byte into `public/assets/models/` by a later integration task.

## File and retention contract

The first implementation task creates this layout. This decision creates none of the roster:

```text
art/3d/
  TOOLCHAIN.json
  concepts/<asset_id>/
    concept_v001.png
    orthographic_v001.png
    interpretation_v001.md
  provenance/<asset_id>/
    concept_v001.imagegen.json
    orthographic_v001.imagegen.json
  source/<asset_id>/
    <asset_id>.blend
  textures/<asset_id>/
    <asset_id>_basecolor.png
    <asset_id>_orm.png
    <asset_id>_normal.png            # only when justified
    texture_source/                  # layered/editable sources
  manifests/<asset_id>.asset.json
  exports/<asset_id>/
    <asset_id>_lod0.glb
    <asset_id>_lod1.glb
    <asset_id>_lod2.glb
    <asset_id>.validation.json
    <asset_id>.export.log
  tools/
    export_glb.py
    validate_glb.mjs

public/assets/models/<asset_id>/     # later integration task only
  <asset_id>_lod0.glb
  <asset_id>_lod1.glb
  <asset_id>_lod2.glb
  <asset_id>.asset.json
```

Never overwrite an approved concept or orthographic sheet. Increment `v002`, update the provenance
record, and preserve the superseded file unless a separate repository-retention policy explicitly
allows pruning. Keep original generated bytes, not only crops. Keep layered texture sources and the
`.blend` even when all runtime textures are embedded in GLB. Generated images, Blender source, and
GLBs must never live only under `$CODEX_HOME`, a temp directory, a hosted viewer, or a model service.

The source and public GLBs must be byte-identical. Public copies are derived release artifacts, not
a second export. The asset manifest records SHA-256 for every concept, source texture, `.blend`, GLB,
and validation report that it references.

## Coordinate, scale, and pivot contract

### Runtime GLB coordinates

- glTF 2.0.1 right-handed coordinates are binding: +Y is up, +Z is forward, and the front of an
  asset faces +Z.
- One glTF unit is one meter.
- One Plantboy gameplay tile is exactly `1.0 m x 1.0 m` in X/Z.
- Plantboy world tile `(x, y)` maps to glTF `(X, Z) = (x, y)`; elevation maps to +Y.
- One existing eight-pixel elevation step maps to `0.5 m`.
- A Blender source uses meters, Unit Scale 1.0, +Z up, and faces Blender -Y so the +Y-up glTF export
  faces +Z. Exported root translation and rotation are zero and scale is `[1, 1, 1]`.
- Apply object transforms before export. Negative and non-uniform scale are forbidden on exported
  nodes, joints, collision nodes, and sockets.

Every sidecar records `dimensionsMeters`, `footprintTiles`, and `heightSteps`; no importer may infer
physical size from image dimensions or mesh bounds.

### Pivot rules

| Asset class | Root pivot |
| --- | --- |
| Character, critter, hazard | Ground contact centered between the feet; +Z is the canonical facing. |
| Plant | Center of the gameplay soil contact at Y=0, including drooped/wilted variants. |
| Single-tile prop or device | Center of its authoritative tile at Y=0. |
| Multi-tile structure | Center of the declared gameplay anchor tile at Y=0, not the geometric center. Footprint offsets are explicit in the sidecar. |
| Ground/tile mesh | Center of the tile on its top surface, Y=0; tile bounds are exactly +/-0.5 m in X/Z unless the manifest declares an overlap skirt. |
| Pickup/carried object | Stable object center as root plus a required `SOCKET_grip`; never move the root merely to fit one animation. |

The current gameplay footprint and collision semantics remain authoritative. Mesh bounds never
silently redefine them.

## Naming contract

Asset IDs, files, animation clips, materials, textures, joints, and sockets use ASCII lowercase
snake case except for the uppercase role prefix on Blender/glTF objects. No spaces, dots inside a
stem, Blender numeric suffixes such as `.001`, or engine names are allowed.

| Item | Form | Example |
| --- | --- | --- |
| Asset ID | `<kind>_<slug>[_<state>]` | `plant_sproutling_s4` |
| GLB | `<asset_id>_lod<n>.glb` | `plant_sproutling_s4_lod1.glb` |
| Root node | `ROOT_<asset_id>` | `ROOT_plant_sproutling_s4` |
| Render mesh | `GEO_<asset_id>_lod<n>[_<part>]` | `GEO_char_plantboy_lod0_body` |
| Armature | `ARM_<asset_id>` | `ARM_char_plantboy` |
| Deform joint | `JNT_<name>` | `JNT_hand_r` |
| Material | `MAT_<asset_id>_<role>` | `MAT_char_plantboy_outfit` |
| Texture | `T_<asset_id>_<channel>` | `T_char_plantboy_basecolor` |
| Collision mesh | `COL_<asset_id>_<nn>` | `COL_struct_world_tree_00` |
| Socket | `SOCKET_<role>` | `SOCKET_grip`, `SOCKET_vfx_crown` |
| Animation clip | semantic lowercase snake | `carry_walk`, `tend_uproot` |

Reuse existing roster slugs. The 3D sidecar lists all `source2dAssetIds` and
`source2dAnimationIds`; it does not rename or delete their current manifest records.

## Geometry, LOD, and runtime budgets

Triangle counts are counted from the exported glTF primitives after modifiers, triangulation, UV
and normal splits, and removal of collision meshes. Blender face count is not the gate. Material
count means rendered glTF material primitives and therefore approximates draw-call pressure.

| Class | LOD0 triangles | LOD1 triangles | LOD2 triangles | Materials | Largest texture edge | Unique texture images |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Hero/player actor | 12,000 | 6,000 | 2,500 | 2 | 1024 | 4 |
| Large landmark / World Tree / 2x2 hero structure | 18,000 | 8,000 | 3,000 | 3 | 2048 | 4 |
| Device or regular structure | 6,000 | 3,000 | 1,000 | 2 | 1024 | 4 |
| Plant or medium prop | 3,000 | 1,200 | 400 | 1 | 512 | 3 |
| Small actor, critter, hazard, or pickup | 1,500 | 600 | 200 | 1 | 512 | 2 |
| Biome decor | 2,000 | 750 | 250 | 1 | 512 | 2 |
| Ground or overlay tile | 256 | 128 | 64 | 1 | shared 1024 atlas | 2 shared images |

These are ceilings, not targets. A unique normal map is allowed only where it preserves a visible
material or silhouette cue at the target camera. Plants, small actors, and ground default to base
color plus ORM with no normal map.

LOD files must share the same root pivot, semantic bounds, material roles, skeleton hierarchy,
clip names and durations, sockets, collision metadata, and extras schema. Silhouette and face/state
readability take priority over evenly distributed reduction. LODs switch by projected height:

- LOD0: at least 96 CSS pixels high;
- LOD1: 40 through 95 CSS pixels high; and
- LOD2: below 40 CSS pixels high.

A renderer adds 10% hysteresis around those thresholds. An asset whose exported LOD0 is already at
or below its class's LOD2 ceiling may ship one GLB only; the sidecar must set `lodExempt: true`, give
the measured count, and map all thresholds to that file. glTF LOD extensions, including
`MSFT_lod`, are forbidden; separate GLBs are loader-neutral.

At the `PB-ENGINE-COMPARE-1` workloads defined by `ENGINE_MIGRATION_SCOPE.md`, selected visible LODs
must remain within these aggregate model budgets:

| Workload | Visible rendered triangles | Rendered material primitives | Decoded model-texture residency including mipmaps |
| --- | ---: | ---: | ---: |
| L40 | 250,000 | 80 | 64 MiB |
| L100 | 450,000 | 140 | 96 MiB |

Those caps do not weaken any frame, memory, download, or mobile gate in the migration scope. If the
engine spike needs smaller numbers, reduce assets. Increasing them requires a new measured decision.

## Materials and texture contract

Use glTF core metallic-roughness PBR only. Blender materials must be export-recognized Principled
BSDF graphs. Custom Blender nodes, procedural shaders, renderer-specific materials, material
animation, and baked lighting rigs are source-only and may not be required to reproduce the GLB.

### Material rules

- Default dielectrics use `metallicFactor = 0`; copper/metal parts may use physically plausible
  metallic values. Keep storybook surfaces broadly rough and soft rather than plastic-glossy.
- Use material factors or vertex color for broad palette variation. The Plantboy outfit gets a
  separate `outfit` material role so P1/P2/P3/P4 colors can be supplied by a runtime-neutral sidecar
  mapping without duplicating geometry.
- Use core emissive color/texture sparingly for cyan lamps, Glowcap, dew, or magical cues. Do not
  use emissive geometry as a light source contract.
- Opaque is the default. Cutout foliage may use `alphaMode = MASK` with `alphaCutoff = 0.5`.
  `BLEND` is forbidden for ordinary world assets; reserve transparency for a separately scoped VFX
  path. Base-color alpha is straight, never premultiplied.
- Double-sided materials require an explicit leaf/petal/thin-sheet justification in the sidecar.
- Do not export cameras, lights, environment maps, or shadow-catching planes.

### Texture channels and color spaces

| Texture | File | Encoding / channels |
| --- | --- | --- |
| Base color | `<asset_id>_basecolor.png` | 8-bit PNG, RGB in sRGB, optional straight linear alpha. |
| ORM | `<asset_id>_orm.png` | 8-bit PNG marked Non-Color/linear: R=occlusion, G=roughness, B=metallic. The same image may be bound as occlusion and metallic-roughness. |
| Normal | `<asset_id>_normal.png` | 8-bit PNG marked Non-Color/linear, tangent-space OpenGL convention with +Y green. No alpha. |
| Emissive | `<asset_id>_emissive.png` | 8-bit PNG, RGB in sRGB; counts against the unique-image budget. |

All textures are power-of-two. `plantboy48.hex` values are interpreted as sRGB. Blender Image
Texture nodes use `sRGB` for base color and emissive and `Non-Color` for ORM and normal. AgX or any
other Blender view transform is a preview transform and must not be baked into texture values.
Generate mipmaps at runtime. Do not paint a fixed NW highlight, ambient shadow, or cast shadow into
base color; neutral PBR lighting supplies those. Small painted wear, leaf veins, and material
variation are allowed when they remain readable and direction-neutral.

## Rig and animation contract

Static assets contain no armature or animation. Deforming assets use one exported deform armature:

- hero/player: at most 32 deform joints;
- small actor or animated device: at most 16 deform joints;
- at most four joint weights per vertex, normalized;
- no exported control, mechanism, IK target, or helper bones;
- one skeleton root at the asset pivot, with identity scale and no root motion; and
- an A-pose rest pose for humanoids and a neutral unbent rest pose for plants/devices.

LOD1 and LOD2 retain the same deform-joint names and hierarchy. Lower LODs may drop influences but
not rename joints. Sockets are non-deforming nodes parented to the relevant joint and are never
encoded as bones merely to survive export.

Export actions as distinct glTF animations, sampled at 60 Hz, beginning at time zero. Remove keys
outside the clip. Translation of `JNT_root` is zero in X/Z for every clip; authority and the
presentation buffer own world motion. Constraints must be baked to deform joints. Clip names are
semantic and facing-neutral because the 3D root rotates around +Y.

The first Plantboy rig maps the current facing-specific animation IDs to these clips and nominal
durations. The current manifest's loop behavior is preserved:

| Clip | Duration | Loop | Current semantic source |
| --- | ---: | --- | --- |
| `idle` | 0.500 s | yes | `char_p1_idle_{se,ne}` |
| `walk` | 0.600 s | yes | `char_p1_walk_{se,ne}` |
| `water` | 0.333333 s | yes | `char_p1_water_{se,ne}` |
| `plant` | 0.333333 s | yes | `char_p1_plant_{se,ne}` |
| `harvest` | 0.333333 s | yes | `char_p1_harvest_{se,ne}` |
| `tend_uproot` | 0.333333 s | yes | `char_p1_tend_uproot_{se,ne}` |
| `carry_walk` | 0.600 s | yes | `char_p1_carry_walk_{se,ne}` |
| `nap` | 0.250 s | yes | `char_p1_nap_{se,ne}` |
| `ouch` | 0.166667 s | yes | `char_p1_ouch_{se,ne}` |
| `celebrate` | 0.333333 s | yes | `char_p1_celebrate_{se,ne}` |
| `garden_death` | 0.333333 s | yes | `char_p1_garden_death_{se,ne}` |

The watering can remains in the same modeled hand; 3D rotation replaces sprite mirroring and does
not redesign the character. Other assets derive exact names, durations, and loop flags from their
current animation records unless a later gameplay/presentation contract changes them explicitly.

## Collision, footprint, sockets, and extras

The asset sidecar is authoritative for 3D delivery metadata. A compact copy is embedded on the
single root node under `extras.plantboy`; the embedded object includes `schemaVersion`, `assetId`,
`assetVersion`, `pivot`, `footprint`, `collision`, `sockets`, and `lod`. Blender custom properties
are exported as extras, and the headless script verifies that the sidecar and embedded copy match.
The sidecar records the final GLB SHA-256; the GLB does not embed a sidecar hash, which avoids a
circular hash dependency.

Collision shapes are metadata first:

- allowed primitives: `none`, `box`, `capsule`, `cylinder`, `sphere`, or `convex`;
- dimensions, center, and rotation use glTF meters and coordinates;
- a convex collision mesh is named `COL_<asset_id>_<nn>`, has no material, at most 128 triangles,
  and is excluded from render budgets;
- primitive collision is preferred and needs no collision mesh;
- collision metadata states `authority: "presentation_only"`; and
- `footprint.tiles` is an explicit list of integer `[x,z]` offsets from the anchor tile, not only a
  bounding width/height.

Do not derive collision from render meshes at import time. Do not use collision meshes for
simulation movement, placement legality, hazards, or interactions; map them back to the existing
authoritative collision/footprint contract.

Sockets are identity-transform nodes named by role. At minimum, declare relevant hand grips,
carried-object mounts, VFX origins, projectile origins, sprinkler emitters, plant crown/harvest
points, and ground contact. The sidecar records each socket's parent and purpose. An undeclared
empty node is an export error.

## Asset sidecar minimum schema

`art/3d/manifests/<asset_id>.asset.json` must contain at least:

```json
{
  "schemaVersion": 1,
  "assetVersion": "0.1.0",
  "assetId": "plant_sproutling_s4",
  "source2dAssetIds": ["plant_sproutling_s4"],
  "source2dAnimationIds": [],
  "unit": "meter",
  "axes": {"up": "+Y", "forward": "+Z", "handedness": "right"},
  "dimensionsMeters": [0.8, 0.9, 0.8],
  "pivot": {"kind": "soil_contact", "translation": [0, 0, 0]},
  "footprint": {"anchorTile": [0, 0], "tiles": [[0, 0]]},
  "collision": {
    "authority": "presentation_only",
    "shape": "cylinder",
    "center": [0, 0.3, 0],
    "radius": 0.28,
    "height": 0.6
  },
  "materials": [{"role": "body", "name": "MAT_plant_sproutling_s4_body"}],
  "textures": [],
  "rig": null,
  "clips": [],
  "sockets": [{"name": "SOCKET_vfx_crown", "purpose": "mature sparkle origin"}],
  "lods": [],
  "provenance": "art/3d/provenance/plant_sproutling_s4/orthographic_v001.imagegen.json",
  "rights": {"status": "project_original", "approved": false},
  "sha256": {}
}
```

The example dimensions and collision are illustrative, not authorization to create this roster
asset. Actual values are art-directed and approved per asset before export.

## Prompt and provenance contract

Every imagegen call that contributes to an approved asset has a sibling JSON record. It stores no
credentials and does not invent unavailable tool data:

```json
{
  "schemaVersion": 1,
  "assetId": "plant_sproutling_s4",
  "purpose": "orthographic_modeling_reference",
  "createdAt": "RFC-3339 timestamp",
  "tool": {
    "surface": "Codex built-in image_gen",
    "skill": "imagegen",
    "mode": "generate",
    "model": null,
    "seed": null
  },
  "prompt": "exact final prompt, without secrets",
  "inputs": [
    {"path": "art/reference/plantboy_style_lock.png", "role": "style_reference", "sha256": "..."},
    {"path": "art/reference/plantboy_key_art_source.png", "role": "mood_reference", "sha256": "..."}
  ],
  "output": {"path": "art/3d/concepts/plant_sproutling_s4/orthographic_v001.png", "sha256": "..."},
  "interpretation": "path to the human inconsistency-resolution note",
  "approval": {"status": "approved|rejected|superseded", "by": null, "at": null}
}
```

If the built-in tool reports a model/version or seed, record it verbatim; otherwise keep `null`.
Never guess a backend model from the skill documentation. Record every input image by role and
hash, including an existing sprite crop. The existing style lock and key art have tool and purpose
metadata but no exact prompt record, so new production references must not repeat that gap.

## Rights and license rules

- Concepts must be original Plantboy work based on project-owned references and prompts. Do not
  request another game, artist, studio, living artist, trademark, character, or product style.
- No third-party reference enters the pipeline without a retained source URL/path, creator,
  acquisition date, exact license/permission text, permitted-use review, and SHA-256. “Found
  online” is not a license.
- The built-in imagegen route is preferred partly because it does not require adding credentials or
  uploading references to a newly adopted paid service. Do not add paid-service accounts, API keys,
  trials, or click-through model services under this decision.
- An automatic tool's open-source code license does not establish rights to its training data or
  generated output. Any future converter must pass both tool-license and output-rights review.
- Every sidecar sets rights status to `unreviewed`, `project_original`, or `third_party_approved`,
  lists all inputs, and records a human approval. Only the latter two may enter `exports/`.
- Do not add a public SPDX license or promise exclusivity for Plantboy assets without an explicit
  repository-level owner decision; this repository currently has no top-level asset license file.
- Preserve the GLB `asset.copyright` field and provenance. Do not strip authorship or license
  records during optimization or public copying.

## Export profile: `plantboy_gltf_core_v1`

The checked-in Blender script must set and verify these options rather than relying on UI memory:

| Area | Required setting |
| --- | --- |
| Format | Binary glTF `.glb`, glTF asset version 2.0, one scene, one root. |
| Include | Export collection only; custom properties on; nested declared export objects only. |
| Exclude | Cameras, lights, reference planes, source/high-poly meshes, controls, undeclared empties, loose edges, and loose points. |
| Transform | +Y-up glTF conversion; applied transforms; root identity; meters. |
| Geometry | Apply modifiers, triangulate, UVs and normals on, tangents only when a normal map exists, vertex colors only when declared. |
| Materials | Export recognized core PBR materials and PNG images; no custom shader dependency. |
| Skinning | Deformation bones only, at most four influences, normalized weights. |
| Animation | Distinct actions, names from sidecar, 60 Hz sampling, start at zero, no root motion. |
| Shape keys | Off unless explicitly declared and budgeted in the sidecar. |
| Extras | On; root `extras.plantboy` required and its declared subset must match the sidecar. |
| Compression | Draco off; no meshopt, quantization, WebP, KTX2/Basis, or required extension. |
| Other extensions | None required. Experimental GPU/geometry-node instancing off. |

The source may use modifiers and control rigs, but the evaluated export must be deterministic for
the pinned Blender patch. Re-exporting the same clean source with the same script and toolchain
must produce semantically identical glTF JSON, counts, hashes for embedded source images, and
animation samples. If Blender writes nondeterministic container bytes, the validator compares a
canonicalized GLB content digest in addition to the file SHA; it must not hide semantic drift.

## Neutral validation and acceptance

Validation is asset-format work, not engine QA. It must not import Three.js, Pixi, Unity, Unreal,
Godot, or a prospective renderer into the authoring contract.

An asset is acceptable only when all of these gates pass:

1. **Khronos validity:** pinned `gltf-validator` reports zero errors and zero warnings with embedded
   resources validated. Informational messages are retained in the report.
2. **Core profile:** `extensionsRequired` is absent/empty; `extensionsUsed` is absent/empty; the
   GLB has one scene and one declared root; no external URI, camera, or light exists.
3. **Coordinate contract:** root TRS is identity; +Y-up/+Z-forward dimensions and meter-scale
   bounds match the sidecar within `0.001 m`; the pivot is on Y=0 within `0.0001 m`.
4. **Naming:** all exported objects, meshes, materials, joints, sockets, and clips match this
   document and are unique; no `.001` names remain.
5. **Budgets:** post-export triangles, rendered material primitives, texture dimensions/counts,
   joints, weights, clips, and collision triangles are measured from GLB and remain at or below the
   sidecar class budget.
6. **Materials:** only declared core PBR channels exist; texture color spaces/channel packing,
   straight alpha, POT dimensions, and alpha modes match the contract.
7. **Rig/animation:** joint hierarchy and names match all LODs; clips start at zero, have declared
   duration and loop metadata, contain no X/Z root motion, and have finite normalized values.
8. **Metadata:** the root extras copy matches the sidecar, source mappings exist, every referenced
   file exists, SHA-256 values match, and rights status is approved.
9. **Round trip:** a clean Blender 5.2.0 file imports each canonical GLB without missing resources;
   the imported root, bounds, materials, joint names, clip names, and counts match the validation
   report. The imported file is disposable and never becomes source.
10. **Neutral display:** the GLB opens in the Khronos glTF Sample Viewer with the expected default
    scene, materials, alpha, skin, and clips. This is a format/material sanity check, not approval of
    a runtime engine or visual signoff.

Art approval is separate: compare orthographic silhouettes, Plantboy 48 color intent, state/face
readability, material warmth, and the actual style-lock and key-art PNGs. A validator cannot approve
identity. Conversely, an attractive render cannot waive a metadata or portability failure.

## Future converter trust gate

An installed image-to-3D tool may be proposed later only if a new decision records and demonstrates
all of the following:

1. exact version and immutable installer/package hash;
2. local/offline operation or explicitly approved service terms, with no new paid credential
   requirement for the accepted production path;
3. lawful use of Plantboy inputs and commercially usable output terms;
4. multi-view input support and a repeatable parameter/seed record where the tool exposes one;
5. export of editable mesh and textures without a proprietary-only source format;
6. correct meters, axes, topology, UVs, materials, and complete provenance;
7. no hidden watermarks, third-party assets, remote dependencies, or required runtime SDK; and
8. successful Blender retopology/rig/LOD/collision pass and all neutral GLB gates above.

Passing this gate would allow the tool to accelerate blockout only. It would not remove the Blender
source, human art direction, budget pass, rights review, or neutral validation.

## Explicit non-goals

- Do not bulk-generate concepts, model sheets, meshes, textures, or the 584-frame roster.
- Do not convert existing pixel sprites mechanically into geometry.
- Do not replace or renumber `ASSET_MANIFEST.json`, atlases, frame IDs, or animation IDs.
- Do not add Blender, Three.js, a validator, a compressor, or a 3D engine in this decision-only task.
- Do not change the current renderer, simulation, physics, collision authority, networking, UI,
  persistence, build, deployment, or engine-comparison contract.
- Do not choose a cloud model service, paid credential, asset marketplace, or third-party model
  library.
- Do not ship a Blender file, OBJ, FBX, USD, or a proprietary service format as the runtime endpoint.

## Primary references verified 2026-08-05

- Installed imagegen contract: `$CODEX_HOME/skills/.system/imagegen/SKILL.md` and its
  `references/prompting.md` / `references/sample-prompts.md`.
- [Blender 5.2 LTS release](https://www.blender.org/download/releases/5-2/) — released 2026-07-14;
  supported through July 2028.
- [Blender 5.2 official release files and SHA-256 list](https://download.blender.org/release/Blender5.2/).
- [Blender 5.2 glTF 2.0 importer/exporter manual](https://docs.blender.org/manual/en/5.2/addons/import_export/scene_gltf2.html)
  — GLB forms, core PBR export, custom properties/extras, animation modes, +Y-up conversion, and
  optional Draco behavior.
- [Khronos glTF 2.0.1 specification](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) —
  API-neutral purpose, coordinates/meters, GLB, materials/color spaces, skins, animation, and extras.
- [Khronos glTF Validator](https://github.com/KhronosGroup/glTF-Validator) — specification, binary,
  resource, animation, image, and extension validation with JSON reports.
- [Khronos glTF Project Explorer](https://github.khronos.org/glTF-Project-Explorer/) and
  [Sample Viewer](https://github.khronos.org/glTF-Sample-Viewer/) — official neutral viewer path.
- [Three.js GLTFLoader documentation](https://threejs.org/docs/pages/GLTFLoader.html) — loader and
  optional decoder requirements; reviewed for interoperability only, not selected as Plantboy's
  engine.

## Follow-on boundary

The first authorized implementation task may create `art/3d/TOOLCHAIN.json`, the provenance and
asset-sidecar schemas, the headless Blender export script, the neutral validator, and **one** small
vertical-slice asset to prove the contract. It must not generate the roster or change production
rendering. Any 3D runtime integration remains downstream of the engine comparison and its separate
approval.
