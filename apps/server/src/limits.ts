export interface RateLimitDecision {
  readonly allowed: boolean;
  readonly retryAfterMs: number;
}

interface WindowState {
  readonly timestamps: number[];
  lastSeenAt: number;
}

/** A bounded in-memory sliding-window limiter keyed only by privacy-safe hashes. */
export class SlidingWindowLimiter {
  #windows = new Map<string, WindowState>();

  consume(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitDecision {
    const state = this.#windows.get(key) ?? { timestamps: [], lastSeenAt: now };
    const cutoff = now - windowMs;
    while (state.timestamps.length > 0 && (state.timestamps[0] ?? now) <= cutoff) {
      state.timestamps.shift();
    }
    state.lastSeenAt = now;
    if (state.timestamps.length >= limit) {
      this.#windows.set(key, state);
      return {
        allowed: false,
        retryAfterMs: Math.max(1, (state.timestamps[0] ?? now) + windowMs - now)
      };
    }
    state.timestamps.push(now);
    this.#windows.set(key, state);
    if (this.#windows.size > 4096) {
      this.prune(now, Math.max(windowMs, 60_000));
    }
    return { allowed: true, retryAfterMs: 0 };
  }

  prune(now = Date.now(), maximumIdleMs = 60 * 60 * 1000): void {
    for (const [key, state] of this.#windows) {
      if (now - state.lastSeenAt > maximumIdleMs) {
        this.#windows.delete(key);
      }
    }
  }
}
