import { resolve } from "node:path";

const DEVELOPMENT_ORIGINS = [
  "http://localhost",
  "http://127.0.0.1",
  "http://localhost:5173",
  "http://127.0.0.1:5173"
] as const;

export interface ServerConfig {
  readonly environment: "development" | "production" | "test";
  readonly port: number;
  readonly databasePath: string;
  readonly privacyKey: string;
  readonly allowedOrigins: ReadonlySet<string>;
  readonly trustedTunnelAddresses: ReadonlySet<string>;
  readonly activeRoomLimit: number;
  readonly logLevel: "debug" | "info" | "warn" | "error";
}

function environmentValue(value: string | undefined): ServerConfig["environment"] {
  if (value === "production" || value === "test") {
    return value;
  }
  return "development";
}

function boundedInteger(value: string | undefined, fallback: number, minimum: number, maximum: number): number {
  if (value === undefined) {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  return Number.isSafeInteger(parsed) && parsed >= minimum && parsed <= maximum ? parsed : fallback;
}

function parseOrigins(value: string | undefined, fallback: readonly string[]): ReadonlySet<string> {
  const candidates = value === undefined ? fallback : value.split(",").map((item) => item.trim()).filter(Boolean);
  const origins = new Set<string>();
  for (const candidate of candidates) {
    try {
      const parsed = new URL(candidate);
      if ((parsed.protocol === "https:" || parsed.protocol === "http:") && parsed.origin === candidate) {
        origins.add(candidate);
      }
    } catch {
      // Invalid allowlist entries never widen the trust boundary.
    }
  }
  return origins;
}

function parseAddresses(value: string | undefined, fallback: readonly string[]): ReadonlySet<string> {
  const candidates = value === undefined ? fallback : value.split(",");
  return new Set(candidates.map((item) => item.trim()).filter((item) => item.length > 0));
}

function logLevel(value: string | undefined): ServerConfig["logLevel"] {
  return value === "debug" || value === "info" || value === "warn" || value === "error" ? value : "info";
}

/**
 * Production requires a configured durable HMAC key. Development's fixed fallback is deliberately
 * not secret and is rejected in production, so restart recovery cannot silently lose room lookup.
 */
export function createServerConfig(environment: NodeJS.ProcessEnv = process.env): ServerConfig {
  const mode = environmentValue(environment["NODE_ENV"]);
  const configuredPrivacyKey = environment["PLANTBOY_PRIVACY_KEY"];
  if (mode === "production" && (configuredPrivacyKey === undefined || configuredPrivacyKey.length < 32)) {
    throw new Error("PLANTBOY_PRIVACY_KEY must contain at least 32 characters in production");
  }
  const port = boundedInteger(environment["PORT"], 80, 1, 65_535);
  // FAB4-005: outside production the default allowlist also carries the server's own listening
  // origin, so serving the built client from apps/server on a custom port gets rooms/telemetry
  // without PLANTBOY_ALLOWED_ORIGINS. Production stays an explicit allowlist, never widened here.
  const defaultOrigins =
    mode === "production"
      ? ["https://plant.boy.dev"]
      : [...DEVELOPMENT_ORIGINS, `http://localhost:${port}`, `http://127.0.0.1:${port}`];
  const dataDirectory = environment["PLANTBOY_DATA_DIR"] ?? "/data";
  const databasePath = environment["PLANTBOY_DATABASE_PATH"] ?? resolve(dataDirectory, "plantboy.sqlite");
  const trustedTunnelAddresses = parseAddresses(
    environment["PLANTBOY_TRUSTED_TUNNEL_ADDRESSES"],
    mode === "production" ? [] : ["127.0.0.1", "::1", "::ffff:127.0.0.1"]
  );
  if (mode === "production" && trustedTunnelAddresses.size === 0) {
    throw new Error("PLANTBOY_TRUSTED_TUNNEL_ADDRESSES must name the terminating tunnel addresses in production");
  }
  return {
    environment: mode,
    port,
    databasePath,
    privacyKey: configuredPrivacyKey ?? "plantboy-development-hmac-key-not-for-production",
    allowedOrigins: parseOrigins(environment["PLANTBOY_ALLOWED_ORIGINS"], defaultOrigins),
    trustedTunnelAddresses,
    activeRoomLimit: boundedInteger(environment["PLANTBOY_ACTIVE_ROOM_LIMIT"], 128, 1, 2048),
    logLevel: logLevel(environment["LOG_LEVEL"])
  };
}

export function originAllowed(origin: string | undefined, config: ServerConfig): boolean {
  return origin !== undefined && config.allowedOrigins.has(origin);
}

export function trustedTunnelAddress(remoteAddress: string | undefined, config: ServerConfig): boolean {
  return remoteAddress !== undefined && config.trustedTunnelAddresses.has(remoteAddress);
}
