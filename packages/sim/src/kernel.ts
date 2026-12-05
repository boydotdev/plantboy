import {
  CONTENT_CATALOG,
  CONTENT_TUNING,
  availablePlants,
  cardDefinition,
  plantDefinition
} from "@plantboy/content";
import { plantContentId } from "@plantboy/contracts";
import { nextWalkStep } from "./navigation.js";
import { BASIS_POINTS, chebyshevDistance, fixedToTile, roundHalfUp } from "./fixed.js";
import {
  bloomBankInterest,
  canSpendBloom,
  creditBloom,
  deviceCost,
  expansionCost,
  huskUprootRefund,
  quotaForGeneration,
  seedCostForPlant,
  spendBloom,
  tierUnlockFee
} from "./economy.js";
import {
  activateBloomBeacon,
  advanceDevices,
  createDevice,
  moveDevice,
  storeRotInNearbyCompost
} from "./devices.js";
import {
  beginDraft,
  draftPick,
  draftReroll,
  draftSkip,
  pickLateJoinCatchUpCard,
  isDraftResolved,
  resolveExpiredDrafts
} from "./draft.js";
import { applyBlight, advanceHazards, scheduleHazardsForGeneration, shooHazards, stompMolehill } from "./hazards.js";
import { bankPickup, harvestConnectedMaturePlants, harvestPlant } from "./harvest.js";
import type {
  ActivateCardCommand,
  ActionChannel,
  ActionKind,
  BuyDeviceCommand,
  BuyExpansionCommand,
  CommandRejectReason,
  CommandSubmission,
  ConnectionCommand,
  ContextualRunCommand,
  CreateRunOptions,
  DeviceOrientation,
  LeaveRunCommand,
  MoveCommand,
  QueuedRunCommand,
  RepackDeviceCommand,
  RunCommand,
  RunOutcomeFacts,
  RunPlayer,
  RunState,
  TickResult,
  TileCoordinate,
  TileState
} from "./model.js";
import {
  addFact,
  createRunState,
  deviceById,
  emitEvent,
  emitTelemetry,
  findTile,
  hasCard,
  hasTeamCard,
  playerById,
  sortedPlants,
  tileById
} from "./state.js";
import {
  clearAllRotAndHusks,
  clearRot,
  clearWeed,
  createPlant,
  isPlantMature,
  plantAtTile,
  removePlant,
  tryTwinSeed,
  waterPlant,
  advancePlants
} from "./plants.js";
import { drawChanceBps, randomStreamByLabel } from "./random.js";

const MAX_COMMAND_LOOKAHEAD_TICKS = 20;
const DEVICE_ORIENTATIONS: ReadonlySet<DeviceOrientation> = new Set<DeviceOrientation>(["north", "east", "south", "west"]);

function isSafeCoordinate(value: unknown): value is TileCoordinate {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as { readonly x?: unknown; readonly y?: unknown };
  return Number.isSafeInteger(candidate.x) && Number.isSafeInteger(candidate.y);
}

function isSafeOrientation(value: unknown): value is DeviceOrientation | undefined {
  return value === undefined || (typeof value === "string" && DEVICE_ORIENTATIONS.has(value as DeviceOrientation));
}

function hasSafeTarget(command: { readonly target: unknown }): boolean {
  return isSafeCoordinate(command.target);
}

/** Reject malformed runtime input before it can create an unbounded or NaN-bearing state. */
function isValidCommandShape(command: RunCommand): boolean {
  if (!Number.isSafeInteger(command.playerId) || command.playerId <= 0 || typeof command.commandId !== "string" || command.commandId.length === 0) {
    return false;
  }
  switch (command.kind) {
    case "move":
      return Number.isSafeInteger(command.moveX) && Number.isSafeInteger(command.moveY) && Math.abs(command.moveX) <= 1 && Math.abs(command.moveY) <= 1 &&
        (command.magnitudeBps === undefined || (Number.isSafeInteger(command.magnitudeBps) && command.magnitudeBps >= 1 && command.magnitudeBps <= 10_000));
    case "contextual":
      return hasSafeTarget(command) &&
        (command.selectedSeed === undefined || typeof command.selectedSeed === "string") &&
        (command.healthyUproot === undefined || command.healthyUproot === "start" || command.healthyUproot === "cancel");
    case "buy_device":
      return hasSafeTarget(command) && isSafeOrientation(command.orientation);
    case "buy_expansion":
      return Number.isSafeInteger(command.expansionGroupId) && command.expansionGroupId > 0;
    case "repack_device":
      return Number.isSafeInteger(command.deviceEntityId) && command.deviceEntityId > 0 && hasSafeTarget(command) && isSafeOrientation(command.orientation);
    case "activate_device":
      return Number.isSafeInteger(command.deviceEntityId) && command.deviceEntityId > 0;
    case "catchup_pick":
      return Number.isSafeInteger(command.offerIndex) && command.offerIndex >= 0;
    case "activate_card":
      return command.target === undefined || isSafeCoordinate(command.target);
    case "connection":
      return typeof command.connected === "boolean";
    case "undo_large_spend":
      return Number.isSafeInteger(command.undoId) && command.undoId >= 0;
    case "parasol":
      return typeof command.holding === "boolean";
    case "draft_pick":
    case "draft_reroll":
    case "draft_skip":
    case "leave":
    case "choose_endless":
    case "ring_season_bell":
      return true;
  }
}

function commandReject(state: RunState, command: RunCommand, reason: CommandRejectReason): void {
  emitEvent(state, "command_rejected", { playerId: command.playerId, detail: `${command.kind}:${reason}` });
}

function permittedPhaseForCommand(state: RunState, command: RunCommand): boolean {
  if (command.kind === "connection") {
    return state.shared.phase !== "collapsed";
  }
  if (command.kind === "leave") {
    return state.shared.phase !== "collapsed";
  }
  if (command.kind === "draft_pick" || command.kind === "draft_reroll" || command.kind === "draft_skip") {
    return state.shared.phase === "draft";
  }
  if (command.kind === "choose_endless") {
    return state.shared.phase === "won";
  }
  if (command.kind === "catchup_pick") {
    return state.shared.phase !== "collapsed";
  }
  return state.shared.phase === "active" || state.shared.phase === "endless" || state.shared.phase === "festival";
}

function wakePlayer(state: RunState, player: RunPlayer): void {
  if (player.afk || player.shelved) {
    player.afk = false;
    player.shelved = false;
    player.wakeRampStartedTick = state.gardenTick;
  }
  player.lastInputTick = state.tick;
}

/**
 * Validates only the transport-independent envelope here. Gameplay state checks happen on the
 * effective tick, after deterministic ordering, so solo and server authorities agree exactly.
 */
export function submitRunCommand(state: RunState, command: RunCommand): CommandSubmission {
  if (!isValidCommandShape(command)) {
    return { accepted: false, reason: "invalid_state", command };
  }
  const player = playerById(state, command.playerId);
  if (player === undefined) {
    return { accepted: false, reason: "unknown_player", command };
  }
  if (player.left || (!player.connected && !(command.kind === "connection" && command.connected))) {
    return { accepted: false, reason: "shelved_player", command };
  }
  if (!permittedPhaseForCommand(state, command)) {
    return { accepted: false, reason: "run_not_active", command };
  }
  if (!Number.isSafeInteger(command.clientSequence) || command.clientSequence <= player.lastClientSequence) {
    return { accepted: false, reason: "out_of_order", command };
  }
  const effectiveTick = command.effectiveTick ?? state.tick + 1;
  if (!Number.isSafeInteger(effectiveTick) || effectiveTick <= state.tick || effectiveTick > state.tick + MAX_COMMAND_LOOKAHEAD_TICKS) {
    return { accepted: false, reason: "invalid_effective_tick", command };
  }
  if (state.queuedCommands.length >= CONTENT_TUNING.multiplayer.maxQueuedCommands) {
    return { accepted: false, reason: "capacity", command };
  }
  player.lastClientSequence = command.clientSequence;
  if (command.kind !== "connection" || command.connected) {
    wakePlayer(state, player);
  }
  state.commandSequence += 1;
  state.queuedCommands.push({
    command,
    effectiveTick,
    playerJoinOrdinal: player.joinOrdinal,
    acceptedSequence: state.commandSequence
  });
  emitEvent(state, "command_accepted", { playerId: command.playerId, detail: `${command.kind}@${effectiveTick}` });
  return { accepted: true, command, effectiveTick };
}

function targetLocked(state: RunState, target: TileCoordinate, playerId: number): boolean {
  return state.targetLocks.some((lock) => lock.playerId !== playerId && lock.untilGardenTick > state.gardenTick && lock.target.x === target.x && lock.target.y === target.y);
}

function releasePlayerTargetLocks(state: RunState, playerId: number): void {
  for (let index = state.targetLocks.length - 1; index >= 0; index -= 1) {
    if (state.targetLocks[index]?.playerId === playerId) {
      state.targetLocks.splice(index, 1);
    }
  }
}

function cancelAction(state: RunState, player: RunPlayer, detail: string): void {
  player.channelMoveGraceSinceGardenTick = undefined;
  if (player.action === undefined && player.pendingContextual === undefined && player.queuedContextual === undefined) {
    return;
  }
  player.action = undefined;
  player.pendingContextual = undefined;
  player.queuedContextual = undefined;
  player.autoStepTarget = undefined;
  releasePlayerTargetLocks(state, player.id);
  emitEvent(state, "action_completed", { playerId: player.id, detail });
}

function playerReach(state: RunState, player: RunPlayer): number {
  return hasCard(state, player, "long_arms") ? CONTENT_TUNING.movement.longArmsReachTiles : CONTENT_TUNING.movement.baseReachTiles;
}

function isInRange(state: RunState, player: RunPlayer, target: TileCoordinate): boolean {
  return chebyshevDistance(fixedToTile(player.x), fixedToTile(player.y), target.x, target.y) <= playerReach(state, player);
}

function actionDuration(state: RunState, action: ActionKind, target: TileState): number {
  switch (action) {
    case "plant":
      return CONTENT_TUNING.actions.plantTicks;
    case "water":
      return CONTENT_TUNING.actions.waterTicks;
    case "harvest":
      return CONTENT_TUNING.actions.harvestTicks;
    case "uproot": {
      const plant = plantAtTile(state, target);
      return plant?.condition === "withered" ? CONTENT_TUNING.actions.uprootHuskTicks : CONTENT_TUNING.actions.uprootHealthyTicks;
    }
    case "clean_rot":
      return CONTENT_TUNING.actions.cleanRotTicks;
    case "refill":
      return CONTENT_TUNING.actions.refillTicks;
    case "repack":
      return CONTENT_TUNING.actions.repackTicks;
    case "haul":
      return CONTENT_TUNING.actions.harvestTicks;
    case "tend":
    case "stomp_mole":
      return 1;
  }
}

function beginAction(
  state: RunState,
  player: RunPlayer,
  kind: ActionKind,
  target: TileState,
  options: Pick<ActionChannel, "seedId" | "deviceId" | "orientation" | "quickBuy" | "healthyUproot"> = {}
): boolean {
  if (player.action !== undefined || targetLocked(state, target, player.id)) {
    return false;
  }
  const duration = actionDuration(state, kind, target);
  player.action = {
    kind,
    target: { x: target.x, y: target.y },
    startedGardenTick: state.gardenTick,
    finishesGardenTick: state.gardenTick + duration,
    ...options
  };
  state.targetLocks.push({ target: { x: target.x, y: target.y }, playerId: player.id, untilGardenTick: state.gardenTick + duration });
  emitEvent(state, "action_started", { playerId: player.id, tile: { x: target.x, y: target.y }, detail: kind });
  return true;
}

/**
 * The contextual verb is an authority decision. Clients submit only a target and (when relevant)
 * a seed preference, so a stale focus card can never turn into a forged harvest/water action.
 */
export function contextualVerbFor(state: RunState, player: RunPlayer, target: TileState): ActionKind | undefined {
  if (target.locked) {
    return undefined;
  }
  if (target.rotLevel > 0) {
    return "clean_rot";
  }
  if (target.molehill) {
    return target.molehillTaps >= 2 ? "stomp_mole" : "tend";
  }
  if (target.weed) {
    return "tend";
  }
  if (target.resource === "reed_clump" || target.resource === "mushroom_ring" || target.resource === "ice_crystal") {
    return "tend";
  }
  if (target.kind === "well") {
    return "refill";
  }
  if (target.kind === "bench" && player.carriedPickupId !== undefined) {
    return "haul";
  }
  if (state.pickups.some((pickup) => pickup.tileId === target.id && pickup.carriedByPlayerId === undefined && pickup.carriedByDeviceId === undefined)) {
    return "haul";
  }
  const plant = plantAtTile(state, target);
  if (plant === undefined) {
    return target.kind === "plot" && target.deviceId === undefined ? "plant" : undefined;
  }
  // Pests must be removable even when they have frozen a thirsty plant's growth.
  if (plant.aphids > 0 || plant.crowPeckAtGardenTick !== undefined) return "tend";
  switch (plant.condition) {
    case "mature": return "harvest";
    case "thirsty":
    case "wilting": return "water";
    case "withered": return "uproot";
    default: return "tend";
  }
}

function contextualNow(state: RunState, player: RunPlayer, command: ContextualRunCommand): boolean {
  const target = findTile(state, command.target);
  if (target === undefined) {
    return false;
  }
  if (command.healthyUproot !== undefined) {
    if (command.healthyUproot === "cancel") {
      if (
        player.action?.kind !== "uproot" ||
        player.action.healthyUproot !== true ||
        player.action.target.x !== command.target.x ||
        player.action.target.y !== command.target.y
      ) {
        return false;
      }
      cancelAction(state, player, "healthy_uproot_cancelled");
      return true;
    }
    const plant = plantAtTile(state, target);
    if (plant === undefined || plant.condition === "withered" || !isInRange(state, player, target)) {
      return false;
    }
    return beginAction(state, player, "uproot", target, { healthyUproot: true });
  }
  if (player.action !== undefined) {
    // An action channel is running: buffer this press instead of rejecting it or letting it
    // clobber the channel the player just started. It fires when the channel completes and is
    // re-evaluated against authoritative state at that moment.
    if (player.action.target.x === command.target.x && player.action.target.y === command.target.y) return true;
    player.queuedContextual = {
      target: command.target,
      ...(command.selectedSeed === undefined ? {} : { seedId: command.selectedSeed }),
      ...(command.quickBuy === undefined ? {} : { quickBuy: command.quickBuy })
    };
    return true;
  }
  const verb = contextualVerbFor(state, player, target);
  if (verb === undefined) {
    // A tile with no contextual verb is a walk request, not an invalid command: steer the
    // existing auto-step path there silently. Any stale pending contextual cancels exactly
    // as manual movement does.
    cancelAction(state, player, "movement_cancelled_channel");
    player.autoStepTarget = command.target;
    return true;
  }
  if (!isInRange(state, player, target)) {
    player.pendingContextual = {
      verb,
      target: command.target,
      ...(command.selectedSeed === undefined ? {} : { seedId: command.selectedSeed }),
      ...(command.quickBuy === undefined ? {} : { quickBuy: command.quickBuy })
    };
    player.autoStepTarget = command.target;
    return true;
  }
  return beginAction(state, player, verb, target, {
    ...(command.selectedSeed === undefined ? {} : { seedId: command.selectedSeed }),
    ...(command.quickBuy === undefined ? {} : { quickBuy: command.quickBuy })
  });
}

function processMove(state: RunState, player: RunPlayer, command: MoveCommand): void {
  if (command.moveX !== 0 || command.moveY !== 0) {
    if (player.action === undefined) {
      cancelAction(state, player, "movement_cancelled_channel");
    } else if (player.channelMoveGraceSinceGardenTick === undefined) {
      // An active channel gets a short sustained-movement grace period instead of an instant
      // walk-cancel: a reflexive key tap right after starting a plant no longer eats it. The
      // deterministic expiry check lives in resolveMovementAndTargeting.
      player.channelMoveGraceSinceGardenTick = state.gardenTick;
    }
    // Manual steering always overrides a walk-only auto-step target, including one set
    // without an action or pending contextual for cancelAction to clear.
    player.autoStepTarget = undefined;
    player.parasolHeld = false;
    player.parasolUntilGardenTick = 0;
  } else {
    player.channelMoveGraceSinceGardenTick = undefined;
  }
  player.moveX = command.moveX;
  player.moveY = command.moveY;
  player.moveMagnitudeBps = command.moveX === 0 && command.moveY === 0 ? 10_000 : command.magnitudeBps ?? 10_000;
}

function nearBench(state: RunState, player: RunPlayer): boolean {
  const bench = state.map.tiles.find((tile) => tile.kind === "bench");
  return bench !== undefined && chebyshevDistance(fixedToTile(player.x), fixedToTile(player.y), bench.x, bench.y) <= CONTENT_TUNING.effects.benchReachTiles;
}

function recordLargeSpendUndo(state: RunState, player: RunPlayer, cost: bigint, kind: "device" | "expansion", entityId: number): void {
  if (state.shared.bloom === 0n || cost * 10_000n <= state.shared.bloom * BigInt(CONTENT_TUNING.multiplayer.largeSpendBps)) {
    return;
  }
  state.shared.lastLargeSpendUndo = {
    id: state.commandSequence,
    playerId: player.id,
    cost,
    kind,
    entityId,
    expiresTick: state.tick + CONTENT_TUNING.multiplayer.undoWindowTicks
  };
}

function buyDevice(state: RunState, player: RunPlayer, command: BuyDeviceCommand): boolean {
  const target = findTile(state, command.target);
  if (target === undefined || (!command.quickBuy && !nearBench(state, player))) {
    return false;
  }
  if (!CONTENT_CATALOG_DEVICE_IDS.has(command.deviceId)) {
    return false;
  }
  const cost = deviceCost(state, command.deviceId, command.quickBuy === true);
  if (!canSpendBloom(state, cost)) {
    return false;
  }
  const copies = state.devices.filter((device) => device.contentId === command.deviceId).length;
  const device = createDevice(state, command.deviceId, target, player.id, copies, command.orientation ?? "south");
  if (device === undefined) {
    return false;
  }
  recordLargeSpendUndo(state, player, cost, "device", device.id);
  spendBloom(state, cost);
  emitEvent(state, "purchase", { playerId: player.id, entityId: device.id, contentId: command.deviceId, amount: cost });
  emitTelemetry(state, "purchase", { item: command.deviceId, gen: state.shared.quota.generation });
  return true;
}

const CONTENT_CATALOG_DEVICE_IDS = new Set(CONTENT_CATALOG.devices.map((device) => device.id));

function buyExpansion(state: RunState, player: RunPlayer, command: BuyExpansionCommand): boolean {
  if (!command.quickBuy && !nearBench(state, player)) {
    return false;
  }
  const group = state.map.expansionGroups.find((candidate) => candidate.id === command.expansionGroupId);
  if (group === undefined || group.purchased) {
    return false;
  }
  const cost = expansionCost(state, group.id, command.quickBuy === true);
  if (!canSpendBloom(state, cost)) {
    return false;
  }
  recordLargeSpendUndo(state, player, cost, "expansion", group.id);
  spendBloom(state, cost);
  group.purchased = true;
  for (const tileId of group.tileIds) {
    const tile = tileById(state, tileId);
    if (tile !== undefined) {
      tile.locked = false;
    }
  }
  emitEvent(state, "purchase", { playerId: player.id, entityId: group.id, detail: "expansion", amount: cost });
  emitTelemetry(state, "purchase", { item: "expansion", gen: state.shared.quota.generation });
  return true;
}

function beginRepack(state: RunState, player: RunPlayer, command: RepackDeviceCommand): boolean {
  const device = deviceById(state, command.deviceEntityId);
  const target = findTile(state, command.target);
  if (device === undefined || target === undefined) {
    return false;
  }
  const deviceTile = tileById(state, device.tileId);
  if (deviceTile === undefined || !isInRange(state, player, { x: deviceTile.x, y: deviceTile.y })) {
    return false;
  }
  return beginAction(state, player, "repack", target, { deviceId: device.id, orientation: command.orientation ?? device.orientation });
}

function activateCard(state: RunState, player: RunPlayer, command: ActivateCardCommand): boolean {
  const definition = CONTENT_CATALOG.cards.find((card) => card.id === command.cardId);
  if (definition === undefined) {
    return false;
  }
  if (definition.scope === "team" ? !hasTeamCard(state, command.cardId) : !player.cards.includes(command.cardId)) {
    return false;
  }
  if (!definition.active) {
    return false;
  }
  const cooldown = player.cardCooldowns.find((entry) => entry.cardId === command.cardId);
  if (cooldown !== undefined && (cooldown.availableGardenTick > state.gardenTick || cooldown.usedGeneration === state.shared.quota.generation && definition.behavior === "golden_hour")) {
    return false;
  }
  let success = false;
  let availableGardenTick = state.gardenTick;
  switch (definition.behavior) {
    case "pocket_sprinkler": {
      const target = command.target === undefined ? undefined : findTile(state, command.target);
      if (target !== undefined) {
        success = createDevice(state, "pocket_sprinkler", target, player.id, 0, "south", state.gardenTick + CONTENT_TUNING.draft.pocketSprinklerDurationTicks) !== undefined;
        availableGardenTick = state.gardenTick + CONTENT_TUNING.draft.pocketSprinklerCooldownTicks;
      }
      break;
    }
    case "shoo":
      success = shooHazards(state, player) >= 0;
      availableGardenTick = state.gardenTick + CONTENT_TUNING.draft.shooCooldownTicks;
      break;
    case "golden_hour":
      state.shared.activeGoldenHourUntilGardenTick = state.gardenTick + CONTENT_TUNING.draft.goldenHourActiveTicks;
      success = true;
      break;
    case "world_tree_seed": {
      const target = command.target === undefined ? undefined : findTile(state, command.target);
      if (target !== undefined && !state.devices.some((device) => device.contentId === "world_tree")) {
        success = createDevice(state, "world_tree", target, player.id, 0, "south") !== undefined;
        availableGardenTick = Number.MAX_SAFE_INTEGER;
      }
      break;
    }
    default:
      break;
  }
  if (!success) {
    return false;
  }
  const index = player.cardCooldowns.findIndex((entry) => entry.cardId === command.cardId);
  const entry = { cardId: command.cardId, availableGardenTick, usedGeneration: state.shared.quota.generation };
  if (index < 0) {
    player.cardCooldowns.push(entry);
  } else {
    player.cardCooldowns[index] = entry;
  }
  emitEvent(state, "action_completed", { playerId: player.id, contentId: command.cardId, detail: "card_active" });
  return true;
}

function processConnection(state: RunState, player: RunPlayer, command: ConnectionCommand): boolean {
  if (player.left) {
    return false;
  }
  if (command.connected === player.connected) {
    return true;
  }
  player.connected = command.connected;
  if (command.connected) {
    player.shelved = false;
    player.afk = false;
    player.wakeRampStartedTick = state.gardenTick;
    player.disconnectedAtTick = undefined;
    emitTelemetry(state, "reconnect", { mode: state.mode });
  } else {
    player.afk = true;
    player.afkSinceTick = state.gardenTick;
    player.disconnectedAtTick = state.gardenTick;
    player.parasolHeld = false;
    player.parasolUntilGardenTick = 0;
    cancelAction(state, player, "disconnected");
    releaseCarriedPickup(state, player);
    emitTelemetry(state, "disconnect", { mode: state.mode });
  }
  return true;
}

function releaseCarriedPickup(state: RunState, player: RunPlayer): void {
  if (player.carriedPickupId === undefined) {
    return;
  }
  const pickup = state.pickups.find((candidate) => candidate.id === player.carriedPickupId);
  if (pickup?.carriedByPlayerId === player.id) {
    pickup.carriedByPlayerId = undefined;
  }
  player.carriedPickupId = undefined;
}

function processExplicitLeave(state: RunState, player: RunPlayer, _command: LeaveRunCommand): boolean {
  if (player.left) {
    return false;
  }
  cancelAction(state, player, "explicit_leave");
  player.parasolHeld = false;
  player.parasolUntilGardenTick = 0;
  releaseCarriedPickup(state, player);
  for (const cardId of player.cards) {
    const definition = cardDefinition(cardId);
    if (definition.scope === "team" && !state.shared.retainedTeamCards.includes(cardId)) {
      state.shared.retainedTeamCards.push(cardId);
    }
  }
  state.shared.retainedTeamCards.sort();
  player.cards.splice(0, player.cards.length);
  player.cardCooldowns.splice(0, player.cardCooldowns.length);
  player.catchUpOffers.splice(0, player.catchUpOffers.length);
  player.connected = false;
  player.left = true;
  player.afk = true;
  player.shelved = true;
  player.disconnectedAtTick = state.gardenTick;
  emitTelemetry(state, "disconnect", { mode: state.mode, explicit_leave: 1 });
  return true;
}

function undoLargeSpend(state: RunState, player: RunPlayer, undoId: number): boolean {
  const undo = state.shared.lastLargeSpendUndo;
  if (undo === undefined || undo.id !== undoId || state.tick > undo.expiresTick) {
    return false;
  }
  if (undo.kind === "device") {
    const device = deviceById(state, undo.entityId);
    if (device === undefined) {
      return false;
    }
    const tiles = device.footprintTileIds.map((tileId) => tileById(state, tileId));
    if (tiles.some((tile) => tile?.plantId !== undefined)) {
      return false;
    }
    const index = state.devices.findIndex((candidate) => candidate.id === device.id);
    if (index >= 0) {
      state.devices.splice(index, 1);
    }
    for (const tile of tiles) {
      if (tile?.deviceId === device.id) {
        tile.deviceId = undefined;
      }
    }
  } else {
    const group = state.map.expansionGroups.find((candidate) => candidate.id === undo.entityId);
    if (group === undefined || group.tileIds.some((tileId) => {
      const tile = tileById(state, tileId);
      return tile?.plantId !== undefined || tile?.deviceId !== undefined;
    })) {
      return false;
    }
    group.purchased = false;
    for (const tileId of group.tileIds) {
      const tile = tileById(state, tileId);
      if (tile !== undefined) {
        tile.locked = true;
      }
    }
  }
  creditBloom(state, undo.cost);
  state.shared.lastLargeSpendUndo = undefined;
  emitEvent(state, "refund", { playerId: player.id, amount: undo.cost, detail: "large_spend_undo" });
  return true;
}

function setParasolHolding(state: RunState, player: RunPlayer, holding: boolean): boolean {
  if (!holding) {
    player.parasolHeld = false;
    player.parasolUntilGardenTick = 0;
    return true;
  }
  // The design calls this a stationary hold stance: movement, AFK, or shelving cannot retain cover.
  if (player.moveX !== 0 || player.moveY !== 0 || player.afk || player.shelved || !player.connected) {
    return false;
  }
  player.parasolHeld = true;
  // This expiry stays a short fail-safe window, but the explicit held flag is the source of truth.
  player.parasolUntilGardenTick = state.gardenTick + CONTENT_TUNING.effects.parasolRefreshTicks;
  return true;
}

function executeCommand(state: RunState, queued: QueuedRunCommand): void {
  const { command } = queued;
  const player = playerById(state, command.playerId);
  if (player === undefined) {
    commandReject(state, command, "unknown_player");
    return;
  }
  // Commands are admitted ahead of time but must be revalidated against the authoritative state
  // at their deterministic effective tick. This closes queued-command TOCTOU windows.
  if (
    player.left ||
    (!player.connected && !(command.kind === "connection" && command.connected))
  ) {
    commandReject(state, command, "shelved_player");
    return;
  }
  if (!permittedPhaseForCommand(state, command)) {
    commandReject(state, command, "run_not_active");
    return;
  }
  let successful = false;
  switch (command.kind) {
    case "move":
      processMove(state, player, command);
      successful = true;
      break;
    case "contextual":
      successful = contextualNow(state, player, command);
      break;
    case "buy_device":
      successful = buyDevice(state, player, command);
      break;
    case "buy_expansion":
      successful = buyExpansion(state, player, command);
      break;
    case "repack_device":
      successful = beginRepack(state, player, command);
      break;
    case "activate_device": {
      const device = deviceById(state, command.deviceEntityId);
      successful = device !== undefined && activateBloomBeacon(state, device, player);
      break;
    }
    case "draft_pick":
      successful = draftPick(state, player, command.cardId);
      break;
    case "draft_reroll":
      successful = draftReroll(state, player);
      break;
    case "draft_skip":
      successful = draftSkip(state, player);
      break;
    case "catchup_pick":
      successful = pickLateJoinCatchUpCard(state, player, command.offerIndex, command.cardId);
      break;
    case "activate_card":
      successful = activateCard(state, player, command);
      break;
    case "connection":
      successful = processConnection(state, player, command);
      break;
    case "leave":
      successful = processExplicitLeave(state, player, command);
      break;
    case "choose_endless":
      if (state.shared.phase === "won") {
        startGeneration(state, state.shared.quota.generation + 1);
        successful = true;
      }
      break;
    case "undo_large_spend":
      successful = undoLargeSpend(state, player, command.undoId);
      break;
    case "ring_season_bell":
      successful = ringSeasonBell(state, player);
      break;
    case "parasol":
      successful = setParasolHolding(state, player, command.holding);
      break;
  }
  if (!successful) {
    commandReject(state, command, "invalid_state");
  }
}

function applyQueuedCommands(state: RunState): void {
  const due = state.queuedCommands
    .filter((queued) => queued.effectiveTick <= state.tick)
    .sort((left, right) => left.effectiveTick - right.effectiveTick || left.playerJoinOrdinal - right.playerJoinOrdinal || left.command.clientSequence - right.command.clientSequence || left.acceptedSequence - right.acceptedSequence);
  if (due.length === 0) {
    return;
  }
  const dueSequences = new Set(due.map((queued) => queued.acceptedSequence));
  for (let index = state.queuedCommands.length - 1; index >= 0; index -= 1) {
    if (dueSequences.has(state.queuedCommands[index]?.acceptedSequence ?? -1)) {
      state.queuedCommands.splice(index, 1);
    }
  }
  for (const queued of due) {
    executeCommand(state, queued);
  }
}

function canOccupy(state: RunState, x: number, y: number): boolean {
  const tile = findTile(state, { x, y });
  return tile !== undefined && !tile.locked;
}

function moveOneAxis(state: RunState, player: RunPlayer, axis: "x" | "y", delta: number): void {
  if (delta === 0) {
    return;
  }
  const candidate = axis === "x" ? player.x + delta : player.y + delta;
  const candidateX = axis === "x" ? candidate : player.x;
  const candidateY = axis === "y" ? candidate : player.y;
  if (canOccupy(state, fixedToTile(candidateX), fixedToTile(candidateY))) {
    if (axis === "x") {
      player.x = candidate;
    } else {
      player.y = candidate;
    }
  }
}

function playerMoveSpeed(state: RunState, player: RunPlayer, diagonal: boolean): number {
  const base = hasCard(state, player, "swift_boots")
    ? Math.floor(CONTENT_TUNING.movement.baseUnitsPerTick * CONTENT_TUNING.movement.swiftBootsBps / 10_000)
    : CONTENT_TUNING.movement.baseUnitsPerTick;
  const directional = diagonal ? Math.floor(base * CONTENT_TUNING.effects.diagonalMoveBps / BASIS_POINTS) : base;
  return player.carriedPickupId === undefined
    ? directional
    : Math.max(1, Math.floor(directional * CONTENT_TUNING.effects.moonmelonCarrySpeedBps / BASIS_POINTS));
}

function advancePlayerMovement(state: RunState, player: RunPlayer): void {
  if (player.shelved || player.afk || !player.connected) {
    return;
  }
  if (player.autoStepTarget !== undefined) {
    const currentX = fixedToTile(player.x);
    const currentY = fixedToTile(player.y);
    const reach = player.pendingContextual === undefined ? 0 : playerReach(state, player);
    const next = nextWalkStep(state, { x: currentX, y: currentY }, player.autoStepTarget, reach);
    if (next === undefined) {
      cancelAction(state, player, "path_unreachable");
      player.autoStepTarget = undefined;
      player.moveX = 0;
      player.moveY = 0;
      return;
    }
    player.moveX = currentX === next.x ? 0 : currentX < next.x ? 1 : -1;
    player.moveY = currentY === next.y ? 0 : currentY < next.y ? 1 : -1;
    // Authority-steered auto-stepping always walks at full speed; a stale analog magnitude
    // from an earlier partial stick deflection must not slow a click-to-walk.
    player.moveMagnitudeBps = 10_000;
  }
  const diagonal = player.moveX !== 0 && player.moveY !== 0;
  const fullSpeed = playerMoveSpeed(state, player, diagonal);
  const speed = player.moveMagnitudeBps >= 10_000 ? fullSpeed : Math.max(1, Math.floor(fullSpeed * player.moveMagnitudeBps / BASIS_POINTS));
  moveOneAxis(state, player, "x", player.moveX * speed);
  moveOneAxis(state, player, "y", player.moveY * speed);
  if (player.moveX > 0) {
    player.facing = "east";
  } else if (player.moveX < 0) {
    player.facing = "west";
  } else if (player.moveY > 0) {
    player.facing = "south";
  } else if (player.moveY < 0) {
    player.facing = "north";
  }
  if (player.autoStepTarget !== undefined && chebyshevDistance(fixedToTile(player.x), fixedToTile(player.y), player.autoStepTarget.x, player.autoStepTarget.y) <= (player.pendingContextual === undefined ? 0 : playerReach(state, player))) {
    player.moveX = 0;
    player.moveY = 0;
    player.autoStepTarget = undefined;
  }
  const currentTile = findTile(state, { x: fixedToTile(player.x), y: fixedToTile(player.y) });
  if (currentTile !== undefined) {
    addFact(state.almanac.biomesVisited, currentTile.biomeId);
  }
}

function resolveMovementAndTargeting(state: RunState): void {
  for (const player of state.players.sort((left, right) => left.joinOrdinal - right.joinOrdinal)) {
    if (
      player.action !== undefined &&
      player.channelMoveGraceSinceGardenTick !== undefined &&
      (player.moveX !== 0 || player.moveY !== 0) &&
      state.gardenTick - player.channelMoveGraceSinceGardenTick >= CONTENT_TUNING.actions.channelMoveCancelGraceTicks
    ) {
      // Movement has been sustained past the grace period: the player really is walking away,
      // so the channel (and any buffered press) cancels now.
      cancelAction(state, player, "movement_cancelled_channel");
    }
    advancePlayerMovement(state, player);
    if (player.pendingContextual !== undefined && player.autoStepTarget === undefined) {
      const pending = player.pendingContextual;
      const target = findTile(state, pending.target);
      player.pendingContextual = undefined;
      if (target !== undefined) {
        const verb = contextualVerbFor(state, player, target);
        const started = verb === undefined ? false : beginAction(state, player, verb, target, {
          ...(pending.seedId === undefined ? {} : { seedId: pending.seedId }),
          ...(pending.quickBuy === undefined ? {} : { quickBuy: pending.quickBuy })
        });
        if (!started) {
          commandReject(state, { kind: "contextual", commandId: "autostep", playerId: player.id, clientSequence: player.lastClientSequence, target: pending.target }, "locked_target");
        }
      }
    }
    updateContextualFocus(state, player);
  }
}

/** Project the faced tile from authoritative movement and facing; clients only render this result. */
function updateContextualFocus(state: RunState, player: RunPlayer): void {
  if (player.left || player.shelved || player.afk || !player.connected) {
    player.contextualFocus = undefined;
    return;
  }
  const currentX = fixedToTile(player.x);
  const currentY = fixedToTile(player.y);
  const offset = player.facing === "north"
    ? { x: 0, y: -1 }
    : player.facing === "east"
      ? { x: 1, y: 0 }
      : player.facing === "west"
        ? { x: -1, y: 0 }
        : { x: 0, y: 1 };
  const target = findTile(state, { x: currentX + offset.x, y: currentY + offset.y });
  if (target === undefined || !isInRange(state, player, target)) {
    player.contextualFocus = undefined;
    return;
  }
  const plant = plantAtTile(state, target);
  const verb = contextualVerbFor(state, player, target);
  const healthyUprootAvailable = plant !== undefined && plant.condition !== "withered";
  // A faced tile remains an authority-owned placement target even when it has no ordinary
  // contextual verb (for example, clear ground selected for a device). The buy/repack command
  // still validates the exact target and footprint in the kernel.
  player.contextualFocus = {
    target: { x: target.x, y: target.y },
    ...(verb === undefined ? {} : { verb }),
    healthyUprootAvailable
  };
}

function completePlantAction(state: RunState, player: RunPlayer, action: ActionChannel, tile: TileState): boolean {
  if (action.seedId === undefined || tile.kind !== "plot" || tile.locked || tile.plantId !== undefined || tile.deviceId !== undefined || tile.molehill) {
    return false;
  }
  const allowed = availablePlants(new Set(state.unlockedContentIds)).some((plant) => plant.id === action.seedId);
  if (!allowed) {
    return false;
  }
  const freeSeedIndex = player.freeSeeds.indexOf(action.seedId);
  const seedCost = freeSeedIndex >= 0 ? 0n : seedCostForPlant(state, action.seedId, action.quickBuy === true);
  const fee = tierUnlockFee(state, action.seedId, action.quickBuy === true);
  if (!canSpendBloom(state, seedCost + fee)) {
    return false;
  }
  const overplanter = hasCard(state, player, "overplanter");
  const plant = createPlant(state, action.seedId, tile, player.id, seedCost, overplanter);
  if (plant === undefined) {
    return false;
  }
  spendBloom(state, seedCost + fee);
  if (freeSeedIndex >= 0) {
    player.freeSeeds.splice(freeSeedIndex, 1);
  }
  const tier = plantDefinition(action.seedId).tier;
  if (!state.unlockedTiers.includes(tier)) {
    state.unlockedTiers.push(tier);
    state.unlockedTiers.sort((left, right) => left - right);
  }
  tryTwinSeed(state, player, plant);
  emitEvent(state, "purchase", { playerId: player.id, entityId: plant.id, contentId: action.seedId, amount: seedCost + fee });
  emitTelemetry(state, "purchase", { item: action.seedId, gen: state.shared.quota.generation });
  return true;
}

function completeWaterAction(state: RunState, player: RunPlayer, tile: TileState): boolean {
  if (tile.molehill) {
    return false;
  }
  const plant = plantAtTile(state, tile);
  if (plant === undefined || player.canCharges <= 0) {
    return false;
  }
  const watered = waterPlant(state, plant, true, player);
  if (!watered) {
    return false;
  }
  player.canCharges -= 1;
  if (hasCard(state, player, "big_can")) {
    const extra = sortedPlants(state)
      .filter((candidate) => candidate.condition === "thirsty" || candidate.condition === "wilting")
      .filter((candidate) => {
        const candidateTile = tileById(state, candidate.tileId);
        return candidateTile !== undefined && chebyshevDistance(tile.x, tile.y, candidateTile.x, candidateTile.y) === 1;
      })[0];
    if (extra !== undefined) {
      waterPlant(state, extra, true, player);
    }
  }
  if (state.hazards.some((hazard) => hazard.phase === "active" && hazard.contentId === "drought_snap")) {
    plant.handTended = true;
  }
  return true;
}

function tendResource(state: RunState, player: RunPlayer, tile: TileState): boolean {
  if (tile.molehill) {
    if (tile.molehillTaps >= 2) {
      return false;
    }
    tile.molehillTaps += 1;
    emitEvent(state, "action_completed", { playerId: player.id, tile: { x: tile.x, y: tile.y }, detail: `mole_tap_${tile.molehillTaps}` });
    return true;
  }
  switch (tile.resource) {
    case "reed_clump":
      player.amber += BigInt(CONTENT_TUNING.hazards.reedClearAmber);
      tile.resource = undefined;
      return true;
    case "ice_crystal":
      creditBloom(state, BigInt(CONTENT_TUNING.hazards.iceCrystalBloom));
      tile.resource = undefined;
      return true;
    case "mushroom_ring":
      player.freeSeeds.push(plantContentId("glowcap"));
      tile.resource = undefined;
      return true;
    case "sun_baked_clay":
    case "ember_vent":
    case undefined:
      return false;
  }
}

function completeTendAction(state: RunState, player: RunPlayer, tile: TileState): boolean {
  if (clearWeed(tile)) {
    emitEvent(state, "action_completed", { playerId: player.id, tile: { x: tile.x, y: tile.y }, detail: "weed_cleared" });
    return true;
  }
  const plant = plantAtTile(state, tile);
  if (plant !== undefined && plant.condition !== "withered") {
    // One useful growth nudge per crop; repeated clicks cannot farm growth or rewards.
    if (!plant.handTended && plant.condition === "growing") {
      plant.growthTicks += Math.floor(plantDefinition(plant.contentId).growTicks / 5);
    }
    if (plant.aphids > 0) {
      creditBloom(state, BigInt(plant.aphids * CONTENT_TUNING.hazards.aphidBloomPerTier * plantDefinition(plant.contentId).tier));
      plant.aphids = 0;
    }
    if (plant.crowPeckAtGardenTick !== undefined) {
      plant.crowPeckAtGardenTick = undefined;
      const stream = randomStreamByLabel(state.streams, "drops.amber");
      if (drawChanceBps(stream, CONTENT_TUNING.hazards.crowFeatherAmberChanceBps)) {
        player.amber += 1n;
      }
    }
    plant.handTended = true;
    return true;
  }
  return tendResource(state, player, tile);
}

function completeStompMoleAction(state: RunState, player: RunPlayer, tile: TileState): boolean {
  return stompMolehill(state, tile, player);
}

function completeHarvestAction(state: RunState, player: RunPlayer, tile: TileState): boolean {
  const plant = plantAtTile(state, tile);
  if (plant === undefined || !isPlantMature(plant)) {
    return false;
  }
  harvestPlant(state, plant, player, false);
  harvestConnectedMaturePlants(state, plant, player);
  return true;
}

function completeHaulAction(state: RunState, player: RunPlayer, tile: TileState): boolean {
  if (player.carriedPickupId !== undefined) {
    if (tile.kind !== "bench") {
      return false;
    }
    const pickup = state.pickups.find((candidate) => candidate.id === player.carriedPickupId);
    return pickup !== undefined && pickup.carriedByPlayerId === player.id && bankPickup(state, pickup, player) > 0n;
  }
  const pickup = state.pickups
    .filter((candidate) => candidate.tileId === tile.id && candidate.carriedByPlayerId === undefined && candidate.carriedByDeviceId === undefined)
    .sort((left, right) => left.id - right.id)[0];
  if (pickup === undefined) {
    return false;
  }
  pickup.carriedByPlayerId = player.id;
  player.carriedPickupId = pickup.id;
  return true;
}

function completeUprootAction(state: RunState, player: RunPlayer, tile: TileState, healthyUproot: boolean): boolean {
  const plant = plantAtTile(state, tile);
  if (plant === undefined) {
    return false;
  }
  if (plant.condition === "withered") {
    const refund = huskUprootRefund(state, plant);
    if (refund > 0n) {
      creditBloom(state, refund);
      emitEvent(state, "refund", { playerId: player.id, entityId: plant.id, contentId: plant.contentId, amount: refund, detail: "husk_uproot" });
    }
    removePlant(state, plant);
    return true;
  }
  if (!healthyUproot) {
    return false;
  }
  const cutoff = state.gardenTick - CONTENT_TUNING.tickRateHz * 60;
  for (let index = player.healthyUprootTicks.length - 1; index >= 0; index -= 1) {
    if ((player.healthyUprootTicks[index] ?? 0) < cutoff) {
      player.healthyUprootTicks.splice(index, 1);
    }
  }
  if (player.healthyUprootTicks.length >= CONTENT_TUNING.actions.healthyUprootsPerMinute) {
    return false;
  }
  player.healthyUprootTicks.push(state.gardenTick);
  creditBloom(state, plant.seedCostPaid);
  emitEvent(state, "refund", { playerId: player.id, entityId: plant.id, contentId: plant.contentId, amount: plant.seedCostPaid, detail: "healthy_uproot" });
  removePlant(state, plant);
  return true;
}

function completeCleanRotAction(state: RunState, player: RunPlayer, tile: TileState): boolean {
  const cleaned = clearRot(tile);
  if (cleaned) {
    player.generatedStats.rotShoveled += 1;
    storeRotInNearbyCompost(state, tile);
  }
  return cleaned;
}

function completeAction(state: RunState, player: RunPlayer, action: ActionChannel): void {
  const tile = findTile(state, action.target);
  const uprootedContentId = action.kind === "uproot" && tile !== undefined ? plantAtTile(state, tile)?.contentId : undefined;
  let completed = false;
  if (tile !== undefined) {
    switch (action.kind) {
      case "plant":
        completed = completePlantAction(state, player, action, tile);
        break;
      case "water":
        completed = completeWaterAction(state, player, tile);
        break;
      case "tend":
        completed = completeTendAction(state, player, tile);
        break;
      case "harvest":
        completed = completeHarvestAction(state, player, tile);
        break;
      case "uproot":
        completed = completeUprootAction(state, player, tile, action.healthyUproot === true);
        break;
      case "clean_rot":
        completed = completeCleanRotAction(state, player, tile);
        break;
      case "refill":
        if (tile.kind === "well") {
          player.canCharges = CONTENT_TUNING.actions.canCharges;
          completed = true;
        }
        break;
      case "repack":
        if (action.deviceId !== undefined) {
          completed = moveDevice(state, action.deviceId, tile, action.orientation ?? "south");
        }
        break;
      case "haul": {
        completed = completeHaulAction(state, player, tile);
        break;
      }
      case "stomp_mole":
        completed = completeStompMoleAction(state, player, tile);
        break;
    }
  }
  releasePlayerTargetLocks(state, player.id);
  player.action = undefined;
  player.channelMoveGraceSinceGardenTick = undefined;
  emitEvent(state, "action_completed", {
    playerId: player.id,
    tile: action.target,
    detail: completed ? action.kind : `${action.kind}_failed`,
    ...(uprootedContentId === undefined ? {} : { contentId: uprootedContentId })
  });
  const queued = player.queuedContextual;
  player.queuedContextual = undefined;
  if (queued !== undefined) {
    // A press buffered during the channel fires now, re-evaluated as a fresh contextual
    // intent against current authoritative state (walk, approach, or begin the next channel).
    const replay: ContextualRunCommand = {
      kind: "contextual",
      commandId: "queued-contextual",
      playerId: player.id,
      clientSequence: player.lastClientSequence,
      target: queued.target,
      ...(queued.seedId === undefined ? {} : { selectedSeed: queued.seedId }),
      ...(queued.quickBuy === undefined ? {} : { quickBuy: queued.quickBuy })
    };
    if (!contextualNow(state, player, replay)) {
      commandReject(state, replay, "invalid_state");
    }
  }
}

function advanceActions(state: RunState): void {
  for (const player of state.players.sort((left, right) => left.joinOrdinal - right.joinOrdinal)) {
    const action = player.action;
    if (action !== undefined && state.gardenTick >= action.finishesGardenTick) {
      completeAction(state, player, action);
    }
  }
}

function advancePlayerTransitions(state: RunState): void {
  for (const player of state.players) {
    if (!player.connected && player.disconnectedAtTick !== undefined && state.gardenTick - player.disconnectedAtTick >= CONTENT_TUNING.multiplayer.disconnectShelfTicks) {
      player.shelved = true;
    }
    if (player.connected && !player.afk && state.tick - player.lastInputTick >= CONTENT_TUNING.multiplayer.afkTicks) {
      player.afk = true;
      player.afkSinceTick = state.gardenTick;
      cancelAction(state, player, "afk_nap");
    }
    if (player.wakeRampStartedTick !== undefined && state.gardenTick - player.wakeRampStartedTick >= CONTENT_TUNING.multiplayer.wakeRampTicks) {
      player.wakeRampStartedTick = undefined;
    }
    if (player.parasolHeld && (player.moveX !== 0 || player.moveY !== 0 || player.afk || player.shelved || !player.connected)) {
      player.parasolHeld = false;
      player.parasolUntilGardenTick = 0;
    } else if (player.parasolHeld) {
      // This is deliberately refreshed by authoritative ticks rather than browser key repeat.
      player.parasolUntilGardenTick = state.gardenTick + CONTENT_TUNING.effects.parasolRefreshTicks;
    }
  }
  for (let index = state.targetLocks.length - 1; index >= 0; index -= 1) {
    if ((state.targetLocks[index]?.untilGardenTick ?? 0) <= state.gardenTick) {
      state.targetLocks.splice(index, 1);
    }
  }
}

function advanceRotAlchemy(state: RunState): void {
  for (const player of state.players) {
    if (!hasCard(state, player, "rot_alchemy") || state.gardenTick < player.rotAlchemyNextGardenTick) {
      continue;
    }
    const nearbyRot = state.map.tiles.filter((tile) => tile.rotLevel > 0 && chebyshevDistance(fixedToTile(player.x), fixedToTile(player.y), tile.x, tile.y) <= CONTENT_TUNING.effects.rotAlchemyRadiusTiles).length;
    if (nearbyRot > 0) {
      player.amber += BigInt(nearbyRot);
      emitEvent(state, "action_completed", { playerId: player.id, detail: "rot_alchemy_amber" });
    }
    player.rotAlchemyNextGardenTick = state.gardenTick + CONTENT_TUNING.draft.rotAlchemyAmberTicks;
  }
}

function applyMorningDew(state: RunState): void {
  if (!hasTeamCard(state, "morning_dew")) {
    return;
  }
  for (const plant of sortedPlants(state)) {
    if (plant.condition === "thirsty" || plant.condition === "wilting") {
      waterPlant(state, plant, false);
    }
  }
}

export function startGeneration(state: RunState, generation: number): void {
  state.shared.quota.generation = generation;
  state.shared.quota.currentGraceBps = state.shared.quota.pendingGraceBps;
  state.shared.quota.pendingGraceBps = 0;
  state.shared.quota.target = quotaForGeneration(state, generation);
  state.shared.quota.grossHarvest = 0n;
  state.shared.quota.generationEndsGardenTick = state.gardenTick + (generation >= CONTENT_TUNING.run.lateGenerationStartsAt ? CONTENT_TUNING.run.generationSecondsLate : CONTENT_TUNING.run.generationSecondsEarly) * CONTENT_TUNING.tickRateHz;
  state.shared.quota.goldenHourEndsTick = undefined;
  state.shared.phase = generation > CONTENT_TUNING.run.festivalGeneration ? "endless" : "active";
  applyMorningDew(state);
  scheduleHazardsForGeneration(state);
  emitEvent(state, "generation_started", { detail: String(generation), amount: state.shared.quota.target });
}

function rescaleLiveQuota(state: RunState): void {
  if (state.shared.phase !== "active" && state.shared.phase !== "endless") {
    return;
  }
  state.shared.quota.target = quotaForGeneration(state, state.shared.quota.generation);
}

function resolveQuota(state: RunState): void {
  if ((state.shared.phase !== "active" && state.shared.phase !== "endless") || state.gardenTick < state.shared.quota.generationEndsGardenTick) {
    return;
  }
  const quota = state.shared.quota;
  const met = quota.grossHarvest >= quota.target;
  emitTelemetry(state, "gen_end", {
    quota: quota.target.toString(10),
    harvested: quota.grossHarvest.toString(10),
    vitality: state.shared.vitalityMilli,
    plants_by_tier: state.plants.length,
    devices: state.devices.length,
    deaths: state.plants.filter((plant) => plant.condition === "withered").length
  });
  if (!met) {
    quota.carryover = roundHalfUp(
      quota.target * BigInt(CONTENT_TUNING.economy.carryoverNumerator),
      BigInt(CONTENT_TUNING.economy.carryoverDenominator)
    );
    quota.consecutiveMisses += 1;
    applyBlight(state);
    emitEvent(state, "generation_resolved", { detail: "missed", amount: quota.target });
    startGeneration(state, quota.generation + 1);
    return;
  }
  beginGoldenHour(state, "met");
}

/**
 * The shared quota-met resolution: interest settles, the season ends into the golden hour
 * breather, then the draft. Runs from both the natural season end and an early season bell.
 */
function beginGoldenHour(state: RunState, detail: "met" | "met_early", playerId?: number): void {
  const quota = state.shared.quota;
  bloomBankInterest(state);
  quota.carryover = 0n;
  quota.consecutiveMisses = 0;
  state.shared.phase = "golden_hour";
  quota.goldenHourEndsTick = state.tick + CONTENT_TUNING.run.goldenHourSeconds * CONTENT_TUNING.tickRateHz;
  emitEvent(state, "generation_resolved", {
    ...(playerId === undefined ? {} : { playerId }),
    detail,
    amount: quota.target
  });
}

/**
 * Any connected gardener may ring the season bell once the quota is met. The season ends now
 * (golden hour then draft); surplus farmers simply do not ring and keep the clock running.
 */
function ringSeasonBell(state: RunState, player: RunPlayer): boolean {
  if (state.shared.phase !== "active" && state.shared.phase !== "endless") {
    return false;
  }
  if (state.shared.quota.grossHarvest < state.shared.quota.target) {
    return false;
  }
  beginGoldenHour(state, "met_early", player.id);
  emitEvent(state, "action_completed", { playerId: player.id, detail: "season_bell_rung" });
  return true;
}

function advanceVitality(state: RunState): void {
  const husks = state.plants.filter((plant) => plant.condition === "withered").length;
  const rot = state.map.tiles.filter((tile) => tile.rotLevel > 0).length;
  const blemishes = husks + rot;
  const collapseBps = state.shared.quota.consecutiveMisses >= 2 ? CONTENT_TUNING.vitality.collapseDrainBps : BASIS_POINTS;
  const drain = Math.floor(
    (husks * CONTENT_TUNING.vitality.witherDrainMilliPerTick + rot * CONTENT_TUNING.vitality.rotDrainMilliPerTick) * collapseBps / BASIS_POINTS
  );
  let delta = -drain;
  if (blemishes === 0) {
    delta += CONTENT_TUNING.vitality.cleanRegenMilliPerTick;
  } else if (blemishes <= CONTENT_TUNING.vitality.minorBlemishLimit) {
    delta += CONTENT_TUNING.vitality.minorBlemishRegenMilliPerTick;
  }
  if (delta !== 0) {
    const previous = state.shared.vitalityMilli;
    const next = Math.max(0, Math.min(CONTENT_TUNING.vitality.maximumMilli, previous + delta));
    state.shared.vitalityMilli = next;
    // The canonical number still advances every tick, but feedback is meaningful at five-point
    // boundaries instead of flooding transports, screen readers, and the audio bus 20 times/s.
    const previousFeedbackBand = Math.floor(previous / 5_000);
    const nextFeedbackBand = Math.floor(next / 5_000);
    const crossedFeedbackBand = previousFeedbackBand !== nextFeedbackBand;
    if (next !== previous && crossedFeedbackBand) {
      // Report the visible 5% band crossed, not the tiny per-tick numerical delta; the event
      // drives a human-facing vitality cue rather than an accounting ledger.
      emitEvent(state, "vitality_changed", { amount: BigInt(Math.abs(nextFeedbackBand - previousFeedbackBand) * 5_000), detail: next > previous ? "regen" : "drain" });
    }
  }
  if (state.shared.vitalityMilli > 0) {
    return;
  }
  if (!state.shared.secondWindUsed && hasTeamCard(state, "second_wind")) {
    state.shared.secondWindUsed = true;
    state.shared.vitalityMilli = CONTENT_TUNING.vitality.secondWindMilli;
    clearAllRotAndHusks(state);
    emitEvent(state, "vitality_changed", { detail: "second_wind" });
    return;
  }
  state.shared.phase = "collapsed";
  materializeOutcomeFacts(state);
  emitEvent(state, "run_collapsed", { detail: "vitality_zero" });
  emitTelemetry(state, "death", { vitality_timeline_last_60s: state.shared.vitalityMilli });
}

function beginFestival(state: RunState): void {
  state.draft = undefined;
  state.shared.phase = "festival";
  state.shared.quota.festivalEndsGardenTick = state.gardenTick + CONTENT_TUNING.run.festivalSeconds * CONTENT_TUNING.tickRateHz;
  state.shared.nextHazardGardenTick = state.gardenTick;
  state.shared.hazardCountThisGeneration = 0;
  emitEvent(state, "festival_started", { detail: "festival_bell" });
}

function resolvePausedPhase(state: RunState): void {
  if (state.shared.phase === "golden_hour" && state.shared.quota.goldenHourEndsTick !== undefined && state.tick >= state.shared.quota.goldenHourEndsTick) {
    beginDraft(state);
    return;
  }
  if (state.shared.phase === "draft") {
    resolveExpiredDrafts(state);
    if (isDraftResolved(state)) {
      const generation = state.draft?.generation ?? state.shared.quota.generation;
      state.draft = undefined;
      if (generation >= CONTENT_TUNING.run.festivalGeneration) {
        beginFestival(state);
      } else {
        startGeneration(state, generation + 1);
      }
    }
  }
}

function advanceFestival(state: RunState): void {
  if (state.shared.phase !== "festival" || state.shared.quota.festivalEndsGardenTick === undefined || state.gardenTick < state.shared.quota.festivalEndsGardenTick) {
    return;
  }
  state.shared.phase = "won";
  addFact(state.almanac.unlockFacts, "unlock_crownrose");
  addFact(state.almanac.unlockFacts, "hat_bloom_crown");
  materializeOutcomeFacts(state);
  emitEvent(state, "run_won", { detail: "festival_survived" });
  emitTelemetry(state, "win", { duration: state.gardenTick });
}

/** Expired undo metadata must not survive into a checkpoint or keep a device inert indefinitely. */
function expireLargeSpendUndo(state: RunState): void {
  const undo = state.shared.lastLargeSpendUndo;
  if (undo !== undefined && state.tick > undo.expiresTick) {
    state.shared.lastLargeSpendUndo = undefined;
  }
}

export function createDeterministicRun(options: CreateRunOptions): RunState {
  const state = createRunState(options);
  startGeneration(state, 1);
  // Start inside the loop: a harvest, a thirsty crop, and a young sprout to care for.
  // These are real crops in the shared authority, including room and seeded runs.
  const gardener = state.players[0];
  if (gardener !== undefined) {
    for (const [x, condition] of [[0, "mature"], [-1, "thirsty"], [1, "growing"]] as const) {
      const tile = findTile(state, { x, y: 0 });
      if (tile === undefined) continue;
      const plant = createPlant(state, plantContentId("sproutling"), tile, gardener.id, 0n, false);
      if (plant === undefined) continue;
      plant.condition = condition;
      plant.growthTicks = condition === "mature" ? plantDefinition(plant.contentId).growTicks : 30;
      if (condition === "mature") plant.waterGateIndex = 1;
      if (condition === "thirsty") {
        plant.thirstyAtGardenTick = 0;
        plant.wiltAtGardenTick = CONTENT_TUNING.plantHealth.thirstyGraceTicks;
      }
    }
  }
  for (const player of state.players) {
    updateContextualFocus(state, player);
  }
  return state;
}

export function stepRun(state: RunState, ticks = 1): TickResult {
  if (!Number.isSafeInteger(ticks) || ticks < 1 || ticks > 100) {
    throw new RangeError("A deterministic authority may advance one to one hundred fixed ticks per call");
  }
  const previousEventSequence = state.eventSequence;
  const previousTelemetryLength = state.telemetry.length;
  for (let count = 0; count < ticks; count += 1) {
    state.tick += 1;
    const advancingGarden = state.shared.phase === "active" || state.shared.phase === "endless" || state.shared.phase === "festival";
    if (advancingGarden) {
      state.gardenTick += 1;
    }
    advancePlayerTransitions(state);
    expireLargeSpendUndo(state);
    applyQueuedCommands(state);
    if (advancingGarden) {
      rescaleLiveQuota(state);
      resolveMovementAndTargeting(state);
      advanceActions(state);
      advancePlants(state);
      advanceDevices(state);
      advanceHazards(state);
      advanceRotAlchemy(state);
      resolveQuota(state);
      advanceVitality(state);
      advanceFestival(state);
    } else {
      resolvePausedPhase(state);
    }
    if (state.shared.phase === "draft" || state.shared.phase === "golden_hour") {
      resolvePausedPhase(state);
    }
  }
  return {
    state,
    events: state.events.filter((event) => event.sequence > previousEventSequence),
    telemetry: state.telemetry.slice(previousTelemetryLength)
  };
}

export function runOutcomeFacts(state: RunState): RunOutcomeFacts {
  const facts = new Set(state.almanac.unlockFacts);
  if (state.players.some((player) => player.generatedStats.tierThreeOrHigherHarvests >= CONTENT_TUNING.progression.tierThreeHarvestsForEmberchili)) {
    facts.add("unlock_emberchili");
  }
  if (state.almanac.hailstormGenSixZeroWithers) {
    facts.add("unlock_frostfern");
  }
  if (state.shared.totalGrossBloomHarvested >= BigInt(CONTENT_TUNING.progression.grossBloomForMoonmelon)) {
    facts.add("unlock_moonmelon");
  }
  if (state.shared.quota.generation >= CONTENT_TUNING.progression.shadegroveGeneration) {
    facts.add("unlock_shadegrove");
    facts.add("unlock_radish_start");
  }
  if (state.shared.quota.generation >= CONTENT_TUNING.progression.frostfieldGeneration) {
    facts.add("unlock_frostfield");
    facts.add("unlock_puffbean_start");
  }
  if (state.shared.quota.generation >= CONTENT_TUNING.progression.ashlandGeneration) {
    facts.add("unlock_ashland");
    facts.add("unlock_rich_kid_start");
  }
  if (state.almanac.plantMatured.length + state.almanac.cardsPicked.length + state.almanac.biomesVisited.length + state.almanac.hazardsSurvived.length >= CONTENT_TUNING.effects.almanacHalfFacts) {
    facts.add("hat_almanac_half");
  }
  return {
    won: state.shared.phase === "won" || state.shared.phase === "endless",
    endless: state.shared.phase === "endless",
    generationReached: state.shared.quota.generation,
    grossBloom: state.shared.totalGrossBloomHarvested,
    almanac: state.almanac,
    unlockFacts: [...facts].sort(),
    telemetry: state.telemetry
  };
}

/** Make terminal unlock facts part of canonical state so browser profiles never infer them. */
function materializeOutcomeFacts(state: RunState): void {
  for (const fact of runOutcomeFacts(state).unlockFacts) {
    addFact(state.almanac.unlockFacts, fact);
  }
}
