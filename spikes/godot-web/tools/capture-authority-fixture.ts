/**
 * Capture a compact 20 Hz authority provenance stream from a supplied Plantboy checkout.
 *
 * Run this from a checkout at the scope's implementation baseline so Godot never recreates the
 * deterministic state itself. tsx needs that checkout's path aliases:
 *   node ./node_modules/tsx/dist/cli.mjs --tsconfig ./tsconfig.base.json \
 *     /path/to/spikes/godot-web/tools/capture-authority-fixture.ts <source-root> <output>
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

async function main(): Promise<void> {
const [sourceArgument, outputArgument, authoritySeedArgument] = process.argv.slice(2);
if (sourceArgument === undefined || outputArgument === undefined) {
  throw new Error("Usage: capture-authority-fixture.ts <Plantboy-source-root> <output-json>");
}

const sourceRoot = resolve(sourceArgument);
const outputPath = resolve(outputArgument);
const sourceModule = (relativePath: string) => pathToFileURL(resolve(sourceRoot, relativePath)).href;
const authorityModule = await import(sourceModule("packages/sim/src/authority-host.ts"));
const presentationModule = await import(sourceModule("apps/web/src/presentation-store.ts"));
const snapshotModule = await import(sourceModule("packages/sim/src/snapshot.ts"));
const contractsModule = await import(sourceModule("packages/contracts/src/revisions.ts"));
const contentModule = await import(sourceModule("packages/content/src/index.ts"));

const implementationCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: sourceRoot,
  encoding: "utf8"
}).trim();
const sourceDirty = execFileSync("git", ["status", "--porcelain"], {
  cwd: sourceRoot,
  encoding: "utf8"
}).trim().length > 0;
const requestedSeed = "engine-migration-scope-v1";
const authoritySeed = authoritySeedArgument ?? requestedSeed;
const authority = authorityModule.createRunAuthority("solo");
let snapshot: Record<string, unknown>;
try {
  snapshot = authority.initialize({ mode: "solo", seed: authoritySeed });
} catch (error) {
  const blockedReport = {
    fixture: "PB-ENGINE-COMPARE-1-authority-capture",
    schemaVersion: 1,
    status: "blocked-by-authority-seed-validation",
    source: {
      implementationCommit,
      dirty: sourceDirty,
      requestedSeed,
      attemptedAuthoritySeed: authoritySeed,
      authority: "@plantboy/sim FixedStepAuthorityHost (solo)",
      acceptedSeedFormat: "exactly five lowercase ASCII words"
    },
    error: error instanceof Error ? error.message : String(error),
    nextStep: "Choose and record a canonical normalization from the required literal seed to the authority's five-word seed format; do not substitute one implicitly."
  };
  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(blockedReport, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(blockedReport, null, 2)}\n`);
  return;
}
const samples: Array<Record<string, unknown>> = [];

for (let index = 0; index < 40; index += 1) {
  const state = authority.currentState();
  const readModel = presentationModule.presentationFromCanonicalSnapshot(snapshot, 1, state.events);
  const readModelJson = JSON.stringify(readModel);
  samples.push({
    sample: index,
    timestampMs: index * 50,
    tick: snapshot.tick,
    gardenTick: snapshot.gardenTick,
    snapshotChecksum: snapshot.checksum,
    presentationEntityCount: readModel.entities.length,
    presentationDigestSha256: createHash("sha256").update(readModelJson).digest("hex")
  });
  authority.tick(1);
  snapshot = authority.snapshot();
}

const finalSnapshotValid = snapshotModule.verifyCanonicalSnapshot(snapshot);
const report = {
  fixture: "PB-ENGINE-COMPARE-1-authority-capture",
  schemaVersion: 1,
  source: {
    implementationCommit,
    dirty: sourceDirty,
    requestedSeed,
    authoritySeed,
    authority: "@plantboy/sim FixedStepAuthorityHost (solo)",
    protocolRevision: contractsModule.CURRENT_PROTOCOL_REVISION,
    snapshotSchemaRevision: contractsModule.SNAPSHOT_SCHEMA_REVISION,
    runStateSchemaRevision: contractsModule.RUN_STATE_SCHEMA_REVISION,
    contentRevision: contentModule.CONTENT_REVISION,
    tuningRevision: contentModule.TUNING_REVISION
  },
  cadence: {
    sampleIntervalMs: 50,
    sampleCount: samples.length,
    durationMs: samples.length * 50,
    presentationDelayMs: { solo: 33, roomShaped: 100 }
  },
  initialSnapshot: {
    tick: samples[0]?.tick,
    checksum: samples[0]?.snapshotChecksum
  },
  finalSnapshot: {
    tick: snapshot.tick,
    checksum: snapshot.checksum,
    checksumVerified: finalSnapshotValid
  },
  samples
};

mkdirSync(dirname(outputPath), { recursive: true });
writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
