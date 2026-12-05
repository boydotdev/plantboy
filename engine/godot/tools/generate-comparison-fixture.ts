/**
 * Generate PB-ENGINE-COMPARE-1 from the exact implementation baseline named by
 * ENGINE_MIGRATION_SCOPE.md. The simulation remains authoritative; only the exact L40 entity
 * array and its projection metadata use the scope-approved render-only-composition fallback.
 *
 * Use `npm run engine:fixture:generate -- <baseline-root>` with the baseline checked out at
 * abef6155... and its dependencies available. The wrapper deliberately selects that checkout's
 * tsconfig so workspace aliases cannot resolve to the implementation tree by accident.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const FIXTURE_ID = "PB-ENGINE-COMPARE-1";
const BASELINE_COMMIT = "abef6155172667ff68bc445ff1083c342749b1b5";
const REQUESTED_SEED = "engine-migration-scope-v1";
const SEED_DOMAIN = "plantboy:engine-fixture-seed:v1";
const SAMPLE_INTERVAL_MS = 50;
const WARMUP_MS = 15_000;
const MEASURED_MS = 120_000;
const SAMPLE_COUNT = (WARMUP_MS + MEASURED_MS) / SAMPLE_INTERVAL_MS;
const WORDS = [
  "acorn", "amber", "basil", "bloom", "bramble", "clover", "coral", "daisy",
  "ember", "fern", "garden", "glow", "honey", "iris", "juniper", "lilac",
  "maple", "meadow", "moss", "nectar", "orchid", "petal", "pollen", "radish",
  "reed", "rose", "saffron", "seed", "sprout", "thistle", "violet", "willow"
] as const;

type JsonRecord = Record<string, unknown>;

function sha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

function fixtureSeed(): { readonly seed: string; readonly digest: string } {
  const digest = sha256(`${SEED_DOMAIN}\0${REQUESTED_SEED}`);
  const selected: string[] = [];
  for (let index = 0; index < 5; index += 1) {
    const byte = Number.parseInt(digest.slice(index * 2, index * 2 + 2), 16);
    selected.push(WORDS[byte % WORDS.length] ?? WORDS[0]);
  }
  return { seed: selected.join(" "), digest };
}

function entity(
  id: string,
  kind: string,
  anchor: { readonly x: number; readonly y: number; readonly elevation?: number },
  frame: string,
  extras: JsonRecord = {}
): JsonRecord {
  return {
    id,
    kind,
    layer: kind === "vfx" || kind === "indicator" ? 5 : 3,
    anchor,
    frame,
    ...extras
  };
}

function actorPath(timestampMs: number, actorIndex: number, origin: { readonly x: number; readonly y: number }): { readonly x: number; readonly y: number; readonly facing: string } {
  const segmentMs = 2_000;
  const segment = Math.floor(timestampMs / segmentMs + actorIndex * 2) % 4;
  const progress = (timestampMs % segmentMs) / segmentMs;
  const radius = actorIndex === 0 ? 2.2 : 1.3;
  switch (segment) {
    case 0: return { x: origin.x - radius + progress * radius * 2, y: origin.y - radius, facing: "se" };
    case 1: return { x: origin.x + radius, y: origin.y - radius + progress * radius * 2, facing: "sw" };
    case 2: return { x: origin.x + radius - progress * radius * 2, y: origin.y + radius, facing: "nw" };
    default: return { x: origin.x - radius, y: origin.y + radius - progress * radius * 2, facing: "ne" };
  }
}

function exactInputTrace(): readonly JsonRecord[] {
  const events: JsonRecord[] = [];
  const directions = [
    { x: 0, y: -1, label: "north" },
    { x: 1, y: 0, label: "east" },
    { x: 0, y: 1, label: "south" },
    { x: -1, y: 0, label: "west" }
  ] as const;
  for (let timestampMs = 0; timestampMs < 30_000; timestampMs += 2_000) {
    const direction = directions[(timestampMs / 2_000) % directions.length] ?? directions[0];
    events.push({ timestampMs, phase: "keyboard", kind: "move", source: "keyboard", vector: { x: direction.x, y: direction.y }, label: direction.label });
  }
  for (let timestampMs = 0; timestampMs < 30_000; timestampMs += 500) {
    events.push({ timestampMs, phase: "keyboard", kind: "contextual-act", source: "keyboard", state: "pressed" });
  }
  for (const [timestampMs, zoom] of [[6_000, 2], [12_000, 3], [18_000, 4], [24_000, 2]] as const) {
    events.push({ timestampMs, phase: "keyboard", kind: "zoom", source: "keyboard", zoom });
  }
  for (let timestampMs = 30_000; timestampMs < 60_000; timestampMs += 100) {
    const point = Math.floor((timestampMs - 30_000) / 100) % 9;
    events.push({ timestampMs, phase: "pointer", kind: "target-tile", source: "pointer", starterPlotIndex: point });
  }
  for (let timestampMs = 30_000; timestampMs < 60_000; timestampMs += 500) {
    const point = Math.floor((timestampMs - 30_000) / 100) % 9;
    events.push({ timestampMs, phase: "pointer", kind: "contextual-act", source: "pointer", state: "pressed", starterPlotIndex: point });
  }
  for (let timestampMs = 35_000; timestampMs < 60_000; timestampMs += 5_000) {
    events.push({ timestampMs, phase: "pointer", kind: "zoom", source: "wheel", direction: ((timestampMs / 5_000) % 2 === 0 ? 1 : -1) });
  }
  for (let timestampMs = 60_000; timestampMs < 90_000; timestampMs += 50) {
    const angle = ((timestampMs - 60_000) / 10_000) * Math.PI * 2;
    events.push({ timestampMs, phase: "touch", kind: "move", source: "touch", vector: { x: Number(Math.cos(angle).toFixed(6)), y: Number(Math.sin(angle).toFixed(6)) } });
  }
  for (let timestampMs = 60_000; timestampMs < 90_000; timestampMs += 500) {
    events.push({ timestampMs, phase: "touch", kind: "contextual-act", source: "touch", state: "pressed" });
  }
  for (let blockStart = 60_000; blockStart < 90_000; blockStart += 10_000) {
    events.push({ timestampMs: blockStart + 2_000, phase: "touch", kind: "pinch", source: "touch", direction: 1 });
    events.push({ timestampMs: blockStart + 4_000, phase: "touch", kind: "healthy-uproot", source: "touch", state: "pressed" });
    events.push({ timestampMs: blockStart + 4_750, phase: "touch", kind: "healthy-uproot", source: "touch", state: "released" });
    events.push({ timestampMs: blockStart + 7_000, phase: "touch", kind: "emote", source: "touch", state: "pressed" });
  }
  for (let timestampMs = 90_000; timestampMs < 120_000; timestampMs += 5_000) {
    const direction = directions[((timestampMs - 90_000) / 5_000) % directions.length] ?? directions[0];
    events.push({ timestampMs, phase: "mixed", kind: "move", source: "synthetic", vector: { x: direction.x, y: direction.y }, label: direction.label });
  }
  return events.sort((left, right) => Number(left["timestampMs"]) - Number(right["timestampMs"]) || String(left["kind"]).localeCompare(String(right["kind"])));
}

function record(value: unknown): JsonRecord | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as JsonRecord : undefined;
}

function traceTarget(state: JsonRecord, event: JsonRecord, fallbackIndex: number): { readonly x: number; readonly y: number } | undefined {
  const map = record(state["map"]);
  const tiles = Array.isArray(map?.["tiles"]) ? map["tiles"].map(record).filter((tile): tile is JsonRecord => tile !== undefined) : [];
  const plots = tiles.filter((tile) => tile["kind"] === "plot");
  const requestedIndex = event["starterPlotIndex"];
  if (typeof requestedIndex === "number") {
    const tile = plots[requestedIndex % Math.max(1, plots.length)];
    if (typeof tile?.["x"] === "number" && typeof tile["y"] === "number") return { x: tile["x"], y: tile["y"] };
  }
  const players = Array.isArray(state["players"]) ? state["players"].map(record) : [];
  const player = players.find((candidate) => candidate?.["id"] === 1);
  const focus = record(player?.["contextualFocus"]);
  const focusedTarget = record(focus?.["target"]);
  if (typeof focusedTarget?.["x"] === "number" && typeof focusedTarget["y"] === "number") {
    return { x: focusedTarget["x"], y: focusedTarget["y"] };
  }
  const fallback = plots[fallbackIndex % Math.max(1, Math.min(9, plots.length))];
  return typeof fallback?.["x"] === "number" && typeof fallback["y"] === "number"
    ? { x: fallback["x"], y: fallback["y"] }
    : undefined;
}

function traceAuthorityCommand(
  state: JsonRecord,
  event: JsonRecord,
  clientSequence: number,
  quantizeMoveVector: (vector: { readonly x: number; readonly y: number }) => { readonly x: -1 | 0 | 1; readonly y: -1 | 0 | 1; readonly magnitudeBps: number }
): JsonRecord | undefined {
  const base = { commandId: `fixture-${clientSequence.toString(36)}`, playerId: 1, clientSequence };
  if (event["kind"] === "move") {
    const vector = record(event["vector"]);
    if (typeof vector?.["x"] !== "number" || typeof vector["y"] !== "number") return undefined;
    const move = quantizeMoveVector({ x: vector["x"], y: vector["y"] });
    return { ...base, kind: "move", moveX: move.x, moveY: move.y, ...(move.magnitudeBps >= 10_000 ? {} : { magnitudeBps: move.magnitudeBps }) };
  }
  if (event["kind"] !== "contextual-act" && event["kind"] !== "healthy-uproot") return undefined;
  const target = traceTarget(state, event, clientSequence);
  if (target === undefined) return undefined;
  return {
    ...base,
    kind: "contextual",
    target,
    selectedSeed: "sproutling",
    ...(event["kind"] === "healthy-uproot" ? { healthyUproot: event["state"] === "pressed" ? "start" : "cancel" } : {})
  };
}

function composeL40(readModel: JsonRecord, timestampMs: number, canonicalStaticEntities: readonly JsonRecord[]): JsonRecord {
  const staticEntities = canonicalStaticEntities;
  const ground = staticEntities.filter((entry) => entry["kind"] === "ground");
  const positions = ground.map((entry) => entry["anchor"] as { readonly x: number; readonly y: number; readonly elevation?: number });
  if (positions.length !== 140) {
    throw new Error(`PB-ENGINE-COMPARE-1 requires 140 canonical ground records; received ${positions.length}.`);
  }
  const center = positions.reduce((sum, value) => ({ x: sum.x + value.x / positions.length, y: sum.y + value.y / positions.length }), { x: 0, y: 0 });
  const dynamic: JsonRecord[] = [];
  for (let index = 0; index < 2; index += 1) {
    const path = actorPath(timestampMs, index, center);
    // Preserve the production actor-ID convention so both adapters follow the same local player.
    dynamic.push(entity(`actor-${index + 1}`, "actor", { x: path.x, y: path.y }, "char_p1_idle_se_01", {
      animation: "char_p1_walk",
      facing: path.facing,
      paletteSwap: `player${index + 1}`,
      stateToken: `walk-${Math.floor(timestampMs / 2_000)}-${path.facing}`
    }));
  }
  for (let index = 0; index < 25; index += 1) {
    const position = positions[(index * 5 + 7) % positions.length] ?? positions[0];
    const lifecycle = (Math.floor(timestampMs / 15_000) + index) % 4;
    const frame = ["plant_sproutling_s1", "plant_sproutling_s4", "plant_sproutling_wilt", "plant_sproutling_husk"][lifecycle] ?? "plant_sproutling_s1";
    dynamic.push(entity(`fixture-plant-${index + 1}`, "plant", position, frame, { stateToken: `${frame}-${Math.floor(timestampMs / 1_000)}` }));
  }
  for (let index = 0; index < 6; index += 1) {
    const position = positions[(index * 17 + 3) % positions.length] ?? positions[0];
    dynamic.push(entity(`fixture-device-${index + 1}`, "device", position, "dev_well_f1", { animation: "dev_well", stateToken: `device-${Math.floor(timestampMs / 2_000)}` }));
  }
  for (let index = 0; index < 3; index += 1) {
    const position = positions[(index * 31 + 11) % positions.length] ?? positions[0];
    dynamic.push(entity(`fixture-hazard-${index + 1}`, "hazard", position, "haz_aphid_crawl_01", { animation: "haz_aphid_crawl", stateToken: `hazard-${Math.floor(timestampMs / 1_000)}` }));
  }
  for (let index = 0; index < 2; index += 1) {
    const position = positions[(index * 43 + 19) % positions.length] ?? positions[0];
    dynamic.push(entity(`fixture-pickup-${index + 1}`, "pickup", position, "tile_uni_ice_crystal_chunk", { stateToken: "pickup" }));
  }
  const vfxPosition = positions[(Math.floor(timestampMs / 1_000) * 7 + 23) % positions.length] ?? positions[0];
  dynamic.push(entity("fixture-vfx-1", "vfx", vfxPosition, "vfx_droplet_splash_f1", { animation: "vfx_droplet_splash", stateToken: `vfx-${Math.floor(timestampMs / 600)}` }));
  const warningPosition = positions[positions.length - 13] ?? positions[0];
  dynamic.push(entity("fixture-indicator-1", "indicator", warningPosition, "ui_target_marker", { stateToken: "urgent" }));
  if (dynamic.length !== 40) {
    throw new Error(`PB-ENGINE-COMPARE-1 L40 dynamic composition drifted to ${dynamic.length}.`);
  }
  return {
    ...readModel,
    entities: [...staticEntities, ...dynamic]
  };
}

async function main(): Promise<void> {
  const sourceArgument = process.argv[2];
  if (sourceArgument === undefined) {
    throw new Error("Usage: generate-comparison-fixture.ts <baseline-source-root>");
  }
  const sourceRoot = resolve(sourceArgument);
  const workspaceRoot = resolve(dirname(new URL(import.meta.url).pathname), "../../..");
  const implementationCommit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: sourceRoot, encoding: "utf8" }).trim();
  if (implementationCommit !== BASELINE_COMMIT) {
    throw new Error(`Fixture source must be ${BASELINE_COMMIT}; received ${implementationCommit}.`);
  }
  const sourceModule = (relativePath: string) => pathToFileURL(resolve(sourceRoot, relativePath)).href;
  const authorityModule = await import(sourceModule("packages/sim/src/authority-host.ts"));
  const presentationModule = await import(sourceModule("apps/web/src/presentation-store.ts"));
  const snapshotModule = await import(sourceModule("packages/sim/src/snapshot.ts"));
  const contractsModule = await import(sourceModule("packages/contracts/src/revisions.ts"));
  const contentModule = await import(sourceModule("packages/content/src/index.ts"));
  const inputModule = await import(sourceModule("packages/ui/src/touch.ts"));
  const { seed, digest } = fixtureSeed();
  const authority = authorityModule.createRunAuthority("solo");
  let snapshot = authority.initialize({
    mode: "solo",
    seed,
    firstRun: true,
    seedCategory: "first",
    players: [{ playerId: 1 }, { playerId: 2 }]
  });
  const samples: JsonRecord[] = [];
  const authoritySamples: JsonRecord[] = [];
  const inputTrace = exactInputTrace();
  let inputCursor = 0;
  let clientSequence = 0;
  let canonicalStaticEntities: readonly JsonRecord[] | undefined;
  let staticRecordCount = -1;
  for (let index = 0; index < SAMPLE_COUNT; index += 1) {
    const timestampMs = index * SAMPLE_INTERVAL_MS;
    let submittedAtTimestamp = false;
    while (inputCursor < inputTrace.length) {
      const event = inputTrace[inputCursor];
      if (event === undefined || WARMUP_MS + Number(event["timestampMs"]) > timestampMs) break;
      const command = traceAuthorityCommand(authority.currentState() as JsonRecord, event, clientSequence + 1, inputModule.quantizeMoveVector);
      if (command !== undefined) {
        clientSequence += 1;
        authority.submit(command);
        submittedAtTimestamp = true;
      }
      inputCursor += 1;
    }
    if (submittedAtTimestamp) snapshot = authority.snapshot();
    const state = authority.currentState();
    const readModel = presentationModule.presentationFromCanonicalSnapshot(snapshot, 1, state.events) as JsonRecord;
    const sourceEntities = Array.isArray(readModel["entities"]) ? readModel["entities"] as JsonRecord[] : [];
    canonicalStaticEntities ??= sourceEntities.filter((entry) => ["ground", "plot", "structure"].includes(String(entry["kind"])));
    const composed = composeL40(readModel, timestampMs, canonicalStaticEntities);
    const serializedModel = JSON.stringify(composed);
    const entities = composed["entities"] as JsonRecord[];
    const nextStaticCount = entities.filter((entry) => !["actor", "plant", "device", "hazard", "pickup", "vfx", "indicator"].includes(String(entry["kind"]))).length;
    if (staticRecordCount === -1) staticRecordCount = nextStaticCount;
    if (nextStaticCount !== staticRecordCount) throw new Error("Static record count changed inside the fixture stream.");
    const sample = {
      sample: index,
      timestampMs,
      tick: snapshot.tick,
      gardenTick: snapshot.gardenTick,
      snapshotChecksum: snapshot.checksum,
      readModel: composed
    };
    samples.push(sample);
    authoritySamples.push({
      sample: index,
      timestampMs,
      tick: snapshot.tick,
      gardenTick: snapshot.gardenTick,
      snapshotChecksum: snapshot.checksum,
      presentationDigestSha256: sha256(serializedModel)
    });
    authority.tick(1);
    snapshot = authority.snapshot();
  }
  const checkpoint = authority.checkpoint();
  const restoreAuthority = authorityModule.createRunAuthority("solo");
  restoreAuthority.restore(checkpoint);
  const restored = snapshotModule.createCanonicalSnapshot(restoreAuthority.currentState(), snapshot.snapshotSequence);
  const restoreVerified = restored.tick === snapshot.tick && restored.checksum === snapshot.checksum && snapshotModule.verifyCanonicalSnapshot(restored);
  if (!restoreVerified) throw new Error("The final fixture checkpoint did not restore to the same tick and checksum.");
  const inputTraceBytes = Buffer.from(`${JSON.stringify({ fixtureId: FIXTURE_ID, schemaVersion: 1, durationMs: MEASURED_MS, events: inputTrace }, null, 2)}\n`);
  const stream = {
    fixtureId: FIXTURE_ID,
    schemaVersion: 1,
    tier: "L40",
    mode: "render-only-composition",
    sourceBaseline: BASELINE_COMMIT,
    authoritySeed: {
      requestedLiteral: REQUESTED_SEED,
      normalized: seed,
      derivation: `${SEED_DOMAIN} NUL literal; first five SHA-256 bytes modulo the fixed 32-word simulation list`,
      derivationSha256: digest
    },
    revisions: {
      protocol: contractsModule.CURRENT_PROTOCOL_REVISION,
      snapshotSchemaRevision: contractsModule.SNAPSHOT_SCHEMA_REVISION,
      runStateSchemaRevision: contractsModule.RUN_STATE_SCHEMA_REVISION,
      contentRevision: contentModule.CONTENT_REVISION,
      tuningRevision: contentModule.TUNING_REVISION,
      assetVersion: "1.0.0"
    },
    cadence: { sampleIntervalMs: SAMPLE_INTERVAL_MS, warmupMs: WARMUP_MS, measuredMs: MEASURED_MS, presentationDelayMs: { solo: 33, roomShaped: 100 } },
    composition: { staticRecords: staticRecordCount, dynamic: { actor: 2, plant: 25, device: 6, hazard: 3, pickup: 2, vfx: 1, indicator: 1, total: 40 } },
    inputTraceSha256: sha256(inputTraceBytes),
    finalSnapshot: { tick: snapshot.tick, gardenTick: snapshot.gardenTick, checksum: snapshot.checksum, checksumVerified: true, restoreVerified },
    samples
  };
  const streamBytes = Buffer.from(JSON.stringify(stream));
  const compressed = gzipSync(streamBytes, { level: 9, mtime: 0 });
  const fixtureDirectory = resolve(workspaceRoot, "engine/godot/fixtures/PB-ENGINE-COMPARE-1");
  mkdirSync(fixtureDirectory, { recursive: true });
  const streamPath = resolve(fixtureDirectory, "l40.presentation-stream.json.gz");
  const tracePath = resolve(fixtureDirectory, "input-trace.json");
  const authorityPath = resolve(fixtureDirectory, "authority-provenance.json");
  writeFileSync(streamPath, compressed);
  writeFileSync(tracePath, inputTraceBytes);
  const authorityBytes = Buffer.from(`${JSON.stringify({
    fixtureId: FIXTURE_ID,
    schemaVersion: 1,
    sourceBaseline: BASELINE_COMMIT,
    requestedSeed: REQUESTED_SEED,
    authoritySeed: seed,
    seedDerivationSha256: digest,
    sampleIntervalMs: SAMPLE_INTERVAL_MS,
    sampleCount: authoritySamples.length,
    initialSnapshot: authoritySamples[0],
    finalSnapshot: stream.finalSnapshot,
    samples: authoritySamples
  }, null, 2)}\n`);
  writeFileSync(authorityPath, authorityBytes);
  const manifest = {
    fixtureId: FIXTURE_ID,
    schemaVersion: 1,
    sourceBaseline: BASELINE_COMMIT,
    tier: "L40",
    mode: "render-only-composition",
    files: [
      { file: "l40.presentation-stream.json.gz", bytes: compressed.byteLength, sha256: sha256(compressed), uncompressedBytes: streamBytes.byteLength, uncompressedSha256: sha256(streamBytes) },
      { file: "input-trace.json", bytes: inputTraceBytes.byteLength, sha256: sha256(inputTraceBytes) },
      { file: "authority-provenance.json", bytes: authorityBytes.byteLength, sha256: sha256(authorityBytes) }
    ],
    cadence: stream.cadence,
    composition: stream.composition,
    finalSnapshot: stream.finalSnapshot
  };
  writeFileSync(resolve(fixtureDirectory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  process.stdout.write(`Generated ${FIXTURE_ID} L40: ${samples.length} samples, ${streamBytes.byteLength} raw bytes, ${compressed.byteLength} gzip bytes.\n`);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
