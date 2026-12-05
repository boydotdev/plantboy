#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";

const fixtureDirectory = resolve("engine/godot/fixtures/PB-ENGINE-COMPARE-1");
const baseline = "abef6155172667ff68bc445ff1083c342749b1b5";
const expectedManifestSha256 = "2722f6a87c48057cdaf6ad8689d30c60dd009be6fc5a74add2e5af72d4c9e7d6";
const expectedFiles = ["authority-provenance.json", "input-trace.json", "l40.presentation-stream.json.gz", "manifest.json"];
const expectedDynamic = { actor: 2, plant: 25, device: 6, hazard: 3, pickup: 2, vfx: 1, indicator: 1 };
const expectedPresentationEventCount = 246;
const expectedLastPresentationEventSequence = 865;

function digest(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function object(value, label) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value;
}

function array(value, label) {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  return value;
}

const names = (await readdir(fixtureDirectory)).sort();
if (JSON.stringify(names) !== JSON.stringify(expectedFiles)) {
  throw new Error(`Fixture directory drifted: ${names.join(", ")}.`);
}

const manifestBytes = await readFile(resolve(fixtureDirectory, "manifest.json"));
if (digest(manifestBytes) !== expectedManifestSha256) throw new Error("Fixture manifest drifted from PB-ENGINE-REPAIR-1.");
const manifest = object(JSON.parse(manifestBytes.toString("utf8")), "Fixture manifest");
if (manifest.fixtureId !== "PB-ENGINE-COMPARE-1" || manifest.schemaVersion !== 1 || manifest.sourceBaseline !== baseline || manifest.tier !== "L40" || manifest.mode !== "render-only-composition") {
  throw new Error("Fixture manifest identity is incompatible.");
}
const records = array(manifest.files, "Fixture files");
for (const recordValue of records) {
  const record = object(recordValue, "Fixture file record");
  if (typeof record.file !== "string" || !expectedFiles.includes(record.file) || record.file === "manifest.json") {
    throw new Error("Fixture manifest contains an unexpected file record.");
  }
  const bytes = await readFile(resolve(fixtureDirectory, record.file));
  if (bytes.byteLength !== record.bytes || digest(bytes) !== record.sha256) {
    throw new Error(`Fixture hash or byte count drifted for ${record.file}.`);
  }
}

const compressed = await readFile(resolve(fixtureDirectory, "l40.presentation-stream.json.gz"));
const streamBytes = gunzipSync(compressed);
if (streamBytes.byteLength > 256 * 1024 * 1024) throw new Error("Fixture stream exceeded its decompressed cap.");
const streamRecord = object(records.find((record) => object(record, "Fixture file record").file === "l40.presentation-stream.json.gz"), "Presentation stream record");
if (streamRecord.uncompressedBytes !== streamBytes.byteLength || streamRecord.uncompressedSha256 !== digest(streamBytes)) {
  throw new Error("Fixture stream decompressed hash or byte count drifted.");
}
const stream = object(JSON.parse(streamBytes.toString("utf8")), "Presentation stream");
if (stream.fixtureId !== "PB-ENGINE-COMPARE-1" || stream.schemaVersion !== 1 || stream.sourceBaseline !== baseline || stream.tier !== "L40") {
  throw new Error("Presentation stream identity is incompatible.");
}
const cadence = object(stream.cadence, "Fixture cadence");
if (cadence.sampleIntervalMs !== 50 || cadence.warmupMs !== 15_000 || cadence.measuredMs !== 120_000) {
  throw new Error("Fixture cadence drifted from ENGINE_MIGRATION_SCOPE.md.");
}
const samples = array(stream.samples, "Presentation samples");
if (samples.length !== 2_700) throw new Error(`Fixture requires 2,700 20 Hz samples; received ${samples.length}.`);
const staticCount = object(stream.composition, "Fixture composition").staticRecords;
const presentationEvents = new Map();
for (let index = 0; index < samples.length; index += 1) {
  const sample = object(samples[index], `Sample ${index}`);
  if (sample.sample !== index || sample.timestampMs !== index * 50 || sample.tick !== index || typeof sample.snapshotChecksum !== "string" || !/^[0-9a-f]{64}$/u.test(sample.snapshotChecksum)) {
    throw new Error(`Fixture sample ${index} cadence or authority provenance is invalid.`);
  }
  const model = object(sample.readModel, `Sample ${index} read model`);
  let previousEventSequence = -1;
  for (const eventValue of array(model.recentEvents ?? [], `Sample ${index} recent events`)) {
    const event = object(eventValue, `Sample ${index} presentation event`);
    if (!Number.isSafeInteger(event.sequence) || event.sequence <= previousEventSequence || !Number.isSafeInteger(event.tick) || typeof event.kind !== "string") {
      throw new Error(`Sample ${index} presentation events are malformed or unordered.`);
    }
    previousEventSequence = event.sequence;
    const encoded = JSON.stringify(eventValue);
    const previous = presentationEvents.get(event.sequence);
    if (previous !== undefined && previous !== encoded) {
      throw new Error(`Presentation event ${event.sequence} changed across fixture samples.`);
    }
    presentationEvents.set(event.sequence, encoded);
  }
  const entities = array(model.entities, `Sample ${index} entities`);
  const counts = new Map();
  for (const entityValue of entities) {
    const entity = object(entityValue, `Sample ${index} entity`);
    const kind = String(entity.kind);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  if ((counts.get("ground") ?? 0) !== 140) throw new Error(`Sample ${index} lost the canonical 140-tile island.`);
  if (!entities.some((entity) => object(entity, `Sample ${index} entity`).id === `actor-${String(model.localPlayerId)}`)) {
    throw new Error(`Sample ${index} lost the production local-actor ID required for camera follow.`);
  }
  for (const [kind, count] of Object.entries(expectedDynamic)) {
    if ((counts.get(kind) ?? 0) !== count) throw new Error(`Sample ${index} ${kind} count drifted.`);
  }
  const dynamicCount = Object.keys(expectedDynamic).reduce((sum, kind) => sum + (counts.get(kind) ?? 0), 0);
  if (dynamicCount !== 40 || entities.length - dynamicCount !== staticCount) {
    throw new Error(`Sample ${index} static/dynamic composition drifted.`);
  }
}
const orderedPresentationSequences = [...presentationEvents.keys()].sort((left, right) => left - right);
if (
  presentationEvents.size !== expectedPresentationEventCount ||
  orderedPresentationSequences[0] !== 1 ||
  orderedPresentationSequences.at(-1) !== expectedLastPresentationEventSequence
) {
  throw new Error(`Fixture ordered presentation events drifted (${presentationEvents.size}, ${String(orderedPresentationSequences[0])}-${String(orderedPresentationSequences.at(-1))}).`);
}

const traceBytes = await readFile(resolve(fixtureDirectory, "input-trace.json"));
if (digest(traceBytes) !== stream.inputTraceSha256) throw new Error("Input trace hash drifted from the presentation stream header.");
const trace = object(JSON.parse(traceBytes.toString("utf8")), "Input trace");
if (trace.fixtureId !== "PB-ENGINE-COMPARE-1" || trace.durationMs !== 120_000) throw new Error("Input trace identity or duration is invalid.");
const traceEvents = array(trace.events, "Input events");
if (traceEvents.length !== 1_122) throw new Error(`Input trace event count drifted to ${traceEvents.length}.`);
let previousTimestamp = -1;
for (const eventValue of traceEvents) {
  const event = object(eventValue, "Input event");
  if (!Number.isSafeInteger(event.timestampMs) || event.timestampMs < previousTimestamp || event.timestampMs < 0 || event.timestampMs >= 120_000) {
    throw new Error("Input trace timestamps are invalid or out of order.");
  }
  previousTimestamp = event.timestampMs;
}

const provenance = object(JSON.parse((await readFile(resolve(fixtureDirectory, "authority-provenance.json"))).toString("utf8")), "Authority provenance");
if (provenance.sourceBaseline !== baseline || provenance.sampleCount !== 2_700 || array(provenance.samples, "Authority samples").length !== 2_700) {
  throw new Error("Authority provenance is incomplete.");
}
const finalSnapshot = object(provenance.finalSnapshot, "Final snapshot");
if (finalSnapshot.checksumVerified !== true || finalSnapshot.restoreVerified !== true) {
  throw new Error("Fixture final snapshot was not checksum-and-restore verified.");
}

process.stdout.write(`PB-ENGINE-COMPARE-1 valid: ${samples.length} samples, ${staticCount} static records, 40 dynamic records, ${presentationEvents.size} ordered presentation events.\n`);
