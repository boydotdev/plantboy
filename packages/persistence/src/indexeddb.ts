import {
  CURRENT_PROTOCOL_REVISION,
  SNAPSHOT_SCHEMA_REVISION
} from "@plantboy/contracts";

export const SOLO_CHECKPOINT_DB = "plantboy-solo-checkpoint" as const;
export const SOLO_CHECKPOINT_EXPIRY_MS = 24 * 60 * 60 * 1000;
const SOLO_CHECKPOINT_STORE = "active" as const;
const SOLO_CHECKPOINT_KEY = "current" as const;

/**
 * A browser checkpoint remains transport-safe data. The solo Worker restores and validates this
 * exact canonical checkpoint with the shared simulation host; the UI never reconstructs economy
 * state from a display snapshot.
 */
export interface SoloCheckpointPayload {
  readonly kind: "plantboy_checkpoint";
  readonly schemaRevision: number;
  readonly contentRevision: string;
  readonly tuningRevision: string;
  readonly checkpointTick: number;
  readonly snapshot: {
    readonly kind: "plantboy_snapshot";
    readonly schemaRevision: number;
    readonly contentRevision: string;
    readonly tuningRevision: string;
    readonly snapshotSequence: number;
    readonly tick: number;
    readonly gardenTick: number;
    readonly state: Readonly<Record<string, unknown>>;
    readonly checksum: string;
  };
  readonly checksum: string;
}

export interface SoloCheckpointDocument {
  readonly schema: 1;
  readonly revisions: {
    readonly protocolMajor: number;
    readonly protocolMinor: number;
    readonly snapshotSchema: number;
    readonly contentRevision: string;
    readonly tuningRevision: string;
  };
  readonly savedAt: number;
  readonly expiresAt: number;
  readonly checkpoint: SoloCheckpointPayload;
  readonly eventSeq: number;
  readonly checksum: string;
}

function checksum(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function encodeCheckpoint(document: Omit<SoloCheckpointDocument, "checksum">): SoloCheckpointDocument {
  const withoutChecksum = JSON.stringify(document);
  return { ...document, checksum: checksum(withoutChecksum) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteTimestamp(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function nonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function checkpointPayload(value: unknown): value is SoloCheckpointPayload {
  if (!isRecord(value) || value["kind"] !== "plantboy_checkpoint" || !nonNegativeInteger(value["checkpointTick"])) {
    return false;
  }
  if (typeof value["schemaRevision"] !== "number" || typeof value["contentRevision"] !== "string" || typeof value["tuningRevision"] !== "string" || typeof value["checksum"] !== "string") {
    return false;
  }
  const snapshot = value["snapshot"];
  return (
    isRecord(snapshot) &&
    snapshot["kind"] === "plantboy_snapshot" &&
    typeof snapshot["schemaRevision"] === "number" &&
    typeof snapshot["contentRevision"] === "string" &&
    typeof snapshot["tuningRevision"] === "string" &&
    typeof snapshot["snapshotSequence"] === "number" &&
    typeof snapshot["tick"] === "number" &&
    typeof snapshot["gardenTick"] === "number" &&
    isRecord(snapshot["state"]) &&
    typeof snapshot["checksum"] === "string"
  );
}

function isCheckpoint(value: unknown): value is SoloCheckpointDocument {
  if (!isRecord(value) || value["schema"] !== 1 || !finiteTimestamp(value["savedAt"]) || !finiteTimestamp(value["expiresAt"]) || !nonNegativeInteger(value["eventSeq"]) || typeof value["checksum"] !== "string") {
    return false;
  }
  const revisions = value["revisions"];
  return (
    isRecord(revisions) &&
    typeof revisions["protocolMajor"] === "number" &&
    typeof revisions["protocolMinor"] === "number" &&
    typeof revisions["snapshotSchema"] === "number" &&
    typeof revisions["contentRevision"] === "string" &&
    typeof revisions["tuningRevision"] === "string" &&
    checkpointPayload(value["checkpoint"])
  );
}

function validChecksum(document: SoloCheckpointDocument): boolean {
  const { checksum: expected, ...withoutChecksum } = document;
  return checksum(JSON.stringify(withoutChecksum)) === expected;
}

function openDatabase(): Promise<IDBDatabase | undefined> {
  if (typeof indexedDB === "undefined") {
    return Promise.resolve(undefined);
  }
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(SOLO_CHECKPOINT_DB, 1);
    } catch {
      resolve(undefined);
      return;
    }
    request.onerror = () => resolve(undefined);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(SOLO_CHECKPOINT_STORE);
    };
    request.onsuccess = () => resolve(request.result);
  });
}

export class IndexedDbSoloCheckpointStore {
  #memory: SoloCheckpointDocument | undefined;
  #lastSavedAt = 0;
  #writeChain: Promise<void> = Promise.resolve();

  async load(): Promise<SoloCheckpointPayload | undefined> {
    const document = await this.readDocument();
    if (document === undefined || document.expiresAt <= Date.now() || !validChecksum(document)) {
      if (document !== undefined) {
        await this.clear();
      }
      return undefined;
    }
    this.#memory = document;
    this.#lastSavedAt = Math.max(this.#lastSavedAt, document.savedAt);
    return document.checkpoint;
  }

  async save(checkpoint: SoloCheckpointPayload): Promise<void> {
    if (Date.now() - this.#lastSavedAt < 1000) {
      return;
    }
    await this.saveNow(checkpoint);
  }

  async saveNow(checkpoint: SoloCheckpointPayload): Promise<void> {
    if (!checkpointPayload(checkpoint)) {
      throw new TypeError("Solo checkpoint must be canonical authority data");
    }
    const write = async () => this.writeCheckpoint(checkpoint);
    this.#writeChain = this.#writeChain.then(write, write);
    return this.#writeChain;
  }

  private async writeCheckpoint(checkpoint: SoloCheckpointPayload): Promise<void> {
    if ((this.#memory?.checkpoint.checkpointTick ?? -1) > checkpoint.checkpointTick) {
      return;
    }
    const savedAt = Date.now();
    const document = encodeCheckpoint({
      schema: 1,
      revisions: {
        protocolMajor: CURRENT_PROTOCOL_REVISION.major,
        protocolMinor: CURRENT_PROTOCOL_REVISION.minor,
        snapshotSchema: SNAPSHOT_SCHEMA_REVISION,
        contentRevision: checkpoint.contentRevision,
        tuningRevision: checkpoint.tuningRevision
      },
      savedAt,
      expiresAt: savedAt + SOLO_CHECKPOINT_EXPIRY_MS,
      checkpoint,
      eventSeq: checkpoint.snapshot.snapshotSequence
    });
    this.#memory = document;
    this.#lastSavedAt = savedAt;
    const database = await openDatabase();
    if (database === undefined) {
      return;
    }
    await new Promise<void>((resolve) => {
      const transaction = database.transaction(SOLO_CHECKPOINT_STORE, "readwrite");
      transaction.objectStore(SOLO_CHECKPOINT_STORE).put(document, SOLO_CHECKPOINT_KEY);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        database.close();
        resolve();
      };
      transaction.onabort = () => {
        database.close();
        resolve();
      };
    });
  }

  async clear(): Promise<void> {
    this.#memory = undefined;
    const database = await openDatabase();
    if (database === undefined) {
      return;
    }
    await new Promise<void>((resolve) => {
      const transaction = database.transaction(SOLO_CHECKPOINT_STORE, "readwrite");
      transaction.objectStore(SOLO_CHECKPOINT_STORE).delete(SOLO_CHECKPOINT_KEY);
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onerror = () => {
        database.close();
        resolve();
      };
      transaction.onabort = () => {
        database.close();
        resolve();
      };
    });
  }

  private async readDocument(): Promise<SoloCheckpointDocument | undefined> {
    const database = await openDatabase();
    if (database === undefined) {
      return this.#memory;
    }
    return new Promise((resolve) => {
      const transaction = database.transaction(SOLO_CHECKPOINT_STORE, "readonly");
      const request = transaction.objectStore(SOLO_CHECKPOINT_STORE).get(SOLO_CHECKPOINT_KEY);
      request.onsuccess = () => {
        database.close();
        resolve(isCheckpoint(request.result) ? request.result : undefined);
      };
      request.onerror = () => {
        database.close();
        resolve(undefined);
      };
    });
  }
}
