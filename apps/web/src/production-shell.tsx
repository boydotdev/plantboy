import { careTarget, seedPrice, devicePrice, expansionPrice, screenMovement } from "./garden-actions.js";
import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type PointerEvent as ReactPointerEvent } from "react";
import { createAudioBus, type AudioBus } from "@plantboy/audio";
import {
  CONTENT_CATALOG,
  CONTENT_TUNING,
  CONTENT_REVISION,
  CONTENT_LORE,
  HEADLINE_SYNERGIES,
  UNLOCK_FACTS,
  UNLOCK_LORE,
  loreFor,
  TUNING_REVISION
} from "@plantboy/content";
import {
  BrowserProfileStore,
  IndexedDbSoloCheckpointStore,
  PageLifecycleController,
  rememberRoomResume,
  roomResumeFor,
  type PageLifecycleState,
  type ProfileDocument,
  type ProfileSettingsDocument,
  type SoloCheckpointPayload
} from "@plantboy/persistence";
import {
  EMPTY_PRESENTATION_READ_MODEL,
  type PresentationReadModel,
  type RunOutcomeReadModel
} from "@plantboy/renderer";
import {
  AccessibilityMirror,
  createKeyBindings,
  formatBigInt,
  formatVitality,
  LiveRegionAnnouncer,
  normalizeStickVector,
  parseAccessibilitySettings,
  type AccessibilitySettings,
  type InputAction
} from "@plantboy/ui";
import type { LobbyServerMessage, RosterEntry, WireCommand, WireRunEvent } from "@plantboy/protocol";
import { FIRST_RUN_SEED, normalizeRunSeed, type CanonicalRunSnapshot, type RunCheckpoint, type RunEvent, type TelemetryEvent } from "@plantboy/sim";
import { GameCanvas } from "./game-canvas.js";
import { presentationFromCanonicalSnapshot } from "./presentation-store.js";
import { RoomClient, type RoomClientStatus } from "./room-client.js";
import { SoloClient } from "./solo-client.js";
import type { SoloRunCommand } from "./solo-wire.js";
import "./styles.css";

type ShellView = "lobby" | "game" | "shop" | "draft" | "almanac" | "settings" | "summary";
type ActiveAuthority = "none" | "solo" | "room";
type LaunchSeedCategory = "first" | "random" | "daily";
type LaunchLoadout = "sproutling" | "radish" | "puffbean" | "rich_kid";
/**
 * The local solo authority sits in a worker on this machine, so the presentation buffer only
 * needs enough delay to interpolate between per-tick snapshots. Networked rooms keep the
 * renderer's jitter-absorbing default.
 */
const SOLO_PRESENTATION_DELAY_MS = 50;
const ROOM_PRESENTATION_DELAY_MS = 100;


/**
 * A client-side guess at the verb a hover click would ask for, derived only from entities the
 * authority already rendered. The authority still decides the real verb on click; a mismatch
 * shows as the click resolving differently, never as a forged action.
 */
function hoverVerbPreview(readModel: PresentationReadModel, tile: { readonly x: number; readonly y: number } | undefined): string | undefined {
  if (tile === undefined) {
    return undefined;
  }
  let hasRot = false;
  let hasTend = false;
  let hasWell = false;
  let hasPlot = false;
  let hasGround = false;
  let hasDevice = false;
  let plantCondition: string | undefined;
  for (const entity of readModel.entities) {
    if (Math.round(entity.anchor.x) !== tile.x || Math.round(entity.anchor.y) !== tile.y) {
      continue;
    }
    const id = String(entity.id);
    if (id.startsWith("rot-")) hasRot = true;
    else if (entity.kind === "plant") plantCondition = entity.stateToken?.split("-")[0];
    else if (id.startsWith("weed-") || id.startsWith("molehill-") || id.startsWith("resource-")) hasTend = true;
    else if (id.startsWith("well-")) hasWell = true;
    else if (entity.kind === "device") hasDevice = true;
    else if (entity.kind === "plot" && entity.frame !== "clay_plot_locked") hasPlot = true;
    else if (entity.kind === "ground") hasGround = true;
  }
  if (hasRot) return "clean_rot";
  if (hasTend) return "tend";
  if (hasWell) return "refill";
  if (plantCondition !== undefined) {
    if (plantCondition === "mature") return "harvest";
    if (plantCondition === "thirsty" || plantCondition === "wilting") return "water";
    if (plantCondition === "withered") return "uproot";
    return "tend";
  }
  if (hasPlot && !hasDevice) return "plant";
  return hasGround ? "walk" : undefined;
}

const SEED_BELT_ASSETS = [
  ["sproutling", "Sproutling", "/assets/clay/icons/seed_sproutling.png"],
  ["dewdrop_radish", "Dewdrop Radish", "/assets/clay/icons/seed_dewdrop_radish.png"],
  ["sunpetal", "Sunpetal", "/assets/clay/icons/seed_sunpetal.png"],
  ["puffbean", "Puffbean", "/assets/clay/icons/seed_puffbean.png"],
  ["honeyroot", "Honeyroot", "/assets/clay/icons/seed_honeyroot.png"],
  ["glowcap", "Glowcap", "/assets/clay/icons/seed_glowcap.png"],
  ["prickleberry", "Prickleberry", "/assets/clay/icons/seed_prickleberry.png"],
  ["chimebloom", "Chimebloom", "/assets/clay/icons/seed_chimebloom.png"],
  ["emberchili", "Emberchili", "/assets/clay/icons/seed_emberchili.png"],
  ["frostfern", "Frostfern", "/assets/clay/icons/seed_frostfern.png"],
  ["moonmelon", "Moonmelon", "/assets/clay/icons/seed_moonmelon.png"],
  ["crownrose", "Crownrose", "/assets/clay/icons/seed_crownrose.png"]
] as const;
type SeedBeltAsset = (typeof SEED_BELT_ASSETS)[number];
const DEVICE_ASSETS = [
  ["sprinkler_totem", "Sprinkler Totem", "/assets/clay/icons/device_sprinkler_totem.png"],
  ["drip_line", "Drip Line", "/assets/clay/icons/device_drip_line.png"],
  ["seed_slinger", "Seed Slinger", "/assets/clay/icons/device_seed_slinger.png"],
  ["harvest_gnome", "Harvest Gnome", "/assets/clay/icons/device_harvest_gnome.png"],
  ["compost_bin", "Compost Bin", "/assets/clay/icons/device_compost_bin.png"],
  ["scarecrow", "Scarecrow", "/assets/clay/icons/device_scarecrow.png"],
  ["barrow_bot", "Barrow Bot", "/assets/clay/icons/device_barrow_bot.png"],
  ["bloom_beacon", "Bloom Beacon", "/assets/clay/icons/device_bloom_beacon.png"]
] as const;
const EMOTE_ASSETS = [
  ["Alert", "/assets/sprites/icons/emote_alert.png"],
  ["Water", "/assets/sprites/icons/emote_thirst.png"],
  ["Bloom", "/assets/sprites/icons/emote_bloom.png"],
  ["Scared", "/assets/sprites/icons/emote_panic.png"],
  ["Bee", "/assets/sprites/icons/emote_bee.png"],
  ["Thanks", "/assets/sprites/icons/emote_thumbs_up.png"],
  ["Run", "/assets/sprites/icons/emote_run.png"],
  ["Celebrate", "/assets/sprites/icons/emote_celebrate.png"]
] as const;
const REMAPPABLE_ACTIONS = [
  ["move-up", "Move up", "W / ArrowUp"],
  ["move-down", "Move down", "S / ArrowDown"],
  ["move-left", "Move left", "A / ArrowLeft"],
  ["move-right", "Move right", "D / ArrowRight"],
  ["contextual-act", "Contextual act", "Space"],
  ["belt-1", "Seed belt 1", "1"],
  ["belt-2", "Seed belt 2", "2"],
  ["belt-3", "Seed belt 3", "3"],
  ["belt-4", "Seed belt 4", "4"],
  ["belt-5", "Seed belt 5", "5"],
  ["belt-6", "Seed belt 6", "6"],
  ["cycle-belt-back", "Previous seed belt", "Q"],
  ["cycle-belt-forward", "Next seed belt", "E"],
  ["active-card-1", "First active card", "R"],
  ["active-card-2", "Second active card", "F"],
  ["device-trigger", "Device trigger", "T"],
  ["emote", "Emote radial", "G"],
  ["parasol", "Hail Parasol", "H"],
  ["pause", "Pause menu", "Escape"],
  ["zoom-out", "Zoom out", "-"],
  ["zoom-in", "Zoom in", "="]
] as const;
const KNOWN_PROFILE_UNLOCKS = new Set<string>(UNLOCK_FACTS);
const DEFAULT_SEED_IDS = new Set(SEED_BELT_ASSETS.slice(0, 8).map(([id]) => id));
/**
 * FAB3-005: the lobby mirrors the kernel's starting-loadout gate (`resolveStartingLoadout`)
 * so a locked pouch is a disabled option with an unlock hint, never a refusable choice.
 */
const LOADOUT_OPTIONS: readonly { readonly id: LaunchLoadout; readonly label: string; readonly unlockId?: string }[] = [
  { id: "sproutling", label: "Sproutling · standard pouch" },
  { id: "radish", label: "Dewdrop Radish · one free seed", unlockId: "unlock_radish_start" },
  { id: "puffbean", label: "Puffbean · one free seed", unlockId: "unlock_puffbean_start" },
  { id: "rich_kid", label: "Rich Kid · more Bloom, fewer free rerolls", unlockId: "unlock_rich_kid_start" }
];

function loadoutUnlocked(loadout: LaunchLoadout, unlocks: readonly string[]): boolean {
  const unlockId = LOADOUT_OPTIONS.find((option) => option.id === loadout)?.unlockId;
  return unlockId === undefined || unlocks.includes(unlockId);
}

/** Safety net behind the disabled options: never send the authority a loadout it must refuse. */
function unlockedLoadoutFor(loadout: LaunchLoadout, unlocks: readonly string[]): LaunchLoadout {
  return loadoutUnlocked(loadout, unlocks) ? loadout : "sproutling";
}

function roomCodeFromLocation(): string {
  if (typeof window === "undefined") {
    return "";
  }
  const params = new URLSearchParams(window.location.search);
  const pathMatch = /^\/r\/([a-hj-np-z]{5})\/?$/iu.exec(window.location.pathname);
  const candidate = pathMatch?.[1] ?? params.get("room") ?? params.get("join") ?? "";
  return /^[a-hj-np-z]{5}$/iu.test(candidate) ? candidate.toUpperCase() : "";
}

function dailySeedFromResponse(value: unknown): string | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const seed = record["seed"];
  return record["category"] === "daily" && typeof seed === "string" && /^([a-z]+ ){4}[a-z]+$/u.test(seed) ? seed : undefined;
}

/** Best-effort solo analytics only: the server hashes the opaque run ID and accepts no profile data. */
function submitSoloTelemetry(runId: string, events: readonly TelemetryEvent[]): void {
  if (!/^[A-Za-z0-9_-]{16,64}$/u.test(runId)) {
    return;
  }
  const inputCategory = typeof navigator !== "undefined" && navigator.maxTouchPoints > 0 ? "touch" : "keyboard_mouse";
  const accepted = events.slice(0, 32).map((event) => ({
    kind: event.kind,
    tick: event.tick,
    generation: event.generation,
    playerCount: event.playerCount,
    fields: {
      ...event.fields,
      mode: "solo",
      content_revision: CONTENT_REVISION,
      tuning_revision: TUNING_REVISION,
      input_category: inputCategory
    }
  }));
  if (accepted.length === 0) {
    return;
  }
  const body = JSON.stringify({
    runId,
    events: accepted
  });
  const post = (attempt: number): void => {
    void fetch("/api/telemetry", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body
    }).then((response) => {
      if (!response.ok) {
        throw new Error(`telemetry_${response.status}`);
      }
    }).catch(() => {
      if (attempt === 0) {
        window.setTimeout(() => post(1), 500);
      }
    });
  };
  post(0);
}

function profileSettings(settings: AccessibilitySettings): ProfileSettingsDocument {
  return {
    keyBindings: settings.keyBindings,
    holdToToggle: settings.holdToToggle,
    uiScale: settings.uiScale,
    screenShake: settings.screenShake,
    flash: settings.flash,
    reducedMotion: settings.reducedMotion,
    cueVolume: settings.cueVolume,
    musicVolume: settings.musicVolume,
    muted: settings.muted,
    oneHandedTouchMirror: settings.oneHandedTouchMirror,
    colorSafeContrast: settings.colorSafeContrast
  };
}

function lifecycleLabel(state: PageLifecycleState): string {
  switch (state) {
    case "active":
      return "Garden link ready";
    case "suspended":
      return "Garden paused safely";
    case "reconnecting":
      return "Reconnecting garden link";
  }
}

function actionLabel(verb: string | undefined): string {
  if (verb === undefined) {
    return "Act";
  }
  // Verb tokens are internal identifiers ("clean_rot", "stomp_mole"); players read words.
  const words = verb.replaceAll("_", " ");
  return (words[0]?.toUpperCase() ?? "") + words.slice(1);
}


function checkpointPayload(checkpoint: RunCheckpoint): SoloCheckpointPayload {
  return checkpoint as unknown as SoloCheckpointPayload;
}

function roomPath(roomCode: string): string {
  return `/r/${encodeURIComponent(roomCode)}`;
}

function displayCardId(cardId: string): string {
  const definition = CONTENT_CATALOG.cards.find((card) => card.id === cardId);
  return definition?.displayName ?? cardId.split("_").map((word) => word[0]?.toUpperCase() + word.slice(1)).join(" ");
}

function displayContentId(contentId: string): string {
  const definition = [
    ...CONTENT_CATALOG.plants,
    ...CONTENT_CATALOG.cards,
    ...CONTENT_CATALOG.devices,
    ...CONTENT_CATALOG.biomes,
    ...CONTENT_CATALOG.hazards
  ].find((entry) => entry.id === contentId);
  return definition?.displayName ?? displayCardId(contentId);
}

function contentDescription(contentId: string): string {
  return loreFor(contentId)?.mechanic ?? "A discovered garden detail.";
}


function formatCountdown(seconds: number | undefined): string {
  if (seconds === undefined) {
    return "--:--";
  }
  const safe = Math.max(0, Math.floor(seconds));
  return `${Math.floor(safe / 60).toString().padStart(2, "0")}:${(safe % 60).toString().padStart(2, "0")}`;
}


/** Player-facing names for the wire command tokens that can appear in a rejection detail. */
const REJECTION_COMMAND_PHRASES: Record<string, string> = {
  contextual: "that action",
  move: "that move",
  buy_device: "the device purchase",
  buy_expansion: "the expansion purchase",
  repack_device: "the device repack",
  undo_large_spend: "the team undo",
  activate_card: "that card",
  draft_pick: "that draft pick",
  draft_reroll: "the reroll",
  draft_skip: "the draft skip",
  catchup_pick: "that catch-up pick",
  choose_endless: "the Endless choice"
};

/** Short human sentences for the kernel's CommandRejectReason tokens. */
const REJECTION_REASON_PHRASES: Record<string, string> = {
  invalid_state: "that spot can't take it right now",
  invalid_target: "there's no such tile in this garden",
  locked_target: "another gardener is already working that plot",
  out_of_range: "you're too far away",
  insufficient_bloom: "the shared Bloom pool can't cover it",
  insufficient_amber: "you don't have enough Amber",
  cooldown: "it's still recharging",
  capacity: "the garden is at its limit",
  not_offered: "that choice isn't on offer",
  unavailable: "that isn't available right now",
  run_not_active: "the season isn't running",
  shelved_player: "your gardener is napping — any input wakes them"
};

/**
 * FAB5-002: the kernel's `activate_device` path only ever fires the Bloom Beacon
 * (`activateBloomBeacon`); every other device is passive automation, and offering it on the
 * T trigger just manufactures a doomed `command_rejected`. Keep this in sync with the kernel.
 */
const MANUALLY_TRIGGERED_DEVICES: ReadonlySet<string> = new Set(["bloom_beacon"]);

function commandRejectionText(detail: string | undefined): string {
  const [command = "action", reason = "invalid_state"] = detail?.split(":") ?? [];
  // Placement and balance are validated by the shared authority.
  if (command === "buy_device" && reason === "invalid_state") {
    return "Choose an empty bed or grass tile, with enough Bloom for this machine.";
  }
  if (command === "buy_expansion" && reason === "invalid_state") {
    return "the Bench refused the expansion — walk within reach of the Bench and check the Bloom cost.";
  }
  const subject = REJECTION_COMMAND_PHRASES[command] ?? command.replaceAll("_", " ");
  const because = REJECTION_REASON_PHRASES[reason] ?? reason.replaceAll("_", " ");
  return `${subject} was refused — ${because}.`;
}

function eventLabel(event: NonNullable<PresentationReadModel["recentEvents"]>[number], localPlayerId?: number): string {
  const actor = event.playerId === undefined ? "" : `${event.playerId === localPlayerId ? "You" : `Gardener ${event.playerId}`} · `;
  const target = event.tile === undefined ? "the garden" : `plot ${event.tile.x}, ${event.tile.y}`;
  if (event.kind === "command_rejected") {
    return `${actor}${commandRejectionText(event.detail)}`;
  }
  if (event.kind === "plant_harvested") {
    return event.detail === "pickup_banked" ? `${actor}banked a Moonmelon` : `${actor}harvested ${displayContentId(event.contentId ?? "plant")}`;
  }
  if (event.kind === "plant_state_changed") {
    if (event.detail === "wilting") return `${displayContentId(event.contentId ?? "plant")} is wilting`;
    if (event.detail === "rescued") return `${displayContentId(event.contentId ?? "plant")} rescued`;
    if (event.detail === "mature") return `${displayContentId(event.contentId ?? "plant")} is ready`;
    if (event.detail === "chime") return "Chimebloom heard a thirst";
    return event.detail === undefined ? "Plant state changed" : event.detail.replaceAll("_", " ");
  }
  if (event.kind === "action_completed") {
    // FAB5-002: device acts carry the device's contentId, so the feed can attribute automation.
    const device = displayContentId(event.contentId ?? "device");
    if (event.detail === "device_watered") return `${device} · watered ${target}`;
    if (event.detail === "device_planted") return `${device} · replanted ${target}`;
    if (event.detail === "device_harvested") return `${device} · harvested ${target}`;
    if (event.detail === "device_composted") return `${device} · composted a husk at ${target}`;
    if (event.detail === "season_bell_rung") return `${actor}rang the season bell`;
    if (event.detail?.endsWith("_failed") === true) return `${actor}${event.detail.replace("_failed", "")} was refused at ${target}`;
    if (event.detail === "plant") return `${actor}planted at ${target}`;
    if (event.detail === "water") return `${actor}watered ${target}`;
    if (event.detail === "tend") return `${actor}tended ${target}`;
    if (event.detail === "harvest") return `${actor}harvested at ${target}`;
    if (event.detail === "uproot") return `${actor}uprooted ${event.contentId === undefined ? target : displayContentId(event.contentId)}`;
    if (event.detail === "clean_rot") return `${actor}shoveled rot at ${target}`;
    if (event.detail === "card_active") return `${actor}fired an active card`;
    return event.detail === undefined ? `${actor}completed a garden action` : `${actor}${event.detail.replaceAll("_", " ")} at ${target}`;
  }
  if (event.kind === "action_started") return `${actor}started ${event.detail?.replaceAll("_", " ") ?? "an action"} at ${target}`;
  if (event.kind === "command_accepted") return `${actor}asked the garden to ${event.detail?.split("@")[0]?.replaceAll("_", " ") ?? "act"}`;
  if (event.kind === "hazard_telegraph") return `${displayContentId(event.contentId ?? "hazard")} incoming`;
  if (event.kind === "hazard_started") return `${displayContentId(event.contentId ?? "hazard")} is active`;
  if (event.kind === "generation_resolved") return event.detail === "met_early" ? "Season bell rung · golden hour" : event.detail === "met" ? "Quota met · golden hour" : "Quota missed · Blight";
  if (event.kind === "festival_started") return "Festival Bell · all hazards awake";
  if (event.kind === "run_won") return "Festival survived · garden won";
  if (event.kind === "run_collapsed") return "Vitality reached zero";
  if (event.kind === "vitality_changed" && event.detail === "blight") return "Blight struck the garden";
  if (event.kind === "draft_resolved") return event.detail === "skipped" ? "Draft skipped · Amber banked" : `Picked ${displayCardId(event.contentId ?? "card")}`;
  if (event.kind === "purchase") return `${actor}${event.detail === "expansion" ? "opened an expansion" : `spent Bloom on ${displayContentId(event.contentId ?? "device")}`}`;
  if (event.kind === "refund") return `${actor}refunded ${event.contentId === undefined ? "Bloom" : `${displayContentId(event.contentId)} for Bloom`}`;
  return event.detail?.replaceAll("_", " ") ?? event.kind.replaceAll("_", " ");
}

function cardIcon(cardId: string): string {
  return `/assets/sprites/icons/icon_card_${cardId}.png`;
}

function deviceIcon(deviceId: string): string {
  if (deviceId === "pocket_sprinkler" || deviceId === "world_tree") {
    return cardIcon(deviceId === "world_tree" ? "world_tree_seed" : deviceId);
  }
  return `/assets/clay/icons/device_${deviceId}.png`;
}

function audioEvents(events: readonly (RunEvent | WireRunEvent)[], audio: AudioBus | null): void {
  for (const event of events) {
    audio?.playEvent({
      kind: event.kind === "command_rejected" ? "intent_rejected" : event.kind,
      sequence: event.sequence,
      ...(event.contentId === undefined ? {} : { contentId: event.contentId }),
      ...(event.detail === undefined ? {} : { detail: event.detail })
    }, event.tile === undefined ? undefined : { x: event.tile.x, y: event.tile.y });
  }
}

function emoteForLabel(label: string): Extract<WireCommand, { readonly kind: "emote" }>["emote"] {
  switch (label) {
    case "Water": return "water";
    case "Bloom": return "flower";
    case "Scared": return "panic";
    case "Bee": return "bee";
    case "Thanks": return "thumbs_up";
    case "Run": return "run";
    case "Celebrate": return "party";
    default: return "alert";
  }
}

export function ProductionShell(): JSX.Element {
  const profileStore = useMemo(() => new BrowserProfileStore(), []);
  const [profile, setProfile] = useState<ProfileDocument>(() => profileStore.load());
  const settings = useMemo(
    () => parseAccessibilitySettings(profile.settings),
    [profile.settings]
  );
  const keyBindings = useMemo(() => createKeyBindings(settings.keyBindings), [settings.keyBindings]);
  const [view, setView] = useState<ShellView>("lobby");
  const [seed, setSeed] = useState<string>(FIRST_RUN_SEED);
  const [seedCategory, setSeedCategory] = useState<LaunchSeedCategory>("first");
  const [startingLoadout, setStartingLoadout] = useState<LaunchLoadout>("sproutling");
  const [roomCode, setRoomCode] = useState(roomCodeFromLocation);
  const [readModel, setReadModel] = useState<PresentationReadModel>(EMPTY_PRESENTATION_READ_MODEL);
  const [lifecycle, setLifecycle] = useState<PageLifecycleState>("active");
  const [authority, setAuthority] = useState<ActiveAuthority>("none");
  const [soloStatus, setSoloStatus] = useState<"idle" | "starting" | "ready" | "paused" | "error">("idle");
  const [roomStatus, setRoomStatus] = useState<RoomClientStatus>("idle");
  const [roomLobby, setRoomLobby] = useState<LobbyServerMessage | undefined>(undefined);
  const [roomRole, setRoomRole] = useState<"host" | "player" | undefined>(undefined);
  const [roomRoster, setRoomRoster] = useState<readonly RosterEntry[]>([]);
  const [outcome, setOutcome] = useState<RunOutcomeReadModel | undefined>(undefined);
  const [reloadNotice, setReloadNotice] = useState<string | undefined>(undefined);
  const [assetStatus, setAssetStatus] = useState<"loading" | "ready" | "blocked">("loading");
  const [assetMessage, setAssetMessage] = useState("Loading garden art…");
  const [assetRetryToken, setAssetRetryToken] = useState(0);
  const [hoverTile, setHoverTile] = useState<{ readonly x: number; readonly y: number } | undefined>(undefined);
  const [paused, setPaused] = useState(false);
  const [careHeld, setCareHeld] = useState(false);
  const [placingDevice, setPlacingDevice] = useState<string | undefined>();
  const careDispatchRef = useRef<() => void>(() => undefined);
  const placementSequenceRef = useRef(0);
  const [selectedBeltSlot, setSelectedBeltSlot] = useState(1);
  const [onboardingBeat, setOnboardingBeat] = useState(0);
  const [emoteRadialOpen, setEmoteRadialOpen] = useState(false);
  const [checkpointAvailable, setCheckpointAvailable] = useState(false);
  const [launchError, setLaunchError] = useState<string | undefined>(undefined);
  const [dailySeedLoaded, setDailySeedLoaded] = useState(false);
  const [actionError, setActionError] = useState<string | undefined>();
  const [toast, setToast] = useState("");
  const clientRef = useRef<SoloClient | null>(null);
  const roomClientRef = useRef<RoomClient | null>(null);
  const checkpointRef = useRef<IndexedDbSoloCheckpointStore | null>(null);
  const latestCheckpointRef = useRef<SoloCheckpointPayload | undefined>(undefined);
  const soloEventsRef = useRef<RunEvent[]>([]);
  const soloRunIdRef = useRef<string | undefined>(undefined);
  const profileRef = useRef(profile);
  const recordedOutcomeRef = useRef<string | undefined>(undefined);
  const deepLinkRef = useRef<string | undefined>(undefined);
  const draftPresentedRef = useRef<string | undefined>(undefined);
  const draftWasLiveRef = useRef(false);
  /** Cosmetic one-shot: announce the season quota being met so the bell affordance is discoverable. */
  const quotaMetAnnouncedRef = useRef<number | undefined>(undefined);
  const audioRef = useRef<AudioBus | null>(null);
  const mirrorRef = useRef<HTMLDivElement>(null);
  const politeRef = useRef<HTMLDivElement>(null);
  const assertiveRef = useRef<HTMLDivElement>(null);
  const liveRef = useRef<LiveRegionAnnouncer | null>(null);

  const availableSeedAssets = useMemo(() => {
    const approved = new Set(readModel.availableSeedIds ?? DEFAULT_SEED_IDS);
    return SEED_BELT_ASSETS.filter(([id]) => approved.has(id));
  }, [readModel.availableSeedIds]);

  useEffect(() => {
    setSelectedBeltSlot((current) => Math.min(Math.max(1, current), Math.max(1, availableSeedAssets.length)));
  }, [availableSeedAssets.length]);

  if (audioRef.current === null) {
    audioRef.current = createAudioBus({
      cueVolume: settings.cueVolume,
      musicVolume: settings.musicVolume,
      reducedSensory: settings.reducedMotion,
      muted: settings.muted
    });
  }

  if (checkpointRef.current === null) {
    checkpointRef.current = new IndexedDbSoloCheckpointStore();
  }

  const announce = useCallback((message: string, priority: "polite" | "assertive" = "polite") => {
    setToast(message);
    liveRef.current?.announce(message, priority);
  }, []);

  const playUi = useCallback((kind: "ui_click" | "ui_belt" | "ui_emote") => {
    audioRef.current?.playEvent({ kind });
  }, []);

  const persistProfile = useCallback((next: ProfileDocument) => {
    profileRef.current = next;
    profileStore.save(next);
    setProfile(next);
  }, [profileStore]);

  const recordOutcome = useCallback((nextOutcome: RunOutcomeReadModel, runId?: string) => {
    // The run is over: the music bed stops (idempotent) so the outcome phrase and the
    // summary screen live in silence instead of over an endless drone.
    audioRef.current?.stopMusic();
    setOutcome(nextOutcome);
    setView("summary");
    // A win may continue into Endless before a later collapse. Profile totals are recorded at
    // the first authoritative completion boundary for this run, never twice from one run's
    // cumulative gross-harvest total.
    const outcomeKey = runId ?? `${nextOutcome.kind}:${nextOutcome.generation}:${nextOutcome.grossBloom}`;
    if (recordedOutcomeRef.current === outcomeKey) {
      return;
    }
    recordedOutcomeRef.current = outcomeKey;
    const current = profileRef.current;
    if (current.completedRunIds.includes(outcomeKey)) {
      return;
    }
    let grossBloom: bigint;
    try {
      grossBloom = BigInt(nextOutcome.grossBloom);
    } catch {
      return;
    }
    const next: ProfileDocument = {
      ...current,
      unlocks: [...new Set([
        ...current.unlocks,
        ...nextOutcome.unlockFacts.filter((fact) => KNOWN_PROFILE_UNLOCKS.has(fact))
      ])].sort(),
      almanac: {
        plants: [...new Set([...current.almanac.plants, ...nextOutcome.plants])].sort(),
        cards: [...new Set([...current.almanac.cards, ...nextOutcome.cards])].sort(),
        biomes: [...new Set([...current.almanac.biomes, ...nextOutcome.biomes])].sort(),
        hazards: [...new Set([...current.almanac.hazards, ...nextOutcome.hazards])].sort()
      },
      completedRunIds: [outcomeKey, ...current.completedRunIds.filter((entry) => entry !== outcomeKey)].slice(0, 64),
      dailySeedHistory: nextOutcome.dailyIdentity === undefined
        ? current.dailySeedHistory
        : [nextOutcome.dailyIdentity, ...current.dailySeedHistory.filter((entry) => entry !== nextOutcome.dailyIdentity)].slice(0, 64),
      lifetime: {
        ...current.lifetime,
        grossBloom: (BigInt(current.lifetime.grossBloom) + grossBloom).toString(10) as ProfileDocument["lifetime"]["grossBloom"],
        plantsMatured: current.lifetime.plantsMatured + nextOutcome.plants.length,
        bestGeneration: Math.max(current.lifetime.bestGeneration, nextOutcome.generation)
      }
    };
    persistProfile(next);
  }, [persistProfile]);

  const onSoloSnapshot = useCallback((nextSnapshot: CanonicalRunSnapshot, events: readonly RunEvent[] = []) => {
    if (events.length > 0) {
      const seen = new Set(soloEventsRef.current.map((event) => event.sequence));
      for (const event of events) {
        if (!seen.has(event.sequence)) {
          soloEventsRef.current.push(event);
          seen.add(event.sequence);
        }
      }
      soloEventsRef.current.sort((left, right) => left.sequence - right.sequence);
      if (soloEventsRef.current.length > 128) {
        soloEventsRef.current.splice(0, soloEventsRef.current.length - 128);
      }
    }
    const nextReadModel = presentationFromCanonicalSnapshot(
      nextSnapshot as unknown as Parameters<typeof presentationFromCanonicalSnapshot>[0],
      1,
      soloEventsRef.current
    );
    soloRunIdRef.current = nextReadModel.runId;
    setReadModel(nextReadModel);
    if (nextReadModel.outcome !== undefined) {
      recordOutcome(nextReadModel.outcome, nextReadModel.runId);
      if (nextReadModel.outcome.kind === "collapsed") {
        latestCheckpointRef.current = undefined;
        setCheckpointAvailable(false);
        void checkpointRef.current?.clear();
      }
    }
  }, [recordOutcome]);

  const onAuthorityEvents = useCallback((events: readonly (RunEvent | WireRunEvent)[]) => {
    audioEvents(events, audioRef.current);
    for (const event of events) {
      if (event.kind === "command_rejected") {
        const message = commandRejectionText(event.detail);
        announce(message, "assertive");
        setActionError(message);
      }
      if (event.kind === "action_completed" && event.detail === "plant_failed") {
        const message = "That seed could not take root. Check its Bloom price and growing conditions.";
        announce(message, "assertive");
        setActionError(message);
      }
      let completedBeat: number | undefined;
      if (event.kind === "action_completed" && event.detail === "plant") completedBeat = 1;
      if (event.kind === "action_completed" && event.detail === "water") completedBeat = 2;
      if (event.kind === "action_completed" && event.detail === "harvest") completedBeat = 3;
      if (event.kind === "plant_harvested") completedBeat = 3;
      if (event.kind === "purchase" && (event.detail === "expansion" || DEVICE_ASSETS.some(([id]) => id === event.contentId))) completedBeat = 4;
      if (completedBeat !== undefined) {
        setOnboardingBeat((current) => Math.max(current, completedBeat as number));
      }
    }
  }, [announce]);

  const onSoloCheckpoint = useCallback((checkpoint: RunCheckpoint) => {
    const payload = checkpointPayload(checkpoint);
    latestCheckpointRef.current = payload;
    void checkpointRef.current?.save(payload);
    setCheckpointAvailable(true);
  }, []);

  const onSoloTelemetry = useCallback((events: readonly TelemetryEvent[]) => {
    const runId = soloRunIdRef.current;
    if (runId !== undefined) {
      submitSoloTelemetry(runId, events);
    }
  }, []);

  const onSoloStatus = useCallback((status: "idle" | "starting" | "ready" | "paused" | "error", message?: string) => {
    setSoloStatus(status);
    if (status === "ready") {
      setLifecycle("active");
      if (message !== undefined) {
        announce(message, "assertive");
      }
    }
    if (status === "error") {
      audioRef.current?.stopMusic();
      setLaunchError(message ?? "The local garden could not start from that seed.");
      setAuthority("none");
      setView("lobby");
      announce(message ?? "The local garden could not reconnect.", "assertive");
    }
  }, [announce]);

  useEffect(() => {
    const client = new SoloClient(onSoloSnapshot, onSoloStatus, onAuthorityEvents, onSoloCheckpoint, onSoloTelemetry);
    clientRef.current = client;
    return () => {
      client.stop();
      clientRef.current = null;
    };
  }, [onAuthorityEvents, onSoloCheckpoint, onSoloSnapshot, onSoloStatus, onSoloTelemetry]);

  useEffect(() => {
    const client = new RoomClient({
      onStatus(status, message) {
        setRoomStatus(status);
        if (status === "ready" || status === "lobby") {
          setLifecycle("active");
        } else if (status === "connecting" || status === "reconnecting") {
          setLifecycle("reconnecting");
        }
        if ((status === "error" || status === "reload-required") && message !== undefined) {
          announce(message, "assertive");
        }
      },
      onPresentation(update) {
        setReadModel(update.readModel);
        if (update.readModel.outcome !== undefined) {
          recordOutcome(update.readModel.outcome, update.readModel.runId);
        }
      },
      onEvents(events) {
        onAuthorityEvents(events);
      },
      onWelcome(welcome) {
        setRoomRole(welcome.role);
        setRoomRoster(welcome.roster);
        if (welcome.roomCode !== undefined) {
          setRoomCode(welcome.roomCode);
          window.history.replaceState(null, "", roomPath(welcome.roomCode));
          persistProfile(rememberRoomResume(profileRef.current, welcome.roomCode, welcome.resumeKey));
        }
      },
      onLobby(nextLobby) {
        setRoomLobby(nextLobby);
      },
      onRoster(nextRoster) {
        setRoomRoster(nextRoster);
      },
      onReloadRequired(message) {
        setReloadNotice(message);
      }
    });
    roomClientRef.current = client;
    return () => {
      client.disconnect(false);
      roomClientRef.current = null;
    };
  }, [announce, onAuthorityEvents, persistProfile, recordOutcome]);

  useEffect(() => {
    const checkpoint = checkpointRef.current;
    if (checkpoint === null) {
      return;
    }
    void checkpoint.load().then((saved) => {
      if (saved !== undefined) {
        setCheckpointAvailable(true);
        latestCheckpointRef.current = saved;
        announce("Solo checkpoint available.");
      }
    });
  }, [announce]);

  useEffect(() => {
    const controller = new PageLifecycleController((nextState) => {
      setLifecycle(nextState);
      if (nextState === "suspended") {
        setPaused(true);
        if (authority === "solo") {
          const client = clientRef.current;
          // The lifecycle write uses the exact worker reply, never a throttled stale snapshot.
          void client?.requestCheckpoint().then((checkpoint) => {
            if (checkpoint === undefined) {
              return;
            }
            const payload = checkpointPayload(checkpoint);
            latestCheckpointRef.current = payload;
            setCheckpointAvailable(true);
            void checkpointRef.current?.saveNow(payload);
          });
          client?.setPaused(true);
        } else if (authority === "room") {
          roomClientRef.current?.suspend();
        }
      } else if (nextState === "reconnecting") {
        // Returning from a hidden tab: resume the AudioContext so cues and music wake up.
        void audioRef.current?.unlock();
        announce("Reconnecting garden…");
        if (authority === "solo") {
          setPaused(false);
          clientRef.current?.setPaused(false);
        } else if (authority === "room") {
          roomClientRef.current?.resume();
        }
      }
    });
    controller.attach();
    return () => controller.detach();
  }, [announce, authority]);

  useEffect(() => {
    const deepLink = roomCodeFromLocation();
    const client = roomClientRef.current;
    if (deepLink === "" || client === null || deepLinkRef.current === deepLink) {
      return;
    }
    deepLinkRef.current = deepLink;
    const resume = roomResumeFor(profileRef.current, deepLink);
    setAuthority("room");
    setRoomCode(deepLink);
    setView("game");
    void client.connect({
      operation: resume === undefined ? "join" : "resume",
      roomCode: deepLink,
      ...(resume === undefined ? {} : { playerKey: resume.playerKey }),
      displayName: profileRef.current.displayName
    });
  }, []);

  useEffect(() => {
    const polite = politeRef.current;
    const assertive = assertiveRef.current;
    const mirror = mirrorRef.current;
    if (polite === null || assertive === null || mirror === null) {
      return;
    }
    const announcer = new LiveRegionAnnouncer(polite, assertive);
    const accessibilityMirror = new AccessibilityMirror(mirror);
    liveRef.current = announcer;
    accessibilityMirror.update({
      ...(readModel.focusedPlot === undefined ? {} : { focusedPlot: `Focused plot at ${readModel.focusedPlot.target.x}, ${readModel.focusedPlot.target.y}` }),
      ...(readModel.focusedPlot?.contextualVerb === undefined ? {} : { contextualVerb: readModel.focusedPlot.contextualVerb }),
      ...(readModel.hud?.quota === undefined ? {} : { quota: readModel.hud.quota }),
      ...(readModel.hud?.generation === undefined ? {} : { generation: readModel.hud.generation }),
      ...(readModel.hud === undefined ? {} : { vitality: formatVitality(readModel.hud.vitalityMilli) }),
      activeHazards: readModel.hud?.activeHazards ?? [],
      urgentOffScreenTargets: readModel.urgentTargets.length
    });
    return () => {
      announcer.dispose();
      liveRef.current = null;
    };
  }, [readModel]);

  useEffect(() => {
    audioRef.current?.setSettings({
      cueVolume: settings.cueVolume,
      musicVolume: settings.musicVolume,
      reducedSensory: settings.reducedMotion,
      muted: settings.muted
    });
    document.documentElement.style.setProperty("--ui-scale", `${settings.uiScale / 100}`);
    document.documentElement.dataset["reducedMotion"] = settings.reducedMotion ? "true" : "false";
    document.documentElement.dataset["colorSafe"] = settings.colorSafeContrast ? "true" : "false";
  }, [settings]);

  useEffect(() => {
    const hud = readModel.hud;
    if (hud === undefined) {
      return;
    }
    const hazardPressure = Math.min(1, (readModel.hazards?.filter((hazard) => hazard.phase === "active").length ?? 0) * 0.2);
    const vitalityPressure = Math.max(0, 1 - hud.vitalityMilli / 100_000);
    const phasePressure = hud.phase === "festival" ? 0.45 : hud.phase === "endless" ? 0.25 : 0;
    audioRef.current?.setIntensity(Math.min(1, hazardPressure + vitalityPressure * 0.45 + phasePressure), hud.rotTiles ?? 0);
  }, [readModel.hazards, readModel.hud]);

  function updateSettings(patch: Partial<AccessibilitySettings>): void {
    const nextSettings = parseAccessibilitySettings({ ...settings, ...patch });
    persistProfile({ ...profileRef.current, settings: profileSettings(nextSettings) });
  }

  function startSolo(): void {
    const runSeed = seedCategory === "first" ? FIRST_RUN_SEED : seed;
    if (seedCategory === "daily" && !dailySeedLoaded) {
      const message = "Wait for today’s server-confirmed daily seed before starting.";
      setLaunchError(message);
      announce(message, "assertive");
      return;
    }
    try {
      normalizeRunSeed(runSeed);
    } catch {
      const message = "Enter exactly five lowercase words for this garden seed.";
      setLaunchError(message);
      announce(message, "assertive");
      return;
    }
    setLaunchError(undefined);
    void audioRef.current?.unlock();
    audioRef.current?.startMusic();
    roomClientRef.current?.disconnect(true);
    setAuthority("solo");
    setRoomStatus("idle");
    setRoomLobby(undefined);
    setRoomRole(undefined);
    setRoomRoster([]);
    setOutcome(undefined);
    setReloadNotice(undefined);
    recordedOutcomeRef.current = undefined;
    setPaused(false);
    setEmoteRadialOpen(false);
    setHoverTile(undefined);
    latestCheckpointRef.current = undefined;
    soloEventsRef.current = [];
    draftPresentedRef.current = undefined;
    setCheckpointAvailable(false);
    setView("game");
    setOnboardingBeat(0);
    const checkpoint = checkpointRef.current;
    const startOptions = {
      unlockedContentIds: profileRef.current.unlocks.filter((fact) => KNOWN_PROFILE_UNLOCKS.has(fact)),
      seedCategory,
      startingLoadout: unlockedLoadoutFor(startingLoadout, profileRef.current.unlocks)
    };
    if (checkpoint === null) {
      clientRef.current?.start(runSeed, undefined, startOptions);
    } else {
      void checkpoint.clear().finally(() => clientRef.current?.start(runSeed, undefined, startOptions));
    }
    announce(seedCategory === "first" ? "The first garden is ready. Bencho is waiting at the first plot." : "Your selected garden season is ready.");
  }

  async function resumeSolo(): Promise<void> {
    const checkpoint = await checkpointRef.current?.load();
    if (checkpoint === undefined) {
      setCheckpointAvailable(false);
      announce("That solo checkpoint is no longer available.", "assertive");
      return;
    }
    void audioRef.current?.unlock();
    audioRef.current?.startMusic();
    roomClientRef.current?.disconnect(true);
    setAuthority("solo");
    setOutcome(undefined);
    recordedOutcomeRef.current = undefined;
    setPaused(false);
    setEmoteRadialOpen(false);
    setView("game");
    setOnboardingBeat(0);
    latestCheckpointRef.current = checkpoint;
    soloEventsRef.current = [];
    draftPresentedRef.current = undefined;
    clientRef.current?.start(seed, checkpoint as unknown as RunCheckpoint);
    announce("Restoring solo checkpoint…");
  }

  function connectRoom(operation: "create" | "join" | "resume", code?: string, playerKey?: string): void {
    const client = roomClientRef.current;
    if (client === null) {
      announce("The room transport is still initializing.", "assertive");
      return;
    }
    if (operation === "create") {
      const runSeed = seedCategory === "first" ? FIRST_RUN_SEED : seed;
      if (seedCategory === "daily" && !dailySeedLoaded) {
        const message = "Wait for today’s server-confirmed daily seed before hosting.";
        setLaunchError(message);
        announce(message, "assertive");
        return;
      }
      try {
        normalizeRunSeed(runSeed);
      } catch {
        const message = "Enter exactly five lowercase words before hosting this garden.";
        setLaunchError(message);
        announce(message, "assertive");
        return;
      }
      setLaunchError(undefined);
    }
    clientRef.current?.stop();
    setAuthority("room");
    setOutcome(undefined);
    setReloadNotice(undefined);
    recordedOutcomeRef.current = undefined;
    draftPresentedRef.current = undefined;
    setPaused(false);
    setEmoteRadialOpen(false);
    setHoverTile(undefined);
    setView("game");
    setLifecycle("reconnecting");
    setRoomLobby(undefined);
    setRoomRole(undefined);
    setRoomRoster([]);
    void audioRef.current?.unlock();
    audioRef.current?.startMusic();
    void client.connect({
      operation,
      ...(code === undefined ? {} : { roomCode: code }),
      ...(playerKey === undefined ? {} : { playerKey }),
      displayName: profileRef.current.displayName,
      ...(operation === "create" ? {
        desiredSeed: seedCategory === "first" ? FIRST_RUN_SEED : seed,
        seedCategory,
        startingLoadout: unlockedLoadoutFor(startingLoadout, profileRef.current.unlocks),
        unlockedContentIds: profileRef.current.unlocks.filter((fact) => KNOWN_PROFILE_UNLOCKS.has(fact))
      } : {})
    });
  }

  function createRoom(): void {
    connectRoom("create");
    announce("Creating a same-origin room with this run seed.");
  }

  function joinRoom(): void {
    if (!/^[A-HJ-NP-Z]{5}$/u.test(roomCode)) {
      announce("Enter the host's five-letter room code first.", "assertive");
      return;
    }
    const resume = roomResumeFor(profileRef.current, roomCode);
    connectRoom(resume === undefined ? "join" : "resume", roomCode, resume?.playerKey);
    announce(resume === undefined ? `Joining room ${roomCode}.` : `Resuming room ${roomCode}.`);
  }

  function sendAuthorityCommand(command: WireCommand): boolean {
    if (authority === "room") {
      return roomClientRef.current?.sendCommand(command) ?? false;
    }
    if (authority === "solo" && clientRef.current !== null) {
      clientRef.current.command(command as unknown as SoloRunCommand);
      return true;
    }
    return false;
  }

  const ringSeasonBell = useCallback(() => {
    if (sendAuthorityCommand({ kind: "ring_season_bell" })) {
      playUi("ui_click");
      announce("The season bell rings. Golden hour begins.", "assertive");
    }
  }, [announce, authority, clientRef, roomClientRef]);

  function selectedSeedId(): string {
    return availableSeedAssets[selectedBeltSlot - 1]?.[0] ?? availableSeedAssets[0]?.[0] ?? "sproutling";
  }

  function sendContextualAction(target?: { readonly x: number; readonly y: number }): void {
    const resolvedTarget = target ?? readModel.focusedPlot?.target;
    if (resolvedTarget === undefined) {
      announce("Face or select a reachable plot before sending an action.", "assertive");
      return;
    }
    const selectedSeed = selectedSeedId();
    // Deliberately no per-click "intent sent" toast: the authority's own feed, channel meter,
    // and rejection announcements are the meaningful feedback. A toast per click was noise.
    if (authority === "solo") {
      clientRef.current?.contextual(resolvedTarget, selectedSeed);
    } else {
      sendAuthorityCommand({ kind: "contextual", target: resolvedTarget, selectedSeed });
    }
  }

  function resumeInput(): void {
    setPaused(false);
    if (authority === "solo") {
      clientRef.current?.setPaused(false);
    }
  }

  function sendDevicePurchase(deviceId: string): void {
    placementSequenceRef.current = readModel.recentEvents?.at(-1)?.sequence ?? 0;
    setPlacingDevice(deviceId);
    setView("game");
    announce(`Place ${displayContentId(deviceId)} on an empty bed or grass. Escape cancels.`);
  }

  function sendExpansionPurchase(expansionGroupId: number): void {
    if (sendAuthorityCommand({ kind: "buy_expansion", expansionGroupId, quickBuy: true })) {
      announce("Expansion requested.");
    }
  }

  function sendDraftCommand(command: Extract<WireCommand, { readonly kind: "draft_pick" | "draft_reroll" | "draft_skip" }>): void {
    if (sendAuthorityCommand(command)) {
      announce("Choice submitted.");
    }
  }

  function sendLargeSpendUndo(undoId: number): void {
    if (sendAuthorityCommand({ kind: "undo_large_spend", undoId })) {
      announce("Undo requested.");
    }
  }

  function sendDeviceRepack(deviceEntityId: number): void {
    const target = readModel.focusedPlot?.target;
    if (target === undefined) {
      announce("Focus a destination plot before repacking that device.", "assertive");
      return;
    }
    if (sendAuthorityCommand({ kind: "repack_device", deviceEntityId, target, orientation: "south" })) {
      announce("Move requested.");
    }
  }

  function sendCatchUpPick(offerIndex: number, cardId: string): void {
    if (sendAuthorityCommand({ kind: "catchup_pick", offerIndex, cardId })) {
      announce("Welcome gift selected.");
    }
  }

  function sendVoteKick(targetPlayerId: number): void {
    if (authority !== "room") {
      return;
    }
    if (sendAuthorityCommand({ kind: "vote_kick", targetPlayerId })) {
      announce("Vote request sent.");
    }
  }

  function handleAction(action: InputAction): void {
    const needsAuthority = action.kind === "contextual-act" || action.kind === "healthy-uproot" || action.kind === "move" || action.kind === "active-card" || action.kind === "device-trigger" || action.kind === "parasol";
    const authorityReady = authority === "solo"
      ? soloStatus === "ready" || soloStatus === "paused"
      : authority === "room" && roomStatus === "ready";
    if (needsAuthority && !authorityReady) {
      announce(authority === "room" && roomStatus === "lobby" ? "The room is waiting for the host to start the shared garden." : "The garden is still taking root. Controls will activate when it is ready.");
      return;
    }
    const releasingInput = action.phase === "released" || (action.kind === "move" && action.vector.x === 0 && action.vector.y === 0);
    if (paused && !releasingInput && action.kind !== "pause" && action.kind !== "cancel" && action.kind !== "target-tile") {
      return;
    }
    switch (action.kind) {
      case "contextual-act":
        if (action.phase === "released") { setCareHeld(false); return; }
        if (placingDevice !== undefined && action.target !== undefined) {
          sendAuthorityCommand({ kind: "buy_device", deviceId: placingDevice, target: action.target, quickBuy: true });
          return;
        }
        if (action.target === undefined) {
          setCareHeld(true);
          const target = careTarget(readModel);
          if (target !== undefined) sendContextualAction(target);
        } else {
          sendContextualAction(action.target);
        }
        return;
      case "healthy-uproot": {
        const target = action.target ?? readModel.focusedPlot?.target;
        if (target === undefined) {
          announce("Focus the healthy plant you intend to uproot first.", "assertive");
          return;
        }
        if (sendAuthorityCommand({ kind: "contextual", target, healthyUproot: action.phase === "pressed" ? "start" : "cancel" })) {
          announce(action.phase === "pressed" ? "Healthy uproot hold started. Keep holding to confirm." : "Healthy uproot hold cancelled.");
        }
        return;
      }
      case "select-belt":
        playUi("ui_belt");
        setSelectedBeltSlot(action.slot);
        announce(`Seed belt slot ${action.slot} selected.`);
        return;
      case "cycle-belt":
        playUi("ui_belt");
        setSelectedBeltSlot((current) => {
          const length = Math.max(1, availableSeedAssets.length);
          return ((current - 1 + action.direction + length) % length) + 1;
        });
        return;
      case "zoom":
        announce(action.direction > 0 ? "Zoomed in." : "Zoomed out.");
        return;
      case "pause":
        setCareHeld(false);
        if (placingDevice !== undefined) { setPlacingDevice(undefined); return; }
        if (paused) {
          resumeInput();
          announce("Garden resumed.");
          return;
        }
        setPaused(true);
        if (authority === "solo") {
          clientRef.current?.setPaused(true);
        } else if (authority === "room") {
          roomClientRef.current?.sendMove(0, 0);
        }
        announce("Garden paused. Resume when you are ready.");
        return;
      case "cancel":
        resumeInput();
        return;
      case "emote":
        playUi("ui_emote");
        if (action.emote === undefined) {
          setEmoteRadialOpen((open) => !open);
          announce("Emote radial opened.");
        } else if (authority === "room") {
          sendAuthorityCommand({ kind: "emote", emote: emoteForLabel(action.emote) });
          setEmoteRadialOpen(false);
        }
        return;
      case "parasol":
        if (sendAuthorityCommand({ kind: "parasol", holding: action.phase === "pressed" })) {
          if (action.phase === "pressed") {
            announce("Holding Hail Parasol. Stay still for cover.");
          }
        }
        return;
      case "active-card": {
        const cardId = readModel.activeCardIds?.[action.slot - 1];
        if (cardId === undefined) {
          announce("No active garden power is ready.");
          return;
        }
        sendAuthorityCommand({ kind: "activate_card", cardId, ...(readModel.focusedPlot === undefined ? {} : { target: readModel.focusedPlot.target }) });
        return;
      }
      case "device-trigger": {
        // Honest T (FAB5-002): never send activate_device for a passive device — the kernel
        // would reject it. Explain instead.
        const device = readModel.ownedDevices?.find((candidate) => MANUALLY_TRIGGERED_DEVICES.has(candidate.contentId));
        if (device === undefined) {
          const passive = readModel.ownedDevices?.[0];
          announce(passive === undefined
            ? "No placed device is ready to trigger."
            : `${displayContentId(passive.contentId)} works on its own — it has no manual trigger.`);
          return;
        }
        sendAuthorityCommand({ kind: "activate_device", deviceEntityId: device.entityId });
        return;
      }
      case "target-tile":
        // Mouse hover targeting: remember the hovered tile for the client-side verb preview.
        setHoverTile((current) => (current?.x === action.target?.x && current?.y === action.target?.y ? current : action.target));
        return;
      case "move":
        if (authority === "solo") {
          clientRef.current?.move(screenMovement(action.vector));
        } else if (authority === "room") {
          const movement = screenMovement(action.vector);
          roomClientRef.current?.sendMove(movement.x, movement.y);
        }
        return;
    }
  }

  useEffect(() => {
    if (actionError === undefined) return;
    const timer = window.setTimeout(() => setActionError(undefined), 4000);
    return () => window.clearTimeout(timer);
  }, [actionError]);
  careDispatchRef.current = () => {
    if (paused || view !== "game" || placingDevice !== undefined) return;
    const target = careTarget(readModel);
    if (target !== undefined) sendContextualAction(target);
  };
  useEffect(() => {
    if (!careHeld) return;
    const timer = window.setInterval(() => careDispatchRef.current(), 240);
    const release = () => setCareHeld(false);
    window.addEventListener("blur", release);
    return () => { window.clearInterval(timer); window.removeEventListener("blur", release); };
  }, [careHeld]);
  useEffect(() => {
    if (view !== "game" || paused) setCareHeld(false);
    if (authority === "solo") clientRef.current?.setPaused(paused || (view !== "game" && !(view === "draft" && readModel.hud?.phase === "draft")) || (view === "game" && assetStatus !== "ready"));
  }, [view, paused, authority, assetStatus, readModel.hud?.phase]);
  useEffect(() => {
    if (placingDevice !== undefined && readModel.recentEvents?.some(event => event.kind === "purchase" && event.contentId === placingDevice && event.sequence > placementSequenceRef.current)) {
      setPlacingDevice(undefined);
      announce("Machine planted. It will take care of its patch.");
    }
  }, [placingDevice, readModel.recentEvents, announce]);

  const vitality = formatVitality(readModel.hud?.vitalityMilli ?? 100_000);
  const roomConnection = authority === "solo" && soloStatus === "ready"
    ? "Solo garden"
    : authority === "room" && roomStatus === "lobby"
      ? "Room lobby"
      : authority === "room" && roomStatus === "ready"
        ? `Room ${roomCode || "connecting"}`
        : lifecycleLabel(lifecycle);

  const onAssetStatus = useCallback((status: "loading" | "ready" | "blocked", message?: string) => {
    setAssetStatus(status);
    if (message !== undefined) {
      setAssetMessage(message);
    } else if (status === "ready") {
      setAssetMessage("Garden art ready.");
    }
  }, []);

  const retryAssets = useCallback(() => {
    setAssetStatus("loading");
    setAssetRetryToken((token) => token + 1);
    announce("Retrying the garden art download.");
  }, [announce]);

  async function loadDailySeed(): Promise<void> {
    try {
      const response = await fetch("/api/daily-seed", { cache: "no-store", credentials: "same-origin" });
      const dailySeed = response.ok ? dailySeedFromResponse(await response.json() as unknown) : undefined;
      if (dailySeed === undefined) {
        throw new Error("invalid_daily_seed");
      }
      setSeed(dailySeed);
      setSeedCategory("daily");
      setDailySeedLoaded(true);
      setLaunchError(undefined);
      announce("Today’s daily garden is selected.");
    } catch {
      setDailySeedLoaded(false);
      setLaunchError("Today’s daily seed could not be loaded. Choose a five-word seed instead.");
      announce("Today’s garden could not be loaded. Choose a five-word seed instead.", "assertive");
    }
  }

  function copyRoomLink(): void {
    if (roomCode === "") {
      announce("The room code is still loading.", "assertive");
      return;
    }
    const link = new URL(roomPath(roomCode), window.location.origin).toString();
    if (navigator.clipboard?.writeText === undefined) {
      announce(`Room link: ${link}`);
      return;
    }
    void navigator.clipboard.writeText(link).then(
      () => announce("Room link copied."),
      () => announce(`Copy this room link: ${link}`, "assertive")
    );
  }

  function returnFromSurface(): void {
    setView(authority === "none" ? "lobby" : "game");
  }

  // FAB3-001: while the run screen is up, small viewports render it as a fixed
  // single-screen view; this attribute lets the stylesheet lock page scroll there.
  useEffect(() => {
    if (view !== "game") {
      return undefined;
    }
    document.documentElement.setAttribute("data-run-active", "true");
    return () => document.documentElement.removeAttribute("data-run-active");
  }, [view]);

  // FAB4-001: the generation draft must present itself. When the authority enters the draft
  // phase and this gardener holds an unresolved hand, the draft surface auto-opens — once per
  // offer, so Back mid-draft is respected instead of looping. Each client presents only its
  // own hand (readModel.draft is built per localPlayerId in solo and rooms alike); a napping
  // or shelved gardener keeps the existing quiet auto-skip. Shop/almanac/settings are
  // interrupted deliberately: the garden is paused during the draft, so nothing is lost.
  const localGardener = readModel.players?.find((player) => player.id === readModel.localPlayerId);
  const draftLive = readModel.hud?.phase === "draft"
    && readModel.draft !== undefined
    && readModel.draft.resolved !== true
    && readModel.draft.cards.length > 0;
  const draftOfferKey = readModel.draft === undefined ? undefined : `${readModel.runId ?? "pending"}:${readModel.draft.generation}`;
  const draftNapping = localGardener !== undefined && (localGardener.afk || localGardener.shelved);
  useEffect(() => {
    if (!draftLive || draftOfferKey === undefined || draftNapping || authority === "none" || view === "lobby" || view === "summary") {
      return;
    }
    if (draftPresentedRef.current === draftOfferKey) {
      return;
    }
    draftPresentedRef.current = draftOfferKey;
    if (view !== "draft") {
      setView("draft");
    }
    announce("The generation draft is open. Pick a card, reroll, or skip before the countdown ends.", "assertive");
  }, [announce, authority, draftLive, draftNapping, draftOfferKey, view]);

  // Resolution (pick, skip, or the authority's timeout) returns the player to the garden.
  // Only a live-hand → resolved transition bounces the view, so opening the draft surface
  // from the nav outside a draft window still works as a browsable screen.
  useEffect(() => {
    if (draftWasLiveRef.current && !draftLive && view === "draft") {
      setView("game");
      announce("Draft resolved. Back to the garden.");
    }
    draftWasLiveRef.current = draftLive;
  }, [announce, draftLive, view]);
  const quotaMet = readModel.hud?.quotaMet === true && (readModel.hud.phase === "active" || readModel.hud.phase === "endless");
  useEffect(() => {
    if (!quotaMet) {
      quotaMetAnnouncedRef.current = undefined;
      return;
    }
    const generation = readModel.hud?.generation ?? 0;
    if (quotaMetAnnouncedRef.current === generation) {
      return;
    }
    quotaMetAnnouncedRef.current = generation;
    announce("Season quota met. Ring the season bell to draft now, or keep farming surplus.", "assertive");
  }, [announce, quotaMet, readModel.hud?.generation]);
  return (
    <main className="plantboy-app" aria-label="Plantboy application">
      <div ref={politeRef} className="sr-only" />
      <div ref={assertiveRef} className="sr-only" />
      <div ref={mirrorRef} className="canvas-a11y-mirror" />
      <header className="app-header">
        <button className="brand-lockup" type="button" onClick={() => { playUi("ui_click"); audioRef.current?.stopMusic(); setView("lobby"); }} aria-label="Return to Plantboy lobby">
          <img className="brand-lockup__mark" src="/assets/clay/icons/gardener.png" alt="" />
          <span><strong>Plantboy</strong></span>
        </button>
        <div className="connection-pill" data-state={lifecycle} aria-live="polite">
          <span className="connection-pill__dot" aria-hidden="true" />
          {roomConnection}
        </div>
        <nav className="primary-nav" aria-label="Primary">
          {reloadNotice !== undefined && <button type="button" className="is-active" onClick={() => window.location.reload()}>Reload garden</button>}
          <button type="button" className={view === "almanac" ? "is-active" : ""} onClick={() => { playUi("ui_click"); setView("almanac"); }}>Almanac</button>
          <button type="button" className={view === "settings" ? "is-active" : ""} onClick={() => { playUi("ui_click"); setView("settings"); }}>Settings</button>
        </nav>
      </header>

      <section className={`app-stage app-stage--${view}`}>
        {view === "lobby" && <LobbyScreen seed={seed} seedCategory={seedCategory} startingLoadout={startingLoadout} unlocks={profile.unlocks} roomCode={roomCode} checkpointAvailable={checkpointAvailable} launchError={launchError} onSeedChange={(value) => { setSeed(value); setLaunchError(undefined); }} onSeedCategoryChange={(category) => { setSeedCategory(category); setLaunchError(undefined); setDailySeedLoaded(false); if (category === "first") setSeed(FIRST_RUN_SEED); if (category === "daily") void loadDailySeed(); }} onStartingLoadoutChange={setStartingLoadout} onDaily={() => { void loadDailySeed(); }} onRoomCodeChange={setRoomCode} onStart={startSolo} onResume={() => { void resumeSolo(); }} onHost={createRoom} onJoin={joinRoom} />}
        {view === "game" && (
          <GameScreen
            readModel={readModel}
            settings={settings}
            keyBindings={keyBindings}
            selectedBeltSlot={selectedBeltSlot}
            seedAssets={availableSeedAssets}
            onOpenSettings={() => setView("settings")}
            onOpenAlmanac={() => setView("almanac")}
            placingDevice={placingDevice}
            onCancelPlacement={() => setPlacingDevice(undefined)}
            careHeld={careHeld}
            onboardingBeat={onboardingBeat}
            emoteRadialOpen={emoteRadialOpen}
            paused={paused}
            assetStatus={assetStatus}
            assetMessage={assetMessage}
            assetRetryToken={assetRetryToken}
            onRetryAssets={retryAssets}
            hoverTile={hoverTile}
            presentationDelayMs={authority === "room" ? ROOM_PRESENTATION_DELAY_MS : SOLO_PRESENTATION_DELAY_MS}
            onAssetStatus={onAssetStatus}
            onAction={handleAction}
            onBeltSelect={(slot) => { playUi("ui_belt"); setSelectedBeltSlot(slot); }}
            onAdvanceOnboarding={() => setOnboardingBeat((beat) => Math.min(5, beat + 1))}
            onDismissOnboarding={() => setOnboardingBeat(5)}
            onToggleEmote={() => setEmoteRadialOpen((open) => !open)}
            onResume={resumeInput}
            onOpenShop={() => setView("shop")}
            onOpenDraft={() => setView("draft")}
            onLargeSpendUndo={sendLargeSpendUndo}
            onRepackDevice={sendDeviceRepack}
            onCatchUpPick={sendCatchUpPick}
            onVoteKick={sendVoteKick}
            canVoteKick={authority === "room"}
            roomLobby={roomLobby}
            roomRole={roomRole}
            roomRoster={roomRoster}
            roomCode={roomCode}
            onStartRoom={() => {
              if (roomClientRef.current?.startLobby()) {
                announce("Starting room…");
              }
            }}
            onCopyRoomLink={copyRoomLink}
            onRingSeasonBell={ringSeasonBell}
          />
        )}
        {view === "shop" && <ShopScreen readModel={readModel} onBack={() => setView("game")} onPurchase={sendDevicePurchase} onExpansion={sendExpansionPurchase} />}
        {view === "draft" && <DraftScreen draft={readModel.draft} onBack={() => setView("game")} onCommand={sendDraftCommand} />}
        {view === "almanac" && <AlmanacScreen almanac={profile.almanac} unlocks={profile.unlocks} onBack={returnFromSurface} />}
        {view === "settings" && <SettingsScreen settings={settings} onChange={updateSettings} onBack={returnFromSurface} />}
        {view === "summary" && outcome !== undefined && <SummaryScreen seed={seed} outcome={outcome} onAgain={startSolo} onLobby={() => { playUi("ui_click"); setView("lobby"); }} onContinueEndless={() => {
          if (sendAuthorityCommand({ kind: "choose_endless" })) {
            setOutcome(undefined);
            setView("game");
            audioRef.current?.startMusic();
            announce("Endless started. The quota keeps compounding.");
          }
        }} />}
      </section>

      {actionError !== undefined && view === "game" && <div className="garden-error" role="alert">{actionError}</div>}
      <footer className="app-footer">
        <span>{roomConnection}</span>
        {toast !== "" && <span>{toast}</span>}
      </footer>
      <span className="sr-only">Current Vitality {vitality}</span>
    </main>
  );
}

interface LobbyProps {
  readonly seed: string;
  readonly seedCategory: LaunchSeedCategory;
  readonly startingLoadout: LaunchLoadout;
  readonly unlocks: readonly string[];
  readonly roomCode: string;
  readonly checkpointAvailable: boolean;
  readonly launchError?: string | undefined;
  readonly onSeedChange: (value: string) => void;
  readonly onSeedCategoryChange: (value: LaunchSeedCategory) => void;
  readonly onStartingLoadoutChange: (value: LaunchLoadout) => void;
  readonly onDaily: () => void;
  readonly onRoomCodeChange: (value: string) => void;
  readonly onStart: () => void;
  readonly onResume: () => void;
  readonly onHost: () => void;
  readonly onJoin: () => void;
}

function LobbyScreen({ seed, seedCategory, startingLoadout, unlocks, roomCode, checkpointAvailable, launchError, onSeedChange, onSeedCategoryChange, onStartingLoadoutChange, onDaily, onRoomCodeChange, onStart, onResume, onHost, onJoin }: LobbyProps): JSX.Element {
  return (
    <div className="lobby-grid">
      <section className="lobby-hero panel panel--ink">
        <h1>Make a little<br /><em>world</em> thrive.</h1>
        <img className="lobby-key-art" src="/assets/brand/plantboy_key_art.webp" alt="" />
        <img className="title-ornament" src="/assets/brand/title_mark_ornament.png" alt="" />
        <p className="hero-copy">Plant, tend, and bargain with the season. Your hands shape the garden; your choices shape what survives it.</p>
      </section>
      <section className="lobby-actions panel">
        <div className="panel-heading"><span className="section-kicker">Start a run</span></div>
        <label className="field-label" htmlFor="seed-category">Garden kind</label>
        <select id="seed-category" value={seedCategory} onChange={(event) => onSeedCategoryChange(event.target.value as LaunchSeedCategory)}><option value="first">First garden · fixed tutorial</option><option value="random">Five-word seed</option><option value="daily">Today’s daily garden</option></select>
        <label className="field-label" htmlFor="seed-input">Run seed</label>
        <input id="seed-input" className="text-input" value={seed} onChange={(event) => onSeedChange(event.target.value)} disabled={seedCategory === "first" || seedCategory === "daily"} spellCheck={false} autoComplete="off" />
        <p className="field-help">Start with a ready harvest, a thirsty sprout, and room to grow. Share five words to play the same island.</p>
        {launchError !== undefined && <p className="field-help" role="alert">{launchError}</p>}
        <button type="button" className="button button--quiet" onClick={onDaily}>Use today’s daily seed</button>
        <label className="field-label" htmlFor="starting-loadout">Starting pouch</label>
        <select id="starting-loadout" value={startingLoadout} onChange={(event) => onStartingLoadoutChange(event.target.value as LaunchLoadout)}>{LOADOUT_OPTIONS.map((option) => { const locked = !loadoutUnlocked(option.id, unlocks); return <option key={option.id} value={option.id} disabled={locked}>{locked ? `${option.label} · locked — earn its Almanac milestone` : option.label}</option>; })}</select>
        {LOADOUT_OPTIONS.some((option) => !loadoutUnlocked(option.id, unlocks)) && <p className="field-help">Locked pouches open through Almanac milestones.</p>}
        {checkpointAvailable && <p className="checkpoint-note" role="status"><span aria-hidden="true" /> Solo checkpoint detected on this device. <button type="button" className="button button--quiet" onClick={onResume}>Restore it</button></p>}
        <button className="button button--primary button--large" type="button" onClick={onStart}>Grow a solo garden <img className="button__icon" src="/assets/sprites/ui/ui_cursor_plant.png" alt="" /></button>
        <div className="rule-label"><span>or join friends</span></div>
        <button className="button button--secondary" type="button" onClick={onHost}>Host this seed</button>
        <label className="field-label" htmlFor="room-code">Room code</label>
        <div className="input-with-action">
          <input id="room-code" className="text-input text-input--code" value={roomCode} onChange={(event) => onRoomCodeChange(event.target.value.toUpperCase().replace(/[^A-HJ-NP-Z]/gu, "").slice(0, 5))} placeholder="PETAL" inputMode="text" autoComplete="off" maxLength={5} pattern="[A-HJ-NP-Z]{5}" />
          <button className="button button--secondary" type="button" onClick={onJoin}>Join</button>
        </div>
        <p className="field-help">Invite up to three friends with a room link.</p>
      </section>
      <section className="lobby-footnote">
        <img className="leaf-stamp" src="/assets/clay/icons/gardener.png" alt="" />
        <p>Your profile, Almanac, settings, and one solo checkpoint stay on this device. Checkpoints expire after 24 hours.</p>
      </section>
    </div>
  );
}

interface GameProps {
  readonly onOpenSettings: () => void;
  readonly onOpenAlmanac: () => void;
  readonly placingDevice?: string | undefined;
  readonly onCancelPlacement: () => void;
  readonly careHeld: boolean;
  readonly readModel: PresentationReadModel;
  readonly settings: AccessibilitySettings;
  readonly keyBindings: ReturnType<typeof createKeyBindings>;
  readonly selectedBeltSlot: number;
  readonly seedAssets: readonly SeedBeltAsset[];
  readonly onboardingBeat: number;
  readonly emoteRadialOpen: boolean;
  readonly paused: boolean;
  readonly assetStatus: "loading" | "ready" | "blocked";
  readonly assetMessage: string;
  readonly assetRetryToken: number;
  readonly onRetryAssets: () => void;
  readonly hoverTile?: { readonly x: number; readonly y: number } | undefined;
  readonly presentationDelayMs: number;
  readonly onAssetStatus: (status: "loading" | "ready" | "blocked", message?: string) => void;
  readonly onAction: (action: InputAction) => void;
  readonly onBeltSelect: (slot: number) => void;
  readonly onAdvanceOnboarding: () => void;
  readonly onDismissOnboarding: () => void;
  readonly onToggleEmote: () => void;
  readonly onResume: () => void;
  readonly onOpenShop: () => void;
  readonly onOpenDraft: () => void;
  readonly onLargeSpendUndo: (undoId: number) => void;
  readonly onRepackDevice: (deviceEntityId: number) => void;
  readonly onCatchUpPick: (offerIndex: number, cardId: string) => void;
  readonly onVoteKick: (targetPlayerId: number) => void;
  readonly canVoteKick: boolean;
  readonly roomLobby?: LobbyServerMessage | undefined;
  readonly roomRole?: "host" | "player" | undefined;
  readonly roomRoster: readonly RosterEntry[];
  readonly roomCode: string;
  readonly onStartRoom: () => void;
  readonly onCopyRoomLink: () => void;
  readonly onRingSeasonBell: () => void;
}

function GameScreen(props: GameProps): JSX.Element {
  const { readModel, settings, keyBindings, selectedBeltSlot, seedAssets, paused, assetStatus, assetMessage, assetRetryToken, onRetryAssets, hoverTile, presentationDelayMs, onAssetStatus, onAction, onBeltSelect, onResume, onOpenShop, onOpenDraft, roomLobby, roomRole, roomRoster, roomCode, onStartRoom, onCopyRoomLink, onRingSeasonBell, placingDevice, onCancelPlacement, careHeld } = props;
  const hud = readModel.hud;
  const player = readModel.players?.find(candidate => candidate.id === readModel.localPlayerId);
  const quotaProgress = Math.min(100, (hud?.quotaProgressBps ?? 0) / 100);
  const quotaMet = hud?.quotaMet === true && (hud.phase === "active" || hud.phase === "endless");
  const hazard = readModel.hazards?.find(candidate => candidate.phase !== "resolved");
  const hailPresent = readModel.hazards?.some(candidate => candidate.contentId === "hailstorm" && candidate.phase !== "resolved") === true;
  const actionRef = useRef(onAction);
  actionRef.current = onAction;
  useEffect(() => () => {
    actionRef.current({ kind: "parasol", phase: "released", source: "touch" });
  }, [hailPresent]);
  const selected = seedAssets[selectedBeltSlot - 1];
  const seed = CONTENT_CATALOG.plants.find(candidate => candidate.id === selected?.[0]);
  const bloom = BigInt(hud?.bloom ?? "0");
  const hoverVerb = hoverVerbPreview(readModel, hoverTile);
  const [details, setDetails] = useState(false);
  const [removingPlants, setRemovingPlants] = useState(false);
  const touchControls = window.matchMedia("(pointer: coarse)").matches;
  const actWord = touchControls ? "Tap" : "Click";
  const buildRef = useRef(onOpenShop);
  buildRef.current = onOpenShop;
  useEffect(() => {
    const build = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "b" && !event.repeat && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) { event.preventDefault(); buildRef.current(); }
    };
    window.addEventListener("keydown", build);
    return () => window.removeEventListener("keydown", build);
  }, []);
  const harvests = readModel.recentEvents?.filter(event => event.kind === "plant_harvested") ?? [];
  const tip = placingDevice !== undefined ? `${actWord} an empty bed or grass to place ${displayContentId(placingDevice)}.`
    : removingPlants ? "Hold a healthy crop for 2 seconds to remove it. A short tap cancels."
    : (player?.canCharges ?? 10) === 0 ? "Your can is empty. Hold Care to walk to the well and refill."
    : quotaMet ? "A good season! Ring the bell for a new garden power, or keep growing."
    : (hud?.maturePlants ?? 0) > 0 ? `Ready to pick. ${actWord} a sparkling crop, or ${touchControls ? "hold Care" : "hold Space"} to tend this patch.`
    : (hud?.growingPlants ?? 0) < 4 ? `${actWord} an empty bed to plant ${selected?.[1] ?? "your selected seed"}. Hold Care to water and harvest.`
    : (readModel.teamDevices?.length ?? 0) === 0 && bloom >= 35n ? "You can afford a sprinkler. Build one beside your crops to take watering off your hands."
    : "Grow a little. Care a little. Harvest enough Bloom to ring the season bell.";
  const care = (phase: "pressed" | "released") => onAction({ kind: "contextual-act", phase, source: "touch" });
  return <div className={`garden-play ${settings.oneHandedTouchMirror ? "garden-play--mirror" : ""}`}>
    <div className="garden-world">
      <GameCanvas readModel={readModel} settings={settings} keyBindings={keyBindings} placingDevice={placingDevice !== undefined} removingPlants={removingPlants && placingDevice === undefined} presentationDelayMs={presentationDelayMs} assetRetryToken={assetRetryToken} onAction={onAction} onAssetStatus={onAssetStatus} />
      {assetStatus === "blocked" && <div className="asset-gate" role="alert"><strong>The garden art didn’t load</strong><p>{assetMessage}</p><button type="button" className="button button--primary" onClick={onRetryAssets}>Try again</button></div>}
      {assetStatus === "loading" && <div className="asset-loading" role="status">Growing your little world…</div>}
    </div>
    <div className="garden-hud">
      <div className="garden-purse"><img src="/assets/sprites/icons/icon_currency_bloom_24.png" alt=""/><div><small>BLOOM</small><strong>{formatBigInt(hud?.bloom ?? "0")}</strong></div><span className="garden-purse__water" aria-label={`${player?.canCharges ?? 10} water charges`}><span>◕</span> {player?.canCharges ?? 10}<small> / {CONTENT_TUNING.actions.canCharges}</small></span></div>
      <div className={`garden-season ${quotaMet ? "garden-season--ready" : ""}`}><div><span>SEASON {String(hud?.generation ?? 1).padStart(2,"0")}</span><strong>{hud?.phase === "golden_hour" ? "A moment to bloom" : hud?.phase === "festival" ? "The festival!" : quotaMet ? "Ready to ring" : "Grow your garden"}</strong><span className="garden-clock">{formatCountdown(hud?.phaseSecondsRemaining)}</span></div><div className="garden-quota"><span style={{width:`${quotaProgress}%`}}/></div><small>{formatBigInt(hud?.grossHarvest ?? "0")} / {formatBigInt(hud?.quota ?? "40")} Bloom harvested</small></div>
      <div className="garden-tools"><button type="button" onClick={onOpenShop}>Build <span>B</span></button><button type="button" onClick={()=>setDetails(!details)} aria-expanded={details}>Garden <span>☷</span></button><button type="button" aria-label="Pause garden" onClick={()=>onAction({kind:"pause",phase:"pressed",source:"pointer"})}>Ⅱ</button></div>
    </div>
    <div className="garden-health" aria-label={`Garden vitality ${formatVitality(hud?.vitalityMilli ?? 100000)}`}><span>♥</span><div><i style={{width:`${(hud?.vitalityMilli ?? 100000)/1000}%`}}/></div><small>{formatVitality(hud?.vitalityMilli ?? 100000)}</small></div>
    {hazard !== undefined && <div className={`garden-weather garden-weather--${hazard.phase}`} role="status"><strong>{hazard.phase === "telegraph" ? "Incoming: " : ""}{displayContentId(hazard.contentId)}</strong><span>{hazard.phase === "telegraph" ? `${hazard.secondsUntilStart}s to prepare` : contentDescription(hazard.contentId)}</span></div>}
    {roomLobby?.phase === "lobby" && <div className="garden-room"><strong>Room {roomCode} · {roomLobby.playerCount}/{roomLobby.maxPlayers}</strong><button className="button" onClick={onCopyRoomLink}>Copy invitation</button>{roomRole === "host" && <button className="button button--primary" disabled={!roomLobby.canStart} onClick={onStartRoom}>Start together</button>}</div>}
    {details && <aside className="garden-details"><button type="button" className="garden-close" onClick={()=>setDetails(false)} aria-label="Close garden details">×</button><h2>Your garden</h2><div className="garden-signals">{EMOTE_ASSETS.map(([label,src])=><button type="button" key={label} title={label} onClick={()=>onAction({kind:"emote",phase:"pressed",source:"pointer",emote:label})}><img src={src} alt={label}/></button>)}</div><button className="button" onClick={props.onOpenSettings}>Settings</button><button className="button" onClick={props.onOpenAlmanac}>Almanac</button><p>{hud?.growingPlants ?? 0} growing · {hud?.maturePlants ?? 0} ready · {hud?.witheredPlants ?? 0} withered</p><p>{readModel.teamDevices?.length ?? 0} machines · {formatBigInt(player?.amber ?? "0")} Amber</p><p>{touchControls ? "Tap crops to act. Hold Care to water and harvest. Drag the stick to move; pinch the garden to zoom. Swipe the seed pouch for more seeds." : "WASD / arrows to move. Click crops to act. Hold Space to care nearby. Scroll to change seeds; Ctrl + scroll or + / − to zoom."}</p><button className="button" onClick={()=>{setRemovingPlants(true);setDetails(false);}}>Remove healthy crops…</button>{(readModel.activeCardIds ?? []).map((cardId,index)=><button className="button" key={cardId} onClick={()=>onAction({kind:"active-card",phase:"pressed",source:"pointer",slot:index===0?1:2})}>{displayCardId(cardId)} · {index===0?"R":"F"}</button>)}{(readModel.draft?.cards.length ?? 0)>0 && <button className="button" onClick={onOpenDraft}>Choose a garden power</button>}{(player?.cards.length ?? 0)>0 && <p>Garden powers: {player?.cards.map(displayCardId).join(" · ")}</p>}{readModel.largeSpendUndo !== undefined && <button className="button" onClick={()=>props.onLargeSpendUndo(readModel.largeSpendUndo?.id ?? 0)}>Undo last purchase · {readModel.largeSpendUndo.secondsRemaining}s</button>}<TeamRoster players={readModel.players} localPlayerId={readModel.localPlayerId} roster={roomRoster} canVoteKick={props.canVoteKick} onVoteKick={props.onVoteKick}/>{readModel.ownedDevices?.map(device=><button className="button" key={device.entityId} onClick={()=>props.onRepackDevice(device.entityId)}>Move {displayContentId(device.contentId)}</button>)}</aside>}
    {placingDevice !== undefined && <div className="garden-placement" role="status"><strong>Plant a {displayContentId(placingDevice)}</strong><span>{devicePrice(readModel,placingDevice)} Bloom · {actWord.toLowerCase()} an empty bed or grass</span><button type="button" onClick={onCancelPlacement}>Cancel ×</button></div>}
    {!touchControls && hoverVerb !== undefined && hoverTile !== undefined && <div className="garden-hover" aria-hidden="true">{placingDevice !== undefined ? "Place machine" : hoverVerb === "plant" ? `Plant ${selected?.[1]} · ${selected===undefined?0:seedPrice(readModel,selected[0])} Bloom` : actionLabel(hoverVerb)}</div>}
    <div className="garden-bottom">
      <div className="garden-touch"><FloatingStick onAction={onAction}/></div>
      <div className="garden-quick-actions">{hailPresent && <button type="button" onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);onAction({kind:"parasol",phase:"pressed",source:"touch"});}} onPointerUp={()=>onAction({kind:"parasol",phase:"released",source:"touch"})} onPointerCancel={()=>onAction({kind:"parasol",phase:"released",source:"touch"})} onBlur={()=>onAction({kind:"parasol",phase:"released",source:"touch"})}>☂<small>Hold parasol</small></button>}{(readModel.activeCardIds ?? []).slice(0,2).map((id,index)=><button type="button" key={id} onClick={()=>onAction({kind:"active-card",phase:"pressed",source:"touch",slot:index===0?1:2})}><img src={cardIcon(id)} alt=""/><small>{displayCardId(id)}</small></button>)}</div>
      <div className="garden-guide" role="status"><span className="garden-guide__leaf">❧</span><p>{tip}</p>{removingPlants && <button type="button" className="garden-bell" onClick={()=>setRemovingPlants(false)}>Done</button>}{quotaMet && !removingPlants && <button type="button" className="garden-bell" onClick={onRingSeasonBell}>Ring the bell <span>→</span></button>}</div>
      <div className="garden-tray"><div className="garden-tray__label"><small>SEED POUCH</small><strong>{selected?.[1]}</strong><span>{seed === undefined ? "" : `${seed.growTicks / 20}s · ${seed.waterings} water · ${seed.baseYield} Bloom`}</span></div><div className="garden-seeds" aria-label="Seed pouch">{seedAssets.map(([id,label,src],index)=>{const cost=seedPrice(readModel,id);return <button type="button" key={id} className={`garden-seed ${selectedBeltSlot===index+1?"is-selected":""} ${bloom<BigInt(cost)?"is-expensive":""}`} onClick={()=>onBeltSelect(index+1)} aria-pressed={selectedBeltSlot===index+1} aria-label={`Select ${label}, ${cost} Bloom`} title={`${label} · ${cost} Bloom. ${contentDescription(id)}`}><small>{index+1}</small><img src={src} alt=""/><span>{formatBigInt(String(cost))}</span></button>;})}</div><button type="button" className={`garden-care ${careHeld?"is-held":""}`} onPointerDown={event=>{event.currentTarget.setPointerCapture(event.pointerId);care("pressed");}} onPointerUp={()=>care("released")} onPointerCancel={()=>care("released")} onKeyDown={event=>{if(event.key===" "||event.key==="Enter"){event.preventDefault();care("pressed");}}} onKeyUp={event=>{if(event.key===" "||event.key==="Enter")care("released");}} onBlur={()=>care("released")}><strong>{careHeld?"Caring…":"Care"}</strong><small>{touchControls ? "hold to tend" : "hold Space"}</small></button></div>
    </div>
    <FeedbackTicker events={readModel.recentEvents} localPlayerId={readModel.localPlayerId}/>
    {harvests.length>0 && <span className="garden-harvest-pop" key={harvests.at(-1)?.sequence}>+{formatBigInt(harvests.at(-1)?.amount ?? "0")} Bloom</span>}
    {(readModel.catchUpOffers?.length ?? 0)>0 && <div className="garden-details"><h2>Pick your welcome gifts</h2>{readModel.catchUpOffers?.map((offer,index)=><div key={index}>{offer.map(id=><button key={id} className="button" onClick={()=>props.onCatchUpPick(index,id)}>{displayCardId(id)}</button>)}</div>)}</div>}
    {paused && <div className="pause-scrim" role="dialog" aria-modal="true" aria-labelledby="pause-title"><div className="pause-card panel"><span className="section-kicker">Take a breath</span><h2 id="pause-title">A little garden break.</h2><p>{roomRoster.length>1?"Your friends are still tending the shared garden.":"Your garden is paused. Everything will be here when you return."}</p><button type="button" className="button button--primary" onClick={onResume}>Keep growing</button></div></div>}
  </div>;
}

function FeedbackTicker({ events, localPlayerId }: { readonly events?: readonly NonNullable<PresentationReadModel["recentEvents"]>[number][] | undefined; readonly localPlayerId?: number | undefined }): JSX.Element {
  const visible = (events ?? []).slice(-4).reverse();
  return <ol className="feedback-ticker" aria-live="polite" aria-label="Recent garden feedback">{visible.map((event) => <li key={event.sequence} className={`feedback-ticker__item feedback-ticker__item--${event.kind}`}><span>{eventLabel(event, localPlayerId)}</span>{event.amount !== undefined && <strong>{event.kind === "vitality_changed" ? `${event.detail === "drain" || event.detail === "blight" ? "−" : "+"}${(Number(event.amount) / 1000).toFixed(0)}% vitality` : event.kind === "purchase" ? `−${formatBigInt(event.amount)} Bloom` : `+${formatBigInt(event.amount)} Bloom`}</strong>}</li>)}</ol>;
}

function TeamRoster({ players, localPlayerId, roster, canVoteKick, onVoteKick }: { readonly players?: readonly NonNullable<PresentationReadModel["players"]>[number][] | undefined; readonly localPlayerId?: number | undefined; readonly roster: readonly RosterEntry[]; readonly canVoteKick: boolean; readonly onVoteKick: (targetPlayerId: number) => void }): JSX.Element {
  const visible = players?.filter((player) => !player.left) ?? [];
  const lobbyVisible = roster.filter((player) => !player.shelved);
  return <section className="team-roster" aria-label="Gardeners in this run"><div className="hud-row"><span className="hud-label">Gardeners</span><span className="hud-sub">shared Bloom · personal Amber</span></div>{visible.length > 0 ? <ul>{visible.map((player) => <li key={player.id} className={player.id === localPlayerId ? "is-local" : ""}><span className="team-roster__dot" data-state={player.left ? "away" : !player.connected ? "away" : player.shelved ? "shelved" : player.afk ? "afk" : "ready"} aria-hidden="true" /><span className="team-roster__name">{player.id === localPlayerId ? "You" : `Gardener ${player.id}`}</span><span className="team-roster__state">{!player.connected ? "reconnecting" : player.shelved ? "shelved" : player.afk ? "napping" : `${player.cards.length} cards`}</span>{canVoteKick && player.id !== localPlayerId && <button type="button" className="button button--quiet" onClick={() => onVoteKick(player.id)}>Vote remove</button>}</li>)}</ul> : lobbyVisible.length > 0 ? <ul>{lobbyVisible.map((player) => <li key={player.playerId} className={player.playerId === localPlayerId ? "is-local" : ""}><span className="team-roster__dot" data-state={!player.connected ? "away" : player.shelved ? "shelved" : player.afk ? "afk" : "ready"} aria-hidden="true" /><span className="team-roster__name">{player.playerId === localPlayerId ? "You" : player.displayName}</span><span className="team-roster__state">{!player.connected ? "reconnecting" : player.shelved ? "shelved" : player.afk ? "napping" : `${player.role} · ready`}</span>{canVoteKick && player.playerId !== localPlayerId && <button type="button" className="button button--quiet" onClick={() => onVoteKick(player.playerId)}>Vote remove</button>}</li>)}</ul> : <p className="team-roster__empty">Waiting for the room handshake.</p>}</section>;
}

function FloatingStick({ onAction }: { readonly onAction: (action: InputAction) => void }): JSX.Element {
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const knobRef = useRef<HTMLSpanElement>(null);
  const actionRef = useRef(onAction);

  useEffect(() => {
    actionRef.current = onAction;
  }, [onAction]);

  function sendVector(x: number, y: number): void {
    if (knobRef.current !== null) knobRef.current.style.transform = `translate(${x * 22}px, ${y * 22}px)`;
    actionRef.current({ kind: "move", phase: "changed", source: "touch", vector: { x, y } });
  }

  function pointVector(event: ReactPointerEvent<HTMLButtonElement>): { readonly x: number; readonly y: number } | undefined {
    const origin = originRef.current;
    if (origin === null) {
      return undefined;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    return normalizeStickVector(origin, { x: event.clientX, y: event.clientY }, Math.min(rect.width, rect.height) / 2);
  }

  function releaseStick(target?: HTMLButtonElement, pointerId?: number): void {
    originRef.current = null;
    if (target !== undefined && pointerId !== undefined && target.hasPointerCapture(pointerId)) {
      target.releasePointerCapture(pointerId);
    }
    sendVector(0, 0);
  }

  useEffect(() => {
    const release = () => releaseStick();
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("blur", release);
      release();
    };
  }, []);

  return <button type="button" className="touch-stick" aria-label="Floating movement stick" onPointerDown={(event) => { const rect = event.currentTarget.getBoundingClientRect(); originRef.current = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }; event.currentTarget.setPointerCapture(event.pointerId); const vector = pointVector(event); if (vector !== undefined) sendVector(vector.x, vector.y); }} onPointerMove={(event) => { const vector = pointVector(event); if (vector !== undefined) sendVector(vector.x, vector.y); }} onPointerUp={(event) => releaseStick(event.currentTarget, event.pointerId)} onPointerCancel={(event) => releaseStick(event.currentTarget, event.pointerId)} onKeyDown={(event) => { const vector = event.key === "ArrowUp" ? { x: 0, y: -1 } : event.key === "ArrowDown" ? { x: 0, y: 1 } : event.key === "ArrowLeft" ? { x: -1, y: 0 } : event.key === "ArrowRight" ? { x: 1, y: 0 } : undefined; if (vector !== undefined) { event.preventDefault(); sendVector(vector.x, vector.y); } }} onKeyUp={(event) => { if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)) { event.preventDefault(); sendVector(0, 0); } }} onBlur={() => releaseStick()}><span ref={knobRef} aria-hidden="true" /></button>;
}

function ShopScreen({ readModel, onBack, onPurchase, onExpansion }: { readonly readModel: PresentationReadModel; readonly onBack: () => void; readonly onPurchase: (deviceId: string) => void; readonly onExpansion: (expansionGroupId: number) => void }): JSX.Element {
  const existingCopies = new Map<string, number>();
  for (const device of readModel.teamDevices ?? []) {
    existingCopies.set(device.contentId, (existingCopies.get(device.contentId) ?? 0) + 1);
  }
  const bloom = BigInt(readModel.hud?.bloom ?? "0");
  return <Surface className="surface--shop" title="Potting Bench" eyebrow="Spend Bloom with a plan" onBack={onBack}>
    <p className="surface-intro">Choose a machine, then tap where it belongs in the garden. Place a sprinkler in an empty bed to water its eight neighbors. Your own care still earns the hand-tended harvest bonus.</p>
    <section className="shop-section"><div className="shop-section__heading"><div><span className="section-kicker">Eight devices · team property</span><h2>A helping hand</h2></div><span className="shop-section__rule">copies scale ×1.6</span></div><div className="shop-grid">{DEVICE_ASSETS.map(([id, device, src], index) => { const lore = CONTENT_LORE[id]; const copies = existingCopies.get(id) ?? 0; const price = devicePrice(readModel, id); const cost = `${price} Bloom`; return <button type="button" className="shop-item" key={id} disabled={bloom < BigInt(devicePrice(readModel, id))} onClick={() => onPurchase(id)}><span className="shop-item__index">{String(index + 1).padStart(2, "0")} · {copies} owned</span><img className="shop-item__icon" src={src} alt="" /><strong>{device}</strong><span className="shop-item__price">{cost}</span><small>{lore?.mechanic ?? "Placement and Bloom are checked before building."}</small></button>; })}</div></section>
    <section className="shop-section"><div className="shop-section__heading"><div><span className="section-kicker">Five expansion clusters · 4 plots each</span><h2>Open the island</h2></div><span className="shop-section__rule">25 × 1.9^n</span></div><div className="shop-grid shop-grid--expansions">{(readModel.expansions ?? []).map((group) => { const lore = CONTENT_LORE[group.biomeId]; return <button type="button" className={`shop-item shop-item--expansion ${group.purchased ? "is-purchased" : ""}`} key={group.id} disabled={group.purchased || bloom < BigInt(expansionPrice(group))} onClick={() => onExpansion(group.id)}><span className="shop-item__index">Cluster {String(group.id).padStart(2, "0")} · {group.tileCount} plots</span><strong>{group.purchased ? "Opened" : "Open " + displayContentId(group.biomeId)}</strong><span>{group.purchased ? "The path is part of the garden now." : `${expansionPrice(group)} Bloom · four new beds`}</span><small>{lore?.summary ?? "A new island edge waiting to be tended."}</small></button>; })}</div></section>
  </Surface>;
}

function DraftScreen({ draft, onBack, onCommand }: { readonly draft: PresentationReadModel["draft"]; readonly onBack: () => void; readonly onCommand: (command: Extract<WireCommand, { readonly kind: "draft_pick" | "draft_reroll" | "draft_skip" }>) => void }): JSX.Element {
  const cards = draft?.cards ?? [];
  return <Surface className="surface--draft" title="A new garden power" eyebrow={`Season ${draft?.generation ?? "—"} complete`} onBack={onBack} autoFocus><div className="draft-status"><p className="surface-intro">Pick one power. Plants rest while you choose.</p><span className="draft-timer">{formatCountdown(draft?.secondsRemaining)}<small>to auto-skip</small></span></div>{cards.length === 0 ? <p className="surface-intro">Waiting for choices…</p> : <><div className="draft-grid">{cards.map((cardId, index) => { const definition = CONTENT_CATALOG.cards.find((card) => card.id === cardId); const lore = CONTENT_LORE[cardId]; const rarity = definition?.rarity ?? "common"; return <button type="button" className={`draft-card draft-card--${index} draft-card--${rarity}`} key={cardId} onClick={() => onCommand({ kind: "draft_pick", cardId })} aria-label={`Pick ${displayCardId(cardId)}`}><img className="draft-card__icon" src={cardIcon(cardId)} alt="" /><span>{rarity} · {definition?.scope === "team" ? "team" : "personal"}</span><strong>{displayCardId(cardId)}</strong><p>{lore?.mechanic ?? "Choose this exact card from the current hand."}</p><small>{lore?.role ?? "A build choice that widens the run."}</small><span className="draft-card__pick">Pick</span></button>; })}</div><div className="draft-footnote"><span>One free reroll · later rerolls cost 3 Amber</span><span>Skip: +2 Amber and +3% next-quota grace</span></div><div className="summary-actions"><button type="button" className="button button--secondary" onClick={() => onCommand({ kind: "draft_reroll" })}>Reroll {draft?.freeRerollsRemaining === undefined ? "" : `(${draft.freeRerollsRemaining} free)`}</button><button type="button" className="button button--quiet" onClick={() => onCommand({ kind: "draft_skip" })}>Skip for Amber + grace</button></div></>}</Surface>;
}

function AlmanacScreen({ almanac, unlocks, onBack }: { readonly almanac: ProfileDocument["almanac"]; readonly unlocks: readonly string[]; readonly onBack: () => void }): JSX.Element {
  const knownPlants = new Set(almanac.plants);
  const knownCards = new Set(almanac.cards);
  const knownBiomes = new Set(almanac.biomes);
  const knownHazards = new Set(almanac.hazards);
  const knownUnlocks = new Set(unlocks);
  const totalFacts = CONTENT_CATALOG.plants.length + CONTENT_CATALOG.cards.length + CONTENT_CATALOG.biomes.length + CONTENT_CATALOG.hazards.length;
  const inkedFacts = almanac.plants.length + almanac.cards.length + almanac.biomes.length + almanac.hazards.length;
  const entry = (contentId: string, name: string, learned: boolean, index: number, icon?: string, extra?: string): JSX.Element => <article key={contentId} className={`almanac-entry ${learned ? "is-inked" : ""}`}><span className="almanac-entry__number">{String(index + 1).padStart(2, "0")}</span>{icon === undefined ? <span className="almanac-entry__sigil" aria-hidden="true" /> : <img className="almanac-entry__icon" src={icon} alt="" />}<div><strong>{name}</strong><span>{learned ? "Page inked · learned in a run" : "Page waiting · discover in a run"}</span>{extra !== undefined && <small>{extra}</small>}</div></article>;
  return <Surface title="The Almanac" eyebrow={`Ink the things you learn · ${inkedFacts}/${totalFacts} facts`} onBack={onBack}><p className="surface-intro">Every mature plant, picked card, visited biome, and survived hazard earns a page. Devices are always readable in the Bench catalog. The 12 core unlock milestones widen the garden; the separately attested daily hat stays visible.</p>
    <section className="almanac-section"><div className="almanac-section__heading"><span className="section-kicker">12 plants · 6 tiers</span><h2>Seeds with promises</h2></div><div className="almanac-grid">{CONTENT_CATALOG.plants.map((plant, index) => entry(plant.id, plant.displayName, knownPlants.has(plant.id), index, SEED_BELT_ASSETS.find(([id]) => id === plant.id)?.[2], `${plant.tier === 6 ? "Tier 6" : `Tier ${plant.tier}`} · ${CONTENT_LORE[plant.id]?.summary ?? "Known plant"}`))}</div></section>
    <section className="almanac-section"><div className="almanac-section__heading"><span className="section-kicker">26 cards · smart-bag drafts</span><h2>Build language</h2></div><div className="almanac-grid almanac-grid--cards">{CONTENT_CATALOG.cards.map((card, index) => entry(card.id, card.displayName, knownCards.has(card.id), index, cardIcon(card.id), `${card.rarity} · ${card.scope} · ${CONTENT_LORE[card.id]?.summary ?? "Build choice"}`))}</div></section>
    <section className="almanac-section"><div className="almanac-section__heading"><span className="section-kicker">8 devices · 1:1 with the loop</span><h2>Chores with owners</h2></div><div className="almanac-grid">{CONTENT_CATALOG.devices.map((device, index) => entry(device.id, device.displayName, true, index, deviceIcon(device.id), `${device.baseCost} Bloom base · ${CONTENT_LORE[device.id]?.mechanic ?? "Automates a garden chore"}`))}</div></section>
    <section className="almanac-section"><div className="almanac-section__heading"><span className="section-kicker">6 biomes · 6 hazards</span><h2>Weather with teeth</h2></div><div className="almanac-grid">{CONTENT_CATALOG.biomes.map((biome, index) => entry(biome.id, biome.displayName, knownBiomes.has(biome.id), index, undefined, CONTENT_LORE[biome.id]?.mechanic))}{CONTENT_CATALOG.hazards.map((hazard, index) => entry(hazard.id, hazard.displayName, knownHazards.has(hazard.id), CONTENT_CATALOG.biomes.length + index, undefined, CONTENT_LORE[hazard.id]?.mechanic))}</div></section>
    <section className="almanac-section"><div className="almanac-section__heading"><span className="section-kicker">Designed headline synergies</span><h2>When the garden clicks</h2></div><div className="synergy-grid">{HEADLINE_SYNERGIES.map((synergy) => <article className="synergy-card" key={synergy.name}><strong>{synergy.name}</strong><span>{synergy.pieces.map(displayContentId).join(" + ")}</span><p>{synergy.summary}</p></article>)}</div></section>
    <section className="almanac-section"><div className="almanac-section__heading"><span className="section-kicker">12 core milestones + 1 attested hat</span><h2>Widening, never strengthening</h2></div><div className="unlock-grid">{UNLOCK_LORE.map((unlock, index) => <article className={`unlock-entry ${knownUnlocks.has(unlock.id) ? "is-earned" : ""}`} key={unlock.id}><span>{String(index + 1).padStart(2, "0")}</span><div><strong>{unlock.name}</strong><p>{unlock.requirement}</p><small>{knownUnlocks.has(unlock.id) ? `Earned · ${unlock.reward}` : `Locked · ${unlock.reward}`}</small></div></article>)}</div></section>
  </Surface>;
}

function SettingsScreen({ settings, onChange, onBack }: { readonly settings: AccessibilitySettings; readonly onChange: (patch: Partial<AccessibilitySettings>) => void; readonly onBack: () => void }): JSX.Element {
  return <Surface title="Settings" eyebrow="Make the garden fit your hands" onBack={onBack}><div className="settings-layout"><section className="settings-group"><span className="section-kicker">Presentation</span><label className="setting-row"><span><strong>UI scale</strong><small>Menus stay independent from pixel art zoom.</small></span><select value={settings.uiScale} onChange={(event) => onChange({ uiScale: Number(event.target.value) as AccessibilitySettings["uiScale"] })}><option value="100">100%</option><option value="125">125%</option><option value="150">150%</option></select></label><label className="setting-row setting-row--check"><span><strong>Reduced motion</strong><small>Swap fountains and shake for simple feedback.</small></span><input type="checkbox" checked={settings.reducedMotion} onChange={(event) => onChange({ reducedMotion: event.target.checked })} /></label><label className="setting-row setting-row--check"><span><strong>Screen shake</strong><small>Only Moonmelon, hazard arrival, and death may shake.</small></span><input type="checkbox" checked={settings.screenShake} onChange={(event) => onChange({ screenShake: event.target.checked })} /></label><label className="setting-row setting-row--check"><span><strong>Flash</strong><small>Keep urgent state cues without strobing.</small></span><input type="checkbox" checked={settings.flash} onChange={(event) => onChange({ flash: event.target.checked })} /></label></section><section className="settings-group"><span className="section-kicker">Sound</span><label className="setting-row setting-row--check"><span><strong>Mute all sound</strong></span><input type="checkbox" checked={settings.muted} onChange={(event) => onChange({ muted: event.target.checked })} /></label><label className="range-row"><span>Cue volume <output>{Math.round(settings.cueVolume * 100)}%</output></span><input type="range" min="0" max="1" step="0.05" value={settings.cueVolume} onChange={(event) => onChange({ cueVolume: Number(event.target.value) })} /></label><label className="range-row"><span>Music volume <output>{Math.round(settings.musicVolume * 100)}%</output></span><input type="range" min="0" max="1" step="0.05" value={settings.musicVolume} onChange={(event) => onChange({ musicVolume: Number(event.target.value) })} /></label></section><section className="settings-group"><span className="section-kicker">Access</span><label className="setting-row setting-row--check"><span><strong>One-handed touch mirror</strong><small>Move the stick and active controls to the other side.</small></span><input type="checkbox" checked={settings.oneHandedTouchMirror} onChange={(event) => onChange({ oneHandedTouchMirror: event.target.checked })} /></label><label className="setting-row setting-row--check"><span><strong>Color-safe contrast</strong><small>Keep state readable through silhouette and texture.</small></span><input type="checkbox" checked={settings.colorSafeContrast} onChange={(event) => onChange({ colorSafeContrast: event.target.checked })} /></label><label className="setting-row setting-row--check"><span><strong>Hold-to-toggle</strong><small>Convert long holds into a toggle where safe.</small></span><input type="checkbox" checked={settings.holdToToggle} onChange={(event) => onChange({ holdToToggle: event.target.checked })} /></label><p className="remap-note">Keyboard remapping is stored in your local profile. Defaults include WASD / arrows, Space, 1–6, Q/E, R/F/T, G, H, −/=, and Esc.</p>{REMAPPABLE_ACTIONS.map(([action, label, fallback]) => <label className="remap-row" key={action}><span>{label}</span><input aria-label={`Remap ${label}`} value={settings.keyBindings[action]?.[0] ?? fallback} onChange={(event) => onChange({ keyBindings: { ...settings.keyBindings, [action]: [event.target.value] } })} /></label>)}</section></div></Surface>;
}

function SummaryScreen({ seed, outcome, onAgain, onLobby, onContinueEndless }: { readonly seed: string; readonly outcome: RunOutcomeReadModel; readonly onAgain: () => void; readonly onLobby: () => void; readonly onContinueEndless: () => void }): JSX.Element {
  const won = outcome.kind === "won";
  const phase = outcome.phase === "endless" ? "Endless" : outcome.phase === "won" ? "Festival survived" : outcome.phase === "collapsed" ? "Blight collapse" : outcome.phase ?? "Season complete";
  const collapseReason = outcome.reason === undefined || outcome.reason.length === 0 || outcome.reason === "vitality_zero"
    ? ""
    : ` · ${outcome.reason.replaceAll("_", " ")}`;
  return <Surface title="Run summary" eyebrow="Season results" onBack={onLobby}><div className="summary-card"><img className="summary-card__leaf" src="/assets/clay/icons/gardener.png" alt="" /><h2>{won ? "Garden won" : "Garden collapsed"}</h2><p>{won ? "The Festival Bell held for a full minute. Endless is optional." : `Vitality reached zero${collapseReason}.`}</p><dl className="summary-facts"><div><dt>Seed</dt><dd>{seed}</dd></div><div><dt>Result</dt><dd>{won ? "Garden won · Festival survived" : "Garden collapsed · Blight/death"}</dd></div><div><dt>Generation</dt><dd>{outcome.generation} · {phase}</dd></div><div><dt>Gross Bloom</dt><dd>{formatBigInt(outcome.grossBloom)}</dd></div><div><dt>Learned this run</dt><dd>{outcome.plants.length} plants · {outcome.cards.length} cards · {outcome.biomes.length} biomes · {outcome.hazards.length} hazards</dd></div></dl><div className="summary-attribution"><div className="summary-attribution__heading"><span className="section-kicker">Run contribution</span><span>Bloom · rescues · rot</span></div>{(outcome.players ?? []).map((player) => <div className="summary-attribution__row" key={player.id}><strong>{player.id === outcome.players?.[0]?.id ? "Gardener 1 · host/solo" : `Gardener ${player.id}`}</strong><span>{formatBigInt(player.bloomHarvested)} 🌸</span><span>{player.plantsRescued} rescued</span><span>{player.rotShoveled} rot</span><span>{player.afk ? "AFK" : player.connected ? "present" : "reconnected"}</span></div>)}</div><div className="summary-discoveries"><span className="section-kicker">Pages inked</span><p>{[...outcome.plants, ...outcome.cards, ...outcome.biomes, ...outcome.hazards].map(displayContentId).join(" · ") || "No new pages this boundary."}</p></div><div className="summary-actions">{won && <button type="button" className="button button--primary" onClick={onContinueEndless}>Continue Endless</button>}<button type="button" className={won ? "button button--secondary" : "button button--primary"} onClick={onAgain}>Grow again</button><button type="button" className="button button--secondary" onClick={onLobby}>Back to lobby</button></div></div></Surface>;
}

function Surface({ title, eyebrow, onBack, autoFocus = false, className, children }: { readonly title: string; readonly eyebrow: string; readonly onBack: () => void; readonly autoFocus?: boolean; readonly className?: string; readonly children: JSX.Element | JSX.Element[] }): JSX.Element {
  const surfaceRef = useRef<HTMLDivElement>(null);
  // FAB4-001: an auto-presented surface must receive keyboard focus so Tab reaches its
  // controls immediately; the container itself is focusable without joining the tab order.
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
    if (autoFocus) {
      surfaceRef.current?.focus({ preventScroll: true });
    }
  }, [autoFocus]);
  return <div ref={surfaceRef} {...(autoFocus ? { tabIndex: -1 } : {})} className={`surface panel${className === undefined ? "" : ` ${className}`}`}><div className="surface-heading"><div><span className="section-kicker">{eyebrow}</span><h1>{title}</h1></div><button type="button" className="button button--quiet" onClick={onBack}>← Back</button></div>{children}</div>;
}
