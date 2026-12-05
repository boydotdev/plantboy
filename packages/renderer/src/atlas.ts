import type {
  AssetAnimationManifest,
  AssetAtlasManifest,
  AssetFrameId,
  AssetFrameManifest,
  AssetManifest
} from "@plantboy/contracts";
import { Assets, Rectangle, Texture } from "pixi.js";

export const RUNTIME_ASSET_MANIFEST_URL = "/assets/runtime-manifest.json";
export const CORE_ATLAS_IDS = [
  "char",
  "plants_a",
  "tiles_universal",
  "tiles_meadow",
  "icons",
  "ui",
  "brand"
] as const;

export interface ValidationOptions {
  readonly production?: boolean;
  readonly atlasDimension?: number;
}

export class AssetManifestError extends Error {
  readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super("Plantboy asset manifest rejected: " + issues.join("; "));
    this.name = "AssetManifestError";
    this.issues = issues;
  }
}

export interface AtlasRegistry {
  readonly manifest: AssetManifest;
  frame(frameId: AssetFrameId | string): AssetFrameManifest | undefined;
  atlas(frameId: AssetFrameId | string): AssetAtlasManifest | undefined;
  animation(animationId: string, facing?: string): AssetAnimationManifest | undefined;
  resolveAnimation(
    animationId: string,
    facing?: string
  ): { readonly animation: AssetAnimationManifest; readonly mirrored: boolean } | undefined;
  selectFrame(animationId: string, facing: string | undefined, elapsedMs: number): AssetFrameId | undefined;
}

export interface LoadedAtlas {
  readonly atlas: AssetAtlasManifest;
  readonly texture: Texture;
}

export interface TextureResolver extends AtlasRegistry {
  texture(frameId: AssetFrameId | string): Texture | undefined;
}

function configureTexture(texture: Texture, smooth = false): void {
  const source = texture.source as unknown as { scaleMode: string; mipmapFilter: string };
  source.scaleMode = smooth ? "linear" : "nearest";
  source.mipmapFilter = "off";
}

function isLocalAssetPath(value: string): boolean {
  if (value.length === 0 || value.startsWith("//")) return false;
  try {
    const url = new URL(value, "https://plantboy.invalid");
    return url.origin === "https://plantboy.invalid" && url.protocol === "https:";
  } catch {
    return false;
  }
}

function frameIdsInBinding(value: unknown): string[] {
  if (typeof value !== "object" || value === null) return [];
  const binding = value as {
    readonly frame?: unknown;
    readonly frames?: unknown;
    readonly states?: unknown;
    readonly ground?: unknown;
    readonly decor?: unknown;
    readonly node?: unknown;
  };
  const ids: string[] = [];
  if (typeof binding.frame === "string") ids.push(binding.frame);
  for (const field of [binding.frames, binding.ground, binding.decor, binding.node]) {
    if (Array.isArray(field)) ids.push(...field.filter((id): id is string => typeof id === "string"));
  }
  if (typeof binding.states === "object" && binding.states !== null) {
    ids.push(...Object.values(binding.states).filter((id): id is string => typeof id === "string"));
  }
  return ids;
}

function validateFrame(
  atlas: AssetAtlasManifest,
  frameId: string,
  frame: AssetFrameManifest,
  issues: string[]
): void {
  if (frame.resolution !== undefined && (!Number.isInteger(frame.resolution) || frame.resolution < 1 || frame.resolution > 4)) {
    issues.push(atlas.id + "/" + frameId + " has an invalid pixel resolution");
  }
  const dimensions = [
    frame.x,
    frame.y,
    frame.width,
    frame.height,
    frame.sourceWidth,
    frame.sourceHeight,
    frame.anchorX,
    frame.anchorY
  ];
  if (!dimensions.every(Number.isInteger)) {
    issues.push(atlas.id + "/" + frameId + " has non-integer geometry or anchor");
  }
  if (
    frame.width <= 0 ||
    frame.height <= 0 ||
    frame.sourceWidth <= 0 ||
    frame.sourceHeight <= 0
  ) {
    issues.push(atlas.id + "/" + frameId + " has non-positive dimensions");
  }
  if (
    frame.x < 0 ||
    frame.y < 0 ||
    frame.x + frame.width > atlas.width ||
    frame.y + frame.height > atlas.height
  ) {
    issues.push(atlas.id + "/" + frameId + " falls outside " + atlas.width + "×" + atlas.height);
  }
  if (
    frame.anchorX < 0 ||
    frame.anchorY < 0 ||
    frame.anchorX > frame.sourceWidth ||
    frame.anchorY > frame.sourceHeight
  ) {
    issues.push(atlas.id + "/" + frameId + " has an out-of-bounds pivot");
  }
  if (
    frame.footprint !== undefined &&
    (!Number.isInteger(frame.footprint.width) ||
      !Number.isInteger(frame.footprint.height) ||
      frame.footprint.width < 1 ||
      frame.footprint.height < 1)
  ) {
    issues.push(atlas.id + "/" + frameId + " has an invalid footprint");
  }
  if (
    frame.sortAnchor !== undefined &&
    (!Number.isFinite(frame.sortAnchor.x) || !Number.isFinite(frame.sortAnchor.y))
  ) {
    issues.push(atlas.id + "/" + frameId + " has an invalid sort anchor");
  }
}

function animationMap(manifest: AssetManifest): Map<string, AssetAnimationManifest> {
  return new Map(manifest.animations.map((animation) => [animation.id, animation]));
}

export function validateAssetManifest(
  manifest: AssetManifest,
  options: ValidationOptions = {}
): AssetManifest {
  const issues: string[] = [];
  const atlasDimension = options.atlasDimension ?? 1024;
  if (!Number.isInteger(manifest.schemaRevision) || manifest.schemaRevision < 1) {
    issues.push("schemaRevision must be a positive integer");
  }
  if (manifest.assetVersion.length === 0 || manifest.paletteVersion.length === 0) {
    issues.push("assetVersion and paletteVersion are required");
  }
  if (options.production === true && !["plantboy-48", "plantboy-clay-v1"].includes(manifest.paletteVersion)) {
    issues.push("production requires a known Plantboy palette");
  }
  if (options.production === true) {
    if (manifest.palette?.name !== "Plantboy 48" || manifest.palette.count !== 48) {
      issues.push("production requires the complete Plantboy 48 palette");
    }
    if (manifest.palette?.hex.length !== 48) {
      issues.push("production palette must expose all 48 hex colors");
    }
    for (const [ramp, colors] of Object.entries(manifest.palette?.ramps ?? {})) {
      if (colors.length !== 5 || colors.some((color) => !/^#[a-f0-9]{6}$/iu.test(color))) {
        issues.push("palette ramp " + ramp + " must contain five frozen hex colors");
      }
    }
    const swaps = manifest.playerPaletteSwaps;
    const paletteRamps = manifest.palette?.ramps ?? {};
    if (swaps === undefined || swaps.sourceRamp.length === 0) {
      issues.push("production requires manifest-backed player palette swaps");
    } else {
      if (paletteRamps[swaps.sourceRamp] === undefined) {
        issues.push("palette swap source ramp " + swaps.sourceRamp + " is not frozen");
      }
      for (const player of ["player1", "player2", "player3", "player4"]) {
        const outfit = swaps.outfits[player];
        if (outfit === undefined || outfit.indices.length !== 5) {
          issues.push("palette swap " + player + " must expose five outfit indices");
        } else if (paletteRamps[outfit.ramp] === undefined) {
          issues.push("palette swap " + player + " ramp " + outfit.ramp + " is not frozen");
        }
      }
    }
  }
  if (options.production === true && manifest.atlases.length === 0) {
    issues.push("production requires at least one immutable atlas");
  }
  if (
    manifest.manifestSha256 !== undefined &&
    !/^[a-f0-9]{64}$/iu.test(manifest.manifestSha256)
  ) {
    issues.push("manifestSha256 must be a SHA-256 digest");
  }

  const seenAtlasIds = new Set<string>();
  const seenFrames = new Set<string>();
  for (const atlas of manifest.atlases) {
    if (seenAtlasIds.has(atlas.id)) issues.push("duplicate atlas ID " + atlas.id);
    seenAtlasIds.add(atlas.id);
    if (atlas.width !== atlasDimension || atlas.height !== atlasDimension) {
      issues.push(atlas.id + " must be " + atlasDimension + "×" + atlasDimension);
    }
    if (!isLocalAssetPath(atlas.image)) {
      issues.push(atlas.id + " must reference a same-origin local image");
    }
    if (options.production === true && !atlas.image.toLowerCase().endsWith(".png")) {
      issues.push(atlas.id + " must reference a PNG atlas");
    }
    if (!/^[a-f0-9]{64}$/iu.test(atlas.sha256)) {
      issues.push(atlas.id + " has an invalid SHA-256 hash");
    }
    if (options.production === true && atlas.format !== "RGBA PNG-32") {
      issues.push(atlas.id + " must be a transparent RGBA PNG-32 atlas");
    }
    const expectedPadding = atlas.id.startsWith("clay_") ? 2 : 1;
    if (options.production === true && atlas.padding !== expectedPadding) {
      issues.push(atlas.id + " must retain " + expectedPadding + "-pixel transparent padding");
    }
    if (options.production === true && atlas.allowRotation !== false) {
      issues.push(atlas.id + " cannot rotate frames");
    }
    for (const [frameId, frame] of Object.entries(atlas.frames)) {
      if (seenFrames.has(frameId)) issues.push("duplicate frame ID " + frameId);
      seenFrames.add(frameId);
      validateFrame(atlas, frameId, frame, issues);
    }
  }

  const animations = animationMap(manifest);
  const hasAnimation = (animationId: string): boolean =>
    animations.has(animationId) || manifest.animationAliases?.[animationId] !== undefined;
  const seenAnimationIds = new Set<string>();
  for (const animation of manifest.animations) {
    if (seenAnimationIds.has(animation.id)) {
      issues.push("duplicate animation ID " + animation.id);
    }
    seenAnimationIds.add(animation.id);
    if (!Number.isFinite(animation.fps) || animation.fps <= 0) {
      issues.push(animation.id + " has an invalid frame rate");
    }
    if (animation.frames.length === 0) issues.push(animation.id + " has no frames");
    if (animation.facings.length === 0) issues.push(animation.id + " has no facing contract");
    for (const frameId of animation.frames) {
      if (!seenFrames.has(frameId)) issues.push(animation.id + " references missing frame " + frameId);
    }
  }
  for (const [aliasId, facings] of Object.entries(manifest.animationAliases ?? {})) {
    for (const [facing, sourceId] of Object.entries(facings)) {
      if (!animations.has(sourceId)) {
        issues.push("animation alias " + aliasId + "/" + facing + " references missing animation " + sourceId);
      }
    }
  }
  for (const [contentId, frameId] of Object.entries(manifest.contentBindings)) {
    if (typeof frameId !== "string" || !seenFrames.has(frameId)) {
      issues.push("content binding " + contentId + " points to missing frame " + frameId);
    }
  }
  const atlasIds = new Set(manifest.atlases.map((atlas) => atlas.id));
  for (const [bindingId, binding] of Object.entries(manifest.runtimeBindings ?? {})) {
    for (const frameId of frameIdsInBinding(binding)) {
      if (!seenFrames.has(frameId)) {
        issues.push("runtime binding " + bindingId + " references missing frame " + frameId);
      }
    }
    if (typeof binding.animation === "string" && !hasAnimation(binding.animation)) {
      issues.push("runtime binding " + bindingId + " references missing animation " + binding.animation);
    }
    for (const animationId of binding.animations ?? []) {
      if (!hasAnimation(animationId)) {
        issues.push("runtime binding " + bindingId + " references missing animation " + animationId);
      }
    }
    if (typeof binding.atlas === "string" && !atlasIds.has(binding.atlas)) {
      issues.push("runtime binding " + bindingId + " references missing atlas " + binding.atlas);
    }
    if (typeof binding.image === "string" && !isLocalAssetPath(binding.image)) {
      issues.push("runtime binding " + bindingId + " references a remote image");
    }
  }
  if (issues.length > 0) throw new AssetManifestError(issues);
  return manifest;
}

function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalJson);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, entry]) => entry !== undefined)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, canonicalJson(entry)])
    );
  }
  return value;
}

async function digestHex(bytes: ArrayBuffer): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function verifyManifestHash(raw: string, manifest: AssetManifest, production: boolean): Promise<void> {
  if (manifest.manifestSha256 === undefined) {
    if (production) throw new AssetManifestError(["runtime manifest is missing its hash"]);
    return;
  }
  if (typeof globalThis.crypto === "undefined" || globalThis.crypto.subtle === undefined) {
    if (production) throw new AssetManifestError(["runtime manifest cannot be hash-verified in this runtime"]);
    return;
  }
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  delete parsed["manifestSha256"];
  const actual = await digestHex(
    new TextEncoder().encode(JSON.stringify(canonicalJson(parsed))).buffer as ArrayBuffer
  );
  if (actual.toLowerCase() !== manifest.manifestSha256.toLowerCase()) {
    throw new AssetManifestError(["runtime manifest hash does not match its contents"]);
  }
}

export async function loadRuntimeAssetManifest(
  url = RUNTIME_ASSET_MANIFEST_URL,
  options: ValidationOptions = {}
): Promise<AssetManifest> {
  if (typeof fetch !== "function") {
    throw new AssetManifestError(["runtime manifest fetch is unavailable"]);
  }
  const response = await fetch(url, { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) throw new AssetManifestError(["runtime manifest fetch failed with " + response.status]);
  const raw = await response.text();
  let manifest: AssetManifest;
  try {
    manifest = JSON.parse(raw) as AssetManifest;
  } catch {
    throw new AssetManifestError(["runtime manifest is not valid JSON"]);
  }
  validateAssetManifest(manifest, options);
  await verifyManifestHash(raw, manifest, options.production === true);
  return manifest;
}

async function verifyAtlasHash(atlas: AssetAtlasManifest, production: boolean): Promise<void> {
  if (!production) return;
  if (
    typeof fetch !== "function" ||
    typeof globalThis.crypto === "undefined" ||
    globalThis.crypto.subtle === undefined
  ) {
    throw new AssetManifestError([atlas.id + " cannot be hash-verified in this runtime"]);
  }
  const response = await fetch(atlas.image, { cache: "no-store", credentials: "same-origin" });
  if (!response.ok) {
    throw new AssetManifestError([atlas.id + " image fetch failed with " + response.status]);
  }
  const actual = await digestHex(await response.arrayBuffer());
  if (actual.toLowerCase() !== atlas.sha256.toLowerCase()) {
    throw new AssetManifestError([atlas.id + " image hash does not match its manifest"]);
  }
}

function versionedAssetPath(manifest: AssetManifest, atlas: AssetAtlasManifest): string {
  const url = new URL(atlas.image, "https://plantboy.invalid");
  url.searchParams.set("v", manifest.assetVersion + "-" + atlas.sha256.slice(0, 16));
  return url.pathname + url.search + url.hash;
}

function resolveAnimation(
  manifest: AssetManifest,
  animations: Map<string, AssetAnimationManifest>,
  animationId: string,
  facing?: string
): { readonly animation: AssetAnimationManifest; readonly mirrored: boolean } | undefined {
  const aliases = manifest.animationAliases?.[animationId];
  if (facing !== undefined && aliases?.[facing] !== undefined) {
    const sourceId = aliases[facing];
    const animation = animations.get(sourceId);
    if (animation !== undefined) {
      return { animation, mirrored: facing === "sw" || facing === "nw" };
    }
  }
  const animation = animations.get(animationId);
  if (animation === undefined) return undefined;
  const mirrored = facing !== undefined && animation.mirrorFacings?.[facing] !== undefined;
  return { animation, mirrored };
}

export function createAtlasRegistry(
  manifest: AssetManifest,
  options: ValidationOptions = {}
): AtlasRegistry {
  validateAssetManifest(manifest, options);
  const frameToAtlas = new Map<string, AssetAtlasManifest>();
  const animations = animationMap(manifest);
  for (const atlas of manifest.atlases) {
    for (const frameId of Object.keys(atlas.frames)) frameToAtlas.set(frameId, atlas);
  }
  return {
    manifest,
    frame: (frameId) => frameToAtlas.get(String(frameId))?.frames[frameId as AssetFrameId],
    atlas: (frameId) => frameToAtlas.get(String(frameId)),
    animation: (animationId, facing) => resolveAnimation(manifest, animations, animationId, facing)?.animation,
    resolveAnimation: (animationId, facing) => resolveAnimation(manifest, animations, animationId, facing),
    selectFrame: (animationId, facing, elapsedMs) => {
      const resolved = resolveAnimation(manifest, animations, animationId, facing);
      if (resolved === undefined) return undefined;
      const duration = resolved.animation.frameDurationMs ?? 1000 / resolved.animation.fps;
      const total = duration * resolved.animation.frames.length;
      const time = resolved.animation.loop
        ? Math.max(0, elapsedMs) % total
        : Math.min(Math.max(0, elapsedMs), Math.max(0, total - duration));
      return resolved.animation.frames[Math.floor(time / duration)];
    }
  };
}

export async function loadPixiAtlases(
  manifest: AssetManifest,
  options: ValidationOptions & { readonly atlasIds?: readonly string[] } = {}
): Promise<LoadedAtlas[]> {
  validateAssetManifest(manifest, options);
  const wanted = options.atlasIds === undefined ? undefined : new Set(options.atlasIds);
  const selected = manifest.atlases.filter(
    (atlas) =>
      wanted === undefined ||
      wanted.has(atlas.id) ||
      (atlas.category !== undefined && wanted.has(atlas.category))
  );
  const loaded: LoadedAtlas[] = [];
  for (const atlas of selected) {
    if (Object.keys(atlas.frames).length === 0) continue;
    await verifyAtlasHash(atlas, options.production === true);
    const texture = await Assets.load<Texture>(versionedAssetPath(manifest, atlas));
    configureTexture(texture, atlas.id.startsWith("clay_"));
    loaded.push({ atlas, texture });
  }
  return loaded;
}

export function createPixiAtlasRegistry(
  manifest: AssetManifest,
  loadedAtlases: readonly LoadedAtlas[],
  options: ValidationOptions = {}
): TextureResolver {
  const registry = createAtlasRegistry(manifest, options);
  const textures = new Map<string, Texture>();
  for (const loaded of loadedAtlases) {
    configureTexture(loaded.texture, loaded.atlas.id.startsWith("clay_"));
    for (const [frameId, frame] of Object.entries(loaded.atlas.frames)) {
      const frameTexture = new Texture({
        source: loaded.texture.source,
        frame: new Rectangle(frame.x, frame.y, frame.width, frame.height)
      });
      configureTexture(frameTexture, loaded.atlas.id.startsWith("clay_"));
      textures.set(frameId, frameTexture);
    }
  }
  return {
    ...registry,
    texture: (frameId) => textures.get(String(frameId))
  };
}

export class AssetLibrary {
  readonly manifest: AssetManifest;
  readonly #production: boolean;
  readonly #loaded = new Map<string, LoadedAtlas>();
  readonly #loading = new Map<string, Promise<void>>();
  #resolver: TextureResolver;

  constructor(manifest: AssetManifest, production = false) {
    this.manifest = validateAssetManifest(manifest, { production });
    this.#production = production;
    this.#resolver = createPixiAtlasRegistry(this.manifest, [], { production });
  }

  get resolver(): TextureResolver {
    return this.#resolver;
  }

  get loadedAtlasIds(): readonly string[] {
    return [...this.#loaded.keys()];
  }

  async loadCategories(categories: readonly string[]): Promise<TextureResolver> {
    const wanted = this.manifest.atlases
      .filter(
        (atlas) =>
          categories.includes(atlas.id) ||
          (atlas.category !== undefined && categories.includes(atlas.category))
      )
      .map((atlas) => atlas.id);
    await Promise.all(wanted.map((atlasId) => this.loadAtlas(atlasId)));
    this.#resolver = createPixiAtlasRegistry(
      this.manifest,
      [...this.#loaded.values()],
      { production: this.#production }
    );
    return this.#resolver;
  }

  async loadBiome(biome: string): Promise<TextureResolver> {
    const id = biome.toLowerCase().replace(/[^a-z0-9_]/gu, "");
    return this.loadCategories(["tiles_universal", "tiles_" + id]);
  }

  async loadAll(): Promise<TextureResolver> {
    return this.loadCategories(this.manifest.atlases.map((atlas) => atlas.id));
  }

  private async loadAtlas(atlasId: string): Promise<void> {
    if (this.#loaded.has(atlasId)) return;
    const existing = this.#loading.get(atlasId);
    if (existing !== undefined) return existing;
    const task = loadPixiAtlases(this.manifest, {
      production: this.#production,
      atlasIds: [atlasId]
    })
      .then((loaded) => {
        const atlas = loaded[0];
        if (atlas !== undefined) this.#loaded.set(atlasId, atlas);
      })
      .finally(() => {
        this.#loading.delete(atlasId);
      });
    this.#loading.set(atlasId, task);
    return task;
  }
}
