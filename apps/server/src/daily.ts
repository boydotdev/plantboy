import { dailySeedForUtcDate } from "@plantboy/sim";

export interface DailySeedDescriptor {
  readonly date: string;
  readonly seed: string;
  readonly category: "daily";
  readonly contentRevision: string;
  readonly tuningRevision: string;
}

function utcDate(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** Server room creation uses this exact UTC seed, never a creator-supplied daily string. */
export function currentDailySeed(now = new Date()): string {
  return dailySeedForUtcDate(utcDate(now));
}

/** The public descriptor and the simulation share one canonical five-word daily seed algorithm. */
export function createDailySeedDescriptor(
  contentRevision: string,
  tuningRevision: string,
  now = new Date()
): DailySeedDescriptor {
  const date = utcDate(now);
  const seed = currentDailySeed(now);
  return { date, seed, category: "daily", contentRevision, tuningRevision };
}
