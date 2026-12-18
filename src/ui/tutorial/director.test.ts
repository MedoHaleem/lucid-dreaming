import { describe, expect, it } from "vitest";
import {
  TUTORIAL_STEPS,
  type PromptKind,
  type StepTrigger,
  type TutorialStep,
} from "./script";
import {
  TutorialDirector,
  type TutorialDirectorEvent,
  type TutorialDirectorState,
} from "./director";

/** Calls the dedicated trigger method for a StepTrigger (mirrors ticket 04's glue). */
function fire(director: TutorialDirector, trigger: StepTrigger): boolean {
  switch (trigger.type) {
    case "MANUAL_NEXT":
      return director.manualNext();
    case "ACTOR_PLAYED":
      return director.actorPlayed(trigger.actorId);
    case "PROMPT_OPENED":
      return director.promptOpened(trigger.kind);
    case "CARD_PICKED":
      return director.cardPicked(trigger.cardId);
    case "CHOICE_PICKED":
      return director.choicePicked(trigger.optionId);
    case "ROOM_OPENED":
      return director.roomOpened();
    case "END_TURN_RESOLVED":
      return director.endTurnResolved();
    case "UPGRADE_CHOSEN":
      return director.upgradeChosen();
    case "GAME_OVER":
      return director.gameOver();
  }
}

/** Start a fresh director and fire each step's real trigger until `stepNumber` is active. */
function reachStep(stepNumber: number): TutorialDirector {
  const director = new TutorialDirector();
  director.start();
  while (director.currentStep && director.currentStep.stepLabel !== `Step ${stepNumber} of 14`) {
    expect(fire(director, director.currentStep.advanceOn), "walking the script").toBe(true);
  }
  expect(director.currentStep?.stepLabel).toBe(`Step ${stepNumber} of 14`);
  return director;
}

/** Start a fresh director and walk through the real script to the final step, then game over. */
function finishScript(director: TutorialDirector): void {
  let guard = 0;
  while (director.active && director.currentStep && guard < 20) {
    guard += 1;
    const advanced = fire(director, director.currentStep.advanceOn);
    expect(advanced).toBe(true);
  }
  expect(guard).toBeLessThanOrEqual(14);
  expect(director.finished).toBe(true);
}

/** Builds a custom step that inherits harmless defaults from the first real step. */
function customStep(
  id: string,
  patch: Pick<TutorialStep, "advanceOn"> &
    Partial<Pick<TutorialStep, "allowedInput" | "strictGate" | "spotlightSelectors">>,
): TutorialStep {
  return {
    ...TUTORIAL_STEPS[0]!,
    id,
    title: id,
    bodyHtml: `<b>${id}</b>`,
    spotlightSelectors: ["#custom-focus"],
    allowedInput: {},
    strictGate: true,
    ...patch,
  };
}

const EMPTY_STATE: TutorialDirectorState = {
  active: false,
  finished: false,
  index: 0,
  stepNumber: 0,
  total: 14,
  step: null,
  nudgeCount: 0,
  lastNudgeReason: null,
};

describe("TutorialDirector lifecycle and state", () => {
  it("starts inactive at step 1 with the full 14-step script loaded", () => {
    const director = new TutorialDirector();
    expect(director.active).toBe(false);
    expect(director.finished).toBe(false);
    expect(director.total).toBe(14);
    expect(director.index).toBe(0);
    expect(director.step).toBeNull();
    expect(director.currentStep).toBeNull();
    expect(director.state).toEqual(EMPTY_STATE);
  });

  it("uses a supplied script and rejects an empty one", () => {
    const steps = [
      customStep("only", { advanceOn: { type: "MANUAL_NEXT" } }),
      customStep("last", { advanceOn: { type: "GAME_OVER" } }),
    ];
    const director = new TutorialDirector(steps);
    expect(director.total).toBe(2);
    director.start();
    expect(director.currentStep?.id).toBe("only");
    expect(() => new TutorialDirector([])).toThrow();
  });

  it("start() activates step 1 and notifies listeners with the current state", () => {
    const director = new TutorialDirector();
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));

    director.start();

    expect(director.active).toBe(true);
    expect(director.finished).toBe(false);
    expect(director.index).toBe(0);
    expect(director.step).toBe(TUTORIAL_STEPS[0]);
    expect(director.currentStep).toBe(TUTORIAL_STEPS[0]);
    expect(director.state).toEqual({
      active: true,
      finished: false,
      index: 0,
      stepNumber: 1,
      total: 14,
      step: TUTORIAL_STEPS[0],
      nudgeCount: 0,
      lastNudgeReason: null,
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "start", state: { active: true, index: 0 } });
    expect(events[0]!.state.step).toBe(TUTORIAL_STEPS[0]);
  });

  it("start() is a full reset: restarting mid-flow returns to step 1, clears nudges and unfinishes", () => {
    const director = new TutorialDirector();
    director.start();
    expect(director.canClickEndTurn()).toBe(false); // nudge
    director.manualNext(); // step 2
    director.stop();
    expect(director.active).toBe(false);

    director.start();

    expect(director.active).toBe(true);
    expect(director.finished).toBe(false);
    expect(director.index).toBe(0);
    expect(director.currentStep).toBe(TUTORIAL_STEPS[0]);
    expect(director.nudgeCount).toBe(0);
    expect(director.lastNudgeReason).toBeNull();
  });

  it("ignores every trigger after stop() and emits no further events", () => {
    const director = new TutorialDirector();
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));
    director.start();
    director.manualNext(); // now on step 2, waiting for PROMPT_OPENED board
    const eventCount = events.length;

    director.stop();

    expect(director.active).toBe(false);
    expect(director.finished).toBe(false);
    expect(director.step).toBeNull();
    expect(director.currentStep).toBeNull();
    expect(director.state).toMatchObject({ active: false, finished: false, step: null, index: 1 });
    expect(events.at(-1)).toMatchObject({ type: "stop", state: { active: false, index: 1 } });

    const countAfterStop = events.length;
    expect(director.promptOpened("board")).toBe(false);
    expect(director.manualNext()).toBe(false);
    expect(director.actorPlayed("ability:embrace")).toBe(false);
    expect(director.cardPicked("bmem:5")).toBe(false);
    expect(director.choicePicked("recruit")).toBe(false);
    expect(director.roomOpened()).toBe(false);
    expect(director.endTurnResolved()).toBe(false);
    expect(director.upgradeChosen()).toBe(false);
    expect(director.gameOver()).toBe(false);
    expect(director.notify({ type: "PROMPT_OPENED", kind: "board" })).toBe(false);

    expect(events).toHaveLength(countAfterStop);
    expect(eventCount).toBeGreaterThan(0);
    expect(director.state.index).toBe(1);
    expect(director.active).toBe(false);

    // A stopped run is not finished; it can be started again from scratch.
    director.start();
    expect(director.active).toBe(true);
    expect(director.index).toBe(0);
  });

  it("stop() is idempotent and emits at most one stop event", () => {
    const director = new TutorialDirector();
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));
    director.start();
    events.length = 0;

    director.stop();
    director.stop();

    expect(events.map((event) => event.type)).toEqual(["stop"]);
    expect(director.active).toBe(false);
  });

  it("complete() finishes an active run in place, emits finish and ignores later triggers", () => {
    const director = new TutorialDirector();
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));
    director.start();
    director.manualNext(); // step 2
    events.length = 0;

    director.complete();

    expect(director.active).toBe(false);
    expect(director.finished).toBe(true);
    expect(director.step).toBeNull();
    expect(director.state).toMatchObject({
      active: false,
      finished: true,
      index: 1,
      step: null,
      stepNumber: 0,
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "finish", trigger: null, state: { finished: true } });

    expect(director.promptOpened("board")).toBe(false);
    expect(director.manualNext()).toBe(false);
    expect(director.gameOver()).toBe(false);
    director.complete();
    director.stop();
    expect(events).toHaveLength(1);

    director.start();
    expect(director.finished).toBe(false);
    expect(director.active).toBe(true);
    expect(director.index).toBe(0);
  });

  it("returns working unsubscribe functions from onChange", () => {
    const director = new TutorialDirector();
    const viaOnChange: string[] = [];
    const offChange = director.onChange((event) => viaOnChange.push(event.type));

    director.start();
    director.canClickEndTurn(); // nudge
    director.manualNext(); // advance

    expect(viaOnChange).toEqual(["start", "nudge", "advance"]);

    offChange();
    director.stop();
    director.nudge("after-unsubscribe");
    expect(viaOnChange).toEqual(["start", "nudge", "advance"]);
    expect(director.state.nudgeCount).toBe(2);
  });

  it("nudge() increments the counter, keeps a reason and notifies with {type:'nudge'}; nudgeCoachPanel is an alias", () => {
    const director = new TutorialDirector();
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));
    director.start();
    events.length = 0;

    director.nudge();
    expect(director.nudgeCount).toBe(1);
    expect(director.lastNudgeReason).toBe("off-script");
    expect(events.at(-1)).toMatchObject({
      type: "nudge",
      reason: "off-script",
      count: 1,
      state: { nudgeCount: 1, lastNudgeReason: "off-script", step: TUTORIAL_STEPS[0] },
    });

    director.nudge("custom-reason");
    director.nudgeCoachPanel("pulse");
    expect(director.nudgeCount).toBe(3);
    expect(director.lastNudgeReason).toBe("pulse");
    expect(events.filter((event) => event.type === "nudge").map((event) => event.type === "nudge" && event.reason)).toEqual([
      "off-script",
      "custom-reason",
      "pulse",
    ]);
    // A nudge is not an advance.
    expect(director.index).toBe(0);
    expect(director.active).toBe(true);
  });
});

describe("TutorialDirector script transitions", () => {
  it("walks all 14 real steps in order with exactly the scripted trigger and finishes on GAME_OVER", () => {
    const director = new TutorialDirector();
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));
    director.start();

    const visited: string[] = [director.currentStep!.id];
    for (let index = 0; index < TUTORIAL_STEPS.length; index += 1) {
      const current = director.currentStep!;
      expect(director.index).toBe(index);
      expect(current).toBe(TUTORIAL_STEPS[index]);
      expect(director.state.stepNumber).toBe(index + 1);
      expect(fire(director, current.advanceOn), `trigger for ${current.stepLabel}`).toBe(true);
      if (index < TUTORIAL_STEPS.length - 1) {
        visited.push(director.currentStep!.id);
        expect(director.active).toBe(true);
        expect(director.finished).toBe(false);
      }
    }

    expect(visited).toEqual(TUTORIAL_STEPS.map((step) => step.id));
    expect(director.active).toBe(false);
    expect(director.finished).toBe(true);
    expect(director.step).toBeNull();
    expect(director.index).toBe(13);
    expect(director.state).toMatchObject({
      active: false,
      finished: true,
      index: 13,
      stepNumber: 0,
      step: null,
      total: 14,
    });
    expect(events.filter((event) => event.type === "advance")).toHaveLength(13);
    expect(events.filter((event) => event.type === "finish")).toHaveLength(1);
    expect(events.at(-1)).toMatchObject({
      type: "finish",
      trigger: { type: "GAME_OVER" },
      state: { finished: true, active: false },
    });
    expect(events.filter((event) => event.type === "nudge")).toEqual([]);
  });

  it("advance events carry the previous step id and the matched trigger", () => {
    const director = new TutorialDirector();
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));
    director.start();
    director.manualNext();
    director.promptOpened("board");

    const advances = events.filter(
      (event): event is Extract<TutorialDirectorEvent, { type: "advance" }> => event.type === "advance",
    );
    expect(advances).toHaveLength(2);
    expect(advances[0]).toMatchObject({
      previousStepId: "welcome",
      trigger: { type: "MANUAL_NEXT" },
      state: { index: 1, step: TUTORIAL_STEPS[1] },
    });
    expect(advances[1]).toMatchObject({
      previousStepId: "action-points-embrace",
      trigger: { type: "PROMPT_OPENED", kind: "board" },
      state: { index: 2, step: TUTORIAL_STEPS[2] },
    });
  });

  it("ignores stale, repeated and wrong-payload triggers without advancing or emitting", () => {
    const director = new TutorialDirector();
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));
    director.start();
    events.length = 0;

    // Step 1 waits only for MANUAL_NEXT.
    expect(director.promptOpened("board")).toBe(false);
    expect(director.actorPlayed("ability:embrace")).toBe(false);
    expect(director.roomOpened()).toBe(false);
    expect(director.endTurnResolved()).toBe(false);
    expect(director.upgradeChosen()).toBe(false);
    expect(director.gameOver()).toBe(false);
    expect(director.manualNext()).toBe(true); // step 2
    // Repeating the first step's trigger cannot double-advance step 2.
    expect(director.manualNext()).toBe(false);
    expect(director.index).toBe(1);

    // Step 2 waits only for PROMPT_OPENED(board): other prompt kinds and all other triggers are stale.
    expect(director.promptOpened("choice")).toBe(false);
    expect(director.promptOpened("fan")).toBe(false);
    expect(director.promptOpened("upgrade")).toBe(false);
    expect(director.actorPlayed("ability:embrace")).toBe(false);
    expect(director.manualNext()).toBe(false);
    expect(director.promptOpened("board")).toBe(true); // step 3
    expect(director.promptOpened("board")).toBe(false);
    expect(director.index).toBe(2);

    // Step 3 waits for ACTOR_PLAYED(ability:embrace); the right card being picked is not enough.
    expect(director.actorPlayed("ability:fight")).toBe(false);
    expect(director.cardPicked("bmem:5")).toBe(false);
    expect(director.actorPlayed("ability:embrace")).toBe(true); // step 4
    expect(director.actorPlayed("ability:embrace")).toBe(false);
    expect(director.index).toBe(3);

    // Step 4 -> 5, step 5 -> 6, step 6 -> 7.
    expect(director.promptOpened("board")).toBe(true); // step 5
    expect(director.promptOpened("board")).toBe(false);
    expect(director.actorPlayed("ability:fight")).toBe(true); // step 6
    expect(director.actorPlayed("ability:fight")).toBe(false);
    // Step 6's refresh prompt also arrives as PROMPT_OPENED(board) and must NOT advance.
    expect(director.promptOpened("board")).toBe(false);
    expect(director.actorPlayed("ability:challenge")).toBe(true); // step 7
    expect(director.actorPlayed("ability:challenge")).toBe(false);

    // Step 7 waits for the resolved End Turn.
    expect(director.actorPlayed("ability:help")).toBe(false);
    expect(director.endTurnResolved()).toBe(true); // step 8
    expect(director.endTurnResolved()).toBe(false);

    // Step 8 -> 9 waits for help to resolve, not for its picker/choice prompts.
    expect(director.promptOpened("board")).toBe(false);
    expect(director.promptOpened("choice")).toBe(false);
    expect(director.actorPlayed("ally:angel")).toBe(false);
    expect(director.actorPlayed("ability:help")).toBe(true); // step 9
    expect(director.actorPlayed("ability:help")).toBe(false);

    // Step 9 -> 10 waits for the recruited ally to resolve.
    expect(director.actorPlayed("ability:help")).toBe(false);
    expect(director.actorPlayed("ally:angel")).toBe(true); // step 10
    expect(director.actorPlayed("ally:angel")).toBe(false);

    // Step 10 -> 11 waits for End Turn (no interactive locked-room step).
    expect(director.promptOpened("board")).toBe(false);
    expect(director.roomOpened()).toBe(false);
    expect(director.endTurnResolved()).toBe(true); // step 11
    expect(director.endTurnResolved()).toBe(false);

    // Step 11 -> 12 waits for MANUAL_NEXT.
    expect(director.promptOpened("upgrade")).toBe(false);
    expect(director.manualNext()).toBe(true); // step 12
    expect(director.manualNext()).toBe(false);

    // Step 12 advances when the upgrade offer OPENS, not when Run resolves or an option is picked.
    expect(director.actorPlayed("ability:run")).toBe(false);
    expect(director.promptOpened("choice")).toBe(false);
    expect(director.upgradeChosen()).toBe(false);
    expect(director.promptOpened("upgrade")).toBe(true); // step 13
    expect(director.promptOpened("upgrade")).toBe(false);
    expect(director.actorPlayed("ability:run")).toBe(false);

    // Step 13 waits for the completed upgrade, not for the choice itself or Back.
    expect(director.choicePicked("embrace")).toBe(false);
    expect(director.choicePicked("upgrade")).toBe(false);
    expect(director.upgradeChosen()).toBe(true); // step 14
    expect(director.upgradeChosen()).toBe(false);

    // Step 14 waits for GAME_OVER; an End Turn resolved event alone is not enough.
    expect(director.endTurnResolved()).toBe(false);
    expect(director.gameOver()).toBe(true); // finished
    expect(director.gameOver()).toBe(false);
    expect(director.endTurnResolved()).toBe(false);

    expect(director.finished).toBe(true);
    expect(director.active).toBe(false);
    // Only the 13 advancing triggers emitted "advance" + 1 "finish" (plus the start cleared above).
    const emitted = events.map((event) => event.type);
    expect(emitted.filter((type) => type === "advance")).toHaveLength(13);
    expect(emitted.filter((type) => type === "finish")).toHaveLength(1);
    expect(emitted.filter((type) => type === "nudge")).toHaveLength(0);
    expect(emitted).toHaveLength(14);
  });

  it("supports the generic schema triggers CARD_PICKED, CHOICE_PICKED, ROOM_OPENED and PROMPT_OPENED(fan)", () => {
    const steps = [
      customStep("pick-card", {
        advanceOn: { type: "CARD_PICKED", cardId: "bmem:5" },
        allowedInput: { pickCardIds: ["bmem:5"] },
      }),
      customStep("pick-choice", {
        advanceOn: { type: "CHOICE_PICKED", optionId: "recruit" },
        allowedInput: { choiceOptionIds: ["recruit"] },
      }),
      customStep("open-room", {
        advanceOn: { type: "ROOM_OPENED" },
        allowedInput: { allowUnlockRoom: true },
      }),
      customStep("fan", {
        advanceOn: { type: "PROMPT_OPENED", kind: "fan" },
        allowedInput: { allowEndTurn: true },
      }),
      customStep("over", { advanceOn: { type: "GAME_OVER" } }),
    ];
    const director = new TutorialDirector(steps);
    director.start();

    // CARD_PICKED compares cardId.
    expect(director.cardPicked("bmem:7")).toBe(false);
    expect(director.actorPlayed("ability:embrace")).toBe(false);
    expect(director.cardPicked("bmem:5")).toBe(true);
    expect(director.currentStep?.id).toBe("pick-choice");

    // CHOICE_PICKED compares optionId.
    expect(director.choicePicked("use")).toBe(false);
    expect(director.cardPicked("recruit")).toBe(false);
    expect(director.choicePicked("recruit")).toBe(true);
    expect(director.currentStep?.id).toBe("open-room");

    // ROOM_OPENED has no payload.
    expect(director.promptOpened("board")).toBe(false);
    expect(director.roomOpened()).toBe(true);
    expect(director.currentStep?.id).toBe("fan");

    // PROMPT_OPENED compares kind, including "fan".
    expect(director.promptOpened("board")).toBe(false);
    expect(director.promptOpened("choice")).toBe(false);
    expect(director.promptOpened("fan")).toBe(true);
    expect(director.currentStep?.id).toBe("over");

    expect(director.gameOver()).toBe(true);
    expect(director.finished).toBe(true);
  });

  it("notify(trigger) is the single generic entry point and behaves exactly like the dedicated methods", () => {
    const director = new TutorialDirector();
    director.start();

    expect(director.notify({ type: "PROMPT_OPENED", kind: "board" })).toBe(false);
    expect(director.notify({ type: "MANUAL_NEXT" })).toBe(true);
    expect(director.currentStep?.id).toBe("action-points-embrace");
    expect(director.notify({ type: "PROMPT_OPENED", kind: "upgrade" })).toBe(false);
    expect(director.notify({ type: "PROMPT_OPENED", kind: "board" })).toBe(true);
    expect(director.currentStep?.id).toBe("claim-the-memory");
    expect(director.notify({ type: "ACTOR_PLAYED", actorId: "ability:fight" })).toBe(false);
    expect(director.notify({ type: "ACTOR_PLAYED", actorId: "ability:embrace" })).toBe(true);
    expect(director.currentStep?.id).toBe("push-back-threats");

    director.stop();
    expect(director.notify({ type: "PROMPT_OPENED", kind: "board" })).toBe(false);
    expect(director.index).toBe(3);
  });
});

describe("TutorialDirector gating and nudges", () => {
  it("allows every input with no nudge while inactive", () => {
    const director = new TutorialDirector();
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));

    expect(director.canClickActor("anything:at-all")).toBe(true);
    expect(director.canPickCard("any-card")).toBe(true);
    expect(director.canChooseOption("any-option")).toBe(true);
    expect(director.canChooseOption(null)).toBe(true);
    expect(director.canClickEndTurn()).toBe(true);
    expect(director.canClickLockedRoom()).toBe(true);
    expect(director.canUseManualNext()).toBe(true);
    expect(director.canGoBack()).toBe(true);
    expect(director.shouldForceNonCancelable()).toBe(false);
    expect(director.nudgeCount).toBe(0);
    expect(events).toEqual([]);
  });

  it("step 1 allows only manual next: every other input is rejected, nudges, and does not mutate state", () => {
    const director = reachStep(1);
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));

    expect(director.canUseManualNext()).toBe(true);
    expect(director.nudgeCount).toBe(0);

    const stateBefore = director.state;
    expect(director.canClickActor("ability:embrace")).toBe(false);
    expect(director.canPickCard("bmem:5")).toBe(false);
    expect(director.canChooseOption("upgrade")).toBe(false);
    expect(director.canChooseOption(null)).toBe(false);
    expect(director.canClickEndTurn()).toBe(false);
    expect(director.canClickLockedRoom()).toBe(false);
    expect(director.nudgeCount).toBe(6);
    expect(director.lastNudgeReason).toBe("locked-room");
    expect(director.state.step).toBe(stateBefore.step);
    expect(director.active).toBe(true);
    expect(director.index).toBe(0);

    expect(
      events.filter((event) => event.type === "nudge").map((event) => event.type === "nudge" && event.reason),
    ).toEqual([
      "actor:ability:embrace",
      "card:bmem:5",
      "option:upgrade",
      "cancel",
      "end-turn",
      "locked-room",
    ]);
    // Predicate queries never nudge.
    expect(director.shouldForceNonCancelable()).toBe(true);
    expect(director.canGoBack()).toBe(false);
    expect(director.nudgeCount).toBe(6);

    // The allowed input does not nudge, and it advances.
    expect(director.manualNext()).toBe(true);
    expect(director.nudgeCount).toBe(6);
    expect(director.currentStep?.id).toBe("action-points-embrace");
  });

  it("step 2 allows only ability:embrace and still rejects other actors, end turn and locked room", () => {
    const director = reachStep(2);
    expect(director.canClickActor("ability:embrace")).toBe(true);
    expect(director.nudgeCount).toBe(0);
    expect(director.canClickActor("ability:fight")).toBe(false);
    expect(director.canClickEndTurn()).toBe(false);
    expect(director.canClickLockedRoom()).toBe(false);
    expect(director.canPickCard("bmem:5")).toBe(false);
    expect(director.canUseManualNext()).toBe(false);
    expect(director.nudgeCount).toBe(5);
    expect(director.lastNudgeReason).toBe("manual-next");
    expect(director.shouldForceNonCancelable()).toBe(true);
  });

  it("step 3 allows only the bmem:5 pick (not the preview badge/actors/other cards/end turn)", () => {
    const director = reachStep(3);
    expect(director.canPickCard("bmem:5")).toBe(true);
    expect(director.nudgeCount).toBe(0);
    expect(director.canPickCard("enemy:roommate")).toBe(false);
    expect(director.canPickCard("dmem:2")).toBe(false);
    expect(director.canClickActor("ability:fight")).toBe(false);
    expect(director.canClickEndTurn()).toBe(false);
    expect(director.canChooseOption("recruit")).toBe(false);
    expect(director.canChooseOption(null)).toBe(false);
    expect(director.nudgeCount).toBe(6);
    expect(director.state.step?.id).toBe("claim-the-memory");
  });

  it("step 8 allows help + ally:angel + recruit only, rejects the other ally and the 'use' option", () => {
    const director = reachStep(8);
    expect(director.canClickActor("ability:help")).toBe(true);
    expect(director.canPickCard("ally:angel")).toBe(true);
    expect(director.canChooseOption("recruit")).toBe(true);
    expect(director.nudgeCount).toBe(0);

    expect(director.canClickActor("ally:angel")).toBe(false);
    expect(director.canPickCard("ally:dad")).toBe(false);
    expect(director.canPickCard("dmem:3")).toBe(false);
    expect(director.canChooseOption("use")).toBe(false);
    expect(director.canChooseOption(null)).toBe(false);
    expect(director.canClickEndTurn()).toBe(false);
    expect(director.nudgeCount).toBe(6);
    expect(director.lastNudgeReason).toBe("end-turn");
    expect(director.canGoBack()).toBe(false);
  });

  it("step 9 allows ally:angel + dmem:3 only", () => {
    const director = reachStep(9);
    expect(director.canClickActor("ally:angel")).toBe(true);
    expect(director.canPickCard("dmem:3")).toBe(true);
    expect(director.nudgeCount).toBe(0);

    expect(director.canClickActor("ability:help")).toBe(false);
    expect(director.canPickCard("ally:dad")).toBe(false);
    expect(director.canChooseOption("recruit")).toBe(false);
    expect(director.canClickEndTurn()).toBe(false);
    expect(director.nudgeCount).toBe(4);
  });

  it("step 10 allows End Turn only (locked room and actors are informational, not clickable)", () => {
    const director = reachStep(10);
    expect(director.canClickEndTurn()).toBe(true);
    expect(director.nudgeCount).toBe(0);
    expect(director.canClickLockedRoom()).toBe(false);
    expect(director.canClickActor("ability:help")).toBe(false);
    expect(director.canPickCard("fear:worst")).toBe(false);
    expect(director.canUseManualNext()).toBe(false);
    expect(director.nudgeCount).toBe(4);
  });

  it("step 12 allows only Run; opening the upgrade modal is the trigger, not an allowed input", () => {
    const director = reachStep(12);
    expect(director.canClickActor("ability:run")).toBe(true);
    expect(director.nudgeCount).toBe(0);
    expect(director.canClickActor("ability:embrace")).toBe(false);
    expect(director.canClickEndTurn()).toBe(false);
    expect(director.canChooseOption("upgrade")).toBe(false);
    expect(director.canGoBack()).toBe(false); // pure predicate: no nudge
    expect(director.nudgeCount).toBe(3);
    expect(director.lastNudgeReason).toBe("option:upgrade");
    expect(director.shouldForceNonCancelable()).toBe(true);

    expect(director.promptOpened("upgrade")).toBe(true);
    expect(director.currentStep?.id).toBe("permanent-upgrade");
  });

  it("step 13 allowAnyUpgrade permits every option id, the first-dialog ids, any ability id and Back/null", () => {
    const director = reachStep(13);
    const options = [
      "upgrade",
      "act",
      "ally",
      "help",
      "fight",
      "embrace",
      "challenge",
      "run",
      "collapse",
      "some-future-option",
    ];
    for (const option of options) {
      expect(director.canChooseOption(option), option).toBe(true);
    }
    expect(director.canChooseOption(null)).toBe(true);
    expect(director.canGoBack()).toBe(true);
    expect(director.nudgeCount).toBe(0);

    // The modal is open: board/actor/end-turn/manual-next remain gated.
    expect(director.canClickActor("ability:embrace")).toBe(false);
    expect(director.canPickCard("bmem:7")).toBe(false);
    expect(director.canClickEndTurn()).toBe(false);
    expect(director.canClickLockedRoom()).toBe(false);
    expect(director.canUseManualNext()).toBe(false);
    expect(director.nudgeCount).toBe(5);
    // shouldForceNonCancelable is still "active && strictGate"; ticket 04 must
    // combine it with canGoBack() to allow Back on the ability list.
    expect(director.shouldForceNonCancelable()).toBe(true);
    expect(director.canGoBack()).toBe(true);

    // Back (null) on the ability list does not advance the step; the engine
    // re-opens "You grow stronger", whose PROMPT_OPENED(upgrade) is stale here.
    expect(director.currentStep?.id).toBe("permanent-upgrade");
    expect(director.promptOpened("upgrade")).toBe(false);
    expect(director.choicePicked("embrace")).toBe(false);
    expect(director.currentStep?.id).toBe("permanent-upgrade");
    // Only the completed upgrade advances (to free play).
    expect(director.upgradeChosen()).toBe(true);
    expect(director.currentStep?.id).toBe("final-scene-free-play");
  });

  it("step 14 free play allows everything, never nudges, and does not force non-cancelable", () => {
    const director = reachStep(14);
    const events: TutorialDirectorEvent[] = [];
    director.onChange((event) => events.push(event));

    expect(director.currentStep).toMatchObject({
      id: "final-scene-free-play",
      strictGate: false,
      allowedInput: { freePlay: true },
    });
    expect(director.canClickActor("ability:embrace")).toBe(true);
    expect(director.canClickActor("ability:challenge")).toBe(true);
    expect(director.canClickActor("ally:angel")).toBe(true);
    expect(director.canClickActor("not-even-an-actor")).toBe(true);
    expect(director.canPickCard("ally:mom")).toBe(true);
    expect(director.canPickCard("bmem:7")).toBe(true);
    expect(director.canPickCard("anything")).toBe(true);
    expect(director.canChooseOption("upgrade")).toBe(true);
    expect(director.canChooseOption("act")).toBe(true);
    expect(director.canChooseOption("ally")).toBe(true);
    expect(director.canChooseOption("embrace")).toBe(true);
    expect(director.canChooseOption(null)).toBe(true);
    expect(director.canClickEndTurn()).toBe(true);
    expect(director.canClickLockedRoom()).toBe(true);
    expect(director.canUseManualNext()).toBe(true);
    expect(director.canGoBack()).toBe(true);
    expect(director.shouldForceNonCancelable()).toBe(false);

    expect(director.nudgeCount).toBe(0);
    expect(events).toEqual([]);
    expect(director.active).toBe(true);
    expect(director.finished).toBe(false);
  });

  it("after GAME_OVER the tutorial is inactive, all inputs pass through and no nudge is recorded", () => {
    const director = new TutorialDirector();
    director.start();
    finishScript(director);

    expect(director.finished).toBe(true);
    expect(director.active).toBe(false);
    expect(director.canClickActor("anything")).toBe(true);
    expect(director.canPickCard("anything")).toBe(true);
    expect(director.canChooseOption("anything")).toBe(true);
    expect(director.canChooseOption(null)).toBe(true);
    expect(director.canClickEndTurn()).toBe(true);
    expect(director.canClickLockedRoom()).toBe(true);
    expect(director.canUseManualNext()).toBe(true);
    expect(director.canGoBack()).toBe(true);
    expect(director.shouldForceNonCancelable()).toBe(false);
    expect(director.nudgeCount).toBe(0);
  });

  it("shouldForceNonCancelable is true on every strict step 1-13 and false only on step 14 / inactive", () => {
    const director = new TutorialDirector();
    expect(director.shouldForceNonCancelable()).toBe(false);
    director.start();
    for (let stepNumber = 1; stepNumber <= 14; stepNumber += 1) {
      expect(director.currentStep?.stepLabel).toBe(`Step ${stepNumber} of 14`);
      expect(director.shouldForceNonCancelable(), `step ${stepNumber}`).toBe(stepNumber <= 13);
      // canGoBack: only step 13 while gated; true again once free play/inactive.
      expect(director.canGoBack(), `step ${stepNumber}`).toBe(stepNumber === 13 || stepNumber === 14);
      if (stepNumber < 14) {
        expect(fire(director, director.currentStep!.advanceOn)).toBe(true);
      }
    }
    expect(director.shouldForceNonCancelable()).toBe(false);
    expect(director.canGoBack()).toBe(true);
    director.gameOver();
    expect(director.shouldForceNonCancelable()).toBe(false);
    expect(director.canGoBack()).toBe(true);
  });

  it("gating queries never advance the step or mutate engine-facing state", () => {
    const director = reachStep(3);
    const stateBefore = director.state;
    const snapshot = JSON.stringify(stateBefore);
    for (let i = 0; i < 10; i += 1) {
      director.canClickActor("ability:fight");
      director.canPickCard("enemy:roommate");
      director.canChooseOption("recruit");
      director.canClickEndTurn();
      director.canClickLockedRoom();
      director.canUseManualNext();
      director.canGoBack();
      director.shouldForceNonCancelable();
    }
    expect(director.currentStep).toBe(stateBefore.step);
    expect(director.index).toBe(2);
    expect(director.active).toBe(true);
    expect(director.nudgeCount).toBe(10 * 6);
    // Only the nudge bookkeeping changed; the step pointer and identity are untouched.
    expect(JSON.parse(JSON.stringify(director.state))).toMatchObject({
      active: true,
      finished: false,
      index: 2,
      nudgeCount: 60,
      lastNudgeReason: "manual-next",
    });
    expect(director.currentStep).toBe(stateBefore.step);
    expect(snapshot).toContain('"index":2');
  });
});

describe("TutorialDirector generic prompt kinds", () => {
  it("accepts every PromptKind on PROMPT_OPENED without throwing", () => {
    const kinds: PromptKind[] = ["board", "fan", "choice", "upgrade"];
    for (const kind of kinds) {
      const director = new TutorialDirector([
        customStep(`wait-${kind}`, { advanceOn: { type: "PROMPT_OPENED", kind } }),
        customStep("end", { advanceOn: { type: "MANUAL_NEXT" } }),
      ]);
      director.start();
      expect(director.promptOpened(kind)).toBe(true);
      expect(director.currentStep?.id).toBe("end");
      expect(director.manualNext()).toBe(true);
      expect(director.finished).toBe(true);
    }
  });

  it("shouldForceNonCancelable returns false when allowedInput.freePlay is true", () => {
    const director = new TutorialDirector([
      customStep("free-with-strict", {
        strictGate: true,
        allowedInput: { freePlay: true },
        advanceOn: { type: "GAME_OVER" },
      }),
    ]);
    director.start();
    expect(director.shouldForceNonCancelable()).toBe(false);
  });
});
