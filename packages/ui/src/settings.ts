export const UI_SCALE_VALUES = [100, 125, 150] as const;
export type UiScale = (typeof UI_SCALE_VALUES)[number];

export interface AccessibilitySettings {
  readonly keyBindings: Readonly<Record<string, readonly string[]>>;
  readonly holdToToggle: boolean;
  readonly uiScale: UiScale;
  readonly screenShake: boolean;
  readonly flash: boolean;
  readonly reducedMotion: boolean;
  readonly cueVolume: number;
  readonly musicVolume: number;
  readonly muted: boolean;
  readonly oneHandedTouchMirror: boolean;
  readonly colorSafeContrast: boolean;
}

export const DEFAULT_ACCESSIBILITY_SETTINGS: AccessibilitySettings = {
  keyBindings: {},
  holdToToggle: false,
  uiScale: 100,
  screenShake: true,
  flash: true,
  reducedMotion: false,
  cueVolume: 0.8,
  musicVolume: 0.55,
  muted: false,
  oneHandedTouchMirror: false,
  colorSafeContrast: false
};

function clampVolume(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(1, Math.max(0, value))
    : fallback;
}

function parseScale(value: unknown): UiScale {
  return value === 125 || value === 150 ? value : 100;
}

function parseBindings(value: unknown): Readonly<Record<string, readonly string[]>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  const bindings: Record<string, readonly string[]> = {};
  for (const [action, keys] of Object.entries(value)) {
    if (Array.isArray(keys) && keys.every((key): key is string => typeof key === "string" && key.length > 0)) {
      bindings[action] = keys.slice(0, 4);
    }
  }
  return bindings;
}

export function parseAccessibilitySettings(value: unknown): AccessibilitySettings {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return DEFAULT_ACCESSIBILITY_SETTINGS;
  }
  const candidate = value as Record<string, unknown>;
  return {
    keyBindings: parseBindings(candidate["keyBindings"]),
    holdToToggle: candidate["holdToToggle"] === true,
    uiScale: parseScale(candidate["uiScale"]),
    screenShake: candidate["screenShake"] !== false,
    flash: candidate["flash"] !== false,
    reducedMotion: candidate["reducedMotion"] === true,
    cueVolume: clampVolume(candidate["cueVolume"], DEFAULT_ACCESSIBILITY_SETTINGS.cueVolume),
    musicVolume: clampVolume(candidate["musicVolume"], DEFAULT_ACCESSIBILITY_SETTINGS.musicVolume),
    muted: candidate["muted"] === true,
    oneHandedTouchMirror: candidate["oneHandedTouchMirror"] === true,
    colorSafeContrast: candidate["colorSafeContrast"] === true
  };
}

export function serializeAccessibilitySettings(settings: AccessibilitySettings): string {
  return JSON.stringify(parseAccessibilitySettings(settings));
}
