export type PageLifecycleState = "active" | "suspended" | "reconnecting";
export type PageLifecycleListener = (state: PageLifecycleState) => void;

export class PageLifecycleController {
  readonly #listener: PageLifecycleListener;
  #state: PageLifecycleState = "active";
  #attached = false;
  readonly #onVisibility = (): void => {
    if (document.visibilityState === "hidden") {
      this.setState("suspended");
    } else if (this.#state === "suspended") {
      this.setState("reconnecting");
    }
  };
  readonly #onPageHide = (): void => this.setState("suspended");
  readonly #onPageShow = (): void => this.setState("reconnecting");

  constructor(listener: PageLifecycleListener) {
    this.#listener = listener;
  }

  get state(): PageLifecycleState {
    return this.#state;
  }

  attach(): void {
    if (this.#attached) {
      return;
    }
    document.addEventListener("visibilitychange", this.#onVisibility);
    window.addEventListener("pagehide", this.#onPageHide);
    window.addEventListener("pageshow", this.#onPageShow);
    this.#attached = true;
  }

  detach(): void {
    if (!this.#attached) {
      return;
    }
    document.removeEventListener("visibilitychange", this.#onVisibility);
    window.removeEventListener("pagehide", this.#onPageHide);
    window.removeEventListener("pageshow", this.#onPageShow);
    this.#attached = false;
  }

  markConnected(): void {
    this.setState("active");
  }

  markDisconnected(): void {
    this.setState("reconnecting");
  }

  private setState(state: PageLifecycleState): void {
    if (this.#state === state) {
      return;
    }
    this.#state = state;
    this.#listener(state);
  }
}
