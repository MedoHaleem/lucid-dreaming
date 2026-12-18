import { FEAR_CARD_ID, type DreamCue, type DreamSnapshot } from "../../../game/types";
import { prefersReducedMotion } from "../../dom";
import {
  livingLoopForCard,
  loadStudioManifest,
  morphForEvent,
  type MorphKey,
  type StudioManifest,
} from "../../studio-assets";
import type { SpecLayer, SpecLayerContext } from "../types";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const MORPH_TIMEOUT_MS = 4500;

let manifest: StudioManifest | null = null;
let reducedMotion = false;
let motionQuery: MediaQueryList | null = null;
let motionHandler: ((event: MediaQueryListEvent) => void) | null = null;
let visibilityBound = false;
let lastCtx: SpecLayerContext | null = null;
const preloadedMorphs = new Set<string>();
const activeMorphTimers = new Map<string, number>();
const mountedLivingCards = new Set<HTMLElement>();

function isBlocked(ctx: SpecLayerContext): boolean {
  return ctx.getFast() || reducedMotion || prefersReducedMotion();
}

function findStage(ctx: SpecLayerContext): HTMLElement | null {
  return ctx.root.querySelector<HTMLElement>("#stage") ?? document.getElementById("stage");
}

function preloadVideoUrl(url: string): void {
  if (
    !url ||
    url.startsWith("data:") ||
    preloadedMorphs.has(url) ||
    typeof document === "undefined"
  ) {
    return;
  }
  preloadedMorphs.add(url);
  const link = document.createElement("link");
  link.rel = "preload";
  link.as = "video";
  link.href = url;
  document.head?.appendChild(link);
}

function unmountAllVideos(stage: HTMLElement | null): void {
  mountedLivingCards.clear();
  if (!stage) return;
  stage.querySelectorAll<HTMLVideoElement>("video.living-art, video.morph-art").forEach((video) => {
    try {
      video.pause?.();
    } catch {
      // Ignore in mocked/happy-dom video elements.
    }
    video.remove();
  });
}

function clearMorphTimer(cardId: string): void {
  const timer = activeMorphTimers.get(cardId);
  if (timer !== undefined) {
    window.clearTimeout(timer);
    activeMorphTimers.delete(cardId);
  }
}

function mountVideoElement(
  front: HTMLElement,
  className: "living-art" | "morph-art",
  src: string,
  loop: boolean,
): HTMLVideoElement {
  const existing = front.querySelector<HTMLVideoElement>(`video.${className}`);
  if (existing) {
    if (existing.dataset.src !== src) {
      existing.dataset.src = src;
      existing.src = src;
    }
    return existing;
  }
  const video = document.createElement("video");
  video.className = className;
  video.muted = true;
  video.defaultMuted = true;
  video.loop = loop;
  video.playsInline = true;
  video.preload = "metadata";
  video.setAttribute("aria-hidden", "true");
  video.dataset.src = src;
  video.src = src;

  const art = front.querySelector("img.art");
  if (art) art.insertAdjacentElement("afterend", video);
  else front.prepend(video);
  return video;
}

function applyPosterOverride(front: HTMLElement, posterUrl: string): void {
  const art = front.querySelector<HTMLImageElement>("img.art");
  if (art && art.dataset.studioPoster !== posterUrl) {
    art.dataset.studioPoster = posterUrl;
    art.src = posterUrl;
  }
}

function syncCards(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
  const stage = findStage(ctx);
  if (!stage) return;
  if (isBlocked(ctx) || !manifest) {
    unmountAllVideos(stage);
    return;
  }

  const onStageIds = new Set<string>([
    ...snapshot.zones.scene,
    ...snapshot.zones.allies.map((slot) => slot.cardId),
    ...(snapshot.zones.activeLocation ? [snapshot.zones.activeLocation] : []),
  ]);

  if (ctx.board.targetingActorId === "ally:imag") {
    const transmute = morphForEvent(manifest, "transmute_starlight");
    if (transmute) preloadVideoUrl(transmute.url);
  }
  if (snapshot.zones.scene.includes(FEAR_CARD_ID)) {
    const m2 = morphForEvent(manifest, "fear_1_to_2");
    const m3 = morphForEvent(manifest, "fear_2_to_3");
    if (m2) preloadVideoUrl(m2.url);
    if (m3) preloadVideoUrl(m3.url);
  }

  const elementsToCheck = new Set<HTMLElement>(mountedLivingCards);
  const missingIds: string[] = [];
  for (const id of onStageIds) {
    const el = ctx.board.elementFor(id);
    if (el) elementsToCheck.add(el);
    else missingIds.push(id);
  }
  if (snapshot.cards["dmem:0"]?.altered?.transmuted && !onStageIds.has("dmem:0")) {
    const el = ctx.board.elementFor("dmem:0");
    if (el) elementsToCheck.add(el);
    else missingIds.push("dmem:0");
  }
  if (missingIds.length > 0) {
    const missingSet = new Set(missingIds);
    stage.querySelectorAll<HTMLElement>(".card[data-card-id]").forEach((el) => {
      const id = el.dataset.cardId;
      if (id && missingSet.has(id)) elementsToCheck.add(el);
    });
  }

  const pageHidden = typeof document !== "undefined" && document.hidden;

  for (const element of elementsToCheck) {
    const cardId = element.dataset.cardId;
    if (!cardId) {
      mountedLivingCards.delete(element);
      continue;
    }
    const front = element.querySelector<HTMLElement>(".f");
    if (!front) {
      mountedLivingCards.delete(element);
      continue;
    }

    const faceUp = !element.classList.contains("down");
    const onStage = onStageIds.has(cardId);
    const card = snapshot.cards[cardId];
    const hasActiveMorph = Boolean(front.querySelector("video.morph-art"));

    if (cardId === FEAR_CARD_ID && faceUp && onStage && !hasActiveMorph) {
      if (snapshot.fear.appearances >= 3) {
        const m3 = morphForEvent(manifest, "fear_2_to_3");
        if (m3?.posterUrl) applyPosterOverride(front, m3.posterUrl);
      } else if (snapshot.fear.appearances === 2) {
        const m2 = morphForEvent(manifest, "fear_1_to_2");
        if (m2?.posterUrl) applyPosterOverride(front, m2.posterUrl);
      }
    }
    if (card?.altered?.transmuted && faceUp && !hasActiveMorph) {
      const transmute = morphForEvent(manifest, "transmute_starlight");
      if (transmute?.posterUrl && cardId === "dmem:0") {
        applyPosterOverride(front, transmute.posterUrl);
      }
    }

    const loop = livingLoopForCard(manifest, cardId, {
      faceUp,
      onStage,
      weightTier: element.getAttribute("data-weight-tier"),
      transmuted: Boolean(card?.altered?.transmuted),
      inspected: element.classList.contains("is-inspected"),
      candidate: element.classList.contains("cand"),
    });

    const existingLiving = front.querySelector<HTMLVideoElement>("video.living-art");
    if (loop && !hasActiveMorph) {
      const video = mountVideoElement(front, "living-art", loop.url, true);
      mountedLivingCards.add(element);
      if (video.paused !== false && !pageHidden) {
        try {
          void video.play?.()?.catch(() => {});
        } catch {
          // Headless/happy-dom may lack media playback.
        }
      }
    } else if (existingLiving) {
      try {
        existingLiving.pause?.();
      } catch {
        // Ignore mock errors.
      }
      if (!hasActiveMorph || !onStage || !element.isConnected) {
        existingLiving.remove();
        mountedLivingCards.delete(element);
      }
    } else {
      mountedLivingCards.delete(element);
    }
  }
}

function playMorph(cardId: string, morphKey: MorphKey, ctx: SpecLayerContext): void {
  if (isBlocked(ctx) || !manifest) return;
  const asset = morphForEvent(manifest, morphKey);
  if (!asset) return;
  const element = ctx.board.elementFor(cardId);
  const front = element?.querySelector<HTMLElement>(".f");
  if (!front) return;

  const existingLiving = front.querySelector<HTMLVideoElement>("video.living-art");
  try {
    existingLiving?.pause?.();
  } catch {
    // Ignore mock errors.
  }

  clearMorphTimer(cardId);
  front.querySelector("video.morph-art")?.remove();
  const video = mountVideoElement(front, "morph-art", asset.url, false);

  const finish = () => {
    clearMorphTimer(cardId);
    if (asset.posterUrl) {
      if (morphKey !== "transmute_starlight" || cardId === "dmem:0") {
        applyPosterOverride(front, asset.posterUrl);
      }
    }
    try {
      video.pause?.();
    } catch {
      // Ignore mock errors.
    }
    video.remove();
    const snap = ctx.getSnapshot();
    if (snap) syncCards(snap, ctx);
  };

  video.addEventListener("ended", finish, { once: true });
  activeMorphTimers.set(
    cardId,
    window.setTimeout(finish, MORPH_TIMEOUT_MS),
  );
  if (!(typeof document !== "undefined" && document.hidden)) {
    try {
      void video.play?.()?.catch(() => {});
    } catch {
      // Ignore mock errors.
    }
  }
}

function handleVisibilityChange(): void {
  if (typeof document === "undefined" || !lastCtx) return;
  const stage = findStage(lastCtx);
  if (!stage) return;
  if (document.hidden) {
    stage.querySelectorAll<HTMLVideoElement>("video.living-art, video.morph-art").forEach((video) => {
      try {
        video.pause?.();
      } catch {
        // Ignore mock errors.
      }
    });
    return;
  }
  if (isBlocked(lastCtx) || !manifest) return;
  const snap = lastCtx.getSnapshot();
  if (snap) {
    syncCards(snap, lastCtx);
    return;
  }
  for (const element of mountedLivingCards) {
    const front = element.querySelector<HTMLElement>(".f");
    if (!front || front.querySelector("video.morph-art")) continue;
    const video = front.querySelector<HTMLVideoElement>("video.living-art");
    if (video && video.paused !== false) {
      try {
        void video.play?.()?.catch(() => {});
      } catch {
        // Ignore mock errors.
      }
    }
  }
}

function handleReducedMotionChange(event: MediaQueryListEvent): void {
  reducedMotion = event.matches;
  if (!lastCtx) return;
  const stage = findStage(lastCtx);
  if (reducedMotion) {
    unmountAllVideos(stage);
  } else {
    const snap = lastCtx.getSnapshot();
    if (snap) syncCards(snap, lastCtx);
  }
}

const livingCardsLayer: SpecLayer = {
  name: "living-cards",

  init(ctx: SpecLayerContext): void {
    lastCtx = ctx;
    reducedMotion = prefersReducedMotion();
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);
      motionHandler = handleReducedMotionChange;
      motionQuery.addEventListener?.("change", motionHandler);
    }
    if (!visibilityBound && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
      visibilityBound = true;
    }
    if (!ctx.getFast()) {
      void loadStudioManifest().then((loaded) => {
        manifest = loaded;
        const snap = ctx.getSnapshot();
        if (snap && lastCtx) syncCards(snap, lastCtx);
      });
    }
  },

  onReset(ctx: SpecLayerContext): void {
    lastCtx = ctx;
    for (const cardId of Array.from(activeMorphTimers.keys())) clearMorphTimer(cardId);
    unmountAllVideos(findStage(ctx));
  },

  onSync(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    lastCtx = ctx;
    syncCards(snapshot, ctx);
  },

  onCue(cue: DreamCue, _snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    lastCtx = ctx;
    if (cue.kind === "imagTransmute") {
      playMorph(cue.cardId, "transmute_starlight", ctx);
    } else if (cue.kind === "fearEnter" && (cue.appearances === 2 || cue.appearances === 3)) {
      playMorph(FEAR_CARD_ID, cue.appearances === 2 ? "fear_1_to_2" : "fear_2_to_3", ctx);
    }
  },

  destroy(): void {
    for (const cardId of Array.from(activeMorphTimers.keys())) clearMorphTimer(cardId);
    if (lastCtx) unmountAllVideos(findStage(lastCtx));
    if (motionQuery && motionHandler) {
      motionQuery.removeEventListener?.("change", motionHandler);
    }
    if (visibilityBound && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      visibilityBound = false;
    }
    motionQuery = null;
    motionHandler = null;
    lastCtx = null;
  },
};

export default livingCardsLayer;
