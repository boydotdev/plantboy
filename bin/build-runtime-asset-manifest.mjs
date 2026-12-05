import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const source = JSON.parse(await readFile(resolve(root, "ASSET_MANIFEST.json"), "utf8"));
const atlasRoot = resolve(root, "public/assets/atlases");
const output = resolve(root, "public/assets/runtime-manifest.json");
const paletteHex = (await readFile(resolve(root, "art/palette/plantboy48.hex"), "utf8"))
  .split(/\r?\n/u)
  .map((line) => line.trim().split(/\s+/u)[0])
  .filter((value) => value.startsWith("#"));
const paletteRampNames = ["leaf", "soil", "petal", "sun", "water", "rot", "frost", "cream"];
const paletteRamps = Object.fromEntries(
  paletteRampNames.map((name, index) => [name, paletteHex.slice(index * 5, index * 5 + 5)])
);
const plants = ["sproutling", "dewdrop_radish", "sunpetal", "puffbean", "honeyroot", "glowcap", "prickleberry", "chimebloom", "emberchili", "frostfern", "moonmelon", "crownrose"];
const cards = ["long_arms", "deep_roots", "big_can", "swift_boots", "rich_compost", "thrifty_pockets", "morning_dew", "green_fingers", "pocket_sprinkler", "shoo", "chain_harvest", "golden_hour", "mulch_layer", "bee_line", "overplanter", "twin_seeds", "storm_cellar", "bloom_bank", "photosynthesis_overdrive", "gnome_union", "perennial_pact", "rot_alchemy", "symphony_of_chimes", "second_wind", "crown_of_seasons", "world_tree_seed"];
const devices = ["sprinkler_totem", "drip_line", "seed_slinger", "harvest_gnome", "compost_bin", "scarecrow", "barrow_bot", "bloom_beacon"];
const biomes = ["meadow", "marsh", "sunscorch", "shadegrove", "frostfield", "ashland"];
const characterActions = ["idle", "walk", "water", "plant", "harvest", "tend_uproot", "carry_walk", "nap", "ouch", "celebrate", "garden_death"];
const plantStates = ["seed", "s1", "s2", "s3", "s4", "s4b", "empowered", "wilt", "damaged", "husk"];
const hash = (value) => createHash("sha256").update(value).digest("hex");
const stable = (value) => Array.isArray(value)
  ? value.map(stable)
  : value !== null && typeof value === "object"
    ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, stable(v)]))
    : value;
const category = (id) => id === "char" ? "character" : id.startsWith("plants") ? "plants" : id === "tiles_universal" ? "universal" : id.startsWith("tiles_") ? "biome" : id;
const footprint = (value) => {
  if (value === undefined || value === null || value.tiles === undefined) return undefined;
  const tiles = Number(value.tiles);
  const width = Math.max(1, Math.ceil(Math.sqrt(tiles)));
  return { width, height: Math.max(1, Math.ceil(tiles / width)), tiles, ...(value.anchor === undefined ? {} : { anchor: value.anchor }) };
};
const frames = new Set();
const atlases = [];
for (const atlasSource of source.atlases) {
  const sidecar = JSON.parse(await readFile(resolve(atlasRoot, atlasSource.name + ".json"), "utf8"));
  const atlasFrames = {};
  for (const [id, raw] of Object.entries(sidecar.frames ?? {})) {
    if (raw.rotated || raw.trimmed || frames.has(id)) throw new Error("Invalid atlas frame " + atlasSource.name + "/" + id);
    frames.add(id);
    const asset = source.assets[id];
    const fp = footprint(asset?.footprint ?? raw.footprint);
    atlasFrames[id] = {
      x: raw.frame.x, y: raw.frame.y, width: raw.frame.w, height: raw.frame.h,
      anchorX: raw.anchorX, anchorY: raw.anchorY,
      sourceWidth: raw.sourceSize.w, sourceHeight: raw.sourceSize.h, pivot: raw.pivot,
      ...(fp === undefined ? {} : { footprint: fp }),
      ...(fp === undefined || fp.width < 2 ? {} : { sortAnchor: { x: fp.width - 1, y: fp.height - 1 } }),
      category: category(atlasSource.name),
      ...(raw.direction == null ? {} : { direction: raw.direction }),
      ...(raw.timingMs == null ? {} : { timingMs: raw.timingMs }),
      ...(raw.collision == null ? {} : { collision: raw.collision }),
      tags: raw.tags ?? asset?.tags ?? []
    };
  }
  const image = await readFile(resolve(atlasRoot, atlasSource.name + ".png"));
  const size = sidecar.meta?.size ?? { w: 1024, h: 1024 };
  atlases.push({
    id: atlasSource.name, category: category(atlasSource.name),
    image: "/assets/atlases/" + atlasSource.name + ".png",
    width: size.w, height: size.h, sha256: hash(image),
    format: "RGBA PNG-32", padding: sidecar.meta?.padding ?? 1,
    allowRotation: sidecar.meta?.allowRotation ?? false, frames: atlasFrames
  });
}
const hasFrame = (id) => { if (!frames.has(id)) throw new Error("Missing frame " + id); return id; };
const bindings = {};
const contentBindings = {};
const add = (id, value) => {
  const frame = value.frame ?? value.frames?.[0] ?? Object.values(value.states ?? {})[0];
  if (frame === undefined) throw new Error("Binding has no frame " + id);
  bindings[id] = { ...value, frame };
  contentBindings[id] = frame;
};
const addImage = (id, image, purpose) => { bindings[id] = { kind: "image", category: "brand", image, purpose }; };
for (const atlas of atlases) for (const [id, frame] of Object.entries(atlas.frames)) add("asset." + id, { kind: "frame", category: frame.category, frame: id, tags: frame.tags });
const animations = [];
const animationAliases = {};
for (const [id, value] of Object.entries(source.animations)) {
  const direction = value.direction ?? undefined;
  const animation = {
    id, atlas: value.atlas, category: category(value.atlas), frames: value.frames.map(hasFrame),
    fps: value.fps, frameDurationMs: value.frameDurationMs, loop: value.loop,
    facings: direction === undefined ? ["none"] : [direction],
    ...(direction === "se" ? { mirrorFacings: { sw: "se" } } : {}),
    ...(direction === "ne" ? { mirrorFacings: { nw: "ne" } } : {}),
    ...(direction === undefined ? {} : { direction }),
    ...(value.collision == null ? {} : { collision: value.collision }),
    ...(value.footprint == null ? {} : { footprint: footprint(value.footprint) })
  };
  animations.push(animation);
  add("animation." + id, { kind: "animation", category: animation.category, animation: id, frame: animation.frames[0], frames: animation.frames, facings: animation.facings });
  const match = id.match(/^(.*)_(se|ne)$/u);
  if (match) {
    const base = match[1];
    const facing = match[2];
    animationAliases[base] ??= {};
    animationAliases[base][facing] = id;
    animationAliases[base][facing === "se" ? "sw" : "nw"] = id;
  }
}
for (const [base, facings] of Object.entries(animationAliases)) {
  const authored = facings.se ?? facings.ne;
  if (authored === undefined) continue;
  const value = source.animations[authored];
  add("animation." + base, {
    kind: "animation", category: category(value.atlas), animation: base,
    frame: hasFrame(value.frames[0]), facings: ["se", "ne", "sw", "nw"],
    mirrorFacings: { sw: "se", nw: "ne" }
  });
}
for (const slug of plants) {
  const states = Object.fromEntries(plantStates.map((state) => [state, hasFrame("plant_" + slug + "_" + state)]));
  states.produce = hasFrame("produce_" + slug);
  if (slug === "moonmelon") {
    states.carried = hasFrame("plant_moonmelon_carried");
    states.dropped = hasFrame("plant_moonmelon_dropped_f1");
  }
  add("plant." + slug, { kind: "plant", category: "plants", frame: states.s1, states });
}
for (const slug of cards) add("card." + slug, { kind: "card", category: "icons", frame: hasFrame("icon_card_" + slug) });
for (const slug of devices) {
  const states = {};
  for (const state of ["idle", "active"]) {
    const id = "dev_" + slug + "_" + state;
    if (frames.has(id)) states[state] = id;
  }
  if (slug === "harvest_gnome") {
    states.walk = hasFrame("dev_harvest_gnome_walk_se_01");
    states.grab = hasFrame("dev_harvest_gnome_grab_se_01");
  }
  if (slug === "barrow_bot") {
    states.empty = hasFrame("dev_barrow_bot_roll_se_empty_01");
    states.loaded = hasFrame("dev_barrow_bot_roll_se_loaded_01");
  }
  add("device." + slug, { kind: "device", category: "devices", states, facings: ["se", "ne", "sw", "nw"] });
}
for (const slug of biomes) {
  const ground = [1, 2, 3, 4].map((n) => hasFrame("tile_" + slug + "_ground_" + n));
  const decor = Object.keys(source.assets).filter((id) => id.startsWith("tile_" + slug + "_decor_")).sort().map(hasFrame);
  const node = Object.keys(source.assets).filter((id) => id.startsWith("tile_" + slug + "_node_")).sort().map(hasFrame);
  add("biome." + slug, { kind: "biome", category: "biome", atlas: "tiles_" + slug, frame: ground[0], ground, decor, node });
}
const hazardFrames = {
  aphid: ["haz_aphid_crawl_01", "haz_aphid_crawl_02", "haz_aphid_squash_01", "haz_aphid_squash_02"],
  crow: ["haz_crow_fly_01", "haz_crow_fly_02", "haz_crow_fly_03", "haz_crow_fly_04", "haz_crow_peck_01", "haz_crow_peck_02"],
  drought_snap: ["haz_drought_snap_icon"],
  rot_bloom: ["haz_rot_bloom_burst_01"],
  hailstorm: ["haz_hail_shadow_01", "haz_hail_shadow_02", "haz_hailstone_fall_01", "haz_hailstone_shatter_01"],
  gnawer_mole: ["haz_mole_emerge_01", "haz_mole_emerge_02", "haz_mole_smug_01"]
};
for (const [slug, ids] of Object.entries(hazardFrames)) add("hazard." + slug, { kind: "hazard", category: "hazards", frames: ids.map(hasFrame), animations: slug === "aphid" ? ["haz_aphid_crawl", "haz_aphid_squash"] : slug === "crow" ? ["haz_crow_fly", "haz_crow_peck"] : slug === "gnawer_mole" ? ["haz_mole_emerge"] : [] });
for (const slug of ["bee", "puffbean_seed"]) add("critter." + slug, { kind: "critter", category: "hazards", frames: Object.keys(source.assets).filter((id) => id.startsWith("crit_" + slug + "_")).sort().map(hasFrame), animations: ["crit_" + slug].filter((id) => source.animations[id]) });
for (const action of characterActions) {
  const base = "char_p1_" + action;
  const values = [source.animations[base + "_se"], source.animations[base + "_ne"]].filter(Boolean).flatMap((value) => value.frames);
  add("character.player." + action, { kind: "character", category: "character", animation: base, frame: hasFrame(values[0]), frames: values.map(hasFrame), facings: ["se", "ne", "sw", "nw"], mirrorFacings: { sw: "se", nw: "ne" } });
}
for (const id of Object.keys(source.assets).filter((value) => value.startsWith("icon_") || value.startsWith("emote_"))) add("icon." + id.replace(/^(icon_|emote_)/u, ""), { kind: "icon", category: "icons", frame: hasFrame(id) });
for (const id of Object.keys(source.assets).filter((value) => value.startsWith("ui_"))) add("ui." + id.slice(3), { kind: "ui", category: "ui", frame: hasFrame(id) });
for (const id of ["app_icon_16", "app_icon_32", "app_icon_64", "app_icon_180", "app_icon_512", "title_mark_ornament"]) add("brand." + id, { kind: "brand", category: "brand", frame: hasFrame(id) });
for (const [id, value] of Object.entries(source.assets)) if (value.category === "brand" && value.path?.endsWith(".webp")) addImage("brand." + id.replaceAll("_", "-"), "/" + value.path.replace(/^public\//u, ""), value.purpose ?? "presentation");
const manifest = {
  schemaRevision: 1, assetVersion: source.assetVersion, paletteVersion: "plantboy-48", manifestSha256: "",
  sourceCommit: "ef490e37ffbb0e143d6e79203e298ea0175365d1", project: source.project,
  palette: { name: source.palette.name, count: source.palette.count, outline: source.palette.outline, hex: paletteHex, ramps: paletteRamps },
  geometry: source.geometry, atlases, animations, animationAliases, contentBindings, runtimeBindings: bindings,
  playerPaletteSwaps: {
    sourceRamp: source.playerPaletteSwaps.sourceRamp,
    outfits: Object.fromEntries(["petal", "water", "sun", "rot"].map((ramp, index) => ["player" + (index + 1), { ramp, indices: source.playerPaletteSwaps.outfitIndices }])),
    authoredFacing: source.playerPaletteSwaps.authoredFacing, mirrorFacing: source.playerPaletteSwaps.mirrorFacing
  },
  biomes,
  counts: { assetCount: Object.keys(source.assets).length, frameCount: frames.size, animationCount: animations.length, bindingCount: Object.keys(bindings).length, atlasCount: atlases.length },
  cache: { manifest: "no-store", atlases: "immutable", versionKey: "assetVersion:atlasId:sha256", maxAgeSeconds: 31536000 },
  constraints: { filter: "nearest-neighbor", zoom: [2, 3, 4], format: "transparent RGBA PNG-32", padding: 1, rotation: false, runtimeRepacking: false, remoteAssets: false, placeholderArt: false },
  deviations: [
    "The generated library adds seed, empowered, damaged, produce, traversal, status, complete mini-device, and garden-death coverage beyond the original brief; ASSETS.md documents the additive total.",
    "This runtime superset preserves the native source manifest and adds delivery paths, image hashes, animation aliases, and complete roster bindings."
  ]
};
manifest.manifestSha256 = hash(Buffer.from(JSON.stringify(stable({ ...manifest, manifestSha256: undefined }))));
await mkdir(resolve(root, "public/assets"), { recursive: true });
await writeFile(output, JSON.stringify(manifest, null, 2) + "\n", "utf8");
console.log("Wrote " + output);
console.log(JSON.stringify(manifest.counts));
