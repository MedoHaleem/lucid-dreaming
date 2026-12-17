import type { DreamSnapshot } from "../game/types";
import { cardArtUrl, cardBackUrl } from "./card-art";
import { escapeHtml } from "./dom";
import { cardSigilMarkup, type CardMotif } from "./ornaments";

export interface CardFace {
  cls: string;
  html: string;
}

function faceHtml(
  value: number | null,
  tag: string,
  name: string,
  text: string,
  artUrl: string | null,
  motif: CardMotif,
): string {
  const valueMarkup =
    value !== null ? `<b class="val">${value}</b>` : '<span class="val-spacer" aria-hidden="true"></span>';
  const artMarkup = artUrl
    ? `<img class="art" src="${escapeHtml(artUrl)}" alt="" draggable="false"><div class="scrim"></div>`
    : "";
  const textMarkup = text ? `<div class="tx">${escapeHtml(text)}</div>` : "";
  return (
    artMarkup +
    '<div class="impasto" aria-hidden="true"></div>' +
    `<div class="hd">${valueMarkup}<span class="hd-end">${cardSigilMarkup(motif)}<span class="tg">${tag}</span></span></div>` +
    `<div class="bd"><div class="nm">${escapeHtml(name)}</div>${textMarkup}</div>`
  );
}

export function cardBackMarkup(kind: "vision" | "location"): string {
  const url = cardBackUrl(kind);
  return (
    (url ? `<img class="art" src="${escapeHtml(url)}" alt="" draggable="false">` : "") +
    '<div class="impasto" aria-hidden="true"></div>' +
    `<div class="back-frame" aria-hidden="true">${cardSigilMarkup(kind === "location" ? "sun" : "crescent")}</div>`
  );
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

  if (card.kind === "loc") {
    const cls = card.tone === "b" ? "fb" : card.tone === "d" ? "fd" : "fn";
    const motif: CardMotif = card.tone === "b" ? "sun" : card.tone === "d" ? "crescent" : "mist";
    return {
      cls,
      html: faceHtml(card.v, "LOCATION", card.name, `${card.text} Draw ${card.draw ?? 0}.`, artUrl, motif),
    };
  }

  const bright = card.kind === "ally" || card.kind === "bmem";
  const cls = card.kind === "fear" ? "ff" : bright ? "fb" : "fd";
  const recruited = snapshot.zones.allies.some((slot) => slot.cardId === id);
  const tag = {
    ally: "ALLY",
    enemy: "ENEMY",
    bmem: "MEMORY",
    dmem: "MEMORY",
    fear: "FEAR",
    loc: "LOCATION",
  }[card.kind];
  const motif: CardMotif = card.kind === "fear" ? "eclipse" : bright ? "sun" : "crescent";
  return {
    cls,
    html: faceHtml(recruited ? null : card.v, tag, card.name, card.text, artUrl, motif),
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
  element.className = "card static";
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

export function cardBackElement(width: number): HTMLDivElement {
  const element = document.createElement("div");
  element.className = "card static";
  element.style.width = `${width}px`;
  element.style.height = `${width * 1.5}px`;
  element.style.fontSize = `${width / 10}px`;
  element.innerHTML =
    `<div class="in" style="transform:none"><div class="k bv" style="transform:none">${cardBackMarkup("vision")}</div></div>`;
  return element;
}
