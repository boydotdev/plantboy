import { PixiScenePort } from "./pixi-port.js";
import type { BrowserScenePort, ScenePortOptions } from "./port.js";

export { PixiScenePort } from "./pixi-port.js";
export type { BrowserSceneBackend, BrowserSceneDiagnostics, BrowserScenePort, SceneMountResult, ScenePortOptions } from "./port.js";

/** Pixi is the only shipped browser scene port after the Godot experiment was retired. */
export async function createBrowserScenePort(options: ScenePortOptions): Promise<BrowserScenePort> {
  return new PixiScenePort(options);
}
