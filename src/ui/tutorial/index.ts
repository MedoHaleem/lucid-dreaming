/**
 * Public entry point for the Guided Tutorial's DOM-free core (ticket 02).
 *
 * Three modules, all pure data/state (no DOM, no engine imports):
 *
 *   preset.ts   TUTORIAL_RANKS / TUTORIAL_PRESET — exact seed, fixed 1..10
 *               ranks, locationIds ["loc:tree","loc:hell","loc:home"] and the
 *               11-card vision stack. Pass straight to
 *               `new Dream({ tutorialPreset: TUTORIAL_PRESET })`.
 *
 *   script.ts   TUTORIAL_STEPS — the ordered 14-step content/gating/trigger
 *               table, plus StepTrigger / TutorialStep / TutorialAllowedInput
 *               types and the pure `triggerMatches(expected, actual)` helper.
 *
 *   director.ts TutorialDirector — start()/stop()/complete() lifecycle,
 *               `notify(trigger)` plus dedicated trigger methods, all
 *               `can*` gating predicates with automatic coach nudge, and an
 *               `onChange`/`subscribe` event stream for the overlay.
 *
 * Quick consumer recipes
 * ----------------------
 * Overlay (ticket 03):
 *
 *   const off = director.onChange((event) => {
 *     renderPanel(event.state.step);                 // null when inactive
 *     applyFocus(event.state.step?.spotlightSelectors ?? []);
 *     if (event.type === "nudge") pulseCoachPanel();
 *     if (event.type === "stop" || event.type === "finish") hideOverlay();
 *   });
 *
 * App/host wiring (ticket 04):
 *
 *   director.start();                                // on Guided Tutorial launch
 *   if (!director.canClickActor(actorId)) return;    // before play(actorId)
 *   await dream.play(actorId);
 *   director.actorPlayed(actorId);                   // after play resolves
 *   if (!director.canClickEndTurn()) return;         // before endTurn()
 *   await dream.endTurn();
 *   director.endTurnResolved();                      // after endTurn resolves
 *   if (dream.snapshot.outcome) director.gameOver(); // when state.over
 *   const cancelable = !director.shouldForceNonCancelable() || director.canGoBack();
 *   director.stop();                                 // on Exit Tutorial
 *
 * See `director.ts` for the full trigger/gating contract and the host notes
 * about the Step 6 auto-answered refresh prompt, summary dialogs, Step 13
 * Back, and Step 14 timing.
 */

export { TUTORIAL_PRESET, TUTORIAL_RANKS, TUTORIAL_SEED } from "./preset";
export {
  TUTORIAL_STEPS,
  TUTORIAL_STEP_COUNT,
  triggerMatches,
  type PromptKind,
  type StepTrigger,
  type TutorialAllowedInput,
  type TutorialStep,
} from "./script";
export {
  TutorialDirector,
  type TutorialChangeListener,
  type TutorialDirectorEvent,
  type TutorialDirectorListener,
  type TutorialDirectorState,
} from "./director";
