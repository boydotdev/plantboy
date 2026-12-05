import type {
  AuthorityMode,
  BiomeContentId,
  CardContentId,
  ContentRevision,
  DeviceContentId,
  HazardContentId,
  NormalizedSeed,
  RunId,
  PlantContentId,
  TuningRevision
} from "@plantboy/contracts";
import type { CardRarity, ContentTag } from "@plantboy/content";
import type { RandomStreamState } from "./random.js";

export type SeedCategory = "first" | "random" | "daily" | "shared";
export type StartingLoadout = "sproutling" | "radish" | "puffbean" | "rich_kid";
export type RunPhase = "active" | "golden_hour" | "draft" | "festival" | "won" | "endless" | "collapsed";
export type PlantCondition = "growing" | "thirsty" | "wilting" | "withered" | "mature";
export type TileKind = "ground" | "plot" | "well" | "bench";
export type ResourceKind = "reed_clump" | "sun_baked_clay" | "mushroom_ring" | "ice_crystal" | "ember_vent";
export type DeviceOrientation = "north" | "east" | "south" | "west";
export type ActionKind = "plant" | "water" | "tend" | "harvest" | "uproot" | "clean_rot" | "refill" | "repack" | "haul" | "stomp_mole";

export interface TileCoordinate {
  readonly x: number;
  readonly y: number;
}

export interface RunPlayerConfig {
  readonly playerId: number;
  readonly joinOrdinal?: number;
  readonly streamId?: string;
  readonly unlockedContentIds?: readonly string[];
}

export interface CreateRunOptions {
  readonly mode: AuthorityMode;
  readonly seed: string;
  /** Authority-generated identity for outcome persistence; it never affects simulation rolls. */
  readonly runId?: string;
  readonly seedCategory?: SeedCategory;
  readonly firstRun?: boolean;
  readonly players?: readonly RunPlayerConfig[];
  readonly unlockedContentIds?: readonly string[];
  readonly startingLoadout?: StartingLoadout;
}

export interface TileState extends TileCoordinate {
  readonly id: number;
  kind: TileKind;
  biomeId: BiomeContentId;
  elevation: number;
  expansionGroupId?: number | undefined;
  locked: boolean;
  rotLevel: 0 | 1 | 2 | 3;
  rotSpreadAtGardenTick?: number | undefined;
  /** Weeds are a distinct, reversible growth-pressure state rather than visual decoration. */
  weed: boolean;
  resource?: ResourceKind | undefined;
  molehill: boolean;
  /** Gnawer Mole contract: tap a hill twice before the separate stomp is available. */
  molehillTaps: number;
  plantId?: number | undefined;
  lastPlantContentId?: PlantContentId | undefined;
  deviceId?: number | undefined;
}

export interface ExpansionGroup {
  readonly id: number;
  readonly tileIds: readonly number[];
  readonly biomeId: BiomeContentId;
  purchased: boolean;
  purchaseIndex: number;
}

export interface GardenMap {
  readonly tiles: TileState[];
  readonly expansionGroups: ExpansionGroup[];
  readonly width: number;
  readonly height: number;
}

export interface ActionChannel {
  readonly kind: ActionKind;
  readonly target: TileCoordinate;
  readonly startedGardenTick: number;
  readonly finishesGardenTick: number;
  readonly seedId?: PlantContentId;
  readonly deviceId?: number;
  readonly orientation?: DeviceOrientation;
  readonly quickBuy?: boolean;
  /** Set only by the explicit hold-to-uproot intent after the authority verifies a healthy plant. */
  readonly healthyUproot?: boolean;
}

export interface PendingContextualAction {
  readonly verb: ActionKind;
  readonly target: TileCoordinate;
  readonly seedId?: PlantContentId;
  readonly quickBuy?: boolean;
}

/**
 * A contextual press received while an action channel is running. The verb is deliberately not
 * stored: the intent is re-evaluated against authoritative state when the channel completes.
 */
export interface QueuedContextualIntent {
  readonly target: TileCoordinate;
  readonly seedId?: PlantContentId;
  readonly quickBuy?: boolean;
}

/** A short-lived authority projection of the tile directly faced by a gardener. */
export interface ContextualFocus {
  readonly target: TileCoordinate;
  readonly verb?: ActionKind;
  readonly healthyUprootAvailable: boolean;
}

export interface RunPlayer {
  readonly id: number;
  readonly joinOrdinal: number;
  readonly streamId: string;
  x: number;
  y: number;
  moveX: -1 | 0 | 1;
  moveY: -1 | 0 | 1;
  /** Analog movement scale in basis points (1..10000); keyboard and full stick deflection use 10000. */
  moveMagnitudeBps: number;
  facing: DeviceOrientation;
  canCharges: number;
  connected: boolean;
  left: boolean;
  afk: boolean;
  afkSinceTick?: number | undefined;
  wakeRampStartedTick?: number | undefined;
  shelved: boolean;
  disconnectedAtTick?: number | undefined;
  lastInputTick: number;
  lastClientSequence: number;
  amber: bigint;
  cards: CardContentId[];
  readonly catchUpOffers: CardContentId[][];
  cardCooldowns: CardCooldown[];
  action?: ActionChannel | undefined;
  pendingContextual?: PendingContextualAction | undefined;
  /** A contextual press buffered during the current channel; it fires when the channel completes. */
  queuedContextual?: QueuedContextualIntent | undefined;
  /** Garden tick when sustained movement began during the current channel; cancels after the grace period. */
  channelMoveGraceSinceGardenTick?: number | undefined;
  contextualFocus?: ContextualFocus | undefined;
  autoStepTarget?: TileCoordinate | undefined;
  carriedPickupId?: number | undefined;
  /** True only while the player is actively holding Hail Parasol without moving. */
  parasolHeld: boolean;
  parasolUntilGardenTick: number;
  handHarvestCount: number;
  readonly healthyUprootTicks: number[];
  readonly freeSeeds: PlantContentId[];
  rarePickPity: number;
  rotAlchemyNextGardenTick: number;
  chimeNextGardenTick: number;
  generatedStats: PlayerRunStats;
}

export interface CardCooldown {
  readonly cardId: CardContentId;
  availableGardenTick: number;
  usedGeneration: number;
}

export interface PlayerRunStats {
  bloomHarvested: bigint;
  plantsRescued: number;
  rotShoveled: number;
  tierThreeOrHigherHarvests: number;
  withersDuringHail: number;
}

export interface PlantState {
  readonly id: number;
  readonly contentId: PlantContentId;
  readonly plantedByPlayerId: number;
  readonly tileId: number;
  readonly seedCostPaid: bigint;
  readonly plantedGardenTick: number;
  condition: PlantCondition;
  growthTicks: number;
  growthRemainderBps: number;
  waterGateIndex: number;
  marshAutoWaterUsed: boolean;
  dripAutoWaterUsed: boolean;
  thirstyAtGardenTick?: number | undefined;
  wiltAtGardenTick?: number | undefined;
  witherAtGardenTick?: number | undefined;
  huskRotAtGardenTick?: number | undefined;
  handTended: boolean;
  overplanterCleanse: boolean;
  yieldPenaltyBps: number;
  aphids: number;
  crowPeckAtGardenTick?: number | undefined;
  lastWaterWasManual: boolean;
}

export interface DeviceState {
  readonly id: number;
  readonly contentId: DeviceContentId | "pocket_sprinkler" | "world_tree";
  readonly tileId: number;
  readonly footprintTileIds: readonly number[];
  readonly placedByPlayerId: number;
  readonly purchaseIndex: number;
  orientation: DeviceOrientation;
  nextActGardenTick: number;
  expiresGardenTick?: number | undefined;
  rechargeGardenTick: number;
  storedRot: boolean;
  /** Barrow Bot's physical position/cargo are authoritative and checkpointed. */
  barrowX?: number | undefined;
  barrowY?: number | undefined;
  carriedPickupId?: number | undefined;
}

export interface PickupState {
  readonly id: number;
  readonly kind: "moonmelon" | "hazard_salvage";
  readonly sourcePlantId?: number;
  readonly tileId: number;
  readonly bloomValue: bigint;
  readonly harvestedByPlayerId: number;
  carriedByPlayerId?: number | undefined;
  carriedByDeviceId?: number | undefined;
}

export type HazardPhase = "telegraph" | "active" | "resolved";

export interface HazardState {
  readonly id: number;
  readonly contentId: HazardContentId;
  readonly targetTileIds: readonly number[];
  readonly createdGardenTick: number;
  startsGardenTick: number;
  endsGardenTick: number;
  phase: HazardPhase;
  affectedPlantIds: number[];
  witherCountAtStart: number;
  hailTargetTileId?: number | undefined;
  hailImpactGardenTick?: number | undefined;
}

export interface DraftOffer {
  readonly cards: readonly CardContentId[];
  readonly rerollsUsed: number;
  readonly freeRerollsRemaining: number;
}

export interface DraftState {
  readonly generation: number;
  readonly endsTick: number;
  readonly offers: DraftPlayerOffer[];
}

export interface DraftPlayerOffer {
  readonly playerId: number;
  hand: DraftOffer;
  resolved: boolean;
  pickedCardId?: CardContentId;
}

export interface TargetLock {
  readonly target: TileCoordinate;
  readonly playerId: number;
  readonly untilGardenTick: number;
}

export interface QuotaState {
  generation: number;
  target: bigint;
  grossHarvest: bigint;
  carryover: bigint;
  consecutiveMisses: number;
  pendingGraceBps: number;
  currentGraceBps: number;
  generationEndsGardenTick: number;
  goldenHourEndsTick?: number | undefined;
  festivalEndsGardenTick?: number | undefined;
}

export interface SharedRunState {
  bloom: bigint;
  peakBloom: bigint;
  totalGrossBloomHarvested: bigint;
  vitalityMilli: number;
  phase: RunPhase;
  quota: QuotaState;
  activeGoldenHourUntilGardenTick: number;
  beaconProtectionUntilGardenTick: number;
  secondWindUsed: boolean;
  nextHazardGardenTick: number;
  hazardCountThisGeneration: number;
  lastLargeSpendUndo?: LargeSpendUndo | undefined;
  retainedTeamCards: CardContentId[];
}

export interface LargeSpendUndo {
  readonly id: number;
  readonly playerId: number;
  readonly cost: bigint;
  readonly kind: "device" | "expansion";
  readonly entityId: number;
  readonly expiresTick: number;
}

export type TelemetryKind = "run_start" | "gen_end" | "wilt" | "wither" | "draft" | "purchase" | "death" | "win" | "disconnect" | "reconnect";

export interface TelemetryEvent {
  readonly kind: TelemetryKind;
  readonly tick: number;
  readonly generation: number;
  readonly playerCount: number;
  readonly fields: Readonly<Record<string, string | number>>;
}

export type RunEventKind =
  | "command_accepted"
  | "command_rejected"
  | "action_started"
  | "action_completed"
  | "plant_state_changed"
  | "plant_harvested"
  | "plant_withered"
  | "rot_spread"
  | "purchase"
  | "refund"
  | "hazard_telegraph"
  | "hazard_started"
  | "hazard_resolved"
  | "draft_offered"
  | "draft_resolved"
  | "generation_started"
  | "generation_resolved"
  | "vitality_changed"
  | "festival_started"
  | "run_won"
  | "run_collapsed"
  | "almanac_fact";

export interface RunEvent {
  readonly sequence: number;
  readonly tick: number;
  readonly kind: RunEventKind;
  readonly playerId?: number;
  readonly entityId?: number;
  readonly contentId?: string;
  readonly tile?: TileCoordinate;
  readonly amount?: bigint;
  readonly detail?: string;
}

export interface AlmanacState {
  plantMatured: PlantContentId[];
  cardsPicked: CardContentId[];
  biomesVisited: BiomeContentId[];
  hazardsSurvived: HazardContentId[];
  hailstormGenSixZeroWithers: boolean;
  unlockFacts: string[];
}

export interface RunState {
  readonly schemaRevision: number;
  readonly runId: RunId;
  readonly normalizedSeed: NormalizedSeed;
  readonly seedCategory: SeedCategory;
  readonly startingLoadout: StartingLoadout;
  readonly mode: AuthorityMode;
  readonly contentRevision: ContentRevision;
  readonly tuningRevision: TuningRevision;
  tick: number;
  gardenTick: number;
  idCounter: number;
  eventSequence: number;
  commandSequence: number;
  readonly streams: RandomStreamState[];
  readonly map: GardenMap;
  readonly players: RunPlayer[];
  readonly plants: PlantState[];
  readonly devices: DeviceState[];
  readonly hazards: HazardState[];
  readonly pickups: PickupState[];
  readonly targetLocks: TargetLock[];
  readonly queuedCommands: QueuedRunCommand[];
  readonly events: RunEvent[];
  readonly telemetry: TelemetryEvent[];
  readonly almanac: AlmanacState;
  readonly unlockedContentIds: readonly string[];
  readonly unlockedTiers: number[];
  draft?: DraftState | undefined;
  readonly shared: SharedRunState;
}

export interface CommandBase {
  readonly commandId: string;
  readonly playerId: number;
  readonly clientSequence: number;
  readonly effectiveTick?: number;
}

export interface MoveCommand extends CommandBase {
  readonly kind: "move";
  readonly moveX: -1 | 0 | 1;
  readonly moveY: -1 | 0 | 1;
  /** Optional analog magnitude in basis points (1..10000); absent means full speed. */
  readonly magnitudeBps?: number;
}

export interface ContextualRunCommand extends CommandBase {
  readonly kind: "contextual";
  readonly target: TileCoordinate;
  readonly selectedSeed?: PlantContentId;
  readonly quickBuy?: boolean;
  /** A hold channel request, not a claimed gameplay verb. */
  readonly healthyUproot?: "start" | "cancel";
}

export interface BuyDeviceCommand extends CommandBase {
  readonly kind: "buy_device";
  readonly deviceId: DeviceContentId;
  readonly target: TileCoordinate;
  readonly orientation?: DeviceOrientation;
  readonly quickBuy?: boolean;
}

export interface BuyExpansionCommand extends CommandBase {
  readonly kind: "buy_expansion";
  readonly expansionGroupId: number;
  readonly quickBuy?: boolean;
}

export interface RepackDeviceCommand extends CommandBase {
  readonly kind: "repack_device";
  readonly deviceEntityId: number;
  readonly target: TileCoordinate;
  readonly orientation?: DeviceOrientation;
}

export interface ActivateDeviceCommand extends CommandBase {
  readonly kind: "activate_device";
  readonly deviceEntityId: number;
}

export interface DraftPickCommand extends CommandBase {
  readonly kind: "draft_pick";
  readonly cardId: CardContentId;
}

export interface DraftRerollCommand extends CommandBase {
  readonly kind: "draft_reroll";
}

export interface DraftSkipCommand extends CommandBase {
  readonly kind: "draft_skip";
}

export interface CatchUpPickCommand extends CommandBase {
  readonly kind: "catchup_pick";
  readonly offerIndex: number;
  readonly cardId: CardContentId;
}

export interface ActivateCardCommand extends CommandBase {
  readonly kind: "activate_card";
  readonly cardId: CardContentId;
  readonly target?: TileCoordinate;
}

export interface ConnectionCommand extends CommandBase {
  readonly kind: "connection";
  readonly connected: boolean;
}

/** Explicit leave is distinct from a reconnectable transport disconnect. */
export interface LeaveRunCommand extends CommandBase {
  readonly kind: "leave";
}

export interface ChooseEndlessCommand extends CommandBase {
  readonly kind: "choose_endless";
}

export interface UndoLargeSpendCommand extends CommandBase {
  readonly kind: "undo_large_spend";
  readonly undoId: number;
}

/** Hailstorm's stationary hold stance. Release is explicit so the server never infers a hold from key repeat. */
export interface ParasolCommand extends CommandBase {
  readonly kind: "parasol";
  readonly holding: boolean;
}

/**
 * Player agency over the season clock: once the quota is met, any connected gardener may ring
 * the season bell to end the season now (golden hour then draft) instead of farming the clock
 * out. Surplus farming stays a choice - ringing just makes "done" explicit.
 */
export interface RingSeasonBellCommand extends CommandBase {
  readonly kind: "ring_season_bell";
}

export type RunCommand =
  | MoveCommand
  | ContextualRunCommand
  | BuyDeviceCommand
  | BuyExpansionCommand
  | RepackDeviceCommand
  | ActivateDeviceCommand
  | DraftPickCommand
  | DraftRerollCommand
  | DraftSkipCommand
  | CatchUpPickCommand
  | ActivateCardCommand
  | ConnectionCommand
  | LeaveRunCommand
  | ChooseEndlessCommand
  | UndoLargeSpendCommand
  | ParasolCommand
  | RingSeasonBellCommand;

export interface QueuedRunCommand {
  readonly command: RunCommand;
  readonly effectiveTick: number;
  readonly playerJoinOrdinal: number;
  readonly acceptedSequence: number;
}

export type CommandRejectReason =
  | "run_not_active"
  | "unknown_player"
  | "shelved_player"
  | "out_of_order"
  | "invalid_effective_tick"
  | "invalid_target"
  | "locked_target"
  | "out_of_range"
  | "invalid_state"
  | "insufficient_bloom"
  | "insufficient_amber"
  | "unknown_content"
  | "not_offered"
  | "cooldown"
  | "capacity"
  | "unavailable";

export interface CommandSubmission {
  readonly accepted: boolean;
  readonly reason?: CommandRejectReason;
  readonly command: RunCommand;
  readonly effectiveTick?: number;
}

export interface TickResult {
  readonly state: RunState;
  readonly events: readonly RunEvent[];
  readonly telemetry: readonly TelemetryEvent[];
}

export interface DraftRarityWeights {
  readonly common: number;
  readonly rare: number;
  readonly epic: number;
  readonly legendary: number;
}

export interface RunOutcomeFacts {
  readonly won: boolean;
  readonly endless: boolean;
  readonly generationReached: number;
  readonly grossBloom: bigint;
  readonly almanac: AlmanacState;
  readonly unlockFacts: readonly string[];
  readonly telemetry: readonly TelemetryEvent[];
}

export interface SnapshotPlant {
  readonly id: number;
  readonly contentId: PlantContentId;
  readonly tileId: number;
  readonly condition: PlantCondition;
  readonly growthTicks: number;
  readonly waterGateIndex: number;
}

export interface CompactRunReadModel {
  readonly kind: "plantboy_run";
  readonly tick: number;
  readonly gardenTick: number;
  readonly phase: RunPhase;
  readonly generation: number;
  readonly quota: string;
  readonly grossHarvest: string;
  readonly bloom: string;
  readonly vitalityMilli: number;
  readonly plants: readonly SnapshotPlant[];
}

export interface DraftDrawContext {
  readonly player: RunPlayer;
  readonly generation: number;
  readonly preferredTag?: ContentTag;
  readonly requiredRarity?: CardRarity;
}
