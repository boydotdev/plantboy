export const GODOT_BRIDGE_VERSION = "plantboy-godot-bridge-v2" as const;

/** Hard bounds shared by the browser producer and the Godot presentation receiver. */
export const GODOT_BRIDGE_LIMITS = Object.freeze({
  maxRecords: 1_024,
  maxDeltaChanges: 1_024,
  maxEvents: 128,
  maxUrgentTargets: 128,
  maxQueuedAuthoritySamples: 8,
  maxEncodedBytes: 1_048_576,
  maxControlBytes: 16_384,
  maxCallsPerSecond: 120,
  maxIdentifierLength: 160,
  maxRunIdLength: 160,
  maxEventDetailLength: 1_024,
  maxErrorMessageLength: 1_024,
  maxFocusVerbLength: 80,
  maxViewportDimension: 16_384,
  maxPresentationDelayMs: 1_000
});

export interface GodotBridgePosition {
  readonly x: number;
  readonly y: number;
  readonly elevation: number;
}

export interface GodotBridgeCamera extends GodotBridgePosition {
  readonly zoom: number;
}

export interface GodotBridgeViewport {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export interface GodotBridgeFocus {
  readonly target: GodotBridgePosition;
  readonly verb: string;
  readonly reachable: boolean;
  readonly channelProgress: number;
}

export interface GodotBridgeTargeting {
  readonly focus: GodotBridgeFocus | null;
  readonly hoverTile: GodotBridgePosition | null;
  readonly urgentTargets: readonly GodotBridgePosition[];
}

export interface GodotBridgeRecord {
  readonly id: string;
  readonly kind: string;
  readonly resourceId: string;
  readonly position: GodotBridgePosition;
  readonly visible: boolean;
  readonly opacity: number;
  readonly stateToken: string;
  readonly frameId: string;
  readonly animation: string;
  readonly facing: string;
  readonly paletteSwap: string;
  readonly layer: number;
  readonly footprint?: { readonly width: number; readonly height: number };
}

export interface GodotBridgeEvent {
  readonly sequence: number;
  readonly tick: number;
  readonly kind: string;
  readonly detail?: string;
  readonly contentId?: string;
  readonly amount?: string;
  readonly playerId?: number;
  readonly tile?: { readonly x: number; readonly y: number };
}

export interface GodotBridgeAuthorityFields {
  readonly runId: string;
  readonly authorityTick: number;
  readonly readModelSchemaRevision: number;
  readonly sampleTimeMs: number;
  readonly presentationDelayMs: number;
  readonly camera: GodotBridgeCamera;
  readonly viewport: GodotBridgeViewport;
  readonly targeting: GodotBridgeTargeting;
  readonly reducedMotion: boolean;
  readonly events: readonly GodotBridgeEvent[];
}

export type GodotBridgeSnapshotReason = "initial" | "run_changed" | "resync" | "resumed";

export interface GodotBridgeSnapshotMessage extends GodotBridgeAuthorityFields {
  readonly kind: "snapshot";
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  readonly sequence: number;
  readonly reason: GodotBridgeSnapshotReason;
  readonly records: readonly GodotBridgeRecord[];
}

export interface GodotBridgeDeltaMessage extends GodotBridgeAuthorityFields {
  readonly kind: "delta";
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  readonly sequence: number;
  readonly baseAuthorityTick: number;
  readonly creates: readonly GodotBridgeRecord[];
  readonly updates: readonly GodotBridgeRecord[];
  readonly removes: readonly string[];
}

export interface GodotBridgeResizeMessage {
  readonly kind: "resize";
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  readonly sequence: number;
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export interface GodotBridgeLifecycleMessage {
  readonly kind: "lifecycle";
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  readonly sequence: number;
  readonly state: "suspended" | "resumed" | "destroyed";
}

export interface GodotBridgeTargetingMessage {
  readonly kind: "targeting";
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  readonly sequence: number;
  readonly hoverTile: GodotBridgePosition | null;
}

export type GodotBridgeControlMessage =
  | GodotBridgeResizeMessage
  | GodotBridgeLifecycleMessage
  | GodotBridgeTargetingMessage;

export type GodotBridgeOutboundMessage =
  | GodotBridgeSnapshotMessage
  | GodotBridgeDeltaMessage
  | GodotBridgeResizeMessage
  | GodotBridgeLifecycleMessage
  | GodotBridgeTargetingMessage;

export interface GodotBridgeReadyMessage {
  readonly kind: "ready";
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  readonly engine: "Godot";
  readonly engineVersion: string;
}

export interface GodotBridgeMetricsMessage {
  readonly kind: "metrics";
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  readonly parseApplyMs: number;
  readonly visibleRecords: number;
  readonly culledRecords: number;
  readonly pooledRecords: number;
  readonly activeEffects: number;
  readonly rejectedMessages: number;
  /** Engine-owned render-loop and authority-tracking counters (bridge-v2 repair). Optional so a
   *  previously published artifact without the counters still passes metrics parsing. */
  readonly renderFrameCount?: number;
  readonly acceptedAuthorityMessages?: number;
  readonly lastAuthorityTick?: number;
  readonly lastEventSequence?: number;
  readonly acceptedEventCount?: number;
  readonly appliedEventCount?: number;
  readonly lastRenderBeforeAuthorityTick?: number;
  readonly lastRenderAfterAuthorityTick?: number;
  readonly lastRenderSampleTimeMs?: number;
  readonly lastRenderFrameTimeMs?: number;
  readonly discreteStateApplyCount?: number;
  readonly lastDiscreteStateSampleTimeMs?: number;
  readonly discreteStateEarlyApplies?: number;
}

export interface GodotBridgeResyncRequestMessage {
  readonly kind: "resync_request";
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  readonly expectedSequence: number;
  readonly receivedSequence: number;
  readonly runId: string;
  readonly lastAuthorityTick: number;
  readonly lastEventSequence: number;
  readonly reason: string;
}

export interface GodotBridgeErrorMessage {
  readonly kind: "error";
  readonly protocolVersion: typeof GODOT_BRIDGE_VERSION;
  readonly code: string;
  readonly message: string;
  readonly fatal: boolean;
}

export type GodotBridgeInboundMessage =
  | GodotBridgeReadyMessage
  | GodotBridgeMetricsMessage
  | GodotBridgeResyncRequestMessage
  | GodotBridgeErrorMessage;
