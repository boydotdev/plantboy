import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  ASSET_MANIFEST_SCHEMA_REVISION,
  PROTOCOL_MAJOR,
  PROTOCOL_MINOR,
  RUN_STATE_SCHEMA_REVISION,
  SNAPSHOT_SCHEMA_REVISION
} from "@plantboy/contracts";
import { CONTENT_REVISION, TUNING_REVISION } from "@plantboy/content";
import {
  MESSAGEPACK_SCHEMA_REVISION,
  PERSISTENCE_BLOB_SCHEMA_REVISION
} from "@plantboy/protocol";
import { SQLITE_PERSISTENCE_SCHEMA_REVISION } from "@plantboy/persistence/sqlite";

export interface VersionMetadata {
  readonly commit: string;
  readonly protocolMajor: typeof PROTOCOL_MAJOR;
  readonly protocolMinor: typeof PROTOCOL_MINOR;
  readonly messagepackSchemaRevision: typeof MESSAGEPACK_SCHEMA_REVISION;
  readonly snapshotSchemaRevision: typeof SNAPSHOT_SCHEMA_REVISION;
  readonly runStateSchemaRevision: typeof RUN_STATE_SCHEMA_REVISION;
  readonly persistenceSchemaRevision: typeof SQLITE_PERSISTENCE_SCHEMA_REVISION;
  readonly persistenceBlobSchemaRevision: typeof PERSISTENCE_BLOB_SCHEMA_REVISION;
  readonly contentRevision: string;
  readonly tuningRevision: string;
  readonly assetManifestSchemaRevision: typeof ASSET_MANIFEST_SCHEMA_REVISION;
  readonly assetVersion: string;
}

function deployedCommit(): string {
  const production = process.env["NODE_ENV"] === "production";
  try {
    const value = readFileSync(resolve(process.cwd(), ".plantboy-deploy-commit"), "utf8").trim();
    if (/^[0-9a-f]{40}$/u.test(value)) {
      return value;
    }
  } catch {
    // The explicit error below is the production contract; development remains convenient.
  }
  if (production) {
    throw new Error("Plantboy production requires a full 40-character .plantboy-deploy-commit");
  }
  try {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: process.cwd(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (/^[0-9a-f]{40}$/u.test(commit)) {
      return commit;
    }
  } catch {
    // Source-only development without a Git checkout remains explicitly marked development.
  }
  return "development";
}

function runtimeManifestPaths(): readonly string[] {
  return [
    fileURLToPath(new URL("../../web/dist/assets/runtime-manifest.json", import.meta.url)),
    resolve(process.cwd(), "apps/web/dist/assets/runtime-manifest.json"),
    resolve(process.cwd(), "public/assets/runtime-manifest.json")
  ];
}

/**
 * Version agreement is fail-closed. The static bundle, WebSocket hello, and /version.json all
 * derive their asset revision from the same immutable runtime manifest rather than a hand-kept
 * server constant.
 */
function runtimeAssetVersion(): string {
  for (const path of runtimeManifestPaths()) {
    if (!existsSync(path)) {
      continue;
    }
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
      const assetVersion = parsed["assetVersion"];
      if (
        parsed["schemaRevision"] === ASSET_MANIFEST_SCHEMA_REVISION &&
        typeof assetVersion === "string" &&
        /^[a-z0-9][a-z0-9._-]{0,127}$/iu.test(assetVersion)
      ) {
        return assetVersion;
      }
    } catch {
      // Try the next known build/source location, then fail closed below.
    }
  }
  throw new Error("Plantboy cannot start without a valid immutable runtime asset manifest");
}

export function versionMetadata(): VersionMetadata {
  return {
    commit: deployedCommit(),
    protocolMajor: PROTOCOL_MAJOR,
    protocolMinor: PROTOCOL_MINOR,
    messagepackSchemaRevision: MESSAGEPACK_SCHEMA_REVISION,
    snapshotSchemaRevision: SNAPSHOT_SCHEMA_REVISION,
    runStateSchemaRevision: RUN_STATE_SCHEMA_REVISION,
    persistenceSchemaRevision: SQLITE_PERSISTENCE_SCHEMA_REVISION,
    persistenceBlobSchemaRevision: PERSISTENCE_BLOB_SCHEMA_REVISION,
    contentRevision: CONTENT_REVISION,
    tuningRevision: TUNING_REVISION,
    assetManifestSchemaRevision: ASSET_MANIFEST_SCHEMA_REVISION,
    assetVersion: runtimeAssetVersion()
  };
}
