export interface PrivateLogSink {
  info(fields: Readonly<Record<string, unknown>>): void;
  warn(fields: Readonly<Record<string, unknown>>): void;
  error(fields: Readonly<Record<string, unknown>>): void;
}

/** Callers pass only pre-hashed identifiers and numeric operational fields to this sink. */
export class PrivateLogger {
  readonly #sink: PrivateLogSink;
  readonly #base: Readonly<Record<string, unknown>>;

  constructor(sink: PrivateLogSink, base: Readonly<Record<string, unknown>>) {
    this.#sink = sink;
    this.#base = base;
  }

  info(event: string, fields: Readonly<Record<string, unknown>> = {}): void {
    this.#sink.info({ ...this.#base, event, ...fields });
  }

  warn(event: string, fields: Readonly<Record<string, unknown>> = {}): void {
    this.#sink.warn({ ...this.#base, event, ...fields });
  }

  error(event: string, fields: Readonly<Record<string, unknown>> = {}): void {
    this.#sink.error({ ...this.#base, event, ...fields });
  }
}

interface Observation {
  count: number;
  total: number;
  max: number;
}

export class OperationalCounters {
  #counts = new Map<string, number>();
  #observations = new Map<string, Observation>();

  increment(name: string, amount = 1): void {
    this.#counts.set(name, (this.#counts.get(name) ?? 0) + amount);
  }

  observe(name: string, value: number): void {
    if (!Number.isFinite(value) || value < 0) {
      return;
    }
    const current = this.#observations.get(name) ?? { count: 0, total: 0, max: 0 };
    current.count += 1;
    current.total += value;
    current.max = Math.max(current.max, value);
    this.#observations.set(name, current);
  }

  count(name: string): number {
    return this.#counts.get(name) ?? 0;
  }

  snapshot(): Readonly<Record<string, number>> {
    const values: Record<string, number> = {};
    for (const [name, value] of this.#counts) {
      values[`count.${name}`] = value;
    }
    for (const [name, observation] of this.#observations) {
      values[`avg.${name}`] = observation.count === 0 ? 0 : observation.total / observation.count;
      values[`max.${name}`] = observation.max;
    }
    return values;
  }
}
