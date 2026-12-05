import { existsSync, mkdirSync, statSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  PERSISTENCE_BLOB_SCHEMA_REVISION,
  decodePersistenceBlob,
  encodePersistenceBlob
} from "@plantboy/protocol";

export const SQLITE_PERSISTENCE_SCHEMA_REVISION = 1 as const;
export const DEFAULT_ROOM_RETENTION_MS = 10 * 60 * 1000;
export const RAW_TELEMETRY_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_ANONYMOUS_RUN_SUMMARIES = 50_000;
/** Telemetry must never turn a shared game node into an unbounded disk consumer. */
export const MAX_PERSISTENCE_BYTES = 512 * 1024 * 1024;
/** Defense in depth behind the HTTP limiter: a single run cannot fill the raw event table. */
export const MAX_TELEMETRY_EVENTS_PER_RUN_PER_DAY = 512;
export const MAX_TELEMETRY_EVENTS_PER_DAY = 100_000;
const TELEMETRY_DAY_MS = 24 * 60 * 60 * 1000;

export type PersistedRoomStatus = "lobby" | "active" | "ended";

export interface PersistedRoom {
  readonly id: string;
  readonly codeHash: string;
  readonly status: PersistedRoomStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly expiresAt?: number;
  readonly pausedAt?: number;
  readonly protocolMajor: number;
  readonly protocolMinor: number;
  readonly snapshotSchemaRevision: number;
  readonly runStateSchemaRevision: number;
  readonly contentRevision: string;
  readonly tuningRevision: string;
  readonly checkpoint?: unknown;
  readonly lobby?: unknown;
}

export interface PersistedRoomPlayer {
  readonly roomId: string;
  readonly playerId: number;
  readonly joinOrdinal: number;
  readonly playerKeyHash: string;
  readonly shelfState: "active" | "napping" | "shelved" | "left";
  readonly leftAt?: number;
  readonly resumeMetadata: unknown;
  readonly updatedAt: number;
}

export interface PersistedRoomRecord {
  readonly room: PersistedRoom;
  readonly players: readonly PersistedRoomPlayer[];
}

export interface AnonymousRunSummary {
  readonly runHash: string;
  readonly completedAt: number;
  readonly contentRevision: string;
  readonly tuningRevision: string;
  readonly payload: unknown;
}

export interface AnonymousTelemetryEvent {
  readonly occurredAt: number;
  readonly runHash: string;
  readonly kind: string;
  readonly payload: unknown;
}

interface SqlRow {
  readonly [column: string]: unknown;
}

function rowString(row: SqlRow, column: string): string {
  const value = row[column];
  if (typeof value !== "string") {
    throw new TypeError(`SQLite ${column} is not a string`);
  }
  return value;
}

function rowNumber(row: SqlRow, column: string): number {
  const value = row[column];
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new TypeError(`SQLite ${column} is not a safe integer`);
  }
  return value;
}

function rowOptionalNumber(row: SqlRow, column: string): number | undefined {
  const value = row[column];
  if (value === null || value === undefined) {
    return undefined;
  }
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new TypeError(`SQLite ${column} is not a nullable safe integer`);
  }
  return value;
}

function rowBlob(row: SqlRow, column: string): Uint8Array | undefined {
  const value = row[column];
  if (value === null || value === undefined) {
    return undefined;
  }
  if (!(value instanceof Uint8Array)) {
    throw new TypeError(`SQLite ${column} is not a binary blob`);
  }
  return new Uint8Array(value);
}

function optionalBlob(value: unknown): Uint8Array | null {
  return value === undefined ? null : encodePersistenceBlob(value);
}

function decodeOptionalBlob(blob: Uint8Array | undefined): unknown | undefined {
  return blob === undefined ? undefined : decodePersistenceBlob(blob);
}

function validStatus(value: string): value is PersistedRoomStatus {
  return value === "lobby" || value === "active" || value === "ended";
}

/**
 * Node 24's synchronous SQLite binding is appropriate here because the service deliberately has
 * one process/one writer. Each room checkpoint and its resume rows share one transaction.
 */
export class SqliteRoomPersistence {
  readonly databasePath: string;
  readonly blobSchemaRevision = PERSISTENCE_BLOB_SCHEMA_REVISION;
  #database: DatabaseSync;
  #migrationsComplete = false;

  constructor(databasePath: string) {
    this.databasePath = databasePath;
    mkdirSync(dirname(databasePath), { recursive: true });
    this.#database = new DatabaseSync(databasePath);
    this.configureAndMigrate();
  }

  get migrationsComplete(): boolean {
    return this.#migrationsComplete;
  }

  configureAndMigrate(): void {
    this.#database.exec("PRAGMA journal_mode = WAL");
    this.#database.exec("PRAGMA foreign_keys = ON");
    this.#database.exec("PRAGMA synchronous = NORMAL");
    this.#database.exec("PRAGMA busy_timeout = 5000");
    this.#database.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      ) STRICT;
    `);
    const migration = this.#database
      .prepare("SELECT version FROM schema_migrations WHERE version = ?")
      .get(SQLITE_PERSISTENCE_SCHEMA_REVISION) as SqlRow | undefined;
    if (migration === undefined) {
      this.transaction(() => {
        this.#database.exec(`
          CREATE TABLE rooms (
            room_id TEXT PRIMARY KEY,
            code_hash TEXT NOT NULL UNIQUE,
            status TEXT NOT NULL CHECK (status IN ('lobby', 'active', 'ended')),
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL,
            expires_at INTEGER,
            paused_at INTEGER,
            protocol_major INTEGER NOT NULL,
            protocol_minor INTEGER NOT NULL,
            snapshot_schema_revision INTEGER NOT NULL,
            run_state_schema_revision INTEGER NOT NULL,
            content_revision TEXT NOT NULL,
            tuning_revision TEXT NOT NULL,
            checkpoint BLOB,
            lobby BLOB
          ) STRICT;

          CREATE INDEX rooms_expiry_idx ON rooms(expires_at);

          CREATE TABLE room_players (
            room_id TEXT NOT NULL REFERENCES rooms(room_id) ON DELETE CASCADE,
            player_id INTEGER NOT NULL,
            join_ordinal INTEGER NOT NULL,
            player_key_hash TEXT NOT NULL,
            shelf_state TEXT NOT NULL CHECK (shelf_state IN ('active', 'napping', 'shelved', 'left')),
            left_at INTEGER,
            resume_metadata BLOB NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY (room_id, player_id),
            UNIQUE (room_id, player_key_hash)
          ) STRICT;

          CREATE INDEX room_players_resume_idx ON room_players(room_id, player_key_hash);

          CREATE TABLE run_summaries (
            run_hash TEXT PRIMARY KEY,
            completed_at INTEGER NOT NULL,
            content_revision TEXT NOT NULL,
            tuning_revision TEXT NOT NULL,
            payload BLOB NOT NULL
          ) STRICT;

          CREATE INDEX run_summaries_completed_idx ON run_summaries(completed_at);

          CREATE TABLE telemetry_events (
            id INTEGER PRIMARY KEY,
            occurred_at INTEGER NOT NULL,
            run_hash TEXT NOT NULL,
            event_kind TEXT NOT NULL,
            payload BLOB NOT NULL
          ) STRICT;

          CREATE INDEX telemetry_events_retention_idx ON telemetry_events(occurred_at);
        `);
        this.#database
          .prepare("INSERT INTO schema_migrations(version, applied_at) VALUES (?, ?)")
          .run(SQLITE_PERSISTENCE_SCHEMA_REVISION, Date.now());
      });
    }
    // Older databases have already recorded schema migration 1, so create this safe supporting
    // index independently instead of treating an index-only change as a destructive migration.
    this.#database.exec("CREATE INDEX IF NOT EXISTS telemetry_events_run_day_idx ON telemetry_events(run_hash, occurred_at)");
    this.#migrationsComplete = true;
  }

  isWritable(): boolean {
    try {
      this.#database.exec("BEGIN IMMEDIATE; COMMIT");
      return true;
    } catch {
      return false;
    }
  }

  databaseSizeBytes(): number {
    try {
      return existsSync(this.databasePath) ? statSync(this.databasePath).size : 0;
    } catch {
      return 0;
    }
  }

  walSizeBytes(): number {
    try {
      const walPath = `${this.databasePath}-wal`;
      return existsSync(walPath) ? statSync(walPath).size : 0;
    } catch {
      return 0;
    }
  }

  saveRoom(record: PersistedRoomRecord): void {
    const checkpoint = optionalBlob(record.room.checkpoint);
    const lobby = optionalBlob(record.room.lobby);
    this.transaction(() => {
      this.#database.prepare(`
        INSERT INTO rooms(
          room_id, code_hash, status, created_at, updated_at, expires_at, paused_at,
          protocol_major, protocol_minor, snapshot_schema_revision, run_state_schema_revision,
          content_revision, tuning_revision, checkpoint, lobby
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(room_id) DO UPDATE SET
          code_hash = excluded.code_hash,
          status = excluded.status,
          updated_at = excluded.updated_at,
          expires_at = excluded.expires_at,
          paused_at = excluded.paused_at,
          protocol_major = excluded.protocol_major,
          protocol_minor = excluded.protocol_minor,
          snapshot_schema_revision = excluded.snapshot_schema_revision,
          run_state_schema_revision = excluded.run_state_schema_revision,
          content_revision = excluded.content_revision,
          tuning_revision = excluded.tuning_revision,
          checkpoint = excluded.checkpoint,
          lobby = excluded.lobby
      `).run(
        record.room.id,
        record.room.codeHash,
        record.room.status,
        record.room.createdAt,
        record.room.updatedAt,
        record.room.expiresAt ?? null,
        record.room.pausedAt ?? null,
        record.room.protocolMajor,
        record.room.protocolMinor,
        record.room.snapshotSchemaRevision,
        record.room.runStateSchemaRevision,
        record.room.contentRevision,
        record.room.tuningRevision,
        checkpoint,
        lobby
      );
      this.#database.prepare("DELETE FROM room_players WHERE room_id = ?").run(record.room.id);
      const statement = this.#database.prepare(`
        INSERT INTO room_players(
          room_id, player_id, join_ordinal, player_key_hash, shelf_state, left_at,
          resume_metadata, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const player of record.players) {
        statement.run(
          player.roomId,
          player.playerId,
          player.joinOrdinal,
          player.playerKeyHash,
          player.shelfState,
          player.leftAt ?? null,
          encodePersistenceBlob(player.resumeMetadata),
          player.updatedAt
        );
      }
    });
  }

  loadUnexpiredRooms(now: number): readonly PersistedRoomRecord[] {
    const rooms = this.#database.prepare(`
      SELECT room_id, code_hash, status, created_at, updated_at, expires_at, paused_at,
             protocol_major, protocol_minor, snapshot_schema_revision, run_state_schema_revision,
             content_revision, tuning_revision, checkpoint, lobby
      FROM rooms
      WHERE expires_at IS NULL OR expires_at > ?
      ORDER BY created_at ASC
    `).all(now) as SqlRow[];
    const playerStatement = this.#database.prepare(`
      SELECT room_id, player_id, join_ordinal, player_key_hash, shelf_state, left_at,
             resume_metadata, updated_at
      FROM room_players
      WHERE room_id = ?
      ORDER BY join_ordinal ASC, player_id ASC
    `);
    const recovered: PersistedRoomRecord[] = [];
    for (const row of rooms) {
      try {
        const status = rowString(row, "status");
        if (!validStatus(status)) {
          throw new TypeError("SQLite room status is invalid");
        }
        const expiresAt = rowOptionalNumber(row, "expires_at");
        const pausedAt = rowOptionalNumber(row, "paused_at");
        const checkpoint = decodeOptionalBlob(rowBlob(row, "checkpoint"));
        const lobby = decodeOptionalBlob(rowBlob(row, "lobby"));
        const room: PersistedRoom = {
          id: rowString(row, "room_id"),
          codeHash: rowString(row, "code_hash"),
          status,
          createdAt: rowNumber(row, "created_at"),
          updatedAt: rowNumber(row, "updated_at"),
          ...(expiresAt === undefined ? {} : { expiresAt }),
          ...(pausedAt === undefined ? {} : { pausedAt }),
          protocolMajor: rowNumber(row, "protocol_major"),
          protocolMinor: rowNumber(row, "protocol_minor"),
          snapshotSchemaRevision: rowNumber(row, "snapshot_schema_revision"),
          runStateSchemaRevision: rowNumber(row, "run_state_schema_revision"),
          contentRevision: rowString(row, "content_revision"),
          tuningRevision: rowString(row, "tuning_revision"),
          ...(checkpoint === undefined ? {} : { checkpoint }),
          ...(lobby === undefined ? {} : { lobby })
        };
        const players = (playerStatement.all(room.id) as SqlRow[]).map((playerRow) => {
          const shelfState = rowString(playerRow, "shelf_state");
          if (shelfState !== "active" && shelfState !== "napping" && shelfState !== "shelved" && shelfState !== "left") {
            throw new TypeError("SQLite player shelf state is invalid");
          }
          const metadata = decodeOptionalBlob(rowBlob(playerRow, "resume_metadata"));
          if (metadata === undefined) {
            throw new TypeError("SQLite player resume metadata is missing");
          }
          const leftAt = rowOptionalNumber(playerRow, "left_at");
          return {
            roomId: rowString(playerRow, "room_id"),
            playerId: rowNumber(playerRow, "player_id"),
            joinOrdinal: rowNumber(playerRow, "join_ordinal"),
            playerKeyHash: rowString(playerRow, "player_key_hash"),
            shelfState,
            ...(leftAt === undefined ? {} : { leftAt }),
            resumeMetadata: metadata,
            updatedAt: rowNumber(playerRow, "updated_at")
          } satisfies PersistedRoomPlayer;
        });
        recovered.push({ room, players });
      } catch {
        // A corrupt row must not prevent healthy rooms from resuming after restart.
      }
    }
    return recovered;
  }

  deleteRoom(roomId: string): void {
    this.#database.prepare("DELETE FROM rooms WHERE room_id = ?").run(roomId);
  }

  writeRunSummary(summary: AnonymousRunSummary): void {
    this.#database.prepare(`
      INSERT INTO run_summaries(run_hash, completed_at, content_revision, tuning_revision, payload)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(run_hash) DO UPDATE SET
        completed_at = excluded.completed_at,
        content_revision = excluded.content_revision,
        tuning_revision = excluded.tuning_revision,
        payload = excluded.payload
    `).run(
      summary.runHash,
      summary.completedAt,
      summary.contentRevision,
      summary.tuningRevision,
      encodePersistenceBlob(summary.payload)
    );
  }

  writeTelemetry(events: readonly AnonymousTelemetryEvent[]): number {
    const bounded = events.slice(0, 32);
    if (bounded.length === 0) {
      return 0;
    }
    this.enforceTelemetryStorageBudget();
    this.transaction(() => {
      this.enforceTelemetryEventBudget(bounded);
      const statement = this.#database.prepare(`
        INSERT INTO telemetry_events(occurred_at, run_hash, event_kind, payload)
        VALUES (?, ?, ?, ?)
      `);
      for (const event of bounded) {
        const payload = encodePersistenceBlob(event.payload);
        if (payload.byteLength > 2 * 1024) {
          throw new RangeError("Individual telemetry events are limited to 2 KiB");
        }
        statement.run(event.occurredAt, event.runHash, event.kind, payload);
      }
    });
    return bounded.length;
  }

  purgeExpired(now: number, batchSize = 100): { readonly rooms: number; readonly telemetry: number; readonly runSummaries: number } {
    const bounded = Math.max(1, Math.min(1000, Math.floor(batchSize)));
    const roomResult = this.#database.prepare(`
      DELETE FROM rooms
      WHERE room_id IN (
        SELECT room_id FROM rooms WHERE expires_at IS NOT NULL AND expires_at <= ? LIMIT ?
      )
    `).run(now, bounded);
    const telemetryResult = this.#database.prepare(`
      DELETE FROM telemetry_events
      WHERE id IN (
        SELECT id FROM telemetry_events WHERE occurred_at <= ? ORDER BY id ASC LIMIT ?
      )
    `).run(now - RAW_TELEMETRY_RETENTION_MS, bounded);
    const countRow = this.#database.prepare("SELECT COUNT(*) AS count FROM run_summaries").get() as SqlRow;
    const summaryCount = rowNumber(countRow, "count");
    const overflow = Math.max(0, summaryCount - MAX_ANONYMOUS_RUN_SUMMARIES);
    const summariesResult = overflow === 0
      ? { changes: 0 }
      : this.#database.prepare(`
        DELETE FROM run_summaries
        WHERE run_hash IN (
          SELECT run_hash FROM run_summaries ORDER BY completed_at ASC LIMIT ?
        )
      `).run(Math.min(bounded, overflow));
    return {
      rooms: Number(roomResult.changes),
      telemetry: Number(telemetryResult.changes),
      runSummaries: Number(summariesResult.changes)
    };
  }

  checkpointWal(truncate = false): void {
    this.#database.exec(truncate ? "PRAGMA wal_checkpoint(TRUNCATE)" : "PRAGMA wal_checkpoint(PASSIVE)");
  }

  close(): void {
    this.checkpointWal(true);
    this.#database.close();
  }

  private transaction(operation: () => void): void {
    this.#database.exec("BEGIN IMMEDIATE");
    try {
      operation();
      this.#database.exec("COMMIT");
    } catch (error) {
      try {
        this.#database.exec("ROLLBACK");
      } catch {
        // The original SQLite error is the useful one.
      }
      throw error;
    }
  }

  private enforceTelemetryStorageBudget(): void {
    if (this.databaseSizeBytes() + this.walSizeBytes() <= MAX_PERSISTENCE_BYTES) {
      return;
    }
    // Expire the oldest raw analytics before rejecting new writes. Durable rooms and summaries
    // remain available; only best-effort telemetry is sacrificed under a global disk limit.
    this.purgeExpired(Date.now(), 1000);
    this.checkpointWal(false);
    if (this.databaseSizeBytes() + this.walSizeBytes() > MAX_PERSISTENCE_BYTES) {
      throw new RangeError("Global persistence storage quota reached");
    }
  }

  private enforceTelemetryEventBudget(events: readonly AnonymousTelemetryEvent[]): void {
    const now = Date.now();
    const dayStart = now - (now % TELEMETRY_DAY_MS);
    const dayRow = this.#database.prepare(
      "SELECT COUNT(*) AS count FROM telemetry_events WHERE occurred_at >= ?"
    ).get(dayStart) as SqlRow;
    if (rowNumber(dayRow, "count") + events.length > MAX_TELEMETRY_EVENTS_PER_DAY) {
      throw new RangeError("Daily telemetry storage quota reached");
    }
    const incomingByRun = new Map<string, number>();
    for (const event of events) {
      if (!Number.isSafeInteger(event.occurredAt) || event.occurredAt < 0 || event.runHash.length === 0 || event.runHash.length > 256 || event.kind.length === 0 || event.kind.length > 96) {
        throw new TypeError("Telemetry event metadata is invalid");
      }
      incomingByRun.set(event.runHash, (incomingByRun.get(event.runHash) ?? 0) + 1);
    }
    const countForRun = this.#database.prepare(
      "SELECT COUNT(*) AS count FROM telemetry_events WHERE run_hash = ? AND occurred_at >= ?"
    );
    for (const [runHash, incoming] of incomingByRun) {
      const row = countForRun.get(runHash, dayStart) as SqlRow;
      if (rowNumber(row, "count") + incoming > MAX_TELEMETRY_EVENTS_PER_RUN_PER_DAY) {
        throw new RangeError("Per-run daily telemetry storage quota reached");
      }
    }
  }
}
