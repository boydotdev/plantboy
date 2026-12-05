import { decode, encode } from "@msgpack/msgpack";
import {
  CURRENT_PROTOCOL_REVISION,
  PROTOCOL_MAJOR,
  PROTOCOL_MINOR,
  SNAPSHOT_SCHEMA_REVISION
} from "@plantboy/contracts";
import { z } from "zod";

/** The tuple layout revision, independent from the public protocol major/minor. */
export const MESSAGEPACK_SCHEMA_REVISION = 5 as const;
export const PERSISTENCE_BLOB_SCHEMA_REVISION = 1 as const;

export const ROOM_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ" as const;
export const ROOM_CODE_LENGTH = 5 as const;
export const MAX_CLIENT_FRAME_BYTES = 4 * 1024;
export const MAX_HELLO_BYTES = 2 * 1024;
export const MAX_SNAPSHOT_BYTES = 256 * 1024;
export const MAX_DELTA_BYTES = 32 * 1024;
export const MAX_PERSISTENCE_BLOB_BYTES = 1024 * 1024;

const roomCodePattern = /^[A-HJ-NP-Z]{5}$/u;
const revisionPattern = /^[a-z0-9][a-z0-9._-]{0,127}$/u;
const playerKeyPattern = /^[A-Za-z0-9_-]{22}$/u;
const opaqueTokenPattern = /^[A-Za-z0-9_-]{1,64}$/u;
const contentTokenPattern = /^[a-z][a-z0-9_]{0,63}$/u;
const commitPattern = /^(?:development|[0-9a-f]{40})$/u;
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const textEncoder = new TextEncoder();

export type RoomOperation = "create" | "join" | "resume";
export type DeviceOrientation = "north" | "east" | "south" | "west";

export interface ClientHello {
  readonly kind: "hello";
  readonly protocolMajor: number;
  readonly protocolMinor: number;
  readonly buildCommit: string;
  readonly contentRevision: string;
  readonly assetVersion: string;
  readonly operation: RoomOperation;
  readonly roomCode?: string;
  readonly displayName: string;
  readonly playerKey?: string;
  readonly desiredSeed?: string;
  readonly seedCategory?: "first" | "random" | "daily";
  readonly startingLoadout?: "sproutling" | "radish" | "puffbean" | "rich_kid";
  /** Local metaprogression facts are advisory and accepted only while creating a new room. */
  readonly unlockedContentIds?: readonly string[];
  readonly capabilities: {
    readonly localAvatarPrediction: boolean;
    readonly touch: boolean;
  };
}

export interface CompatibilityHelloAccepted {
  readonly kind: "hello";
  readonly accepted: true;
  readonly protocolMajor: typeof PROTOCOL_MAJOR;
  readonly protocolMinor: typeof PROTOCOL_MINOR;
  readonly messagepackSchemaRevision: typeof MESSAGEPACK_SCHEMA_REVISION;
}

export interface CompatibilityHelloRejected {
  readonly kind: "reload_required" | "error";
  readonly accepted: false;
  readonly code: ProtocolErrorCode;
  readonly protocolMajor: typeof PROTOCOL_MAJOR;
  readonly protocolMinor: typeof PROTOCOL_MINOR;
  readonly contentRevision: string;
  readonly assetVersion: string;
}

export type CompatibilityHelloResponse = CompatibilityHelloAccepted | CompatibilityHelloRejected;

export type ProtocolErrorCode =
  | "bad_hello"
  | "incompatible_protocol"
  | "incompatible_revision"
  | "malformed_frame"
  | "oversized_frame"
  | "unknown_message"
  | "invalid_message"
  | "oversized_outbound"
  | "persistence_blob_invalid";

export class ProtocolViolation extends Error {
  readonly code: ProtocolErrorCode;

  constructor(code: ProtocolErrorCode, message: string) {
    super(message);
    this.name = "ProtocolViolation";
    this.code = code;
  }
}

const safeSequenceSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const positiveSequenceSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const coordinateSchema = z.object({
  x: z.number().int().min(-128).max(128),
  y: z.number().int().min(-128).max(128)
}).strict();
const orientationSchema = z.enum(["north", "east", "south", "west"]);
const opaqueTokenSchema = z.string().regex(opaqueTokenPattern);
const contentTokenSchema = z.string().regex(contentTokenPattern);

const compatibilityHelloSchema = z.object({
  kind: z.literal("hello"),
  protocolMajor: safeSequenceSchema,
  protocolMinor: safeSequenceSchema,
  buildCommit: z.string().regex(commitPattern),
  contentRevision: z.string().regex(revisionPattern),
  assetVersion: z.string().regex(revisionPattern),
  operation: z.enum(["create", "join", "resume"]),
  roomCode: z.string().min(1).max(16).optional(),
  displayName: z.string().min(1).max(96),
  playerKey: z.string().regex(playerKeyPattern).optional(),
  desiredSeed: z.string().min(1).max(96).optional(),
  seedCategory: z.enum(["first", "random", "daily"]).optional(),
  startingLoadout: z.enum(["sproutling", "radish", "puffbean", "rich_kid"]).optional(),
  unlockedContentIds: z.array(contentTokenSchema).max(32).optional(),
  capabilities: z.object({
    localAvatarPrediction: z.boolean().optional(),
    touch: z.boolean().optional()
  }).strict().optional()
}).strict();

export interface ContextualWireCommand {
  readonly kind: "contextual";
  readonly target: TileCoordinate;
  readonly selectedSeed?: string | undefined;
  readonly quickBuy?: boolean | undefined;
  readonly healthyUproot?: "start" | "cancel" | undefined;
}

export interface BuyDeviceWireCommand {
  readonly kind: "buy_device";
  readonly deviceId: string;
  readonly target: TileCoordinate;
  readonly orientation?: DeviceOrientation | undefined;
  readonly quickBuy?: boolean | undefined;
}

export interface BuyExpansionWireCommand {
  readonly kind: "buy_expansion";
  readonly expansionGroupId: number;
  readonly quickBuy?: boolean | undefined;
}

export interface RepackDeviceWireCommand {
  readonly kind: "repack_device";
  readonly deviceEntityId: number;
  readonly target: TileCoordinate;
  readonly orientation?: DeviceOrientation | undefined;
}

export interface ActivateDeviceWireCommand {
  readonly kind: "activate_device";
  readonly deviceEntityId: number;
}

export interface DraftPickWireCommand {
  readonly kind: "draft_pick";
  readonly cardId: string;
}

export interface DraftRerollWireCommand {
  readonly kind: "draft_reroll";
}

export interface DraftSkipWireCommand {
  readonly kind: "draft_skip";
}

export interface CatchUpPickWireCommand {
  readonly kind: "catchup_pick";
  readonly offerIndex: number;
  readonly cardId: string;
}

export interface ActivateCardWireCommand {
  readonly kind: "activate_card";
  readonly cardId: string;
  readonly target?: TileCoordinate | undefined;
}

export interface UndoLargeSpendWireCommand {
  readonly kind: "undo_large_spend";
  readonly undoId: number;
}

export interface ChooseEndlessWireCommand {
  readonly kind: "choose_endless";
}

export interface RingSeasonBellWireCommand {
  readonly kind: "ring_season_bell";
}

export interface LeaveWireCommand {
  readonly kind: "leave";
}

export interface LobbyStartWireCommand {
  readonly kind: "lobby_start";
}

export interface VoteKickWireCommand {
  readonly kind: "vote_kick";
  readonly targetPlayerId: number;
}

export interface ParasolWireCommand {
  readonly kind: "parasol";
  readonly holding: boolean;
}

export interface EmoteWireCommand {
  readonly kind: "emote";
  readonly emote: "alert" | "water" | "flower" | "panic" | "bee" | "thumbs_up" | "run" | "party";
}

export type WireCommand =
  | ContextualWireCommand
  | BuyDeviceWireCommand
  | BuyExpansionWireCommand
  | RepackDeviceWireCommand
  | ActivateDeviceWireCommand
  | DraftPickWireCommand
  | DraftRerollWireCommand
  | DraftSkipWireCommand
  | CatchUpPickWireCommand
  | ActivateCardWireCommand
  | UndoLargeSpendWireCommand
  | ChooseEndlessWireCommand
  | RingSeasonBellWireCommand
  | LeaveWireCommand
  | LobbyStartWireCommand
  | VoteKickWireCommand
  | ParasolWireCommand
  | EmoteWireCommand;

export interface TileCoordinate {
  readonly x: number;
  readonly y: number;
}

export interface InputTransportMessage {
  readonly kind: "input";
  readonly clientSeq: number;
  readonly moveX: -1 | 0 | 1;
  readonly moveY: -1 | 0 | 1;
  /** Analog stick deflection in basis points (1..10000); absent means full speed. */
  readonly magnitudeBps?: number | undefined;
}

export interface CommandTransportMessage {
  readonly kind: "command";
  readonly clientSeq: number;
  readonly commandId: string;
  readonly command: WireCommand;
}

export interface AckTransportMessage {
  readonly kind: "ack";
  readonly serverSeq: number;
  readonly snapshotSeq: number;
}

export interface ResyncTransportMessage {
  readonly kind: "resync";
  readonly serverSeq?: number | undefined;
  readonly reason: "gap" | "hash_mismatch" | "on_demand";
}

export interface PingTransportMessage {
  readonly kind: "ping";
  readonly nonce: number;
}

export type ClientTransportMessage =
  | InputTransportMessage
  | CommandTransportMessage
  | AckTransportMessage
  | ResyncTransportMessage
  | PingTransportMessage;

export enum ClientMessageKind {
  Input = 1,
  Command = 2,
  Ack = 3,
  Resync = 4,
  Ping = 5
}

export enum ServerMessageKind {
  Welcome = 32,
  Delta = 33,
  Snapshot = 34,
  Roster = 35,
  Lobby = 36,
  Error = 37,
  ReloadRequired = 38,
  Pong = 39,
  Emote = 40
}

const wireCommandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("contextual"),
    target: coordinateSchema,
    selectedSeed: contentTokenSchema.optional(),
    quickBuy: z.boolean().optional(),
    healthyUproot: z.enum(["start", "cancel"]).optional()
  }).strict(),
  z.object({
    kind: z.literal("buy_device"),
    deviceId: contentTokenSchema,
    target: coordinateSchema,
    orientation: orientationSchema.optional(),
    quickBuy: z.boolean().optional()
  }).strict(),
  z.object({
    kind: z.literal("buy_expansion"),
    expansionGroupId: positiveSequenceSchema,
    quickBuy: z.boolean().optional()
  }).strict(),
  z.object({
    kind: z.literal("repack_device"),
    deviceEntityId: positiveSequenceSchema,
    target: coordinateSchema,
    orientation: orientationSchema.optional()
  }).strict(),
  z.object({ kind: z.literal("activate_device"), deviceEntityId: positiveSequenceSchema }).strict(),
  z.object({ kind: z.literal("draft_pick"), cardId: contentTokenSchema }).strict(),
  z.object({ kind: z.literal("draft_reroll") }).strict(),
  z.object({ kind: z.literal("draft_skip") }).strict(),
  z.object({ kind: z.literal("catchup_pick"), offerIndex: safeSequenceSchema, cardId: contentTokenSchema }).strict(),
  z.object({ kind: z.literal("activate_card"), cardId: contentTokenSchema, target: coordinateSchema.optional() }).strict(),
  z.object({ kind: z.literal("undo_large_spend"), undoId: safeSequenceSchema }).strict(),
  z.object({ kind: z.literal("choose_endless") }).strict(),
  z.object({ kind: z.literal("ring_season_bell") }).strict(),
  z.object({ kind: z.literal("leave") }).strict(),
  z.object({ kind: z.literal("lobby_start") }).strict(),
  z.object({ kind: z.literal("vote_kick"), targetPlayerId: positiveSequenceSchema }).strict(),
  z.object({ kind: z.literal("parasol"), holding: z.boolean() }).strict(),
  z.object({
    kind: z.literal("emote"),
    emote: z.enum(["alert", "water", "flower", "panic", "bee", "thumbs_up", "run", "party"])
  }).strict()
]);

const inputPayloadSchema = z.object({
  clientSeq: positiveSequenceSchema,
  moveX: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  moveY: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
  magnitudeBps: z.number().int().min(1).max(10_000).optional()
}).strict();
const commandPayloadSchema = z.object({
  clientSeq: positiveSequenceSchema,
  commandId: opaqueTokenSchema,
  command: wireCommandSchema
}).strict();
const ackPayloadSchema = z.object({
  serverSeq: safeSequenceSchema,
  snapshotSeq: safeSequenceSchema
}).strict();
const resyncPayloadSchema = z.object({
  serverSeq: safeSequenceSchema.optional(),
  reason: z.enum(["gap", "hash_mismatch", "on_demand"])
}).strict();
const pingPayloadSchema = z.object({ nonce: safeSequenceSchema }).strict();

function graphemeCount(value: string): number {
  return [...graphemeSegmenter.segment(value)].length;
}

export function normalizeRoomCode(value: string): string | undefined {
  const normalized = value.trim().toUpperCase();
  return roomCodePattern.test(normalized) ? normalized : undefined;
}

export function normalizeDisplayName(value: string): string | undefined {
  const normalized = value.trim().normalize("NFC");
  if (
    normalized.length === 0 ||
    textEncoder.encode(normalized).byteLength > 96 ||
    graphemeCount(normalized) > 24 ||
    /[\u0000-\u001f\u007f]/u.test(normalized)
  ) {
    return undefined;
  }
  return normalized;
}

export function parseCompatibilityHello(frame: string): ClientHello {
  if (textEncoder.encode(frame).byteLength > MAX_HELLO_BYTES) {
    throw new ProtocolViolation("oversized_frame", "Compatibility hello exceeds the 2 KiB limit");
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(frame) as unknown;
  } catch {
    throw new ProtocolViolation("bad_hello", "Compatibility hello is not JSON");
  }
  const result = compatibilityHelloSchema.safeParse(decoded);
  if (!result.success) {
    throw new ProtocolViolation("bad_hello", "Compatibility hello failed validation");
  }
  const roomCode = result.data.roomCode === undefined ? undefined : normalizeRoomCode(result.data.roomCode);
  const displayName = normalizeDisplayName(result.data.displayName);
  if (displayName === undefined) {
    throw new ProtocolViolation("bad_hello", "Display name is invalid");
  }
  if ((result.data.operation === "join" || result.data.operation === "resume") && roomCode === undefined) {
    throw new ProtocolViolation("bad_hello", "Join and resume require a five-letter room code");
  }
  if (result.data.operation === "resume" && result.data.playerKey === undefined) {
    throw new ProtocolViolation("bad_hello", "Resume requires a player key");
  }
  if (result.data.operation !== "create" && result.data.desiredSeed !== undefined) {
    throw new ProtocolViolation("bad_hello", "Only a room creator may request a seed");
  }
  if (result.data.operation !== "create" && result.data.unlockedContentIds !== undefined) {
    throw new ProtocolViolation("bad_hello", "Only a room creator may provide local unlock facts");
  }
  if (result.data.operation !== "create" && (result.data.seedCategory !== undefined || result.data.startingLoadout !== undefined)) {
    throw new ProtocolViolation("bad_hello", "Only a room creator may select a run category or loadout");
  }
  return {
    kind: "hello",
    protocolMajor: result.data.protocolMajor,
    protocolMinor: result.data.protocolMinor,
    buildCommit: result.data.buildCommit,
    contentRevision: result.data.contentRevision,
    assetVersion: result.data.assetVersion,
    operation: result.data.operation,
    ...(roomCode === undefined ? {} : { roomCode }),
    displayName,
    ...(result.data.playerKey === undefined ? {} : { playerKey: result.data.playerKey }),
    ...(result.data.desiredSeed === undefined ? {} : { desiredSeed: result.data.desiredSeed }),
    ...(result.data.seedCategory === undefined ? {} : { seedCategory: result.data.seedCategory }),
    ...(result.data.startingLoadout === undefined ? {} : { startingLoadout: result.data.startingLoadout }),
    ...(result.data.unlockedContentIds === undefined ? {} : { unlockedContentIds: result.data.unlockedContentIds }),
    capabilities: {
      localAvatarPrediction: result.data.capabilities?.localAvatarPrediction === true,
      touch: result.data.capabilities?.touch === true
    }
  };
}

export function compatibilityHelloAccepted(): CompatibilityHelloAccepted {
  return {
    kind: "hello",
    accepted: true,
    protocolMajor: PROTOCOL_MAJOR,
    protocolMinor: PROTOCOL_MINOR,
    messagepackSchemaRevision: MESSAGEPACK_SCHEMA_REVISION
  };
}

export function compatibilityHelloRejected(
  code: Extract<ProtocolErrorCode, "incompatible_protocol" | "incompatible_revision" | "bad_hello">,
  contentRevision: string,
  assetVersion: string
): CompatibilityHelloRejected {
  return {
    kind: code === "bad_hello" ? "error" : "reload_required",
    accepted: false,
    code,
    protocolMajor: PROTOCOL_MAJOR,
    protocolMinor: PROTOCOL_MINOR,
    contentRevision,
    assetVersion
  };
}

export function assertCompatibleHello(
  hello: ClientHello,
  expected: { readonly buildCommit: string; readonly contentRevision: string; readonly assetVersion: string }
): void {
  if (hello.protocolMajor !== PROTOCOL_MAJOR || hello.protocolMinor !== PROTOCOL_MINOR) {
    throw new ProtocolViolation("incompatible_protocol", "Protocol revision differs from this server");
  }
  if (
    hello.buildCommit !== expected.buildCommit ||
    hello.contentRevision !== expected.contentRevision ||
    hello.assetVersion !== expected.assetVersion
  ) {
    throw new ProtocolViolation("incompatible_revision", "Build, content, or asset revision differs from this server");
  }
}

function parsePayload<T>(schema: z.ZodType<T>, payload: unknown): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new ProtocolViolation("invalid_message", "Message payload failed validation");
  }
  return result.data;
}

function orderedTuple(payload: unknown, label: string, length: number): readonly unknown[] {
  if (!Array.isArray(payload) || payload.length !== length) {
    throw new ProtocolViolation("invalid_message", `${label} must use its exact ordered tuple layout`);
  }
  return payload;
}

function nullToUndefined(value: unknown): unknown {
  return value === null ? undefined : value;
}

function decodeWireCommand(payload: unknown): WireCommand {
  if (!Array.isArray(payload) || typeof payload[0] !== "string") {
    throw new ProtocolViolation("invalid_message", "Command body must begin with its command kind");
  }
  const parsed = (() => {
    switch (payload[0]) {
      case "contextual": {
        const tuple = orderedTuple(payload, "contextual command", 5);
        return {
          kind: "contextual",
          target: tuple[1],
          selectedSeed: nullToUndefined(tuple[2]),
          quickBuy: nullToUndefined(tuple[3]),
          healthyUproot: nullToUndefined(tuple[4])
        };
      }
      case "buy_device": {
        const tuple = orderedTuple(payload, "buy_device command", 5);
        return { kind: "buy_device", deviceId: tuple[1], target: tuple[2], orientation: nullToUndefined(tuple[3]), quickBuy: nullToUndefined(tuple[4]) };
      }
      case "buy_expansion": {
        const tuple = orderedTuple(payload, "buy_expansion command", 3);
        return { kind: "buy_expansion", expansionGroupId: tuple[1], quickBuy: nullToUndefined(tuple[2]) };
      }
      case "repack_device": {
        const tuple = orderedTuple(payload, "repack_device command", 4);
        return { kind: "repack_device", deviceEntityId: tuple[1], target: tuple[2], orientation: nullToUndefined(tuple[3]) };
      }
      case "activate_device": {
        const tuple = orderedTuple(payload, "activate_device command", 2);
        return { kind: "activate_device", deviceEntityId: tuple[1] };
      }
      case "draft_pick": {
        const tuple = orderedTuple(payload, "draft_pick command", 2);
        return { kind: "draft_pick", cardId: tuple[1] };
      }
      case "draft_reroll":
      case "draft_skip":
      case "choose_endless":
      case "leave":
      case "lobby_start":
      case "ring_season_bell": {
        orderedTuple(payload, `${payload[0]} command`, 1);
        return { kind: payload[0] };
      }
      case "parasol": {
        const tuple = orderedTuple(payload, "parasol command", 2);
        return { kind: "parasol", holding: tuple[1] };
      }
      case "catchup_pick": {
        const tuple = orderedTuple(payload, "catchup_pick command", 3);
        return { kind: "catchup_pick", offerIndex: tuple[1], cardId: tuple[2] };
      }
      case "activate_card": {
        const tuple = orderedTuple(payload, "activate_card command", 3);
        return { kind: "activate_card", cardId: tuple[1], target: nullToUndefined(tuple[2]) };
      }
      case "undo_large_spend": {
        const tuple = orderedTuple(payload, "undo_large_spend command", 2);
        return { kind: "undo_large_spend", undoId: tuple[1] };
      }
      case "vote_kick": {
        const tuple = orderedTuple(payload, "vote_kick command", 2);
        return { kind: "vote_kick", targetPlayerId: tuple[1] };
      }
      case "emote": {
        const tuple = orderedTuple(payload, "emote command", 2);
        return { kind: "emote", emote: tuple[1] };
      }
      default:
        throw new ProtocolViolation("unknown_message", "Unknown command kind");
    }
  })();
  return parsePayload(wireCommandSchema as z.ZodType<WireCommand>, parsed);
}

/** Decode only accepted MessagePack tuples: [one-byte kind, schema revision, ordered payload]. */
export function decodeClientMessage(frame: Uint8Array): ClientTransportMessage {
  if (frame.byteLength > MAX_CLIENT_FRAME_BYTES) {
    throw new ProtocolViolation("oversized_frame", "Client frame exceeds the 4 KiB limit");
  }
  let decoded: unknown;
  try {
    decoded = decode(frame) as unknown;
  } catch {
    throw new ProtocolViolation("malformed_frame", "MessagePack frame could not be decoded");
  }
  if (!Array.isArray(decoded) || decoded.length !== 3) {
    throw new ProtocolViolation("malformed_frame", "MessagePack frame must be a three-field tuple");
  }
  const [kind, schemaRevision, payload] = decoded;
  if (!Number.isInteger(kind) || kind < 0 || kind > 255 || schemaRevision !== MESSAGEPACK_SCHEMA_REVISION) {
    throw new ProtocolViolation("unknown_message", "Unknown message kind or tuple revision");
  }
  switch (kind) {
    case ClientMessageKind.Input: {
      const tuple = orderedTuple(payload, "input", 4);
      const value = parsePayload(inputPayloadSchema, { clientSeq: tuple[0], moveX: tuple[1], moveY: tuple[2], magnitudeBps: nullToUndefined(tuple[3]) });
      return { kind: "input", clientSeq: value.clientSeq, moveX: value.moveX, moveY: value.moveY, ...(value.magnitudeBps === undefined ? {} : { magnitudeBps: value.magnitudeBps }) };
    }
    case ClientMessageKind.Command: {
      const tuple = orderedTuple(payload, "command", 3);
      const value = parsePayload(commandPayloadSchema, {
        clientSeq: tuple[0],
        commandId: tuple[1],
        command: decodeWireCommand(tuple[2])
      });
      return { kind: "command", clientSeq: value.clientSeq, commandId: value.commandId, command: value.command };
    }
    case ClientMessageKind.Ack: {
      const tuple = orderedTuple(payload, "ack", 2);
      const value = parsePayload(ackPayloadSchema, { serverSeq: tuple[0], snapshotSeq: tuple[1] });
      return { kind: "ack", serverSeq: value.serverSeq, snapshotSeq: value.snapshotSeq };
    }
    case ClientMessageKind.Resync: {
      const tuple = orderedTuple(payload, "resync", 2);
      const value = parsePayload(resyncPayloadSchema, { serverSeq: nullToUndefined(tuple[0]), reason: tuple[1] });
      return { kind: "resync", ...(value.serverSeq === undefined ? {} : { serverSeq: value.serverSeq }), reason: value.reason };
    }
    case ClientMessageKind.Ping: {
      const tuple = orderedTuple(payload, "ping", 1);
      const value = parsePayload(pingPayloadSchema, { nonce: tuple[0] });
      return { kind: "ping", nonce: value.nonce };
    }
    default:
      throw new ProtocolViolation("unknown_message", "Client message kind is not accepted");
  }
}

function clientMessageKind(message: ClientTransportMessage): ClientMessageKind {
  switch (message.kind) {
    case "input":
      return ClientMessageKind.Input;
    case "command":
      return ClientMessageKind.Command;
    case "ack":
      return ClientMessageKind.Ack;
    case "resync":
      return ClientMessageKind.Resync;
    case "ping":
      return ClientMessageKind.Ping;
  }
}

function wireCommandTuple(command: WireCommand): readonly unknown[] {
  switch (command.kind) {
    case "contextual":
      return [command.kind, command.target, optionalTupleValue(command.selectedSeed), optionalTupleValue(command.quickBuy), optionalTupleValue(command.healthyUproot)];
    case "buy_device":
      return [command.kind, command.deviceId, command.target, optionalTupleValue(command.orientation), optionalTupleValue(command.quickBuy)];
    case "buy_expansion":
      return [command.kind, command.expansionGroupId, optionalTupleValue(command.quickBuy)];
    case "repack_device":
      return [command.kind, command.deviceEntityId, command.target, optionalTupleValue(command.orientation)];
    case "activate_device":
      return [command.kind, command.deviceEntityId];
    case "draft_pick":
      return [command.kind, command.cardId];
    case "draft_reroll":
    case "draft_skip":
    case "choose_endless":
    case "leave":
    case "lobby_start":
    case "ring_season_bell":
      return [command.kind];
    case "parasol":
      return [command.kind, command.holding];
    case "catchup_pick":
      return [command.kind, command.offerIndex, command.cardId];
    case "activate_card":
      return [command.kind, command.cardId, optionalTupleValue(command.target)];
    case "undo_large_spend":
      return [command.kind, command.undoId];
    case "vote_kick":
      return [command.kind, command.targetPlayerId];
    case "emote":
      return [command.kind, command.emote];
  }
}

function clientPayload(message: ClientTransportMessage): readonly unknown[] {
  switch (message.kind) {
    case "input":
      return [message.clientSeq, message.moveX, message.moveY, optionalTupleValue(message.magnitudeBps)];
    case "command":
      return [message.clientSeq, message.commandId, wireCommandTuple(message.command)];
    case "ack":
      return [message.serverSeq, message.snapshotSeq];
    case "resync":
      return [optionalTupleValue(message.serverSeq), message.reason];
    case "ping":
      return [message.nonce];
  }
}

/** Encode the exact ordered client tuple; browser adapters never hand-craft MessagePack maps. */
export function encodeClientMessage(message: ClientTransportMessage): Uint8Array {
  const encoded = encode([clientMessageKind(message), MESSAGEPACK_SCHEMA_REVISION, clientPayload(message)]);
  if (encoded.byteLength > MAX_CLIENT_FRAME_BYTES) {
    throw new ProtocolViolation("oversized_outbound", "Client frame exceeds the 4 KiB limit");
  }
  return encoded;
}

export type WireScalar = null | boolean | number | string;
export type WireValue = WireScalar | WireArray | WireRecord;
export interface WireArray extends ReadonlyArray<WireValue> {}
export interface WireRecord {
  readonly [key: string]: WireValue;
}

export interface CanonicalSnapshotWire {
  readonly kind: "plantboy_snapshot";
  readonly schemaRevision: number;
  readonly contentRevision: string;
  readonly tuningRevision: string;
  readonly snapshotSequence: number;
  readonly tick: number;
  readonly gardenTick: number;
  readonly state: WireRecord;
  readonly checksum: string;
}

export interface LocalAvatarReconciliation {
  readonly playerId: number;
  readonly x: number;
  readonly y: number;
  readonly facing: DeviceOrientation;
  readonly lastConsumedClientSeq: number;
  readonly serverTick: number;
}

export interface StateDeltaPatch {
  readonly scalars: Readonly<Record<string, WireValue>>;
  readonly removedScalars: readonly string[];
  readonly entities: Readonly<Record<string, readonly WireRecord[]>>;
  readonly removedEntityIds: Readonly<Record<string, readonly number[]>>;
  readonly tiles: readonly WireRecord[];
  readonly removedTileIds: readonly number[];
}

export interface WireRunEvent {
  readonly sequence: number;
  readonly tick: number;
  readonly kind: string;
  readonly playerId?: number;
  readonly entityId?: number;
  readonly contentId?: string;
  readonly tile?: TileCoordinate;
  readonly amount?: string;
  readonly detail?: string;
}

export interface WelcomeServerMessage {
  readonly kind: "welcome";
  readonly roomId: string;
  readonly roomCode?: string;
  readonly playerId: number;
  readonly role: "host" | "player";
  readonly resumeKey: string;
  readonly tickRateHz: 20;
  readonly protocol: typeof CURRENT_PROTOCOL_REVISION;
  readonly snapshotSchemaRevision: typeof SNAPSHOT_SCHEMA_REVISION;
  readonly contentRevision: string;
  readonly tuningRevision: string;
  readonly nextClientSeq: number;
  readonly roster: readonly RosterEntry[];
  readonly reconciliation?: LocalAvatarReconciliation;
  /** The sequence acknowledged with the included full snapshot, when this is an active room. */
  readonly snapshotServerSeq?: number;
  readonly snapshot?: CanonicalSnapshotWire;
  readonly events?: readonly WireRunEvent[];
  readonly lateJoinOffers?: readonly (readonly string[])[];
}

export interface DeltaServerMessage {
  readonly kind: "delta";
  readonly serverSeq: number;
  readonly baseServerSeq: number;
  readonly snapshotSeq: number;
  readonly tick: number;
  readonly patch: StateDeltaPatch;
  readonly events: readonly WireRunEvent[];
  readonly ackClientSeq: number;
  readonly reconciliation: LocalAvatarReconciliation;
  /** SHA-256 of the canonical post-patch baseline, verified before presentation prediction. */
  readonly checksum: string;
}

export interface SnapshotServerMessage {
  readonly kind: "snapshot";
  readonly serverSeq: number;
  readonly snapshot: CanonicalSnapshotWire;
  readonly reconciliation: LocalAvatarReconciliation;
  readonly events: readonly WireRunEvent[];
}

export interface RosterEntry {
  readonly playerId: number;
  readonly joinOrdinal: number;
  readonly role: "host" | "player";
  readonly connected: boolean;
  readonly afk: boolean;
  readonly shelved: boolean;
  readonly displayName: string;
}

export interface RosterServerMessage {
  readonly kind: "roster";
  readonly hostPlayerId?: number;
  readonly players: readonly RosterEntry[];
}

export interface LobbyServerMessage {
  readonly kind: "lobby";
  readonly phase: "lobby" | "active" | "paused" | "ended";
  readonly hostPlayerId?: number;
  readonly playerCount: number;
  readonly maxPlayers: 4;
  readonly canStart: boolean;
}

export interface ErrorServerMessage {
  readonly kind: "error";
  readonly code: string;
  readonly retryAfterMs?: number;
}

export interface ReloadRequiredServerMessage {
  readonly kind: "reload_required";
  readonly code: "incompatible_protocol" | "incompatible_revision";
  readonly contentRevision: string;
  readonly assetVersion: string;
}

export interface PongServerMessage {
  readonly kind: "pong";
  readonly nonce: number;
  readonly serverTick: number;
}

export interface EmoteServerMessage {
  readonly kind: "emote";
  readonly playerId: number;
  readonly emote: EmoteWireCommand["emote"];
}

export type ServerTransportMessage =
  | WelcomeServerMessage
  | DeltaServerMessage
  | SnapshotServerMessage
  | RosterServerMessage
  | LobbyServerMessage
  | ErrorServerMessage
  | ReloadRequiredServerMessage
  | PongServerMessage
  | EmoteServerMessage;

function serverMessageKind(message: ServerTransportMessage): ServerMessageKind {
  switch (message.kind) {
    case "welcome":
      return ServerMessageKind.Welcome;
    case "delta":
      return ServerMessageKind.Delta;
    case "snapshot":
      return ServerMessageKind.Snapshot;
    case "roster":
      return ServerMessageKind.Roster;
    case "lobby":
      return ServerMessageKind.Lobby;
    case "error":
      return ServerMessageKind.Error;
    case "reload_required":
      return ServerMessageKind.ReloadRequired;
    case "pong":
      return ServerMessageKind.Pong;
    case "emote":
      return ServerMessageKind.Emote;
  }
}

function outboundLimit(message: ServerTransportMessage): number {
  return message.kind === "welcome" || message.kind === "snapshot" ? MAX_SNAPSHOT_BYTES : MAX_DELTA_BYTES;
}

function optionalTupleValue<T>(value: T | undefined): T | null {
  return value ?? null;
}

function reconciliationTuple(value: LocalAvatarReconciliation | undefined): readonly unknown[] | null {
  return value === undefined
    ? null
    : [value.playerId, value.x, value.y, value.facing, value.lastConsumedClientSeq, value.serverTick];
}

function patchTuple(patch: StateDeltaPatch): readonly unknown[] {
  return [patch.scalars, patch.removedScalars, patch.entities, patch.removedEntityIds, patch.tiles, patch.removedTileIds];
}

function eventTuple(event: WireRunEvent): readonly unknown[] {
  return [
    event.sequence,
    event.tick,
    event.kind,
    optionalTupleValue(event.playerId),
    optionalTupleValue(event.entityId),
    optionalTupleValue(event.contentId),
    optionalTupleValue(event.tile),
    optionalTupleValue(event.amount),
    optionalTupleValue(event.detail)
  ];
}

/**
 * The payload for every accepted traffic frame is an ordered tuple. Null occupies an absent
 * optional field so a client and server never infer a field position from object enumeration.
 */
function serverPayload(message: ServerTransportMessage): readonly unknown[] {
  switch (message.kind) {
    case "welcome":
      return [
        message.roomId,
        optionalTupleValue(message.roomCode),
        message.playerId,
        message.role,
        message.resumeKey,
        message.tickRateHz,
        [message.protocol.major, message.protocol.minor],
        message.snapshotSchemaRevision,
        message.contentRevision,
        message.tuningRevision,
        message.nextClientSeq,
        message.roster.map((player) => [
          player.playerId,
          player.joinOrdinal,
          player.role,
          player.connected,
          player.afk,
          player.shelved,
          player.displayName
        ]),
        reconciliationTuple(message.reconciliation),
        optionalTupleValue(message.snapshotServerSeq),
        optionalTupleValue(message.snapshot),
        optionalTupleValue(message.lateJoinOffers),
        optionalTupleValue(message.events)
      ];
    case "delta":
      return [
        message.serverSeq,
        message.baseServerSeq,
        message.snapshotSeq,
        message.tick,
        patchTuple(message.patch),
        message.events.map(eventTuple),
        message.ackClientSeq,
        reconciliationTuple(message.reconciliation),
        message.checksum
      ];
    case "snapshot":
      return [message.serverSeq, message.snapshot, reconciliationTuple(message.reconciliation), message.events.map(eventTuple)];
    case "roster":
      return [
        optionalTupleValue(message.hostPlayerId),
        message.players.map((player) => [
          player.playerId,
          player.joinOrdinal,
          player.role,
          player.connected,
          player.afk,
          player.shelved,
          player.displayName
        ])
      ];
    case "lobby":
      return [message.phase, optionalTupleValue(message.hostPlayerId), message.playerCount, message.maxPlayers, message.canStart];
    case "error":
      return [message.code, optionalTupleValue(message.retryAfterMs)];
    case "reload_required":
      return [message.code, message.contentRevision, message.assetVersion];
    case "pong":
      return [message.nonce, message.serverTick];
    case "emote":
      return [message.playerId, message.emote];
  }
}

export function encodeServerMessage(message: ServerTransportMessage): Uint8Array {
  const encoded = encode([
    serverMessageKind(message),
    MESSAGEPACK_SCHEMA_REVISION,
    serverPayload(message)
  ]);
  if (encoded.byteLength > outboundLimit(message)) {
    throw new ProtocolViolation("oversized_outbound", `Outbound ${message.kind} frame exceeds its hard limit`);
  }
  return encoded;
}

function serverTuple(payload: unknown, label: string, length: number): readonly unknown[] {
  if (!Array.isArray(payload) || payload.length !== length) {
    throw new ProtocolViolation("invalid_message", `${label} must use its exact ordered tuple layout`);
  }
  return payload;
}

function serverInteger(value: unknown, label: string, minimum = 0): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < minimum) {
    throw new ProtocolViolation("invalid_message", `${label} must be a safe integer`);
  }
  return value;
}

function serverString(value: unknown, label: string): string {
  if (typeof value !== "string") {
    throw new ProtocolViolation("invalid_message", `${label} must be a string`);
  }
  return value;
}

function serverOptionalString(value: unknown, label: string): string | undefined {
  return value === null ? undefined : serverString(value, label);
}

function serverOptionalInteger(value: unknown, label: string, minimum = 0): number | undefined {
  return value === null ? undefined : serverInteger(value, label, minimum);
}

function serverBoolean(value: unknown, label: string): boolean {
  if (typeof value !== "boolean") {
    throw new ProtocolViolation("invalid_message", `${label} must be a boolean`);
  }
  return value;
}

function isWireValue(value: unknown, depth = 0): value is WireValue {
  if (depth > 64 || value === null || typeof value === "boolean" || typeof value === "string") {
    return depth <= 64 && (value === null || typeof value === "boolean" || typeof value === "string");
  }
  if (typeof value === "number") {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every((entry) => isWireValue(entry, depth + 1));
  }
  if (typeof value !== "object" || value === undefined) {
    return false;
  }
  return Object.values(value as Record<string, unknown>).every((entry) => isWireValue(entry, depth + 1));
}

function serverWireRecord(value: unknown, label: string): WireRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value) || !isWireValue(value)) {
    throw new ProtocolViolation("invalid_message", `${label} must be a canonical wire record`);
  }
  return value as WireRecord;
}

function serverWireRecords(value: unknown, label: string): readonly WireRecord[] {
  if (!Array.isArray(value)) {
    throw new ProtocolViolation("invalid_message", `${label} must be a record array`);
  }
  return value.map((entry, index) => serverWireRecord(entry, `${label}[${index}]`));
}

function serverIntegerList(value: unknown, label: string): readonly number[] {
  if (!Array.isArray(value)) {
    throw new ProtocolViolation("invalid_message", `${label} must be an integer array`);
  }
  return value.map((entry, index) => serverInteger(entry, `${label}[${index}]`));
}

function serverStringList(value: unknown, label: string): readonly string[] {
  if (!Array.isArray(value)) {
    throw new ProtocolViolation("invalid_message", `${label} must be a string array`);
  }
  return value.map((entry, index) => serverString(entry, `${label}[${index}]`));
}

function serverCoordinate(value: unknown, label: string): TileCoordinate {
  const record = serverWireRecord(value, label);
  const x = serverInteger(record["x"], `${label}.x`, -128);
  const y = serverInteger(record["y"], `${label}.y`, -128);
  if (x > 128 || y > 128) {
    throw new ProtocolViolation("invalid_message", `${label} is outside the supported map bounds`);
  }
  return {
    x,
    y
  };
}

function serverSnapshot(value: unknown, label: string): CanonicalSnapshotWire {
  const record = serverWireRecord(value, label);
  if (record["kind"] !== "plantboy_snapshot") {
    throw new ProtocolViolation("invalid_message", `${label} has an unknown snapshot kind`);
  }
  const schemaRevision = serverInteger(record["schemaRevision"], `${label}.schemaRevision`, 1);
  if (schemaRevision !== SNAPSHOT_SCHEMA_REVISION) {
    throw new ProtocolViolation("invalid_message", `${label} has an incompatible snapshot schema`);
  }
  const state = serverWireRecord(record["state"], `${label}.state`);
  return {
    kind: "plantboy_snapshot",
    schemaRevision: SNAPSHOT_SCHEMA_REVISION,
    contentRevision: serverString(record["contentRevision"], `${label}.contentRevision`),
    tuningRevision: serverString(record["tuningRevision"], `${label}.tuningRevision`),
    snapshotSequence: serverInteger(record["snapshotSequence"], `${label}.snapshotSequence`),
    tick: serverInteger(record["tick"], `${label}.tick`),
    gardenTick: serverInteger(record["gardenTick"], `${label}.gardenTick`),
    state,
    checksum: serverString(record["checksum"], `${label}.checksum`)
  };
}

function serverReconciliation(value: unknown, label: string): LocalAvatarReconciliation | undefined {
  if (value === null) {
    return undefined;
  }
  const tuple = serverTuple(value, label, 6);
  const facing = serverString(tuple[3], `${label}.facing`);
  if (facing !== "north" && facing !== "east" && facing !== "south" && facing !== "west") {
    throw new ProtocolViolation("invalid_message", `${label}.facing is invalid`);
  }
  return {
    playerId: serverInteger(tuple[0], `${label}.playerId`, 1),
    x: serverInteger(tuple[1], `${label}.x`, -(2 ** 31)),
    y: serverInteger(tuple[2], `${label}.y`, -(2 ** 31)),
    facing,
    lastConsumedClientSeq: serverInteger(tuple[4], `${label}.lastConsumedClientSeq`),
    serverTick: serverInteger(tuple[5], `${label}.serverTick`)
  };
}

function serverRoster(value: unknown, label: string): readonly RosterEntry[] {
  if (!Array.isArray(value)) {
    throw new ProtocolViolation("invalid_message", `${label} must be a roster array`);
  }
  return value.map((entry, index) => {
    const tuple = serverTuple(entry, `${label}[${index}]`, 7);
    const role = serverString(tuple[2], `${label}[${index}].role`);
    if (role !== "host" && role !== "player") {
      throw new ProtocolViolation("invalid_message", `${label}[${index}].role is invalid`);
    }
    return {
      playerId: serverInteger(tuple[0], `${label}[${index}].playerId`, 1),
      joinOrdinal: serverInteger(tuple[1], `${label}[${index}].joinOrdinal`, 1),
      role,
      connected: serverBoolean(tuple[3], `${label}[${index}].connected`),
      afk: serverBoolean(tuple[4], `${label}[${index}].afk`),
      shelved: serverBoolean(tuple[5], `${label}[${index}].shelved`),
      displayName: serverString(tuple[6], `${label}[${index}].displayName`)
    };
  });
}

function serverPatch(value: unknown, label: string): StateDeltaPatch {
  const tuple = serverTuple(value, label, 6);
  const entityInput = serverWireRecord(tuple[2], `${label}.entities`);
  const removalInput = serverWireRecord(tuple[3], `${label}.removedEntityIds`);
  const entities: Record<string, readonly WireRecord[]> = {};
  const removedEntityIds: Record<string, readonly number[]> = {};
  for (const [key, entries] of Object.entries(entityInput)) {
    entities[key] = serverWireRecords(entries, `${label}.entities.${key}`);
  }
  for (const [key, entries] of Object.entries(removalInput)) {
    removedEntityIds[key] = serverIntegerList(entries, `${label}.removedEntityIds.${key}`);
  }
  return {
    scalars: serverWireRecord(tuple[0], `${label}.scalars`),
    removedScalars: serverStringList(tuple[1], `${label}.removedScalars`),
    entities,
    removedEntityIds,
    tiles: serverWireRecords(tuple[4], `${label}.tiles`),
    removedTileIds: serverIntegerList(tuple[5], `${label}.removedTileIds`)
  };
}

function serverEvents(value: unknown, label: string): readonly WireRunEvent[] {
  if (!Array.isArray(value)) {
    throw new ProtocolViolation("invalid_message", `${label} must be an event array`);
  }
  return value.map((entry, index) => {
    const tuple = serverTuple(entry, `${label}[${index}]`, 9);
    const playerId = serverOptionalInteger(tuple[3], `${label}[${index}].playerId`, 1);
    const entityId = serverOptionalInteger(tuple[4], `${label}[${index}].entityId`, 1);
    const contentId = serverOptionalString(tuple[5], `${label}[${index}].contentId`);
    const tile = tuple[6] === null ? undefined : serverCoordinate(tuple[6], `${label}[${index}].tile`);
    const amount = serverOptionalString(tuple[7], `${label}[${index}].amount`);
    if (amount !== undefined && !/^(?:0|[1-9][0-9]*)$/u.test(amount)) {
      throw new ProtocolViolation("invalid_message", `${label}[${index}].amount must be canonical bigint text`);
    }
    const detail = serverOptionalString(tuple[8], `${label}[${index}].detail`);
    return {
      sequence: serverInteger(tuple[0], `${label}[${index}].sequence`),
      tick: serverInteger(tuple[1], `${label}[${index}].tick`),
      kind: serverString(tuple[2], `${label}[${index}].kind`),
      ...(playerId === undefined ? {} : { playerId }),
      ...(entityId === undefined ? {} : { entityId }),
      ...(contentId === undefined ? {} : { contentId }),
      ...(tile === undefined ? {} : { tile }),
      ...(amount === undefined ? {} : { amount }),
      ...(detail === undefined ? {} : { detail })
    };
  });
}

function serverLateJoinOffers(value: unknown, label: string): readonly (readonly string[])[] | undefined {
  if (value === null) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new ProtocolViolation("invalid_message", `${label} must be a card-offer matrix`);
  }
  return value.map((offer, index) => serverStringList(offer, `${label}[${index}]`));
}

/** Decode a server tuple before it reaches the browser presentation store. */
export function decodeServerMessage(frame: Uint8Array): ServerTransportMessage {
  if (frame.byteLength > MAX_SNAPSHOT_BYTES) {
    throw new ProtocolViolation("oversized_frame", "Server frame exceeds the snapshot limit");
  }
  let decoded: unknown;
  try {
    decoded = decode(frame) as unknown;
  } catch {
    throw new ProtocolViolation("malformed_frame", "Server MessagePack frame could not be decoded");
  }
  if (!Array.isArray(decoded) || decoded.length !== 3) {
    throw new ProtocolViolation("malformed_frame", "Server MessagePack frame must be a three-field tuple");
  }
  const [kind, schemaRevision, payload] = decoded;
  if (!Number.isInteger(kind) || kind < 0 || kind > 255 || schemaRevision !== MESSAGEPACK_SCHEMA_REVISION) {
    throw new ProtocolViolation("unknown_message", "Unknown server message kind or tuple revision");
  }
  if (kind !== ServerMessageKind.Welcome && kind !== ServerMessageKind.Snapshot && frame.byteLength > MAX_DELTA_BYTES) {
    throw new ProtocolViolation("oversized_frame", "Incremental server frame exceeds the delta limit");
  }
  switch (kind) {
    case ServerMessageKind.Welcome: {
      const tuple = serverTuple(payload, "welcome", 17);
      const role = serverString(tuple[3], "welcome.role");
      if (role !== "host" && role !== "player") {
        throw new ProtocolViolation("invalid_message", "welcome.role is invalid");
      }
      const protocol = serverTuple(tuple[6], "welcome.protocol", 2);
      const reconciliation = serverReconciliation(tuple[12], "welcome.reconciliation");
      const snapshotServerSeq = serverOptionalInteger(tuple[13], "welcome.snapshotServerSeq");
      const snapshot = tuple[14] === null ? undefined : serverSnapshot(tuple[14], "welcome.snapshot");
      const roomCode = serverOptionalString(tuple[1], "welcome.roomCode");
      const lateJoinOffers = serverLateJoinOffers(tuple[15], "welcome.lateJoinOffers");
      const events = tuple[16] === null ? undefined : serverEvents(tuple[16], "welcome.events");
      if ((snapshot === undefined) !== (snapshotServerSeq === undefined) || (snapshot === undefined) !== (reconciliation === undefined)) {
        throw new ProtocolViolation("invalid_message", "welcome baseline fields must be present together");
      }
      const tickRateHz = serverInteger(tuple[5], "welcome.tickRateHz");
      if (tickRateHz !== 20) {
        throw new ProtocolViolation("invalid_message", "welcome.tickRateHz is incompatible");
      }
      const protocolMajor = serverInteger(protocol[0], "welcome.protocol.major");
      const protocolMinor = serverInteger(protocol[1], "welcome.protocol.minor");
      if (protocolMajor !== PROTOCOL_MAJOR || protocolMinor !== PROTOCOL_MINOR) {
        throw new ProtocolViolation("invalid_message", "welcome protocol revision is incompatible");
      }
      const snapshotSchemaRevision = serverInteger(tuple[7], "welcome.snapshotSchemaRevision");
      if (snapshotSchemaRevision !== SNAPSHOT_SCHEMA_REVISION) {
        throw new ProtocolViolation("invalid_message", "welcome snapshot schema is incompatible");
      }
      return {
        kind: "welcome",
        roomId: serverString(tuple[0], "welcome.roomId"),
        ...(roomCode === undefined ? {} : { roomCode }),
        playerId: serverInteger(tuple[2], "welcome.playerId", 1),
        role,
        resumeKey: serverString(tuple[4], "welcome.resumeKey"),
        tickRateHz: 20,
        protocol: {
          major: PROTOCOL_MAJOR,
          minor: PROTOCOL_MINOR
        },
        snapshotSchemaRevision: SNAPSHOT_SCHEMA_REVISION,
        contentRevision: serverString(tuple[8], "welcome.contentRevision"),
        tuningRevision: serverString(tuple[9], "welcome.tuningRevision"),
        nextClientSeq: serverInteger(tuple[10], "welcome.nextClientSeq", 1),
        roster: serverRoster(tuple[11], "welcome.roster"),
        ...(reconciliation === undefined ? {} : { reconciliation }),
        ...(snapshotServerSeq === undefined ? {} : { snapshotServerSeq }),
        ...(snapshot === undefined ? {} : { snapshot }),
        ...(events === undefined ? {} : { events }),
        ...(lateJoinOffers === undefined ? {} : { lateJoinOffers })
      };
    }
    case ServerMessageKind.Delta: {
      const tuple = serverTuple(payload, "delta", 9);
      return {
        kind: "delta",
        serverSeq: serverInteger(tuple[0], "delta.serverSeq", 1),
        baseServerSeq: serverInteger(tuple[1], "delta.baseServerSeq"),
        snapshotSeq: serverInteger(tuple[2], "delta.snapshotSeq"),
        tick: serverInteger(tuple[3], "delta.tick"),
        patch: serverPatch(tuple[4], "delta.patch"),
        events: serverEvents(tuple[5], "delta.events"),
        ackClientSeq: serverInteger(tuple[6], "delta.ackClientSeq"),
        reconciliation: serverReconciliation(tuple[7], "delta.reconciliation") ?? (() => { throw new ProtocolViolation("invalid_message", "delta requires reconciliation"); })(),
        checksum: serverString(tuple[8], "delta.checksum")
      };
    }
    case ServerMessageKind.Snapshot: {
      const tuple = serverTuple(payload, "snapshot", 4);
      return {
        kind: "snapshot",
        serverSeq: serverInteger(tuple[0], "snapshot.serverSeq", 1),
        snapshot: serverSnapshot(tuple[1], "snapshot.snapshot"),
        reconciliation: serverReconciliation(tuple[2], "snapshot.reconciliation") ?? (() => { throw new ProtocolViolation("invalid_message", "snapshot requires reconciliation"); })(),
        events: serverEvents(tuple[3], "snapshot.events")
      };
    }
    case ServerMessageKind.Roster: {
      const tuple = serverTuple(payload, "roster", 2);
      const hostPlayerId = serverOptionalInteger(tuple[0], "roster.hostPlayerId", 1);
      return { kind: "roster", ...(hostPlayerId === undefined ? {} : { hostPlayerId }), players: serverRoster(tuple[1], "roster.players") };
    }
    case ServerMessageKind.Lobby: {
      const tuple = serverTuple(payload, "lobby", 5);
      const phase = serverString(tuple[0], "lobby.phase");
      if (phase !== "lobby" && phase !== "active" && phase !== "paused" && phase !== "ended") {
        throw new ProtocolViolation("invalid_message", "lobby.phase is invalid");
      }
      const hostPlayerId = serverOptionalInteger(tuple[1], "lobby.hostPlayerId", 1);
      const maxPlayers = serverInteger(tuple[3], "lobby.maxPlayers", 4);
      if (maxPlayers !== 4) {
        throw new ProtocolViolation("invalid_message", "lobby.maxPlayers is incompatible");
      }
      return {
        kind: "lobby",
        phase,
        ...(hostPlayerId === undefined ? {} : { hostPlayerId }),
        playerCount: serverInteger(tuple[2], "lobby.playerCount"),
        maxPlayers: 4,
        canStart: serverBoolean(tuple[4], "lobby.canStart")
      };
    }
    case ServerMessageKind.Error: {
      const tuple = serverTuple(payload, "error", 2);
      const retryAfterMs = serverOptionalInteger(tuple[1], "error.retryAfterMs");
      return { kind: "error", code: serverString(tuple[0], "error.code"), ...(retryAfterMs === undefined ? {} : { retryAfterMs }) };
    }
    case ServerMessageKind.ReloadRequired: {
      const tuple = serverTuple(payload, "reload_required", 3);
      const code = serverString(tuple[0], "reload_required.code");
      if (code !== "incompatible_protocol" && code !== "incompatible_revision") {
        throw new ProtocolViolation("invalid_message", "reload_required.code is invalid");
      }
      return { kind: "reload_required", code, contentRevision: serverString(tuple[1], "reload_required.contentRevision"), assetVersion: serverString(tuple[2], "reload_required.assetVersion") };
    }
    case ServerMessageKind.Pong: {
      const tuple = serverTuple(payload, "pong", 2);
      return { kind: "pong", nonce: serverInteger(tuple[0], "pong.nonce"), serverTick: serverInteger(tuple[1], "pong.serverTick") };
    }
    case ServerMessageKind.Emote: {
      const tuple = serverTuple(payload, "emote", 2);
      const emote = serverString(tuple[1], "emote.emote");
      if (!(["alert", "water", "flower", "panic", "bee", "thumbs_up", "run", "party"] as const).includes(emote as EmoteWireCommand["emote"])) {
        throw new ProtocolViolation("invalid_message", "emote.emote is invalid");
      }
      return { kind: "emote", playerId: serverInteger(tuple[0], "emote.playerId", 1), emote: emote as EmoteWireCommand["emote"] };
    }
    default:
      throw new ProtocolViolation("unknown_message", "Server message kind is not accepted");
  }
}

export function encodePersistenceBlob(value: unknown): Uint8Array {
  const encoded = encode([PERSISTENCE_BLOB_SCHEMA_REVISION, value]);
  if (encoded.byteLength > MAX_PERSISTENCE_BLOB_BYTES) {
    throw new ProtocolViolation("oversized_outbound", "Persistence blob exceeds its hard limit");
  }
  return encoded;
}

export function decodePersistenceBlob(blob: Uint8Array): unknown {
  if (blob.byteLength > MAX_PERSISTENCE_BLOB_BYTES) {
    throw new ProtocolViolation("persistence_blob_invalid", "Persisted blob exceeds its hard limit");
  }
  let decoded: unknown;
  try {
    decoded = decode(blob) as unknown;
  } catch {
    throw new ProtocolViolation("persistence_blob_invalid", "Persisted blob could not be decoded");
  }
  if (!Array.isArray(decoded) || decoded.length !== 2 || decoded[0] !== PERSISTENCE_BLOB_SCHEMA_REVISION) {
    throw new ProtocolViolation("persistence_blob_invalid", "Persisted blob has an unknown schema");
  }
  return decoded[1];
}
