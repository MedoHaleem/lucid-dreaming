import type { DreamSnapshot } from "../../../game/types";
import { activeLocationContentId } from "../../audio";
import { prefersReducedMotion } from "../../dom";
import {
  loadStudioManifest,
  parallaxForLocation,
  type StudioManifest,
} from "../../studio-assets";
import type { SpecLayer, SpecLayerContext } from "../types";

const MAX_SHIFT_X_PX = 18;
const MAX_SHIFT_Y_PX = 12;
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

let manifest: StudioManifest | null = null;
let lastCtx: SpecLayerContext | null = null;
let activeLocation: string | null = null;
let reducedMotion = false;
let boundStage: HTMLElement | null = null;
let boundStageRect: DOMRect | null = null;
let resizeBound = false;
let rafId: number | null = null;
let targetX = 0;
let targetY = 0;
let motionQuery: MediaQueryList | null = null;
let motionHandler: ((event: MediaQueryListEvent) => void) | null = null;

function isReducedMotion(): boolean {
  if (motionQuery !== null) return reducedMotion;
  return reducedMotion || prefersReducedMotion();
}

function invalidateStageRect(): void {
  boundStageRect = null;
}

function findStage(ctx: SpecLayerContext): HTMLElement | null {
  return ctx.root.querySelector<HTMLElement>("#stage") ?? document.getElementById("stage");
}

function ensureHost(stage: HTMLElement): HTMLElement | null {
  const stageBg = stage.querySelector<HTMLElement>("#stage-bg");
  if (!stageBg) return null;
  let host = stageBg.querySelector<HTMLElement>("#parallax-sanctuary");
  if (host) return host;
  host = document.createElement("div");
  host.id = "parallax-sanctuary";
  host.setAttribute("aria-hidden", "true");
  const calm = stageBg.querySelector(".stage-calm");
  if (calm) stageBg.insertBefore(host, calm);
  else stageBg.appendChild(host);
  return host;
}

function applyOffset(): void {
  rafId = null;
  if (!lastCtx) return;
  const stage = findStage(lastCtx);
  const host = stage?.querySelector<HTMLElement>("#parallax-sanctuary");
  if (!host) return;
  if (isReducedMotion() || lastCtx.getFast()) {
    host.style.setProperty("--parallax-x", "0px");
    host.style.setProperty("--parallax-y", "0px");
    return;
  }
  host.style.setProperty("--parallax-x", `${targetX.toFixed(2)}px`);
  host.style.setProperty("--parallax-y", `${targetY.toFixed(2)}px`);
}

function scheduleOffset(): void {
  if (rafId !== null) return;
  if (typeof requestAnimationFrame === "function") {
    rafId = requestAnimationFrame(() => applyOffset());
  } else {
    applyOffset();
  }
}

function onPointerMove(event: PointerEvent): void {
  if (!activeLocation || !boundStage || isReducedMotion()) return;
  const rect = boundStageRect ?? (boundStageRect = boundStage.getBoundingClientRect());
  if (rect.width <= 0 || rect.height <= 0) {
    boundStageRect = null;
    return;
  }
  const nx = Math.max(-1, Math.min(1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
  const ny = Math.max(-1, Math.min(1, ((event.clientY - rect.top) / rect.height) * 2 - 1));
  targetX = -nx * MAX_SHIFT_X_PX;
  targetY = -ny * MAX_SHIFT_Y_PX;
  scheduleOffset();
}

function onPointerLeave(): void {
  if (!activeLocation) return;
  targetX = 0;
  targetY = 0;
  scheduleOffset();
}

function bindStagePointer(stage: HTMLElement | null): void {
  if (boundStage === stage) return;
  invalidateStageRect();
  if (boundStage) {
    boundStage.removeEventListener("pointermove", onPointerMove);
    boundStage.removeEventListener("pointerleave", onPointerLeave);
  }
  boundStage = stage;
  if (boundStage) {
    boundStage.addEventListener("pointermove", onPointerMove, { passive: true });
    boundStage.addEventListener("pointerleave", onPointerLeave, { passive: true });
    if (!resizeBound && typeof window !== "undefined") {
      window.addEventListener("resize", invalidateStageRect, { passive: true });
      window.addEventListener("scroll", invalidateStageRect, { passive: true, capture: true });
      resizeBound = true;
    }
  } else if (resizeBound && typeof window !== "undefined") {
    window.removeEventListener("resize", invalidateStageRect);
    window.removeEventListener("scroll", invalidateStageRect, true);
    resizeBound = false;
  }
}

function syncSanctuary(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
  const stage = findStage(ctx);
  if (!stage) return;
  bindStagePointer(stage);
  const host = ensureHost(stage);
  if (!host) return;

  if (ctx.getFast() || !manifest) {
    host.classList.remove("is-active");
    return;
  }

  const locId = activeLocationContentId(snapshot);
  const stack = parallaxForLocation(manifest, locId);
  if (!stack || stack.planes.length === 0) {
    activeLocation = null;
    host.classList.remove("is-active");
    host.innerHTML = "";
    return;
  }

  if (activeLocation !== locId || host.children.length !== stack.planes.length) {
    activeLocation = locId;
    host.innerHTML = "";
    for (const plane of stack.planes) {
      const img = document.createElement("img");
      img.className = "parallax-plane";
      img.src = plane.url;
      img.alt = "";
      img.draggable = false;
      img.style.setProperty("--plane-depth", String(plane.depth));
      host.appendChild(img);
    }
  }
  host.dataset.location = locId ?? "";
  host.classList.add("is-active");
  applyOffset();
}

function handleReducedMotionChange(event: MediaQueryListEvent): void {
  reducedMotion = event.matches;
  applyOffset();
}

const parallaxSanctuaryLayer: SpecLayer = {
  name: "parallax-sanctuary",

  init(ctx: SpecLayerContext): void {
    lastCtx = ctx;
    reducedMotion = prefersReducedMotion();
    if (typeof window !== "undefined" && typeof window.matchMedia === "function") {
      motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);
      motionHandler = handleReducedMotionChange;
      motionQuery.addEventListener?.("change", motionHandler);
    }
    bindStagePointer(findStage(ctx));
    if (!ctx.getFast()) {
      void loadStudioManifest().then((loaded) => {
        manifest = loaded;
        const snap = ctx.getSnapshot();
        if (snap && lastCtx) syncSanctuary(snap, lastCtx);
      });
    }
  },

  onReset(ctx: SpecLayerContext): void {
    lastCtx = ctx;
    activeLocation = null;
    targetX = 0;
    targetY = 0;
    invalidateStageRect();
    bindStagePointer(findStage(ctx));
  },

  onSync(snapshot: DreamSnapshot, ctx: SpecLayerContext): void {
    lastCtx = ctx;
    invalidateStageRect();
    syncSanctuary(snapshot, ctx);
  },

  destroy(): void {
    if (rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(rafId);
    }
    rafId = null;
    bindStagePointer(null);
    if (motionQuery && motionHandler) {
      motionQuery.removeEventListener?.("change", motionHandler);
    }
    motionQuery = null;
    motionHandler = null;
    activeLocation = null;
    lastCtx = null;
  },
};

export default parallaxSanctuaryLayer;
