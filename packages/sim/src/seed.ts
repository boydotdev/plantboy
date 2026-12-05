import { normalizedSeed, type NormalizedSeed } from "@plantboy/contracts";
import { sha256Hex } from "@plantboy/content";

const expectedSeedWordCount = 5;

const SEED_WORDS = [
  "acorn", "amber", "basil", "bloom", "bramble", "clover", "coral", "daisy",
  "ember", "fern", "garden", "glow", "honey", "iris", "juniper", "lilac",
  "maple", "meadow", "moss", "nectar", "orchid", "petal", "pollen", "radish",
  "reed", "rose", "saffron", "seed", "sprout", "thistle", "violet", "willow"
] as const;

export const FIRST_RUN_SEED: NormalizedSeed = normalizedSeed("sprout meadow clover petal willow");

/** Converts an entered share seed to the canonical five-word simulation representation. */
export function normalizeRunSeed(rawSeed: string): NormalizedSeed {
  const words = rawSeed
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word.length > 0);

  if (words.length !== expectedSeedWordCount || words.some((word) => !/^[a-z]+$/u.test(word))) {
    throw new TypeError("Run seeds must contain exactly five ASCII words");
  }

  return normalizedSeed(words.join(" "));
}

/** A daily seed derives only from an explicitly supplied UTC calendar day; the kernel never reads a clock. */
export function dailySeedForUtcDate(utcDay: string): NormalizedSeed {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(utcDay)) {
    throw new TypeError("Daily seeds require a canonical UTC YYYY-MM-DD date");
  }
  const digest = sha256Hex(`plantboy:daily:v1\0${utcDay}`);
  const words: string[] = [];
  for (let index = 0; index < expectedSeedWordCount; index += 1) {
    const byte = Number.parseInt(digest.slice(index * 2, index * 2 + 2), 16);
    words.push(SEED_WORDS[byte % SEED_WORDS.length] ?? SEED_WORDS[0]);
  }
  return normalizedSeed(words.join(" "));
}

/** Shared runs use the same normalized five-word representation as solo/daily authorities. */
export function normalizeSharedSeed(rawSeed: string): NormalizedSeed {
  return normalizeRunSeed(rawSeed);
}

/**
 * A tiny deterministic hash for the foundation state identity only. The full map and
 * named xoshiro streams are owned by the simulation lane.
 */
export function hashNormalizedSeed(seed: NormalizedSeed): number {
  let hash = 0x811c9dc5;

  for (const character of seed) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193);
  }

  return hash >>> 0;
}
