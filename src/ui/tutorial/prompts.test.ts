import { describe, expect, it } from "vitest";
import { createTutorialFlow } from "../../test/tutorial-flow-harness";
import {
  BRIGHT_REFRESH_PROMPT_TITLE,
  UPGRADE_ABILITY_PROMPT_TITLE,
  UPGRADE_OFFER_PROMPT_TITLE,
  UPGRADE_PROMPT_TITLES,
  isBrightRefreshPromptTitle,
  isUpgradePromptTitle,
} from "./prompts";

describe("shared tutorial prompt-title predicates", () => {
  it("matches both upgrade dialog titles and nothing else", () => {
    expect(UPGRADE_PROMPT_TITLES).toEqual(["You grow stronger", "Upgrade which ability?"]);
    for (const title of UPGRADE_PROMPT_TITLES) expect(isUpgradePromptTitle(title)).toBe(true);
    for (const other of [
      BRIGHT_REFRESH_PROMPT_TITLE,
      "your Guardian Angel",
      "Embrace which card?",
      "You grow stronger!",
      "",
    ]) {
      expect(isUpgradePromptTitle(other), other).toBe(false);
    }
  });

  it("matches only the bright-reveal refresh title, not the Locked Room refresh", () => {
    expect(BRIGHT_REFRESH_PROMPT_TITLE).toBe("A bright vision. Refresh 1 ability.");
    expect(isBrightRefreshPromptTitle(BRIGHT_REFRESH_PROMPT_TITLE)).toBe(true);
    expect(isBrightRefreshPromptTitle("The locked room clears your mind. Refresh 1 ability.")).toBe(
      false,
    );
    expect(isBrightRefreshPromptTitle("You grow stronger")).toBe(false);
  });

  it("covers the prompt titles and upgrade options the real engine emits in the tutorial flow", async () => {
    // Drive the real Dream + TUTORIAL_PRESET + Director to Step 14, exactly as
    // the validated flow does, and inspect the prompts the engine really asked.
    const flow = createTutorialFlow({ upgrade: "upgrade", ability: "fight" });
    await flow.startTutorial();
    flow.manualNext(); // 1 -> 2
    await flow.clickActor("ability:embrace"); // 2 -> 4 (Step 3 pick inside)
    await flow.clickActor("ability:fight"); // 4 -> 6 (Step 5 pick inside)
    await flow.clickActor("ability:challenge"); // 6 -> 7 (refresh auto-answered)
    await flow.clickEndTurn(); // 7 -> 8
    await flow.clickActor("ability:help"); // 8 -> 9 (angel + recruit inside)
    await flow.clickActor("ally:angel"); // 9 -> 10 (banish inside)
    await flow.clickEndTurn(); // 10 -> 11
    flow.manualNext(); // 11 -> 12
    await flow.clickActor("ability:run"); // 12 -> 13 -> 14 (upgrade inside)

    const requests = flow.prompts.map((prompt) => prompt.request);
    const optionRequests = requests.filter(
      (request): request is Extract<typeof request, { kind: "chooseOption" }> =>
        request.kind === "chooseOption",
    );
    expect(optionRequests.map((request) => request.title)).toEqual([
      "your Guardian Angel",
      UPGRADE_OFFER_PROMPT_TITLE,
      UPGRADE_ABILITY_PROMPT_TITLE,
    ]);
    // The predicates classify exactly the upgrade dialogs the engine emitted.
    expect(optionRequests.map((request) => request.title).filter(isUpgradePromptTitle)).toEqual([
      ...UPGRADE_PROMPT_TITLES,
    ]);
    expect(optionRequests.filter((request) => isUpgradePromptTitle(request.title))).toHaveLength(2);
    expect(isUpgradePromptTitle("your Guardian Angel")).toBe(false);

    // "You grow stronger" really offers all three upgrades the copy promises.
    const offer = optionRequests.find((request) => request.title === UPGRADE_OFFER_PROMPT_TITLE)!;
    expect(offer.cancelable).toBe(false);
    expect(offer.options.map((option) => option.id)).toEqual(["upgrade", "ally", "act"]);
    expect(offer.options.map((option) => option.label)).toEqual([
      "Upgrade an ability",
      "Add space for another ally",
      "Get +1 action, permanently",
    ]);
    const abilityList = optionRequests.find(
      (request) => request.title === UPGRADE_ABILITY_PROMPT_TITLE,
    )!;
    expect(abilityList.cancelable).toBe(true);
    expect(abilityList.cancelLabel).toBe("Back");
    expect(abilityList.options).toHaveLength(6);

    // The Step 6 auto-answered refresh is exactly the bright-reveal title; no
    // other emitted board/fan prompt is misclassified as the auto-answer.
    const refreshRequests = requests.filter((request) =>
      isBrightRefreshPromptTitle(request.title),
    );
    expect(refreshRequests).toHaveLength(1);
    expect(refreshRequests[0]?.title).toBe(BRIGHT_REFRESH_PROMPT_TITLE);
    expect(flow.prompts.filter((prompt) => prompt.auto).map((prompt) => prompt.request.title)).toEqual([
      BRIGHT_REFRESH_PROMPT_TITLE,
    ]);
    expect(requests.filter((request) => request.kind === "pickOnBoard").map((request) => request.title)).toContain(
      BRIGHT_REFRESH_PROMPT_TITLE,
    );
  });
});
