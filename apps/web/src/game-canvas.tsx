import {
  useEffect,
  useRef,
  type JSX,
  type PointerEvent as ReactPointerEvent
} from "react";
import type { TileCoordinate } from "@plantboy/contracts";
import {
  CameraController,
  type PresentationReadModel
} from "@plantboy/renderer";
import {
  createBrowserScenePort,
  type BrowserSceneDiagnostics,
  type BrowserScenePort
} from "@plantboy/engine-client";
import {
  normalizeKeyboardEvent,
  normalizePointerAction,
  WheelInputAccumulator,
  type KeyBindings,
  TouchGestureRecognizer,
  touchGestureToActions,
  type AccessibilitySettings,
  type InputAction
} from "@plantboy/ui";

const HEALTHY_UPROOT_HOLD_MS = 2_000;
const HEALTHY_UPROOT_MOVE_TOLERANCE_PX = 16;
/** A second finger must rest briefly (without pinching) before the emote radial opens. */
const EMOTE_TWO_FINGER_HOLD_MS = 350;

interface HeldHealthyUproot {
  readonly source: "keyboard" | "pointer" | "touch";
  readonly target: TileCoordinate;
  readonly startedAt: number;
  readonly startX?: number;
  readonly startY?: number;
  readonly pointerId?: number;
}

function inputNow(): number {
  return globalThis.performance?.now() ?? Date.now();
}

/** Gameplay keys never fire while the user is writing text somewhere else on the page. */
function isTextEntryTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }
  return target.isContentEditable;
}

/**
 * A keyboard-focused button or link keeps its native Space/Enter activation. A button that
 * merely retains focus from a mouse click (no :focus-visible) must not swallow the act key —
 * that is exactly how HUD clicks used to kill Space.
 */
function isActivatableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLButtonElement) && !(target instanceof HTMLAnchorElement)) {
    return false;
  }
  try {
    return target.matches(":focus-visible");
  } catch {
    return true;
  }
}

interface GameCanvasProps {
  readonly readModel: PresentationReadModel;
  readonly settings: AccessibilitySettings;
  readonly keyBindings: KeyBindings;
  readonly placingDevice?: boolean;
  readonly removingPlants?: boolean;
  /** Presentation-buffer delay forwarded to the scene; solo passes near-zero, rooms keep the default. */
  readonly presentationDelayMs?: number;
  /** Incrementing this token remounts the scene, retrying the asset manifest and atlas loads. */
  readonly assetRetryToken?: number;
  readonly onAction: (action: InputAction) => void;
  readonly onAssetStatus: (status: "loading" | "ready" | "blocked", message?: string) => void;
  readonly onSceneDiagnostics?: ((diagnostics: BrowserSceneDiagnostics) => void) | undefined;
}

export function GameCanvas({ readModel, settings, keyBindings, placingDevice = false, removingPlants = false, presentationDelayMs, assetRetryToken, onAction, onAssetStatus, onSceneDiagnostics }: GameCanvasProps): JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<BrowserScenePort | null>(null);
  const cameraRef = useRef<CameraController | null>(null);
  if (cameraRef.current === null) {
    cameraRef.current = new CameraController({ position: { x: 0, y: 0 }, zoom: window.innerHeight < 500 ? 2 : 3 });
  }
  const readModelRef = useRef(readModel);
  readModelRef.current = readModel;
  const touchRef = useRef<TouchGestureRecognizer | null>(null);
  const touchPointersRef = useRef(new Map<number, { x: number; y: number }>());
  const previousPinchDistanceRef = useRef<number | null>(null);
  const pressedMovementKeysRef = useRef(new Map<string, { readonly x: number; readonly y: number }>());
  const parasolHeldRef = useRef(false);
  const healthyUprootRef = useRef<HeldHealthyUproot | null>(null);
  const emoteHoldTimerRef = useRef<number | undefined>(undefined);
  const holdToToggleRef = useRef(settings.holdToToggle);
  const onActionRef = useRef(onAction);
  const onSceneDiagnosticsRef = useRef(onSceneDiagnostics);
  onSceneDiagnosticsRef.current = onSceneDiagnostics;
  const diagnosticsHandlerRef = useRef<((diagnostics: BrowserSceneDiagnostics) => void) | null>(null);
  if (diagnosticsHandlerRef.current === null) {
    diagnosticsHandlerRef.current = (diagnostics) => {
      onSceneDiagnosticsRef.current?.(diagnostics);
    };
  }

  useEffect(() => {
    onActionRef.current = onAction;
  }, [onAction]);

  useEffect(() => {
    holdToToggleRef.current = settings.holdToToggle;
  }, [settings.holdToToggle]);

  useEffect(() => {
    const releaseControls = () => {
      if (pressedMovementKeysRef.current.size > 0) {
        pressedMovementKeysRef.current.clear();
        onActionRef.current({
          kind: "move",
          phase: "released",
          source: "keyboard",
          vector: { x: 0, y: 0 }
        });
      }
      if (parasolHeldRef.current) {
        parasolHeldRef.current = false;
        onActionRef.current({ kind: "parasol", phase: "released", source: "keyboard" });
      }
      const heldHealthyUproot = healthyUprootRef.current;
      if (heldHealthyUproot !== null) {
        healthyUprootRef.current = null;
        onActionRef.current({ kind: "healthy-uproot", phase: "released", source: heldHealthyUproot.source, target: heldHealthyUproot.target });
      }
      if (emoteHoldTimerRef.current !== undefined) {
        window.clearTimeout(emoteHoldTimerRef.current);
        emoteHoldTimerRef.current = undefined;
      }
      touchRef.current?.cancel();
      touchPointersRef.current.clear();
      previousPinchDistanceRef.current = null;
      onActionRef.current({ kind: "move", phase: "released", source: "touch", vector: { x: 0, y: 0 } });
    };
    window.addEventListener("blur", releaseControls);
    return () => {
      window.removeEventListener("blur", releaseControls);
      // Leaving the game view must not strand a held movement vector, parasol, or uproot
      // hold in the authority: keyup events can no longer reach an unmounted canvas.
      releaseControls();
    };
  }, []);

  // The wheel listener is native and non-passive: React attaches wheel handlers passively, so
  // preventDefault there is a no-op and the page scrolls under the garden. Plain wheel cycles
  // the seed belt (per GAME_DESIGN); ctrl-wheel and trackpad pinch drive the zoom ladder.
  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }
    const accumulator = new WheelInputAccumulator();
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const action = accumulator.push(event);
      if (action === undefined) {
        return;
      }
      if (action.kind === "zoom") {
        cameraRef.current?.cycleZoom(action.direction);
      }
      onActionRef.current(action);
    };
    host.addEventListener("wheel", onWheel, { passive: false });
    return () => host.removeEventListener("wheel", onWheel);
  }, []);

  function cancelEmoteHold(): void {
    if (emoteHoldTimerRef.current !== undefined) {
      window.clearTimeout(emoteHoldTimerRef.current);
      emoteHoldTimerRef.current = undefined;
    }
  }

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) {
      return;
    }
    touchRef.current = new TouchGestureRecognizer({ mirror: settings.oneHandedTouchMirror });
    onAssetStatus("loading");
    let cancelled = false;
    const delay = presentationDelayMs ?? 100;
    host.dataset["sceneBackend"] = "pixi";
    host.dataset["backendState"] = "mounting";

    void (async () => {
      const port = await createBrowserScenePort({
        production: import.meta.env.PROD,
        presentationDelayMs: delay,
        camera: cameraRef.current as CameraController,
        reducedMotion: settings.reducedMotion,
        onDiagnostics: diagnosticsHandlerRef.current as (diagnostics: BrowserSceneDiagnostics) => void
      });
      if (cancelled) {
        port.destroy();
        return;
      }
      sceneRef.current = port;
      const result = await port.mount(host);
      if (cancelled) {
        port.destroy();
        return;
      }
      if (result.status === "ready") {
        host.dataset["backendState"] = "ready";
        port.resize(host.clientWidth, host.clientHeight, 2);
        port.accept(readModelRef.current, performance.now());
        if (document.visibilityState === "hidden") port.suspend();
        onAssetStatus("ready");
      } else if (result.status === "blocked") {
        delete host.dataset["sceneBackend"];
        host.dataset["backendState"] = "blocked";
        onAssetStatus("blocked", result.message);
      }
    })();
    return () => {
      cancelled = true;
      sceneRef.current?.destroy();
      sceneRef.current = null;
      touchRef.current = null;
      touchPointersRef.current.clear();
      previousPinchDistanceRef.current = null;
    };
  }, [assetRetryToken, onAssetStatus, presentationDelayMs, settings.oneHandedTouchMirror, settings.reducedMotion]);

  useEffect(() => {
    sceneRef.current?.accept(readModel, performance.now());
  }, [readModel]);

  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    let animationFrame = 0;
    let nextPresentationAt = 0;
    const frameInterval = 1000 / 60;
    const present = (displayTimeMs: number) => {
      // Keep the garden at 60 draws/second on high-refresh displays as well. A small
      // tolerance absorbs rAF timestamp rounding without dropping every other 60 Hz frame.
      if (displayTimeMs >= nextPresentationAt - .25) {
        sceneRef.current?.present(displayTimeMs);
        if (nextPresentationAt === 0) nextPresentationAt = displayTimeMs;
        // Advance the schedule, rather than resetting it to this frame's arrival time.
        // That avoids drifting down to 40–50 fps when 120 Hz rAF timestamps jitter.
        nextPresentationAt += Math.max(1, Math.floor((displayTimeMs - nextPresentationAt) / frameInterval) + 1) * frameInterval;
      }
      animationFrame = window.requestAnimationFrame(present);
    };
    const resizeObserver = new ResizeObserver(() => {
      sceneRef.current?.resize(host.clientWidth, host.clientHeight, 2);
    });
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        sceneRef.current?.suspend();
      } else {
        sceneRef.current?.resume();
      }
    };
    resizeObserver.observe(host);
    document.addEventListener("visibilitychange", onVisibilityChange);
    animationFrame = window.requestAnimationFrame(present);
    return () => {
      window.cancelAnimationFrame(animationFrame);
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // Gameplay keys listen at window level while the game view is mounted, so WASD/Space work
  // immediately after entering the run and keep working after HUD buttons or dialogs take
  // focus. The ref always points at this render's handlers (fresh bindings and read model).
  const keyHandlersRef = useRef({ down: onKeyDown, up: onKeyUp });
  keyHandlersRef.current = { down: onKeyDown, up: onKeyUp };
  useEffect(() => {
    const down = (event: KeyboardEvent) => keyHandlersRef.current.down(event);
    const up = (event: KeyboardEvent) => keyHandlersRef.current.up(event);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  function targetAt(clientX: number, clientY: number): TileCoordinate | undefined {
    return sceneRef.current?.screenToTile(clientX, clientY, !placingDevice);
  }

  function emitAction(action: InputAction): void {
    if (action.kind === "zoom") {
      cameraRef.current?.cycleZoom(action.direction);
    }
    onActionRef.current(action);
  }

  /** The client only starts this affordance from an authority-rendered healthy focus; the kernel revalidates it. */
  function isHealthyPlantTarget(target: TileCoordinate | undefined): target is TileCoordinate {
    if (target === undefined) {
      return false;
    }
    return readModel.entities.some(entity => entity.kind === "plant" && Math.round(entity.anchor.x) === target.x && Math.round(entity.anchor.y) === target.y && !entity.stateToken?.startsWith("withered"));
  }

  function heldHealthyUproot(source: HeldHealthyUproot["source"], pointerId?: number): HeldHealthyUproot | undefined {
    const held = healthyUprootRef.current;
    if (held === null || held.source !== source || (pointerId !== undefined && held.pointerId !== pointerId)) {
      return undefined;
    }
    return held;
  }

  /** Start the server's two-second channel on press; a short release cancels before normal act is sent. */
  function beginHealthyUproot(
    source: HeldHealthyUproot["source"],
    target: TileCoordinate | undefined,
    pointerId?: number,
    startX?: number,
    startY?: number
  ): boolean {
    if (healthyUprootRef.current !== null || !isHealthyPlantTarget(target)) {
      return false;
    }
    const held: HeldHealthyUproot = { source, target, startedAt: inputNow(), ...(pointerId === undefined ? {} : { pointerId }), ...(startX === undefined ? {} : { startX }), ...(startY === undefined ? {} : { startY }) };
    healthyUprootRef.current = held;
    emitAction({ kind: "healthy-uproot", phase: "pressed", source, target });
    return true;
  }

  function cancelHealthyUproot(source: HeldHealthyUproot["source"], pointerId?: number): boolean {
    const held = heldHealthyUproot(source, pointerId);
    if (held === undefined) {
      return false;
    }
    healthyUprootRef.current = null;
    emitAction({ kind: "healthy-uproot", phase: "released", source: held.source, target: held.target });
    return true;
  }

  /** A short press is the ordinary contextual action; a full two-second hold lets the authority finish its channel. */
  function finishHealthyUproot(source: HeldHealthyUproot["source"], pointerId?: number, sendContextualOnShortRelease = false): boolean {
    const held = heldHealthyUproot(source, pointerId);
    if (held === undefined) {
      return false;
    }
    healthyUprootRef.current = null;
    if (inputNow() - held.startedAt >= HEALTHY_UPROOT_HOLD_MS) {
      return true;
    }
    emitAction({ kind: "healthy-uproot", phase: "released", source: held.source, target: held.target });
    if (sendContextualOnShortRelease) {
      emitAction({ kind: "contextual-act", phase: "pressed", source: held.source, target: held.target });
    }
    return true;
  }

  function movementVector(): { readonly x: number; readonly y: number } {
    let x = 0;
    let y = 0;
    for (const vector of pressedMovementKeysRef.current.values()) {
      x += vector.x;
      y += vector.y;
    }
    return {
      x: Math.max(-1, Math.min(1, x)),
      y: Math.max(-1, Math.min(1, y))
    };
  }

  function addTarget<T extends Extract<InputAction, { readonly kind: "contextual-act" | "target-tile" }>>(action: T, target: TileCoordinate | undefined): T {
    return (target === undefined ? action : { ...action, target }) as T;
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (isTextEntryTarget(event.target)) {
      return;
    }
    const action = normalizeKeyboardEvent(event, keyBindings);
    if (action === undefined) {
      return;
    }
    if (action.kind === "contextual-act" && isActivatableTarget(event.target)) {
      return;
    }
    event.preventDefault();
    if (action.kind === "move") {
      pressedMovementKeysRef.current.set(event.key.toLowerCase(), action.vector);
      emitAction({ ...action, vector: movementVector() });
      return;
    }
    if (action.kind === "parasol") {
      if (holdToToggleRef.current) {
        parasolHeldRef.current = !parasolHeldRef.current;
        emitAction({ ...action, phase: parasolHeldRef.current ? "pressed" : "released" });
        return;
      }
      parasolHeldRef.current = true;
    }
    if (action.kind === "contextual-act" && event.shiftKey && beginHealthyUproot("keyboard", readModel.focusedPlot?.target)) {
      return;
    }
    emitAction(action);
  }

  function onKeyUp(event: KeyboardEvent): void {
    const action = normalizeKeyboardEvent(event, keyBindings);
    if (action?.phase === "released") {
      if (action.kind === "contextual-act" && isActivatableTarget(event.target)) {
        return;
      }
      event.preventDefault();
      if (action.kind === "move") {
        pressedMovementKeysRef.current.delete(event.key.toLowerCase());
        emitAction({ ...action, vector: movementVector() });
        return;
      }
      if (action.kind === "parasol") {
        if (holdToToggleRef.current) {
          return;
        }
        parasolHeldRef.current = false;
      }
      if (action.kind === "contextual-act" && finishHealthyUproot("keyboard", undefined, true)) {
        return;
      }
      emitAction(action);
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    const source = event.pointerType === "touch" ? "touch" : "pointer";
    if (event.pointerType === "touch") {
      touchPointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (touchPointersRef.current.size === 2) {
        cancelHealthyUproot("touch");
        touchRef.current?.cancel();
        emitAction({ kind: "move", phase: "changed", source: "touch", vector: { x: 0, y: 0 } });
        const [first, second] = [...touchPointersRef.current.values()];
        if (first !== undefined && second !== undefined) {
          previousPinchDistanceRef.current = Math.hypot(first.x - second.x, first.y - second.y);
        }
        // A second finger during a drag is usually a pinch (or an accident), not an emote
        // request. The radial only opens after a short two-finger rest with no pinch zoom.
        cancelEmoteHold();
        emoteHoldTimerRef.current = window.setTimeout(() => {
          emoteHoldTimerRef.current = undefined;
          if (touchPointersRef.current.size === 2) {
            onActionRef.current({ kind: "emote", phase: "pressed", source: "touch" });
          }
        }, EMOTE_TWO_FINGER_HOLD_MS);
        return;
      }
      if (touchPointersRef.current.size > 2) return;
    }
    const target = targetAt(event.clientX, event.clientY);
    if ((event.shiftKey || removingPlants) && beginHealthyUproot(source, target, event.pointerId, event.clientX, event.clientY)) {
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (event.pointerType !== "touch") {
      return;
    }
    touchRef.current?.begin({ id: event.pointerId, x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>): void {
    const source = event.pointerType === "touch" ? "touch" : "pointer";
    const held = heldHealthyUproot(source, event.pointerId);
    if (held !== undefined) {
      const moved = Math.hypot(event.clientX - (held.startX ?? event.clientX), event.clientY - (held.startY ?? event.clientY));
      if (moved < HEALTHY_UPROOT_MOVE_TOLERANCE_PX) {
        return;
      }
      cancelHealthyUproot(source, event.pointerId);
      if (event.pointerType === "touch") {
        touchRef.current?.begin({ id: event.pointerId, x: held.startX ?? event.clientX, y: held.startY ?? event.clientY });
      }
    }
    if (event.pointerType !== "touch") {
      // Mouse hover previews the tile it would act on: the scene draws an immediate
      // client-side marker and the shell receives target-tile for its verb preview.
      const target = targetAt(event.clientX, event.clientY);
      sceneRef.current?.setHoverTile(target);
      emitAction(addTarget({ kind: "target-tile", phase: "changed", source: "pointer" }, target));
      return;
    }
    if (touchPointersRef.current.has(event.pointerId)) {
      touchPointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    if (touchPointersRef.current.size === 2) {
      const [first, second] = [...touchPointersRef.current.values()];
      const previous = previousPinchDistanceRef.current;
      if (first !== undefined && second !== undefined && previous !== null) {
        const current = Math.hypot(first.x - second.x, first.y - second.y);
        const gesture = touchRef.current?.pinch(previous, current);
        if (gesture !== undefined) {
          // The fingers are pinching: this is a zoom, so it must not also open the radial.
          cancelEmoteHold();
          for (const action of touchGestureToActions(gesture)) {
            emitAction(action);
          }
        }
        previousPinchDistanceRef.current = current;
      }
      return;
    }
    const gesture = touchRef.current?.move({ id: event.pointerId, x: event.clientX, y: event.clientY });
    if (gesture !== undefined) {
      for (const action of touchGestureToActions(gesture)) {
        if (action.kind === "contextual-act" && action.phase === "pressed" && !removingPlants) {
          emitAction(addTarget(action, targetAt(event.clientX, event.clientY)));
        } else if (action.kind !== "contextual-act") {
          emitAction(action);
        }
      }
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === "touch") {
      touchPointersRef.current.delete(event.pointerId);
      if (touchPointersRef.current.size < 2) {
        previousPinchDistanceRef.current = null;
        cancelEmoteHold();
      }
      if (finishHealthyUproot("touch", event.pointerId, !removingPlants)) {
        return;
      }
      const gesture = touchRef.current?.end({ id: event.pointerId, x: event.clientX, y: event.clientY });
      if (gesture !== undefined) {
        for (const action of touchGestureToActions(gesture)) {
          if (action.kind === "contextual-act" && !removingPlants) {
            emitAction(addTarget(action, targetAt(event.clientX, event.clientY)));
          } else if (action.kind !== "contextual-act") {
            emitAction(action);
          }
        }
      }
      return;
    }
    if (finishHealthyUproot("pointer", event.pointerId, !removingPlants) || removingPlants) {
      return;
    }
    const target = targetAt(event.clientX, event.clientY);
    const action = normalizePointerAction({ type: "tap", ...(target === undefined ? {} : { target }) });
    if (action !== undefined) {
      emitAction(action);
    }
  }

  function onPointerLeave(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === "touch") {
      return;
    }
    sceneRef.current?.setHoverTile(undefined);
    emitAction({ kind: "target-tile", phase: "changed", source: "pointer" });
  }

  function onPointerCancel(event: ReactPointerEvent<HTMLDivElement>): void {
    if (event.pointerType === "touch") {
      touchPointersRef.current.delete(event.pointerId);
      if (touchPointersRef.current.size < 2) {
        previousPinchDistanceRef.current = null;
        cancelEmoteHold();
      }
      cancelHealthyUproot("touch", event.pointerId);
      touchRef.current?.cancel();
      emitAction({ kind: "move", phase: "changed", source: "touch", vector: { x: 0, y: 0 } });
      return;
    }
    cancelHealthyUproot("pointer", event.pointerId);
  }

  return (
    <div
      ref={hostRef}
      className="game-canvas-shell"
      data-requested-backend="pixi"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
      onContextMenu={event => event.preventDefault()}
      aria-label="Interactive Plantboy garden. Use the accessible status mirror for critical state."
    >
      <div className="game-canvas__touch-hint" aria-hidden="true">Drag to move · tap a plot to act</div>
    </div>
  );
}
