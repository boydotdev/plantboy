# Plantboy clay asset pipeline

The world art is modeled in Blender and rendered into an RGBA sprite atlas for Pixi. The game keeps its deterministic simulation, 2:1 grid, and lightweight sprite renderer. Blender is an authoring dependency; players do not download Blender, models, or a second engine.

The target images and exact imagegen prompts are in [../concepts/overhaul](../concepts/overhaul). Both concepts were generated with Codex's built-in imagegen tool. The second uses the first as a style reference. The editable library is [source/garden-library.blend](source/garden-library.blend); each named collection is one asset. `source/assets.json` indexes its objects.

## Installed authoring tools

This task installed Blender 5.2.1 and uv on the authoring Mac, enabled the Blender MCP add-on, and used its `execute_blender_code` tool to author the initial library. A subsequent refinement changed the terrain, lighting, foliage, and idle poses. The pinned MCP server is **blender-mcp 1.9.1**, running on Python 3.11; the add-on reports version 1.6. Telemetry is disabled in both the add-on preferences and the MCP environment.

[MCP for Blender's upstream setup](https://github.com/ahujasid/blender-mcp#quickstart) describes the two components: a Blender add-on socket and the stdio MCP server. To recreate this setup on macOS:

```sh
brew install --cask blender
brew install uv
uvx --python 3.11 blender-mcp==1.9.1 install-addon
/Applications/Blender.app/Contents/MacOS/Blender --python art/clay/tools/start_mcp.py
```

Keep that GUI instance open. It binds the add-on to **127.0.0.1:9876**. In another terminal, inspect the scene through MCP:

```sh
uv run --python 3.11 --with blender-mcp==1.9.1 python art/clay/tools/mcp_client.py
```

Pass a Python file as the last argument to execute an edit through MCP. The client supplies its real `__file__`, so relative repository paths work. Only run one MCP client against this instance at a time. Large full-library builds can exceed the upstream socket timeout even while Blender continues; use the direct background build below for repeatable batch production, and MCP for interactive scene work. A socket timeout is not proof a build finished: inspect the saved output and wait for Blender before rendering it.

## Rebuild the shipped art

Use the repository's pinned Node 24.11.1 on PATH for manifest hashing. From the repository root:

```sh
/Applications/Blender.app/Contents/MacOS/Blender --background --python art/clay/tools/build_library.py
PLANTBOY_RENDER_REPLACE=1 /Applications/Blender.app/Contents/MacOS/Blender --background art/clay/source/garden-library.blend --python art/clay/tools/render_library.py
uv run --with pillow==12.3.0 python art/clay/tools/pack_atlases.py
```

`build_library.py` creates a fresh asset scene. `PLANTBOY_ROOT` can override its repository root when executing source through a custom MCP client. `PLANTBOY_RENDER_ONLY=plant_sproutling_s4,well` limits a render to specific collection names. Raw renders are ignored by Git; the blend file, builder, packer, concepts, atlas, icons, and hashed runtime manifest are committed.

The packer remaps the existing semantic frame IDs. Legacy UI, weather, hazard, and special-effect frames remain available. If rebuilding `bin/build-runtime-asset-manifest.mjs` from the original pixel atlas sources, run the clay packer afterward to restore the world-art overrides.

## Geometry and runtime

- 150 rendered models/poses: twelve crops × six stages; five gardener actions × four poses × two facings; six terrain biomes; plots, machines, well, bench, and edge scenery.
- Camera: orthographic, 30° elevation, 45° horizontal, fixed light from upper left.
- Render canvas: 256 × 256 transparent pixels. Ground-contact pivot: (128, 192). Tile: 96 rendered pixels across, equivalent to the 32-pixel logical grid at resolution 3.
- Cropping preserves that pivot. Frames carry `resolution: 3`; the renderer applies `zoom / resolution` and linear filtering. Legacy frames retain nearest filtering and their original scale.
- One 1024 × 1024 world atlas, approximately 688 KiB. UI icons use the same model renders. Ground and contact shadows use pooled sprites sharing one small radial texture; no runtime lights, 3D meshes, postprocessing, or model downloads.
- Drawing follows a fixed 60 Hz schedule while input and the display callback stay responsive on high-refresh screens.
- The browser still validates every atlas hash and the canonical runtime-manifest hash. The packer uses Node's key ordering and number serialization to match the browser.

The concept has denser sculptural detail and a compact composed island. Actual play retains the larger procedurally generated island, discrete expansion beds, readable crop-state markers, and the performance budget. The second art pass moved the actual models closer in color, soil depth, foliage, and material finish without adding runtime geometry complexity.

## Requested screenshot and frame-rate comparison

[verification.json](verification.json) records the production-build playthrough and frame samples. Visible Chrome on the authoring Mac's Apple M4 measured **59.99 rendered fps** at 1440 × 900, at an emulated 390 × 844 phone viewport, and in a populated seven-crop garden with a sprinkler. Each sample counted actual WebGL-drawing frames for 15 seconds. The separate rAF rate is higher on the high-refresh display; the game draws on a fixed 60 Hz schedule.

A blank headless Chrome page on this host paced around 20 fps, so headless wall-clock frame rates were not used as evidence of the real display rate. A CPU profile and visible-window comparison identified that scheduling difference. Physical-phone hardware and maximum-population multiplayer runs were not measured.

Actual game captures are saved beside the concepts: [desktop](../concepts/overhaul/in-game-desktop.png), [phone](../concepts/overhaul/in-game-phone.png), [populated garden](../concepts/overhaul/in-game-populated.png), and [draft](../concepts/overhaul/in-game-draft.png).

The additional mobile pass uses a closer portrait camera and finger-sized controls. Actual touch input harvested a crop by tapping its leaves, tended the starters, planted seven Radishes, placed a central sprinkler, and chose a power for season two. That populated 390 × 844 scene also measured 59.99 rendered fps for 15 seconds; the renderer caps device resolution at 2×. Portrait layouts at 375 × 667, 390 × 844, and 430 × 932 and landscape at 844 × 390 fit without horizontal overflow. Gesture checks covered held Care, joystick movement and release, cancelled drags, pinch without accidental planting, seed-pouch swiping, and deliberate crop removal. This remains desktop touch emulation, not physical-phone performance certification.

The mobile captures show the [populated patch](../concepts/overhaul/in-game-phone-populated.png), [Bench](../concepts/overhaul/in-game-phone-bench.png), and [power choice](../concepts/overhaul/in-game-phone-draft.png).
