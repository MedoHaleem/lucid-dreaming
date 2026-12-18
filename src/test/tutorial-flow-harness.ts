import { Dream } from "../game/dream";
import { HeadlessHost, type HeadlessResponder } from "../game/headless-host";
import type {
  AbilityKey,
  DreamAnswer,
  DreamChoice,
  DreamEvent,
  DreamSnapshot,
  RandomSource,
} from "../game/types";
import { TutorialDirector, type TutorialDirectorEvent } from "../ui/tutorial/director";
import { TUTORIAL_PRESET } from "../ui/tutorial/preset";

/**
 * Test-only harness for ticket T2: drives the REAL `Dream` engine with the
 * real `TUTORIAL_PRESET` and `TutorialDirector`, with a scripted responder
 * that follows the validated exploration flow and enforces the director's
 * gating on every scripted answer.
 *
 * This is an adaptation of the validated exploration flow harness, kept here
 * as a tracked test fixture so tests never depend on an exploration branch at
 * runtime; the preset and expected outcomes live in tracked files and tests
 * (`preset.ts`, `flow.test.ts`, `docs/guided-tutorial-qa.md`). Unknown prompts
 * throw, so an unscripted branch shows up as a failure.
 */

export interface TutorialFlowScript {
  /** Answer to the first upgrade dialog ("You grow stronger"). */
  upgrade: "upgrade" | "act" | "ally";
  /** Answer to "Upgrade which ability?" when upgrade === "upgrade"; default "fight". */
  ability?: AbilityKey;
  /** Answer Back (null) once on the ability list; the engine re-asks the first dialog. */
  backOnce?: boolean;
  /** What free play does before ending the final turn; default "end-turn". */
  step14?: "end-turn" | "make-peace";
  /** Auto-answer for the Step 6 refresh prompt; default "ability:embrace". */
  refreshAbility?: "ability:embrace" | "ability:fight";
}

export interface FlowPrompt {
  /** Label set by the test just before the action that opened this prompt. */
  at: string;
  /** Director step when the engine asked, before the host promptOpened hook. */
  stepIdBeforeOpen: string | null;
  /** Director step after the host promptOpened hook (what the player answers on). */
  stepId: string | null;
  /** True only for the auto-answered Step 6 refresh prompt. */
  auto: boolean;
  request: DreamChoice;
  /** The snapshot the HeadlessHost handed the responder at answer time. */
  snapshot: DreamSnapshot;
  answer: DreamAnswer | null;
}

export interface FlowTimelineEntry {
  at: string;
  event: DreamEvent;
  /** The snapshot visible when the event was presented. */
  snapshot: DreamSnapshot;
}

export interface RngCall {
  method: "int" | "pick" | "shuffle";
  args: unknown;
  result: unknown;
}

export interface TutorialFlow {
  dream: Dream;
  host: HeadlessHost;
  director: TutorialDirector;
  prompts: FlowPrompt[];
  timeline: FlowTimelineEntry[];
  directorEvents: TutorialDirectorEvent[];
  rngTrace: RngCall[];
  setAt(label: string): void;
  /** director.start() then dream.start(). */
  startTutorial(): Promise<void>;
  /** Gate on the director, await dream.play(actorId), then report ACTOR_PLAYED. */
  clickActor(actorId: string): Promise<void>;
  /** Gate on the director, await dream.endTurn(), report END_TURN_RESOLVED / GAME_OVER. */
  clickEndTurn(): Promise<void>;
  /** Gate on the director, then advance an info-only step. */
  manualNext(): void;
}

/**
 * Creates a fresh engine + headless host + director. The responder and the
 * host-present hook intentionally invoke director triggers at the exact
 * moments ticket 04's host glue is expected to:
 *
 *   pickOnBoard (user picker)  -> promptOpened("board") at open; canPickCard(chosen) gate
 *   pickOnBoard (refresh)      -> auto-answered as `refreshAbility`, no promptOpened, no gate
 *   chooseOption "You grow stronger"   -> promptOpened("upgrade"); canChooseOption gate
 *   chooseOption other                 -> promptOpened("choice"); canChooseOption gate
 *   cue upgradeChosen          -> director.upgradeChosen()
 *   endTurn() resolves         -> endTurnResolved(); gameOver() when state.over
 *   post-play() in clickActor  -> actorPlayed(actorId) (stale on Step 12 / free play, ignored)
 */
export function createTutorialFlow(script: TutorialFlowScript): TutorialFlow {
  if (script.step14 === "make-peace") {
    if (script.upgrade !== "upgrade" || (script.ability ?? "fight") !== "embrace") {
      throw new Error('step14 "make-peace" requires upgrade === "upgrade" and ability === "embrace"');
    }
  }
  if (script.backOnce && script.upgrade !== "upgrade") {
    throw new Error('backOnce requires upgrade === "upgrade"');
  }

  let dream!: Dream;
  let at = "construct";
  let backRemaining = script.backOnce ? 1 : 0;

  const prompts: FlowPrompt[] = [];
  const timeline: FlowTimelineEntry[] = [];
  const directorEvents: TutorialDirectorEvent[] = [];
  const rngTrace: RngCall[] = [];

  const director = new TutorialDirector();
  director.onChange((event) => {
    directorEvents.push(event);
  });

  /** The scripted answer for a user-facing board picker, keyed by exact prompt title. */
  function chooseCard(request: Extract<DreamChoice, { kind: "pickOnBoard" }>): string | null {
    switch (request.title) {
      case "Embrace which card?":
        // Step 3: bmem:5 is offered. Free-play Make Peace at Step 14 offers ally:mom + bmem:7.
        return request.candidateIds.includes("bmem:5") ? "bmem:5" : "bmem:7";
      case "Push which card farthest from you?":
        return request.candidateIds.includes("enemy:roommate") ? "enemy:roommate" : "bmem:7";
      case "Whom do you ask for help?":
        return "ally:angel";
      case "Banish which card?":
        return "dmem:3";
      case "Push a second card?":
        return null;
      default:
        throw new Error(
          `Unexpected board prompt: "${request.title}" [${request.candidateIds.join(", ")}]`,
        );
    }
  }

  /** The scripted answer for a user-facing option modal, keyed by exact prompt title. */
  function chooseOption(request: Extract<DreamChoice, { kind: "chooseOption" }>): string | null {
    switch (request.title) {
      case "your Guardian Angel":
        return "recruit";
      case "You grow stronger":
        return script.upgrade;
      case "Upgrade which ability?": {
        if (backRemaining > 0) {
          backRemaining -= 1;
          return null;
        }
        return script.ability ?? "fight";
      }
      default:
        throw new Error(`Unexpected option prompt: "${request.title}"`);
    }
  }

  const respond: HeadlessResponder = (request, snapshot): DreamAnswer => {
    const prompt: FlowPrompt = {
      at,
      stepIdBeforeOpen: director.currentStep?.id ?? null,
      stepId: director.currentStep?.id ?? null,
      auto: false,
      request,
      snapshot,
      answer: null,
    };
    prompts.push(prompt);

    if (request.kind === "pickOnBoard") {
      if (request.title === "A bright vision. Refresh 1 ability.") {
        // H1: this prompt opens inside play("ability:challenge") and is
        // auto-answered by the host layer. It must NOT be gated against Step
        // 6's allowedInput and must NOT fire PROMPT_OPENED(board).
        prompt.auto = true;
        if (request.cancelable !== false) {
          throw new Error("The refresh prompt is expected to be non-cancelable");
        }
        const answer: DreamAnswer = {
          kind: "pickOnBoard",
          cardId: script.refreshAbility ?? "ability:embrace",
        };
        prompt.answer = answer;
        return answer;
      }

      // A user-facing board picker just opened.
      if (request.cancelable !== true) {
        throw new Error(`Expected engine cancelable=true for "${request.title}"`);
      }
      director.promptOpened("board");
      prompt.stepId = director.currentStep?.id ?? null;
      const cardId = chooseCard(request);
      // Enforce the same strict gate ticket 04 will: the scripted pick must
      // be allowed. (Board pickers are never allowed to cancel in this flow.)
      if (cardId === null) {
        throw new Error(`Unexpected null board answer for "${request.title}"`);
      }
      if (!director.canPickCard(cardId)) {
        throw new Error(
          `Scripted card pick "${cardId}" for "${request.title}" is not allowed at step ${director.currentStep?.id}`,
        );
      }
      const answer: DreamAnswer = { kind: "pickOnBoard", cardId };
      prompt.answer = answer;
      return answer;
    }

    if (request.kind === "chooseOption") {
      const isUpgradeOffer = request.title === "You grow stronger";
      const isAbilityList = request.title === "Upgrade which ability?";
      if (isUpgradeOffer) {
        if (request.cancelable !== false) {
          throw new Error('Expected "You grow stronger" to be engine non-cancelable');
        }
        director.promptOpened("upgrade");
      } else {
        if (isAbilityList && request.cancelable !== true) {
          throw new Error('Expected "Upgrade which ability?" to be engine cancelable (Back)');
        }
        director.promptOpened("choice");
      }
      prompt.stepId = director.currentStep?.id ?? null;

      const optionId = chooseOption(request);
      if (optionId === null) {
        // Back: only the Step 13 ability list (allowAnyUpgrade) may go Back.
        if (!isAbilityList || !director.canGoBack() || !director.canChooseOption(null)) {
          throw new Error(
            `Back (null) on "${request.title}" is not allowed at step ${director.currentStep?.id}`,
          );
        }
      } else if (!director.canChooseOption(optionId)) {
        throw new Error(
          `Scripted option "${optionId}" for "${request.title}" is not allowed at step ${director.currentStep?.id}`,
        );
      }
      const answer: DreamAnswer = { kind: "chooseOption", optionId };
      prompt.answer = answer;
      return answer;
    }

    throw new Error(`Unexpected prompt kind: ${request.kind}`);
  };

  const host = new HeadlessHost(() => dream.snapshot, respond);
  const originalPresent = host.present.bind(host);
  host.present = (event: DreamEvent): void => {
    if (event.type === "summary" || event.type === "finished" || event.type === "cue") {
      timeline.push({ at, event, snapshot: dream.snapshot });
    }
    // UPGRADE_CHOSEN fires when the engine emits its `upgradeChosen` cue,
    // i.e. after the whole upgrade choice completes (never for Back).
    if (event.type === "cue" && event.cue.kind === "upgradeChosen") {
      director.upgradeChosen();
    }
    originalPresent(event);
  };

  dream = new Dream({
    ranks: TUTORIAL_PRESET.ranks,
    host,
    tutorialPreset: {
      seed: TUTORIAL_PRESET.seed,
      ranks: {
        bright: [...TUTORIAL_PRESET.ranks.bright],
        dark: [...TUTORIAL_PRESET.ranks.dark],
      },
      locationIds: [...TUTORIAL_PRESET.locationIds],
      visionIds: [...TUTORIAL_PRESET.visionIds],
    },
  });

  // Wrap the preset-seeded PRNG after construction so every RNG call is
  // visible while still using the preset-seeded source (no `rng` option).
  const rng: RandomSource = dream.rng;
  const raw = {
    int: rng.int.bind(rng),
    pick: rng.pick.bind(rng),
    shuffle: rng.shuffle.bind(rng),
  };
  rng.int = (max: number) => {
    const result = raw.int(max);
    rngTrace.push({ method: "int", args: [max], result });
    return result;
  };
  rng.pick = <T,>(items: readonly T[]): T => {
    const result = raw.pick(items);
    rngTrace.push({ method: "pick", args: [[...items]], result });
    return result;
  };
  rng.shuffle = <T,>(items: T[]): T[] => {
    const input = [...items];
    const result = raw.shuffle(items);
    rngTrace.push({ method: "shuffle", args: [input], result: [...result] });
    return result;
  };

  async function clickActor(actorId: string): Promise<void> {
    if (!director.canClickActor(actorId)) {
      throw new Error(`clickActor("${actorId}") is not allowed at step ${director.currentStep?.id}`);
    }
    await dream.play(actorId);
    // ACTOR_PLAYED fires on successful resolution, never on click. On Step 12
    // the director already moved to Step 13 when the upgrade offer opened, so
    // this report is a stale no-op there; on free play it is also ignored.
    director.actorPlayed(actorId);
  }

  async function clickEndTurn(): Promise<void> {
    if (!director.canClickEndTurn()) {
      throw new Error(`clickEndTurn() is not allowed at step ${director.currentStep?.id}`);
    }
    await dream.endTurn();
    director.endTurnResolved();
    // GAME_OVER fires when state.over is true. Steps 7/10 still have an
    // outcome of null; Step 14 ends the dream and finishes the tutorial.
    if (dream.snapshot.outcome) director.gameOver();
  }

  function manualNext(): void {
    if (!director.canUseManualNext()) {
      throw new Error(`manualNext() is not allowed at step ${director.currentStep?.id}`);
    }
    director.manualNext();
  }

  async function startTutorial(): Promise<void> {
    director.start();
    await dream.start();
  }

  return {
    dream,
    host,
    director,
    prompts,
    timeline,
    directorEvents,
    rngTrace,
    setAt(label: string): void {
      at = label;
    },
    startTutorial,
    clickActor,
    clickEndTurn,
    manualNext,
  };
}
