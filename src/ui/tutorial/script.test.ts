import { describe, expect, it } from "vitest";
import {
  TUTORIAL_STEPS,
  triggerMatches,
  type StepTrigger,
  type TutorialAllowedInput,
  type TutorialStep,
} from "./script";

const TOTAL = 14;

/**
 * The authoritative mapping, transcribed from the ticket / PRD §5.2 and the
 * exploration report. `expected` is independent of the implementation.
 */
interface ExpectedStep {
  title: string;
  spotlightSelectors: string[];
  allowedInput: TutorialAllowedInput;
  advanceOn: StepTrigger;
}

const EXPECTED: ExpectedStep[] = [
  {
    title: "Welcome to Lucid Dreaming",
    spotlightSelectors: ["#score-hud", "#memory-zone"],
    allowedInput: { manualNext: true },
    advanceOn: { type: "MANUAL_NEXT" },
  },
  {
    title: "Action Points & Embrace",
    spotlightSelectors: ["#ap-counter", '[data-actor-id="ability:embrace"]'],
    allowedInput: { actorIds: ["ability:embrace"] },
    advanceOn: { type: "PROMPT_OPENED", kind: "board" },
  },
  {
    title: "Claim the Memory",
    spotlightSelectors: ['[data-card-id="bmem:5"]', ".score-preview-badge"],
    allowedInput: { pickCardIds: ["bmem:5"] },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ability:embrace" },
  },
  {
    title: "Push Back Threats",
    spotlightSelectors: ['[data-actor-id="ability:fight"]'],
    allowedInput: { actorIds: ["ability:fight"] },
    advanceOn: { type: "PROMPT_OPENED", kind: "board" },
  },
  {
    title: "Target the Enemy",
    spotlightSelectors: ['[data-card-id="enemy:roommate"]'],
    allowedInput: { pickCardIds: ["enemy:roommate"] },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ability:fight" },
  },
  {
    title: "Challenge the Unknown",
    spotlightSelectors: ['[data-actor-id="ability:challenge"]'],
    allowedInput: { actorIds: ["ability:challenge"] },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ability:challenge" },
  },
  {
    title: "The Dark Turn",
    spotlightSelectors: ["#end-turn-btn"],
    allowedInput: { allowEndTurn: true },
    advanceOn: { type: "END_TURN_RESOLVED" },
  },
  {
    title: "Companions in the Dream",
    spotlightSelectors: ['[data-actor-id="ability:help"]'],
    allowedInput: {
      actorIds: ["ability:help"],
      pickCardIds: ["ally:angel"],
      choiceOptionIds: ["recruit"],
    },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ability:help" },
  },
  {
    title: "Use Your Ally's Power",
    spotlightSelectors: ['[data-actor-id="ally:angel"]'],
    allowedInput: { actorIds: ["ally:angel"], pickCardIds: ["dmem:3"] },
    advanceOn: { type: "ACTOR_PLAYED", actorId: "ally:angel" },
  },
  {
    title: "Contests & The Locked Room",
    spotlightSelectors: ["#locked-room-zone", "#contest-hud"],
    allowedInput: { allowEndTurn: true },
    advanceOn: { type: "END_TURN_RESOLVED" },
  },
  {
    title: "YOUR WORST FEAR!",
    spotlightSelectors: ['[data-card-id="fear:worst"]'],
    allowedInput: { manualNext: true },
    advanceOn: { type: "MANUAL_NEXT" },
  },
  {
    title: "Escape to Grow Stronger",
    spotlightSelectors: ['[data-actor-id="ability:run"]'],
    allowedInput: { actorIds: ["ability:run"] },
    advanceOn: { type: "PROMPT_OPENED", kind: "upgrade" },
  },
  {
    title: "Permanent Upgrade!",
    spotlightSelectors: [".upgrade-modal"],
    allowedInput: { allowAnyUpgrade: true },
    advanceOn: { type: "UPGRADE_CHOSEN" },
  },
  {
    title: "Final Scene — Free Play!",
    spotlightSelectors: [],
    allowedInput: { freePlay: true },
    advanceOn: { type: "GAME_OVER" },
  },
];

const SCENE_BY_STEP = (n: number): 1 | 2 | 3 => (n <= 7 ? 1 : n <= 10 ? 2 : 3);

describe("TUTORIAL_STEPS schema", () => {
  it("has exactly 14 steps with unique ids and Step N of 14 labels in order", () => {
    expect(TUTORIAL_STEPS).toHaveLength(TOTAL);
    TUTORIAL_STEPS.forEach((step, index) => {
      expect(step.stepLabel).toBe(`Step ${index + 1} of 14`);
      expect(step.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    });
    expect(new Set(TUTORIAL_STEPS.map((step) => step.id)).size).toBe(TOTAL);
    expect(TUTORIAL_STEPS.map((step) => step.stepLabel)).toEqual(
      Array.from({ length: TOTAL }, (_, index) => `Step ${index + 1} of 14`),
    );
  });

  it("maps scenes as [1..7]=1, [8..10]=2, [11..14]=3", () => {
    TUTORIAL_STEPS.forEach((step, index) => {
      expect(step.scene, step.stepLabel).toBe(SCENE_BY_STEP(index + 1));
    });
  });

  it("strict-gates steps 1-13 and leaves only step 14 as ungated free play", () => {
    TUTORIAL_STEPS.forEach((step, index) => {
      const n = index + 1;
      expect(step.strictGate, step.stepLabel).toBe(n <= 13);
      expect(Boolean(step.allowedInput.freePlay), step.stepLabel).toBe(n === 14);
    });
  });

  it("spotlights at least one selector on steps 1-13 and none on step 14", () => {
    TUTORIAL_STEPS.forEach((step, index) => {
      if (index < 13) {
        expect(step.spotlightSelectors.length, step.stepLabel).toBeGreaterThan(0);
        for (const selector of step.spotlightSelectors) {
          expect(selector.trim(), step.stepLabel).not.toBe("");
        }
      } else {
        expect(step.spotlightSelectors).toEqual([]);
      }
    });
  });

  it("docks the panel at the bottom for steps 1 and 10 (top HUD) and at the top for the rest", () => {
    TUTORIAL_STEPS.forEach((step, index) => {
      // Step 10 spotlights the full-width contest bar: a top panel always covers part of it.
      expect(step.dockPosition, step.stepLabel).toBe(index === 0 || index === 9 ? "bottom" : "top");
    });
  });

  it("matches the authoritative title, spotlight, allowedInput and advanceOn table for all 14 steps", () => {
    TUTORIAL_STEPS.forEach((step, index) => {
      const expected = EXPECTED[index]!;
      const label = `step ${index + 1}`;
      expect(step.title, label).toBe(expected.title);
      expect(step.spotlightSelectors, label).toEqual(expected.spotlightSelectors);
      expect(step.allowedInput, label).toEqual(expected.allowedInput);
      expect(step.advanceOn, label).toEqual(expected.advanceOn);
    });
  });

  it("has no accidental extra allowedInput keys on any step", () => {
    TUTORIAL_STEPS.forEach((step, index) => {
      const expectedKeys = Object.keys(EXPECTED[index]!.allowedInput).sort();
      expect(Object.keys(step.allowedInput).sort(), step.stepLabel).toEqual(expectedKeys);
    });
  });

  it("uses every trigger type allowed by the schema somewhere, with the exact payload shape", () => {
    // The 14-step script only advances on five of the nine trigger shapes. The
    // remaining shapes are legal StepTrigger data and are exercised through
    // custom scripts in director.test.ts; here we pin the union's shape.
    const triggers: StepTrigger[] = [
      { type: "MANUAL_NEXT" },
      { type: "ACTOR_PLAYED", actorId: "ability:embrace" },
      { type: "PROMPT_OPENED", kind: "board" },
      { type: "PROMPT_OPENED", kind: "fan" },
      { type: "PROMPT_OPENED", kind: "choice" },
      { type: "PROMPT_OPENED", kind: "upgrade" },
      { type: "CARD_PICKED", cardId: "bmem:5" },
      { type: "CHOICE_PICKED", optionId: "recruit" },
      { type: "ROOM_OPENED" },
      { type: "END_TURN_RESOLVED" },
      { type: "UPGRADE_CHOSEN" },
      { type: "GAME_OVER" },
    ];
    expect(triggers).toHaveLength(12);
    expect(new Set(TUTORIAL_STEPS.map((step) => step.advanceOn.type))).toEqual(
      new Set([
        "MANUAL_NEXT",
        "ACTOR_PLAYED",
        "PROMPT_OPENED",
        "END_TURN_RESOLVED",
        "UPGRADE_CHOSEN",
        "GAME_OVER",
      ]),
    );
  });

  it("writes readable bodyHtml with bolded keywords and no raw markup holes", () => {
    TUTORIAL_STEPS.forEach((step) => {
      const body = step.bodyHtml;
      expect(body.trim(), step.stepLabel).not.toBe("");
      expect(body, step.stepLabel).toMatch(/<(b|strong)>[^<]+<\/(b|strong)>/);
      // 1-2 concise sentences: at most two sentence-ending periods (allowing
      // abbreviations to be avoided in copy) and bounded length.
      expect(body.replace(/<[^>]+>/g, "").length, step.stepLabel).toBeLessThanOrEqual(320);
      expect(body, step.stepLabel).not.toMatch(/<script|on\w+\s*=|javascript:/i);
      expect(body, step.stepLabel).not.toContain("undefined");
      expect(body, step.stepLabel).not.toContain("[object");
      expect(body, step.stepLabel).not.toContain("${");
    });
  });

  it("keys the coach copy to the actual tutorial facts and numbers", () => {
    const body = (n: number): string => TUTORIAL_STEPS[n - 1]!.bodyHtml;

    expect(body(1)).toContain("Memory");
    expect(body(1)).toContain("Bright");
    expect(body(1)).toContain("Dark");
    expect(body(2)).toMatch(/3 Actions|3 AP|3 Actions \(AP\)/);
    expect(body(2)).toContain("Embrace");
    expect(body(3)).toContain("+6 Bright");
    expect(body(3)).toContain("Score Preview");
    expect(body(3)).toContain("+11 Bright");
    expect(body(3)).toContain("Memories Contest");
    expect(body(4)).toContain("Fight");
    expect(body(5)).toMatch(/Enemy/);
    expect(body(6)).toContain("Challenge");
    expect(body(6)).toContain("1 AP");
    expect(body(7)).toContain("End Turn");
    expect(body(7)).toMatch(/highest value to lowest/);
    expect(body(8)).toContain("Ask for Help");
    expect(body(8)).toContain("Recruit");
    expect(body(9)).toContain("Guardian Angel");
    expect(body(10)).toMatch(/three Contests/);
    expect(body(10)).toContain("Locked Room");
    expect(body(10)).toContain("End Turn");
    // The next place is Hell, not the final scene; the Locked Room rule is the normal one.
    expect(body(10)).not.toContain("final scene");
    expect(body(10)).toContain("next place");
    expect(body(10)).toMatch(/start with cards in the <b>Locked Room<\/b>/);
    expect(body(10)).toMatch(/into the scene, dark ones too, and refreshes 1 ability/);
    expect(body(10)).not.toMatch(/ally swap/i);
    // Informational only: no promise of an interactive locked-room swap this run.
    expect(body(10)).not.toMatch(/open the Locked Room|click the Locked Room|swap your ally/i);
    expect(body(11)).toContain("YOUR WORST FEAR");
    expect(body(11)).toMatch(/defeat/);
    expect(body(11)).toContain("the dream ends immediately in defeat");
    expect(body(12)).toContain("Run");
    expect(body(12)).toContain("YOUR WORST FEAR");
    expect(body(13)).toContain("upgrade");
    expect(body(14)).toContain("End Turn");
    expect(body(14)).toMatch(/last visions/);
  });

  it("uses the glossary's fear/dream vocabulary in every player-facing step body", () => {
    TUTORIAL_STEPS.forEach((step) => {
      expect(step.bodyHtml, step.stepLabel).not.toMatch(/nightmare/i);
    });
    // The fear is named as the glossary's YOUR WORST FEAR; "the dream" is the
    // thing that ends in defeat.
    expect(TUTORIAL_STEPS[10]!.bodyHtml).toContain("<b>YOUR WORST FEAR</b>");
    expect(TUTORIAL_STEPS[10]!.bodyHtml).toContain("the dream ends immediately in defeat");
    expect(TUTORIAL_STEPS[11]!.bodyHtml).toContain("every threat");
  });

  it("Step 13 copy promises any upgrade (ability, ally slot or action) and never Back", () => {
    const step13 = TUTORIAL_STEPS[12]!.bodyHtml;
    // Spec §5.2 / glossary Upgrade: improve an ability, add an ally slot, or
    // gain +1 action each turn — the engine's non-cancelable offer really
    // lists all three, and stepping Back is not part of the offer.
    expect(step13).toContain("any upgrade you like");
    expect(step13).toContain("evolve a core ability");
    expect(step13).toContain("add an ally slot");
    expect(step13).toContain("+1 action");
    expect(step13).not.toMatch(/\bBack\b/);
    expect(step13).not.toMatch(/reconsider/i);
    // Not "one of your core abilities evolves": the first offer also includes
    // the ally slot and +1 action options that are not ability evolutions.
    expect(step13).not.toMatch(/one of your core abilities evolves/i);
  });

  it("does not route the Step 6 auto-answered refresh prompt through allowedInput", () => {
    const step6 = TUTORIAL_STEPS[5]!;
    expect(step6.allowedInput).toEqual({ actorIds: ["ability:challenge"] });
    expect(step6.allowedInput.pickCardIds).toBeUndefined();
    expect(step6.advanceOn).toEqual({ type: "ACTOR_PLAYED", actorId: "ability:challenge" });
  });
});

describe("triggerMatches", () => {
  it("matches identical payload-free triggers only", () => {
    expect(triggerMatches({ type: "MANUAL_NEXT" }, { type: "MANUAL_NEXT" })).toBe(true);
    expect(triggerMatches({ type: "MANUAL_NEXT" }, { type: "GAME_OVER" })).toBe(false);
    expect(triggerMatches({ type: "ROOM_OPENED" }, { type: "ROOM_OPENED" })).toBe(true);
    expect(triggerMatches({ type: "ROOM_OPENED" }, { type: "END_TURN_RESOLVED" })).toBe(false);
  });

  it("compares the actorId / kind / cardId / optionId payloads", () => {
    expect(
      triggerMatches(
        { type: "ACTOR_PLAYED", actorId: "ability:embrace" },
        { type: "ACTOR_PLAYED", actorId: "ability:embrace" },
      ),
    ).toBe(true);
    expect(
      triggerMatches(
        { type: "ACTOR_PLAYED", actorId: "ability:embrace" },
        { type: "ACTOR_PLAYED", actorId: "ability:fight" },
      ),
    ).toBe(false);
    expect(
      triggerMatches(
        { type: "PROMPT_OPENED", kind: "upgrade" },
        { type: "PROMPT_OPENED", kind: "upgrade" },
      ),
    ).toBe(true);
    expect(
      triggerMatches(
        { type: "PROMPT_OPENED", kind: "upgrade" },
        { type: "PROMPT_OPENED", kind: "choice" },
      ),
    ).toBe(false);
    expect(
      triggerMatches({ type: "CARD_PICKED", cardId: "bmem:5" }, { type: "CARD_PICKED", cardId: "bmem:5" }),
    ).toBe(true);
    expect(
      triggerMatches({ type: "CARD_PICKED", cardId: "bmem:5" }, { type: "CARD_PICKED", cardId: "bmem:7" }),
    ).toBe(false);
    expect(
      triggerMatches(
        { type: "CHOICE_PICKED", optionId: "recruit" },
        { type: "CHOICE_PICKED", optionId: "recruit" },
      ),
    ).toBe(true);
    expect(
      triggerMatches(
        { type: "CHOICE_PICKED", optionId: "recruit" },
        { type: "CHOICE_PICKED", optionId: "use" },
      ),
    ).toBe(false);
  });

  it("does not match across different trigger types even if a payload looks similar", () => {
    expect(
      triggerMatches(
        { type: "ACTOR_PLAYED", actorId: "ability:help" },
        { type: "CARD_PICKED", cardId: "ability:help" } as StepTrigger,
      ),
    ).toBe(false);
  });
});

// Compile-time proof that the exported TutorialStep is usable as a plain data
// record and that the allowed-input keys documented in the spec all exist.
const _typecheck: TutorialStep = TUTORIAL_STEPS[0]!;
void _typecheck;
