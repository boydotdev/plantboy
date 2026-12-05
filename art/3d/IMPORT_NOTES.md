# Plantboy neutral 3D proof-pack import notes

The canonical runtime handoff is the self-contained LOD0 `.glb` in each
`art/3d/exports/<asset_id>/` directory.  Its editable Blender source lives at
`art/3d/source/<asset_id>/<asset_id>.blend`; concept and orthographic imagegen
references are source-only and are linked in the source file's `REFERENCE`
collection.  Nothing in this proof pack is copied to `public/assets/models/` or
changes the sprite renderer.

All files use meters, a right-handed glTF coordinate system, `+Y` up, and `+Z`
forward.  Import the one scene and its single identity-transform `ROOT_<asset_id>`
node.  Read `extras.plantboy` and the matching sidecar before applying any
placement, socket, LOD, collision, or animation behavior.  Collision remains
`presentation_only`; gameplay collision and placement authority stay in the
existing TypeScript simulation.

| Asset | Canonical GLB | Proof capability |
| --- | --- | --- |
| `char_plantboy` | `exports/char_plantboy/char_plantboy_lod0.glb` | `idle`, `walk`, `water` clips |
| `plant_sproutling_s1` | `exports/plant_sproutling_s1/plant_sproutling_s1_lod0.glb` | sprout state |
| `plant_sproutling_s4` | `exports/plant_sproutling_s4/plant_sproutling_s4_lod0.glb` | mature state |
| `plant_sproutling_wilt` | `exports/plant_sproutling_wilt/plant_sproutling_wilt_lod0.glb` | wilt state |
| `plant_sproutling_husk` | `exports/plant_sproutling_husk/plant_sproutling_husk_lod0.glb` | faceless husk state |
| `tile_meadow_ground_1` | `exports/tile_meadow_ground_1/tile_meadow_ground_1_lod0.glb` | one-meter meadow tile |
| `tile_uni_tilled_dry` | `exports/tile_uni_tilled_dry/tile_uni_tilled_dry_lod0.glb` | one-meter tilled-plot tile |
| `dev_well` | `exports/dev_well/dev_well_lod0.glb` | single-tile readable well |

Each proof asset is already at or below its LOD2 ceiling, so its sidecar sets
`lodExempt: true` and maps all thresholds to its LOD0 GLB.  Materials are core
metallic-roughness PBR with opaque vertex colors and no texture files,
compression, engine extensions, cameras, or lights.

## Reproduce and verify

Run these commands from the repository root using the exact toolchain recorded
in [`TOOLCHAIN.json`](./TOOLCHAIN.json):

```sh
python3 art/3d/tools/prepare_proof_pack.py
Blender --background --factory-startup --python art/3d/tools/export_glb.py -- --all
node art/3d/tools/validate_glb.mjs
Blender --background --factory-startup --python art/3d/tools/roundtrip_glb.py -- --all
```

The exact imagegen prompts, selected output paths, input/output hashes, and the
tool path are in [`provenance/PROMPT_MANIFEST.json`](./provenance/PROMPT_MANIFEST.json)
and the per-image provenance records.  Per-asset GLB contract reports and clean
Blender import reports sit beside each GLB as `*.validation.json` and
`*.roundtrip.json` respectively.
