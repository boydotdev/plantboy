import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import fastifyStatic from "@fastify/static";
import fastifyWebsocket from "@fastify/websocket";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import {
  MAX_CLIENT_FRAME_BYTES,
  assertCompatibleHello,
  compatibilityHelloAccepted,
  compatibilityHelloRejected,
  decodeClientMessage,
  normalizeDisplayName,
  parseCompatibilityHello,
  type ClientHello,
  type ProtocolViolation
} from "@plantboy/protocol";
import { CONTENT_REVISION, TUNING_REVISION } from "@plantboy/content";
import { SqliteRoomPersistence } from "@plantboy/persistence/sqlite";
import { createDailySeedDescriptor } from "./daily.js";
import { createServerConfig, originAllowed, trustedTunnelAddress, type ServerConfig } from "./config.js";
import { createInternalRoomId, keyedHash, rotatingIpHash } from "./crypto.js";
import { SlidingWindowLimiter } from "./limits.js";
import { OperationalCounters, PrivateLogger } from "./observability.js";
import { RoomAdmissionError, RoomManager, type ActiveRoomSession, type SocketTransport } from "./room-manager.js";
import { versionMetadata } from "./version.js";

const webDistDirectory = fileURLToPath(new URL("../../web/dist/", import.meta.url));
const textDecoder = new TextDecoder("utf-8", { fatal: true });
const HELLO_DEADLINE_MS = 5_000;
const MAX_PRE_HELLO_MESSAGES = 1;

interface SocketLike {
  readonly bufferedAmount: number;
  readonly readyState: number;
  send(data: Uint8Array | string): void;
  close(code?: number, reason?: string): void;
  on(event: string, listener: (...arguments_: unknown[]) => void): void;
}

interface TelemetryBody {
  readonly runId: string;
  readonly events: readonly {
    readonly kind: string;
    readonly tick: number;
    readonly generation: number;
    readonly playerCount: number;
    readonly fields: Readonly<Record<string, string | number>>;
  }[];
}

const inboundTelemetryKinds = new Set([
  "run_start",
  "gen_end",
  "wilt",
  "wither",
  "draft",
  "purchase",
  "death",
  "win",
  "disconnect",
  "reconnect"
]);

const inboundTelemetryFields = new Set([
  "seed_category",
  "quota",
  "harvested",
  "vitality",
  "plants_by_tier",
  "devices",
  "deaths",
  "plant",
  "rescued",
  "cause_context",
  "offered",
  "picked",
  "rerolled",
  "skipped",
  "item",
  "gen",
  "vitality_timeline_last_60s",
  "duration",
  "mode",
  "explicit_leave",
  "content_revision",
  "tuning_revision",
  "input_category"
]);

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nonNegativeInteger(value: unknown, maximum: number): number | undefined {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= maximum ? value : undefined;
}

function parseTelemetryBody(value: unknown): TelemetryBody | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const runId = value["runId"];
  const rawEvents = value["events"];
  if (typeof runId !== "string" || !/^[A-Za-z0-9_-]{16,64}$/u.test(runId) || !Array.isArray(rawEvents) || rawEvents.length > 32) {
    return undefined;
  }
  const events: TelemetryBody["events"][number][] = [];
  for (const rawEvent of rawEvents) {
    if (!isRecord(rawEvent)) {
      return undefined;
    }
    const kind = rawEvent["kind"];
    const tick = nonNegativeInteger(rawEvent["tick"], Number.MAX_SAFE_INTEGER);
    const generation = nonNegativeInteger(rawEvent["generation"], 10_000);
    const playerCount = nonNegativeInteger(rawEvent["playerCount"], 4);
    const rawFields = rawEvent["fields"];
    if (typeof kind !== "string" || !inboundTelemetryKinds.has(kind) || tick === undefined || generation === undefined || playerCount === undefined || playerCount < 0 || !isRecord(rawFields)) {
      return undefined;
    }
    const fields: Record<string, string | number> = {};
    const entries = Object.entries(rawFields);
    if (entries.length > 16) {
      return undefined;
    }
    for (const [field, rawFieldValue] of entries) {
      if (!inboundTelemetryFields.has(field)) {
        return undefined;
      }
      if (typeof rawFieldValue === "number" && Number.isFinite(rawFieldValue)) {
        fields[field] = rawFieldValue;
      } else if (typeof rawFieldValue === "string" && rawFieldValue.length <= 128 && /^[a-z0-9_,.-]*$/iu.test(rawFieldValue)) {
        fields[field] = rawFieldValue;
      } else {
        return undefined;
      }
    }
    events.push({ kind, tick, generation, playerCount, fields });
  }
  return { runId, events };
}

function websocketBytes(value: unknown): Uint8Array | undefined {
  if (value instanceof Uint8Array) {
    return new Uint8Array(value);
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value);
  }
  if (!Array.isArray(value) || !value.every((part) => part instanceof Uint8Array)) {
    return undefined;
  }
  const length = value.reduce((total, part) => total + part.byteLength, 0);
  if (length > MAX_CLIENT_FRAME_BYTES) {
    return undefined;
  }
  const merged = new Uint8Array(length);
  let offset = 0;
  for (const part of value) {
    merged.set(part, offset);
    offset += part.byteLength;
  }
  return merged;
}

function websocketText(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  const bytes = websocketBytes(value);
  if (bytes === undefined) {
    return undefined;
  }
  try {
    return textDecoder.decode(bytes);
  } catch {
    return undefined;
  }
}

function headerValue(request: FastifyRequest, header: string): string | undefined {
  const value = request.headers[header];
  return typeof value === "string" ? value : undefined;
}

function clientIpHash(request: FastifyRequest, config: ServerConfig): string {
  const remoteAddress = request.socket.remoteAddress ?? "unknown";
  const forwarded = headerValue(request, "cf-connecting-ip");
  const selected = forwarded !== undefined && trustedTunnelAddress(remoteAddress, config) ? forwarded : remoteAddress;
  return rotatingIpHash(config.privacyKey, selected);
}

function websocketTransport(socket: SocketLike, request: FastifyRequest, config: ServerConfig): SocketTransport {
  return {
    id: createInternalRoomId(),
    ipHash: clientIpHash(request, config),
    displayName: "",
    bufferedAmount: () => socket.bufferedAmount,
    send: (frame) => {
      if (socket.readyState !== 1) {
        return false;
      }
      try {
        socket.send(frame);
        return true;
      } catch {
        return false;
      }
    },
    close: (code, reason) => socket.close(code, reason)
  };
}

function safeSocketId(): string {
  return createInternalRoomId();
}

function sendJson(socket: SocketLike, value: unknown): void {
  try {
    socket.send(JSON.stringify(value));
  } catch {
    // A socket that cannot send its short compatibility error is already gone.
  }
}

function originForHttpAllowed(request: FastifyRequest, config: ServerConfig): boolean {
  const origin = headerValue(request, "origin");
  return origin !== undefined && originAllowed(origin, config);
}

export async function buildServer(config = createServerConfig()): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.logLevel },
    disableRequestLogging: true,
    trustProxy: false,
    bodyLimit: 16 * 1024
  });
  const counters = new OperationalCounters();
  const privateLogger = new PrivateLogger({
    info: (fields) => app.log.info(fields),
    warn: (fields) => app.log.warn(fields),
    error: (fields) => app.log.error(fields)
  }, {
    build: versionMetadata().commit,
    contentRevision: CONTENT_REVISION,
    tuningRevision: TUNING_REVISION
  });
  const persistence = new SqliteRoomPersistence(config.databasePath);
  const rooms = new RoomManager(config, persistence, privateLogger, counters);
  const telemetryLimiter = new SlidingWindowLimiter();

  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("x-content-type-options", "nosniff");
    reply.header("referrer-policy", "strict-origin-when-cross-origin");
    reply.header("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
    reply.header("cross-origin-opener-policy", "same-origin");
    reply.header("cross-origin-resource-policy", "same-origin");
    reply.header("x-frame-options", "DENY");
    // FAB4-004: Cloudflare auto-injects its Web Analytics beacon into proxied HTML. The two
    // extra hosts below deliberately allow that beacon (script from static.cloudflareinsights.com,
    // measurement POST to cloudflareinsights.com/cdn-cgi/rum) so live loads log zero violations.
    reply.header(
      "content-security-policy",
      "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self' wss: https://cloudflareinsights.com; img-src 'self' data:; script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com; style-src 'self'; worker-src 'self' blob:"
    );
    if (config.environment === "production") {
      reply.header("strict-transport-security", "max-age=63072000; includeSubDomains; preload");
    }
    return payload;
  });

  app.setErrorHandler((_error, _request, reply) => {
    counters.increment("http_errors");
    reply.code(400).send({ error: "invalid_request" });
  });

  await app.register(fastifyWebsocket, {
    options: {
      maxPayload: MAX_CLIENT_FRAME_BYTES,
      perMessageDeflate: false
    }
  });

  app.get("/healthz", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return { status: "ok" };
  });

  app.get("/readyz", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    if (!rooms.ready) {
      reply.code(503);
      return { status: "not_ready" };
    }
    return { status: "ready" };
  });

  app.get("/version.json", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return versionMetadata();
  });

  app.get("/api/daily-seed", async (_request, reply) => {
    reply.header("cache-control", "no-store");
    return createDailySeedDescriptor(CONTENT_REVISION, TUNING_REVISION);
  });

  app.post("/api/telemetry", async (request, reply) => {
    if (!originForHttpAllowed(request, config)) {
      reply.code(403);
      return { error: "origin_not_allowed" };
    }
    const ipHash = clientIpHash(request, config);
    const rate = telemetryLimiter.consume(ipHash, 30, 60 * 1000);
    if (!rate.allowed) {
      reply.code(429).header("retry-after", String(Math.ceil(rate.retryAfterMs / 1000)));
      return { error: "telemetry_rate_limited" };
    }
    const body = parseTelemetryBody(request.body);
    if (body === undefined) {
      reply.code(400);
      return { error: "invalid_telemetry" };
    }
    const runHash = keyedHash(config.privacyKey, "anonymous-telemetry-v1", body.runId);
    const stored = rooms.recordAnonymousTelemetry(runHash, body.events.map((event) => ({
      occurredAt: Date.now(),
      runHash,
      kind: event.kind,
      payload: {
        tick: event.tick,
        generation: event.generation,
        player_count: event.playerCount,
        ...event.fields
      }
    })));
    return { accepted: stored };
  });

  app.get("/ws", { websocket: true }, (connection, request) => {
    // @fastify/websocket v11 passes the raw ws instance here, not a { socket } stream wrapper.
    const socket = connection as unknown as SocketLike;
    if (!originAllowed(headerValue(request, "origin"), config)) {
      socket.close(1008, "Origin not allowed");
      counters.increment("origin_rejects");
      return;
    }
    const pendingTransport = websocketTransport(socket, request, config);
    if (!rooms.reserveSocket(pendingTransport.ipHash)) {
      socket.close(1013, "Socket capacity reached");
      counters.increment("pending_hello_rejects");
      return;
    }
    let helloAccepted = false;
    let session: ActiveRoomSession | undefined;
    let reservationHeld = true;
    let preHelloMessages = 0;
    const releaseReservation = () => {
      if (!reservationHeld) {
        return;
      }
      reservationHeld = false;
      rooms.releaseSocketReservation(pendingTransport.ipHash);
    };
    const helloDeadline = setTimeout(() => {
      if (!helloAccepted) {
        releaseReservation();
        socket.close(1008, "Hello deadline exceeded");
        counters.increment("pending_hello_timeouts");
      }
    }, HELLO_DEADLINE_MS);
    socket.on("message", (...arguments_: unknown[]) => {
      const data = arguments_[0];
      const isBinary = arguments_[1] === true;
      if (!helloAccepted) {
        preHelloMessages += 1;
        if (preHelloMessages > MAX_PRE_HELLO_MESSAGES) {
          releaseReservation();
          socket.close(1008, "Too many pre-hello messages");
          counters.increment("pending_hello_rejects");
          return;
        }
        if (isBinary) {
          sendJson(socket, compatibilityHelloRejected("bad_hello", CONTENT_REVISION, versionMetadata().assetVersion));
          releaseReservation();
          socket.close(1003, "Hello must be JSON text");
          counters.increment("pending_hello_rejects");
          return;
        }
        const text = websocketText(data);
        if (text === undefined) {
          sendJson(socket, compatibilityHelloRejected("bad_hello", CONTENT_REVISION, versionMetadata().assetVersion));
          releaseReservation();
          socket.close(1003, "Invalid hello text");
          counters.increment("pending_hello_rejects");
          return;
        }
        let hello: ClientHello;
        try {
          const parsed = parseCompatibilityHello(text);
          hello = parsed;
          const version = versionMetadata();
          assertCompatibleHello(hello, {
            buildCommit: version.commit,
            contentRevision: CONTENT_REVISION,
            assetVersion: version.assetVersion
          });
        } catch (error) {
          const code = error instanceof Error && "code" in error && (error as ProtocolViolation).code === "incompatible_protocol"
            ? "incompatible_protocol"
            : error instanceof Error && "code" in error && (error as ProtocolViolation).code === "incompatible_revision"
              ? "incompatible_revision"
              : "bad_hello";
          sendJson(socket, compatibilityHelloRejected(code, CONTENT_REVISION, versionMetadata().assetVersion));
          releaseReservation();
          socket.close(1008, "Compatibility rejected");
          counters.increment("hello_rejects");
          return;
        }
        const name = normalizeDisplayName(hello.displayName);
        if (name === undefined) {
          sendJson(socket, compatibilityHelloRejected("bad_hello", CONTENT_REVISION, versionMetadata().assetVersion));
          releaseReservation();
          socket.close(1008, "Name rejected");
          return;
        }
        const namedTransport: SocketTransport = { ...pendingTransport, id: safeSocketId(), displayName: name };
        try {
          sendJson(socket, compatibilityHelloAccepted());
          session = rooms.open(hello, namedTransport, true);
          reservationHeld = false;
          clearTimeout(helloDeadline);
          helloAccepted = true;
        } catch (error) {
          const admission = error instanceof RoomAdmissionError ? error : new RoomAdmissionError("room_admission_failed");
          sendJson(socket, { kind: "error", accepted: false, code: admission.code, ...(admission.retryAfterMs === undefined ? {} : { retryAfterMs: admission.retryAfterMs }) });
          releaseReservation();
          socket.close(1008, "Room admission rejected");
          counters.increment("room_admission_rejects");
        }
        return;
      }
      if (!isBinary) {
        socket.close(1003, "Accepted traffic must be MessagePack binary");
        counters.increment("frame_rejects");
        return;
      }
      const bytes = websocketBytes(data);
      if (bytes === undefined || bytes.byteLength > MAX_CLIENT_FRAME_BYTES) {
        socket.close(1009, "Frame too large");
        counters.increment("frame_rejects");
        return;
      }
      try {
        rooms.receive(session as ActiveRoomSession, decodeClientMessage(bytes));
      } catch {
        socket.close(1008, "Invalid MessagePack frame");
        counters.increment("frame_rejects");
      }
    });
    socket.on("close", () => {
      clearTimeout(helloDeadline);
      releaseReservation();
      if (session !== undefined) {
        rooms.closeSession(session);
      }
    });
  });

  if (existsSync(webDistDirectory)) {
    await app.register(fastifyStatic, {
      root: webDistDirectory,
      wildcard: false,
      // The precompressed directory resolver requires an array, including when falling
      // back to uncompressed HTML. A string makes / return 404 for gzip/br clients.
      index: ["index.html"],
      preCompressed: true,
      cacheControl: false,
      setHeaders: (response, path) => {
        const normalized = path.replace(/\\/gu, "/");
        const uncompressed = normalized.replace(/\.(?:br|gz)$/u, "");
        if (
          uncompressed.endsWith("/index.html") ||
          uncompressed.endsWith("/assets/runtime-manifest.json")
        ) {
          response.setHeader("cache-control", "no-store");
          return;
        }
        // Atlas requests carry the immutable manifest version/hash query. Vite's own generated
        // files are content-addressed too; source art exposed as direct UI files stays revalidable.
        if (normalized.includes("/assets/atlases/") || /-[A-Za-z0-9_-]{8,}\.(?:js|css)$/u.test(normalized)) {
          response.setHeader("cache-control", "public, max-age=31536000, immutable");
          return;
        }
        response.setHeader("cache-control", "no-cache");
      }
    });
    app.get("/r/:roomCode", async (_request, reply) => {
      reply.header("cache-control", "no-store");
      return reply.sendFile("index.html");
    });
  } else {
    app.get("/", async (_request, reply) => {
      reply.code(503).header("cache-control", "no-store").type("text/plain");
      return "Plantboy web bundle is not built yet.";
    });
  }

  app.addHook("onClose", async () => {
    rooms.close();
    persistence.close();
  });
  rooms.start();
  privateLogger.info("server_started", { activeRooms: rooms.activeRoomCount });
  return app;
}

async function start(): Promise<void> {
  const config = createServerConfig();
  const app = await buildServer(config);
  const shutdown = async (): Promise<void> => {
    await app.close();
  };
  process.once("SIGTERM", () => { void shutdown(); });
  process.once("SIGINT", () => { void shutdown(); });
  await app.listen({ host: "0.0.0.0", port: config.port });
}

const invokedPath = process.argv[1];
if (invokedPath !== undefined && fileURLToPath(import.meta.url) === invokedPath) {
  void start();
}
