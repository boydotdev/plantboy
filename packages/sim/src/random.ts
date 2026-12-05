import { sha256Hex } from "@plantboy/content";
import type { NormalizedSeed } from "@plantboy/contracts";

export interface RandomStreamState {
  readonly label: string;
  s0: number;
  s1: number;
  s2: number;
  s3: number;
  draws: number;
}

export const REQUIRED_STREAM_LABELS = [
  "map.shape",
  "map.biomes",
  "map.expansions",
  "map.resources",
  "hazards.schedule",
  "hazards.targets",
  "ambient.weeds",
  "ambient.pests",
  "drops.amber",
  "plants.spread",
  "rot.spread"
] as const;

function rotateLeft(value: number, bits: number): number {
  return ((value << bits) | (value >>> (32 - bits))) >>> 0;
}

function wordFromHex(hex: string, offset: number): number {
  const part = hex.slice(offset, offset + 8);
  if (!/^[0-9a-f]{8}$/u.test(part)) {
    throw new TypeError("SHA-256 stream derivation returned an invalid word");
  }
  return Number.parseInt(part, 16) >>> 0;
}

/** Derives an independent xoshiro128** state from the canonical seed and immutable stream label. */
export function deriveRandomStream(seed: NormalizedSeed, label: string): RandomStreamState {
  if (!/^[a-z0-9.]+(?:\.[a-z0-9]+)*$/u.test(label)) {
    throw new TypeError("Random stream labels must be stable lowercase dot tokens");
  }
  const digest = sha256Hex(`plantboy:v1\0${seed}\0${label}`);
  let s0 = wordFromHex(digest, 0);
  let s1 = wordFromHex(digest, 8);
  let s2 = wordFromHex(digest, 16);
  let s3 = wordFromHex(digest, 24);
  if ((s0 | s1 | s2 | s3) === 0) {
    s0 = 0x6d2b79f5;
    s1 = 0x1b873593;
    s2 = 0x85ebca6b;
    s3 = 0xc2b2ae35;
  }
  return { label, s0, s1, s2, s3, draws: 0 };
}

export function createRequiredStreams(seed: NormalizedSeed, playerStreamIds: readonly string[]): RandomStreamState[] {
  const labels = [...REQUIRED_STREAM_LABELS, ...playerStreamIds.map((id) => `draft.${id}`)].sort();
  return labels.map((label) => deriveRandomStream(seed, label));
}

/** Explicit xoshiro128** 1.1 transition using only unsigned 32-bit operations. */
export function nextU32(stream: RandomStreamState): number {
  const result = Math.imul(rotateLeft(Math.imul(stream.s1, 5) >>> 0, 7), 9) >>> 0;
  const temporary = (stream.s1 << 9) >>> 0;

  stream.s2 = (stream.s2 ^ stream.s0) >>> 0;
  stream.s3 = (stream.s3 ^ stream.s1) >>> 0;
  stream.s1 = (stream.s1 ^ stream.s2) >>> 0;
  stream.s0 = (stream.s0 ^ stream.s3) >>> 0;
  stream.s2 = (stream.s2 ^ temporary) >>> 0;
  stream.s3 = rotateLeft(stream.s3, 11);
  stream.draws += 1;
  return result;
}

/** Uniform bounded draw with rejection, so content additions cannot introduce modulo bias. */
export function drawInteger(stream: RandomStreamState, maximumExclusive: number): number {
  if (!Number.isSafeInteger(maximumExclusive) || maximumExclusive <= 0 || maximumExclusive > 0x1_0000_0000) {
    throw new RangeError("Random draw maximum must fit the unsigned 32-bit domain");
  }
  const domain = 0x1_0000_0000;
  const acceptance = Math.floor(domain / maximumExclusive) * maximumExclusive;
  let value = nextU32(stream);
  while (value >= acceptance) {
    value = nextU32(stream);
  }
  return value % maximumExclusive;
}

export function drawChanceBps(stream: RandomStreamState, chanceBps: number): boolean {
  if (!Number.isSafeInteger(chanceBps) || chanceBps < 0 || chanceBps > 10_000) {
    throw new RangeError("Chance must be an integer number of basis points");
  }
  return drawInteger(stream, 10_000) < chanceBps;
}

export function randomStreamByLabel(streams: readonly RandomStreamState[], label: string): RandomStreamState {
  const stream = streams.find((candidate) => candidate.label === label);
  if (stream === undefined) {
    throw new RangeError(`Missing required random stream ${label}`);
  }
  return stream;
}
