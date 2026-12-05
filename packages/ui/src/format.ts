import { isBigIntWire, type BigIntWire } from "@plantboy/contracts";

const THOUSAND = 1000n;
const GROUP_SUFFIXES = ["", "k", "m", "b", "t"] as const;

function parseValue(value: bigint | string | BigIntWire): bigint {
  if (typeof value === "bigint") {
    return value;
  }
  if (!isBigIntWire(value)) {
    throw new TypeError("Expected a canonical non-negative bigint wire value");
  }
  return BigInt(value);
}

function alphabeticSuffix(group: number): string {
  let index = group - 5;
  let suffix = "";
  do {
    suffix = String.fromCharCode(97 + (index % 26)) + suffix;
    index = Math.floor(index / 26) - 1;
  } while (index >= 0);
  return suffix;
}

function suffixForGroup(group: number): string {
  return group < GROUP_SUFFIXES.length
    ? GROUP_SUFFIXES[group] ?? ""
    : alphabeticSuffix(group);
}

function trimDecimal(value: string): string {
  if (!value.includes(".")) {
    return value;
  }
  return value.replace(/0+$/u, "").replace(/\.$/u, "");
}

function roundedSignificant(value: bigint, divisor: bigint): string {
  const whole = value / divisor;
  if (whole >= 100n) {
    return ((value + divisor / 2n) / divisor).toString(10);
  }
  if (whole >= 10n) {
    const tenths = (value * 10n + divisor / 2n) / divisor;
    return trimDecimal(`${tenths / 10n}.${tenths % 10n}`);
  }
  const hundredths = (value * 100n + divisor / 2n) / divisor;
  return trimDecimal(`${hundredths / 100n}.${hundredths % 100n}`.replace(/\.(\d)$/u, ".0$1"));
}

function formatPositive(value: bigint): string {
  if (value < 10_000n) {
    return value.toString(10);
  }
  let group = 0;
  let divisor = 1n;
  while (value >= divisor * THOUSAND) {
    divisor *= THOUSAND;
    group += 1;
  }
  let scaled = roundedSignificant(value, divisor);
  if (scaled === "1000") {
    group += 1;
    divisor *= THOUSAND;
    scaled = roundedSignificant(value, divisor);
  }
  return `${scaled}${suffixForGroup(group)}`;
}

/**
 * Formats economy values without converting through Number. Raw values stay ungrouped through
 * 9,999; k/m/b/t use three significant digits; 1e15 and above use alphabetic suffixes.
 */
export function formatBigInt(value: bigint | string | BigIntWire): string {
  const parsed = parseValue(value);
  if (parsed < 0n) {
    return `-${formatPositive(-parsed)}`;
  }
  return formatPositive(parsed);
}

export function formatBigIntRate(value: bigint | string | BigIntWire): string {
  return `${formatBigInt(value)}/s`;
}

/** Rolling authoritative harvest context for hover/long-press economy feedback. */
export class HarvestRateWindow {
  readonly #windowMs: number;
  #samples: Array<{ atMs: number; amount: bigint }> = [];

  constructor(windowMs = 10_000) {
    this.#windowMs = Math.max(1000, windowMs);
  }

  record(amount: bigint | string | BigIntWire, atMs = Date.now()): void {
    const parsed = parseValue(amount);
    this.#samples.push({ atMs, amount: parsed });
    this.prune(atMs);
  }

  ratePerSecond(atMs = Date.now()): bigint {
    this.prune(atMs);
    const total = this.#samples.reduce((sum, sample) => sum + sample.amount, 0n);
    return (total * 1000n + BigInt(this.#windowMs / 2)) / BigInt(this.#windowMs);
  }

  format(atMs = Date.now()): string {
    return formatBigIntRate(this.ratePerSecond(atMs));
  }

  clear(): void {
    this.#samples = [];
  }

  private prune(atMs: number): void {
    const cutoff = atMs - this.#windowMs;
    this.#samples = this.#samples.filter((sample) => sample.atMs >= cutoff);
  }
}

export function formatQuota(harvested: bigint | string | BigIntWire, quota: bigint | string | BigIntWire): string {
  return `${formatBigInt(harvested)} / ${formatBigInt(quota)}`;
}

export function formatVitality(vitalityMilli: number): string {
  if (!Number.isSafeInteger(vitalityMilli)) {
    throw new TypeError("Vitality must be a safe integer in milli-Vitality");
  }
  const sign = vitalityMilli < 0 ? "-" : "";
  const magnitude = Math.abs(vitalityMilli);
  const whole = Math.floor(magnitude / 1000);
  const fractional = magnitude % 1000;
  const fractionalText = fractional.toString(10).padStart(3, "0").replace(/0+$/u, "");
  return `${sign}${whole}${fractionalText.length === 0 ? "" : `.${fractionalText}`}`;
}

export function parseBigIntWireInput(value: string): BigIntWire | undefined {
  return isBigIntWire(value) ? value : undefined;
}
