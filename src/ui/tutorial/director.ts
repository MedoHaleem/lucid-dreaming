import { TUTORIAL_STEPS, triggerMatches, type StepTrigger, type TutorialStep } from "./script";

/**
 * DOM-free state machine for the Guided Tutorial.
 *
 * `TutorialDirector` owns the active step pointer and answers two questions
 * for the host/UI layer (tickets 03 + 04):
 *   1. "Given a host-reported trigger, should the tutorial advance?" — via
 *      `notify(trigger)` or the dedicated methods `manualNext()`,
 *      `actorPlayed(actorId)`, `promptOpened(kind)`, `cardPicked(cardId)`,
 *      `choicePicked(optionId)`, `roomOpened()`, `endTurnResolved()`,
 *      `upgradeChosen()`, `gameOver()`. Each returns `true` only when it
 *      advanced (or finished) the tutorial.
 *   2. "May the player do this right now?" — via `canClickActor(actorId)`,
 *      `canPickCard(cardId)`, `canChooseOption(optionId | null)`,
 *      `canClickEndTurn()`, `canClickLockedRoom()`, `canUseManualNext()`,
 *      `canGoBack()` and `shouldForceNonCancelable()`.
 *
 * Lifecycle
 * --------
 * - `new TutorialDirector(steps?)` loads `TUTORIAL_STEPS` by default and starts
 *   INACTIVE (`active === false`, `step === null`). It is safe to call every
 *   gate while inactive: all inputs are allowed, nothing nudges.
 * - `start()` resets to step 1 (active, not finished, nudge count 0) and emits
 *   a `start` event, even when called mid-run (replay = fresh run).
 * - A matching trigger advances to the next step and emits `advance`; the
 *   matching trigger on step 14 emits `finish` and marks the run `finished`
 *   and inactive. Triggers after stop/finish are ignored (return `false`, no
 *   event, no double-advance).
 * - `stop()` exits early: inactive, NOT finished, `step === null`, emits
 *   `stop`. It is idempotent. `start()` can be called again for a fresh run
 *   or `complete()` can mark the aborted run as concluded (`finished`).
 * - `complete()` finishes an active run in place (host called when the dream
 *   is over out-of-band) or marks a stopped run as finished; emits `finish`
 *   with `trigger: null`. Idempotent once finished.
 *
 * Gating rules
 * ------------
 * - While `active` and the current step is `strictGate`, an allowed input
 *   returns `true`; a disallowed one calls `nudge(reason)` (incrementing
 *   `nudgeCount`, remembering `lastNudgeReason`, emitting `nudge`) and returns
 *   `false`. Nudge reasons are stable strings: `"actor:<id>"`, `"card:<id>"`,
 *   `"option:<id>"`, `"cancel"` (for a `null`/Back answer), `"end-turn"`,
 *   `"locked-room"`, `"manual-next"`. `nudge()` itself defaults to
 *   `"off-script"`.
 * - Inactive (before start / stopped / finished) and free-play steps
 *   (`strictGate === false` or `allowedInput.freePlay === true`) allow every
 *   input (`true`) and never nudge.
 * - `allowAnyUpgrade` (step 13) allows any `canChooseOption` id — the first
 *   dialog's `"upgrade"` / `"act"` / `"ally"`, any ability id, or any future
 *   option — and allows `null` (Back). Other strict steps allow only their
 *   listed `choiceOptionIds`; `null` is rejected with a `"cancel"` nudge.
 * - `shouldForceNonCancelable()` is exactly `active && currentStep.strictGate`
 *   (true on steps 1-13, false on 14 and inactive). It is the default policy
 *   for scripted pickers/choice dialogs. The ONE exception is Back on the
 *   step-13 ability list: `canGoBack()` is a pure predicate (never nudges)
 *   that is `true` on step 13 (`allowAnyUpgrade`) and on inactive/free-play
 *   steps, `false` on the other gated steps. Host glue should compute:
 *
 *       const cancelable = !director.shouldForceNonCancelable() || director.canGoBack();
 *
 *   `canChooseOption(null)` independently enforces the same rule and nudges
 *   when Back is attempted on a non-upgrade strict step.
 *
 * Subscribing
 * -----------
 * `onChange(listener)` (alias `subscribe(listener)`) registers a listener and
 * returns an unsubscribe function. Every state change calls it synchronously
 * with a `TutorialDirectorEvent` whose `state` is the full snapshot
 * (`active`, `finished`, `index`, `stepNumber`, `total`, `step`,
 * `nudgeCount`, `lastNudgeReason`):
 *
 *   - `{ type: "start", state }`
 *   - `{ type: "advance", state, previousStepId, trigger }`
 *   - `{ type: "finish", state, trigger }` (trigger is null for `complete()`)
 *   - `{ type: "stop", state }`
 *   - `{ type: "nudge", state, reason, count }`
 *
 * The overlay renders `state.step` (null when inactive) on start/advance and
 * pulses the coach panel on `nudge`; it removes itself on stop/finish. The
 * director never touches the DOM or the engine.
 *
 * Host wiring notes (ticket 04, from flow-validation.md)
 * ------------------------------------------------------
 * - Emit `ACTOR_PLAYED` only after `play(actorId)` resolves — never on click.
 *   Emit `END_TURN_RESOLVED` after `endTurn()` resolves (summaries dismissed).
 * - The step-6 refresh prompt ("A bright vision. Refresh 1 ability.") opens
 *   inside `play("ability:challenge")` and must be AUTO-ANSWERED by the host
 *   (`ability:embrace` works) without consulting `canPickCard`; do not call
 *   `promptOpened("board")` for it, and advance only via
 *   `actorPlayed("ability:challenge")` after `play` resolves.
 * - `PROMPT_OPENED("upgrade")` is derived from the `chooseOption` request
 *   titled "You grow stronger" (the engine has no upgrade prompt kind). A
 *   re-opened "You grow stronger" after Back is stale on step 13 and ignored.
 *   Emit `UPGRADE_CHOSEN` only after the upgrade flow completes (an ability is
 *   chosen, or `act`/`ally` is chosen), never for Back.
 * - Step 14 (`GAME_OVER`) may begin at the `upgradeChosen` cue before the home
 *   round exists; its copy is generic and it is ungated, so input is allowed
 *   immediately. Emit `gameOver()` when `state.over` becomes true.
 * - All summary dialogs (`present({type:"summary"})`) still need auto-dismiss
 *   in the browser host; the director does not see engine events.
 */

/** Snapshot of the director's public state. `step` is null whenever inactive. */
export interface TutorialDirectorState {
  active: boolean;
  finished: boolean;
  /** 0-based cursor of the current (or last) step. */
  index: number;
  /** 1-based number of the active step, or 0 when inactive. */
  stepNumber: number;
  total: number;
  /** The active step, or null before start / after stop / after finish. */
  step: TutorialStep | null;
  /** Nudges recorded in the current run; reset by `start()`. */
  nudgeCount: number;
  /** Most recent nudge reason in the current run; cleared by start/stop/finish. */
  lastNudgeReason: string | null;
}

/** Notifications delivered to `onChange` / `subscribe` listeners. */
export type TutorialDirectorEvent =
  | { type: "start"; state: TutorialDirectorState }
  | {
      type: "advance";
      state: TutorialDirectorState;
      /** Id of the step that was just completed. */
      previousStepId: string;
      /** The trigger that matched `advanceOn`. */
      trigger: StepTrigger;
    }
  | {
      type: "finish";
      state: TutorialDirectorState;
      /** The matching trigger, or null when finished via `complete()`. */
      trigger: StepTrigger | null;
    }
  | { type: "stop"; state: TutorialDirectorState }
  | { type: "nudge"; state: TutorialDirectorState; reason: string; count: number };

export type TutorialChangeListener = (event: TutorialDirectorEvent) => void;

/** Alias kept for consumers that prefer the word "subscribe". */
export type TutorialDirectorListener = TutorialChangeListener;

export class TutorialDirector {
  private readonly _steps: readonly TutorialStep[];
  private _active = false;
  private _finished = false;
  private _index = 0;
  private _nudgeCount = 0;
  private _lastNudgeReason: string | null = null;
  private readonly _listeners = new Set<TutorialChangeListener>();

  constructor(steps: readonly TutorialStep[] = TUTORIAL_STEPS) {
    if (steps.length === 0) throw new Error("TutorialDirector requires at least one step");
    this._steps = [...steps];
  }

  // ── Read-only state ───────────────────────────────────────────────────────

  get active(): boolean {
    return this._active;
  }

  get finished(): boolean {
    return this._finished;
  }

  /** 0-based index of the current (or last) step. */
  get index(): number {
    return this._index;
  }

  /** Alias of `index`. */
  get stepIndex(): number {
    return this._index;
  }

  get total(): number {
    return this._steps.length;
  }

  /** 1-based number of the active step, or 0 when inactive. */
  get stepNumber(): number {
    return this._active ? this._index + 1 : 0;
  }

  /** The active step, or null before start / after stop / after finish. */
  get currentStep(): TutorialStep | null {
    if (!this._active) return null;
    return this._steps[this._index] ?? null;
  }

  /** Alias of `currentStep`. */
  get step(): TutorialStep | null {
    return this.currentStep;
  }

  get nudgeCount(): number {
    return this._nudgeCount;
  }

  get lastNudgeReason(): string | null {
    return this._lastNudgeReason;
  }

  /** Fresh, immutable-by-convention snapshot of the whole state. */
  get state(): TutorialDirectorState {
    return {
      active: this._active,
      finished: this._finished,
      index: this._index,
      stepNumber: this._active ? this._index + 1 : 0,
      total: this._steps.length,
      step: this.currentStep,
      nudgeCount: this._nudgeCount,
      lastNudgeReason: this._lastNudgeReason,
    };
  }

  // ── Subscriptions ────────────────────────────────────────────────────────

  /**
   * Register a listener for start / advance / finish / stop / nudge.
   * Returns an unsubscribe function. Listener exceptions propagate to the
   * caller of the trigger/gate that emitted the event.
   */
  onChange(listener: TutorialChangeListener): () => void {
    this._listeners.add(listener);
    return () => {
      this._listeners.delete(listener);
    };
  }

  /** Alias of `onChange`. */
  subscribe(listener: TutorialChangeListener): () => void {
    return this.onChange(listener);
  }

  private emit(event: TutorialDirectorEvent): void {
    for (const listener of [...this._listeners]) listener(event);
  }

  // ── Lifecycle ────────────────────────────────────────────────────────────

  /** Reset to step 1, active and not finished, then notify listeners. */
  start(): void {
    this._active = true;
    this._finished = false;
    this._index = 0;
    this._nudgeCount = 0;
    this._lastNudgeReason = null;
    this.emit({ type: "start", state: this.state });
  }

  /**
   * Exit the tutorial early: inactive, not finished, current step cleared.
   * Idempotent (no event when already inactive). No trigger can advance a
   * stopped run. Use `start()` to replay or `complete()` to mark it finished.
   */
  stop(): void {
    if (!this._active) return;
    this._active = false;
    this._lastNudgeReason = null;
    this.emit({ type: "stop", state: this.state });
  }

  /**
   * Conclude the tutorial even without the final `GAME_OVER` trigger (host
   * saw the dream end out-of-band, or the run is being closed). Marks the run
   * finished + inactive and emits `finish` with `trigger: null`. Idempotent
   * once finished; `start()` resets it for a replay.
   */
  complete(): void {
    if (this._finished) return;
    this.finishRun(null);
  }

  private finishRun(trigger: StepTrigger | null): void {
    this._active = false;
    this._finished = true;
    this._lastNudgeReason = null;
    this.emit({ type: "finish", state: this.state, trigger });
  }

  // ── Triggers ─────────────────────────────────────────────────────────────

  /**
   * The single generic trigger entry point. Advances (or finishes) only when
   * the run is active and `trigger` matches the current step's `advanceOn`
   * (including its actorId / kind / cardId / optionId payload). Returns true
   * iff it advanced or finished. Stale/wrong triggers are ignored silently.
   */
  notify(trigger: StepTrigger): boolean {
    if (!this._active) return false;
    const step = this._steps[this._index];
    if (!step) return false;
    if (!triggerMatches(step.advanceOn, trigger)) return false;
    if (this._index >= this._steps.length - 1) {
      this.finishRun(trigger);
      return true;
    }
    const previousStepId = step.id;
    this._index += 1;
    this.emit({ type: "advance", state: this.state, previousStepId, trigger });
    return true;
  }

  /** "Continue →" / Enter / Space on info-only steps 1 and 11. */
  manualNext(): boolean {
    return this.notify({ type: "MANUAL_NEXT" });
  }

  /** Call after `dream.play(actorId)` resolves successfully (never on click). */
  actorPlayed(actorId: string): boolean {
    return this.notify({ type: "ACTOR_PLAYED", actorId });
  }

  /**
   * Call when an engine prompt opens: pickOnBoard → "board", pickFromFan →
   * "fan", chooseOption → "choice", "You grow stronger" → "upgrade". Do not
   * call for the auto-answered step-6 refresh prompt.
   */
  promptOpened(kind: "board" | "fan" | "choice" | "upgrade"): boolean {
    return this.notify({ type: "PROMPT_OPENED", kind });
  }

  /** Call when a board/fan picker answer is chosen (schema-complete trigger). */
  cardPicked(cardId: string): boolean {
    return this.notify({ type: "CARD_PICKED", cardId });
  }

  /** Call when a choice-modal option is picked (schema-complete trigger). */
  choicePicked(optionId: string): boolean {
    return this.notify({ type: "CHOICE_PICKED", optionId });
  }

  /** Call after `dream.openLockedRoom()` resolves (schema-complete trigger). */
  roomOpened(): boolean {
    return this.notify({ type: "ROOM_OPENED" });
  }

  /** Call after `dream.endTurn()` resolves, including the Dark Turn/summaries. */
  endTurnResolved(): boolean {
    return this.notify({ type: "END_TURN_RESOLVED" });
  }

  /** Call once the upgrade flow completes (ability chosen, or act/ally chosen; never Back). */
  upgradeChosen(): boolean {
    return this.notify({ type: "UPGRADE_CHOSEN" });
  }

  /** Call when the dream is over (`state.over === true`); finishes the tutorial on step 14. */
  gameOver(): boolean {
    return this.notify({ type: "GAME_OVER" });
  }

  // ── Nudge / coach pulse ──────────────────────────────────────────────────

  /**
   * Pulse the coach panel: increment `nudgeCount`, remember the reason and
   * notify subscribers with `{type:"nudge", reason, count, state}`. Unconditional
   * (gates only call it for disallowed input while strict-gated; free play and
   * inactive input never reach it).
   */
  nudge(reason = "off-script"): void {
    this._nudgeCount += 1;
    this._lastNudgeReason = reason;
    this.emit({ type: "nudge", state: this.state, reason, count: this._nudgeCount });
  }

  /** Alias of `nudge(reason)` for host/overlay call sites that talk about the coach panel. */
  nudgeCoachPanel(reason = "off-script"): void {
    this.nudge(reason);
  }

  // ── Gating predicates ────────────────────────────────────────────────────

  /**
   * Shared gate: inactive or non-strict/free-play steps allow everything with
   * no nudge; strict steps return `allowed`, otherwise nudge and return false.
   */
  private gate(allowed: boolean, reason: string): boolean {
    if (!this._active) return true;
    const step = this._steps[this._index];
    if (!step) return true;
    if (!step.strictGate || step.allowedInput.freePlay === true) return true;
    if (allowed) return true;
    this.nudge(reason);
    return false;
  }

  /** May the player click this actor (ability or recruited ally) now? */
  canClickActor(actorId: string): boolean {
    const step = this._active ? this.currentStep : null;
    const allowed = step?.allowedInput.actorIds?.includes(actorId) ?? false;
    return this.gate(allowed, `actor:${actorId}`);
  }

  /** May the player pick this card in the open board/fan picker now? */
  canPickCard(cardId: string): boolean {
    const step = this._active ? this.currentStep : null;
    const allowed = step?.allowedInput.pickCardIds?.includes(cardId) ?? false;
    return this.gate(allowed, `card:${cardId}`);
  }

  /**
   * May the player pick this option in the open choice modal? `null` means
   * Back / Cancel: allowed on step 13 (`allowAnyUpgrade`) and when not gated,
   * rejected with a "cancel" nudge on other strict steps.
   */
  canChooseOption(optionId: string | null): boolean {
    const step = this._active ? this.currentStep : null;
    let allowed = false;
    if (step) {
      const input = step.allowedInput;
      allowed =
        input.allowAnyUpgrade === true ||
        (optionId !== null && (input.choiceOptionIds?.includes(optionId) ?? false));
    }
    return this.gate(allowed, optionId === null ? "cancel" : `option:${optionId}`);
  }

  /** May the player click End Turn now? (steps 7 and 10, plus free play/inactive) */
  canClickEndTurn(): boolean {
    const step = this._active ? this.currentStep : null;
    return this.gate(step?.allowedInput.allowEndTurn === true, "end-turn");
  }

  /** May the player open the Locked Room now? (no scripted step allows it) */
  canClickLockedRoom(): boolean {
    const step = this._active ? this.currentStep : null;
    return this.gate(step?.allowedInput.allowUnlockRoom === true, "locked-room");
  }

  /** May the player press Continue / Enter / Space to advance an info step now? */
  canUseManualNext(): boolean {
    const step = this._active ? this.currentStep : null;
    return this.gate(step?.allowedInput.manualNext === true, "manual-next");
  }

  /**
   * Pure predicate (never nudges): may the upgrade flow be sent Back right
   * now? While gated, only step 13 (`allowAnyUpgrade`) allows Back. When not
   * gated (inactive / free play) Back is allowed by default so host code can
   * write `!shouldForceNonCancelable() || canGoBack()` on every prompt.
   */
  canGoBack(): boolean {
    if (!this._active) return true;
    const step = this._steps[this._index];
    if (!step) return true;
    if (!step.strictGate || step.allowedInput.freePlay === true) return true;
    return step.allowedInput.allowAnyUpgrade === true;
  }

  /**
   * True exactly when `active && currentStep.strictGate` (steps 1-13; false on
   * step 14 and when inactive). Hosts use it to force `cancelable: false` on
   * scripted prompts, except where `canGoBack()` is true (step 13 Back).
   */
  shouldForceNonCancelable(): boolean {
    if (!this._active) return false;
    const step = this._steps[this._index];
    return step?.strictGate === true;
  }
}
