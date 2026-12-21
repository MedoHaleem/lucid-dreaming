/**
 * The deterministic 14-step Guided Tutorial script ("The First Dream").
 *
 * This module is pure data plus a pure trigger matcher: no DOM, no engine
 * imports. `director.ts` consumes it to answer gating questions and advance
 * steps; the overlay (ticket 03) renders `stepLabel`, `title`, `bodyHtml`,
 * `dockPosition`, `spotlightSelectors`; the app/host glue (ticket 04) emits the
 * triggers.
 *
 * Trigger contract
 * ----------------
 * A step advances only when the host reports a `StepTrigger` equal to its
 * `advanceOn` (see `triggerMatches`):
 *   - `ACTOR_PLAYED` fires after `dream.play(actorId)` resolves successfully,
 *     never when it starts, so a step never advances while its picker is open.
 *   - `PROMPT_OPENED.kind` is derived by the host from the engine request:
 *     pickOnBoard → "board", pickFromFan → "fan", chooseOption → "choice",
 *     and the upgrade offer "You grow stronger" → "upgrade" (the engine has no
 *     upgrade prompt kind of its own).
 *   - `CARD_PICKED` / `CHOICE_PICKED` are emitted when a picker answer is
 *     chosen. The 14 scripted steps do not advance on them directly (they
 *     advance on the resolved action or the opened prompt), but the schema
 *     supports them and the director implements them for custom scripts.
 *   - `END_TURN_RESOLVED` fires after `dream.endTurn()` (including the dark
 *     phase and any summaries) resolves; `GAME_OVER` fires when `state.over`
 *     becomes true; `UPGRADE_CHOSEN` fires only after the whole upgrade flow
 *     completes (after an ability is upgraded, or act/ally is chosen — never
 *     for Back); `ROOM_OPENED` fires after `openLockedRoom()` resolves.
 *
 * Flow adaptations confirmed against the real engine (see
 * docs/guided-tutorial-qa.md and the flow tests):
 *   - Step 6's "A bright vision. Refresh 1 ability." board prompt opens INSIDE
 *     `play("ability:challenge")` with candidates `fight`/`embrace`. It is
 *     auto-answered by the host layer (ticket 04) and is deliberately NOT part
 *     of Step 6's `allowedInput`; Step 6 only allows `ability:challenge` and
 *     advances on the resolved `ACTOR_PLAYED`.
 *   - Step 10 is informational about the Locked Room: the preset deals no card
 *     there (normal dreams start with some), so the copy mentions the rule and
 *     the three real Contests but only asks the player to End Turn.
 *   - Step 13 allows any upgrade option (including the ability-list ids and
 *     the first dialog's "upgrade"/"act"/"ally") and Back (`null`); see
 *     `TutorialDirector.canGoBack()`.
 *   - Step 14 is ungated free play (`strictGate: false`, `allowedInput.freePlay`)
 *     and ends on `GAME_OVER`.
 */

/** The kinds of engine prompt that can satisfy a `PROMPT_OPENED` trigger. */
export type PromptKind = "board" | "fan" | "choice" | "upgrade";

/** A host-reported event that may advance the tutorial. */
export type StepTrigger =
  | { type: "MANUAL_NEXT" } // Info callout with "Next ->" button
  | { type: "ACTOR_PLAYED"; actorId: string } // Fires when play(actorId) resolves
  | { type: "PROMPT_OPENED"; kind: PromptKind }
  | { type: "CARD_PICKED"; cardId: string } // Fires when a target card is clicked in a board/fan picker
  | { type: "CHOICE_PICKED"; optionId: string } // Fires when an option is picked in an ask() modal
  | { type: "ROOM_OPENED" } // Fires when openLockedRoom() resolves
  | { type: "END_TURN_RESOLVED" } // Fires after endTurn() + the Dark Turn completes
  | { type: "UPGRADE_CHOSEN" } // Fires after an ability upgrade is picked (or act/ally is chosen)
  | { type: "GAME_OVER" }; // Fires when state.over === true

/** Inputs the active step permits. Omitted keys mean "not allowed". */
export interface TutorialAllowedInput {
  manualNext?: boolean;
  /** Allowed actor ids: `ability:<key>` or a recruited `ally:<id>`. */
  actorIds?: string[];
  /** Allowed card ids inside a board/fan picker. */
  pickCardIds?: string[];
  /** Allowed option ids inside a choice modal. */
  choiceOptionIds?: string[];
  allowEndTurn?: boolean;
  allowUnlockRoom?: boolean;
  /** Step 13: every upgrade choice (and Back) is allowed. */
  allowAnyUpgrade?: boolean;
  /** Step 14: the board is ungated; every input is allowed and nothing nudges. */
  freePlay?: boolean;
}

export interface TutorialStep {
  /** Stable kebab-case id, safe to use as a DOM/analytics key. */
  id: string;
  scene: 1 | 2 | 3;
  /** Human label, e.g. "Step 3 of 14". */
  stepLabel: string;
  /** Short coach-panel header (plain text). */
  title: string;
  /** 1-2 sentence instruction with bolded keywords (static, trusted HTML). */
  bodyHtml: string;
  /** Keeps the coach panel off the active interaction zone. */
  dockPosition: "top" | "bottom";
  /** True for steps 1-13; false for step 14 (Free Final Turn). */
  strictGate: boolean;
  /** CSS selectors that receive `.tutorial-focus`; empty on step 14. */
  spotlightSelectors: string[];
  allowedInput: TutorialAllowedInput;
  advanceOn: StepTrigger;
}

export const TUTORIAL_STEP_COUNT = 14;

/** Fills in the ordinal label so the step numbers cannot drift from the order. */
function defineStep(ordinal: number, step: Omit<TutorialStep, "stepLabel">): TutorialStep {
  return { ...step, stepLabel: `Step ${ordinal} of ${TUTORIAL_STEP_COUNT}` };
}

/**
 * The 14 steps, in order. Each `advanceOn` is the single trigger that moves the
 * director past this step; see the module header for the exact semantics.
 */
export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  // ── Scene 1: the bright Tree house ────────────────────────────────────────
  defineStep(1, {
    id: "welcome",
    scene: 1,
    title: "Welcome to Lucid Dreaming",
    bodyHtml:
      "Cards that enter your <b>Memory</b> decide how you wake. Aim to finish with more <b>Bright</b> points than <b>Dark</b> points.",
    dockPosition: "bottom",
    strictGate: true,
    spotlightSelectors: ["#score-hud", "#memory-zone"],
    allowedInput: { manualNext: true },
    advanceOn: { type: "MANUAL_NEXT" },
  }),
  defineStep(2, {
    id: "action-points-embrace",
    scene: 1,
    title: "Action Points & Embrace",
    bodyHtml:
      "You have <b>3 Actions (AP)</b> each turn. Click <b>Embrace</b> (<b>1 AP</b>) to save a bright memory before it slips away.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ["#ap-counter", '[data-actor-id="ability:embrace"]'],
    allowedInput: { actorIds: ["ability:embrace"] },
    advanceOn: { type: "PROMPT_OPENED", kind: "board" },
  }),
  defineStep(3, {
    id: "claim-the-memory",
    scene: 1,
    title: "Claim the Memory",
    bodyHtml:
      "The <b>Score Preview</b> shows <b>+6 Bright</b> for this card, and taking it wins the <b>Memories Contest (+5)</b> — <b>+11 Bright</b> in all. Click the <b>Bright Memory (6)</b> to lock it into your Memory; <b>Embrace</b> then rests for 2 turns.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ['[data-card-id="bmem:5"]', ".score-preview-badge"],
    allowedInput: { pickCardIds: ["bmem:5"] },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ability:embrace" },
  }),
  defineStep(4, {
    id: "push-back-threats",
    scene: 1,
    title: "Push Back Threats",
    bodyHtml:
      "Enemies act against you at the end of your turn. Click <b>Fight</b> (<b>1 AP</b>) to confront the <b>Enemy</b> in this scene.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ['[data-actor-id="ability:fight"]'],
    allowedInput: { actorIds: ["ability:fight"] },
    advanceOn: { type: "PROMPT_OPENED", kind: "board" },
  }),
  defineStep(5, {
    id: "target-the-enemy",
    scene: 1,
    title: "Target the Enemy",
    bodyHtml:
      "Select <b>the Enemy</b> to drive it out of the current scene. <b>Fight</b> pushes it to the bottom of the <b>Visions</b> deck.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ['[data-card-id="enemy:roommate"]'],
    allowedInput: { pickCardIds: ["enemy:roommate"] },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ability:fight" },
  }),
  defineStep(6, {
    id: "challenge-the-unknown",
    scene: 1,
    title: "Challenge the Unknown",
    bodyHtml:
      "With your final <b>1 AP</b>, click <b>Challenge</b> to draw a hidden card from the <b>Visions</b> deck into the scene. A <b>Bright</b> reveal refreshes one resting ability.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ['[data-actor-id="ability:challenge"]'],
    // The refresh prompt raised inside Challenge is auto-answered by the host
    // layer; it is intentionally not an allowed user input on this step.
    allowedInput: { actorIds: ["ability:challenge"] },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ability:challenge" },
  }),
  defineStep(7, {
    id: "the-dark-turn",
    scene: 1,
    title: "The Dark Turn",
    bodyHtml:
      "You have <b>0 AP</b> left. Click <b>End Turn</b> — any <b>Dark</b> cards left in the scene will resolve from highest value to lowest, and resting abilities recover by <b>1</b>.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ["#end-turn-btn"],
    allowedInput: { allowEndTurn: true },
    advanceOn: { type: "END_TURN_RESOLVED" },
  }),

  // ── Scene 2: the Tree house's second round, recruiting and banishing ──────
  defineStep(8, {
    id: "companions-in-the-dream",
    scene: 2,
    title: "Companions in the Dream",
    bodyHtml:
      "Allies bring unique powers. Click <b>Ask for Help</b> (<b>1 AP</b>), choose <b>your Guardian Angel</b> in the scene, and <b>Recruit</b> it into your Ally Slot.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ['[data-actor-id="ability:help"]'],
    allowedInput: {
      actorIds: ["ability:help"],
      pickCardIds: ["ally:angel"],
      choiceOptionIds: ["recruit"],
    },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ability:help" },
  }),
  defineStep(9, {
    id: "use-your-allies-power",
    scene: 2,
    title: "Use Your Ally's Power",
    bodyHtml:
      "Recruited allies act just like core abilities! Click your <b>Recruited Ally</b> (<b>1 AP</b>), <b>your Guardian Angel</b>, then pick the dark <b>Health Issues</b> card to banish it.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ['[data-actor-id="ally:angel"]'],
    allowedInput: { actorIds: ["ally:angel"], pickCardIds: ["dmem:3"] },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ally:angel" },
  }),
  defineStep(10, {
    id: "contests-and-the-locked-room",
    scene: 2,
    title: "Contests & The Locked Room",
    bodyHtml:
      "The game has <b>three Contests</b> — <b>Allies and enemies</b>, <b>Memories</b>, and <b>Places</b> — and winning each awards <b>+5 bonus points</b>. Most dreams also start with cards in the <b>Locked Room</b>: opening it brings them all into the scene, dark ones too, and refreshes 1 ability. This one is empty, so click <b>End Turn</b> to move on to the next place.",
    // The highlighted contest bar spans the full width at the top.
    dockPosition: "bottom",
    strictGate: true,
    spotlightSelectors: ["#locked-room-zone", "#contest-hud"],
    allowedInput: { allowEndTurn: true },
    advanceOn: { type: "END_TURN_RESOLVED" },
  }),

  // ── Scene 3: the dark Hell, the fear, Run, upgrade, final home ────────────
  defineStep(11, {
    id: "your-worst-fear",
    scene: 3,
    title: "YOUR WORST FEAR!",
    bodyHtml:
      "If a scene ends while <b>YOUR WORST FEAR</b> is still here, the dream ends immediately in defeat. Read on to learn how to escape it.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ['[data-card-id="fear:worst"]'],
    allowedInput: { manualNext: true },
    advanceOn: { type: "MANUAL_NEXT" },
  }),
  defineStep(12, {
    id: "escape-to-grow-stronger",
    scene: 3,
    title: "Escape to Grow Stronger",
    bodyHtml:
      "You don't have to fight every threat head-on. Click <b>Run</b> (<b>1 AP</b>) to flee this location and escape <b>YOUR WORST FEAR</b>!",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: ['[data-actor-id="ability:run"]'],
    allowedInput: { actorIds: ["ability:run"] },
    advanceOn: { type: "PROMPT_OPENED", kind: "upgrade" },
  }),
  defineStep(13, {
    id: "permanent-upgrade",
    scene: 3,
    title: "Permanent Upgrade!",
    bodyHtml:
      "Every time you escape <b>YOUR WORST FEAR</b>, you grow stronger permanently. Choose <b>any upgrade you like</b> — evolve a core ability, add an ally slot or gain +1 action.",
    dockPosition: "top",
    strictGate: true,
    spotlightSelectors: [".upgrade-modal"],
    allowedInput: { allowAnyUpgrade: true },
    advanceOn: { type: "UPGRADE_CHOSEN" },
  }),
  defineStep(14, {
    id: "final-scene-free-play",
    scene: 3,
    title: "Final Scene — Free Play!",
    // The exploration report notes an upgraded Run is still resting here and
    // act/ally upgrades are not abilities, so this copy promises free play
    // with whatever the player has instead of "use your upgraded ability".
    bodyHtml:
      "These are the last visions of your first dream. Play freely with your abilities, then click <b>End Turn</b> to wake up and see your score!",
    dockPosition: "top",
    strictGate: false,
    spotlightSelectors: [],
    allowedInput: { freePlay: true },
    advanceOn: { type: "GAME_OVER" },
  }),
];

/**
 * True when a reported `actual` trigger is the one `expected` waits for.
 * Payload-free triggers match on type; payloaded triggers must also agree on
 * actorId / kind / cardId / optionId. Used by `TutorialDirector.notify`.
 */
export function triggerMatches(expected: StepTrigger, actual: StepTrigger): boolean {
  if (expected.type !== actual.type) return false;
  switch (expected.type) {
    case "ACTOR_PLAYED":
      return actual.type === "ACTOR_PLAYED" && actual.actorId === expected.actorId;
    case "PROMPT_OPENED":
      return actual.type === "PROMPT_OPENED" && actual.kind === expected.kind;
    case "CARD_PICKED":
      return actual.type === "CARD_PICKED" && actual.cardId === expected.cardId;
    case "CHOICE_PICKED":
      return actual.type === "CHOICE_PICKED" && actual.optionId === expected.optionId;
    case "MANUAL_NEXT":
    case "ROOM_OPENED":
    case "END_TURN_RESOLVED":
    case "UPGRADE_CHOSEN":
    case "GAME_OVER":
      return true;
  }
}
