import {
  CONTENT_CATALOG,
  CONTENT_REVISION,
  CONTENT_TUNING,
  TUNING_REVISION,
  availableBiomes,
  biomeDefinition,
  type BiomeDefinition
} from "@plantboy/content";
import { RUN_STATE_SCHEMA_REVISION, runId, type BiomeContentId, type NormalizedSeed, type PlantContentId } from "@plantboy/contracts";
import { fixedTileCenter, tileKey } from "./fixed.js";
import {
  createRequiredStreams,
  deriveRandomStream,
  drawInteger,
  randomStreamByLabel,
  type RandomStreamState
} from "./random.js";
import { normalizeRunSeed } from "./seed.js";
import type {
  CreateRunOptions,
  GardenMap,
  RunEvent,
  RunEventKind,
  RunPlayer,
  RunPlayerConfig,
  RunState,
  SeedCategory,
  StartingLoadout,
  TelemetryKind,
  TileCoordinate,
  TileKind,
  TileState
} from "./model.js";

const CARDINAL_DIRECTIONS: readonly TileCoordinate[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 }
];

function compareTiles(left: TileCoordinate, right: TileCoordinate): number {
  return left.y - right.y || left.x - right.x;
}

function makePlayer(config: RunPlayerConfig, fallbackOrdinal: number): RunPlayer {
  if (!Number.isSafeInteger(config.playerId) || config.playerId <= 0) {
    throw new TypeError("Run player IDs must be positive safe integers");
  }
  const joinOrdinal = config.joinOrdinal ?? fallbackOrdinal;
  if (!Number.isSafeInteger(joinOrdinal) || joinOrdinal <= 0) {
    throw new TypeError("Run player join ordinals must be positive safe integers");
  }
  const streamId = config.streamId ?? `p${config.playerId}`;
  if (!/^[a-z0-9_-]+$/u.test(streamId)) {
    throw new TypeError("Draft stream IDs must be lowercase stable tokens");
  }
  return {
    id: config.playerId,
    joinOrdinal,
    streamId,
    x: fixedTileCenter(0),
    y: fixedTileCenter(-1),
    moveX: 0,
    moveY: 0,
    moveMagnitudeBps: 10_000,
    facing: "south",
    canCharges: CONTENT_TUNING.actions.canCharges,
    connected: true,
    left: false,
    afk: false,
    shelved: false,
    lastInputTick: 0,
    lastClientSequence: 0,
    amber: 0n,
    cards: [],
    catchUpOffers: [],
    cardCooldowns: [],
    parasolHeld: false,
    parasolUntilGardenTick: 0,
    handHarvestCount: 0,
    healthyUprootTicks: [],
    freeSeeds: [],
    rarePickPity: 0,
    rotAlchemyNextGardenTick: CONTENT_TUNING.draft.rotAlchemyAmberTicks,
    chimeNextGardenTick: 0,
    generatedStats: {
      bloomHarvested: 0n,
      plantsRescued: 0,
      rotShoveled: 0,
      tierThreeOrHigherHarvests: 0,
      withersDuringHail: 0
    }
  };
}

function normalizedUnlocked(options: CreateRunOptions): readonly string[] {
  const values = new Set<string>(options.unlockedContentIds ?? []);
  for (const player of options.players ?? []) {
    for (const unlock of player.unlockedContentIds ?? []) {
      values.add(unlock);
    }
  }
  return [...values].sort();
}

function resolveStartingLoadout(options: CreateRunOptions, unlocked: ReadonlySet<string>): StartingLoadout {
  const loadout = options.startingLoadout ?? "sproutling";
  const requiredUnlock: Partial<Record<StartingLoadout, string>> = {
    radish: "unlock_radish_start",
    puffbean: "unlock_puffbean_start",
    rich_kid: "unlock_rich_kid_start"
  };
  const requirement = requiredUnlock[loadout];
  if (requirement !== undefined && !unlocked.has(requirement)) {
    throw new TypeError(`Starting loadout ${loadout} has not been unlocked`);
  }
  return loadout;
}

function selectBiomeSet(
  stream: RandomStreamState,
  firstRun: boolean,
  unlocked: ReadonlySet<string>
): readonly BiomeDefinition[] {
  if (firstRun) {
    return [biomeDefinition("meadow" as BiomeContentId)];
  }
  const possible = [...availableBiomes(unlocked)];
  const selected: BiomeDefinition[] = [];
  const requestedCount = Math.min(possible.length, 2 + drawInteger(stream, 2));
  while (selected.length < requestedCount && possible.length > 0) {
    selected.push(possible.splice(drawInteger(stream, possible.length), 1)[0] as BiomeDefinition);
  }
  if (!selected.some((biome) => biome.behavior === "meadow")) {
    selected[0] = biomeDefinition("meadow" as BiomeContentId);
  }
  return selected;
}

function chooseOrganicCoordinates(stream: RandomStreamState): TileCoordinate[] {
  const required = CONTENT_TUNING.map.walkableTiles;
  const selected = new Map<string, TileCoordinate>();
  const initial = [
    { x: -1, y: -1 }, { x: 0, y: -1 }, { x: 1, y: -1 },
    { x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 },
    { x: -1, y: 1 }, { x: 0, y: 1 }, { x: 1, y: 1 },
    { x: -2, y: 0 }, { x: 0, y: -2 }
  ];
  for (const coordinate of initial) {
    selected.set(tileKey(coordinate.x, coordinate.y), coordinate);
  }
  const frontier = [...initial];
  let attempts = 0;
  while (selected.size < required) {
    if (attempts > required * CONTENT_TUNING.map.organicGrowthRetryMultiplier) {
      throw new Error("Deterministic map growth exceeded its bounded retry budget");
    }
    attempts += 1;
    const origin = frontier[drawInteger(stream, frontier.length)];
    if (origin === undefined) {
      throw new Error("Organic map frontier unexpectedly emptied");
    }
    const firstDirection = drawInteger(stream, CARDINAL_DIRECTIONS.length);
    let grown = false;
    for (let offset = 0; offset < CARDINAL_DIRECTIONS.length; offset += 1) {
      const direction = CARDINAL_DIRECTIONS[(firstDirection + offset) % CARDINAL_DIRECTIONS.length];
      if (direction === undefined) {
        continue;
      }
      const candidate = { x: origin.x + direction.x, y: origin.y + direction.y };
      if (Math.abs(candidate.x) > CONTENT_TUNING.map.organicAxisRadius || Math.abs(candidate.y) > CONTENT_TUNING.map.organicAxisRadius || Math.abs(candidate.x) + Math.abs(candidate.y) > CONTENT_TUNING.map.organicManhattanRadius) {
        continue;
      }
      const key = tileKey(candidate.x, candidate.y);
      if (selected.has(key)) {
        continue;
      }
      selected.set(key, candidate);
      frontier.push(candidate);
      grown = true;
      break;
    }
    if (!grown && frontier.length > required * 2) {
      frontier.splice(drawInteger(stream, frontier.length), 1);
    }
  }
  return [...selected.values()].sort(compareTiles);
}

function assignBiomes(
  coordinates: readonly TileCoordinate[],
  stream: RandomStreamState,
  biomeSet: readonly BiomeDefinition[]
): BiomeContentId[] {
  const anchors = biomeSet.map((biome) => {
    const coordinate = coordinates[drawInteger(stream, coordinates.length)];
    if (coordinate === undefined) {
      throw new Error("Cannot assign a biome without map coordinates");
    }
    return { biome, coordinate };
  });

  return coordinates.map((coordinate) => {
    if (Math.abs(coordinate.x) <= 1 && Math.abs(coordinate.y) <= 1) {
      return biomeDefinition("meadow" as BiomeContentId).id;
    }
    let winner = anchors[0];
    if (winner === undefined) {
      throw new Error("Biome anchors must not be empty");
    }
    let winnerDistance = Math.abs(coordinate.x - winner.coordinate.x) + Math.abs(coordinate.y - winner.coordinate.y);
    for (const anchor of anchors.slice(1)) {
      const distance = Math.abs(coordinate.x - anchor.coordinate.x) + Math.abs(coordinate.y - anchor.coordinate.y);
      if (distance < winnerDistance || (distance === winnerDistance && anchor.biome.id < winner.biome.id)) {
        winner = anchor;
        winnerDistance = distance;
      }
    }
    return winner.biome.id;
  });
}

function starterTileKind(coordinate: TileCoordinate): TileKind {
  if (coordinate.x === -2 && coordinate.y === 0) {
    return "well";
  }
  if (coordinate.x === 0 && coordinate.y === -2) {
    return "bench";
  }
  if (Math.abs(coordinate.x) <= 1 && Math.abs(coordinate.y) <= 1) {
    return "plot";
  }
  return "ground";
}

function chooseExpansionGroups(tiles: TileState[], stream: RandomStreamState): GardenMap["expansionGroups"] {
  const byCoordinate = new Map<string, TileState>(tiles.map((tile) => [tileKey(tile.x, tile.y), tile]));
  const sideLength = Math.sqrt(CONTENT_TUNING.map.plotsPerExpansion);
  if (!Number.isInteger(sideLength)) {
    throw new TypeError("Expansion plot count must form a square patch");
  }
  const roots = tiles
    .filter((tile) => tile.kind === "ground" && Math.max(Math.abs(tile.x), Math.abs(tile.y)) >= 3)
    .map((tile) => ({ x: tile.x, y: tile.y }));
  const groups: GardenMap["expansionGroups"] = [];
  while (groups.length < CONTENT_TUNING.map.expansionGroups && roots.length > 0) {
    const rootIndex = drawInteger(stream, roots.length);
    const root = roots.splice(rootIndex, 1)[0];
    if (root === undefined) {
      continue;
    }
    const cluster: (TileState | undefined)[] = [];
    for (let yOffset = 0; yOffset < sideLength; yOffset += 1) {
      for (let xOffset = 0; xOffset < sideLength; xOffset += 1) {
        cluster.push(byCoordinate.get(tileKey(root.x + xOffset, root.y + yOffset)));
      }
    }
    if (cluster.some((tile) => tile === undefined || tile.kind !== "ground" || tile.locked)) {
      continue;
    }
    const usable = cluster as TileState[];
    const id = groups.length + 1;
    for (const tile of usable) {
      tile.kind = "plot";
      tile.locked = true;
      tile.expansionGroupId = id;
    }
    groups.push({
      id,
      tileIds: usable.map((tile) => tile.id).sort((left, right) => left - right),
      biomeId: usable[0]?.biomeId ?? biomeDefinition("meadow" as BiomeContentId).id,
      purchased: false,
      purchaseIndex: id - 1
    });
  }
  return groups;
}

function assignResources(tiles: TileState[], stream: RandomStreamState): void {
  const byBiome = new Map<BiomeContentId, TileState[]>();
  for (const tile of tiles) {
    if (tile.kind !== "ground" || tile.locked) {
      continue;
    }
    const group = byBiome.get(tile.biomeId) ?? [];
    group.push(tile);
    byBiome.set(tile.biomeId, group);
  }
  for (const [biomeId, candidates] of byBiome) {
    const candidate = candidates[drawInteger(stream, candidates.length)];
    if (candidate === undefined) {
      continue;
    }
    switch (biomeDefinition(biomeId).behavior) {
      case "marsh":
        candidate.resource = "reed_clump";
        break;
      case "sunscorch":
        candidate.resource = "sun_baked_clay";
        break;
      case "shadegrove":
        candidate.resource = "mushroom_ring";
        break;
      case "frostfield":
        candidate.resource = "ice_crystal";
        break;
      case "ashland":
        candidate.resource = "ember_vent";
        break;
      case "meadow":
        break;
    }
  }
}

function buildGardenMapAttempt(
  firstRun: boolean,
  unlocked: ReadonlySet<string>,
  shape: RandomStreamState,
  biomeStream: RandomStreamState,
  expansionStream: RandomStreamState,
  resourceStream: RandomStreamState
): GardenMap {
  const coordinates = chooseOrganicCoordinates(shape);
  const biomes = selectBiomeSet(biomeStream, firstRun, unlocked);
  const assignments = assignBiomes(coordinates, biomeStream, biomes);
  const tiles = coordinates.map((coordinate, index) => ({
    id: index + 1,
    x: coordinate.x,
    y: coordinate.y,
    kind: starterTileKind(coordinate),
    biomeId: assignments[index] ?? biomeDefinition("meadow" as BiomeContentId).id,
    elevation: 0,
    locked: false,
    rotLevel: 0 as const,
    weed: false,
    molehill: false,
    molehillTaps: 0
  }));
  const expansionGroups = chooseExpansionGroups(tiles, expansionStream);
  assignResources(tiles, resourceStream);
  const xs = tiles.map((tile) => tile.x);
  const ys = tiles.map((tile) => tile.y);
  return {
    tiles,
    expansionGroups,
    width: Math.max(...xs) - Math.min(...xs) + 1,
    height: Math.max(...ys) - Math.min(...ys) + 1
  };
}

function mapAttemptStream(seed: NormalizedSeed, label: "map.shape" | "map.biomes" | "map.expansions" | "map.resources", attempt: number): RandomStreamState {
  return deriveRandomStream(seed, `${label}.attempt.${attempt}`);
}

function replaceStreamState(target: RandomStreamState, source: RandomStreamState): void {
  target.s0 = source.s0;
  target.s1 = source.s1;
  target.s2 = source.s2;
  target.s3 = source.s3;
  target.draws = source.draws;
}

function validGardenMap(map: GardenMap, firstRun: boolean): boolean {
  if (map.tiles.length !== CONTENT_TUNING.map.walkableTiles || map.tiles.length > CONTENT_TUNING.map.maxTiles) {
    return false;
  }
  if (new Set(map.tiles.map((tile) => tileKey(tile.x, tile.y))).size !== map.tiles.length) {
    return false;
  }
  const starterRadius = Math.floor(CONTENT_TUNING.map.starterPatchWidth / 2);
  const starterPlots = map.tiles.filter((tile) => Math.abs(tile.x) <= starterRadius && Math.abs(tile.y) <= starterRadius);
  if (starterPlots.length !== CONTENT_TUNING.map.starterPatchWidth ** 2 || starterPlots.some((tile) => tile.kind !== "plot" || tile.locked || biomeDefinition(tile.biomeId).behavior !== "meadow")) {
    return false;
  }
  if (!map.tiles.some((tile) => tile.x === -2 && tile.y === 0 && tile.kind === "well") || !map.tiles.some((tile) => tile.x === 0 && tile.y === -2 && tile.kind === "bench")) {
    return false;
  }
  if (firstRun && map.tiles.some((tile) => biomeDefinition(tile.biomeId).behavior !== "meadow")) {
    return false;
  }
  if (map.expansionGroups.length !== CONTENT_TUNING.map.expansionGroups || map.expansionGroups.some((group) => group.tileIds.length !== CONTENT_TUNING.map.plotsPerExpansion)) {
    return false;
  }
  const expansionTileIds = new Set<number>();
  for (const group of map.expansionGroups) {
    for (const tileId of group.tileIds) {
      const tile = map.tiles.find((candidate) => candidate.id === tileId);
      if (tile === undefined || !tile.locked || tile.expansionGroupId !== group.id || expansionTileIds.has(tileId)) {
        return false;
      }
      expansionTileIds.add(tileId);
    }
  }
  return true;
}

/**
 * Map candidates use deterministic attempt-suffixed streams. Only a candidate that passes the
 * starter, cap, biome, and expansion validators is committed back into the persisted root map
 * streams, so a seed always resolves to the same valid island without perturbing hazards/drafts.
 */
export function createGardenMap(
  seed: NormalizedSeed,
  firstRun: boolean,
  unlocked: ReadonlySet<string>,
  streams: RandomStreamState[] = createRequiredStreams(seed, [])
): GardenMap {
  const rootShape = randomStreamByLabel(streams, "map.shape");
  const rootBiomes = randomStreamByLabel(streams, "map.biomes");
  const rootExpansions = randomStreamByLabel(streams, "map.expansions");
  const rootResources = randomStreamByLabel(streams, "map.resources");
  for (let attempt = 0; attempt < CONTENT_TUNING.map.generationAttempts; attempt += 1) {
    const shape = mapAttemptStream(seed, "map.shape", attempt);
    const biomes = mapAttemptStream(seed, "map.biomes", attempt);
    const expansions = mapAttemptStream(seed, "map.expansions", attempt);
    const resources = mapAttemptStream(seed, "map.resources", attempt);
    const map = buildGardenMapAttempt(firstRun, unlocked, shape, biomes, expansions, resources);
    if (!validGardenMap(map, firstRun)) {
      continue;
    }
    replaceStreamState(rootShape, shape);
    replaceStreamState(rootBiomes, biomes);
    replaceStreamState(rootExpansions, expansions);
    replaceStreamState(rootResources, resources);
    return map;
  }
  throw new Error("No deterministic map candidate passed Plantboy's required map validators");
}

function createInitialPlayers(options: CreateRunOptions): RunPlayer[] {
  const configurations = options.players === undefined || options.players.length === 0
    ? [{ playerId: 1 }]
    : [...options.players];
  if (configurations.length > CONTENT_TUNING.multiplayer.maxPlayers) {
    throw new RangeError("Plantboy rooms support one to four players");
  }
  const players = configurations.map((configuration, index) => makePlayer(configuration, index + 1));
  players.sort((left, right) => left.joinOrdinal - right.joinOrdinal || left.id - right.id);
  if (new Set(players.map((player) => player.id)).size !== players.length || new Set(players.map((player) => player.joinOrdinal)).size !== players.length || new Set(players.map((player) => player.streamId)).size !== players.length) {
    throw new TypeError("Player IDs, join ordinals, and draft streams must be unique");
  }
  return players;
}

export function addLatePlayer(state: RunState, configuration: RunPlayerConfig): RunPlayer | undefined {
  if (state.players.filter((player) => !player.left).length >= CONTENT_TUNING.multiplayer.maxPlayers || state.shared.quota.generation > CONTENT_TUNING.multiplayer.lateJoinLastGeneration) {
    return undefined;
  }
  if (state.players.some((player) => player.id === configuration.playerId)) {
    return undefined;
  }
  const nextOrdinal = Math.max(0, ...state.players.map((player) => player.joinOrdinal)) + 1;
  const player = makePlayer({ ...configuration, joinOrdinal: configuration.joinOrdinal ?? nextOrdinal }, nextOrdinal);
  if (state.players.some((candidate) => candidate.joinOrdinal === player.joinOrdinal || candidate.streamId === player.streamId)) {
    return undefined;
  }
  state.players.push(player);
  state.players.sort((left, right) => left.joinOrdinal - right.joinOrdinal || left.id - right.id);
  state.streams.push(deriveRandomStream(state.normalizedSeed, `draft.${player.streamId}`));
  state.streams.sort((left, right) => left.label.localeCompare(right.label));
  return player;
}

export function createRunState(options: CreateRunOptions): RunState {
  const normalizedSeed = normalizeRunSeed(options.seed);
  // Standalone deterministic callers receive a reproducible fallback; production authorities
  // supply an opaque per-run ID so profile outcome accounting cannot collide across reruns.
  const stableRunId = runId(options.runId ?? `run-${normalizedSeed.replaceAll(" ", "-")}`);
  const players = createInitialPlayers(options);
  const unlockedContentIds = normalizedUnlocked(options);
  const unlocked = new Set(unlockedContentIds);
  const startingLoadout = resolveStartingLoadout(options, unlocked);
  const firstRun = options.firstRun === true || options.seedCategory === "first";
  const streams = createRequiredStreams(normalizedSeed, players.map((player) => player.streamId));
  const seedCategory: SeedCategory = options.seedCategory ?? (firstRun ? "first" : "random");
  const state: RunState = {
    schemaRevision: RUN_STATE_SCHEMA_REVISION,
    runId: stableRunId,
    normalizedSeed,
    seedCategory,
    startingLoadout,
    mode: options.mode,
    contentRevision: CONTENT_REVISION,
    tuningRevision: TUNING_REVISION,
    tick: 0,
    gardenTick: 0,
    idCounter: 1,
    eventSequence: 0,
    commandSequence: 0,
    streams,
    map: createGardenMap(normalizedSeed, firstRun, unlocked, streams),
    players,
    plants: [],
    devices: [],
    hazards: [],
    pickups: [],
    targetLocks: [],
    queuedCommands: [],
    events: [],
    telemetry: [],
    almanac: {
      plantMatured: [],
      cardsPicked: [],
      biomesVisited: [],
      hazardsSurvived: [],
      hailstormGenSixZeroWithers: false,
      unlockFacts: []
    },
    unlockedContentIds,
    unlockedTiers: [1],
    shared: {
      bloom: BigInt(startingLoadout === "rich_kid" ? CONTENT_TUNING.economy.richKidStartingBloom : CONTENT_TUNING.economy.startingBloom),
      peakBloom: BigInt(startingLoadout === "rich_kid" ? CONTENT_TUNING.economy.richKidStartingBloom : CONTENT_TUNING.economy.startingBloom),
      totalGrossBloomHarvested: 0n,
      vitalityMilli: CONTENT_TUNING.vitality.maximumMilli,
      phase: "active",
      quota: {
        generation: 1,
        target: 0n,
        grossHarvest: 0n,
        carryover: 0n,
        consecutiveMisses: 0,
        pendingGraceBps: 0,
        currentGraceBps: 0,
        generationEndsGardenTick: CONTENT_TUNING.run.generationSecondsEarly * CONTENT_TUNING.tickRateHz
      },
      activeGoldenHourUntilGardenTick: 0,
      beaconProtectionUntilGardenTick: 0,
      secondWindUsed: false,
      nextHazardGardenTick: Number.MAX_SAFE_INTEGER,
      hazardCountThisGeneration: 0,
      retainedTeamCards: []
    }
  };
  const spawnTile = findTile(state, { x: 0, y: -1 });
  if (spawnTile !== undefined) {
    addFact(state.almanac.biomesVisited, spawnTile.biomeId);
  }
  emitTelemetry(state, "run_start", { seed_category: seedCategory });
  if (startingLoadout === "radish") {
    players[0]?.freeSeeds.push("dewdrop_radish" as PlantContentId);
  } else if (startingLoadout === "puffbean") {
    players[0]?.freeSeeds.push("puffbean" as PlantContentId);
  }
  return state;
}

export function nextEntityId(state: RunState): number {
  const id = state.idCounter;
  state.idCounter += 1;
  return id;
}

export function emitEvent(
  state: RunState,
  kind: RunEventKind,
  details: Omit<RunEvent, "sequence" | "tick" | "kind"> = {}
): RunEvent {
  state.eventSequence += 1;
  const event: RunEvent = { sequence: state.eventSequence, tick: state.tick, kind, ...details };
  state.events.push(event);
  if (state.events.length > 512) {
    state.events.splice(0, state.events.length - 512);
  }
  return event;
}

export function emitTelemetry(
  state: RunState,
  kind: TelemetryKind,
  fields: Readonly<Record<string, string | number>>
): void {
  state.telemetry.push({
    kind,
    tick: state.tick,
    generation: state.shared.quota.generation,
    playerCount: activePlayers(state).length,
    fields
  });
  if (state.telemetry.length > 512) {
    state.telemetry.splice(0, state.telemetry.length - 512);
  }
}

export function addFact<T extends string>(values: T[], value: T): void {
  if (!values.includes(value)) {
    values.push(value);
    values.sort();
  }
}

export function findTile(state: RunState, coordinate: TileCoordinate): TileState | undefined {
  return state.map.tiles.find((tile) => tile.x === coordinate.x && tile.y === coordinate.y);
}

export function tileById(state: RunState, tileId: number): TileState | undefined {
  return state.map.tiles.find((tile) => tile.id === tileId);
}

export function playerById(state: RunState, playerId: number): RunPlayer | undefined {
  return state.players.find((player) => player.id === playerId);
}

export function plantById(state: RunState, plantId: number): RunState["plants"][number] | undefined {
  return state.plants.find((plant) => plant.id === plantId);
}

export function deviceById(state: RunState, deviceId: number): RunState["devices"][number] | undefined {
  return state.devices.find((device) => device.id === deviceId);
}

export function activePlayers(state: RunState): RunPlayer[] {
  return state.players.filter((player) => !player.left && !player.shelved && !player.afk);
}

export function connectedPlayers(state: RunState): RunPlayer[] {
  return state.players.filter((player) => !player.left && player.connected && !player.shelved);
}

export function hasCard(state: RunState, player: RunPlayer, cardId: string): boolean {
  const card = CONTENT_CATALOG.cards.find((candidate) => candidate.id === cardId);
  if (card === undefined) {
    return false;
  }
  if (card.scope === "team") {
    return hasTeamCard(state, card.id);
  }
  return player.cards.includes(card.id);
}

export function hasTeamCard(state: RunState, cardId: string): boolean {
  return state.shared.retainedTeamCards.some((ownedCardId) => ownedCardId === cardId) || state.players.some((player) => player.cards.some((ownedCardId) => ownedCardId === cardId));
}

export function sortedPlants(state: RunState): RunState["plants"] {
  return state.plants.sort((left, right) => left.id - right.id);
}

export function sortedDevices(state: RunState): RunState["devices"] {
  return state.devices.sort((left, right) => left.id - right.id);
}

export function sortedHazards(state: RunState): RunState["hazards"] {
  return state.hazards.sort((left, right) => left.id - right.id);
}
