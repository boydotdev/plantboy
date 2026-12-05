export {
  DEFAULT_ACCESSIBILITY_SETTINGS,
  parseAccessibilitySettings,
  serializeAccessibilitySettings,
  type AccessibilitySettings,
  type UiScale
} from "./settings.js";
export { AccessibilityMirror, LiveRegionAnnouncer } from "./accessibility.js";
export type { AnnouncementPriority, CriticalCanvasState } from "./accessibility.js";
export {
  formatBigInt,
  formatBigIntRate,
  formatQuota,
  formatVitality,
  HarvestRateWindow,
  parseBigIntWireInput
} from "./format.js";
export {
  DEFAULT_KEY_BINDINGS,
  createKeyBindings,
  normalizeKeyboardEvent,
  normalizePointerAction,
  WheelInputAccumulator,
  type ActionSource,
  type ActionPhase,
  type InputAction,
  type InputActionKind,
  type KeyBindings,
  type PointerActionInput,
  type WheelInputLike
} from "./input.js";
export {
  TouchGestureRecognizer,
  mirrorTouchPoint,
  normalizeStickVector,
  quantizeMoveVector,
  touchGestureToActions,
  type QuantizedMove,
  type TouchGesture,
  type TouchPoint,
  type TouchSettings
} from "./touch.js";

export const UI_BOUNDARY = "read-model-and-input-action" as const;
