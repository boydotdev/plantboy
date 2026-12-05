import type { TileCoordinate } from "@plantboy/contracts";
import { IsoScene, type PresentationReadModel } from "@plantboy/renderer";
import type { BrowserSceneDiagnostics, BrowserScenePort, SceneMountResult, ScenePortOptions } from "./port.js";

export class PixiScenePort implements BrowserScenePort {
  readonly #options: ScenePortOptions;
  #scene: IsoScene | undefined;
  #destroyed = false;
  #displayFrameCalls = 0;
  #authoritySamplesReceived = 0;

  constructor(options: ScenePortOptions) {
    this.#options = options;
  }

  async mount(host: HTMLElement): Promise<SceneMountResult> {
    if (this.#destroyed) {
      return { status: "cancelled" };
    }
    if (this.#scene !== undefined) {
      return { status: "ready", backend: "pixi" };
    }
    const scene = new IsoScene({
      host,
      production: this.#options.production,
      reducedMotion: this.#options.reducedMotion,
      presentationDelayMs: this.#options.presentationDelayMs,
      cameraController: this.#options.camera
    });
    this.#scene = scene;
    const result = await scene.mount();
    if (this.#destroyed || result.status === "cancelled") {
      scene.destroy();
      return { status: "cancelled" };
    }
    if (result.status === "blocked") {
      return { status: "blocked", backend: "pixi", reason: result.reason, message: result.message };
    }
    return { status: "ready", backend: "pixi" };
  }

  accept(model: PresentationReadModel, receivedAtMs: number): void {
    if (this.#scene === undefined) return;
    this.#authoritySamplesReceived += 1;
    this.#scene.update(model, receivedAtMs);
  }

  present(displayTimeMs: number): void {
    this.#scene?.present(displayTimeMs);
    this.#displayFrameCalls += 1;
    if (this.#displayFrameCalls % 60 === 0 && this.#scene !== undefined) {
      this.#options.onDiagnostics?.(this.diagnostics());
    }
  }

  screenToTile(clientX: number, clientY: number, preferEntities = true): TileCoordinate {
    return this.#scene?.pointerToTile(clientX, clientY, 0, preferEntities) ?? { x: 0, y: 0 };
  }

  setHoverTile(tile: TileCoordinate | undefined): void {
    this.#scene?.setHoverTile(tile);
  }

  resize(_widthCssPx: number, _heightCssPx: number, _dprCap: 2): void {
    this.#scene?.resize();
  }

  suspend(): void {
    this.#scene?.suspend();
  }

  resume(): void {
    this.#scene?.resume();
  }

  diagnostics(): BrowserSceneDiagnostics {
    const diagnostics = this.#scene?.diagnostics ?? {
      presentationCalls: 0,
      presentedRecords: 0,
      visibleRecords: 0,
      culledRecords: 0,
      pooledRecords: 0
    };
    return {
      backend: "pixi",
      displayFrameCalls: this.#displayFrameCalls,
      authoritySamplesReceived: this.#authoritySamplesReceived,
      ...diagnostics,
      droppedSamples: 0
    };
  }

  destroy(): void {
    if (this.#destroyed) {
      return;
    }
    this.#destroyed = true;
    this.#scene?.destroy();
    this.#scene = undefined;
  }
}
