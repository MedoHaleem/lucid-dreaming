// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dream } from "../../game/dream";
import { HeadlessHost } from "../../game/headless-host";
import { Board } from "../board";
import { clearScorePreviewBadges, renderScorePreviewBadges } from "./score-preview";
import { TUTORIAL_PRESET } from "./preset";

function mountShell(): void {
  document.body.innerHTML =
    '<div id="app-root"><main id="app"></main><div id="wrap">' +
    '<div id="contest-scale-bar" class="contest-scale-bar"></div>' +
    '<div id="stage"></div>' +
    '<div class="row" id="ctl"><button class="go" id="bEnd"><span id="end-turn-btn">End turn</span></button></div>' +
    "</div></div>" +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

function makeTutorialDream(): Dream {
  let dream!: Dream;
  const host = new HeadlessHost(
    () => dream.snapshot,
    () => {
      throw new Error("No prompt expected before the Step 3 picker");
    },
  );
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
  return dream;
}

const disposers: Array<() => void> = [];

beforeEach(() => {
  mountShell();
});

afterEach(() => {
  for (const dispose of disposers.splice(0).reverse()) dispose();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

async function mountBoard(): Promise<{ dream: Dream; board: Board }> {
  const dream = makeTutorialDream();
  const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
  board.resetView();
  await dream.start();
  board.sync(dream.snapshot);
  disposers.push(() => board.stopAmbient());
  return { dream, board };
}

describe("renderScorePreviewBadges — real Dream + TUTORIAL_PRESET + board selection", () => {
  it("shows +6 Bright, Memories Contest: 0 → +5 and +11 Bright total on bmem:5 at the Step 3 picker", async () => {
    const { dream, board } = await mountBoard();
    expect(dream.snapshot.score).toMatchObject({ bright: 0, dark: 0 });
    expect(dream.snapshot.cards["bmem:5"]?.v).toBe(6);
    expect(dream.snapshot.zones.scene).toEqual(["bmem:5", "enemy:roommate", "dmem:2"]);

    board.selectionIds = new Set(["bmem:5", "enemy:roommate", "dmem:2"]);
    board.selectionTitle = "Embrace which card?";
    board.sync(dream.snapshot);

    const badges = renderScorePreviewBadges(dream.snapshot, board);
    expect(badges).toHaveLength(3);
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(3);

    const card = document.querySelector<HTMLElement>('#stage .card[data-card-id="bmem:5"]')!;
    const badge = card.querySelector<HTMLElement>(".score-preview-badge")!;
    expect(badge).not.toBeNull();
    expect(badge.textContent).toContain("+6 Bright");
    expect(badge.textContent).toContain("Memories Contest: 0 → +5");
    expect(badge.textContent).toContain("+11 Bright total");
    expect(badge.textContent).not.toContain("Dark total");
    expect(badge.dataset.brightDelta).toBe("+6");
    expect(badge.dataset.brightTotal).toBe("+11");
    expect(badge.getAttribute("aria-hidden")).toBe("true");

    // The other candidates get truthful badges too: enemy = +2 Dark and a lost
    // Allies Contest (0 → -5), total +7 Dark; dmem:2 (value 3) halves to 1 Dark
    // under base Embrace and loses the Memories Contest, total +6 Dark.
    const enemyBadge = document
      .querySelector<HTMLElement>('#stage .card[data-card-id="enemy:roommate"] .score-preview-badge')!;
    expect(enemyBadge.textContent).toContain("+2 Dark");
    expect(enemyBadge.textContent).toContain("Allies Contest: 0 → -5");
    expect(enemyBadge.textContent).toContain("+7 Dark total");
    const darkBadge = document
      .querySelector<HTMLElement>('#stage .card[data-card-id="dmem:2"] .score-preview-badge')!;
    expect(darkBadge.textContent).toContain("+1 Dark");
    expect(darkBadge.textContent).toContain("Memories Contest: 0 → -5");
    expect(darkBadge.textContent).toContain("+6 Dark total");

    // Idempotent: a second render keeps the very same badge nodes.
    const again = renderScorePreviewBadges(dream.snapshot, board);
    expect(again).toHaveLength(3);
    expect(again[0]).toBe(badges[0]);
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(3);

    // Clearing removes every badge but leaves the cards untouched.
    clearScorePreviewBadges();
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(0);
    expect(document.querySelectorAll('#stage .card[data-card-id]').length).toBeGreaterThan(0);
  });

  it("badges only the allowed candidates when an allow-list is supplied (Step 3: bmem:5 only)", async () => {
    const { dream, board } = await mountBoard();
    board.selectionIds = new Set(["bmem:5", "enemy:roommate", "dmem:2"]);
    board.selectionTitle = "Embrace which card?";
    board.sync(dream.snapshot);

    const badges = renderScorePreviewBadges(dream.snapshot, board, document, {
      allowedCardIds: ["bmem:5"],
    });
    expect(badges).toHaveLength(1);
    expect(badges[0]?.dataset.previewTarget).toBe("bmem:5");
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(1);
    const badge = document.querySelector<HTMLElement>(".score-preview-badge")!;
    // Badge content is unchanged by the allow-list.
    expect(badge.textContent).toContain("+6 Bright");
    expect(badge.textContent).toContain("Memories Contest: 0 → +5");
    expect(badge.textContent).toContain("+11 Bright total");
    expect(badge.dataset.brightDelta).toBe("+6");
    expect(badge.dataset.brightTotal).toBe("+11");
    // Forbidden candidates carry no misleading +7/+6 Dark total badges.
    expect(
      document.querySelector('#stage .card[data-card-id="enemy:roommate"] .score-preview-badge'),
    ).toBeNull();
    expect(
      document.querySelector('#stage .card[data-card-id="dmem:2"] .score-preview-badge'),
    ).toBeNull();

    // Idempotent with the same allow-list.
    const again = renderScorePreviewBadges(dream.snapshot, board, document, {
      allowedCardIds: new Set(["bmem:5"]),
    });
    expect(again).toHaveLength(1);
    expect(again[0]).toBe(badges[0]);

    // Changing the allow-list rebuilds to exactly the newly allowed candidate.
    const switched = renderScorePreviewBadges(dream.snapshot, board, document, {
      allowedCardIds: new Set(["enemy:roommate"]),
    });
    expect(switched).toHaveLength(1);
    expect(switched[0]?.dataset.previewTarget).toBe("enemy:roommate");
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(1);
    expect(
      document.querySelector('#stage .card[data-card-id="bmem:5"] .score-preview-badge'),
    ).toBeNull();

    // No allow-list keeps the original "every candidate" behaviour.
    const general = renderScorePreviewBadges(dream.snapshot, board);
    expect(general).toHaveLength(3);
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(3);
  });

  it("removes badges when the selection closes, and does nothing for a non-targeting selection", async () => {
    const { dream, board } = await mountBoard();
    board.selectionIds = new Set(["bmem:5", "enemy:roommate", "dmem:2"]);
    board.selectionTitle = "Embrace which card?";
    board.sync(dream.snapshot);
    renderScorePreviewBadges(dream.snapshot, board);
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(3);

    // Push which card farthest from you? is not a previewable targeting mode.
    board.selectionTitle = "Push which card farthest from you?";
    board.sync(dream.snapshot);
    expect(renderScorePreviewBadges(dream.snapshot, board)).toHaveLength(0);
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(0);

    // Re-open then close the selection entirely.
    board.selectionTitle = "Embrace which card?";
    board.sync(dream.snapshot);
    renderScorePreviewBadges(dream.snapshot, board);
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(3);
    board.selectionIds = null;
    board.selectionTitle = null;
    board.sync(dream.snapshot);
    renderScorePreviewBadges(dream.snapshot, board);
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(0);
  });

  it("only badges candidate scene cards and tolerates candidates that are not in the scene", async () => {
    const { dream, board } = await mountBoard();
    board.selectionIds = new Set(["bmem:5", "not-a-scene-card"]);
    board.selectionTitle = "Embrace which card?";
    board.sync(dream.snapshot);
    const badges = renderScorePreviewBadges(dream.snapshot, board);
    expect(badges).toHaveLength(1);
    expect(badges[0]?.dataset.previewTarget).toBe("bmem:5");
    expect(document.querySelectorAll(".score-preview-badge")).toHaveLength(1);
  });
});
