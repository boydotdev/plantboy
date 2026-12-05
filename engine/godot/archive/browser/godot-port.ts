import type { TileCoordinate } from "@plantboy/contracts";
import {
  PresentationBuffer,
  cameraScreenToWorld,
  projectWorld,
  snapToTile,
  type PresentationEntity,
  type PresentationReadModel,
  type RecentRunEventReadModel,
  type ViewportSize
} from "@plantboy/renderer";
import type {
  BrowserSceneDiagnostics,
  BrowserScenePort,
  SceneMountResult,
  ScenePortOptions
} from "./port.js";
import {
  GODOT_BRIDGE_LIMITS,
  GODOT_BRIDGE_VERSION,
  type GodotBridgeAuthorityFields,
  type GodotBridgeCamera,
  type GodotBridgeControlMessage,
  type GodotBridgeDeltaMessage,
  type GodotBridgeEvent,
  type GodotBridgeInboundMessage,
  type GodotBridgeOutboundMessage,
  type GodotBridgePosition,
  type GodotBridgeRecord,
  type GodotBridgeSnapshotMessage,
  type GodotBridgeSnapshotReason,
  type GodotBridgeTargeting,
  type GodotBridgeViewport
} from "./godot-bridge-protocol.js";

export const GODOT_ENGINE_VERSION = "4.7.1-stable" as const;
const GODOT_MANIFEST_URL = "/engine/godot/4.7.1/manifest.json";
const MOUNT_TIMEOUT_MS = 30_000;

interface GodotRuntimeFile {
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly gzipBytes: number;
  readonly brotliBytes: number;
  readonly firstPlayable: boolean;
}

interface GodotRuntimeManifest {
  readonly schemaVersion: 2;
  readonly engineVersion: typeof GODOT_ENGINE_VERSION;
  readonly renderer: "gl_compatibility";
  readonly threads: false;
  readonly bridgeVersion: typeof GODOT_BRIDGE_VERSION;
  readonly sourceCommit: string;
  readonly artifactRevision: string;
  readonly basePath: string;
  readonly loader: string;
  readonly executable: string;
  readonly mainPack: string;
  readonly audioDriver: "Dummy";
  readonly engineConfig: Readonly<Record<string, unknown>>;
  readonly files: readonly GodotRuntimeFile[];
}

interface GodotEngineInstance {
  startGame(options: Readonly<Record<string, unknown>>): Promise<void>;
  requestQuit?(): Promise<void> | void;
}

interface GodotEngineConstructor {
  new (config: Readonly<Record<string, unknown>>): GodotEngineInstance;
  getMissingFeatures(options: { readonly threads: false }): readonly string[];
}

type GodotInboundCallback = (encoded: string) => void;

interface GodotHostBridge {
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  register(version: string, callback: unknown): boolean;
  emit(encoded: unknown): void;
  unregister(version: string): void;
}

declare global {
  interface Window {
    Engine?: GodotEngineConstructor | undefined;
    PlantboyGodotBridge?: GodotHostBridge | undefined;
  }
}

interface GodotBridgeMetrics {
  callCount: number;
  fullSnapshots: number;
  deltas: number;
  controlMessages: number;
  creates: number;
  updates: number;
  removes: number;
  encodedBytes: number;
  encodeMs: number;
  crossMs: number;
  droppedSamples: number;
  resyncs: number;
  rejectedMessages: number;
  displayFrameBridgeCalls: number;
  godotParseApplyMs: number;
  presentedRecords: number;
  visibleRecords: number;
  culledRecords: number;
  pooledRecords: number;
  activeEffects: number;
  engineRenderFrameCount: number;
  engineAcceptedAuthorityMessages: number;
  engineLastAuthorityTick: number;
  engineLastEventSequence: number;
  engineAcceptedEventCount: number;
  engineAppliedEventCount: number;
  engineLastRenderBeforeTick: number;
  engineLastRenderAfterTick: number;
  engineLastRenderSampleTimeMs: number;
  engineLastRenderFrameTimeMs: number;
  engineDiscreteStateApplyCount: number;
  engineLastDiscreteStateSampleTimeMs: number;
  engineDiscreteStateEarlyApplies: number;
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function finite(value: number, label: string): number {
  if (!Number.isFinite(value)) {
    throw new TypeError(`${label} must be finite.`);
  }
  return value;
}

function bounded(value: number, minimum: number, maximum: number, label: string): number {
  const checked = finite(value, label);
  if (checked < minimum || checked > maximum) {
    throw new RangeError(`${label} is outside its bridge bound.`);
  }
  return checked;
}

function safeInteger(value: unknown, minimum: number, maximum: number, label: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new RangeError(`${label} is outside its integer bridge bound.`);
  }
  return value;
}

/** Optional metrics counters from a receiver that may predate the repair counters. */
function optionalSafeInteger(value: unknown, minimum: number, maximum: number, label: string, fallback: number): number {
  return value === undefined ? fallback : safeInteger(value, minimum, maximum, label);
}

function optionalNonNegativeFinite(value: unknown, label: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (!isNonNegativeFinite(value)) {
    throw new RangeError(`${label} must be a non-negative finite number.`);
  }
  return value;
}

/** Optional timestamp cursor that may legitimately be -1 before the first render or state apply. */
function optionalNonNegativeFiniteCursor(value: unknown, label: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value === "number" && value === -1) return -1;
  return optionalNonNegativeFinite(value, label, fallback);
}

/** Optional tick cursor that may legitimately be -1 before the first accepted sample. */
function optionalSafeIntegerCursor(value: unknown, maximum: number, label: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value === "number" && value === -1) return -1;
  return safeInteger(value, 0, maximum, label);
}

function boundedString(value: string, maximum: number, label: string, allowEmpty = true): string {
  if ((!allowEmpty && value.length === 0) || value.length > maximum) {
    throw new RangeError(`${label} is outside its string bridge bound.`);
  }
  return value;
}

function encodedByteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function inboundMessage(value: unknown): GodotBridgeInboundMessage {
  if (!isRecord(value) || value["protocolVersion"] !== GODOT_BRIDGE_VERSION) {
    throw new Error("Godot emitted an incompatible bridge event.");
  }
  switch (value["kind"]) {
    case "ready": {
      if (value["engine"] !== "Godot" || typeof value["engineVersion"] !== "string") {
        throw new Error("Godot emitted a malformed ready event.");
      }
      return {
        kind: "ready",
        protocolVersion: GODOT_BRIDGE_VERSION,
        engine: "Godot",
        engineVersion: boundedString(
          value["engineVersion"],
          GODOT_BRIDGE_LIMITS.maxIdentifierLength,
          "Godot engine version",
          false
        )
      };
    }
    case "metrics": {
      if (!isNonNegativeFinite(value["parseApplyMs"])) {
        throw new Error("Godot emitted malformed bridge timing metrics.");
      }
      return {
        kind: "metrics",
        protocolVersion: GODOT_BRIDGE_VERSION,
        parseApplyMs: value["parseApplyMs"],
        visibleRecords: safeInteger(value["visibleRecords"], 0, Number.MAX_SAFE_INTEGER, "Godot visible records"),
        culledRecords: safeInteger(value["culledRecords"], 0, Number.MAX_SAFE_INTEGER, "Godot culled records"),
        pooledRecords: safeInteger(value["pooledRecords"], 0, Number.MAX_SAFE_INTEGER, "Godot pooled records"),
        activeEffects: safeInteger(value["activeEffects"], 0, Number.MAX_SAFE_INTEGER, "Godot active effects"),
        rejectedMessages: safeInteger(value["rejectedMessages"], 0, Number.MAX_SAFE_INTEGER, "Godot rejected messages"),
        renderFrameCount: optionalSafeInteger(value["renderFrameCount"], 0, Number.MAX_SAFE_INTEGER, "Godot render frames", 0),
        acceptedAuthorityMessages: optionalSafeInteger(value["acceptedAuthorityMessages"], 0, Number.MAX_SAFE_INTEGER, "Godot accepted authority messages", 0),
        lastAuthorityTick: optionalSafeIntegerCursor(value["lastAuthorityTick"], Number.MAX_SAFE_INTEGER, "Godot last authority tick", -1),
        lastEventSequence: optionalSafeIntegerCursor(value["lastEventSequence"], Number.MAX_SAFE_INTEGER, "Godot last event sequence", -1),
        acceptedEventCount: optionalSafeInteger(value["acceptedEventCount"], 0, Number.MAX_SAFE_INTEGER, "Godot accepted events", 0),
        appliedEventCount: optionalSafeInteger(value["appliedEventCount"], 0, Number.MAX_SAFE_INTEGER, "Godot applied events", 0),
        lastRenderBeforeAuthorityTick: optionalSafeIntegerCursor(value["lastRenderBeforeAuthorityTick"], Number.MAX_SAFE_INTEGER, "Godot render before tick", -1),
        lastRenderAfterAuthorityTick: optionalSafeIntegerCursor(value["lastRenderAfterAuthorityTick"], Number.MAX_SAFE_INTEGER, "Godot render after tick", -1),
        lastRenderSampleTimeMs: optionalNonNegativeFiniteCursor(value["lastRenderSampleTimeMs"], "Godot render sample time", 0),
        lastRenderFrameTimeMs: optionalNonNegativeFiniteCursor(value["lastRenderFrameTimeMs"], "Godot render frame time", 0),
        discreteStateApplyCount: optionalSafeInteger(value["discreteStateApplyCount"], 0, Number.MAX_SAFE_INTEGER, "Godot discrete state applies", 0),
        lastDiscreteStateSampleTimeMs: optionalNonNegativeFiniteCursor(value["lastDiscreteStateSampleTimeMs"], "Godot discrete state sample time", 0),
        discreteStateEarlyApplies: optionalSafeInteger(value["discreteStateEarlyApplies"], 0, Number.MAX_SAFE_INTEGER, "Godot discrete state early applies", 0)
      };
    }
    case "resync_request": {
      if (typeof value["runId"] !== "string" || typeof value["reason"] !== "string") {
        throw new Error("Godot emitted malformed resync identity fields.");
      }
      return {
        kind: "resync_request",
        protocolVersion: GODOT_BRIDGE_VERSION,
        expectedSequence: safeInteger(value["expectedSequence"], 1, Number.MAX_SAFE_INTEGER, "Godot expected bridge sequence"),
        receivedSequence: safeInteger(value["receivedSequence"], 1, Number.MAX_SAFE_INTEGER, "Godot received bridge sequence"),
        runId: boundedString(value["runId"], GODOT_BRIDGE_LIMITS.maxRunIdLength, "Godot resync run ID"),
        lastAuthorityTick: safeInteger(value["lastAuthorityTick"], -1, Number.MAX_SAFE_INTEGER, "Godot last authority tick"),
        lastEventSequence: safeInteger(value["lastEventSequence"], -1, Number.MAX_SAFE_INTEGER, "Godot last event sequence"),
        reason: boundedString(
          value["reason"],
          GODOT_BRIDGE_LIMITS.maxIdentifierLength,
          "Godot resync reason",
          false
        )
      };
    }
    case "error": {
      if (typeof value["code"] !== "string" || typeof value["message"] !== "string" || typeof value["fatal"] !== "boolean") {
        throw new Error("Godot emitted a malformed bridge error.");
      }
      return {
        kind: "error",
        protocolVersion: GODOT_BRIDGE_VERSION,
        code: boundedString(value["code"], GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Godot error code", false),
        message: boundedString(value["message"], GODOT_BRIDGE_LIMITS.maxErrorMessageLength, "Godot error message", false),
        fatal: value["fatal"]
      };
    }
    default:
      throw new Error("Godot emitted an unsupported bridge event.");
  }
}

function runtimeManifest(value: unknown): GodotRuntimeManifest {
  if (!isRecord(value)) {
    throw new Error("The Godot runtime manifest is not an object.");
  }
  const files = value["files"];
  const engineConfig = value["engineConfig"];
  if (
    value["schemaVersion"] !== 2 ||
    value["engineVersion"] !== GODOT_ENGINE_VERSION ||
    value["renderer"] !== "gl_compatibility" ||
    value["threads"] !== false ||
    value["bridgeVersion"] !== GODOT_BRIDGE_VERSION ||
    value["audioDriver"] !== "Dummy" ||
    typeof value["sourceCommit"] !== "string" ||
    !/^[0-9a-f]{40}$/u.test(value["sourceCommit"]) ||
    typeof value["artifactRevision"] !== "string" ||
    !/^[0-9a-f]{16}$/u.test(value["artifactRevision"]) ||
    typeof value["basePath"] !== "string" ||
    !/^\/engine\/godot\/4\.7\.1\/[0-9a-f]{16}$/u.test(value["basePath"]) ||
    typeof value["loader"] !== "string" ||
    !/^[a-z0-9_.-]+\.js$/u.test(value["loader"]) ||
    typeof value["executable"] !== "string" ||
    !/^[a-z0-9_.-]+$/u.test(value["executable"]) ||
    typeof value["mainPack"] !== "string" ||
    !/^[a-z0-9_.-]+\.pck$/u.test(value["mainPack"]) ||
    !isRecord(engineConfig) ||
    JSON.stringify(engineConfig["args"]) !== JSON.stringify(["--audio-driver", "Dummy"]) ||
    !Array.isArray(files)
  ) {
    throw new Error("The Godot runtime manifest is incompatible with this client.");
  }
  const checkedFiles = files.map((file): GodotRuntimeFile => {
    const raw = isRecord(file) ? file["raw"] : undefined;
    const gzip = isRecord(file) ? file["gzip"] : undefined;
    const brotli = isRecord(file) ? file["brotli"] : undefined;
    if (
      !isRecord(file) ||
      typeof file["file"] !== "string" ||
      !/^[a-z0-9_.-]+$/u.test(file["file"]) ||
      typeof file["firstPlayable"] !== "boolean" ||
      !isRecord(raw) ||
      !Number.isSafeInteger(raw["bytes"]) ||
      (raw["bytes"] as number) < 0 ||
      typeof raw["sha256"] !== "string" ||
      !/^[0-9a-f]{64}$/u.test(raw["sha256"]) ||
      !isRecord(gzip) ||
      gzip["file"] !== `${file["file"]}.gz` ||
      !Number.isSafeInteger(gzip["bytes"]) ||
      (gzip["bytes"] as number) < 0 ||
      typeof gzip["sha256"] !== "string" ||
      !/^[0-9a-f]{64}$/u.test(gzip["sha256"]) ||
      !isRecord(brotli) ||
      brotli["file"] !== `${file["file"]}.br` ||
      !Number.isSafeInteger(brotli["bytes"]) ||
      (brotli["bytes"] as number) < 0 ||
      typeof brotli["sha256"] !== "string" ||
      !/^[0-9a-f]{64}$/u.test(brotli["sha256"])
    ) {
      throw new Error("The Godot runtime manifest contains an invalid file record.");
    }
    return {
      file: file["file"],
      bytes: raw["bytes"] as number,
      sha256: raw["sha256"],
      gzipBytes: gzip["bytes"] as number,
      brotliBytes: brotli["bytes"] as number,
      firstPlayable: file["firstPlayable"]
    };
  });
  const emitted = new Set(checkedFiles.map((file) => file.file));
  if (!emitted.has(value["loader"]) || !emitted.has(value["mainPack"]) || !emitted.has(`${value["executable"]}.wasm`)) {
    throw new Error("The Godot runtime manifest is missing a required startup file.");
  }
  return {
    schemaVersion: 2,
    engineVersion: GODOT_ENGINE_VERSION,
    renderer: "gl_compatibility",
    threads: false,
    bridgeVersion: GODOT_BRIDGE_VERSION,
    sourceCommit: value["sourceCommit"],
    artifactRevision: value["artifactRevision"],
    basePath: value["basePath"],
    loader: value["loader"],
    executable: value["executable"],
    mainPack: value["mainPack"],
    audioDriver: "Dummy",
    engineConfig,
    files: checkedFiles
  };
}

async function fetchManifest(signal: AbortSignal): Promise<GodotRuntimeManifest> {
  const response = await fetch(GODOT_MANIFEST_URL, {
    cache: "no-store",
    credentials: "same-origin",
    signal
  });
  if (!response.ok) {
    throw new Error(`Godot runtime manifest request failed (${response.status}).`);
  }
  return runtimeManifest(await response.json() as unknown);
}

const loaderPromises = new Map<string, Promise<GodotEngineConstructor>>();

function loadGodotLoader(url: string): Promise<GodotEngineConstructor> {
  const existing = window.Engine;
  if (existing !== undefined) {
    return Promise.resolve(existing);
  }
  const pending = loaderPromises.get(url);
  if (pending !== undefined) {
    return pending;
  }
  const promise = new Promise<GodotEngineConstructor>((resolvePromise, reject) => {
    const script = document.createElement("script");
    script.src = url;
    script.async = true;
    script.dataset["plantboyGodotLoader"] = url;
    script.addEventListener("load", () => {
      const constructor = window.Engine;
      if (constructor === undefined) {
        reject(new Error("Godot loader completed without exposing Engine."));
        return;
      }
      resolvePromise(constructor);
    }, { once: true });
    script.addEventListener("error", () => reject(new Error("Godot loader script failed to load.")), { once: true });
    document.head.append(script);
  });
  loaderPromises.set(url, promise);
  void promise.catch(() => loaderPromises.delete(url));
  return promise;
}

function withTimeout<T>(promise: Promise<T>, message: string): Promise<T> {
  return new Promise<T>((resolvePromise, reject) => {
    const timeout = window.setTimeout(() => reject(new Error(message)), MOUNT_TIMEOUT_MS);
    promise.then(
      (value) => {
        window.clearTimeout(timeout);
        resolvePromise(value);
      },
      (error: unknown) => {
        window.clearTimeout(timeout);
        reject(error);
      }
    );
  });
}

function resourceFor(entity: PresentationEntity): string {
  const frame = String(entity.frame ?? "").toLowerCase();
  const state = (entity.stateToken ?? "").toLowerCase();
  switch (entity.kind) {
    case "ground": return "tile_meadow_ground_1";
    case "plot": return "tile_uni_tilled_dry";
    case "actor": return "char_plantboy";
    case "device":
    case "structure": return "dev_well";
    case "plant":
      if (frame.includes("husk") || state.includes("husk") || state.includes("dead")) return "plant_sproutling_husk";
      if (frame.includes("wilt") || state.includes("wilt")) return "plant_sproutling_wilt";
      if (frame.includes("mature") || frame.includes("_s4") || state.includes("mature")) return "plant_sproutling_s4";
      return "plant_sproutling_s1";
    case "hazard": return "procedural_warning";
    case "vfx": return "procedural_vfx";
    case "pickup": return "procedural_pickup";
    case "indicator": return "procedural_indicator";
  }
  throw new Error(`Unsupported presentation entity kind: ${String(entity.kind)}`);
}

function presentationRecord(entity: PresentationEntity): GodotBridgeRecord {
  if (typeof entity.id === "number") {
    safeInteger(entity.id, 0, Number.MAX_SAFE_INTEGER, "Presentation entity ID");
  }
  const entityId = boundedString(
    String(entity.id),
    GODOT_BRIDGE_LIMITS.maxIdentifierLength,
    "Presentation entity ID",
    false
  );
  const id = boundedString(
    `${entity.kind}:${entityId}`,
    GODOT_BRIDGE_LIMITS.maxIdentifierLength,
    "Presentation record ID",
    false
  );
  const footprint = entity.footprint === undefined ? undefined : {
    width: bounded(entity.footprint.width, 0, 1_024, "Presentation footprint width"),
    height: bounded(entity.footprint.height, 0, 1_024, "Presentation footprint height")
  };
  return {
    id,
    kind: entity.kind,
    resourceId: boundedString(resourceFor(entity), GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Presentation resource ID", false),
    position: {
      x: finite(entity.anchor.x, "Presentation x"),
      y: finite(entity.anchor.y, "Presentation y"),
      elevation: finite(entity.anchor.elevation ?? 0, "Presentation elevation")
    },
    visible: entity.visible !== false,
    opacity: bounded(entity.opacity ?? 1, 0, 1, "Presentation opacity"),
    stateToken: boundedString(entity.stateToken ?? "", GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Presentation state token"),
    frameId: boundedString(entity.frame ?? "", GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Presentation frame ID"),
    animation: boundedString(entity.animation ?? "", GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Presentation animation"),
    facing: boundedString(entity.facing ?? "", GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Presentation facing"),
    paletteSwap: boundedString(entity.paletteSwap ?? "", GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Presentation palette swap"),
    layer: safeInteger(Number(entity.layer), -1_000_000, 1_000_000, "Presentation layer"),
    ...(footprint === undefined ? {} : { footprint })
  };
}

function bridgePosition(position: { readonly x: number; readonly y: number; readonly elevation?: number }): GodotBridgePosition {
  return {
    x: finite(position.x, "Presentation x"),
    y: finite(position.y, "Presentation y"),
    elevation: finite(position.elevation ?? 0, "Presentation elevation")
  };
}

function orderedEvents(
  events: readonly RecentRunEventReadModel[] | undefined,
  afterSequence: number
): readonly GodotBridgeEvent[] {
  if ((events?.length ?? 0) > GODOT_BRIDGE_LIMITS.maxEvents) {
    throw new RangeError(`Godot presentation event window exceeded (${events?.length ?? 0}/${GODOT_BRIDGE_LIMITS.maxEvents}).`);
  }
  const normalized = (events ?? []).map((event): GodotBridgeEvent => ({
    sequence: safeInteger(Number(event.sequence), 0, Number.MAX_SAFE_INTEGER, "Presentation event sequence"),
    tick: safeInteger(Number(event.tick), 0, Number.MAX_SAFE_INTEGER, "Presentation event tick"),
    kind: boundedString(event.kind, GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Presentation event kind", false),
    ...(event.detail === undefined ? {} : {
      detail: boundedString(event.detail, GODOT_BRIDGE_LIMITS.maxEventDetailLength, "Presentation event detail")
    }),
    ...(event.contentId === undefined ? {} : {
      contentId: boundedString(event.contentId, GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Presentation event content ID")
    }),
    ...(event.amount === undefined ? {} : {
      amount: boundedString(event.amount, GODOT_BRIDGE_LIMITS.maxIdentifierLength, "Presentation event amount")
    }),
    ...(event.playerId === undefined ? {} : {
      playerId: safeInteger(Number(event.playerId), 0, Number.MAX_SAFE_INTEGER, "Presentation event player ID")
    }),
    ...(event.tile === undefined ? {} : {
      tile: {
        x: safeInteger(event.tile.x, -1_000_000, 1_000_000, "Presentation event tile x"),
        y: safeInteger(event.tile.y, -1_000_000, 1_000_000, "Presentation event tile y")
      }
    })
  }));
  const next = normalized
    .filter((event) => event.sequence > afterSequence)
    .slice()
    .sort((left, right) => left.sequence - right.sequence);
  let cursor = afterSequence;
  for (const event of next) {
    if (!Number.isSafeInteger(event.sequence) || event.sequence <= cursor) {
      throw new Error("Presentation events are not strictly ordered.");
    }
    cursor = event.sequence;
  }
  if (next.length > GODOT_BRIDGE_LIMITS.maxEvents) {
    throw new RangeError(`Godot presentation event cap exceeded (${next.length}/${GODOT_BRIDGE_LIMITS.maxEvents}).`);
  }
  return next;
}

function recordsEqual(left: GodotBridgeRecord, right: GodotBridgeRecord): boolean {
  return (
    left.id === right.id &&
    left.kind === right.kind &&
    left.resourceId === right.resourceId &&
    left.position.x === right.position.x &&
    left.position.y === right.position.y &&
    left.position.elevation === right.position.elevation &&
    left.visible === right.visible &&
    left.opacity === right.opacity &&
    left.stateToken === right.stateToken &&
    left.frameId === right.frameId &&
    left.animation === right.animation &&
    left.facing === right.facing &&
    left.paletteSwap === right.paletteSwap &&
    left.layer === right.layer &&
    left.footprint?.width === right.footprint?.width &&
    left.footprint?.height === right.footprint?.height
  );
}

function sameTile(left: TileCoordinate | undefined, right: TileCoordinate | undefined): boolean {
  return left?.x === right?.x && left?.y === right?.y;
}

function compareIdentifier(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

export class GodotScenePort implements BrowserScenePort {
  readonly #options: ScenePortOptions;
  readonly #buffer: PresentationBuffer;
  readonly #abortController = new AbortController();
  readonly #metrics: GodotBridgeMetrics = {
    callCount: 0,
    fullSnapshots: 0,
    deltas: 0,
    controlMessages: 0,
    creates: 0,
    updates: 0,
    removes: 0,
    encodedBytes: 0,
    encodeMs: 0,
    crossMs: 0,
    droppedSamples: 0,
    resyncs: 0,
    rejectedMessages: 0,
    displayFrameBridgeCalls: 0,
    godotParseApplyMs: 0,
    presentedRecords: 0,
    visibleRecords: 0,
    culledRecords: 0,
    pooledRecords: 0,
    activeEffects: 0,
    engineRenderFrameCount: 0,
    engineAcceptedAuthorityMessages: 0,
    engineLastAuthorityTick: -1,
    engineLastEventSequence: -1,
    engineAcceptedEventCount: 0,
    engineAppliedEventCount: 0,
    engineLastRenderBeforeTick: -1,
    engineLastRenderAfterTick: -1,
    engineLastRenderSampleTimeMs: 0,
    engineLastRenderFrameTimeMs: 0,
    engineDiscreteStateApplyCount: 0,
    engineLastDiscreteStateSampleTimeMs: -1,
    engineDiscreteStateEarlyApplies: 0
  };
  #host: HTMLElement | undefined;
  #canvas: HTMLCanvasElement | undefined;
  #engine: GodotEngineInstance | undefined;
  #inbound: GodotInboundCallback | undefined;
  #readyResolve: (() => void) | undefined;
  #readyReject: ((error: Error) => void) | undefined;
  #mounted = false;
  #destroyed = false;
  #suspended = false;
  #crossing = false;
  #runtimeFailed = false;
  #sequence = 0;
  #lastAuthorityTick = -1;
  #lastEventSequence = -1;
  #activeRunId = "";
  #lastCameraMs = 0;
  #displayFrames = 0;
  #pendingResync = false;
  #resyncGeneration = 0;
  #resyncScheduled = false;
  #resyncRunId = "";
  #resyncEventSequence = -1;
  #receiverRejectedMessages = 0;
  #authoritySamplesReceived = 0;
  #baselineRecords = new Map<string, GodotBridgeRecord>();
  #latestModel: PresentationReadModel | undefined;
  #latestReceivedAtMs = 0;
  #callTimesMs: number[] = [];
  #viewport: ViewportSize = { width: 1, height: 1 };
  #dpr = 1;
  #hoverTile: TileCoordinate | undefined;
  #manifest: GodotRuntimeManifest | undefined;

  constructor(options: ScenePortOptions) {
    this.#options = options;
    this.#buffer = new PresentationBuffer(options.presentationDelayMs, 4);
  }

  async mount(host: HTMLElement): Promise<SceneMountResult> {
    if (this.#destroyed) {
      return { status: "cancelled" };
    }
    if (this.#mounted) {
      return { status: "ready", backend: "godot" };
    }
    this.#host = host;
    const canvas = document.createElement("canvas");
    // Godot exposes the configured canvas back to Emscripten as a CSS id selector. An empty id
    // becomes the invalid selector "#" once the runtime installs its display event targets.
    canvas.id = "plantboy-godot-canvas";
    canvas.className = "plantboy-canvas plantboy-canvas--godot";
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", "Plantboy garden view, experimental Godot renderer");
    canvas.tabIndex = -1;
    host.replaceChildren(canvas);
    this.#canvas = canvas;

    const ready = new Promise<void>((resolvePromise, reject) => {
      this.#readyResolve = resolvePromise;
      this.#readyReject = reject;
    });
    const bridge: GodotHostBridge = Object.freeze({
      protocolVersion: GODOT_BRIDGE_VERSION,
      register: (version: string, callback: unknown): boolean => {
        if (this.#destroyed || version !== GODOT_BRIDGE_VERSION || typeof callback !== "function") {
          return false;
        }
        this.#inbound = callback as GodotInboundCallback;
        return true;
      },
      emit: (encoded: unknown): void => this.#receiveFromGodot(encoded),
      unregister: (version: string): void => {
        if (version === GODOT_BRIDGE_VERSION) {
          this.#inbound = undefined;
        }
      }
    });
    window.PlantboyGodotBridge = bridge;

    try {
      const manifest = await withTimeout(fetchManifest(this.#abortController.signal), "Godot runtime manifest timed out.");
      if (this.#destroyed) return { status: "cancelled" };
      this.#manifest = manifest;
      const Engine = await withTimeout(
        loadGodotLoader(`${manifest.basePath}/${manifest.loader}`),
        "Godot loader timed out."
      );
      const missing = Engine.getMissingFeatures({ threads: false });
      if (missing.length > 0) {
        throw new Error(`Required Godot browser features are unavailable: ${missing.join(", ")}.`);
      }
      const fileSizes = Object.fromEntries(
        manifest.files.map((file) => [`${manifest.basePath}/${file.file}`, file.bytes])
      );
      const engine = new Engine({
        ...manifest.engineConfig,
        executable: `${manifest.basePath}/${manifest.executable}`,
        mainPack: `${manifest.basePath}/${manifest.mainPack}`,
        fileSizes,
        focusCanvas: false
      });
      this.#engine = engine;
      await withTimeout(Promise.all([
        engine.startGame({ canvas }),
        ready
      ]).then(() => undefined), "Godot did not become ready before the mount deadline.");
      if (this.#destroyed) return { status: "cancelled" };
      this.#mounted = true;
      return { status: "ready", backend: "godot" };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Godot failed to mount.";
      this.destroy();
      return { status: "blocked", backend: "godot", reason: "godot-mount-failed", message };
    }
  }

  accept(model: PresentationReadModel, receivedAtMs: number): void {
    if (this.#destroyed || this.#runtimeFailed) return;
    this.#authoritySamplesReceived += 1;
    try {
      const sampleTimeMs = bounded(receivedAtMs, 0, Number.MAX_SAFE_INTEGER, "Authority sample time");
      this.#latestModel = model;
      this.#latestReceivedAtMs = sampleTimeMs;
      this.#buffer.push({ readModel: model, receivedAtMs: sampleTimeMs });
      if (this.#mounted && !this.#suspended) {
        this.#followCameraAtAuthorityCadence(sampleTimeMs);
      }
      if (!this.#mounted || this.#suspended || this.#inbound === undefined) return;

      const runId = this.#runId(model);
      const authorityTick = this.#authorityTick(model);
      if (this.#lastAuthorityTick < 0 || runId !== this.#activeRunId) {
        this.#sendSnapshot(this.#lastAuthorityTick < 0 ? "initial" : "run_changed", -1);
        return;
      }
      if (authorityTick < this.#lastAuthorityTick) {
        throw new Error(`Godot authority tick regressed (${authorityTick}/${this.#lastAuthorityTick}).`);
      }
      if (authorityTick === this.#lastAuthorityTick) {
        this.#metrics.droppedSamples += 1;
        return;
      }
      this.#sendDelta(model, sampleTimeMs);
    } catch (error) {
      this.#rejectProducer(error instanceof Error ? error.message : "Godot authority bridge failed.");
    }
  }

  present(_displayTimeMs: number): void {
    if (!this.#mounted || this.#destroyed || this.#suspended || this.#runtimeFailed) return;
    // The Godot engine owns eligible per-render interpolation from the authority-cadence samples
    // it accepts. A browser display frame performs no presentation-buffer sampling, no camera
    // advancement, no record JSON stringification, no synchronous Godot crossing, and no scene
    // apply — this method is bookkeeping only.
    const bridgeCallsBefore = this.#metrics.callCount;
    this.#displayFrames += 1;
    this.#metrics.displayFrameBridgeCalls += this.#metrics.callCount - bridgeCallsBefore;
    if (this.#displayFrames % 60 === 0) this.#emitDiagnostics();
  }

  /** Advances the shell-owned camera toward the delayed local actor once per accepted authority
   *  sample, never on display frames. The engine receives these authority-cadence camera states
   *  and owns the per-render interpolation between them. */
  #followCameraAtAuthorityCadence(receivedAtMs: number): void {
    const sample = this.#buffer.sample(receivedAtMs);
    if (sample === undefined) return;
    const deltaSeconds = this.#lastCameraMs === 0 ? 0 : (receivedAtMs - this.#lastCameraMs) / 1000;
    this.#lastCameraMs = receivedAtMs;
    this.#options.camera.setBounds(sample.readModel.worldBounds);
    const localActor = sample.readModel.localPlayerId === undefined
      ? undefined
      : sample.readModel.entities.find((entity) =>
        entity.kind === "actor" &&
        (String(entity.id) === String(sample.readModel.localPlayerId) || String(entity.id) === `actor-${String(sample.readModel.localPlayerId)}`)
      );
    if (localActor !== undefined) {
      this.#options.camera.update({ position: localActor.anchor }, deltaSeconds);
    }
  }

  screenToTile(clientX: number, clientY: number): TileCoordinate {
    const rect = this.#canvas?.getBoundingClientRect() ?? this.#host?.getBoundingClientRect();
    const screen = {
      x: clientX - (rect?.left ?? 0),
      y: clientY - (rect?.top ?? 0)
    };
    const world = cameraScreenToWorld(screen, this.#options.camera.state, this.#viewport, 0);
    return snapToTile(projectWorld(world), 0);
  }

  setHoverTile(tile: TileCoordinate | undefined): void {
    if (sameTile(this.#hoverTile, tile)) return;
    try {
      const hoverTile = tile === undefined ? null : bridgePosition(tile);
      this.#hoverTile = tile;
      if (this.#mounted && !this.#suspended && !this.#runtimeFailed) {
        this.#sendControl({
          kind: "targeting",
          protocolVersion: GODOT_BRIDGE_VERSION,
          sequence: this.#sequence + 1,
          hoverTile
        });
      }
    } catch (error) {
      this.#rejectProducer(error instanceof Error ? error.message : "Godot targeting control failed.");
    }
  }

  resize(widthCssPx: number, heightCssPx: number, dprCap: 2): void {
    if (this.#destroyed || this.#runtimeFailed) return;
    try {
      this.#viewport = {
        width: bounded(
          Math.max(1, finite(widthCssPx, "Viewport width")),
          1,
          GODOT_BRIDGE_LIMITS.maxViewportDimension,
          "Viewport width"
        ),
        height: bounded(
          Math.max(1, finite(heightCssPx, "Viewport height")),
          1,
          GODOT_BRIDGE_LIMITS.maxViewportDimension,
          "Viewport height"
        )
      };
      const devicePixelRatio = finite(globalThis.devicePixelRatio ?? 1, "Viewport DPR");
      this.#dpr = bounded(Math.min(dprCap, Math.max(1, devicePixelRatio)), 1, dprCap, "Viewport DPR");
      if (this.#canvas !== undefined) {
        this.#canvas.style.width = `${this.#viewport.width}px`;
        this.#canvas.style.height = `${this.#viewport.height}px`;
      }
      this.#sendControl({
        kind: "resize",
        protocolVersion: GODOT_BRIDGE_VERSION,
        sequence: this.#sequence + 1,
        ...this.#viewport,
        dpr: this.#dpr
      });
    } catch (error) {
      this.#rejectProducer(error instanceof Error ? error.message : "Godot resize control failed.");
    }
  }

  suspend(): void {
    if (this.#suspended || this.#destroyed) return;
    this.#suspended = true;
    this.#sendControl({
      kind: "lifecycle",
      protocolVersion: GODOT_BRIDGE_VERSION,
      sequence: this.#sequence + 1,
      state: "suspended"
    });
  }

  resume(): void {
    if (!this.#suspended || this.#destroyed) return;
    this.#suspended = false;
    this.#lastCameraMs = performance.now();
    this.#sendControl({
      kind: "lifecycle",
      protocolVersion: GODOT_BRIDGE_VERSION,
      sequence: this.#sequence + 1,
      state: "resumed"
    });
    if (this.#latestModel !== undefined && !this.#runtimeFailed) {
      try {
        this.#sendSnapshot("resumed", this.#lastEventSequence);
      } catch (error) {
        this.#rejectProducer(error instanceof Error ? error.message : "Godot resume snapshot failed.");
      }
    }
  }

  destroy(): void {
    if (this.#destroyed) return;
    this.#sendControl({
      kind: "lifecycle",
      protocolVersion: GODOT_BRIDGE_VERSION,
      sequence: this.#sequence + 1,
      state: "destroyed"
    });
    this.#destroyed = true;
    this.#abortController.abort();
    this.#inbound = undefined;
    this.#readyResolve?.();
    this.#readyResolve = undefined;
    this.#readyReject = undefined;
    if (window.PlantboyGodotBridge?.protocolVersion === GODOT_BRIDGE_VERSION) {
      delete window.PlantboyGodotBridge;
    }
    void this.#engine?.requestQuit?.();
    this.#engine = undefined;
    this.#canvas?.remove();
    this.#canvas = undefined;
    this.#host = undefined;
  }

  #runId(model: PresentationReadModel): string {
    return boundedString(model.runId ?? "", GODOT_BRIDGE_LIMITS.maxRunIdLength, "Godot run ID");
  }

  #authorityTick(model: PresentationReadModel): number {
    return safeInteger(Number(model.tick), 0, Number.MAX_SAFE_INTEGER, "Authority tick");
  }

  #recordsForModel(model: PresentationReadModel): Map<string, GodotBridgeRecord> {
    if (model.entities.length > GODOT_BRIDGE_LIMITS.maxRecords) {
      throw new RangeError(`Godot presentation entity cap exceeded (${model.entities.length}/${GODOT_BRIDGE_LIMITS.maxRecords}).`);
    }
    const records = new Map<string, GodotBridgeRecord>();
    for (const entity of model.entities) {
      const record = presentationRecord(entity);
      if (record.id.length === 0 || record.id.length > GODOT_BRIDGE_LIMITS.maxIdentifierLength || records.has(record.id)) {
        throw new Error("Godot presentation records contain an invalid or duplicate stable ID.");
      }
      records.set(record.id, record);
    }
    return records;
  }

  #targetingFor(model: PresentationReadModel): GodotBridgeTargeting {
    if (model.urgentTargets.length > GODOT_BRIDGE_LIMITS.maxUrgentTargets) {
      throw new RangeError(`Godot urgent-target cap exceeded (${model.urgentTargets.length}/${GODOT_BRIDGE_LIMITS.maxUrgentTargets}).`);
    }
    const focus = model.focusedPlot;
    return {
      focus: focus === undefined ? null : {
        target: bridgePosition(focus.target),
        verb: boundedString(
          focus.contextualVerb,
          GODOT_BRIDGE_LIMITS.maxFocusVerbLength,
          "Godot focus verb"
        ),
        reachable: focus.reachable,
        channelProgress: bounded(focus.channel?.progress ?? 0, 0, 1, "Focus channel progress")
      },
      hoverTile: this.#hoverTile === undefined ? null : bridgePosition(this.#hoverTile),
      urgentTargets: model.urgentTargets.map(bridgePosition)
    };
  }

  #authorityFields(
    model: PresentationReadModel,
    sampleTimeMs: number,
    events: readonly GodotBridgeEvent[]
  ): GodotBridgeAuthorityFields {
    const camera = this.#options.camera.state;
    const bridgeCamera: GodotBridgeCamera = {
      x: finite(camera.position.x, "Camera x"),
      y: finite(camera.position.y, "Camera y"),
      elevation: finite(camera.position.elevation ?? 0, "Camera elevation"),
      zoom: bounded(camera.zoom, 2, 4, "Camera zoom")
    };
    const viewport: GodotBridgeViewport = {
      width: bounded(this.#viewport.width, 1, GODOT_BRIDGE_LIMITS.maxViewportDimension, "Viewport width"),
      height: bounded(this.#viewport.height, 1, GODOT_BRIDGE_LIMITS.maxViewportDimension, "Viewport height"),
      dpr: bounded(this.#dpr, 1, 2, "Viewport DPR")
    };
    return {
      runId: this.#runId(model),
      authorityTick: this.#authorityTick(model),
      readModelSchemaRevision: safeInteger(model.schemaRevision, 1, Number.MAX_SAFE_INTEGER, "Read-model schema revision"),
      sampleTimeMs: bounded(sampleTimeMs, 0, Number.MAX_SAFE_INTEGER, "Authority sample time"),
      presentationDelayMs: bounded(
        this.#options.presentationDelayMs,
        0,
        GODOT_BRIDGE_LIMITS.maxPresentationDelayMs,
        "Presentation delay"
      ),
      camera: bridgeCamera,
      viewport,
      targeting: this.#targetingFor(model),
      reducedMotion: this.#options.reducedMotion === true,
      events
    };
  }

  #sendSnapshot(reason: GodotBridgeSnapshotReason, eventCursor: number): void {
    const model = this.#latestModel;
    if (model === undefined || this.#destroyed || this.#suspended) return;
    const records = this.#recordsForModel(model);
    const runId = this.#runId(model);
    const runChanged = runId !== this.#activeRunId;
    const events = orderedEvents(model.recentEvents, runChanged ? -1 : eventCursor);
    const pendingResyncBeforeCross = this.#pendingResync;
    const resyncGenerationBeforeCross = this.#resyncGeneration;
    const message: GodotBridgeSnapshotMessage = {
      kind: "snapshot",
      protocolVersion: GODOT_BRIDGE_VERSION,
      sequence: this.#sequence + 1,
      reason,
      ...this.#authorityFields(model, this.#latestReceivedAtMs, events),
      records: [...records.values()].sort((left, right) => compareIdentifier(left.id, right.id))
    };
    if (!this.#crossMessage(message, GODOT_BRIDGE_LIMITS.maxEncodedBytes)) return;
    this.#baselineRecords = records;
    this.#activeRunId = runId;
    this.#lastAuthorityTick = message.authorityTick;
    this.#lastEventSequence = events.at(-1)?.sequence ?? (runChanged ? -1 : Math.max(this.#lastEventSequence, eventCursor));
    this.#metrics.fullSnapshots += 1;
    this.#metrics.presentedRecords = records.size;
    if (pendingResyncBeforeCross && this.#resyncGeneration === resyncGenerationBeforeCross) {
      this.#pendingResync = false;
    }
  }

  #sendDelta(model: PresentationReadModel, sampleTimeMs: number): void {
    const nextRecords = this.#recordsForModel(model);
    const creates: GodotBridgeRecord[] = [];
    const updates: GodotBridgeRecord[] = [];
    const removes: string[] = [];
    for (const [id, record] of nextRecords) {
      const previous = this.#baselineRecords.get(id);
      if (previous === undefined) creates.push(record);
      else if (!recordsEqual(previous, record)) updates.push(record);
    }
    for (const id of this.#baselineRecords.keys()) {
      if (!nextRecords.has(id)) removes.push(id);
    }
    creates.sort((left, right) => compareIdentifier(left.id, right.id));
    updates.sort((left, right) => compareIdentifier(left.id, right.id));
    removes.sort(compareIdentifier);
    const changeCount = creates.length + updates.length + removes.length;
    if (changeCount > GODOT_BRIDGE_LIMITS.maxDeltaChanges) {
      throw new RangeError(`Godot presentation delta cap exceeded (${changeCount}/${GODOT_BRIDGE_LIMITS.maxDeltaChanges}).`);
    }
    const events = orderedEvents(model.recentEvents, this.#lastEventSequence);
    const message: GodotBridgeDeltaMessage = {
      kind: "delta",
      protocolVersion: GODOT_BRIDGE_VERSION,
      sequence: this.#sequence + 1,
      baseAuthorityTick: this.#lastAuthorityTick,
      ...this.#authorityFields(model, sampleTimeMs, events),
      creates,
      updates,
      removes
    };
    if (!this.#crossMessage(message, GODOT_BRIDGE_LIMITS.maxEncodedBytes)) return;
    this.#baselineRecords = nextRecords;
    this.#lastAuthorityTick = message.authorityTick;
    const lastEvent = events.at(-1);
    if (lastEvent !== undefined) this.#lastEventSequence = lastEvent.sequence;
    this.#metrics.deltas += 1;
    this.#metrics.creates += creates.length;
    this.#metrics.updates += updates.length;
    this.#metrics.removes += removes.length;
    this.#metrics.presentedRecords = nextRecords.size;
  }

  #sendControl(message: GodotBridgeControlMessage): void {
    const inbound = this.#inbound;
    if (inbound === undefined || this.#destroyed || this.#runtimeFailed || !this.#mounted) return;
    if (this.#crossMessage(message, GODOT_BRIDGE_LIMITS.maxControlBytes)) {
      this.#metrics.controlMessages += 1;
    }
  }

  #crossMessage(message: GodotBridgeOutboundMessage, maxBytes: number): boolean {
    const inbound = this.#inbound;
    if (inbound === undefined || this.#destroyed) return false;
    let enteredCrossing = false;
    try {
      safeInteger(message.sequence, 1, Number.MAX_SAFE_INTEGER, "Godot bridge sequence");
      if (message.sequence !== this.#sequence + 1) {
        throw new Error("Godot bridge producer sequence is not contiguous.");
      }
      const nowMs = performance.now();
      this.#callTimesMs = this.#callTimesMs.filter((timeMs) => nowMs - timeMs < 1_000);
      if (this.#callTimesMs.length >= GODOT_BRIDGE_LIMITS.maxCallsPerSecond) {
        throw new RangeError("Godot bridge call-rate cap exceeded.");
      }
      if (this.#crossing) {
        throw new Error("Godot bridge attempted a re-entrant synchronous crossing.");
      }
      const encodeStarted = performance.now();
      const encoded = JSON.stringify(message);
      const encodedBytes = encodedByteLength(encoded);
      this.#metrics.encodeMs += performance.now() - encodeStarted;
      if (encodedBytes > maxBytes) {
        throw new RangeError(`Godot ${message.kind} message cap exceeded (${encodedBytes}/${maxBytes} bytes).`);
      }
      this.#crossing = true;
      enteredCrossing = true;
      const crossStarted = performance.now();
      try {
        inbound(encoded);
      } finally {
        this.#metrics.crossMs += performance.now() - crossStarted;
      }
      this.#metrics.callCount += 1;
      this.#metrics.encodedBytes += encodedBytes;
      this.#sequence = message.sequence;
      this.#callTimesMs.push(nowMs);
      return true;
    } catch (error) {
      this.#rejectProducer(error instanceof Error ? error.message : "Godot bridge crossing failed.");
      return false;
    } finally {
      if (enteredCrossing) this.#crossing = false;
    }
  }

  diagnostics(): BrowserSceneDiagnostics {
    const authorityCalls = this.#metrics.fullSnapshots + this.#metrics.deltas;
    const firstPlayable = this.#manifest?.files.filter((file) => file.firstPlayable);
    const artifact = this.#manifest === undefined || firstPlayable === undefined
      ? {}
      : {
          bridgeProtocolVersion: this.#manifest.bridgeVersion,
          engineArtifactRevision: this.#manifest.artifactRevision,
          engineArtifactSourceCommit: this.#manifest.sourceCommit,
          engineArtifactRawBytes: firstPlayable.reduce((sum, file) => sum + file.bytes, 0),
          engineArtifactGzipBytes: firstPlayable.reduce((sum, file) => sum + file.gzipBytes, 0),
          engineArtifactBrotliBytes: firstPlayable.reduce((sum, file) => sum + file.brotliBytes, 0)
        };
    return {
      backend: "godot",
      displayFrameCalls: this.#displayFrames,
      authoritySamplesReceived: this.#authoritySamplesReceived,
      presentationCalls: authorityCalls,
      presentedRecords: this.#metrics.presentedRecords,
      visibleRecords: this.#metrics.visibleRecords,
      culledRecords: this.#metrics.culledRecords,
      pooledRecords: this.#metrics.pooledRecords,
      droppedSamples: this.#metrics.droppedSamples,
      serializedBytes: this.#metrics.encodedBytes,
      bridgeEncodeMs: this.#metrics.encodeMs,
      bridgeCrossMs: this.#metrics.crossMs,
      engineParseApplyMs: this.#metrics.godotParseApplyMs,
      activeEffects: this.#metrics.activeEffects,
      bridgeCalls: this.#metrics.callCount,
      bridgeFullSnapshots: this.#metrics.fullSnapshots,
      bridgeDeltas: this.#metrics.deltas,
      bridgeControlMessages: this.#metrics.controlMessages,
      bridgeCreates: this.#metrics.creates,
      bridgeUpdates: this.#metrics.updates,
      bridgeRemoves: this.#metrics.removes,
      bridgeEncodedBytes: this.#metrics.encodedBytes,
      bridgeResyncs: this.#metrics.resyncs,
      bridgeRejectedMessages: this.#metrics.rejectedMessages + this.#receiverRejectedMessages,
      bridgeDisplayFrameCalls: this.#metrics.displayFrameBridgeCalls,
      bridgeLastSequence: this.#sequence,
      bridgeLastAuthorityTick: this.#lastAuthorityTick,
      bridgeLastEventSequence: this.#lastEventSequence,
      engineRenderFrameCount: this.#metrics.engineRenderFrameCount,
      engineAcceptedAuthorityMessages: this.#metrics.engineAcceptedAuthorityMessages,
      engineLastAuthorityTick: this.#metrics.engineLastAuthorityTick,
      engineLastEventSequence: this.#metrics.engineLastEventSequence,
      engineAcceptedEventCount: this.#metrics.engineAcceptedEventCount,
      engineAppliedEventCount: this.#metrics.engineAppliedEventCount,
      engineLastRenderBeforeTick: this.#metrics.engineLastRenderBeforeTick,
      engineLastRenderAfterTick: this.#metrics.engineLastRenderAfterTick,
      engineLastRenderSampleTimeMs: this.#metrics.engineLastRenderSampleTimeMs,
      engineLastRenderFrameTimeMs: this.#metrics.engineLastRenderFrameTimeMs,
      engineDiscreteStateApplyCount: this.#metrics.engineDiscreteStateApplyCount,
      engineLastDiscreteStateSampleTimeMs: this.#metrics.engineLastDiscreteStateSampleTimeMs,
      engineDiscreteStateEarlyApplies: this.#metrics.engineDiscreteStateEarlyApplies,
      ...artifact
    };
  }

  #emitDiagnostics(): void {
    const diagnostics = this.diagnostics();
    this.#options.onDiagnostics?.(diagnostics);
  }

  #receiveFromGodot(encoded: unknown): void {
    if (this.#destroyed) return;
    if (typeof encoded !== "string" || encodedByteLength(encoded) > GODOT_BRIDGE_LIMITS.maxControlBytes) {
      this.#rejectInbound("Godot emitted an invalid or oversized bridge event.");
      return;
    }
    let message: GodotBridgeInboundMessage;
    try {
      message = inboundMessage(JSON.parse(encoded) as unknown);
    } catch (error) {
      this.#rejectInbound(error instanceof Error ? error.message : "Godot emitted invalid bridge JSON.");
      return;
    }
    if (message.kind === "ready") {
      this.#readyResolve?.();
      this.#readyResolve = undefined;
      this.#readyReject = undefined;
      return;
    }
    if (message.kind === "metrics") {
      this.#metrics.godotParseApplyMs = message.parseApplyMs;
      this.#metrics.visibleRecords = message.visibleRecords;
      this.#metrics.culledRecords = message.culledRecords;
      this.#metrics.pooledRecords = message.pooledRecords;
      this.#metrics.activeEffects = message.activeEffects;
      this.#receiverRejectedMessages = message.rejectedMessages;
      this.#metrics.engineRenderFrameCount = message.renderFrameCount ?? 0;
      this.#metrics.engineAcceptedAuthorityMessages = message.acceptedAuthorityMessages ?? 0;
      this.#metrics.engineLastAuthorityTick = message.lastAuthorityTick ?? -1;
      this.#metrics.engineLastEventSequence = message.lastEventSequence ?? -1;
      this.#metrics.engineAcceptedEventCount = message.acceptedEventCount ?? 0;
      this.#metrics.engineAppliedEventCount = message.appliedEventCount ?? 0;
      this.#metrics.engineLastRenderBeforeTick = message.lastRenderBeforeAuthorityTick ?? -1;
      this.#metrics.engineLastRenderAfterTick = message.lastRenderAfterAuthorityTick ?? -1;
      this.#metrics.engineLastRenderSampleTimeMs = message.lastRenderSampleTimeMs ?? 0;
      this.#metrics.engineLastRenderFrameTimeMs = message.lastRenderFrameTimeMs ?? 0;
      this.#metrics.engineDiscreteStateApplyCount = message.discreteStateApplyCount ?? 0;
      this.#metrics.engineLastDiscreteStateSampleTimeMs = message.lastDiscreteStateSampleTimeMs ?? 0;
      this.#metrics.engineDiscreteStateEarlyApplies = message.discreteStateEarlyApplies ?? 0;
      this.#emitDiagnostics();
      return;
    }
    if (message.kind === "resync_request") {
      if (
        message.expectedSequence > message.receivedSequence ||
        message.receivedSequence > this.#sequence + 1 ||
        (message.runId === this.#activeRunId && message.lastAuthorityTick > this.#lastAuthorityTick) ||
        (message.runId === this.#activeRunId && message.lastEventSequence > this.#lastEventSequence)
      ) {
        this.#rejectInbound("Godot emitted a resync cursor ahead of the browser producer.");
        return;
      }
      this.#pendingResync = true;
      this.#resyncGeneration += 1;
      this.#resyncRunId = message.runId;
      this.#resyncEventSequence = message.lastEventSequence;
      this.#metrics.resyncs += 1;
      if (!this.#resyncScheduled) {
        this.#resyncScheduled = true;
        queueMicrotask(() => {
          this.#resyncScheduled = false;
          if (this.#destroyed || this.#suspended || this.#runtimeFailed || !this.#pendingResync) return;
          const eventCursor = this.#resyncRunId === this.#activeRunId ? this.#resyncEventSequence : -1;
          try {
            this.#sendSnapshot("resync", eventCursor);
          } catch (error) {
            this.#rejectProducer(error instanceof Error ? error.message : "Godot resync snapshot failed.");
          }
        });
      }
      return;
    }
    if (message.kind === "error") {
      const description = `${message.code}: ${message.message}`;
      this.#readyReject?.(new Error(description));
      this.#rejectInbound(description);
      return;
    }
  }

  #rejectProducer(message: string): void {
    this.#metrics.rejectedMessages += 1;
    this.#failRuntime(message);
  }

  #rejectInbound(message: string): void {
    this.#metrics.rejectedMessages += 1;
    this.#failRuntime(message);
  }

  #failRuntime(message: string): void {
    if (this.#runtimeFailed || this.#destroyed) return;
    this.#runtimeFailed = true;
    this.#options.onRuntimeFailure?.(message);
  }
}
