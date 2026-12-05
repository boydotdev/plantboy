import type { BrowserSceneBackend, BrowserSceneDiagnostics } from "@plantboy/engine-client";
import type { PresentationReadModel } from "@plantboy/renderer";
import { BUNDLED_RUNTIME_VERSION } from "./build-revision.js";

const FIXTURE_ID = "PB-ENGINE-COMPARE-1";
const FIXTURE_ROOT = "/engine-fixtures/PB-ENGINE-COMPARE-1";
const MAX_COMPRESSED_BYTES = 32 * 1024 * 1024;
const MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;
const MAX_INPUT_TRACE_BYTES = 2 * 1024 * 1024;
const EXPECTED_FIXTURE_SOURCE_BASELINE = "abef6155172667ff68bc445ff1083c342749b1b5";
const EXPECTED_FIXTURE_MANIFEST_SHA256 = "2722f6a87c48057cdaf6ad8689d30c60dd009be6fc5a74add2e5af72d4c9e7d6";
const EXPECTED_FIXTURE_STREAM_SHA256 = "6f98a7986dcf8047e905c071e3f5cae702818eeae4fede1db6bff86d45188d73";
const EXPECTED_FIXTURE_INPUT_TRACE_SHA256 = "da65c4361b65841d9965530824b034482e58b39184a08d3c855c1fdda805cef1";
const EXPECTED_PRESENTATION_EVENT_COUNT = 246;
const EXPECTED_FIRST_PRESENTATION_EVENT_SEQUENCE = 1;
const EXPECTED_LAST_PRESENTATION_EVENT_SEQUENCE = 865;
const EXPECTED_GODOT_ARTIFACT = {
  bridgeProtocolVersion: "plantboy-godot-bridge-v2",
  revision: "ea787142ed51e9c7",
  sourceCommit: "bd28ae47c2f21ea7fa8458e6681f56210950a25a",
  firstPlayableRawBytes: 40_030_294,
  firstPlayableGzipBytes: 10_351_792,
  firstPlayableBrotliBytes: 7_267_916
} as const;

export interface EngineComparisonRequest {
  readonly fixtureId: typeof FIXTURE_ID;
  readonly tier: "L40";
  readonly backend: BrowserSceneBackend;
  readonly delay: "solo" | "room";
}

export interface EngineComparisonCaptureRequest extends EngineComparisonRequest {
  /** One shared monotonic epoch aligns fixture, input, DOM, and capture windows. */
  readonly startedAtMs: number;
  readonly fixture: {
    readonly sourceBaseline: string;
    readonly manifestSha256: string;
    readonly streamSha256: string;
    readonly inputTraceSha256: string;
    readonly authoritySampleCount: number;
    readonly inputTraceEventCount: number;
    readonly presentationEventCount: number;
    readonly firstPresentationEventSequence: number;
    readonly lastPresentationEventSequence: number;
    readonly cadence: EngineComparisonFixture["cadence"];
    readonly delivery: EngineComparisonFixtureDelivery;
    readonly revisions: Readonly<Record<string, unknown>>;
    readonly composition: Readonly<Record<string, unknown>>;
  };
  readonly samples: readonly EngineComparisonFixtureSample[];
  readonly traceEvents: readonly EngineComparisonTraceEvent[];
}

export interface EngineComparisonTraceEvent {
  readonly timestampMs: number;
  readonly phase: "keyboard" | "pointer" | "touch" | "mixed";
  readonly kind: "move" | "contextual-act" | "zoom" | "target-tile" | "pinch" | "healthy-uproot" | "emote";
  readonly source: "keyboard" | "pointer" | "touch" | "wheel" | "synthetic";
  readonly state?: "pressed" | "released" | undefined;
  readonly vector?: { readonly x: number; readonly y: number } | undefined;
  readonly direction?: -1 | 1 | undefined;
  readonly zoom?: 2 | 3 | 4 | undefined;
  readonly starterPlotIndex?: number | undefined;
}

export interface EngineComparisonFixtureSample {
  readonly sample: number;
  readonly timestampMs: number;
  readonly tick: number;
  readonly snapshotChecksum: string;
  readonly readModel: PresentationReadModel;
}

export interface EngineComparisonFixture {
  readonly fixtureId: typeof FIXTURE_ID;
  readonly schemaVersion: 1;
  readonly tier: "L40";
  readonly mode: "render-only-composition";
  readonly sourceBaseline: string;
  readonly inputTraceSha256: string;
  readonly revisions: Readonly<Record<string, unknown>>;
  readonly cadence: {
    readonly sampleIntervalMs: 50;
    readonly warmupMs: 15_000;
    readonly measuredMs: 120_000;
    readonly presentationDelayMs: { readonly solo: 33; readonly roomShaped: 100 };
  };
  readonly composition: Readonly<Record<string, unknown>>;
  readonly samples: readonly EngineComparisonFixtureSample[];
  readonly inputTrace: readonly EngineComparisonTraceEvent[];
  readonly integrity: {
    readonly manifestSha256: string;
    readonly streamSha256: string;
    readonly presentationEventCount: number;
    readonly firstPresentationEventSequence: number;
    readonly lastPresentationEventSequence: number;
    readonly delivery: EngineComparisonFixtureDelivery;
  };
}

export interface EngineComparisonFixtureDelivery {
  readonly manifestUrl: string;
  readonly streamUrl: string;
  readonly inputTraceUrl: string;
  readonly streamContentType: string;
  readonly streamContentEncoding: null;
  readonly streamContentLength?: number;
  readonly inputTraceContentType: string;
  readonly inputTraceContentEncoding: null;
  readonly inputTraceContentLength?: number;
}

interface RecordedDiagnostics extends BrowserSceneDiagnostics {
  readonly atMs: number;
}

interface LongTaskRecord {
  readonly startMs: number;
  readonly durationMs: number;
}

export interface EngineComparisonBackendTransition {
  readonly atMs: number;
  readonly requestedBackend: BrowserSceneBackend;
  readonly phase: "mounting" | "ready" | "fallback" | "blocked" | "destroyed";
  readonly activeBackend?: BrowserSceneBackend;
  readonly reason?: string;
}

interface RecordedBackendTransition extends Omit<EngineComparisonBackendTransition, "atMs"> {
  readonly atMs: number;
}

interface RecordedAuthoritySample {
  readonly sample: number;
  readonly fixtureTimestampMs: number;
  readonly authorityTick: number;
  readonly snapshotChecksum: string;
  readonly acceptedAtMs: number;
  readonly deliveryLagMs: number;
}

interface RecordedPresentationEvent {
  readonly sequence: number;
  readonly tick: number;
  readonly kind: string;
  readonly firstSeenSample: number;
  readonly acceptedAtMs: number;
}

interface RecordedInputTraceEvent {
  readonly index: number;
  readonly fixtureTimestampMs: number;
  readonly appliedAtMs: number;
  readonly phase: EngineComparisonTraceEvent["phase"];
  readonly kind: EngineComparisonTraceEvent["kind"];
  readonly source: EngineComparisonTraceEvent["source"];
}

interface VisibilityRecord {
  readonly atMs: number;
  readonly state: DocumentVisibilityState;
}

export interface EngineComparisonCapture {
  readonly schemaVersion: 2;
  readonly fixtureId: typeof FIXTURE_ID;
  readonly tier: "L40";
  readonly backend: BrowserSceneBackend;
  readonly delay: "solo" | "room";
  readonly sourceCommit: string;
  readonly capturedAt: string;
  readonly status: "collecting" | "warmup" | "measured-window-complete" | "measured-window-invalid";
  readonly environment: {
    readonly userAgent: string;
    readonly viewportCssPx: { readonly width: number; readonly height: number };
    readonly devicePixelRatio: number;
    readonly unavailableRequiredFields: readonly string[];
  };
  readonly fixture: EngineComparisonCaptureRequest["fixture"];
  readonly runtime: {
    readonly requestedAdapter: BrowserSceneBackend;
    readonly activeAdapter?: BrowserSceneBackend;
    readonly engine?: "PixiJS 8.12.0" | "Godot 4.7.1-stable";
    readonly fallback: {
      readonly occurred: boolean;
      readonly reason?: string;
    };
    readonly transitions: readonly RecordedBackendTransition[];
    readonly bundledProtocolMajor: number;
    readonly bundledProtocolMinor: number;
    readonly bundledContentRevision: string;
    readonly bundledTuningRevision: string;
    readonly bundledAssetVersion: string;
    readonly artifact?: {
      readonly bridgeProtocolVersion: string;
      readonly revision: string;
      readonly sourceCommit: string;
      readonly firstPlayableRawBytes: number;
      readonly firstPlayableGzipBytes: number;
      readonly firstPlayableBrotliBytes: number;
    };
  };
  readonly fixtureReplay: {
    readonly expectedAuthoritySamples: number;
    readonly consumedAuthoritySamples: number;
    readonly expectedPresentationEvents: number;
    readonly consumedPresentationEvents: number;
    readonly firstPresentationEventSequence?: number;
    readonly lastPresentationEventSequence?: number;
    readonly rawAuthoritySamples: readonly RecordedAuthoritySample[];
    readonly rawPresentationEvents: readonly RecordedPresentationEvent[];
  };
  readonly inputTrace: {
    readonly expectedEvents: number;
    readonly appliedEvents: number;
    readonly rawAppliedEvents: readonly RecordedInputTraceEvent[];
  };
  readonly framePacing: {
    readonly measuredStartMs: number;
    readonly measuredDurationMs: number;
    readonly sampleCount: number;
    readonly p95Ms?: number;
    readonly p99Ms?: number;
    readonly maximumMs?: number;
    readonly longFrames: number;
    readonly severeFrames: number;
    readonly estimatedRefreshHz?: number;
    readonly rawFrameTimestampsMs: readonly number[];
    readonly inputTraceEventsApplied: number;
  };
  readonly longTasks: readonly LongTaskRecord[];
  readonly rendererDiagnostics: readonly RecordedDiagnostics[];
  readonly finalRendererDiagnostics?: BrowserSceneDiagnostics;
  readonly visibility: {
    readonly remainedForeground: boolean;
    readonly transitions: readonly VisibilityRecord[];
  };
  readonly validity: {
    readonly ok: boolean;
    readonly failures: readonly string[];
  };
  readonly qualification: "exploratory-only-environment-manifest-incomplete";
}

export interface EngineComparisonRecorder {
  recordFrame(displayTimeMs: number): void;
  recordDiagnostics(diagnostics: BrowserSceneDiagnostics): void;
  recordBackendTransition(transition: EngineComparisonBackendTransition): void;
  recordFixtureSample(sample: EngineComparisonFixtureSample, acceptedAtMs: number): void;
  recordTraceEvent(index: number, event: EngineComparisonTraceEvent, appliedAtMs: number): void;
  capture(): EngineComparisonCapture;
  dispose(): void;
}

export interface EngineComparisonRecorderSources {
  readonly currentDiagnostics?: () => BrowserSceneDiagnostics | undefined;
}

declare global {
  interface Window {
    PlantboyEngineComparison?: {
      readonly fixtureId: typeof FIXTURE_ID;
      capture(): EngineComparisonCapture;
      download(): void;
    };
  }
}

function record(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Readonly<Record<string, unknown>>
    : undefined;
}

function percentile(sorted: readonly number[], ratio: number): number | undefined {
  if (sorted.length === 0) return undefined;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))];
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function responseContentLength(response: Response): number | undefined {
  const value = response.headers.get("content-length");
  if (value === null) return undefined;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

function contentType(response: Response): string {
  return response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
}

export function parseEngineComparisonRequest(pathname: string, search: string): EngineComparisonRequest | undefined {
  if (!/^\/game-next\/?$/u.test(pathname)) return undefined;
  const params = new URLSearchParams(search);
  const backend = params.get("backend");
  const delay = params.get("delay");
  if (
    params.get("fixture") !== FIXTURE_ID ||
    params.get("tier") !== "L40" ||
    (backend !== "pixi" && backend !== "godot") ||
    (delay !== "solo" && delay !== "room")
  ) return undefined;
  return {
    fixtureId: FIXTURE_ID,
    tier: "L40",
    backend,
    delay
  };
}

export async function loadEngineComparisonFixture(signal?: AbortSignal): Promise<EngineComparisonFixture> {
  const signalOption = signal === undefined ? {} : { signal };
  const manifestUrl = `${FIXTURE_ROOT}/manifest.json`;
  const manifestResponse = await fetch(manifestUrl, { cache: "no-store", credentials: "same-origin", ...signalOption });
  if (!manifestResponse.ok) throw new Error("PB-ENGINE-COMPARE-1 manifest could not be loaded.");
  const manifestBytes = await manifestResponse.arrayBuffer();
  const manifestSha256 = await sha256Hex(manifestBytes);
  if (manifestSha256 !== EXPECTED_FIXTURE_MANIFEST_SHA256) {
    throw new Error("PB-ENGINE-COMPARE-1 manifest drifted from the immutable repair workload.");
  }
  const manifest = record(JSON.parse(new TextDecoder().decode(manifestBytes)) as unknown);
  const files = Array.isArray(manifest?.["files"]) ? manifest["files"] : [];
  const streamFile = files.map(record).find((entry) => entry?.["file"] === "l40.presentation-stream.json.gz");
  const inputTraceFile = files.map(record).find((entry) => entry?.["file"] === "input-trace.json");
  const declaredBytes = streamFile?.["bytes"];
  const declaredStreamSha256 = streamFile?.["sha256"];
  const declaredUncompressedBytes = streamFile?.["uncompressedBytes"];
  const declaredUncompressedSha256 = streamFile?.["uncompressedSha256"];
  const declaredInputTraceSha256 = inputTraceFile?.["sha256"];
  const declaredInputTraceBytes = inputTraceFile?.["bytes"];
  if (
    manifest?.["fixtureId"] !== FIXTURE_ID ||
    manifest["schemaVersion"] !== 1 ||
    manifest["sourceBaseline"] !== EXPECTED_FIXTURE_SOURCE_BASELINE ||
    typeof declaredBytes !== "number" ||
    declaredBytes > MAX_COMPRESSED_BYTES ||
    declaredStreamSha256 !== EXPECTED_FIXTURE_STREAM_SHA256 ||
    typeof declaredUncompressedBytes !== "number" ||
    declaredUncompressedBytes > MAX_DECOMPRESSED_BYTES ||
    typeof declaredUncompressedSha256 !== "string" ||
    declaredInputTraceSha256 !== EXPECTED_FIXTURE_INPUT_TRACE_SHA256 ||
    typeof declaredInputTraceBytes !== "number" ||
    declaredInputTraceBytes > MAX_INPUT_TRACE_BYTES
  ) {
    throw new Error("PB-ENGINE-COMPARE-1 manifest is incompatible.");
  }
  const streamUrl = `${FIXTURE_ROOT}/l40.presentation-stream.json.gz?sha256=${declaredStreamSha256}`;
  const inputTraceUrl = `${FIXTURE_ROOT}/input-trace.json?sha256=${declaredInputTraceSha256}`;
  const [streamResponse, inputTraceResponse] = await Promise.all([
    fetch(streamUrl, { cache: "force-cache", credentials: "same-origin", ...signalOption }),
    fetch(inputTraceUrl, { cache: "force-cache", credentials: "same-origin", ...signalOption })
  ]);
  if (!streamResponse.ok || !inputTraceResponse.ok) throw new Error("PB-ENGINE-COMPARE-1 immutable fixture files could not be loaded.");
  const streamContentEncoding = streamResponse.headers.get("content-encoding");
  const inputTraceContentEncoding = inputTraceResponse.headers.get("content-encoding");
  const streamContentType = contentType(streamResponse);
  const inputTraceContentType = contentType(inputTraceResponse);
  if (streamContentEncoding !== null) {
    throw new Error("PB-ENGINE-COMPARE-1 stored gzip must not be served with Content-Encoding; use the built Fastify route.");
  }
  if (streamContentType !== "application/gzip") {
    throw new Error(`PB-ENGINE-COMPARE-1 stored gzip has unsafe Content-Type ${streamContentType || "(missing)"}.`);
  }
  if (inputTraceContentEncoding !== null || inputTraceContentType !== "application/json") {
    throw new Error("PB-ENGINE-COMPARE-1 input trace has unsafe response encoding or media type.");
  }
  const streamContentLength = responseContentLength(streamResponse);
  const inputTraceContentLength = responseContentLength(inputTraceResponse);
  if (streamContentLength !== undefined && streamContentLength !== declaredBytes) {
    throw new Error("PB-ENGINE-COMPARE-1 stored gzip response length drifted before body consumption.");
  }
  if (inputTraceContentLength !== undefined && inputTraceContentLength !== declaredInputTraceBytes) {
    throw new Error("PB-ENGINE-COMPARE-1 input-trace response length drifted before body consumption.");
  }
  const [compressed, inputTraceBytes] = await Promise.all([
    streamResponse.arrayBuffer(),
    inputTraceResponse.arrayBuffer()
  ]);
  if (compressed.byteLength !== declaredBytes || compressed.byteLength > MAX_COMPRESSED_BYTES) {
    throw new Error("PB-ENGINE-COMPARE-1 compressed byte count drifted.");
  }
  if (inputTraceBytes.byteLength !== declaredInputTraceBytes || inputTraceBytes.byteLength > MAX_INPUT_TRACE_BYTES) {
    throw new Error("PB-ENGINE-COMPARE-1 input-trace byte count drifted.");
  }
  const [streamSha256, inputTraceSha256] = await Promise.all([
    sha256Hex(compressed),
    sha256Hex(inputTraceBytes)
  ]);
  if (streamSha256 !== declaredStreamSha256) throw new Error("PB-ENGINE-COMPARE-1 compressed hash drifted.");
  if (inputTraceSha256 !== declaredInputTraceSha256) throw new Error("PB-ENGINE-COMPARE-1 input-trace hash drifted.");
  if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot decompress the comparison fixture.");
  const decompressedResponse = new Response(
    new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"))
  );
  const bytes = await decompressedResponse.arrayBuffer();
  if (bytes.byteLength !== declaredUncompressedBytes || bytes.byteLength > MAX_DECOMPRESSED_BYTES) {
    throw new Error("PB-ENGINE-COMPARE-1 decompressed byte count drifted.");
  }
  if (await sha256Hex(bytes) !== declaredUncompressedSha256) throw new Error("PB-ENGINE-COMPARE-1 decompressed hash drifted.");
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
  const fixture = record(parsed);
  const cadence = record(fixture?.["cadence"]);
  const samples = Array.isArray(fixture?.["samples"]) ? fixture["samples"] : [];
  const parsedTrace = record(JSON.parse(new TextDecoder().decode(inputTraceBytes)) as unknown);
  const traceEvents = Array.isArray(parsedTrace?.["events"]) ? parsedTrace["events"] : [];
  if (
    fixture?.["fixtureId"] !== FIXTURE_ID ||
    fixture["schemaVersion"] !== 1 ||
    fixture["tier"] !== "L40" ||
    fixture["mode"] !== "render-only-composition" ||
    fixture["sourceBaseline"] !== manifest?.["sourceBaseline"] ||
    record(fixture["revisions"]) === undefined ||
    cadence?.["sampleIntervalMs"] !== 50 ||
    cadence["warmupMs"] !== 15_000 ||
    cadence["measuredMs"] !== 120_000 ||
    samples.length !== 2_700 ||
    fixture?.["inputTraceSha256"] !== declaredInputTraceSha256 ||
    parsedTrace?.["fixtureId"] !== FIXTURE_ID ||
    parsedTrace["schemaVersion"] !== 1 ||
    parsedTrace["durationMs"] !== 120_000 ||
    traceEvents.length !== 1_122 ||
    traceEvents.some((event, index) => {
      const value = record(event);
      const previous = index === 0 ? -1 : Number(record(traceEvents[index - 1])?.["timestampMs"]);
      const timestamp = value?.["timestampMs"];
      return typeof timestamp !== "number" || !Number.isSafeInteger(timestamp) || timestamp < previous || timestamp < 0 || timestamp >= 120_000;
    })
  ) {
    throw new Error("PB-ENGINE-COMPARE-1 stream shape or cadence is incompatible.");
  }
  const presentationEvents = new Map<number, string>();
  let firstPresentationEventSequence = Number.MAX_SAFE_INTEGER;
  let lastPresentationEventSequence = -1;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = record(samples[index]);
    const readModel = record(sample?.["readModel"]);
    const recentEvents = Array.isArray(readModel?.["recentEvents"]) ? readModel["recentEvents"] : [];
    if (
      sample === undefined ||
      sample["sample"] !== index ||
      sample["timestampMs"] !== index * 50 ||
      sample["tick"] !== index ||
      typeof sample["snapshotChecksum"] !== "string" ||
      !/^[0-9a-f]{64}$/u.test(sample["snapshotChecksum"]) ||
      readModel === undefined
    ) {
      throw new Error(`PB-ENGINE-COMPARE-1 authority sample ${index} is incompatible.`);
    }
    let previousEventSequence = -1;
    for (const eventValue of recentEvents) {
      const event = record(eventValue);
      const sequence = event?.["sequence"];
      if (
        event === undefined ||
        typeof sequence !== "number" ||
        !Number.isSafeInteger(sequence) ||
        sequence <= previousEventSequence ||
        typeof event["tick"] !== "number" ||
        !Number.isSafeInteger(event["tick"]) ||
        typeof event["kind"] !== "string"
      ) {
        throw new Error(`PB-ENGINE-COMPARE-1 presentation events are malformed at sample ${index}.`);
      }
      previousEventSequence = sequence;
      const encoded = JSON.stringify(eventValue);
      const previous = presentationEvents.get(sequence);
      if (previous !== undefined && previous !== encoded) {
        throw new Error(`PB-ENGINE-COMPARE-1 presentation event ${sequence} changed across samples.`);
      }
      presentationEvents.set(sequence, encoded);
      firstPresentationEventSequence = Math.min(firstPresentationEventSequence, sequence);
      lastPresentationEventSequence = Math.max(lastPresentationEventSequence, sequence);
    }
  }
  if (
    presentationEvents.size !== EXPECTED_PRESENTATION_EVENT_COUNT ||
    firstPresentationEventSequence !== EXPECTED_FIRST_PRESENTATION_EVENT_SEQUENCE ||
    lastPresentationEventSequence !== EXPECTED_LAST_PRESENTATION_EVENT_SEQUENCE
  ) {
    throw new Error("PB-ENGINE-COMPARE-1 ordered presentation events drifted from the immutable repair workload.");
  }
  const delivery: EngineComparisonFixtureDelivery = {
    manifestUrl: manifestResponse.url,
    streamUrl: streamResponse.url,
    inputTraceUrl: inputTraceResponse.url,
    streamContentType,
    streamContentEncoding: null,
    ...(streamContentLength === undefined ? {} : { streamContentLength }),
    inputTraceContentType,
    inputTraceContentEncoding: null,
    ...(inputTraceContentLength === undefined ? {} : { inputTraceContentLength })
  };
  return {
    ...parsed as EngineComparisonFixture,
    inputTrace: traceEvents as unknown as readonly EngineComparisonTraceEvent[],
    integrity: {
      manifestSha256,
      streamSha256,
      presentationEventCount: presentationEvents.size,
      firstPresentationEventSequence,
      lastPresentationEventSequence,
      delivery
    }
  };
}

export function createEngineComparisonRecorder(
  request: EngineComparisonCaptureRequest,
  sources: EngineComparisonRecorderSources = {}
): EngineComparisonRecorder {
  const installedAt = request.startedAtMs;
  const frameTimestamps: number[] = [];
  const longTasks: LongTaskRecord[] = [];
  const diagnostics: RecordedDiagnostics[] = [];
  const backendTransitions: RecordedBackendTransition[] = [];
  const authoritySamples: RecordedAuthoritySample[] = [];
  const presentationEvents: RecordedPresentationEvent[] = [];
  const inputTraceEvents: RecordedInputTraceEvent[] = [];
  const visibilityTransitions: VisibilityRecord[] = [{ atMs: performance.now() - installedAt, state: document.visibilityState }];
  const seenPresentationEvents = new Set<number>();
  const replayFailures = new Set<string>();
  if (
    request.fixture.sourceBaseline !== EXPECTED_FIXTURE_SOURCE_BASELINE ||
    request.fixture.manifestSha256 !== EXPECTED_FIXTURE_MANIFEST_SHA256 ||
    request.fixture.streamSha256 !== EXPECTED_FIXTURE_STREAM_SHA256 ||
    request.fixture.inputTraceSha256 !== EXPECTED_FIXTURE_INPUT_TRACE_SHA256 ||
    request.fixture.presentationEventCount !== EXPECTED_PRESENTATION_EVENT_COUNT ||
    request.fixture.firstPresentationEventSequence !== EXPECTED_FIRST_PRESENTATION_EVENT_SEQUENCE ||
    request.fixture.lastPresentationEventSequence !== EXPECTED_LAST_PRESENTATION_EVENT_SEQUENCE
  ) {
    replayFailures.add("The capture request does not identify the immutable PB-ENGINE-COMPARE-1 repair workload.");
  }
  const onVisibilityChange = () => {
    visibilityTransitions.push({ atMs: performance.now() - installedAt, state: document.visibilityState });
  };
  document.addEventListener("visibilitychange", onVisibilityChange);
  const observer = typeof PerformanceObserver === "undefined"
    ? undefined
    : new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        longTasks.push({ startMs: entry.startTime - installedAt, durationMs: entry.duration });
      }
    });
  try {
    observer?.observe({ type: "longtask", buffered: true });
  } catch {
    observer?.disconnect();
  }

  const capture = (): EngineComparisonCapture => {
    const warmupMs = request.fixture.cadence.warmupMs;
    const measuredMs = request.fixture.cadence.measuredMs;
    const completeAtMs = warmupMs + measuredMs;
    const relative = frameTimestamps.map((timestamp) => timestamp - installedAt);
    const measured = relative.filter((timestamp) => timestamp >= warmupMs && timestamp <= completeAtMs);
    const intervals = measured.slice(1).map((timestamp, index) => timestamp - (measured[index] ?? timestamp));
    const sorted = intervals.slice().sort((left, right) => left - right);
    const p95 = percentile(sorted, 0.95);
    const p99 = percentile(sorted, 0.99);
    const maximum = sorted.at(-1);
    const median = percentile(sorted, 0.5);
    const elapsed = performance.now() - installedAt;
    const finalDiagnostics = sources.currentDiagnostics?.();
    const lastTransition = backendTransitions.at(-1);
    const activeBackend = lastTransition?.activeBackend;
    const fallbackTransition = [...backendTransitions].reverse().find((transition) => transition.phase === "fallback");
    const blockedTransition = [...backendTransitions].reverse().find((transition) => transition.phase === "blocked");
    const fallbackOccurred = fallbackTransition !== undefined || (activeBackend !== undefined && activeBackend !== request.backend);
    const fallbackReason = fallbackTransition?.reason;
    const failures = new Set(replayFailures);
    const remainedForeground = visibilityTransitions.every((entry) => entry.state === "visible");

    if (elapsed >= completeAtMs) {
      if (activeBackend !== request.backend) failures.add(`Requested ${request.backend} but active backend is ${activeBackend ?? "unreported"}.`);
      if (fallbackOccurred) failures.add(`Renderer fallback occurred${fallbackReason === undefined ? "." : `: ${fallbackReason}`}`);
      if (blockedTransition !== undefined) {
        failures.add(`Renderer startup or recovery entered a blocked state${blockedTransition.reason === undefined ? "." : `: ${blockedTransition.reason}`}`);
      }
      if (authoritySamples.length !== request.fixture.authoritySampleCount) {
        failures.add(`Authority fixture completion is ${authoritySamples.length}/${request.fixture.authoritySampleCount}.`);
      }
      if (inputTraceEvents.length !== request.fixture.inputTraceEventCount) {
        failures.add(`Input trace completion is ${inputTraceEvents.length}/${request.fixture.inputTraceEventCount}.`);
      }
      if (presentationEvents.length !== request.fixture.presentationEventCount) {
        failures.add(`Presentation-event completion is ${presentationEvents.length}/${request.fixture.presentationEventCount}.`);
      }
      if (presentationEvents.at(0)?.sequence !== request.fixture.firstPresentationEventSequence) {
        failures.add("The first ordered presentation event does not match the fixture contract.");
      }
      if (presentationEvents.at(-1)?.sequence !== request.fixture.lastPresentationEventSequence) {
        failures.add("The last ordered presentation event does not match the fixture contract.");
      }
      if (!remainedForeground) failures.add("The comparison target was hidden or backgrounded during capture.");
      const measuredSpan = (measured.at(-1) ?? 0) - (measured[0] ?? 0);
      if (intervals.length === 0 || measuredSpan < measuredMs - 1_000) {
        failures.add("The visible frame ledger does not cover the complete measured window.");
      }
      if (finalDiagnostics === undefined) {
        failures.add("Final renderer diagnostics are missing.");
      } else {
        if (finalDiagnostics.backend !== request.backend) failures.add("Final renderer diagnostics identify a different backend.");
        if (finalDiagnostics.authoritySamplesReceived !== request.fixture.authoritySampleCount) {
          failures.add(`Scene-port authority completion is ${finalDiagnostics.authoritySamplesReceived}/${request.fixture.authoritySampleCount}.`);
        }
        if (finalDiagnostics.displayFrameCalls <= 0) failures.add("The selected scene port recorded no display frames.");
        if (request.backend === "godot") {
          const snapshots = finalDiagnostics.bridgeFullSnapshots;
          const deltas = finalDiagnostics.bridgeDeltas;
          const controls = finalDiagnostics.bridgeControlMessages;
          const bridgeCalls = finalDiagnostics.bridgeCalls;
          const expectedDeltas = request.fixture.authoritySampleCount - 1;
          if (snapshots !== 1 || deltas !== expectedDeltas) {
            failures.add(`Godot authority bridge shape is ${snapshots ?? "?"} snapshot(s) and ${deltas ?? "?"}/${expectedDeltas} deltas.`);
          }
          if (
            bridgeCalls === undefined ||
            controls === undefined ||
            bridgeCalls !== (snapshots ?? 0) + (deltas ?? 0) + controls ||
            finalDiagnostics.bridgeLastSequence !== bridgeCalls
          ) {
            failures.add("Godot bridge calls are not fully classified under one contiguous sequence.");
          }
          if (finalDiagnostics.bridgeLastAuthorityTick !== request.samples.at(-1)?.tick) {
            failures.add("Godot producer did not reach the fixture's final authority tick.");
          }
          if (finalDiagnostics.bridgeLastEventSequence !== request.fixture.lastPresentationEventSequence) {
            failures.add("Godot producer did not reach the fixture's final ordered event.");
          }
          if (finalDiagnostics.bridgeDisplayFrameCalls !== 0) failures.add("Godot crossed JSON from the browser display loop.");
          if (finalDiagnostics.bridgeResyncs !== 0) failures.add("Godot requested an unexpected presentation resync.");
          if (finalDiagnostics.bridgeRejectedMessages !== 0) failures.add("Godot rejected one or more bridge messages.");
          if (finalDiagnostics.droppedSamples !== 0) failures.add("Godot dropped one or more authority samples.");
          if (finalDiagnostics.engineAcceptedAuthorityMessages !== request.fixture.authoritySampleCount) {
            failures.add("Godot receiver authority-message completion does not match the fixture.");
          }
          if (finalDiagnostics.engineLastAuthorityTick !== request.samples.at(-1)?.tick) {
            failures.add("Godot receiver did not reach the fixture's final authority tick.");
          }
          if (
            finalDiagnostics.engineAcceptedEventCount !== request.fixture.presentationEventCount ||
            finalDiagnostics.engineAppliedEventCount !== request.fixture.presentationEventCount ||
            finalDiagnostics.engineLastEventSequence !== request.fixture.lastPresentationEventSequence
          ) {
            failures.add("Godot receiver did not accept and apply every ordered presentation event exactly once.");
          }
          if ((finalDiagnostics.engineRenderFrameCount ?? 0) <= 0) failures.add("Godot reported no engine-owned render frames.");
          if (finalDiagnostics.engineDiscreteStateEarlyApplies !== 0) failures.add("Godot applied discrete state before its authority boundary.");
          if (
            finalDiagnostics.bridgeProtocolVersion !== EXPECTED_GODOT_ARTIFACT.bridgeProtocolVersion ||
            finalDiagnostics.engineArtifactRevision !== EXPECTED_GODOT_ARTIFACT.revision ||
            finalDiagnostics.engineArtifactSourceCommit !== EXPECTED_GODOT_ARTIFACT.sourceCommit ||
            finalDiagnostics.engineArtifactRawBytes !== EXPECTED_GODOT_ARTIFACT.firstPlayableRawBytes ||
            finalDiagnostics.engineArtifactGzipBytes !== EXPECTED_GODOT_ARTIFACT.firstPlayableGzipBytes ||
            finalDiagnostics.engineArtifactBrotliBytes !== EXPECTED_GODOT_ARTIFACT.firstPlayableBrotliBytes
          ) {
            failures.add("Godot immutable artifact identity or first-playable byte accounting drifted.");
          }
        }
      }
    }

    const failureList = [...failures];
    const validityOk = elapsed >= completeAtMs && failureList.length === 0;
    const status: EngineComparisonCapture["status"] = elapsed < warmupMs
      ? "warmup"
      : elapsed < completeAtMs
        ? "collecting"
        : validityOk
          ? "measured-window-complete"
          : "measured-window-invalid";
    const artifact = finalDiagnostics?.bridgeProtocolVersion === undefined ||
      finalDiagnostics.engineArtifactRevision === undefined ||
      finalDiagnostics.engineArtifactSourceCommit === undefined ||
      finalDiagnostics.engineArtifactRawBytes === undefined ||
      finalDiagnostics.engineArtifactGzipBytes === undefined ||
      finalDiagnostics.engineArtifactBrotliBytes === undefined
      ? undefined
      : {
          bridgeProtocolVersion: finalDiagnostics.bridgeProtocolVersion,
          revision: finalDiagnostics.engineArtifactRevision,
          sourceCommit: finalDiagnostics.engineArtifactSourceCommit,
          firstPlayableRawBytes: finalDiagnostics.engineArtifactRawBytes,
          firstPlayableGzipBytes: finalDiagnostics.engineArtifactGzipBytes,
          firstPlayableBrotliBytes: finalDiagnostics.engineArtifactBrotliBytes
        };
    const firstRecordedPresentationEventSequence = presentationEvents.at(0)?.sequence;
    const lastRecordedPresentationEventSequence = presentationEvents.at(-1)?.sequence;
    return {
      schemaVersion: 2,
      fixtureId: FIXTURE_ID,
      tier: "L40",
      backend: request.backend,
      delay: request.delay,
      sourceCommit: BUNDLED_RUNTIME_VERSION.commit,
      capturedAt: new Date().toISOString(),
      status,
      environment: {
        userAgent: navigator.userAgent,
        viewportCssPx: { width: window.innerWidth, height: window.innerHeight },
        devicePixelRatio: window.devicePixelRatio,
        unavailableRequiredFields: [
          "device manufacturer/model/CPU/GPU/RAM/power/thermal state",
          "OS full build and graphics driver",
          "browser graphics backend and fresh-profile identifier",
          "physical display model and measured refresh",
          "network shaper/cache/DNS/service-worker manifest",
          "physical input-to-photon equipment",
          "browser-process and GPU memory tooling"
        ]
      },
      fixture: request.fixture,
      runtime: {
        requestedAdapter: request.backend,
        ...(activeBackend === undefined ? {} : {
          activeAdapter: activeBackend,
          engine: activeBackend === "godot" ? "Godot 4.7.1-stable" as const : "PixiJS 8.12.0" as const
        }),
        fallback: { occurred: fallbackOccurred, ...(fallbackReason === undefined ? {} : { reason: fallbackReason }) },
        transitions: backendTransitions.slice(),
        bundledProtocolMajor: BUNDLED_RUNTIME_VERSION.protocolMajor,
        bundledProtocolMinor: BUNDLED_RUNTIME_VERSION.protocolMinor,
        bundledContentRevision: BUNDLED_RUNTIME_VERSION.contentRevision,
        bundledTuningRevision: BUNDLED_RUNTIME_VERSION.tuningRevision,
        bundledAssetVersion: BUNDLED_RUNTIME_VERSION.assetVersion,
        ...(artifact === undefined ? {} : { artifact })
      },
      fixtureReplay: {
        expectedAuthoritySamples: request.fixture.authoritySampleCount,
        consumedAuthoritySamples: authoritySamples.length,
        expectedPresentationEvents: request.fixture.presentationEventCount,
        consumedPresentationEvents: presentationEvents.length,
        ...(firstRecordedPresentationEventSequence === undefined ? {} : { firstPresentationEventSequence: firstRecordedPresentationEventSequence }),
        ...(lastRecordedPresentationEventSequence === undefined ? {} : { lastPresentationEventSequence: lastRecordedPresentationEventSequence }),
        rawAuthoritySamples: authoritySamples.slice(),
        rawPresentationEvents: presentationEvents.slice()
      },
      inputTrace: {
        expectedEvents: request.fixture.inputTraceEventCount,
        appliedEvents: inputTraceEvents.length,
        rawAppliedEvents: inputTraceEvents.slice()
      },
      framePacing: {
        measuredStartMs: warmupMs,
        measuredDurationMs: measuredMs,
        sampleCount: intervals.length,
        ...(p95 === undefined ? {} : { p95Ms: p95 }),
        ...(p99 === undefined ? {} : { p99Ms: p99 }),
        ...(maximum === undefined ? {} : { maximumMs: maximum }),
        longFrames: intervals.filter((value) => value > 33.333).length,
        severeFrames: intervals.filter((value) => value > 50).length,
        ...(median === undefined || median <= 0 ? {} : { estimatedRefreshHz: 1000 / median }),
        rawFrameTimestampsMs: measured,
        inputTraceEventsApplied: inputTraceEvents.length
      },
      longTasks: longTasks.filter((entry) => entry.startMs >= warmupMs && entry.startMs <= completeAtMs),
      rendererDiagnostics: diagnostics.slice(),
      ...(finalDiagnostics === undefined ? {} : { finalRendererDiagnostics: finalDiagnostics }),
      visibility: { remainedForeground, transitions: visibilityTransitions.slice() },
      validity: { ok: validityOk, failures: failureList },
      qualification: "exploratory-only-environment-manifest-incomplete"
    };
  };
  const api = {
    fixtureId: FIXTURE_ID,
    capture,
    download(): void {
      const blob = new Blob([`${JSON.stringify(capture(), null, 2)}\n`], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${FIXTURE_ID}-${request.backend}-${request.delay}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
    }
  } as const;
  window.PlantboyEngineComparison = api;
  return {
    recordFrame(displayTimeMs): void {
      if (displayTimeMs >= installedAt && frameTimestamps.length < 20_000) frameTimestamps.push(displayTimeMs);
    },
    recordDiagnostics(next): void {
      if (diagnostics.length < 4_096) diagnostics.push({ ...next, atMs: performance.now() - installedAt });
    },
    recordBackendTransition(transition): void {
      if (transition.requestedBackend !== request.backend) replayFailures.add("A backend transition named a different requested backend.");
      if (backendTransitions.length < 32) {
        backendTransitions.push({
          requestedBackend: transition.requestedBackend,
          phase: transition.phase,
          ...(transition.activeBackend === undefined ? {} : { activeBackend: transition.activeBackend }),
          ...(transition.reason === undefined ? {} : { reason: transition.reason }),
          atMs: transition.atMs - installedAt
        });
      }
    },
    recordFixtureSample(sample, acceptedAtMs): void {
      const expectedIndex = authoritySamples.length;
      if (sample.sample !== expectedIndex) replayFailures.add(`Authority sample ${sample.sample} arrived at cursor ${expectedIndex}.`);
      if (authoritySamples.length >= request.fixture.authoritySampleCount) {
        replayFailures.add(`Authority sample ${sample.sample} exceeded the fixture bound.`);
      } else {
        authoritySamples.push({
          sample: sample.sample,
          fixtureTimestampMs: sample.timestampMs,
          authorityTick: sample.tick,
          snapshotChecksum: sample.snapshotChecksum,
          acceptedAtMs: acceptedAtMs - installedAt,
          deliveryLagMs: acceptedAtMs - (installedAt + sample.timestampMs)
        });
      }
      for (const event of sample.readModel.recentEvents ?? []) {
        if (seenPresentationEvents.has(event.sequence)) continue;
        seenPresentationEvents.add(event.sequence);
        const previousEvent = presentationEvents.at(-1);
        if (previousEvent !== undefined && event.sequence <= previousEvent.sequence) {
          replayFailures.add(`Presentation event ${event.sequence} arrived after sequence ${previousEvent.sequence}.`);
        }
        presentationEvents.push({
          sequence: event.sequence,
          tick: event.tick,
          kind: event.kind,
          firstSeenSample: sample.sample,
          acceptedAtMs: acceptedAtMs - installedAt
        });
      }
    },
    recordTraceEvent(index, event, appliedAtMs): void {
      if (index !== inputTraceEvents.length) replayFailures.add(`Input trace event ${index} arrived at cursor ${inputTraceEvents.length}.`);
      if (inputTraceEvents.length >= request.fixture.inputTraceEventCount) {
        replayFailures.add(`Input trace event ${index} exceeded the fixture bound.`);
      } else {
        inputTraceEvents.push({
          index,
          fixtureTimestampMs: event.timestampMs,
          appliedAtMs: appliedAtMs - installedAt,
          phase: event.phase,
          kind: event.kind,
          source: event.source
        });
      }
    },
    capture,
    dispose(): void {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (window.PlantboyEngineComparison === api) delete window.PlantboyEngineComparison;
    }
  };
}
