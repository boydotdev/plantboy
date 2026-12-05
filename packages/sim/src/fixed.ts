import { CONTENT_TUNING } from "@plantboy/content";

export const FIXED_TILE = CONTENT_TUNING.fixedPointPerTile;
export const BASIS_POINTS = 10_000;

export interface Ratio {
  readonly numerator: bigint;
  readonly denominator: bigint;
}

export const ONE: Ratio = { numerator: 1n, denominator: 1n };

export function ratio(numerator: bigint | number, denominator: bigint | number): Ratio {
  const normalizedNumerator = BigInt(numerator);
  const normalizedDenominator = BigInt(denominator);
  if (normalizedDenominator <= 0n) {
    throw new RangeError("A deterministic ratio must have a positive denominator");
  }
  if (normalizedNumerator < 0n) {
    throw new RangeError("A deterministic ratio cannot be negative");
  }
  return { numerator: normalizedNumerator, denominator: normalizedDenominator };
}

export function multiplyRatios(ratios: readonly Ratio[]): Ratio {
  let numerator = 1n;
  let denominator = 1n;
  for (const value of ratios) {
    numerator *= value.numerator;
    denominator *= value.denominator;
  }
  return { numerator, denominator };
}

/** The one economic rounding rule: ties are rounded upward, once at the bank boundary. */
export function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new RangeError("Round-half-up requires a positive denominator");
  }
  if (numerator < 0n) {
    throw new RangeError("Run economy never rounds a negative value");
  }
  return (numerator * 2n + denominator) / (denominator * 2n);
}

export function applyRatioHalfUp(value: bigint, valueRatio: Ratio): bigint {
  return roundHalfUp(value * valueRatio.numerator, valueRatio.denominator);
}

export function powBigInt(base: bigint, exponent: number): bigint {
  if (!Number.isSafeInteger(exponent) || exponent < 0) {
    throw new RangeError("Bigint exponent must be a non-negative safe integer");
  }
  let result = 1n;
  let multiplier = base;
  let remaining = exponent;
  while (remaining > 0) {
    if ((remaining & 1) === 1) {
      result *= multiplier;
    }
    multiplier *= multiplier;
    remaining >>>= 1;
  }
  return result;
}

export function clampInteger(value: number, minimum: number, maximum: number): number {
  if (!Number.isSafeInteger(value) || !Number.isSafeInteger(minimum) || !Number.isSafeInteger(maximum)) {
    throw new TypeError("Deterministic integer clamp requires safe integers");
  }
  return Math.min(maximum, Math.max(minimum, value));
}

export function tileKey(x: number, y: number): string {
  return `${x},${y}`;
}

export function chebyshevDistance(leftX: number, leftY: number, rightX: number, rightY: number): number {
  return Math.max(Math.abs(leftX - rightX), Math.abs(leftY - rightY));
}

export function manhattanDistance(leftX: number, leftY: number, rightX: number, rightY: number): number {
  return Math.abs(leftX - rightX) + Math.abs(leftY - rightY);
}

export function fixedToTile(value: number): number {
  return Math.floor(value / FIXED_TILE);
}

export function fixedTileCenter(tile: number): number {
  return tile * FIXED_TILE + Math.floor(FIXED_TILE / 2);
}
