export type AnnouncementPriority = "polite" | "assertive";

export interface CriticalCanvasState {
  readonly focusedPlot?: string;
  readonly contextualVerb?: string;
  readonly quota?: string;
  readonly generation?: number;
  readonly vitality?: string;
  readonly activeHazards: readonly string[];
  readonly urgentOffScreenTargets: number;
}

function stateText(state: CriticalCanvasState): string {
  const parts = [
    state.focusedPlot,
    state.contextualVerb === undefined ? undefined : `Action: ${state.contextualVerb}`,
    state.quota === undefined ? undefined : `Quota ${state.quota}`,
    state.generation === undefined ? undefined : `Generation ${state.generation}`,
    state.vitality === undefined ? undefined : `Vitality ${state.vitality}`,
    state.activeHazards.length === 0 ? undefined : `Hazards: ${state.activeHazards.join(", ")}`,
    state.urgentOffScreenTargets === 0 ? undefined : `${state.urgentOffScreenTargets} urgent target${state.urgentOffScreenTargets === 1 ? "" : "s"} off screen`
  ];
  return parts.filter((part): part is string => part !== undefined).join(". ");
}

export class AccessibilityMirror {
  readonly #element: HTMLElement;

  constructor(element: HTMLElement) {
    this.#element = element;
    element.setAttribute("role", "region");
    element.setAttribute("aria-label", "Garden status mirror");
    element.tabIndex = 0;
  }

  update(state: CriticalCanvasState): void {
    this.#element.textContent = stateText(state);
  }
}

export class LiveRegionAnnouncer {
  readonly #polite: HTMLElement;
  readonly #assertive: HTMLElement;
  readonly #throttleMs: number;
  #lastAnnouncedAt = 0;
  #pending: { text: string; priority: AnnouncementPriority } | undefined;
  #timer: number | undefined;

  constructor(polite: HTMLElement, assertive: HTMLElement, throttleMs = 900) {
    this.#polite = polite;
    this.#assertive = assertive;
    this.#throttleMs = Math.max(0, throttleMs);
    polite.setAttribute("aria-live", "polite");
    assertive.setAttribute("aria-live", "assertive");
    polite.setAttribute("aria-atomic", "true");
    assertive.setAttribute("aria-atomic", "true");
  }

  announce(text: string, priority: AnnouncementPriority = "polite"): void {
    const normalized = text.trim();
    if (normalized.length === 0) {
      return;
    }
    const now = Date.now();
    if (priority === "assertive" || now - this.#lastAnnouncedAt >= this.#throttleMs) {
      this.publish(normalized, priority);
      return;
    }
    this.#pending = { text: normalized, priority };
    if (this.#timer === undefined) {
      this.#timer = window.setTimeout(() => {
        this.#timer = undefined;
        const pending = this.#pending;
        this.#pending = undefined;
        if (pending !== undefined) {
          this.publish(pending.text, pending.priority);
        }
      }, this.#throttleMs - (now - this.#lastAnnouncedAt));
    }
  }

  dispose(): void {
    if (this.#timer !== undefined) {
      window.clearTimeout(this.#timer);
      this.#timer = undefined;
    }
    this.#pending = undefined;
  }

  private publish(text: string, priority: AnnouncementPriority): void {
    this.#lastAnnouncedAt = Date.now();
    const target = priority === "assertive" ? this.#assertive : this.#polite;
    target.textContent = "";
    window.requestAnimationFrame(() => {
      target.textContent = text;
    });
  }
}
