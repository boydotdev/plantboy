import type { TileCoordinate } from "@plantboy/contracts";
import type { InputAction } from "./input.js";

export interface TouchPoint {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

export interface TouchSettings {
  readonly mirror: boolean;
  readonly longPressMs: number;
  readonly stickRadius: number;
}

export type TouchGesture =
  | { readonly kind: "tap"; readonly point: TouchPoint; readonly target?: TileCoordinate }
  | { readonly kind: "long-press"; readonly point: TouchPoint; readonly target?: TileCoordinate }
  | { readonly kind: "stick"; readonly vector: { readonly x: number; readonly y: number } }
  | { readonly kind: "pinch"; readonly direction: -1 | 1 }
  | { readonly kind: "two-finger-emote" };

export function mirrorTouchPoint(point: TouchPoint, width: number, mirror: boolean): TouchPoint {
  return mirror ? { ...point, x: width - point.x } : point;
}

export function normalizeStickVector(
  origin: { readonly x: number; readonly y: number },
  point: { readonly x: number; readonly y: number },
  radius: number
): { readonly x: number; readonly y: number } {
  const safeRadius = Math.max(1, radius);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const magnitude = Math.hypot(dx, dy);
  if (magnitude === 0) {
    return { x: 0, y: 0 };
  }
  const scale = Math.min(1, magnitude / safeRadius) / magnitude;
  return { x: dx * scale, y: dy * scale };
}

export interface QuantizedMove {
  readonly x: -1 | 0 | 1;
  readonly y: -1 | 0 | 1;
  /** Analog deflection in 500-basis-point buckets (1500..10000); full for keyboard vectors. */
  readonly magnitudeBps: number;
}

/**
 * Quantizes an analog movement vector into the deterministic move-command shape: an 8-way
 * direction plus a bucketed magnitude. Bucketing to 5% steps keeps a wobbling thumb from
 * emitting a fresh authority command every frame; the small deadzone stops micro-deflections
 * from creeping the gardener.
 */
export function quantizeMoveVector(vector: { readonly x: number; readonly y: number }): QuantizedMove {
  const rawMagnitude = Math.hypot(vector.x, vector.y);
  if (!Number.isFinite(rawMagnitude) || rawMagnitude < 0.15) {
    return { x: 0, y: 0, magnitudeBps: 10_000 };
  }
  const magnitude = Math.min(1, rawMagnitude);
  return {
    x: vector.x > 0 ? 1 : vector.x < 0 ? -1 : 0,
    y: vector.y > 0 ? 1 : vector.y < 0 ? -1 : 0,
    magnitudeBps: Math.max(1_500, Math.min(10_000, Math.ceil(magnitude * 20) * 500))
  };
}

/** A canvas tap acts once; dragging, cancellation, and pinching never become a tap on release. */
export class TouchGestureRecognizer {
  readonly #settings: TouchSettings;
  #start: TouchPoint | undefined;
  #startAt = 0;
  #longPressFired = false;
  #moved = false;

  constructor(settings: Partial<TouchSettings> = {}) {
    this.#settings = {
      mirror: settings.mirror ?? false,
      longPressMs: settings.longPressMs ?? 2000,
      stickRadius: settings.stickRadius ?? 64
    };
  }

  begin(point: TouchPoint, at = Date.now()): void {
    this.#start = point;
    this.#startAt = at;
    this.#longPressFired = false;
    this.#moved = false;
  }

  cancel(): void {
    this.#start = undefined;
  }

  move(point: TouchPoint, at = Date.now()): TouchGesture | undefined {
    if (this.#start === undefined) {
      return undefined;
    }
    if (Math.hypot(point.x - this.#start.x, point.y - this.#start.y) >= 16) this.#moved = true;
    if (!this.#moved && !this.#longPressFired && at - this.#startAt >= this.#settings.longPressMs) {
      this.#longPressFired = true;
      return { kind: "long-press", point };
    }
    if (!this.#moved) return undefined;
    return {
      kind: "stick",
      vector: normalizeStickVector(this.#start, point, this.#settings.stickRadius)
    };
  }

  end(point: TouchPoint, at = Date.now()): TouchGesture | undefined {
    const start = this.#start;
    this.#start = undefined;
    if (start === undefined) {
      return undefined;
    }
    if (this.#moved || Math.hypot(point.x - start.x, point.y - start.y) >= 16) {
      return { kind: "stick", vector: { x: 0, y: 0 } };
    }
    if (this.#longPressFired) return undefined;
    if (at - this.#startAt >= this.#settings.longPressMs) {
      return { kind: "long-press", point };
    }
    return { kind: "tap", point };
  }

  pinch(previousDistance: number, currentDistance: number): TouchGesture | undefined {
    if (previousDistance <= 0 || currentDistance <= 0) {
      return undefined;
    }
    const change = currentDistance - previousDistance;
    if (Math.abs(change) < 8) {
      return undefined;
    }
    return { kind: "pinch", direction: change > 0 ? 1 : -1 };
  }

  twoFingerEmote(): TouchGesture {
    return { kind: "two-finger-emote" };
  }
}

export function touchGestureToActions(gesture: TouchGesture, source: "touch" = "touch"): InputAction[] {
  switch (gesture.kind) {
    case "tap":
      return [{ kind: "contextual-act", phase: "pressed", source, ...(gesture.target === undefined ? {} : { target: gesture.target }) }];
    case "long-press":
      return [{ kind: "contextual-act", phase: "pressed", source, ...(gesture.target === undefined ? {} : { target: gesture.target }) }];
    case "stick":
      return [{ kind: "move", phase: "changed", source, vector: gesture.vector }];
    case "pinch":
      return [{ kind: "zoom", phase: "changed", source, direction: gesture.direction }];
    case "two-finger-emote":
      return [{ kind: "emote", phase: "pressed", source }];
  }
}
