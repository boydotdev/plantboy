import type { TileCoordinate } from "@plantboy/contracts";
import type { CameraController, PresentationReadModel } from "@plantboy/renderer";

export type BrowserSceneBackend = "pixi";

/** Renderer-only counters exposed by the shipped Pixi presentation port. */
export interface BrowserSceneDiagnostics {
  readonly backend: BrowserSceneBackend;
  /** Browser-owned display-loop calls, independent of which backend owns interpolation. */
  readonly displayFrameCalls: number;
  /** Complete authority samples delivered to the mounted scene port. */
  readonly authoritySamplesReceived: number;
  readonly presentationCalls: number;
  readonly presentedRecords: number;
  readonly visibleRecords: number;
  readonly culledRecords: number;
  readonly pooledRecords: number;
  readonly droppedSamples: number;
  readonly activeEffects?: number;
}

export type SceneMountResult =
  | { readonly status: "ready"; readonly backend: BrowserSceneBackend }
  | { readonly status: "cancelled" }
  | {
      readonly status: "blocked";
      readonly backend: BrowserSceneBackend;
      readonly reason: string;
      readonly message: string;
    };

/**
 * The browser shell owns this lifecycle and every authority-facing concern. Implementations may
 * own canvas resources only; inputs never cross this interface in either direction.
 */
export interface BrowserScenePort {
  mount(host: HTMLElement): Promise<SceneMountResult>;
  accept(model: PresentationReadModel, receivedAtMs: number): void;
  present(displayTimeMs: number): void;
  screenToTile(clientX: number, clientY: number, preferEntities?: boolean): TileCoordinate;
  setHoverTile(tile: TileCoordinate | undefined): void;
  resize(widthCssPx: number, heightCssPx: number, dprCap: 2): void;
  suspend(): void;
  resume(): void;
  diagnostics(): BrowserSceneDiagnostics;
  destroy(): void;
}

export interface ScenePortOptions {
  readonly production: boolean;
  readonly presentationDelayMs: number;
  readonly camera: CameraController;
  readonly reducedMotion?: boolean;
  readonly onDiagnostics?: (diagnostics: BrowserSceneDiagnostics) => void;
}
