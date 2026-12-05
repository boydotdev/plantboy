import { PROFILE_SCHEMA_REVISION, isBigIntWire, type BigIntWire } from "@plantboy/contracts";

export const PROFILE_STORAGE_KEY = "plantboy.profile.v1" as const;
const PROFILE_BACKUP_KEY = "plantboy.profile.v1.backup" as const;

export interface ProfileSettingsDocument {
  readonly keyBindings: Readonly<Record<string, readonly string[]>>;
  readonly holdToToggle: boolean;
  readonly uiScale: 100 | 125 | 150;
  readonly screenShake: boolean;
  readonly flash: boolean;
  readonly reducedMotion: boolean;
  readonly cueVolume: number;
  readonly musicVolume: number;
  /** Additive since audio overhaul; tolerant parse defaults false, so no schema-revision bump. */
  readonly muted: boolean;
  readonly oneHandedTouchMirror: boolean;
  readonly colorSafeContrast: boolean;
}

export interface AlmanacDocument {
  readonly plants: readonly string[];
  readonly cards: readonly string[];
  readonly biomes: readonly string[];
  readonly hazards: readonly string[];
}

/** A local-only credential for reconnecting a room the player already joined. */
export interface RoomResumeDocument {
  readonly roomCode: string;
  readonly playerKey: string;
  readonly updatedAt: number;
}

export interface ProfileDocument {
  readonly schema: typeof PROFILE_SCHEMA_REVISION;
  readonly profileId: string;
  readonly displayName: string;
  readonly settings: ProfileSettingsDocument;
  readonly cosmetics: Readonly<Record<string, string>>;
  readonly tutorialFlags: Readonly<Record<string, boolean>>;
  readonly almanac: AlmanacDocument;
  readonly achievements: readonly string[];
  readonly unlocks: readonly string[];
  readonly lifetime: {
    readonly grossBloom: BigIntWire;
    readonly plantsMatured: number;
    readonly bestGeneration: number;
  };
  readonly dailySeedHistory: readonly string[];
  /** Bounded authority run IDs prevent a reconnect or reload from double-counting one outcome. */
  readonly completedRunIds: readonly string[];
  readonly roomResumes: readonly RoomResumeDocument[];
  /** Retained for profile schema compatibility with pre-room structured records. */
  readonly roomResumeKeys: readonly string[];
  readonly updatedAt: number;
}

export interface ProfileStore {
  load(): ProfileDocument;
  save(document: ProfileDocument): void;
}

const DEFAULT_SETTINGS: ProfileSettingsDocument = {
  keyBindings: {},
  holdToToggle: false,
  uiScale: 100,
  screenShake: true,
  flash: true,
  reducedMotion: false,
  cueVolume: 0.8,
  musicVolume: 0.55,
  muted: false,
  oneHandedTouchMirror: false,
  colorSafeContrast: false
};

function randomProfileId(): string {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi !== undefined && typeof cryptoApi.randomUUID === "function") {
    return `profile-${cryptoApi.randomUUID()}`;
  }
  return `profile-local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function stringList(value: unknown, max = 256): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0).slice(0, max)
    : [];
}

function stringMap(value: unknown, max = 128): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value).slice(0, max)) {
    if (key.length <= 80 && typeof entry === "string" && entry.length <= 160) {
      result[key] = entry;
    }
  }
  return result;
}

function boolMap(value: unknown, max = 128): Record<string, boolean> {
  if (!isRecord(value)) {
    return {};
  }
  const result: Record<string, boolean> = {};
  for (const [key, entry] of Object.entries(value).slice(0, max)) {
    if (key.length <= 80 && typeof entry === "boolean") {
      result[key] = entry;
    }
  }
  return result;
}

function settingsFromUnknown(value: unknown): ProfileSettingsDocument {
  const candidate = isRecord(value) ? value : {};
  const rawBindings = isRecord(candidate["keyBindings"]) ? candidate["keyBindings"] : {};
  const keyBindings: Record<string, readonly string[]> = {};
  for (const [action, entries] of Object.entries(rawBindings)) {
    if (Array.isArray(entries)) {
      const keys = entries.filter((entry): entry is string => typeof entry === "string" && entry.length > 0).slice(0, 4);
      if (keys.length > 0) {
        keyBindings[action] = keys;
      }
    }
  }
  const uiScale = candidate["uiScale"] === 125 || candidate["uiScale"] === 150 ? candidate["uiScale"] : 100;
  return {
    keyBindings,
    holdToToggle: bool(candidate["holdToToggle"], DEFAULT_SETTINGS.holdToToggle),
    uiScale,
    screenShake: bool(candidate["screenShake"], DEFAULT_SETTINGS.screenShake),
    flash: bool(candidate["flash"], DEFAULT_SETTINGS.flash),
    reducedMotion: bool(candidate["reducedMotion"], DEFAULT_SETTINGS.reducedMotion),
    cueVolume: Math.min(1, Math.max(0, finiteNumber(candidate["cueVolume"], DEFAULT_SETTINGS.cueVolume))),
    musicVolume: Math.min(1, Math.max(0, finiteNumber(candidate["musicVolume"], DEFAULT_SETTINGS.musicVolume))),
    muted: bool(candidate["muted"], DEFAULT_SETTINGS.muted),
    oneHandedTouchMirror: bool(candidate["oneHandedTouchMirror"], DEFAULT_SETTINGS.oneHandedTouchMirror),
    colorSafeContrast: bool(candidate["colorSafeContrast"], DEFAULT_SETTINGS.colorSafeContrast)
  };
}

function almanacFromUnknown(value: unknown): AlmanacDocument {
  const candidate = isRecord(value) ? value : {};
  return {
    plants: stringList(candidate["plants"]),
    cards: stringList(candidate["cards"]),
    biomes: stringList(candidate["biomes"]),
    hazards: stringList(candidate["hazards"])
  };
}

function roomResumesFromUnknown(value: unknown): RoomResumeDocument[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  const records: RoomResumeDocument[] = [];
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry["roomCode"] !== "string" || typeof entry["playerKey"] !== "string") {
      continue;
    }
    const roomCode = entry["roomCode"].toUpperCase();
    if (!/^[A-HJ-NP-Z]{5}$/u.test(roomCode) || entry["playerKey"].length === 0 || entry["playerKey"].length > 256 || seen.has(roomCode)) {
      continue;
    }
    seen.add(roomCode);
    records.push({
      roomCode,
      playerKey: entry["playerKey"],
      updatedAt: Math.max(0, Math.floor(finiteNumber(entry["updatedAt"], 0)))
    });
    if (records.length === 8) {
      break;
    }
  }
  return records;
}

function profileFromUnknown(value: unknown): ProfileDocument {
  if (!isRecord(value)) {
    throw new TypeError("Profile document must be an object");
  }
  const schema = value["schema"];
  if (typeof schema === "number" && schema > PROFILE_SCHEMA_REVISION) {
    throw new RangeError(`Unsupported profile schema ${schema}`);
  }
  const lifetimeCandidate = isRecord(value["lifetime"]) ? value["lifetime"] : {};
  const grossBloom = typeof lifetimeCandidate["grossBloom"] === "string" && isBigIntWire(lifetimeCandidate["grossBloom"])
    ? lifetimeCandidate["grossBloom"]
    : "0" as BigIntWire;
  return {
    schema: PROFILE_SCHEMA_REVISION,
    profileId: typeof value["profileId"] === "string" && value["profileId"].length > 0 ? value["profileId"] : randomProfileId(),
    displayName: typeof value["displayName"] === "string" ? value["displayName"].slice(0, 32) : "Gardener",
    settings: settingsFromUnknown(value["settings"]),
    cosmetics: stringMap(value["cosmetics"]),
    tutorialFlags: boolMap(value["tutorialFlags"]),
    almanac: almanacFromUnknown(value["almanac"]),
    achievements: stringList(value["achievements"]),
    unlocks: stringList(value["unlocks"]),
    lifetime: {
      grossBloom,
      plantsMatured: Math.max(0, Math.floor(finiteNumber(lifetimeCandidate["plantsMatured"], 0))),
      bestGeneration: Math.max(0, Math.floor(finiteNumber(lifetimeCandidate["bestGeneration"], 0)))
    },
    dailySeedHistory: stringList(value["dailySeedHistory"], 64),
    completedRunIds: stringList(value["completedRunIds"], 64),
    roomResumes: roomResumesFromUnknown(value["roomResumes"]),
    roomResumeKeys: stringList(value["roomResumeKeys"], 8),
    updatedAt: finiteNumber(value["updatedAt"], Date.now())
  };
}

export function createDefaultProfileDocument(): ProfileDocument {
  return {
    schema: PROFILE_SCHEMA_REVISION,
    profileId: randomProfileId(),
    displayName: "Gardener",
    settings: DEFAULT_SETTINGS,
    cosmetics: {},
    tutorialFlags: {},
    almanac: { plants: [], cards: [], biomes: [], hazards: [] },
    achievements: [],
    unlocks: [],
    lifetime: { grossBloom: "0" as BigIntWire, plantsMatured: 0, bestGeneration: 0 },
    dailySeedHistory: [],
    completedRunIds: [],
    roomResumes: [],
    roomResumeKeys: [],
    updatedAt: Date.now()
  };
}

export function roomResumeFor(profile: ProfileDocument, roomCode: string): RoomResumeDocument | undefined {
  return profile.roomResumes.find((resume) => resume.roomCode === roomCode.toUpperCase());
}

export function rememberRoomResume(profile: ProfileDocument, roomCode: string, playerKey: string): ProfileDocument {
  const normalizedCode = roomCode.toUpperCase();
  if (!/^[A-HJ-NP-Z]{5}$/u.test(normalizedCode) || playerKey.length === 0 || playerKey.length > 256) {
    return profile;
  }
  const record: RoomResumeDocument = { roomCode: normalizedCode, playerKey, updatedAt: Date.now() };
  return {
    ...profile,
    roomResumes: [record, ...profile.roomResumes.filter((resume) => resume.roomCode !== normalizedCode)].slice(0, 8)
  };
}

function readStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export class BrowserProfileStore implements ProfileStore {
  readonly #storage: Storage | undefined;
  readonly #key: string;
  #memory: ProfileDocument;

  constructor(storage: Storage | undefined = readStorage(), key = PROFILE_STORAGE_KEY) {
    this.#storage = storage;
    this.#key = key;
    this.#memory = createDefaultProfileDocument();
  }

  load(): ProfileDocument {
    const raw = this.#storage?.getItem(this.#key);
    if (raw === null || raw === undefined) {
      return this.#memory;
    }
    try {
      const migrated = profileFromUnknown(JSON.parse(raw) as unknown);
      this.#memory = migrated;
      return migrated;
    } catch {
      // Keep the last valid backup and make the corruption recoverable for support tooling.
      const backup = this.#storage?.getItem(PROFILE_BACKUP_KEY);
      if (backup !== null && backup !== undefined) {
        try {
          const restored = profileFromUnknown(JSON.parse(backup) as unknown);
          this.#memory = restored;
          return restored;
        } catch {
          // Fall through to a fresh local profile.
        }
      }
      this.#memory = createDefaultProfileDocument();
      return this.#memory;
    }
  }

  save(document: ProfileDocument): void {
    const normalized = profileFromUnknown({ ...document, schema: PROFILE_SCHEMA_REVISION, updatedAt: Date.now() });
    const encoded = JSON.stringify(normalized);
    try {
      const previous = this.#storage?.getItem(this.#key);
      if (previous !== null && previous !== undefined) {
        try {
          profileFromUnknown(JSON.parse(previous) as unknown);
          this.#storage?.setItem(PROFILE_BACKUP_KEY, previous);
        } catch {
          // Do not replace the last known-good backup with corrupt profile data.
        }
      }
      this.#storage?.setItem(this.#key, encoded);
    } catch {
      // Private browsing/quota failures must not make the run unusable; memory remains valid.
    }
    this.#memory = normalized;
  }
}
