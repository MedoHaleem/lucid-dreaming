// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FEAR_CARD_ID } from "../../game/types";
import { createHarness, takeFirst } from "../../test/helpers";
import { Board } from "../board";
import { setStudioManifestForTest, type StudioManifest } from "../studio-assets";
import livingCardsLayer from "./layers/living-cards.layer";
import type { SpecLayerContext } from "./types";

const TEST_MANIFEST: StudioManifest = {
  version: 1,
  loops: {
    fear_worst: { url: "./assets/cards/loops/fear_worst.webm", width: 330, height: 480, bytes: 200000, durationS: 4 },
    ally_angel: { url: "./assets/cards/loops/ally_angel.webm", width: 330, height: 480, bytes: 200000, durationS: 4 },
    bmem_9: { url: "./assets/cards/loops/bmem_9.webm", width: 330, height: 480, bytes: 200000, durationS: 4 },
    dmem_0: { url: "./assets/cards/loops/dmem_0.webm", width: 330, height: 480, bytes: 200000, durationS: 4 },
  },
  morphs: {
    fear_1_to_2: { url: "./assets/cards/morphs/fear_1_to_2.webm", posterUrl: "./assets/cards/morphs/fear_stage_2.webp", bytes: 180000, durationS: 3.6 },
    fear_2_to_3: { url: "./assets/cards/morphs/fear_2_to_3.webm", posterUrl: "./assets/cards/morphs/fear_stage_3.webp", bytes: 180000, durationS: 3.8 },
    transmute_starlight: { url: "./assets/cards/morphs/transmute_starlight.webm", posterUrl: "./assets/cards/morphs/dmem_transmuted.webp", bytes: 180000, durationS: 3.6 },
  },
  parallax: {},
  stems: {
    durationS: 116,
    loopStart: 0,
    loopEnd: 116,
    tracks: {
      core: { url: "./assets/music/stems/core.ogg", bytes: 1500000, durationS: 116 },
      bright: { url: "./assets/music/stems/bright.ogg", bytes: 1500000, durationS: 116 },
      dark: { url: "./assets/music/stems/dark.ogg", bytes: 1500000, durationS: 116 },
      tension: { url: "./assets/music/stems/tension.ogg", bytes: 1500000, durationS: 116 },
    },
  },
  stingers: {
    wake_bright: { url: "./assets/music/stingers/wake_bright.ogg", bytes: 200000, durationS: 16 },
    wake_dark: { url: "./assets/music/stingers/wake_dark.ogg", bytes: 200000, durationS: 16 },
    wake_tie: { url: "./assets/music/stingers/wake_tie.ogg", bytes: 200000, durationS: 16 },
  },
};

function mountDom(): void {
  document.body.innerHTML =
    '<div id="page-paint"></div><main id="app"></main>' +
    '<div id="wrap"><div id="stage"></div>' +
    '<div id="ctl"><button id="bEnd"></button><button id="bJour"></button></div></div>' +
    '<div id="veil" hidden><div id="dlg" class="box"></div></div>';
}

function stubMatchMedia(reduced: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion") ? reduced : false,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

beforeEach(() => {
  mountDom();
  setStudioManifestForTest(TEST_MANIFEST);
  stubMatchMedia(false);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  livingCardsLayer.destroy?.();
  setStudioManifestForTest(undefined);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("living-cards layer", () => {
  it("mounts muted looping video on eligible face-up on-stage cards and pauses when flipped down", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();

    const snap = dream.snapshot;
    snap.zones.scene = [FEAR_CARD_ID, "ally:angel"];
    snap.zones.visions = snap.zones.visions.filter((id: string) => id !== FEAR_CARD_ID && id !== "ally:angel");

    const ctx: SpecLayerContext = {
      board,
      audio: {} as SpecLayerContext["audio"],
      getSnapshot: () => snap,
      getFast: () => false,
      root: document.getElementById("wrap") as HTMLElement,
    };

    livingCardsLayer.init?.(ctx);
    await Promise.resolve();
    board.sync(snap);
    livingCardsLayer.onSync?.(snap, ctx);

    const fearVideo = document.querySelector<HTMLVideoElement>(
      `#stage .card[data-card-id="${FEAR_CARD_ID}"] video.living-art`,
    );
    const angelVideo = document.querySelector<HTMLVideoElement>(
      '#stage .card[data-card-id="ally:angel"] video.living-art',
    );
    expect(fearVideo).not.toBeNull();
    expect(fearVideo?.muted).toBe(true);
    expect(fearVideo?.loop).toBe(true);
    expect(angelVideo).not.toBeNull();

    // Flip face-down / move off-stage -> pauses video.
    const pauseSpy = vi.spyOn(fearVideo!, "pause");
    snap.zones.scene = ["ally:angel"];
    snap.zones.lockedRoom.push(FEAR_CARD_ID);
    board.sync(snap);
    livingCardsLayer.onSync?.(snap, ctx);
    expect(pauseSpy).toHaveBeenCalled();
  });

  it("stays inactive under prefers-reduced-motion: reduce and fast mode", async () => {
    stubMatchMedia(true);
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    const snap = dream.snapshot;
    snap.zones.scene = [FEAR_CARD_ID];
    const ctx: SpecLayerContext = {
      board,
      audio: {} as SpecLayerContext["audio"],
      getSnapshot: () => snap,
      getFast: () => false,
      root: document.getElementById("wrap") as HTMLElement,
    };
    livingCardsLayer.init?.(ctx);
    await Promise.resolve();
    board.sync(snap);
    livingCardsLayer.onSync?.(snap, ctx);
    expect(document.querySelectorAll("video.living-art")).toHaveLength(0);
  });

  it("plays one-shot morph video on fearEnter stage 2 and unmounts on ended after swapping poster", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    const snap = dream.snapshot;
    snap.zones.scene = [FEAR_CARD_ID];
    snap.fear.appearances = 2;

    const ctx: SpecLayerContext = {
      board,
      audio: {} as SpecLayerContext["audio"],
      getSnapshot: () => snap,
      getFast: () => false,
      root: document.getElementById("wrap") as HTMLElement,
    };

    livingCardsLayer.init?.(ctx);
    await Promise.resolve();
    board.sync(snap);
    livingCardsLayer.onSync?.(snap, ctx);

    livingCardsLayer.onCue?.({ kind: "fearEnter", cardId: FEAR_CARD_ID, appearances: 2 }, snap, ctx);
    const morphVideo = document.querySelector<HTMLVideoElement>(
      `#stage .card[data-card-id="${FEAR_CARD_ID}"] video.morph-art`,
    );
    expect(morphVideo).not.toBeNull();
    expect(morphVideo?.dataset.src).toContain("fear_1_to_2.webm");

    morphVideo?.dispatchEvent(new Event("ended"));
    expect(
      document.querySelector(`#stage .card[data-card-id="${FEAR_CARD_ID}"] video.morph-art`),
    ).toBeNull();
    const poster = document.querySelector<HTMLImageElement>(
      `#stage .card[data-card-id="${FEAR_CARD_ID}"] img.art`,
    );
    expect(poster?.getAttribute("src")).toContain("fear_stage_2.webp");
  });

  it("removes living-art video when a card loses candidate/inspected eligibility while still on stage", async () => {
    const { dream } = createHarness({ seed: 20261217, responder: takeFirst });
    await dream.start();
    const board = new Board({ onCardClick: () => {}, onOpenRoom: () => {} });
    board.resetView();
    const snap = dream.snapshot;
    snap.zones.scene = ["bmem:9"];
    snap.zones.visions = snap.zones.visions.filter((id: string) => id !== "bmem:9");

    const ctx: SpecLayerContext = {
      board,
      audio: {} as SpecLayerContext["audio"],
      getSnapshot: () => snap,
      getFast: () => false,
      root: document.getElementById("wrap") as HTMLElement,
    };

    livingCardsLayer.init?.(ctx);
    await Promise.resolve();
    board.selectionIds = new Set(["bmem:9"]);
    board.sync(snap);
    livingCardsLayer.onSync?.(snap, ctx);
    expect(
      document.querySelector('#stage .card[data-card-id="bmem:9"] video.living-art'),
    ).not.toBeNull();

    // Selection ends: bmem:9 stays face-up on stage without .cand or apex tier.
    board.selectionIds = null;
    board.sync(snap);
    livingCardsLayer.onSync?.(snap, ctx);
    expect(
      document.querySelector('#stage .card[data-card-id="bmem:9"] video.living-art'),
    ).toBeNull();
  });
});
