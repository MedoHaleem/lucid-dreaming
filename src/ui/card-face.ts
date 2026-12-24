import { isBossFearId } from "../game/expansion";
import type { CardView, DreamSnapshot } from "../game/types";
import { cardArtUrl, cardBackUrl, isExpansionCard } from "./card-art";
import { escapeHtml } from "./dom";
import { cardSigilMarkup, type CardMotif } from "./ornaments";

/** A word this long needs smaller type on a phone card instead of a mid-word break. */
const LONG_WORD = /\S{11,}/;

export interface CardFace {
  cls: string;
  html: string;
}

const artMarkupCache = new Map<string, string>();

function artMarkupFor(artUrl: string): string {
  let cached = artMarkupCache.get(artUrl);
  if (cached === undefined) {
    cached = `<img class="art" src="${escapeHtml(artUrl)}" alt="" draggable="false">`;
    artMarkupCache.set(artUrl, cached);
  }
  return cached;
}

function faceHtml(
  value: number | null,
  tag: string,
  name: string,
  text: string,
  artUrl: string | null,
  motif: CardMotif,
  options?: { isExp?: boolean; statuses?: string[] },
): string {
  const valueMarkup =
    value !== null ? `<b class="val">${value}</b>` : '<span class="val-spacer" aria-hidden="true"></span>';
  const artMarkup = artUrl ? `${artMarkupFor(artUrl)}<div class="scrim"></div>` : "";
  const hasDesc = text.trim().length > 0;
  const textMarkup = hasDesc ? `<div class="tx">${escapeHtml(text)}</div>` : "";
  const hintMarkup = hasDesc ? '<span class="desc-hint" aria-hidden="true">i</span>' : "";
  const descAttr = hasDesc ? ' data-long-desc="true"' : "";
  const expPip = options?.isExp
    ? '<span class="exp-face-pip" title="Shadows of the Subconscious" aria-label="Expansion card">☾</span>'
    : "";
  const statusMarkup =
    options?.statuses && options.statuses.length > 0
      ? `<div class="face-statuses">${options.statuses
          .map(
            (status) =>
              `<span class="status-badge status-badge--${status}">${status.toUpperCase()}</span>`,
          )
          .join("")}</div>`
      : "";
  return (
    artMarkup +
    '<div class="impasto" aria-hidden="true"></div>' +
    `<div class="hd">${valueMarkup}<span class="hd-end">${expPip}${cardSigilMarkup(motif)}<span class="tg">${tag}</span></span></div>` +
    `${statusMarkup}` +
    `<div class="bd"${descAttr}><div class="bd-head"><div class="nm"${LONG_WORD.test(name) ? " data-long-word" : ""}>${escapeHtml(name)}</div>${hintMarkup}</div>${textMarkup}</div>`
  );
}

/** The words badged on a card: what the expansion did to it, and the memory the player carried in. */
export function cardStatuses({ altered, carried }: CardView): string[] {
  const statuses: string[] = [];
  if (carried) statuses.push("carried");
  if (altered.repressed) statuses.push("repressed");
  if (altered.fragile) statuses.push("fragile");
  if (altered.anchored) statuses.push("anchored");
  if (altered.embraced) statuses.push("embraced");
  return statuses;
}

export function cardBackMarkup(kind: "vision" | "location", expansion = false): string {
  const url = cardBackUrl(kind, expansion);
  if (expansion) {
    const motif: CardMotif = kind === "location" ? "lucid" : "eclipse";
    const label = kind === "location" ? "Shadow Realm" : "Subconscious";
    return (
      (url ? artMarkupFor(url) : "") +
      '<div class="impasto" aria-hidden="true"></div>' +
      `<div class="back-frame is-exp-back" aria-hidden="true">` +
      `<span class="exp-back-sigil">${cardSigilMarkup(motif)}</span>` +
      `<span class="exp-back-tag">${label}</span>` +
      `</div>`
    );
  }
  return (
    (url ? artMarkupFor(url) : "") +
    '<div class="impasto" aria-hidden="true"></div>' +
    `<div class="back-frame" aria-hidden="true">${cardSigilMarkup(kind === "location" ? "sun" : "crescent")}</div>`
  );
}

/**
 * Lightweight semantic signature for every field that affects `faceFor`,
 * excluding base64 `artUrl` so `Board.renderCard()` can skip `faceFor()` in O(1).
 */
export function faceSignature(
  snapshot: DreamSnapshot,
  id: string,
  actor?: DreamSnapshot["actors"][number],
  recruited?: boolean,
): string {
  const resolvedActor =
    actor ?? (snapshot.cards[id] ? undefined : snapshot.actors.find((item) => item.id === id));
  if (resolvedActor?.kind === "ability") {
    return `a|${resolvedActor.name}|${resolvedActor.text}`;
  }
  const card = snapshot.cards[id];
  if (!card) throw new Error(`No face for ${id}`);
  const isExp = isExpansionCard(card, id);
  const statuses = cardStatuses(card);
  const expSuffix =
    (isExp ? "|exp" : "") + (statuses.length > 0 ? `|s:${statuses.join(",")}` : "");
  if (card.kind === "loc") {
    return `l|${card.tone}|${card.v}|${card.name}|${card.text}|${card.draw ?? 0}${expSuffix}`;
  }
  const isRecruited = recruited ?? snapshot.zones.allies.some((slot) => slot.cardId === id);
  return `c|${card.kind}|${isRecruited ? 1 : 0}|${card.v}|${card.name}|${card.text}${expSuffix}`;
}

/** Turns a snapshot card or ability actor into the face the board and fans draw. */
export function faceFor(snapshot: DreamSnapshot, id: string): CardFace {
  const artUrl = cardArtUrl(id);
  const actor = snapshot.actors.find((item) => item.id === id);
  if (actor?.kind === "ability") {
    return { cls: "fa", html: faceHtml(null, "ABILITY", actor.name, actor.text, artUrl, "lucid") };
  }

  const card = snapshot.cards[id];
  if (!card) throw new Error(`No face for ${id}`);
  const isExp = isExpansionCard(card, id);
  const statuses = cardStatuses(card);

  if (card.kind === "loc") {
    const cls = card.tone === "b" ? "fb" : card.tone === "d" ? "fd" : "fn";
    const motif: CardMotif = card.tone === "b" ? "sun" : card.tone === "d" ? "crescent" : "mist";
    return {
      cls,
      html: faceHtml(
        card.v,
        "LOCATION",
        card.name,
        `${card.text} Draw ${card.draw ?? 0}.`,
        artUrl,
        motif,
        { isExp, statuses },
      ),
    };
  }

  if (card.kind === "terror") {
    return {
      cls: "ft",
      html: faceHtml(card.v, "TERROR", card.name, card.text, artUrl, "eclipse", {
        isExp: true,
        statuses,
      }),
    };
  }

  const bright = card.kind === "ally" || card.kind === "bmem";
  const cls = card.kind === "fear" ? "ff" : bright ? "fb" : "fd";
  const recruited = snapshot.zones.allies.some((slot) => slot.cardId === id);
  const tag =
    card.kind === "fear"
      ? isBossFearId(id)
        ? "BOSS FEAR"
        : "FEAR"
      : {
          ally: "ALLY",
          enemy: "ENEMY",
          bmem: "MEMORY",
          dmem: "MEMORY",
          loc: "LOCATION",
        }[card.kind];
  const motif: CardMotif = card.kind === "fear" ? "eclipse" : bright ? "sun" : "crescent";
  return {
    cls,
    html: faceHtml(recruited ? null : card.v, tag, card.name, card.text, artUrl, motif, {
      isExp,
      statuses,
    }),
  };
}

export function staticFaceElement(
  snapshot: DreamSnapshot,
  cardId: string,
  width: number,
): HTMLDivElement {
  const card = snapshot.cards[cardId];
  if (!card) throw new Error(`No card in snapshot: ${cardId}`);
  const element = document.createElement("div");
  const isExp = isExpansionCard(card, cardId);
  element.className = isExp ? "card static card--exp" : "card static";
  element.style.width = `${width}px`;
  element.style.height = `${card.kind === "loc" ? width * 0.62 : width * 1.5}px`;
  element.style.fontSize = `${card.kind === "loc" ? width / 16 : width / 10}px`;
  // Landscape location cards need more width before the 15px reading typography
  // fits; a 250px pile location stays on the miniature/grid scale.
  element.dataset.scale =
    width >= (card.kind === "loc" ? 360 : 240) ? "reading" : "grid";
  const face = faceFor(snapshot, cardId);
  element.innerHTML = `<div class="in" style="transform:none"><div class="f ${face.cls}">${face.html}</div></div>`;
  return element;
}

export function cardBackElement(width: number, expansion = false): HTMLDivElement {
  const element = document.createElement("div");
  element.className = expansion ? "card static card--exp" : "card static";
  element.style.width = `${width}px`;
  element.style.height = `${width * 1.5}px`;
  element.style.fontSize = `${width / 10}px`;
  element.innerHTML =
    `<div class="in" style="transform:none"><div class="k bv${expansion ? " is-exp-back" : ""}" style="transform:none">${cardBackMarkup("vision", expansion)}</div></div>`;
  return element;
}
