import type { DreamCue, DreamSnapshot } from "../game/types";
import { sleep } from "./dom";
import { cardRibbonTone } from "./particles-config";
import type { ParticleStage } from "./particles-stage";

export interface EffectsContext {
  stage: HTMLDivElement;
  fxLayer: HTMLDivElement;
  cardElement(cardId: string): HTMLDivElement | undefined;
  zoneRect(zoneId: string): { x: number; y: number; w: number; h: number } | null;
  particles?: ParticleStage | null;
  embraceBleached?: boolean;
  fast: boolean;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function addTransientClass(element: Element | null | undefined, cls: string, ms: number): void {
  if (!element) return;
  element.classList.remove(cls);
  // Restart keyframe if the same effect triggers back-to-back.
  if (element instanceof HTMLElement) void element.offsetWidth;
  element.classList.add(cls);
  window.setTimeout(() => element.classList.remove(cls), ms);
}

function cardBox(stage: HTMLElement, card: HTMLElement | undefined): Box | null {
  if (!card) return null;
  const stageRect = stage.getBoundingClientRect();
  const rect = card.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return {
      x: rect.left - stageRect.left,
      y: rect.top - stageRect.top,
      w: rect.width,
      h: rect.height,
    };
  }
  const w = parseFloat(card.style.width) || 100;
  const h = parseFloat(card.style.height) || 150;
  return { x: 0, y: 0, w, h };
}

function valCenter(stage: HTMLElement, card: HTMLElement | undefined): { x: number; y: number } | null {
  if (!card) return null;
  const stageRect = stage.getBoundingClientRect();
  const val = card.querySelector<HTMLElement>(".val");
  if (val) {
    const rect = val.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        x: rect.left - stageRect.left + rect.width / 2,
        y: rect.top - stageRect.top + rect.height / 2,
      };
    }
  }
  const box = cardBox(stage, card);
  return box ? { x: box.x + 18, y: box.y + 18 } : null;
}

function spawnElement(layer: HTMLElement, className: string, ms: number): HTMLDivElement {
  const node = document.createElement("div");
  node.className = className;
  layer.appendChild(node);
  window.setTimeout(() => node.remove(), ms);
  return node;
}

function spawnRing(layer: HTMLElement, x: number, y: number, className: string, ms: number): void {
  const ring = spawnElement(layer, className, ms);
  ring.style.left = `${Math.round(x)}px`;
  ring.style.top = `${Math.round(y)}px`;
}

function spawnParticles(
  layer: HTMLElement,
  cx: number,
  cy: number,
  count: number,
  className: string,
  spread: number,
  ms: number,
  riseBias = 0,
): void {
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + ((i * 37) % 10) * 0.05;
    const dist = spread * (0.45 + ((i * 53) % 100) / 160);
    const dx = Math.cos(angle) * dist;
    const dy = Math.sin(angle) * dist + riseBias;
    const p = spawnElement(layer, `fx-particle ${className}`, ms);
    p.style.left = `${Math.round(cx)}px`;
    p.style.top = `${Math.round(cy)}px`;
    p.style.setProperty("--dx", `${Math.round(dx)}px`);
    p.style.setProperty("--dy", `${Math.round(dy)}px`);
    p.style.animationDelay = `${(i % 5) * 28}ms`;
  }
}

export function triggerAbilitySheen(element: HTMLElement | undefined): void {
  addTransientClass(element, "fx-sheen", 720);
}

/** Plays a visual effect cue on the browser stage without mutating game state. */
export async function playBoardCue(
  ctx: EffectsContext,
  cue: DreamCue,
  snapshot: DreamSnapshot,
): Promise<void> {
  const wait = async (ms: number) => {
    if (!ctx.fast) await sleep(ms);
  };

  switch (cue.kind) {
    case "fightPush": {
      const el = ctx.cardElement(cue.cardId);
      addTransientClass(el, "fx-recoil", 520);
      const box = cardBox(ctx.stage, el);
      if (box) {
        const arc = spawnElement(ctx.fxLayer, "fx-recoil-arc", 480);
        arc.style.left = `${Math.round(box.x - 10)}px`;
        arc.style.top = `${Math.round(box.y - 10)}px`;
        arc.style.width = `${Math.round(box.w + 20)}px`;
        arc.style.height = `${Math.round(box.h + 20)}px`;
      }
      await wait(260);
      break;
    }

    case "makePeaceZero": {
      const el = ctx.cardElement(cue.cardId);
      const val = el?.querySelector(".val");
      addTransientClass(val, "fx-val-dissolve", 460);
      const pt = valCenter(ctx.stage, el);
      if (pt) spawnRing(ctx.fxLayer, pt.x, pt.y, "fx-ring fx-ring-peace", 520);
      await wait(360);
      break;
    }

    case "embraceGlow": {
      const el = ctx.cardElement(cue.cardId);
      addTransientClass(el, "fx-embrace", 950);
      const box = cardBox(ctx.stage, el);
      const mem = ctx.zoneRect("zMem");
      if (box) {
        spawnRing(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, "fx-ring fx-ring-gold", 680);
        if (mem) {
          const tone = cardRibbonTone(snapshot.cards[cue.cardId]);
          ctx.particles?.playMemoryRibbon(box, mem, tone, Boolean(ctx.embraceBleached));
        }
      }
      await wait(140);
      break;
    }

    case "collapseCrumble": {
      for (const id of cue.cardIds) {
        const el = ctx.cardElement(id);
        addTransientClass(el, "fx-crumble", 560);
        const box = cardBox(ctx.stage, el);
        if (box) {
          const cracks = spawnElement(ctx.fxLayer, "fx-fracture", 520);
          cracks.style.left = `${Math.round(box.x)}px`;
          cracks.style.top = `${Math.round(box.y)}px`;
          cracks.style.width = `${Math.round(box.w)}px`;
          cracks.style.height = `${Math.round(box.h)}px`;
          if (snapshot.cards[id]?.kind === "loc") {
            ctx.particles?.playLocationFlake(box, "collapse");
          }
          spawnParticles(
            ctx.fxLayer,
            box.x + box.w / 2,
            box.y + box.h / 2,
            10,
            "fx-p-ash",
            Math.max(box.w, box.h) * 0.55,
            640,
            -26,
          );
        }
      }
      await wait(460);
      break;
    }

    case "runWind": {
      spawnElement(ctx.fxLayer, "fx-wind-sweep", 720);
      for (const id of cue.cardIds) {
        addTransientClass(ctx.cardElement(id), "fx-wind-drift", 680);
      }
      await wait(240);
      break;
    }

    case "helpLink": {
      const src = ctx.cardElement(cue.sourceId);
      const dst = ctx.cardElement(cue.targetId);
      addTransientClass(src, "fx-help-pulse", 720);
      addTransientClass(dst, "fx-help-pulse", 720);
      for (const el of [src, dst]) {
        const box = cardBox(ctx.stage, el);
        if (box) {
          spawnRing(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, "fx-ring fx-ring-gold", 640);
        }
      }
      await wait(240);
      break;
    }

    case "recruitValFade": {
      const el = ctx.cardElement(cue.cardId);
      const val = el?.querySelector(".val");
      addTransientClass(val, "fx-val-fadeout", 340);
      await wait(280);
      break;
    }

    case "abilityRefresh": {
      triggerAbilitySheen(ctx.cardElement(cue.actorId));
      await wait(160);
      break;
    }

    case "imagTransmute": {
      const el = ctx.cardElement(cue.cardId);
      addTransientClass(el, "fx-imag-spin", 680);
      const box = cardBox(ctx.stage, el);
      if (box) {
        const wipe = spawnElement(ctx.fxLayer, "fx-gold-wipe", 640);
        wipe.style.left = `${Math.round(box.x)}px`;
        wipe.style.top = `${Math.round(box.y)}px`;
        wipe.style.width = `${Math.round(box.w)}px`;
        wipe.style.height = `${Math.round(box.h)}px`;
        ctx.particles?.playImagTransmute(box);
        spawnParticles(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, 10, "fx-p-gold", 68, 680, -16);
      }
      await wait(440);
      break;
    }

    case "toyZero": {
      for (const item of cue.items) {
        const el = ctx.cardElement(item.cardId);
        const val = el?.querySelector<HTMLElement>(".val");
        addTransientClass(val, "fx-val-tick", 480);
        const pt = valCenter(ctx.stage, el);
        if (pt) spawnRing(ctx.fxLayer, pt.x, pt.y, "fx-ring fx-ring-soft", 540);
        if (val && item.from > 0 && !ctx.fast) {
          const mid = Math.max(0, Math.floor(item.from / 2));
          val.textContent = String(mid);
          window.setTimeout(() => {
            if (val.isConnected) val.textContent = "0";
          }, 180);
        }
      }
      await wait(380);
      break;
    }

    case "angelBanish": {
      const el = ctx.cardElement(cue.cardId);
      addTransientClass(el, "fx-angel-flash", 520);
      const box = cardBox(ctx.stage, el);
      if (box) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        spawnRing(ctx.fxLayer, cx, cy, "fx-ring fx-ring-halo", 620);
        spawnParticles(ctx.fxLayer, cx, cy, 12, "fx-p-halo", 75, 620, -20);
      }
      await wait(360);
      break;
    }

    case "petReturn": {
      const el = ctx.cardElement(cue.cardId);
      addTransientClass(el, "fx-pet-glow", 920);
      const ban = ctx.zoneRect("zBan");
      if (ban) {
        const cx = ban.x + ban.w / 2;
        const cy = ban.y + ban.h / 2;
        spawnRing(ctx.fxLayer, cx, cy, "fx-ring fx-ring-gold", 700);
        spawnParticles(ctx.fxLayer, cx, cy, 12, "fx-p-gold", 70, 780, -35);
      }
      await wait(200);
      break;
    }

    case "deckShuffle": {
      const topIds = snapshot.zones.visions.slice(0, 8);
      topIds.forEach((id, idx) => {
        const el = ctx.cardElement(id);
        if (!el) return;
        const cls = idx % 2 === 0 ? "fx-riffle-l" : "fx-riffle-r";
        el.style.setProperty("--riffle-delay", `${idx * 24}ms`);
        addTransientClass(el, cls, 420);
      });
      await wait(280);
      break;
    }

    case "unlockRoom": {
      const room = ctx.zoneRect("zRoom");
      if (room) {
        const cx = room.x + room.w / 2;
        const cy = room.y + room.h / 2;
        spawnRing(ctx.fxLayer, cx, cy, "fx-ring fx-ring-unlock", 680);
        const key = spawnElement(ctx.fxLayer, "fx-keyhole", 560);
        key.style.left = `${Math.round(cx)}px`;
        key.style.top = `${Math.round(cy)}px`;
        key.innerHTML =
          '<svg width="46" height="46" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="9" r="4"/><path d="M10 12h4l1.5 8h-7z"/></svg>';
        ctx.particles?.playUnlockRoom(room);
        spawnParticles(ctx.fxLayer, cx, cy, 12, "fx-p-gold", 85, 640);
      }
      await wait(360);
      break;
    }

    case "fearEnter": {
      const level = Math.min(3, Math.max(1, cue.appearances));
      const vig = spawnElement(ctx.fxLayer, `fx-fear-vignette fx-vig-${level}`, 900);
      vig.dataset.level = String(level);
      addTransientClass(ctx.stage, `fx-shake-${level}`, 620);
      await wait(380);
      break;
    }

    case "fearCrumble": {
      const el = ctx.cardElement(cue.cardId);
      addTransientClass(el, "fx-fear-crumble", 1050);
      const box = cardBox(ctx.stage, el);
      if (box) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        const cracks = spawnElement(ctx.fxLayer, "fx-fracture fx-fracture-crimson", 960);
        cracks.style.left = `${Math.round(box.x)}px`;
        cracks.style.top = `${Math.round(box.y)}px`;
        cracks.style.width = `${Math.round(box.w)}px`;
        cracks.style.height = `${Math.round(box.h)}px`;
        ctx.particles?.playFearDissolve(box);
        spawnParticles(ctx.fxLayer, cx, cy, 20, "fx-p-ash", 110, 1050, -55);
      }
      await wait(880);
      break;
    }

    case "fearEscape": {
      const el = ctx.cardElement(cue.cardId);
      addTransientClass(el, "fx-angel-flash", 520);
      const box = cardBox(ctx.stage, el);
      if (box) {
        const cx = box.x + box.w / 2;
        const cy = box.y + box.h / 2;
        spawnRing(ctx.fxLayer, cx, cy, "fx-ring fx-ring-lucid", 780);
        ctx.particles?.playFearEscape(box);
        spawnParticles(ctx.fxLayer, cx, cy, 18, "fx-p-gold", 115, 820, -25);
      }
      await wait(420);
      break;
    }

    case "nightmareJolt": {
      spawnElement(ctx.fxLayer, "fx-nightmare-jolt", 680);
      addTransientClass(ctx.stage, "fx-shake-3", 580);
      await wait(540);
      break;
    }

    case "heavenShield": {
      for (const id of cue.cardIds) {
        const el = ctx.cardElement(id);
        addTransientClass(el, "fx-heaven-blocked", 680);
        const box = cardBox(ctx.stage, el);
        if (box) {
          const shield = spawnElement(ctx.fxLayer, "fx-heaven-shield", 680);
          shield.style.left = `${Math.round(box.x - 4)}px`;
          shield.style.top = `${Math.round(box.y - 4)}px`;
          shield.style.width = `${Math.round(box.w + 8)}px`;
          shield.style.height = `${Math.round(box.h + 8)}px`;
        }
      }
      await wait(480);
      break;
    }

    case "partnerDrain": {
      for (const id of cue.cardIds) {
        const el = ctx.cardElement(id);
        addTransientClass(el, "fx-drain-flash", 560);
        const pt = valCenter(ctx.stage, el);
        if (pt) {
          const badge = spawnElement(ctx.fxLayer, "fx-float-badge", 860);
          badge.textContent = "-2";
          badge.style.left = `${Math.round(pt.x)}px`;
          badge.style.top = `${Math.round(pt.y)}px`;
        }
      }
      await wait(420);
      break;
    }

    case "bossSlam": {
      for (const id of cue.actorIds) {
        const el = ctx.cardElement(id);
        addTransientClass(el, "fx-boss-slam", 520);
        const box = cardBox(ctx.stage, el);
        if (box) {
          spawnRing(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, "fx-ring fx-ring-threat", 520);
        }
      }
      await wait(320);
      break;
    }

    case "exLock": {
      for (const id of cue.cardIds) {
        const el = ctx.cardElement(id);
        addTransientClass(el, "fx-ex-lock", 540);
        const box = cardBox(ctx.stage, el);
        if (box) {
          spawnRing(ctx.fxLayer, box.x + box.w / 2, box.y + box.h / 2, "fx-ring fx-ring-violet", 540);
        }
      }
      await wait(360);
      break;
    }

    case "darkSinge": {
      const el = ctx.cardElement(cue.cardId);
      addTransientClass(el, "fx-dark-singe", 520);
      const box = cardBox(ctx.stage, el);
      if (box) {
        const card = snapshot.cards[cue.cardId];
        if (card?.kind === "loc" && card.tone === "b") {
          ctx.particles?.playLocationFlake(box, "bright");
        }
        spawnParticles(
          ctx.fxLayer,
          box.x + box.w / 2,
          box.y + box.h / 2,
          10,
          "fx-p-singe",
          Math.max(box.w, box.h) * 0.5,
          560,
          -20,
        );
      }
      await wait(360);
      break;
    }

    case "enemyShove": {
      addTransientClass(ctx.cardElement(cue.enemyId), "fx-shove-lunge", 360);
      addTransientClass(ctx.cardElement(cue.victimId), "fx-shove-bump", 420);
      await wait(280);
      break;
    }

    case "cardDeal":
    case "locationArrive":
    case "challengeReveal":
    case "upgradeChosen":
    case "turnEnd":
    // T1 engine seam: the new resolver cues are emitted and typed here;
    // T2 (spec §1.2 A–C) owns their DOM/CSS recipes in this switch.
    case "dentistPullFront":
    case "devilSummonTop":
    case "momTuckBottom":
    case "mateSplitLocations":
    case "bullyYankEnemy":
    case "hearthSweep":
    case "sunbeamDissolve":
    case "memoryFade":
    case "toneShift":
    case "workDrain":
    case "bffEchoTether":
    case "hellEscalationFlip":
      break;
  }
}
