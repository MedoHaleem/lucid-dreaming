/** Steps that Back can take in a row without a click in between. */
const DEPTH = 3;

const depthOf = (state: unknown): number =>
  Number((state as { lucidDreaming?: number } | null)?.lucidDreaming) || 0;

/**
 * Makes the browser's Back button go one step back inside the game. It keeps a
 * few entries of its own in the history while there is somewhere to go back to.
 *
 * Browsers skip entries that a page adds without the player touching it, so
 * every entry is added during a click or a key press, never in answer to Back.
 */
export class BackGuard {
  private held = false;
  /** How many of its own entries lie behind the current one. */
  private depth = depthOf(history.state);

  /** `onBack` answers whether there is still something left to go back from. */
  constructor(private readonly onBack: () => boolean) {
    window.addEventListener("popstate", this.onPop);
    window.addEventListener("pointerup", this.add);
    window.addEventListener("keydown", this.add);
  }

  /** From here on Back belongs to the game. To be called during a click. */
  hold(): void {
    if (this.held) return;
    this.held = true;
    this.add();
  }

  /** Gives the entries back, so Back leaves the page again. */
  release(): void {
    if (!this.held) return;
    this.held = false;
    if (this.depth > 0) history.go(-this.depth);
    this.depth = 0;
  }

  dispose(): void {
    window.removeEventListener("popstate", this.onPop);
    window.removeEventListener("pointerup", this.add);
    window.removeEventListener("keydown", this.add);
  }

  private readonly add = (): void => {
    if (!this.held || this.depth >= DEPTH) return;
    try {
      history.pushState({ lucidDreaming: this.depth + 1 }, "");
      this.depth += 1;
    } catch {
      // Without a history of its own the Back button leaves the page, as before.
    }
  };

  private readonly onPop = (event: PopStateEvent): void => {
    const depth = depthOf(event.state);
    const back = depth < this.depth;
    this.depth = depth;
    if (this.held && back && !this.onBack()) this.release();
  };
}
