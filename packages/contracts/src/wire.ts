export type BigIntWire = string & {
  readonly __bigIntWireBrand: unique symbol;
};

const canonicalBigIntPattern = /^(?:0|[1-9][0-9]*)$/u;

export function isBigIntWire(value: unknown): value is BigIntWire {
  return typeof value === "string" && canonicalBigIntPattern.test(value);
}

export function toBigIntWire(value: bigint): BigIntWire {
  if (value < 0n) {
    throw new RangeError("BigInt wire values must be non-negative");
  }
  return value.toString(10) as BigIntWire;
}

export function fromBigIntWire(value: BigIntWire): bigint {
  if (!isBigIntWire(value)) {
    throw new TypeError("BigInt wire value must be canonical base-10 digits");
  }
  return BigInt(value);
}
