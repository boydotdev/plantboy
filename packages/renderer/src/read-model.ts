import type {
  AssetFrameId,
  EntityId,
  EventSequence,
  PlayerId,
  RunId,
  SnapshotEnvelope,
  Tick
} from "@plantboy/contracts";
import type { RenderLayer, RenderLayerName } from "./depth.js";
import { RENDER_LAYERS } from "./depth.js";
import type { WorldPosition } from "./projection.js";

export type { WorldPosition } from "./projection.js";

export type PresentationEntityKind =
  | "ground"
  | "plot"
  | "plant"
  | "actor"
  | "device"
  | "structure"
  | "hazard"
  | "pickup"
  | "vfx"
  | "indicator";

export type Facing = "se" | "sw" | "ne" | "nw";

export interface WorldBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface PresentationEntity {
  readonly id: EntityId | string | number;
  readonly kind: PresentationEntityKind;
  readonly layer: RenderLayer;
  readonly layerName?: RenderLayerName;
  readonly anchor: WorldPosition;
  readonly sortAnchor?: WorldPosition;
  readonly typeBias?: number;
  readonly frame?: AssetFrameId;
  readonly animation?: string;
  readonly facing?: Facing;
  readonly visible?: boolean;
  readonly opacity?: number;
  readonly footprint?: { readonly width: number; readonly height: number };
  readonly stateToken?: string;
  readonly paletteSwap?: string;
}

export interface FocusedPlotReadModel {
  readonly target: { readonly x: number; readonly y: number };
  readonly contextualVerb: string;
  readonly reachable: boolean;
  readonly selectedSeed?: string;
  readonly channel?: { readonly progress: number; readonly durationTicks: number };
  /** The authority has verified a healthy plant at this focus; a held intent may uproot it. */
  readonly healthyUprootAvailable?: boolean;
  /**
   * Mirror of the kernel's single-tile device footprint rule for this target, so the Bench can
   * say whether the faced tile would take a device instead of only naming its coordinates. The
   * kernel remains the sole validator (world_tree additionally checks its 2×2 footprint there).
   */
  readonly devicePlacement?: "valid" | "occupied" | "locked" | "unsuitable";
  /**
   * Hazard counterplay on the faced plant (FAB4-006): tend squashes aphids for a Bloom
   * bounty / shoos a pending crow peck. This mirrors the kernel's tend rules for display
   * only; the kernel remains the sole validator and the sole payer of the bounty.
   */
  readonly hazardCounterplay?: {
    readonly kind: "aphids" | "crow";
    readonly bloomBounty?: number;
  };
}

export interface HudReadModel {
  readonly bloom: string;
  readonly amber?: string;
  readonly quota?: string;
  readonly grossHarvest?: string;
  readonly generation?: number;
  readonly vitalityMilli: number;
  readonly phase?: string;
  readonly phaseLabel?: string;
  readonly phaseSecondsRemaining?: number;
  readonly quotaProgressBps?: number;
  /** True while the season is still running and gross harvest has met the quota - the bell is available. */
  readonly quotaMet?: boolean;
  readonly quotaGraceBps?: number;
  readonly rotTiles?: number;
  readonly witheredPlants?: number;
  readonly growingPlants?: number;
  readonly maturePlants?: number;
  readonly harvestRatePerSecond?: string;
  readonly activeHazards: readonly string[];
  readonly eventSequence?: EventSequence;
}

export interface PlayerRunReadModel {
  readonly id: number;
  readonly connected: boolean;
  readonly afk: boolean;
  readonly shelved: boolean;
  readonly left: boolean;
  readonly amber: string;
  readonly canCharges: number;
  readonly cards: readonly string[];
  readonly bloomHarvested: string;
  readonly plantsRescued: number;
  readonly rotShoveled: number;
  readonly tierThreeOrHigherHarvests: number;
  readonly withersDuringHail: number;
  readonly carriedPickup: boolean;
}

export interface HazardReadModel {
  readonly id: number;
  readonly contentId: string;
  readonly phase: "telegraph" | "active" | "resolved" | string;
  readonly secondsUntilStart?: number;
  readonly secondsUntilEnd?: number;
  readonly targetCount: number;
  readonly hailImpactSeconds?: number;
}

export interface TeamDeviceReadModel {
  readonly entityId: number;
  readonly contentId: string;
  readonly placedByPlayerId: number;
  readonly secondsUntilRecharge?: number;
  readonly temporary: boolean;
  readonly pendingUndo?: boolean;
}

export interface ExpansionReadModel {
  readonly id: number;
  readonly biomeId: string;
  readonly purchased: boolean;
  readonly purchaseIndex: number;
  readonly tileCount: number;
}

export interface RecentRunEventReadModel {
  readonly sequence: number;
  readonly tick: number;
  readonly kind: string;
  readonly detail?: string;
  readonly contentId?: string;
  readonly amount?: string;
  readonly playerId?: number;
  readonly tile?: { readonly x: number; readonly y: number };
}

export interface DraftReadModel {
  readonly generation: number;
  readonly cards: readonly string[];
  readonly rerollsUsed: number;
  readonly freeRerollsRemaining: number;
  readonly secondsRemaining?: number;
  readonly resolved?: boolean;
}

export interface RunOutcomeReadModel {
  readonly kind: "won" | "collapsed";
  readonly generation: number;
  readonly grossBloom: string;
  readonly unlockFacts: readonly string[];
  readonly plants: readonly string[];
  readonly cards: readonly string[];
  readonly biomes: readonly string[];
  readonly hazards: readonly string[];
  readonly phase?: string;
  readonly reason?: string;
  readonly players?: readonly PlayerRunReadModel[];
  readonly seedCategory?: string;
  readonly dailyIdentity?: string;
}

export interface OwnedDeviceReadModel {
  readonly entityId: number;
  readonly contentId: string;
}

export interface LargeSpendUndoReadModel {
  readonly id: number;
  readonly kind: "device" | "expansion";
  readonly cost: string;
  readonly secondsRemaining: number;
}

export interface PresentationReadModel {
  readonly kind: "presentation";
  readonly schemaRevision: number;
  readonly runId?: RunId;
  readonly tick: Tick | number;
  readonly localPlayerId?: PlayerId;
  readonly worldBounds: WorldBounds;
  readonly entities: readonly PresentationEntity[];
  readonly biome?: string;
  readonly focusedPlot?: FocusedPlotReadModel;
  /**
   * True when the local gardener stands within the kernel's bench reach for non-quick-buy
   * purchases; undefined when the snapshot cannot answer (no local player or no bench).
   */
  readonly nearBench?: boolean;
  readonly hud?: HudReadModel;
  /** Authority-approved seed content IDs for the local run. */
  readonly availableSeedIds?: readonly string[];
  /** Authority-confirmed cards that can receive an activate-card intent. */
  readonly activeCardIds?: readonly string[];
  /** Authority-confirmed devices placed by the local gardener. */
  readonly ownedDevices?: readonly OwnedDeviceReadModel[];
  /** Team-visible, authority-owned friction window after a large purchase. */
  readonly largeSpendUndo?: LargeSpendUndoReadModel;
  /** Independent late-join card hands belonging to the local gardener. */
  readonly catchUpOffers?: readonly (readonly string[])[];
  readonly teamDevices?: readonly TeamDeviceReadModel[];
  readonly players?: readonly PlayerRunReadModel[];
  readonly hazards?: readonly HazardReadModel[];
  readonly expansions?: readonly ExpansionReadModel[];
  readonly recentEvents?: readonly RecentRunEventReadModel[];
  readonly currentBiome?: string;
  readonly draft?: DraftReadModel;
  readonly outcome?: RunOutcomeReadModel;
  readonly urgentTargets: readonly WorldPosition[];
}

export const DEFAULT_WORLD_BOUNDS: WorldBounds = {
  minX: -16,
  maxX: 16,
  minY: -16,
  maxY: 16
};

export const EMPTY_PRESENTATION_READ_MODEL: PresentationReadModel = {
  kind: "presentation",
  schemaRevision: 1,
  tick: 0,
  worldBounds: DEFAULT_WORLD_BOUNDS,
  entities: [],
  urgentTargets: []
};

function layerForKind(kind: PresentationEntityKind): RenderLayer {
  switch (kind) {
    case "ground":
      return RENDER_LAYERS.ground;
    case "plot":
      return RENDER_LAYERS["plot-overlay"];
    case "vfx":
    case "indicator":
      return RENDER_LAYERS["above-object"];
    default:
      return RENDER_LAYERS.anchored;
  }
}

/**
 * Foundation snapshots intentionally contain only a minimal read model. This adapter keeps the
 * renderer honest: missing world entities remain absent instead of being synthesized as art.
 * Richer simulation snapshots can be mapped into PresentationReadModel at convergence.
 */
export function presentationFromSnapshot(
  snapshot: SnapshotEnvelope,
  options: {
    readonly worldBounds?: WorldBounds;
    readonly localPlayerId?: PlayerId;
  } = {}
): PresentationReadModel {
  const state = snapshot.state;
  const lastIntent = state.lastAcceptedIntent;
  const focusedPlot = lastIntent === undefined
    ? undefined
    : {
        target: lastIntent.target,
        contextualVerb: state.contextualVerb,
        reachable: true,
        selectedSeed: lastIntent.selectedSeed
      };

  return {
    kind: "presentation",
    schemaRevision: snapshot.snapshotSchemaRevision,
    runId: state.runId,
    tick: snapshot.tick,
    ...(options.localPlayerId === undefined ? {} : { localPlayerId: options.localPlayerId }),
    worldBounds: options.worldBounds ?? DEFAULT_WORLD_BOUNDS,
    entities: [],
    ...(focusedPlot === undefined ? {} : { focusedPlot }),
    hud: {
      bloom: state.sharedBloom,
      vitalityMilli: state.vitalityMilli,
      activeHazards: []
    },
    urgentTargets: []
  };
}

export function withEntityLayer(entity: Omit<PresentationEntity, "layer">): PresentationEntity {
  return { ...entity, layer: layerForKind(entity.kind) };
}
