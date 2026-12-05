# Importing externally-authored art

Plantboy's frames are procedurally forged by `art/tools/build_assets.js`, but any frame can
be replaced by externally-authored (for example AI-generated) pixel art. The pipeline has
two pieces: a **conform tool** that normalizes arbitrary images into Plantboy's exact frame
format, and an **override branch** in the forge that prefers conformed files over the
procedural draw.

## 1. Conform the source image

```sh
node bin/conform-authored-art.mjs path/to/char_p1_plant_se_01.png
# or, when the file is not named after its frame:
node bin/conform-authored-art.mjs --as char_p1_plant_se_01 path/to/draft.png
```

The target frame name must exactly match an entry in `ASSET_MANIFEST.json` (the tool
suggests close matches when it does not). Per input the tool:

- looks up the exact canvas size, category, and anchor from the manifest — 32×48
  character/plants/devices, 32×32 tiles/vfx, 24×24 icons, and so on per `ART_DIRECTION.md`;
- removes an opaque background by flood-filling the dominant border color (skipped when the
  input already carries an alpha channel, or with `--keep-background`), then binarizes alpha;
- nearest-neighbor resamples to the exact target canvas (it warns when the source aspect
  ratio does not match — crop the source rather than letting it stretch);
- quantizes every opaque pixel to the 48-color palette in `art/palette/plantboy48.hex`; and
- writes canonical RGBA PNG-32 to `art/src-authored/<category>/<frame>.png`.

Validation failures (unknown frame name, 16-bit/interlaced PNG, fully-eaten image) are
reported per file and exit non-zero.

## 2. Rebuild

```sh
node art/tools/build_assets.js && node bin/build-runtime-asset-manifest.mjs
```

The forge picks up every file under `art/src-authored/` in place of its procedural draw
(the build log reports `authoredOverrides`), revalidates size/palette/alpha, and packs
atlases as usual. Frame IDs, geometry, anchors, and the manifest schema never change;
atlas SHA-256 content hashes bust caches automatically. Overridden frames are attributed
in `ASSET_MANIFEST.json` via their per-asset `generation` field. Deleting the override
file and rebuilding restores the procedural frame.

## Frame-diff gate

`build_assets.js` fails the build when any multi-frame animation contains consecutive
pixel-identical frames — frozen animations (the original static-character bug) cannot ship
silently, whether procedural or authored. Authored multi-frame animations must therefore
actually differ frame to frame.
