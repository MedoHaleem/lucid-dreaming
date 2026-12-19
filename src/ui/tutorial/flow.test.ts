import { describe, expect, it } from "vitest";
import { simulateMemoryDelta } from "../../game/preview";
import type { DreamCue, DreamSnapshot } from "../../game/types";
import { createTutorialFlow, type TutorialFlow } from "../../test/tutorial-flow-harness";
import { TUTORIAL_STEPS } from "./script";

/**
 * Headless, end-to-end proof of the 14-step Guided Tutorial.
 *
 * Drives the REAL Dream engine with TUTORIAL_PRESET + HeadlessHost, while a
 * scripted responder and the test call TUTORIAL_DIRECTOR triggers at the same
 * moments ticket 04's host glue will. Every scripted answer is checked against
 * the director's gating; unknown prompts throw. The harness is a local copy
 * of the exploration harness (the explore branch is not a runtime dependency).
 */

/** Direct End Turn at Step 14: afterScene() appends ally:mom then bmem:7; waking appends recruited ally:angel at half printed value (ceil(3/2) = 2). */
const FINAL_MEMORY_END_TURN = [
  "bmem:5",
  "dmem:2",
  "ally:pet",
  "ally:dad",
  "loc:tree",
  "loc:hell",
  "enemy:boss",
  "ally:mom",
  "bmem:7",
  "loc:home",
  "ally:angel",
];
/** Make Peace on bmem:7 at Step 14: bmem:7 enters memory early, then ally:mom; waking appends ally:angel. */
const FINAL_MEMORY_MAKE_PEACE = [
  "bmem:5",
  "dmem:2",
  "ally:pet",
  "ally:dad",
  "loc:tree",
  "loc:hell",
  "enemy:boss",
  "bmem:7",
  "ally:mom",
  "loc:home",
  "ally:angel",
];
/** Memory when the final home scene opens (after the Run upgrade and home draw). */
const S14_MEMORY = [
  "bmem:5",
  "dmem:2",
  "ally:pet",
  "ally:dad",
  "loc:tree",
  "loc:hell",
  "enemy:boss",
];

const FINAL_SCORE = { bright: 53, dark: 11, title: "You wake at peace" };
const FINAL_OUTCOME = { why: "The visions have run out.", title: "You wake at peace" };

const VISION_STACK = [
  "bmem:5",
  "enemy:roommate",
  "dmem:2",
  "ally:pet",
  "ally:angel",
  "ally:dad",
  "dmem:3",
  "fear:worst",
  "enemy:boss",
  "bmem:7",
  "ally:mom",
];

function actorOf(snapshot: DreamSnapshot, actorId: string) {
  const actor = snapshot.actors.find((candidate) => candidate.id === actorId);
  if (!actor) throw new Error(`Missing actor ${actorId} in [${snapshot.actors.map((a) => a.id).join(", ")}]`);
  return actor;
}

function cuesAt(flow: TutorialFlow, at: string): DreamCue[] {
  return flow.timeline.flatMap((entry) =>
    entry.at === at && entry.event.type === "cue" ? [entry.event.cue] : [],
  );
}

function summaries(flow: TutorialFlow) {
  return flow.timeline.flatMap((entry) =>
    entry.event.type === "summary" ? [{ at: entry.at, lines: entry.event.lines }] : [],
  );
}

function promptTitles(flow: TutorialFlow): string[] {
  return flow.prompts.map((prompt) => prompt.request.title);
}

function expectNoUnexpectedPromptKinds(flow: TutorialFlow): void {
  for (const prompt of flow.prompts) {
    expect(["pickOnBoard", "chooseOption"]).toContain(prompt.request.kind);
    expect(prompt.answer, `prompt "${prompt.request.title}" was answered`).not.toBeNull();
  }
  expect(flow.host.choices).toHaveLength(flow.prompts.length);
  expect(flow.host.answers).toHaveLength(flow.prompts.length);
  expect(flow.host.events.filter((event) => event.type === "showCards")).toEqual([]);
}

/**
 * Drives the exact validated script from the start of Scene 1 through the
 * upgrade at Step 13, using the director's gated helpers:
 *   start -> manualNext; embrace -> fight -> challenge -> End Turn;
 *   help -> (recruit angel) -> angel's power -> End Turn; manualNext; run.
 * When this resolves the engine is in the home round (Step 14 opened in free
 * play) and no Step 14 action has been taken.
 */
async function driveToStep14(flow: TutorialFlow): Promise<void> {
  await flow.startTutorial();
  flow.manualNext(); // Step 1 -> 2
  await flow.clickActor("ability:embrace"); // Step 2 -> 3 -> 4
  await flow.clickActor("ability:fight"); // Step 4 -> 5 -> 6
  await flow.clickActor("ability:challenge"); // Step 6 -> 7 (refresh auto-answered)
  await flow.clickEndTurn(); // Step 7 -> 8
  await flow.clickActor("ability:help"); // Step 8 -> 9 (pick ally:angel, recruit)
  await flow.clickActor("ally:angel"); // Step 9 -> 10 (banish dmem:3)
  await flow.clickEndTurn(); // Step 10 -> 11
  flow.manualNext(); // Step 11 -> 12
  await flow.clickActor("ability:run"); // Step 12 -> 13 -> 14 (upgrade chosen inside play)
}

function expectFinishedAtStep14(flow: TutorialFlow): void {
  const { director } = flow;
  expect(director.active).toBe(false);
  expect(director.finished).toBe(true);
  expect(director.currentStep).toBeNull();
  expect(director.state).toMatchObject({
    active: false,
    finished: true,
    index: 13,
    stepNumber: 0,
    total: 14,
    step: null,
  });
  const advances = flow.directorEvents.filter(
    (event): event is Extract<(typeof flow.directorEvents)[number], { type: "advance" }> =>
      event.type === "advance",
  );
  // Exactly one advance per step 1..13, in order, no step skipped or repeated.
  expect(advances.map((event) => event.previousStepId)).toEqual(
    TUTORIAL_STEPS.slice(0, 13).map((step) => step.id),
  );
  expect(advances).toHaveLength(13);
  const finishes = flow.directorEvents.filter((event) => event.type === "finish");
  expect(finishes).toHaveLength(1);
  expect(finishes[0]).toMatchObject({
    type: "finish",
    trigger: { type: "GAME_OVER" },
    state: { active: false, finished: true, index: 13 },
  });
  expect(flow.directorEvents.at(-1)?.type).toBe("finish");
}

function expectEndedAtPeace(flow: TutorialFlow, finalMemory: string[]): void {
  const snapshot = flow.dream.snapshot;
  expect(snapshot.outcome).toEqual(FINAL_OUTCOME);
  expect(snapshot.score).toMatchObject(FINAL_SCORE);
  expect(snapshot.score.contests.map((contest) => contest.bonusLine)).toEqual([
    "Allies and enemies: 4 allies, 1 enemies. Bright +5",
    "Memories: 2 bright memories, 1 dark memories. Bright +5",
    "Places: 2 bright places, 1 dark places. Bright +5",
  ]);
  expect(snapshot.zones.memory).toEqual(finalMemory);
  expect(snapshot.zones.finalScene).toBe(true);
  expect(snapshot.zones.activeLocation).toBeNull();
  expect(snapshot.zones.scene).toEqual([]);
  expect(snapshot.zones.visions).toEqual(["enemy:roommate", "fear:worst"]);
  expect(snapshot.zones.banished).toEqual(["dmem:3"]);
  expect(snapshot.zones.lockedRoom).toEqual([]);
  expect(snapshot.zones.allies).toEqual([]);
  expect(snapshot.fear).toEqual({
    appearances: 2,
    momUsed: false,
    pendingUpgrades: 0,
    upgradesEarned: 1,
    maxUpgrades: null,
    maxAppearances: 4,
  });
  expect(snapshot.cards["fear:worst"]?.v).toBe(15);
  // Exactly one finished event, emitted last; four summaries in total.
  expect(flow.host.events.at(-1)).toEqual({ type: "finished" });
  expect(flow.host.events.filter((event) => event.type === "finished")).toHaveLength(1);
  expect(summaries(flow)).toHaveLength(4);
  expect(summaries(flow).at(-1)?.at).toBe("step14-end-turn");
  // The fear-defeat ending never fired.
  const cueKinds = flow.timeline.flatMap((entry) =>
    entry.event.type === "cue" ? [entry.event.cue.kind] : [],
  );
  expect(cueKinds).not.toContain("nightmareJolt");
  expectNoUnexpectedPromptKinds(flow);
}

/** The exact 8 prompts of the direct-End-Turn path (upgrade → ability → unused). */
const DIRECT_PROMPT_TITLES = [
  "Embrace which card?",
  "Push which card farthest from you?",
  "A bright vision. Refresh 1 ability.",
  "Whom do you ask for help?",
  "your Guardian Angel",
  "Banish which card?",
  "You grow stronger",
  "Upgrade which ability?",
];

describe("guided tutorial headless full flow (real Dream + TUTORIAL_PRESET + TutorialDirector)", () => {
  it("drives all 14 steps, every trigger exactly once, through the direct End Turn ending at 53/11", async () => {
    const flow = createTutorialFlow({ upgrade: "upgrade", ability: "fight", step14: "end-turn" });
    const { dream, director, prompts } = flow;
    expect(director.active).toBe(false);

    /* ── S0: preset construction ─────────────────────────────────────────── */
    flow.setAt("start");
    let snapshot = dream.snapshot;
    expect(snapshot.round).toBe(0);
    expect(snapshot.zones.activeLocation).toBeNull();
    expect(snapshot.zones.locations).toEqual(["loc:tree", "loc:hell", "loc:home"]);
    expect(snapshot.zones.visions).toEqual(VISION_STACK);
    expect(snapshot.zones.scene).toEqual([]);
    expect(snapshot.zones.memory).toEqual([]);
    expect(snapshot.zones.lockedRoom).toEqual([]);
    expect(snapshot.zones.banished).toEqual([]);
    expect(snapshot.cards["bmem:5"]).toMatchObject({ kind: "bmem", v: 6 });
    expect(snapshot.cards["enemy:roommate"]).toMatchObject({ kind: "enemy", v: 2 });
    expect(snapshot.cards["dmem:2"]).toMatchObject({ kind: "dmem", v: 3 });
    expect(snapshot.cards["ally:angel"]).toMatchObject({ kind: "ally", v: 3, name: "your Guardian Angel" });
    expect(snapshot.cards["dmem:3"]).toMatchObject({ kind: "dmem", v: 4 });
    expect(snapshot.cards["fear:worst"]).toMatchObject({ kind: "fear", v: 15 });
    expect(snapshot.cards["bmem:7"]).toMatchObject({ kind: "bmem", v: 8 });
    expect(flow.rngTrace).toEqual([]); // preset construction is RNG-free

    /* ── Step 1: MANUAL_NEXT (info only; start() already drew Tree house) ── */
    await flow.startTutorial();
    expect(director.currentStep?.stepLabel).toBe("Step 1 of 14");
    expect(director.currentStep?.id).toBe("welcome");
    expect(director.active).toBe(true);
    snapshot = dream.snapshot;
    expect(snapshot.round).toBe(1);
    expect(snapshot.zones.activeLocation).toBe("loc:tree");
    expect(snapshot.cards["loc:tree"]?.rounds).toBe(1);
    expect(snapshot.zones.locations).toEqual(["loc:hell", "loc:home"]);
    expect(snapshot.zones.scene).toEqual(["bmem:5", "enemy:roommate", "dmem:2"]);
    expect(snapshot.zones.visions).toEqual(VISION_STACK.slice(3));
    expect(snapshot.zones.memory).toEqual([]);
    expect(snapshot.actions).toEqual({ max: 3, left: 3, used: 0, uses: 0, bonus: 0, roundBonus: 0 });
    expect(snapshot.score).toMatchObject({ bright: 0, dark: 0, title: "You wake unsure" });
    expect(snapshot.fear).toEqual({
      appearances: 0,
      momUsed: false,
      pendingUpgrades: 0,
      upgradesEarned: 0,
      maxUpgrades: null,
      maxAppearances: 4,
    });
    expect(cuesAt(flow, "start")).toEqual([
      { kind: "locationArrive", cardId: "loc:tree", tone: "b" },
      { kind: "cardDeal", cardId: "bmem:5" },
      { kind: "cardDeal", cardId: "enemy:roommate" },
      { kind: "cardDeal", cardId: "dmem:2" },
    ]);

    // Strict gating on Step 1: only Continue is allowed; off-script inputs
    // nudge and leave engine + tutorial state untouched.
    expect(director.canUseManualNext()).toBe(true);
    expect(director.canClickEndTurn()).toBe(false); // nudge 1
    expect(director.canClickActor("ability:embrace")).toBe(false); // nudge 2
    expect(director.nudgeCount).toBe(2);
    expect(director.canClickEndTurn()).toBe(false); // nudge 3 (still Step 1)
    expect(prompts).toHaveLength(0);
    expect(flow.rngTrace).toEqual([]);
    flow.manualNext();
    expect(director.currentStep?.stepLabel).toBe("Step 2 of 14");
    expect(director.currentStep?.id).toBe("action-points-embrace");
    expect(dream.snapshot.round).toBe(1); // manual next never mutates the engine

    /* ── Step 2 -> 3: Embrace; prompt #1 opens (PROMPT_OPENED board) ─────── */
    flow.setAt("step2-embrace");
    await flow.clickActor("ability:embrace");
    expect(promptTitles(flow)).toEqual(["Embrace which card?"]);
    expect(prompts[0]).toMatchObject({
      at: "step2-embrace",
      auto: false,
      stepIdBeforeOpen: "action-points-embrace",
      stepId: "claim-the-memory",
      request: {
        kind: "pickOnBoard",
        title: "Embrace which card?",
        candidateIds: ["bmem:5", "enemy:roommate", "dmem:2"],
        cancelable: true,
      },
      answer: { kind: "pickOnBoard", cardId: "bmem:5" },
    });
    expect(director.currentStep?.stepLabel).toBe("Step 4 of 14");
    expect(director.currentStep?.id).toBe("push-back-threats");

    // The picker snapshot is taken before the answer: bmem:5 is still in the
    // scene, memory is empty, score 0/0. The T1 preview must now tell the
    // truth about Embrace: +6 raw, +5 Memories contest, +11 total.
    const pickerSnapshot = prompts[0]!.snapshot;
    expect(pickerSnapshot.zones.scene).toEqual(["bmem:5", "enemy:roommate", "dmem:2"]);
    expect(pickerSnapshot.zones.memory).toEqual([]);
    expect(pickerSnapshot.actions).toMatchObject({ left: 3, used: 0 });
    expect(pickerSnapshot.score).toMatchObject({ bright: 0, dark: 0 });
    const preview = simulateMemoryDelta(pickerSnapshot, "embrace", "bmem:5");
    expect(preview).not.toBeNull();
    expect(preview).toMatchObject({
      mode: "embrace",
      targetUid: "bmem:5",
      baseBrightDelta: 6,
      baseDarkDelta: 0,
      brightDelta: 11,
      darkDelta: 0,
      conditional: false,
      warnings: [],
    });
    expect(
      preview!.contests.map((contest) => ({
        id: contest.id,
        brightBefore: contest.brightBefore,
        darkBefore: contest.darkBefore,
        brightAfter: contest.brightAfter,
        darkAfter: contest.darkAfter,
        bonusBefore: contest.bonusBefore,
        bonusAfter: contest.bonusAfter,
        changed: contest.changed,
      })),
    ).toEqual([
      { id: "companions", brightBefore: 0, darkBefore: 0, brightAfter: 0, darkAfter: 0, bonusBefore: 0, bonusAfter: 0, changed: false },
      { id: "memories", brightBefore: 0, darkBefore: 0, brightAfter: 1, darkAfter: 0, bonusBefore: 0, bonusAfter: 5, changed: true },
      { id: "places", brightBefore: 0, darkBefore: 0, brightAfter: 0, darkAfter: 0, bonusBefore: 0, bonusAfter: 0, changed: false },
    ]);
    expect(preview!.gains.map((contest) => contest.id)).toEqual(["memories"]);
    expect(preview!.warnings).toEqual([]);

    // Real post-Embrace state: score 11/0 (6 value + 5 Memories contest).
    snapshot = dream.snapshot;
    expect(snapshot.zones.scene).toEqual(["enemy:roommate", "dmem:2"]);
    expect(snapshot.zones.memory).toEqual(["bmem:5"]);
    expect(snapshot.actions).toEqual({ max: 3, left: 2, used: 1, uses: 1, bonus: 0, roundBonus: 0 });
    expect(snapshot.score).toMatchObject({ bright: 11, dark: 0, title: "You wake at peace" });
    expect(actorOf(snapshot, "ability:embrace")).toMatchObject({ rest: 2, playable: false });
    expect(cuesAt(flow, "step2-embrace")).toEqual([{ kind: "embraceGlow", cardId: "bmem:5" }]);
    expect(flow.rngTrace).toEqual([]);

    /* ── Step 4 -> 5: Fight; prompt #2 opens ─────────────────────────────── */
    flow.setAt("step4-fight");
    await flow.clickActor("ability:fight");
    expect(promptTitles(flow)).toEqual(["Embrace which card?", "Push which card farthest from you?"]);
    expect(prompts[1]).toMatchObject({
      at: "step4-fight",
      auto: false,
      stepIdBeforeOpen: "push-back-threats",
      stepId: "target-the-enemy",
      request: {
        kind: "pickOnBoard",
        title: "Push which card farthest from you?",
        candidateIds: ["enemy:roommate", "dmem:2"],
        cancelable: true,
      },
      answer: { kind: "pickOnBoard", cardId: "enemy:roommate" },
    });
    expect(director.currentStep?.id).toBe("challenge-the-unknown");
    snapshot = dream.snapshot;
    expect(snapshot.zones.scene).toEqual(["dmem:2"]);
    expect(snapshot.zones.memory).toEqual(["bmem:5"]);
    // Fight pushes the Room Mate to the bottom of the fresh visions.
    expect(snapshot.zones.visions).toEqual([
      "ally:pet",
      "ally:angel",
      "ally:dad",
      "dmem:3",
      "fear:worst",
      "enemy:boss",
      "bmem:7",
      "ally:mom",
      "enemy:roommate",
    ]);
    expect(snapshot.actions).toEqual({ max: 3, left: 1, used: 2, uses: 2, bonus: 0, roundBonus: 0 });
    expect(actorOf(snapshot, "ability:fight")).toMatchObject({ rest: 2, playable: false });
    expect(actorOf(snapshot, "ability:embrace")).toMatchObject({ rest: 2, playable: false });
    expect(cuesAt(flow, "step4-fight")).toEqual([{ kind: "fightPush", cardId: "enemy:roommate" }]);
    expect(flow.rngTrace).toEqual([]);

    /* ── Step 6 -> 7: Challenge reveals ally:pet; refresh prompt is AUTO ─── */
    flow.setAt("step6-challenge");
    await flow.clickActor("ability:challenge");
    expect(promptTitles(flow)).toEqual([
      "Embrace which card?",
      "Push which card farthest from you?",
      "A bright vision. Refresh 1 ability.",
    ]);
    // Prompt #3 opens INSIDE play("ability:challenge"). It is auto-answered:
    // not a user pick, not gated by Step 6's allowedInput, never moves the step.
    expect(prompts[2]).toMatchObject({
      at: "step6-challenge",
      auto: true,
      stepIdBeforeOpen: "challenge-the-unknown",
      stepId: "challenge-the-unknown",
      request: {
        kind: "pickOnBoard",
        title: "A bright vision. Refresh 1 ability.",
        candidateIds: ["ability:fight", "ability:embrace"], // NOT challenge
        cancelable: false,
      },
      answer: { kind: "pickOnBoard", cardId: "ability:embrace" },
    });
    expect(director.currentStep?.id).toBe("the-dark-turn");
    snapshot = dream.snapshot;
    expect(snapshot.zones.scene).toEqual(["dmem:2", "ally:pet"]);
    expect(snapshot.zones.memory).toEqual(["bmem:5"]);
    expect(snapshot.zones.visions).toEqual([
      "ally:angel",
      "ally:dad",
      "dmem:3",
      "fear:worst",
      "enemy:boss",
      "bmem:7",
      "ally:mom",
      "enemy:roommate",
    ]);
    expect(snapshot.actions).toEqual({ max: 3, left: 0, used: 3, uses: 3, bonus: 0, roundBonus: 0 });
    expect(actorOf(snapshot, "ability:embrace")).toMatchObject({ rest: 0 });
    expect(actorOf(snapshot, "ability:fight")).toMatchObject({ rest: 2 });
    expect(actorOf(snapshot, "ability:challenge")).toMatchObject({ rest: 1 });
    expect(snapshot.log).toContain("Embrace is ready again.");
    expect(snapshot.score).toMatchObject({ bright: 11, dark: 0 });
    expect(cuesAt(flow, "step6-challenge")).toEqual([
      { kind: "challengeReveal", cardId: "ally:pet" },
      { kind: "cardDeal", cardId: "ally:pet" },
      { kind: "abilityRefresh", actorId: "ability:embrace" },
    ]);
    expect(flow.rngTrace).toEqual([]);

    /* ── Step 7 -> 8: End Turn; Dark Turn; summary #1; Scene 2 ───────────── */
    flow.setAt("step7-end-turn");
    await flow.clickEndTurn();
    expect(promptTitles(flow)).toHaveLength(3); // no prompt on End Turn
    expect(director.currentStep?.id).toBe("companions-in-the-dream");
    snapshot = dream.snapshot;
    expect(snapshot.round).toBe(2);
    expect(snapshot.zones.activeLocation).toBe("loc:tree");
    expect(snapshot.cards["loc:tree"]?.rounds).toBe(2);
    expect(snapshot.zones.locations).toEqual(["loc:hell", "loc:home"]);
    expect(snapshot.zones.scene).toEqual(["ally:angel", "ally:dad", "dmem:3"]);
    expect(snapshot.zones.visions).toEqual([
      "fear:worst",
      "enemy:boss",
      "bmem:7",
      "ally:mom",
      "enemy:roommate",
    ]);
    expect(snapshot.zones.memory).toEqual(["bmem:5", "dmem:2", "ally:pet"]);
    expect(snapshot.zones.banished).toEqual([]);
    expect(snapshot.actions).toEqual({ max: 3, left: 3, used: 0, uses: 0, bonus: 0, roundBonus: 0 });
    expect(actorOf(snapshot, "ability:help")).toMatchObject({ rest: 0, playable: true });
    expect(actorOf(snapshot, "ability:fight")).toMatchObject({ rest: 1, playable: false });
    expect(actorOf(snapshot, "ability:embrace")).toMatchObject({ rest: 0, playable: true });
    expect(actorOf(snapshot, "ability:challenge")).toMatchObject({ rest: 0, playable: true });
    expect(snapshot.score).toMatchObject({ bright: 15, dark: 3, title: "You wake at peace" });
    expect(snapshot.zones.finalScene).toBe(false);
    // dmem:2 had no bright victim in the scene and no enemy was in the scene:
    // no darkSinge, no enemyShove, no RNG call. Tree stays for its second round.
    expect(cuesAt(flow, "step7-end-turn")).toEqual([
      { kind: "turnEnd" },
      { kind: "cardDeal", cardId: "ally:angel" },
      { kind: "cardDeal", cardId: "ally:dad" },
      { kind: "cardDeal", cardId: "dmem:3" },
    ]);
    expect(summaries(flow)).toEqual([
      {
        at: "step7-end-turn",
        lines: [
          "your Tree house.",
          "You embrace your Favorite Trip.",
          "your Room Mate drifts farthest from you.",
          "You challenge the dream: your Pet.",
          "Embrace is ready again.",
        ],
      },
    ]);
    expect(flow.rngTrace).toEqual([]);

    /* ── Step 8 -> 9: Help → pick ally:angel → recruit; two prompts ──────── */
    flow.setAt("step8-help");
    await flow.clickActor("ability:help");
    expect(promptTitles(flow)).toEqual([
      "Embrace which card?",
      "Push which card farthest from you?",
      "A bright vision. Refresh 1 ability.",
      "Whom do you ask for help?",
      "your Guardian Angel",
    ]);
    expect(prompts[3]).toMatchObject({
      at: "step8-help",
      auto: false,
      stepIdBeforeOpen: "companions-in-the-dream",
      stepId: "companions-in-the-dream",
      request: {
        kind: "pickOnBoard",
        title: "Whom do you ask for help?",
        candidateIds: ["ally:angel", "ally:dad"],
        cancelable: true,
      },
      answer: { kind: "pickOnBoard", cardId: "ally:angel" },
    });
    expect(prompts[4]).toMatchObject({
      at: "step8-help",
      auto: false,
      stepIdBeforeOpen: "companions-in-the-dream",
      stepId: "companions-in-the-dream",
      request: {
        kind: "chooseOption",
        title: "your Guardian Angel",
        cancelable: true,
        note: "Banish a dark card from the scene. The fear is shuffled back instead.",
      },
      answer: { kind: "chooseOption", optionId: "recruit" },
    });
    const guardianOffer = prompts[4]!.request;
    expect(guardianOffer.kind).toBe("chooseOption");
    if (guardianOffer.kind === "chooseOption") {
      expect(guardianOffer.options.map((option) => option.id)).toEqual(["use", "recruit"]);
    }
    expect(director.currentStep?.id).toBe("use-your-allies-power");
    snapshot = dream.snapshot;
    expect(snapshot.zones.scene).toEqual(["ally:dad", "dmem:3"]);
    expect(snapshot.zones.allies).toEqual([{ cardId: "ally:angel", rest: 0 }]);
    expect(snapshot.zones.memory).toEqual(["bmem:5", "dmem:2", "ally:pet"]);
    expect(snapshot.actions).toEqual({ max: 3, left: 2, used: 1, uses: 1, bonus: 0, roundBonus: 0 });
    expect(actorOf(snapshot, "ability:help")).toMatchObject({ rest: 1, playable: false });
    expect(actorOf(snapshot, "ally:angel")).toMatchObject({ rest: 0, playable: true });
    expect(snapshot.log).toContain("your Guardian Angel joins you.");
    expect(cuesAt(flow, "step8-help")).toEqual([
      { kind: "helpLink", sourceId: "ability:help", targetId: "ally:angel" },
      { kind: "recruitValFade", cardId: "ally:angel" },
    ]);
    expect(flow.rngTrace).toEqual([]);

    /* ── Step 9 -> 10: recruited ally's power banishes dmem:3 ────────────── */
    flow.setAt("step9-ally");
    await flow.clickActor("ally:angel");
    expect(promptTitles(flow)).toEqual([
      "Embrace which card?",
      "Push which card farthest from you?",
      "A bright vision. Refresh 1 ability.",
      "Whom do you ask for help?",
      "your Guardian Angel",
      "Banish which card?",
    ]);
    expect(prompts[5]).toMatchObject({
      at: "step9-ally",
      auto: false,
      stepIdBeforeOpen: "use-your-allies-power",
      stepId: "use-your-allies-power",
      request: {
        kind: "pickOnBoard",
        title: "Banish which card?",
        candidateIds: ["dmem:3"], // exactly one legal target
        cancelable: true,
      },
      answer: { kind: "pickOnBoard", cardId: "dmem:3" },
    });
    expect(director.currentStep?.id).toBe("contests-and-the-locked-room");
    snapshot = dream.snapshot;
    expect(snapshot.zones.scene).toEqual(["ally:dad"]);
    expect(snapshot.zones.banished).toEqual(["dmem:3"]);
    expect(snapshot.zones.memory).toEqual(["bmem:5", "dmem:2", "ally:pet"]);
    expect(snapshot.actions).toEqual({ max: 3, left: 1, used: 2, uses: 2, bonus: 0, roundBonus: 0 });
    expect(snapshot.zones.allies).toEqual([{ cardId: "ally:angel", rest: 2 }]);
    expect(actorOf(snapshot, "ally:angel")).toMatchObject({ rest: 2, playable: false });
    expect(snapshot.log).toContain("your Guardian Angel banishes your Health Issues.");
    expect(cuesAt(flow, "step9-ally")).toEqual([{ kind: "angelBanish", cardId: "dmem:3" }]);
    expect(flow.rngTrace).toEqual([]);

    /* ── Step 10 -> 11: End Turn; Tree leaves; Hell + fear arrive ────────── */
    flow.setAt("step10-end-turn");
    await flow.clickEndTurn();
    expect(promptTitles(flow)).toHaveLength(6);
    expect(director.currentStep?.id).toBe("your-worst-fear");
    snapshot = dream.snapshot;
    expect(snapshot.round).toBe(3);
    expect(snapshot.zones.activeLocation).toBe("loc:hell");
    expect(snapshot.cards["loc:hell"]?.rounds).toBe(1);
    expect(snapshot.zones.locations).toEqual(["loc:home"]);
    expect(snapshot.zones.scene).toEqual(["fear:worst", "enemy:boss", "bmem:7"]);
    // The pushed Room Mate is still in the visions; Hell's enter does not draw
    // extra cards because 2 dark of 3 already satisfies its escalation rule.
    expect(snapshot.zones.visions).toEqual(["ally:mom", "enemy:roommate"]);
    expect(snapshot.zones.memory).toEqual([
      "bmem:5",
      "dmem:2",
      "ally:pet",
      "ally:dad",
      "loc:tree",
    ]);
    expect(snapshot.zones.banished).toEqual(["dmem:3"]);
    expect(snapshot.zones.allies).toEqual([{ cardId: "ally:angel", rest: 1 }]);
    expect(snapshot.actions).toEqual({ max: 3, left: 3, used: 0, uses: 0, bonus: 0, roundBonus: 0 });
    expect(snapshot.fear).toEqual({
      appearances: 1,
      momUsed: false,
      pendingUpgrades: 0,
      upgradesEarned: 0,
      maxUpgrades: null,
      maxAppearances: 4,
    });
    expect(snapshot.cards["fear:worst"]?.v).toBe(15);
    expect(snapshot.zones.finalScene).toBe(false);
    expect(snapshot.score).toMatchObject({ bright: 29, dark: 3, title: "You wake at peace" });
    expect(actorOf(snapshot, "ability:help")).toMatchObject({ rest: 0, playable: false });
    expect(actorOf(snapshot, "ability:fight")).toMatchObject({ rest: 0, playable: true });
    expect(actorOf(snapshot, "ability:embrace")).toMatchObject({ rest: 0, playable: true });
    expect(actorOf(snapshot, "ability:challenge")).toMatchObject({ rest: 0, playable: true });
    expect(actorOf(snapshot, "ability:run")).toMatchObject({ rest: 0, playable: true });
    expect(actorOf(snapshot, "ability:collapse")).toMatchObject({ rest: 0, playable: true });
    expect(actorOf(snapshot, "ally:angel")).toMatchObject({ rest: 1, playable: false });
    expect(cuesAt(flow, "step10-end-turn")).toEqual([
      { kind: "turnEnd" },
      { kind: "locationArrive", cardId: "loc:hell", tone: "d" },
      { kind: "fearEnter", cardId: "fear:worst", appearances: 1 },
      { kind: "cardDeal", cardId: "enemy:boss" },
      { kind: "cardDeal", cardId: "bmem:7" },
    ]);
    expect(cuesAt(flow, "step10-end-turn").filter((cue) => cue.kind === "hellEscalationFlip")).toEqual([]);
    expect(summaries(flow).map((summary) => summary.at)).toEqual([
      "step7-end-turn",
      "step10-end-turn",
    ]);
    expect(summaries(flow)[1]).toEqual({
      at: "step10-end-turn",
      lines: [
        "your Tree house returns.",
        "your Guardian Angel joins you.",
        "your Guardian Angel banishes your Health Issues.",
        "your Tree house drifts into memory.",
      ],
    });
    // Still zero RNG calls through Step 10: the first is Run's drift shuffle.
    expect(flow.rngTrace).toEqual([]);

    /* ── Step 11 -> 12: MANUAL_NEXT is pure UI; state is unchanged ────────── */
    const beforeStep11 = snapshot;
    flow.manualNext();
    expect(director.currentStep?.id).toBe("escape-to-grow-stronger");
    expect(dream.snapshot.round).toBe(beforeStep11.round);
    expect(dream.snapshot.zones.scene).toEqual(beforeStep11.zones.scene);
    expect(dream.snapshot.zones.visions).toEqual(beforeStep11.zones.visions);
    expect(dream.snapshot.fear).toEqual(beforeStep11.fear);
    expect(dream.snapshot.score).toMatchObject({ bright: 29, dark: 3 });
    expect(prompts).toHaveLength(6);

    /* ── Step 12 -> 13 -> 14: Run; drift; escape; upgrade; home round ─────── */
    flow.setAt("step12-run");
    await flow.clickActor("ability:run");
    expect(promptTitles(flow)).toEqual(DIRECT_PROMPT_TITLES);
    expect(prompts[6]).toMatchObject({
      at: "step12-run",
      auto: false,
      stepIdBeforeOpen: "escape-to-grow-stronger",
      stepId: "permanent-upgrade", // PROMPT_OPENED(upgrade) advanced the step
      request: {
        kind: "chooseOption",
        title: "You grow stronger",
        cancelable: false,
      },
      answer: { kind: "chooseOption", optionId: "upgrade" },
    });
    const upgradeOffer = prompts[6]!.request;
    expect(upgradeOffer.kind).toBe("chooseOption");
    if (upgradeOffer.kind === "chooseOption") {
      expect(upgradeOffer.options.map((option) => option.id)).toEqual(["upgrade", "ally", "act"]);
    }
    const atUpgradeOffer = prompts[6]!.snapshot;
    expect(atUpgradeOffer.round).toBe(3);
    expect(atUpgradeOffer.zones.activeLocation).toBeNull(); // Hell already moved to memory
    expect(atUpgradeOffer.zones.locations).toEqual(["loc:home"]);
    expect(atUpgradeOffer.zones.scene).toEqual(["enemy:boss"]);
    expect(atUpgradeOffer.zones.memory).toEqual([
      "bmem:5",
      "dmem:2",
      "ally:pet",
      "ally:dad",
      "loc:tree",
      "loc:hell",
    ]);
    expect(atUpgradeOffer.zones.visions).toEqual([
      "fear:worst",
      "ally:mom",
      "enemy:roommate",
      "bmem:7",
    ]);
    expect(atUpgradeOffer.actions).toEqual({ max: 3, left: 2, used: 1, uses: 1, bonus: 0, roundBonus: 0 });
    expect(atUpgradeOffer.fear).toEqual({
      appearances: 1,
      momUsed: false,
      pendingUpgrades: 0,
      upgradesEarned: 1,
      maxUpgrades: null,
      maxAppearances: 4,
    });
    expect(atUpgradeOffer.score).toMatchObject({ bright: 24, dark: 7, title: "You wake at peace" });

    expect(prompts[7]).toMatchObject({
      at: "step12-run",
      auto: false,
      stepIdBeforeOpen: "permanent-upgrade",
      stepId: "permanent-upgrade", // promptOpened("choice") is stale on Step 13
      request: {
        kind: "chooseOption",
        title: "Upgrade which ability?",
        cancelable: true,
        cancelLabel: "Back",
      },
      answer: { kind: "chooseOption", optionId: "fight" },
    });
    const abilityList = prompts[7]!.request;
    expect(abilityList.kind).toBe("chooseOption");
    if (abilityList.kind === "chooseOption") {
      expect(abilityList.options.map((option) => option.id)).toEqual([
        "help",
        "fight",
        "embrace",
        "challenge",
        "run",
        "collapse",
      ]);
    }
    expect(prompts[7]!.snapshot.actors.find((actor) => actor.id === "ability:fight")).toMatchObject({
      upgraded: false,
      rest: 0,
    });

    // UPGRADE_CHOSEN fires at the engine's upgradeChosen cue, which is before
    // summary #3 / home: the director is already on Step 14 while play() is
    // still finishing, and free play is immediately ungated.
    expect(director.currentStep?.id).toBe("final-scene-free-play");
    expect(director.currentStep?.stepLabel).toBe("Step 14 of 14");
    expect(director.currentStep?.strictGate).toBe(false);
    expect(director.currentStep?.allowedInput).toEqual({ freePlay: true });
    expect(director.active).toBe(true);
    expect(director.finished).toBe(false);

    expect(cuesAt(flow, "step12-run")).toEqual([
      { kind: "runWind", cardIds: ["fear:worst", "bmem:7"] },
      { kind: "fearEscape", cardId: "fear:worst" },
      { kind: "deckShuffle" },
      { kind: "upgradeChosen" },
      { kind: "locationArrive", cardId: "loc:home", tone: "b" },
      { kind: "fearEnter", cardId: "fear:worst", appearances: 2 },
      { kind: "cardDeal", cardId: "ally:mom" },
      { kind: "cardDeal", cardId: "enemy:roommate" },
      { kind: "cardDeal", cardId: "bmem:7" },
      {
        kind: "hearthSweep",
        sourceId: "loc:home",
        targetIds: ["fear:worst", "enemy:roommate"],
        zoneFrom: "scene",
        zoneTo: "visions",
      },
      { kind: "deckShuffle" },
    ]);
    // Run's drift set is exactly {fear:worst, bmem:7}: the first RNG call is
    // Run's shuffle, and the seeded result is deterministic.
    expect(flow.rngTrace).toEqual([
      {
        method: "shuffle",
        args: [["fear:worst", "enemy:boss", "bmem:7"]],
        result: ["fear:worst", "bmem:7", "enemy:boss"],
      },
      { method: "int", args: [3], result: 0 }, // fear escapes to index 0 of [ally:mom, enemy:roommate]
      { method: "int", args: [1], result: 0 }, // home: fear into empty visions at index 0
      { method: "int", args: [2], result: 0 }, // home: enemy:roommate into [fear:worst] at index 0
    ]);
    const runWind = cuesAt(flow, "step12-run").find((cue) => cue.kind === "runWind");
    expect(runWind).toEqual({ kind: "runWind", cardIds: ["fear:worst", "bmem:7"] });

    // UPGRADE_CHOSEN cue-time snapshot (before the final scene exists) — the
    // director's Step 14 copy is generic and free play is ungated, so this
    // timing is safe.
    const upgradeChosenEntry = flow.timeline.find(
      (entry) =>
        entry.at === "step12-run" &&
        entry.event.type === "cue" &&
        entry.event.cue.kind === "upgradeChosen",
    )!;
    expect(upgradeChosenEntry).toBeDefined();
    expect(upgradeChosenEntry.snapshot.round).toBe(3);
    expect(upgradeChosenEntry.snapshot.zones.activeLocation).toBeNull();
    expect(upgradeChosenEntry.snapshot.zones.scene).toEqual(["enemy:boss"]);
    expect(upgradeChosenEntry.snapshot.zones.memory).not.toContain("enemy:boss");
    expect(upgradeChosenEntry.snapshot.actors.find((actor) => actor.id === "ability:fight")).toMatchObject({
      upgraded: true,
      name: "Stand Tall",
    });
    // upgradeChosen < summary #3 < locationArrive(home) < hearthSweep
    const order = flow.timeline.map((entry) =>
      entry.event.type === "cue"
        ? `cue:${entry.event.cue.kind}${entry.event.cue.kind === "locationArrive" ? `:${entry.event.cue.cardId}` : ""}`
        : entry.event.type,
    );
    const upgradeChosenAt = order.indexOf("cue:upgradeChosen");
    const upgradeSummaryAt = order.indexOf("summary", upgradeChosenAt);
    const homeArriveAt = order.indexOf("cue:locationArrive:loc:home");
    const hearthSweepAt = order.indexOf("cue:hearthSweep");
    expect(upgradeChosenAt).toBeGreaterThanOrEqual(0);
    expect(upgradeSummaryAt).toBeGreaterThan(upgradeChosenAt);
    expect(homeArriveAt).toBeGreaterThan(upgradeSummaryAt);
    expect(hearthSweepAt).toBeGreaterThan(homeArriveAt);
    expect(summaries(flow).map((summary) => summary.at)).toEqual([
      "step7-end-turn",
      "step10-end-turn",
      "step12-run",
    ]);
    expect(summaries(flow)[2]).toEqual({
      at: "step12-run",
      lines: [
        "Hell.",
        "YOUR WORST FEAR appears (value 15).",
        "You run.",
        "You escape YOUR WORST FEAR. It slips back into the depths of the dream.",
        "your Favorite Song drifts farthest from you.",
        "Your lucid state deepens.",
      ],
    });

    // Step 14 start: home has drawn all 4 remaining visions, finalScene is
    // true, and Home sweeps both fear:worst and enemy:roommate back.
    snapshot = dream.snapshot;
    expect(snapshot.round).toBe(4);
    expect(snapshot.zones.activeLocation).toBe("loc:home");
    expect(snapshot.cards["loc:home"]?.rounds).toBe(1);
    expect(snapshot.zones.locations).toEqual([]);
    expect(snapshot.zones.scene).toEqual(["ally:mom", "bmem:7"]);
    expect(snapshot.zones.visions).toEqual(["enemy:roommate", "fear:worst"]);
    expect(snapshot.zones.finalScene).toBe(true);
    expect(snapshot.zones.memory).toEqual(S14_MEMORY);
    expect(snapshot.zones.banished).toEqual(["dmem:3"]);
    expect(snapshot.zones.lockedRoom).toEqual([]);
    expect(snapshot.zones.allies).toEqual([{ cardId: "ally:angel", rest: 0 }]);
    expect(snapshot.actions).toEqual({ max: 3, left: 3, used: 0, uses: 0, bonus: 0, roundBonus: 0 });
    expect(snapshot.slots).toBe(1);
    expect(snapshot.fear).toEqual({
      appearances: 2,
      momUsed: false,
      pendingUpgrades: 0,
      upgradesEarned: 1,
      maxUpgrades: null,
      maxAppearances: 4,
    });
    expect(snapshot.cards["fear:worst"]?.v).toBe(15);
    expect(snapshot.score).toMatchObject({ bright: 24, dark: 11, title: "You wake at peace" });
    expect(snapshot.outcome).toBeNull();
    expect(actorOf(snapshot, "ability:help")).toMatchObject({ rest: 0, playable: true });
    expect(actorOf(snapshot, "ability:fight")).toMatchObject({ rest: 0, upgraded: true, name: "Stand Tall" });
    expect(actorOf(snapshot, "ability:embrace")).toMatchObject({ rest: 0, upgraded: false });
    expect(actorOf(snapshot, "ability:challenge")).toMatchObject({ rest: 0 });
    expect(actorOf(snapshot, "ability:run")).toMatchObject({ rest: 1, playable: false });
    expect(actorOf(snapshot, "ability:collapse")).toMatchObject({ rest: 0 });
    expect(actorOf(snapshot, "ally:angel")).toMatchObject({ rest: 0, playable: false });
    expect(snapshot.log).toContain("The last visions. This is the final scene.");
    expect(snapshot.log).toContain("Home sends away YOUR WORST FEAR.");
    expect(snapshot.log).toContain("Home sends away your Room Mate.");

    /* ── Step 14: ungated free play; every input allowed, no nudges ───────── */
    // We intentionally nudged 3 times on Step 1 (all before any allowed input).
    expect(director.nudgeCount).toBe(3);
    expect(director.shouldForceNonCancelable()).toBe(false);
    expect(director.canClickActor("ability:embrace")).toBe(true);
    expect(director.canClickActor("ability:challenge")).toBe(true);
    expect(director.canClickActor("not-a-real-actor")).toBe(true);
    expect(director.canPickCard("anything")).toBe(true);
    expect(director.canPickCard("bmem:7")).toBe(true);
    expect(director.canChooseOption("anything")).toBe(true);
    expect(director.canChooseOption(null)).toBe(true);
    expect(director.canClickEndTurn()).toBe(true);
    expect(director.canClickLockedRoom()).toBe(true);
    expect(director.canUseManualNext()).toBe(true);
    expect(director.canGoBack()).toBe(true);
    expect(director.nudgeCount).toBe(3);
    expect(flow.directorEvents.filter((event) => event.type === "nudge")).toHaveLength(3);

    flow.setAt("step14-end-turn");
    await flow.clickEndTurn();
    expect(promptTitles(flow)).toEqual(DIRECT_PROMPT_TITLES); // no extra prompt
    expect(prompts).toHaveLength(8);
    expect(flow.rngTrace).toHaveLength(4); // no new RNG at Step 14
    snapshot = dream.snapshot;
    expect(snapshot.round).toBe(4);
    expect(snapshot.zones.activeLocation).toBeNull();
    expect(snapshot.zones.locations).toEqual([]);
    expect(snapshot.zones.scene).toEqual([]);
    expect(snapshot.zones.visions).toEqual(["enemy:roommate", "fear:worst"]);
    expect(snapshot.zones.finalScene).toBe(true);
    expect(snapshot.actions).toEqual({ max: 3, left: 3, used: 0, uses: 0, bonus: 0, roundBonus: 0 });
    expect(snapshot.zones.allies).toEqual([]);
    expectEndedAtPeace(flow, FINAL_MEMORY_END_TURN);
    expectFinishedAtStep14(flow);
    expect(flow.directorEvents.filter((event) => event.type === "nudge")).toHaveLength(3);
    expect(flow.directorEvents.filter((event) => event.type === "finish")).toHaveLength(1);
  });

  it("Make Peace variant: the Step 14 upgraded Embrace on bmem:7 scores 37/11 then ends 53/11 in peace", async () => {
    const flow = createTutorialFlow({ upgrade: "upgrade", ability: "embrace", step14: "make-peace" });
    const { dream, director, prompts } = flow;
    await driveToStep14(flow);

    // Same state at Step 14 start as the direct path, but Embrace is upgraded.
    expect(director.currentStep?.id).toBe("final-scene-free-play");
    expect(director.currentStep?.stepLabel).toBe("Step 14 of 14");
    expect(dream.snapshot.round).toBe(4);
    expect(dream.snapshot.zones.scene).toEqual(["ally:mom", "bmem:7"]);
    expect(dream.snapshot.zones.finalScene).toBe(true);
    expect(dream.snapshot.score).toMatchObject({ bright: 24, dark: 11, title: "You wake at peace" });
    expect(actorOf(dream.snapshot, "ability:embrace")).toMatchObject({
      upgraded: true,
      name: "Make Peace",
      rest: 0,
      playable: true,
    });
    expect(promptTitles(flow)).toEqual(DIRECT_PROMPT_TITLES);
    expect(prompts).toHaveLength(8);

    /* ── Step 14: play upgraded Embrace (Make Peace) on bmem:7 ───────────── */
    flow.setAt("step14-make-peace");
    await flow.clickActor("ability:embrace");
    expect(promptTitles(flow)).toEqual([...DIRECT_PROMPT_TITLES, "Embrace which card?"]);
    expect(prompts).toHaveLength(9);
    expect(prompts[8]).toMatchObject({
      at: "step14-make-peace",
      auto: false,
      stepIdBeforeOpen: "final-scene-free-play",
      stepId: "final-scene-free-play",
      request: {
        kind: "pickOnBoard",
        title: "Embrace which card?", // Make Peace reuses the Embrace title
        candidateIds: ["ally:mom", "bmem:7"],
        cancelable: true,
      },
      answer: { kind: "pickOnBoard", cardId: "bmem:7" },
    });
    expect(director.currentStep?.id).toBe("final-scene-free-play");
    expect(director.active).toBe(true);
    expect(director.finished).toBe(false);

    let snapshot = dream.snapshot;
    expect(snapshot.zones.scene).toEqual(["ally:mom"]);
    expect(snapshot.zones.memory).toEqual([...S14_MEMORY, "bmem:7"]);
    expect(snapshot.zones.visions).toEqual(["enemy:roommate", "fear:worst"]);
    expect(snapshot.actions).toEqual({ max: 3, left: 2, used: 1, uses: 1, bonus: 0, roundBonus: 0 });
    expect(actorOf(snapshot, "ability:embrace")).toMatchObject({ rest: 2, playable: false });
    // Make Peace on a bright card behaves like Embrace: value 8 is not zeroed.
    expect(snapshot.cards["bmem:7"]).toMatchObject({ v: 8, altered: { pacified: false } });
    expect(snapshot.score).toMatchObject({ bright: 37, dark: 11, title: "You wake at peace" });
    expect(snapshot.zones.finalScene).toBe(true);
    expect(snapshot.outcome).toBeNull();
    expect(cuesAt(flow, "step14-make-peace")).toEqual([{ kind: "embraceGlow", cardId: "bmem:7" }]);
    expect(flow.rngTrace).toHaveLength(4);

    /* ── Free play End Turn wakes at 53/11 with bmem:7 in memory ──────────── */
    flow.setAt("step14-end-turn");
    await flow.clickEndTurn();
    expect(promptTitles(flow)).toHaveLength(9);
    snapshot = dream.snapshot;
    expect(snapshot.zones.memory).toEqual(FINAL_MEMORY_MAKE_PEACE);
    expect(snapshot.actions).toEqual({ max: 3, left: 2, used: 1, uses: 1, bonus: 0, roundBonus: 0 });
    expect(snapshot.zones.visions).toEqual(["enemy:roommate", "fear:worst"]);
    expectEndedAtPeace(flow, FINAL_MEMORY_MAKE_PEACE);
    expectFinishedAtStep14(flow);
    expect(summaries(flow).at(-1)).toEqual({
      at: "step14-end-turn",
      lines: [
        "your Childhood Home.",
        "YOUR WORST FEAR appears (value 17).",
        "The last visions. This is the final scene.",
        "Home sends away YOUR WORST FEAR.",
        "Home sends away your Room Mate.",
        "You embrace your Favorite Song.",
        "your Childhood Home drifts into memory.",
      ],
    });
    expect(flow.directorEvents.filter((event) => event.type === "nudge")).toEqual([]);
  });

  it("Back on 'Upgrade which ability?' keeps Step 13 active; the re-opened offer does not double-advance", async () => {
    const flow = createTutorialFlow({
      upgrade: "upgrade",
      ability: "embrace",
      backOnce: true,
      step14: "end-turn",
    });
    const { director, prompts } = flow;
    await driveToStep14(flow);

    expect(promptTitles(flow)).toEqual([
      "Embrace which card?",
      "Push which card farthest from you?",
      "A bright vision. Refresh 1 ability.",
      "Whom do you ask for help?",
      "your Guardian Angel",
      "Banish which card?",
      "You grow stronger",
      "Upgrade which ability?",
      "You grow stronger", // re-opened after Back
      "Upgrade which ability?",
    ]);
    expect(prompts).toHaveLength(10);
    // First ability list: Back (null) is allowed on Step 13 via canGoBack()+allowAnyUpgrade.
    expect(prompts[7]).toMatchObject({
      auto: false,
      stepIdBeforeOpen: "permanent-upgrade",
      stepId: "permanent-upgrade",
      request: { kind: "chooseOption", title: "Upgrade which ability?", cancelable: true, cancelLabel: "Back" },
      answer: { kind: "chooseOption", optionId: null },
    });
    // Re-opened "You grow stronger": PROMPT_OPENED(upgrade) is STALE on Step 13.
    expect(prompts[8]).toMatchObject({
      auto: false,
      stepIdBeforeOpen: "permanent-upgrade",
      stepId: "permanent-upgrade",
      request: { kind: "chooseOption", title: "You grow stronger", cancelable: false },
      answer: { kind: "chooseOption", optionId: "upgrade" },
    });
    // Second ability list: the real upgrade choice.
    expect(prompts[9]).toMatchObject({
      auto: false,
      stepIdBeforeOpen: "permanent-upgrade",
      stepId: "permanent-upgrade",
      request: { kind: "chooseOption", title: "Upgrade which ability?", cancelable: true, cancelLabel: "Back" },
      answer: { kind: "chooseOption", optionId: "embrace" },
    });

    // Only 13 advances happened: the stale re-opened offer did not advance
    // Step 13 a second time (the finish below is the 14th and final transition).
    const advances = flow.directorEvents.filter(
      (event): event is Extract<(typeof flow.directorEvents)[number], { type: "advance" }> =>
        event.type === "advance",
    );
    expect(advances).toHaveLength(13);
    expect(advances.map((event) => event.previousStepId)).toEqual(
      TUTORIAL_STEPS.slice(0, 13).map((step) => step.id),
    );
    expect(director.currentStep?.id).toBe("final-scene-free-play");
    expect(director.active).toBe(true);
    expect(flow.dream.snapshot.round).toBe(4);
    expect(flow.dream.snapshot.zones.finalScene).toBe(true);
    expect(actorOf(flow.dream.snapshot, "ability:embrace")).toMatchObject({
      upgraded: true,
      name: "Make Peace",
    });
    expect(flow.dream.snapshot.fear.pendingUpgrades).toBe(0);

    // End Turn without using the upgrade: direct End Turn ending, 53/11.
    flow.setAt("step14-end-turn");
    await flow.clickEndTurn();
    expectEndedAtPeace(flow, FINAL_MEMORY_END_TURN);
    expectFinishedAtStep14(flow);
    expectNoUnexpectedPromptKinds(flow);
  });

  it("choosing 'act' at the upgrade offer still advances Step 13 on UPGRADE_CHOSEN and ends 53/11 with 4 AP", async () => {
    const flow = createTutorialFlow({ upgrade: "act", step14: "end-turn" });
    const { dream, director, prompts } = flow;
    await driveToStep14(flow);

    // No ability list on the act path: 7 prompts so far.
    expect(promptTitles(flow)).toEqual([
      "Embrace which card?",
      "Push which card farthest from you?",
      "A bright vision. Refresh 1 ability.",
      "Whom do you ask for help?",
      "your Guardian Angel",
      "Banish which card?",
      "You grow stronger",
    ]);
    expect(prompts[6]).toMatchObject({
      request: { kind: "chooseOption", title: "You grow stronger", cancelable: false },
      answer: { kind: "chooseOption", optionId: "act" },
    });
    expect(director.currentStep?.id).toBe("final-scene-free-play");
    expect(dream.snapshot.round).toBe(4);
    expect(dream.snapshot.zones.finalScene).toBe(true);
    expect(dream.snapshot.zones.scene).toEqual(["ally:mom", "bmem:7"]);
    expect(dream.snapshot.actions).toEqual({ max: 4, left: 4, used: 0, uses: 0, bonus: 1, roundBonus: 0 });
    expect(dream.snapshot.slots).toBe(1);
    expect(dream.snapshot.score).toMatchObject({ bright: 24, dark: 11, title: "You wake at peace" });

    flow.setAt("step14-end-turn");
    await flow.clickEndTurn();
    expect(promptTitles(flow)).toHaveLength(7);
    expect(dream.snapshot.actions).toEqual({ max: 4, left: 4, used: 0, uses: 0, bonus: 1, roundBonus: 0 });
    expectEndedAtPeace(flow, FINAL_MEMORY_END_TURN);
    expectFinishedAtStep14(flow);
    expectNoUnexpectedPromptKinds(flow);
  });

  it("the alternative auto-answer ability:fight to the Step 6 refresh prompt also completes the flow", async () => {
    const flow = createTutorialFlow({
      upgrade: "upgrade",
      ability: "fight",
      step14: "end-turn",
      refreshAbility: "ability:fight",
    });
    await driveToStep14(flow);

    expect(flow.prompts[2]).toMatchObject({
      auto: true,
      request: {
        title: "A bright vision. Refresh 1 ability.",
        candidateIds: ["ability:fight", "ability:embrace"],
        cancelable: false,
      },
      answer: { kind: "pickOnBoard", cardId: "ability:fight" },
    });
    // Fight was resting (rest 2) when the refresh resolved, so it comes back
    // ready; Challenge then enters Light Rest (rest 1) and is ready next round.
    expect(flow.dream.snapshot.round).toBe(4);
    expect(flow.dream.snapshot.zones.scene).toEqual(["ally:mom", "bmem:7"]);
    expect(flow.director.currentStep?.id).toBe("final-scene-free-play");
    flow.setAt("step14-end-turn");
    await flow.clickEndTurn();
    expectEndedAtPeace(flow, FINAL_MEMORY_END_TURN);
    expectFinishedAtStep14(flow);
  });
});
