import type { AssetFrameId, AssetManifest, TileCoordinate } from "@plantboy/contracts";
import "pixi.js/unsafe-eval";
import { Application, Container, Filter, GlProgram, Graphics, Sprite, Texture } from "pixi.js";
import {
  AssetLibrary,
  AssetManifestError,
  CORE_ATLAS_IDS,
  loadRuntimeAssetManifest,
  type TextureResolver
} from "./atlas.js";
import {
  CameraController,
  cameraScreenToWorld,
  cameraWorldToScreen,
  visibleTileBounds,
  type CameraBounds,
  type CameraConfig,
  type ViewportSize
} from "./camera.js";
import { compareDepthAtAnchors, type RenderLayer } from "./depth.js";
import type { PresentationEntity, PresentationReadModel, WorldPosition } from "./read-model.js";
import { PresentationBuffer } from "./interpolation.js";
import { projectWorld, snapToTile } from "./projection.js";
import { ReusablePool } from "./pool.js";

export interface IsoSceneOptions {
  readonly host: HTMLElement;
  readonly manifest?: AssetManifest;
  readonly manifestUrl?: string;
  readonly production: boolean;
  readonly reducedMotion?: boolean | undefined;
  readonly camera?: CameraConfig;
  readonly worldBounds?: CameraBounds;
  readonly assetCategories?: readonly string[];
  readonly allowDevelopmentGeometry?: boolean;
  /** Shared shell-owned camera state keeps projection and zoom identical across backends. */
  readonly cameraController?: CameraController;
  /**
   * How far in the past the presentation buffer renders. Networked rooms keep the default
   * 100ms so jitter interpolates away; a local solo authority can run near-zero for
   * immediate input feedback.
   */
  readonly presentationDelayMs?: number;
}

export type SceneMountResult =
  | { readonly status: "ready"; readonly canvas: HTMLCanvasElement }
  | { readonly status: "cancelled" }
  | {
      readonly status: "blocked";
      readonly reason: "asset-manifest-unavailable" | "asset-manifest-invalid";
      readonly message: string;
    };

export interface IsoSceneDiagnostics {
  readonly presentationCalls: number;
  readonly presentedRecords: number;
  readonly visibleRecords: number;
  readonly culledRecords: number;
  readonly pooledRecords: number;
}

interface SpriteRecord {
  readonly id: string;
  readonly sprite: Sprite;
  layer: RenderLayer;
  animationId?: string | undefined;
  facing?: string | undefined;
  stateToken?: string | undefined;
  animationStartedAt: number;
}

interface ResolvedEntityFrame {
  readonly frameId: AssetFrameId;
  readonly mirrored: boolean;
}

interface CachedSortAnchor {
  x: number;
  y: number;
  elevation?: number;
}

const layerOrder: readonly RenderLayer[] = [1, 2, 3, 4, 5, 6];

function entityKey(entity: PresentationEntity): string {
  return `${entity.kind}:${String(entity.id)}`;
}

function viewportFor(host: HTMLElement): ViewportSize {
  return {
    width: Math.max(1, host.clientWidth),
    height: Math.max(1, host.clientHeight)
  };
}

function inVisibleBounds(entity: PresentationEntity, bounds: CameraBounds): boolean {
  const anchor = entity.sortAnchor ?? entity.anchor;
  return (
    anchor.x >= bounds.minX - 2 &&
    anchor.x <= bounds.maxX + 2 &&
    anchor.y >= bounds.minY - 2 &&
    anchor.y <= bounds.maxY + 2
  );
}

type PaletteColor = readonly [number, number, number];

const PALETTE_SWAP_VERTEX = `
in vec2 aPosition;
out vec2 vTextureCoord;
uniform vec4 uInputSize;
uniform vec4 uOutputFrame;
uniform vec4 uOutputTexture;
vec4 filterVertexPosition(void)
{
  vec2 position = aPosition * uOutputFrame.zw + uOutputFrame.xy;
  position.x = position.x * (2.0 / uOutputTexture.x) - 1.0;
  position.y = position.y * (2.0 * uOutputTexture.z / uOutputTexture.y) - uOutputTexture.z;
  return vec4(position, 0.0, 1.0);
}
vec2 filterTextureCoord(void)
{
  return aPosition * (uOutputFrame.zw * uInputSize.zw);
}
void main(void)
{
  gl_Position = filterVertexPosition();
  vTextureCoord = filterTextureCoord();
}
`;

const PALETTE_SWAP_FRAGMENT = `
precision mediump float;
in vec2 vTextureCoord;
uniform sampler2D uTexture;
uniform vec3 uSource0;
uniform vec3 uSource1;
uniform vec3 uSource2;
uniform vec3 uSource3;
uniform vec3 uSource4;
uniform vec3 uTarget0;
uniform vec3 uTarget1;
uniform vec3 uTarget2;
uniform vec3 uTarget3;
uniform vec3 uTarget4;
void main(void)
{
  vec4 color = texture2D(uTexture, vTextureCoord);
  vec3 replacement = color.rgb;
  if (distance(color.rgb, uSource0) < 0.004) replacement = uTarget0;
  else if (distance(color.rgb, uSource1) < 0.004) replacement = uTarget1;
  else if (distance(color.rgb, uSource2) < 0.004) replacement = uTarget2;
  else if (distance(color.rgb, uSource3) < 0.004) replacement = uTarget3;
  else if (distance(color.rgb, uSource4) < 0.004) replacement = uTarget4;
  gl_FragColor = vec4(replacement, color.a);
}
`;

function paletteHex(value: string): PaletteColor | undefined {
  const normalized = value.trim().replace(/^#/u, "");
  if (!/^[a-f0-9]{6}$/iu.test(normalized)) return undefined;
  return [
    Number.parseInt(normalized.slice(0, 2), 16) / 255,
    Number.parseInt(normalized.slice(2, 4), 16) / 255,
    Number.parseInt(normalized.slice(4, 6), 16) / 255
  ];
}

function paletteRamp(
  manifest: AssetManifest,
  rampName: string
): readonly [PaletteColor, PaletteColor, PaletteColor, PaletteColor, PaletteColor] | undefined {
  const values = manifest.palette?.ramps[rampName];
  if (values === undefined || values.length < 5) return undefined;
  const colors: PaletteColor[] = [];
  for (const value of values.slice(0, 5)) {
    const color = paletteHex(value);
    if (color === undefined) return undefined;
    colors.push(color);
  }
  const [first, second, third, fourth, fifth] = colors;
  if (
    first === undefined ||
    second === undefined ||
    third === undefined ||
    fourth === undefined ||
    fifth === undefined
  ) return undefined;
  return [first, second, third, fourth, fifth];
}

function paletteSwapFilter(manifest: AssetManifest, paletteSwap: string): Filter | undefined {
  const swaps = manifest.playerPaletteSwaps;
  const outfit = swaps?.outfits[paletteSwap];
  const source = swaps === undefined ? undefined : paletteRamp(manifest, swaps.sourceRamp);
  const target = outfit === undefined ? undefined : paletteRamp(manifest, outfit.ramp);
  if (source === undefined || target === undefined) return undefined;
  const vector = (color: PaletteColor): Float32Array => new Float32Array(color);
  return new Filter({
    glProgram: new GlProgram({
      vertex: PALETTE_SWAP_VERTEX,
      fragment: PALETTE_SWAP_FRAGMENT
    }),
    resources: {
      paletteUniforms: {
        uSource0: { value: vector(source[0]), type: "vec3<f32>" },
        uSource1: { value: vector(source[1]), type: "vec3<f32>" },
        uSource2: { value: vector(source[2]), type: "vec3<f32>" },
        uSource3: { value: vector(source[3]), type: "vec3<f32>" },
        uSource4: { value: vector(source[4]), type: "vec3<f32>" },
        uTarget0: { value: vector(target[0]), type: "vec3<f32>" },
        uTarget1: { value: vector(target[1]), type: "vec3<f32>" },
        uTarget2: { value: vector(target[2]), type: "vec3<f32>" },
        uTarget3: { value: vector(target[3]), type: "vec3<f32>" },
        uTarget4: { value: vector(target[4]), type: "vec3<f32>" }
      }
    }
  });
}

export class IsoScene {
  readonly #options: IsoSceneOptions;
  readonly #camera: CameraController;
  readonly #layers = new Map<RenderLayer, Container>();
  readonly #sprites = new Map<string, SpriteRecord>();
  readonly #spritePool = new ReusablePool<Sprite>(192);
  readonly #selection = new Graphics();
  readonly #hover = new Graphics();
  readonly #careMarkers = new Graphics();
  readonly #shadows = new Map<string, Sprite>();
  readonly #shadowPool = new ReusablePool<Sprite>(192);
  #shadowTexture: Texture | undefined;
  #hoverTile: TileCoordinate | undefined;
  readonly #warnings = new Map<number, Sprite>();
  readonly #visibleWarningIds = new Set<number>();
  readonly #paletteFilters = new Map<string, Filter>();
  readonly #buffer: PresentationBuffer;
  readonly #pendingAtlases = new Set<string>();
  readonly #streamedBiomes = new Set<string>();
  readonly #candidates: PresentationEntity[] = [];
  readonly #visibleIds = new Set<string>();
  readonly #frameSortAnchors = new Map<string, CachedSortAnchor>();
  #app: Application | undefined;
  #textures: TextureResolver | undefined;
  #library: AssetLibrary | undefined;
  #manifest: AssetManifest | undefined;
  #latest: PresentationReadModel | undefined;
  #lastFrameMs = 0;
  #presentationCalls = 0;
  #presentedRecords = 0;
  #visibleRecords = 0;
  #culledRecords = 0;
  #suspended = false;
  #mountGeneration = 0;

  constructor(options: IsoSceneOptions) {
    this.#options = options;
    this.#camera = options.cameraController ?? new CameraController(undefined, options.camera, options.worldBounds);
    this.#buffer = new PresentationBuffer(options.presentationDelayMs ?? 100, 4);
    this.#selection.visible = false;
    this.#hover.visible = false;
  }

  get camera(): CameraController {
    return this.#camera;
  }

  get canvas(): HTMLCanvasElement | undefined {
    return this.#app?.canvas;
  }

  get diagnostics(): IsoSceneDiagnostics {
    return {
      presentationCalls: this.#presentationCalls,
      presentedRecords: this.#presentedRecords,
      visibleRecords: this.#visibleRecords,
      culledRecords: this.#culledRecords,
      pooledRecords: this.#spritePool.availableCount
    };
  }

  async mount(): Promise<SceneMountResult> {
    const mountGeneration = ++this.#mountGeneration;
    let manifest = this.#options.manifest;
    if (manifest === undefined) {
      try {
        manifest = await loadRuntimeAssetManifest(this.#options.manifestUrl, {
          production: this.#options.production
        });
      } catch (error) {
        return {
          status: "blocked",
          reason: "asset-manifest-unavailable",
          message: error instanceof Error ? error.message : "The runtime asset manifest could not be loaded."
        };
      }
    }

    if (!this.isCurrentMount(mountGeneration)) return { status: "cancelled" };

    let library: AssetLibrary;
    let textures: TextureResolver;
    try {
      library = new AssetLibrary(manifest, this.#options.production);
      textures = await library.loadCategories(
        this.#options.assetCategories ?? [...CORE_ATLAS_IDS, "clay"]
      );
    } catch (error) {
      const message = error instanceof AssetManifestError
        ? error.message
        : error instanceof Error
          ? error.message
          : "Unknown atlas loading failure";
      return { status: "blocked", reason: "asset-manifest-invalid", message };
    }

    if (!this.isCurrentMount(mountGeneration)) return { status: "cancelled" };

    const app = new Application();
    await app.init({
      antialias: false,
      autoStart: false,
      autoDensity: true,
      backgroundAlpha: 0,
      preference: "webgl",
      resolution: Math.min(2, Math.max(1, globalThis.devicePixelRatio ?? 1)),
      resizeTo: this.#options.host
    });
    if (!this.isCurrentMount(mountGeneration)) {
      app.destroy(true);
      return { status: "cancelled" };
    }
    this.#manifest = manifest;
    this.#library = library;
    this.#textures = textures;
    this.#app = app;
    this.#options.host.replaceChildren(app.canvas);
    app.canvas.className = "plantboy-canvas";
    app.canvas.setAttribute("role", "img");
    app.canvas.setAttribute("aria-label", "Plantboy garden view");
    for (const layer of layerOrder) {
      const container = new Container();
      container.sortableChildren = true;
      this.#layers.set(layer, container);
      app.stage.addChild(container);
    }
    // A shared soft shadow is uploaded once. Retessellating hundreds of ellipses every
    // display frame overwhelms the main thread on the full island.
    const shadowCanvas = document.createElement("canvas");
    shadowCanvas.width = 64;
    shadowCanvas.height = 64;
    const shadowContext = shadowCanvas.getContext("2d");
    if (shadowContext !== null) {
      const gradient = shadowContext.createRadialGradient(32, 32, 0, 32, 32, 32);
      gradient.addColorStop(0, "rgba(58, 62, 33, 0.5)");
      gradient.addColorStop(.5, "rgba(58, 62, 33, 0.22)");
      gradient.addColorStop(1, "rgba(58, 62, 33, 0)");
      shadowContext.fillStyle = gradient;
      shadowContext.fillRect(0, 0, 64, 64);
      this.#shadowTexture = Texture.from(shadowCanvas);
    }
    this.#layers.get(5)?.addChild(this.#careMarkers);
    this.#careMarkers.zIndex = 100000;
    this.#layers.get(2)?.addChild(this.#selection);
    this.#selection.zIndex = 100001;
    this.#selection.visible = false;
    this.#layers.get(2)?.addChild(this.#hover);
    this.#hover.zIndex = 100002;
    this.#hover.visible = false;
    return { status: "ready", canvas: app.canvas };
  }

  async loadBiome(biome: string): Promise<void> {
    if (this.#library === undefined) return;
    const id = biome.toLowerCase().replace(/[^a-z0-9_]/gu, "");
    if (this.#streamedBiomes.has(id)) return;
    this.#streamedBiomes.add(id);
    try {
      this.#textures = await this.#library.loadBiome(id);
    } catch (error) {
      this.#streamedBiomes.delete(id);
      throw error;
    }
  }

  setWorldBounds(bounds: CameraBounds | undefined): void {
    this.#camera.setBounds(bounds);
  }

  update(readModel: PresentationReadModel, receivedAtMs = performance.now()): void {
    this.#latest = readModel;
    this.#buffer.push({ readModel, receivedAtMs });
    if (this.#lastFrameMs === 0) this.#lastFrameMs = receivedAtMs;
    if (readModel.biome !== undefined) void this.loadBiome(readModel.biome);
  }

  /** Display-driven rendering shared with the browser scene-port contract. */
  present(displayTimeMs: number): void {
    if (this.#suspended) return;
    const sample = this.#buffer.sample(displayTimeMs);
    const readModel = sample?.readModel ?? this.#latest;
    if (readModel === undefined || this.#app === undefined) return;
    const delta = this.#lastFrameMs === 0 ? 0 : (displayTimeMs - this.#lastFrameMs) / 1000;
    this.#lastFrameMs = displayTimeMs;
    this.render(readModel, displayTimeMs, delta);
    this.#app.render();
  }

  resize(): void {
    this.#app?.resize();
  }

  suspend(): void {
    this.#suspended = true;
  }

  resume(): void {
    if (!this.#suspended) return;
    this.#suspended = false;
    this.#lastFrameMs = performance.now();
  }

  render(readModel: PresentationReadModel, nowMs: number, deltaSeconds: number): void {
    const app = this.#app;
    const textures = this.#textures;
    if (app === undefined || textures === undefined) return;
    this.setWorldBounds({
      minX: readModel.worldBounds.minX,
      maxX: readModel.worldBounds.maxX,
      minY: readModel.worldBounds.minY,
      maxY: readModel.worldBounds.maxY
    });
    const viewport = viewportFor(this.#options.host);
    const localActor = readModel.localPlayerId === undefined
      ? undefined
      : readModel.entities.find((entity) =>
        entity.kind === "actor" &&
        (String(entity.id) === String(readModel.localPlayerId) || String(entity.id) === `actor-${String(readModel.localPlayerId)}`)
      );
    if (localActor !== undefined) this.#camera.update({ position: localActor.anchor }, deltaSeconds);

    const visible = visibleTileBounds(this.#camera.state, viewport, 2);
    this.#presentationCalls += 1;
    this.#presentedRecords = readModel.entities.length;
    this.#candidates.length = 0;
    for (const source of readModel.entities) {
      if (source.visible !== false && inVisibleBounds(source, visible)) {
        this.#candidates.push(source);
      }
    }
    this.#visibleRecords = this.#candidates.length;
    this.#culledRecords = Math.max(0, this.#presentedRecords - this.#visibleRecords);
    this.#candidates.sort((left, right) => compareDepthAtAnchors(left, this.sortAnchorFor(left), right, this.sortAnchorFor(right)));
    this.#careMarkers.clear();

    this.#visibleIds.clear();
    for (let order = 0; order < this.#candidates.length; order += 1) {
      const entity = this.#candidates[order];
      if (entity === undefined) continue;
      const id = entityKey(entity);
      const record = this.#sprites.get(id);
      const resolved = this.resolveEntityFrame(entity, record, nowMs);
      if (resolved === undefined) continue;
      const texture = textures.texture(resolved.frameId);
      const frame = textures.frame(resolved.frameId);
      if (texture === undefined || frame === undefined) {
        this.requestAtlasForFrame(resolved.frameId);
        continue;
      }
      this.#visibleIds.add(id);
      const nextRecord = record ?? this.createSprite(id, entity.layer, texture, nowMs);
      if (record === undefined && entity.animation !== undefined) {
        nextRecord.animationId = entity.animation;
        nextRecord.facing = entity.facing;
        nextRecord.stateToken = entity.stateToken;
      }
      if (nextRecord.layer !== entity.layer) {
        this.#layers.get(nextRecord.layer)?.removeChild(nextRecord.sprite);
        this.#layers.get(entity.layer)?.addChild(nextRecord.sprite);
        nextRecord.layer = entity.layer;
      }
      nextRecord.sprite.texture = texture;
      // A missing or malformed palette ramp degrades to the untinted base outfit; hiding the
      // sprite entirely would make a gardener invisible over a cosmetic manifest defect.
      const paletteFilter = frame.resolution === undefined ? this.paletteFilter(entity.paletteSwap) : undefined;
      nextRecord.sprite.filters = paletteFilter === undefined ? null : [paletteFilter];
      nextRecord.sprite.anchor.set(frame.anchorX / frame.sourceWidth, frame.anchorY / frame.sourceHeight);
      const position = cameraWorldToScreen(entity.anchor, this.#camera.state, viewport);
      nextRecord.sprite.position.set(Math.round(position.x), Math.round(position.y));
      const mirror = resolved.mirrored ? -1 : 1;
      const displayScale = this.#camera.state.zoom / (frame.resolution ?? 1);
      const breathe = entity.kind === "plant" && !this.#options.reducedMotion ? 1 + Math.sin(nowMs / 700 + order) * 0.012 : 1;
      nextRecord.sprite.scale.set(mirror * displayScale, displayScale * breathe);
      nextRecord.sprite.alpha = Math.max(0, Math.min(1, entity.opacity ?? 1));
      nextRecord.sprite.tint = 0xffffff;
      nextRecord.sprite.zIndex = order;
      nextRecord.sprite.visible = true;
      const zoom = this.#camera.state.zoom;
      const groundShadow = entity.kind === "ground";
      if (this.#shadowTexture !== undefined && (groundShadow || ["plant", "actor", "device", "structure"].includes(entity.kind))) {
        let shadow = this.#shadows.get(id);
        if (shadow === undefined) {
          shadow = this.#shadowPool.acquire(() => new Sprite());
          shadow.texture = this.#shadowTexture;
          shadow.anchor.set(.5);
          this.#shadows.set(id, shadow);
          this.#layers.get(groundShadow ? 1 : 2)?.addChild(shadow);
        }
        shadow.position.set(position.x + 2 * zoom, position.y + (groundShadow ? 13 : 2) * zoom);
        shadow.width = (groundShadow ? 39 : 23) * zoom;
        shadow.height = (groundShadow ? 20 : 10) * zoom;
        shadow.alpha = groundShadow ? .30 : .45;
        shadow.zIndex = groundShadow ? -100000 + order : 100000 + order;
        shadow.visible = true;
      }
      if (entity.kind === "plant") {
        const state = entity.stateToken?.split("-")[0];
        if (state === "thirsty" || state === "wilting") {
          const top = position.y - Math.min(29, frame.height / (frame.resolution ?? 1))*zoom - 5*zoom;
          const color = state === "wilting" ? 0xd68459 : 0x599baa;
          this.#careMarkers.circle(position.x,top,4*zoom).fill({color:0xfff9e9,alpha:.96});
          this.#careMarkers.moveTo(position.x,top-3*zoom).quadraticCurveTo(position.x-4*zoom,top+2*zoom,position.x,top+2.5*zoom).quadraticCurveTo(position.x+4*zoom,top+2*zoom,position.x,top-3*zoom).fill(color);
        }
        if (state === "mature") {
          this.#careMarkers.ellipse(position.x,position.y,10*zoom,4.4*zoom).stroke({color:0xf2d881,width:1.2*zoom,alpha:.85});
          const top=position.y-29*zoom;
          this.#careMarkers.star(position.x+9*zoom,top,4,3*zoom,1.1*zoom).fill(0xffe5a0);
        }
      }
      if (entity.kind === "actor" && (readModel.players?.length ?? 1)>1) {
        const palette = [0x6d9b52,0x659fc2,0xd998a1,0xd5ac5d];
        const playerIndex = Number(String(entity.id).replace("actor-",""))-1;
        this.#careMarkers.circle(position.x,position.y+4*zoom,2.4*zoom).fill(palette[playerIndex] ?? palette[0]);
      }
    }
    for (const container of this.#layers.values()) container.sortChildren();
    for (const [id, record] of this.#sprites) {
      if (!this.#visibleIds.has(id)) {
        record.sprite.parent?.removeChild(record.sprite);
        record.sprite.visible = false;
        this.#sprites.delete(id);
        this.#frameSortAnchors.delete(id);
        this.#spritePool.release(record.sprite);
      }
    }
    for (const [id, shadow] of this.#shadows) {
      if (!this.#visibleIds.has(id)) {
        shadow.parent?.removeChild(shadow);
        shadow.visible = false;
        this.#shadows.delete(id);
        this.#shadowPool.release(shadow);
      }
    }
    this.updateSelection(readModel, viewport);
    this.updateHover(readModel, viewport);
    this.updateWarnings(readModel, viewport);
  }

  /** Client-side pointer-hover preview; it renders chrome only and never claims authority focus. */
  setHoverTile(tile: TileCoordinate | undefined): void {
    this.#hoverTile = tile;
  }

  pointerToTile(clientX: number, clientY: number, elevation = 0, preferEntities = true): TileCoordinate {
    const canvas = this.#app?.canvas;
    const rect = canvas?.getBoundingClientRect();
    const viewport = viewportFor(this.#options.host);
    const screen = {
      x: clientX - (rect?.left ?? 0),
      y: clientY - (rect?.top ?? 0)
    };
    // The visible crop sits above its bed. A finger on its leaves should act on that
    // crop, rather than the unrelated ground diamond geometrically behind the leaves.
    if (preferEntities) {
      for (let index = this.#candidates.length - 1; index >= 0; index -= 1) {
        const entity = this.#candidates[index];
        if (entity === undefined) continue;
        const id = String(entity.id);
        if (entity.kind !== "plant" && !id.startsWith("well-") && !id.startsWith("bench-") && !id.startsWith("plant-aphids-") && !id.startsWith("plant-peck-")) continue;
        const sprite = this.#sprites.get(entityKey(entity))?.sprite;
        if (sprite === undefined || !sprite.visible) continue;
        const bounds = sprite.getBounds();
        if (screen.x >= bounds.x - 5 && screen.x <= bounds.x + bounds.width + 5 && screen.y >= bounds.y - 5 && screen.y <= bounds.y + bounds.height + 5) {
          return { x: Math.round(entity.anchor.x), y: Math.round(entity.anchor.y) };
        }
      }
    }
    const world = cameraScreenToWorld(screen, this.#camera.state, viewport, elevation);
    return snapToTile(projectWorld(world), elevation);
  }

  destroy(): void {
    this.#mountGeneration += 1;
    this.#app?.destroy(true);
    this.#app = undefined;
    this.#textures = undefined;
    this.#library = undefined;
    this.#manifest = undefined;
    this.#latest = undefined;
    this.#suspended = true;
    this.#sprites.clear();
    this.#spritePool.clear();
    this.#shadows.clear();
    this.#shadowPool.clear();
    this.#shadowTexture?.destroy(true);
    this.#shadowTexture = undefined;
    this.#warnings.clear();
    this.#visibleWarningIds.clear();
    this.#paletteFilters.clear();
    this.#layers.clear();
    this.#pendingAtlases.clear();
    this.#streamedBiomes.clear();
    this.#frameSortAnchors.clear();
  }

  private isCurrentMount(generation: number): boolean {
    return generation === this.#mountGeneration;
  }

  private createSprite(id: string, layer: RenderLayer, texture: Texture, nowMs: number): SpriteRecord {
    const sprite = this.#spritePool.acquire(() => new Sprite());
    sprite.texture = texture;
    sprite.visible = true;
    this.#layers.get(layer)?.addChild(sprite);
    const record: SpriteRecord = {
      id,
      sprite,
      layer,
      animationStartedAt: nowMs
    };
    this.#sprites.set(id, record);
    return record;
  }

  private paletteFilter(paletteSwap: string | undefined): Filter | undefined {
    if (paletteSwap === undefined || this.#manifest === undefined) return undefined;
    const cached = this.#paletteFilters.get(paletteSwap);
    if (cached !== undefined) return cached;
    const created = paletteSwapFilter(this.#manifest, paletteSwap);
    if (created !== undefined) this.#paletteFilters.set(paletteSwap, created);
    return created;
  }

  private resolveEntityFrame(
    entity: PresentationEntity,
    record: SpriteRecord | undefined,
    nowMs: number
  ): ResolvedEntityFrame | undefined {
    if (entity.animation === undefined || this.#textures === undefined) {
      return entity.frame === undefined
        ? undefined
        : {
            frameId: entity.frame,
            mirrored: entity.facing === "sw" || entity.facing === "nw"
          };
    }
    const current = record;
    if (
      current !== undefined &&
      (current.animationId !== entity.animation ||
        current.facing !== entity.facing ||
        current.stateToken !== entity.stateToken)
    ) {
      current.animationStartedAt = nowMs;
    }
    const animationRecord = current ?? {
      animationStartedAt: nowMs,
      animationId: undefined,
      facing: undefined,
      stateToken: undefined
    };
    if (current !== undefined) {
      current.animationId = entity.animation;
      current.facing = entity.facing;
      current.stateToken = entity.stateToken;
    }
    const resolved = this.#textures.resolveAnimation(entity.animation, entity.facing);
    const frameId = this.#textures.selectFrame(
      entity.animation,
      entity.facing,
      Math.max(0, nowMs - animationRecord.animationStartedAt)
    );
    if (frameId === undefined) {
      return entity.frame === undefined
        ? undefined
        : { frameId: entity.frame, mirrored: entity.facing === "sw" || entity.facing === "nw" };
    }
    return {
      frameId,
      mirrored: resolved?.mirrored ?? (entity.facing === "sw" || entity.facing === "nw")
    };
  }

  private sortAnchorFor(entity: PresentationEntity): WorldPosition {
    if (entity.sortAnchor !== undefined || this.#textures === undefined) return entity.sortAnchor ?? entity.anchor;
    const frameId = entity.animation === undefined
      ? entity.frame
      : this.#textures.selectFrame(entity.animation, entity.facing, 0) ?? entity.frame;
    const frame = frameId === undefined ? undefined : this.#textures.frame(frameId);
    const sortAnchor = frame?.sortAnchor;
    if (sortAnchor === undefined) return entity.anchor;
    const key = entityKey(entity);
    let cached = this.#frameSortAnchors.get(key);
    if (cached === undefined) {
      cached = { x: 0, y: 0 };
      this.#frameSortAnchors.set(key, cached);
    }
    cached.x = entity.anchor.x + sortAnchor.x;
    cached.y = entity.anchor.y + sortAnchor.y;
    if (entity.anchor.elevation === undefined) {
      delete cached.elevation;
    } else {
      cached.elevation = entity.anchor.elevation;
    }
    return cached;
  }

  private requestAtlasForFrame(frameId: AssetFrameId): void {
    const atlas = this.#textures?.atlas(frameId);
    if (atlas === undefined || this.#library === undefined || this.#pendingAtlases.has(atlas.id)) return;
    this.#pendingAtlases.add(atlas.id);
    void this.#library.loadCategories([atlas.id]).then((resolver) => {
      this.#textures = resolver;
    }).finally(() => {
      this.#pendingAtlases.delete(atlas.id);
    });
  }

  private drawTarget(graphic: Graphics, tile: TileCoordinate | undefined, viewport: ViewportSize, alpha: number): void {
    graphic.clear();
    graphic.visible = tile !== undefined;
    if (tile === undefined) return;
    const position = cameraWorldToScreen({ x: tile.x, y: tile.y, elevation: 0 }, this.#camera.state, viewport);
    const zoom = this.#camera.state.zoom;
    graphic.poly([position.x, position.y - 7 * zoom, position.x + 14 * zoom, position.y, position.x, position.y + 7 * zoom, position.x - 14 * zoom, position.y])
      .fill({ color: 0xfff4ce, alpha: alpha * .10 })
      .stroke({ color: 0xfff4ce, width: Math.max(1, zoom * .55), alpha });
  }

  private updateSelection(readModel: PresentationReadModel, viewport: ViewportSize): void {
    this.drawTarget(this.#selection, readModel.focusedPlot?.target, viewport, readModel.focusedPlot?.reachable === false ? .35 : .85);
  }

  private updateHover(readModel: PresentationReadModel, viewport: ViewportSize): void {
    const focus = readModel.focusedPlot?.target;
    const tile = this.#hoverTile;
    const duplicate = focus !== undefined && tile?.x === focus.x && tile.y === focus.y;
    const onIsland = tile !== undefined && readModel.entities.some(entity => entity.kind === "ground" && entity.anchor.x === tile.x && entity.anchor.y === tile.y);
    this.drawTarget(this.#hover, duplicate || !onIsland ? undefined : tile, viewport, .55);
  }

  private updateWarnings(readModel: PresentationReadModel, viewport: ViewportSize): void {
    const texture = this.#textures?.texture("ui_droplet_arrow");
    const frame = this.#textures?.frame("ui_droplet_arrow");
    if (texture === undefined || frame === undefined) {
      for (const indicator of this.#warnings.values()) indicator.visible = false;
      return;
    }
    const inset = 18;
    const centerX = viewport.width / 2;
    const centerY = viewport.height / 2;
    this.#visibleWarningIds.clear();
    for (const [index, target] of readModel.urgentTargets.entries()) {
      const point = cameraWorldToScreen(target, this.#camera.state, viewport);
      const inside = point.x >= 0 && point.x <= viewport.width && point.y >= 0 && point.y <= viewport.height;
      let indicator = this.#warnings.get(index);
      if (inside) {
        if (indicator !== undefined) indicator.visible = false;
        continue;
      }
      if (indicator === undefined) {
        indicator = new Sprite(texture);
        indicator.anchor.set(frame.anchorX / frame.sourceWidth, frame.anchorY / frame.sourceHeight);
        this.#layers.get(5)?.addChild(indicator);
        this.#warnings.set(index, indicator);
      }
      this.#visibleWarningIds.add(index);
      const clampedX = Math.min(viewport.width - inset, Math.max(inset, point.x));
      const clampedY = Math.min(viewport.height - inset, Math.max(inset, point.y));
      indicator.texture = texture;
      indicator.position.set(Math.round(clampedX), Math.round(clampedY));
      indicator.rotation = Math.atan2(point.y - centerY, point.x - centerX);
      indicator.scale.set(1);
      indicator.visible = true;
    }
    for (const [index, indicator] of this.#warnings) {
      if (!this.#visibleWarningIds.has(index)) indicator.visible = false;
    }
  }
}
