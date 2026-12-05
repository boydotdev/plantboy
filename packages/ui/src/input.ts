import type { TileCoordinate } from "@plantboy/contracts";

export type ActionSource = "keyboard" | "pointer" | "touch" | "gamepad";
export type ActionPhase = "pressed" | "released" | "changed";

/**
 * Keyboard binding identifiers intentionally distinguish every independently
 * remappable action. The generic identifiers remain as profile migration
 * aliases for profiles written before granular remapping was introduced.
 */
export type InputActionKind =
  | "move"
  | "move-up"
  | "move-down"
  | "move-left"
  | "move-right"
  | "contextual-act"
  | "select-belt"
  | "belt-1"
  | "belt-2"
  | "belt-3"
  | "belt-4"
  | "belt-5"
  | "belt-6"
  | "cycle-belt"
  | "cycle-belt-back"
  | "cycle-belt-forward"
  | "active-card"
  | "active-card-1"
  | "active-card-2"
  | "device-trigger"
  | "emote"
  | "parasol"
  | "zoom"
  | "zoom-in"
  | "zoom-out"
  | "pause"
  | "cancel"
  | "target-tile";

export type InputAction =
  | {
      readonly kind: "move";
      readonly phase: ActionPhase;
      readonly source: ActionSource;
      readonly vector: { readonly x: number; readonly y: number };
    }
  | {
      readonly kind: "contextual-act";
      readonly phase: ActionPhase;
      readonly source: ActionSource;
      readonly target?: TileCoordinate;
    }
  | {
      readonly kind: "target-tile";
      readonly phase: ActionPhase;
      readonly source: ActionSource;
      readonly target?: TileCoordinate;
    }
  | {
      /** A separate held channel so healthy uprooting can never be inferred from a normal act. */
      readonly kind: "healthy-uproot";
      readonly phase: "pressed" | "released";
      readonly source: ActionSource;
      readonly target?: TileCoordinate;
    }
  | {
      readonly kind: "select-belt";
      readonly phase: "pressed";
      readonly source: ActionSource;
      readonly slot: number;
    }
  | {
      readonly kind: "cycle-belt";
      readonly phase: "pressed";
      readonly source: ActionSource;
      readonly direction: -1 | 1;
    }
  | {
      readonly kind: "active-card";
      readonly phase: "pressed";
      readonly source: ActionSource;
      readonly slot: 1 | 2;
    }
  | {
      readonly kind: "device-trigger" | "emote" | "pause" | "cancel";
      readonly phase: "pressed";
      readonly source: ActionSource;
      readonly emote?: string;
    }
  | {
      readonly kind: "parasol";
      readonly phase: "pressed" | "released";
      readonly source: ActionSource;
    }
  | {
      readonly kind: "zoom";
      readonly phase: "changed" | "pressed";
      readonly source: ActionSource;
      readonly direction: -1 | 1;
    };

export type KeyBindings = Readonly<Record<string, InputActionKind>>;

export const DEFAULT_KEY_BINDINGS: KeyBindings = {
  w: "move-up",
  arrowup: "move-up",
  s: "move-down",
  arrowdown: "move-down",
  a: "move-left",
  arrowleft: "move-left",
  d: "move-right",
  arrowright: "move-right",
  space: "contextual-act",
  enter: "contextual-act",
  "1": "belt-1",
  "2": "belt-2",
  "3": "belt-3",
  "4": "belt-4",
  "5": "belt-5",
  "6": "belt-6",
  q: "cycle-belt-back",
  e: "cycle-belt-forward",
  r: "active-card-1",
  f: "active-card-2",
  t: "device-trigger",
  g: "emote",
  h: "parasol",
  escape: "pause",
  "-": "zoom-out",
  "=": "zoom-in"
};

const INPUT_ACTION_KINDS = new Set<InputActionKind>([
  "move",
  "move-up",
  "move-down",
  "move-left",
  "move-right",
  "contextual-act",
  "select-belt",
  "belt-1",
  "belt-2",
  "belt-3",
  "belt-4",
  "belt-5",
  "belt-6",
  "cycle-belt",
  "cycle-belt-back",
  "cycle-belt-forward",
  "active-card",
  "active-card-1",
  "active-card-2",
  "device-trigger",
  "emote",
  "parasol",
  "zoom",
  "zoom-in",
  "zoom-out",
  "pause",
  "cancel",
  "target-tile"
]);

function keyToken(value: string): string {
  const normalized = value.toLowerCase();
  return normalized === " " ? "space" : normalized.trim();
}

function actionFamily(action: InputActionKind): string {
  if (action === "move") return "move";
  if (action.startsWith("move-")) return action;
  if (action === "select-belt") return "belt";
  if (action.startsWith("belt-")) return action;
  if (action === "cycle-belt") return "cycle-belt";
  if (action === "active-card") return "active-card";
  if (action === "zoom") return "zoom";
  return action;
}

function belongsToRemapping(binding: InputActionKind, remapping: InputActionKind): boolean {
  const family = actionFamily(remapping);
  if (family === "move") return binding === "move" || binding.startsWith("move-");
  if (family === "belt") return binding === "select-belt" || binding.startsWith("belt-");
  if (family === "cycle-belt") return binding === "cycle-belt" || binding.startsWith("cycle-belt-");
  if (family === "active-card") return binding === "active-card" || binding.startsWith("active-card-");
  if (family === "zoom") return binding === "zoom" || binding.startsWith("zoom-");
  return binding === remapping;
}

/**
 * A configured action replaces its fallback keys instead of adding an
 * unreachable extra binding. This also retains support for older profile
 * documents whose generic action names predate per-direction remapping.
 */
export function createKeyBindings(
  remapping: Readonly<Record<string, readonly string[]>>,
  fallback: KeyBindings = DEFAULT_KEY_BINDINGS
): KeyBindings {
  const bindings: Record<string, InputActionKind> = { ...fallback };
  for (const [rawAction, keys] of Object.entries(remapping)) {
    if (!INPUT_ACTION_KINDS.has(rawAction as InputActionKind)) continue;
    const action = rawAction as InputActionKind;
    for (const [key, binding] of Object.entries(bindings)) {
      if (belongsToRemapping(binding, action)) delete bindings[key];
    }
    for (const rawKey of keys) {
      const key = keyToken(rawKey);
      if (key.length > 0) bindings[key] = action;
    }
  }
  return bindings;
}

function legacyMovementForKey(key: string): { readonly x: number; readonly y: number } | undefined {
  switch (key) {
    case "w":
    case "arrowup":
      return { x: 0, y: -1 };
    case "s":
    case "arrowdown":
      return { x: 0, y: 1 };
    case "a":
    case "arrowleft":
      return { x: -1, y: 0 };
    case "d":
    case "arrowright":
      return { x: 1, y: 0 };
    default:
      return undefined;
  }
}

function movementForBinding(binding: InputActionKind, key: string): { readonly x: number; readonly y: number } | undefined {
  switch (binding) {
    case "move-up":
      return { x: 0, y: -1 };
    case "move-down":
      return { x: 0, y: 1 };
    case "move-left":
      return { x: -1, y: 0 };
    case "move-right":
      return { x: 1, y: 0 };
    case "move":
      return legacyMovementForKey(key);
    default:
      return undefined;
  }
}

function bindingToAction(
  binding: InputActionKind,
  key: string,
  phase: "pressed" | "released"
): InputAction | undefined {
  const movement = movementForBinding(binding, key);
  if (movement !== undefined) return { kind: "move", phase, source: "keyboard", vector: movement };
  if (binding.startsWith("belt-") && phase === "pressed") {
    return { kind: "select-belt", phase, source: "keyboard", slot: Number(binding.slice("belt-".length)) };
  }
  if (binding === "select-belt" && phase === "pressed" && /^[1-6]$/u.test(key)) {
    return { kind: "select-belt", phase, source: "keyboard", slot: Number(key) };
  }
  switch (binding) {
    case "cycle-belt-back":
      return phase === "pressed" ? { kind: "cycle-belt", phase, source: "keyboard", direction: -1 } : undefined;
    case "cycle-belt-forward":
      return phase === "pressed" ? { kind: "cycle-belt", phase, source: "keyboard", direction: 1 } : undefined;
    case "cycle-belt":
      return phase === "pressed" ? { kind: "cycle-belt", phase, source: "keyboard", direction: key === "q" ? -1 : 1 } : undefined;
    case "active-card-1":
      return phase === "pressed" ? { kind: "active-card", phase, source: "keyboard", slot: 1 } : undefined;
    case "active-card-2":
      return phase === "pressed" ? { kind: "active-card", phase, source: "keyboard", slot: 2 } : undefined;
    case "active-card":
      return phase === "pressed" ? { kind: "active-card", phase, source: "keyboard", slot: key === "f" ? 2 : 1 } : undefined;
    case "zoom-out":
      return phase === "pressed" ? { kind: "zoom", phase, source: "keyboard", direction: -1 } : undefined;
    case "zoom-in":
      return phase === "pressed" ? { kind: "zoom", phase, source: "keyboard", direction: 1 } : undefined;
    case "zoom":
      return phase === "pressed" ? { kind: "zoom", phase, source: "keyboard", direction: key === "-" ? -1 : 1 } : undefined;
    case "contextual-act":
      return { kind: "contextual-act", phase, source: "keyboard" };
    case "device-trigger":
      return phase === "pressed" ? { kind: "device-trigger", phase, source: "keyboard" } : undefined;
    case "emote":
      return phase === "pressed" ? { kind: "emote", phase, source: "keyboard" } : undefined;
    case "parasol":
      return { kind: "parasol", phase, source: "keyboard" };
    case "pause":
      return phase === "pressed" ? { kind: "pause", phase, source: "keyboard" } : undefined;
    case "cancel":
      return phase === "pressed" ? { kind: "cancel", phase, source: "keyboard" } : undefined;
    default:
      return undefined;
  }
}

export function normalizeKeyboardEvent(
  event: Pick<KeyboardEvent, "key" | "type" | "repeat">,
  bindings: KeyBindings = DEFAULT_KEY_BINDINGS
): InputAction | undefined {
  const key = keyToken(event.key);
  const phase: "pressed" | "released" = event.type === "keyup" ? "released" : "pressed";
  const binding = bindings[key];
  if (binding === undefined) return undefined;
  const movement = movementForBinding(binding, key);
  if (event.repeat && phase === "pressed" && movement === undefined) return undefined;
  return bindingToAction(binding, key, phase);
}

export interface PointerActionInput {
  readonly type: "tap" | "move" | "down" | "up";
  readonly target?: TileCoordinate;
}

function pointerContextualAction(
  phase: "pressed" | "released",
  target: TileCoordinate | undefined
): InputAction {
  return {
    kind: "contextual-act",
    phase,
    source: "pointer",
    ...(target === undefined ? {} : { target })
  };
}

export function normalizePointerAction(input: PointerActionInput): InputAction | undefined {
  switch (input.type) {
    case "tap":
      return pointerContextualAction("pressed", input.target);
    case "move":
      return { kind: "target-tile", phase: "changed", source: "pointer", ...(input.target === undefined ? {} : { target: input.target }) };
    case "down":
      return pointerContextualAction("pressed", input.target);
    case "up":
      return pointerContextualAction("released", input.target);
  }
}

export interface WheelInputLike {
  readonly deltaY: number;
  /** 0 = pixels, 1 = lines, 2 = pages (WheelEvent.deltaMode). */
  readonly deltaMode: number;
  /** Trackpad pinch gestures arrive as ctrl-modified wheel events. */
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
}

const WHEEL_LINE_PX = 40;
const WHEEL_PAGE_PX = 800;
/** One seed-belt step per full mouse notch; trackpads must accumulate to the same threshold. */
const WHEEL_BELT_STEP_PX = 80;
/** Pinch/ctrl-wheel zoom uses a lower threshold so the discrete zoom ladder still feels direct. */
const WHEEL_ZOOM_STEP_PX = 48;

function normalizedWheelDelta(event: WheelInputLike): number {
  if (!Number.isFinite(event.deltaY) || event.deltaY === 0) return 0;
  const scale = event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? WHEEL_PAGE_PX : 1;
  return event.deltaY * scale;
}

/**
 * Accumulates wheel deltas into discrete input steps. GAME_DESIGN assigns the plain wheel to
 * seed-belt cycling; pinch/ctrl-wheel zooms. Per-event accumulation with a threshold keeps a
 * trackpad flick from slamming through every belt slot or the whole zoom ladder at once, and
 * the remainder resets after each emitted step so momentum scrolling stays calm.
 */
export class WheelInputAccumulator {
  #beltAccumulated = 0;
  #zoomAccumulated = 0;

  push(event: WheelInputLike): InputAction | undefined {
    const delta = normalizedWheelDelta(event);
    if (delta === 0) return undefined;
    const zooming = event.ctrlKey || event.metaKey;
    if (zooming) {
      this.#beltAccumulated = 0;
      if (Math.sign(delta) !== Math.sign(this.#zoomAccumulated)) this.#zoomAccumulated = 0;
      this.#zoomAccumulated += delta;
      if (Math.abs(this.#zoomAccumulated) < WHEEL_ZOOM_STEP_PX) return undefined;
      const direction = this.#zoomAccumulated > 0 ? -1 : 1;
      this.#zoomAccumulated = 0;
      return { kind: "zoom", phase: "changed", source: "pointer", direction };
    }
    this.#zoomAccumulated = 0;
    if (Math.sign(delta) !== Math.sign(this.#beltAccumulated)) this.#beltAccumulated = 0;
    this.#beltAccumulated += delta;
    if (Math.abs(this.#beltAccumulated) < WHEEL_BELT_STEP_PX) return undefined;
    const direction = this.#beltAccumulated > 0 ? 1 : -1;
    this.#beltAccumulated = 0;
    return { kind: "cycle-belt", phase: "pressed", source: "pointer", direction };
  }
}
