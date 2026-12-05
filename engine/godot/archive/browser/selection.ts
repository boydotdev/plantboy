import type { BrowserSceneBackend } from "./port.js";

export interface SceneBackendSelection {
  readonly pathname: string;
  readonly configuredBackend?: string | undefined;
  readonly comparisonBackend?: BrowserSceneBackend | undefined;
  readonly development: boolean;
}

/** `/game-next` is explicit; environment selection is accepted only in development. */
export function selectBrowserSceneBackend(selection: SceneBackendSelection): BrowserSceneBackend {
  if (/^\/game-next\/?$/u.test(selection.pathname)) {
    return selection.comparisonBackend ?? "godot";
  }
  if (selection.development && selection.configuredBackend === "godot") {
    return "godot";
  }
  return "pixi";
}
