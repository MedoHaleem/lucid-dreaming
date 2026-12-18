import { escapeHtml } from "./dom";

export type CardTooltipTone =
  | "bright"
  | "dark"
  | "uncertain"
  | "ability"
  | "fear"
  | "terror";

export interface CardTooltipData {
  readonly cardId: string;
  readonly name: string;
  readonly text: string;
  readonly tag: string;
  readonly value: number | null;
  readonly tone: CardTooltipTone;
  readonly isExp: boolean;
  readonly statuses: readonly string[];
}

const VIEWPORT_MARGIN = 12;
const ANCHOR_GAP = 10;

/**
 * Single floating `position: fixed` tooltip mounted on `document.body` so card
 * overflow, transforms, and stacking contexts never clip full rule text.
 */
export class CardTooltip {
  private readonly el: HTMLDivElement;
  private readonly payloads = new WeakMap<HTMLElement, CardTooltipData | null>();
  private root: HTMLElement | null = null;
  private activeEl: HTMLElement | null = null;
  private lastSig = "";

  private readonly onPointerOver = (event: Event): void => {
    const pointer = event as PointerEvent;
    if (pointer.pointerType === "touch") return;
    const cardEl = this.cardElementFrom(event.target);
    if (!cardEl) return;
    this.showFor(cardEl);
  };

  private readonly onPointerOut = (event: Event): void => {
    if (!this.activeEl) return;
    const next = (event as PointerEvent).relatedTarget;
    if (next instanceof Node && this.activeEl.contains(next)) return;
    const nextCard = this.cardElementFrom(next);
    if (nextCard === this.activeEl) return;
    this.hide();
  };

  private readonly onFocusIn = (event: Event): void => {
    const cardEl = this.cardElementFrom(event.target);
    if (!cardEl) return;
    this.showFor(cardEl);
  };

  private readonly onFocusOut = (event: Event): void => {
    if (!this.activeEl) return;
    const next = (event as FocusEvent).relatedTarget;
    if (next instanceof Node && this.activeEl.contains(next)) return;
    this.hide();
  };

  private readonly onDismiss = (): void => {
    this.hide();
  };

  constructor() {
    this.el = document.createElement("div");
    this.el.id = "card-tooltip";
    this.el.className = "card-tooltip";
    this.el.setAttribute("role", "tooltip");
    this.el.hidden = true;
  }

  get element(): HTMLDivElement {
    return this.el;
  }

  get isVisible(): boolean {
    return !this.el.hidden && this.activeEl !== null;
  }

  attach(root: HTMLElement): void {
    if (this.root === root) return;
    this.detach();
    this.root = root;
    if (typeof document !== "undefined" && !this.el.isConnected) {
      document.body.appendChild(this.el);
    }
    root.addEventListener("pointerover", this.onPointerOver);
    root.addEventListener("pointerout", this.onPointerOut);
    root.addEventListener("focusin", this.onFocusIn);
    root.addEventListener("focusout", this.onFocusOut);
    root.addEventListener("pointerdown", this.onDismiss, { passive: true });
    window.addEventListener("scroll", this.onDismiss, { passive: true, capture: true });
    window.addEventListener("resize", this.onDismiss, { passive: true });
    window.addEventListener("blur", this.onDismiss);
  }

  detach(): void {
    const root = this.root;
    this.root = null;
    if (root) {
      root.removeEventListener("pointerover", this.onPointerOver);
      root.removeEventListener("pointerout", this.onPointerOut);
      root.removeEventListener("focusin", this.onFocusIn);
      root.removeEventListener("focusout", this.onFocusOut);
      root.removeEventListener("pointerdown", this.onDismiss);
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("scroll", this.onDismiss, { capture: true });
      window.removeEventListener("resize", this.onDismiss);
      window.removeEventListener("blur", this.onDismiss);
    }
    this.hide();
  }

  destroy(): void {
    this.detach();
    this.el.remove();
  }

  setTarget(cardEl: HTMLElement, payload: CardTooltipData | null): void {
    this.payloads.set(cardEl, payload);
    if (this.activeEl === cardEl) {
      if (!payload || !payload.text.trim() || cardEl.classList.contains("down")) {
        this.hide();
      } else {
        this.renderPayload(payload);
        this.positionFor(cardEl);
      }
    }
  }

  hide(): void {
    this.activeEl = null;
    this.lastSig = "";
    this.el.hidden = true;
    this.el.classList.remove("is-open");
  }

  private cardElementFrom(target: EventTarget | null): HTMLElement | null {
    if (!(target instanceof Element) || !this.root) return null;
    const cardEl = target.closest<HTMLElement>("[data-card-id]");
    return cardEl && this.root.contains(cardEl) ? cardEl : null;
  }

  private showFor(cardEl: HTMLElement): void {
    if (cardEl.classList.contains("down")) {
      this.hide();
      return;
    }
    const payload = this.payloads.get(cardEl);
    if (!payload || !payload.text.trim()) {
      this.hide();
      return;
    }
    if (typeof document !== "undefined" && !this.el.isConnected) {
      document.body.appendChild(this.el);
    }
    this.activeEl = cardEl;
    this.renderPayload(payload);
    this.el.hidden = false;
    this.positionFor(cardEl);
    this.el.classList.add("is-open");
  }

  private renderPayload(payload: CardTooltipData): void {
    const sig = `${payload.cardId}|${payload.value ?? ""}|${payload.tag}|${payload.tone}|${payload.isExp ? 1 : 0}|${payload.name}|${payload.text}|${payload.statuses.join(",")}`;
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    this.el.dataset.tone = payload.tone;
    if (payload.isExp) this.el.dataset.exp = "true";
    else delete this.el.dataset.exp;

    const valMarkup =
      payload.value !== null ? `<span class="card-tooltip__val">${payload.value}</span>` : "";
    const expMarkup = payload.isExp
      ? '<span class="card-tooltip__exp" aria-hidden="true">☾</span>'
      : "";
    const statusMarkup =
      payload.statuses.length > 0
        ? `<div class="card-tooltip__statuses">${payload.statuses
            .map(
              (s) =>
                `<span class="status-badge status-badge--${escapeHtml(s)}">${escapeHtml(s.toUpperCase())}</span>`,
            )
            .join("")}</div>`
        : "";

    this.el.innerHTML =
      `<div class="card-tooltip__head">${valMarkup}<span class="card-tooltip__tag">${escapeHtml(payload.tag)}</span>${expMarkup}</div>` +
      `<div class="card-tooltip__name">${escapeHtml(payload.name)}</div>` +
      `<div class="card-tooltip__text">${escapeHtml(payload.text)}</div>` +
      statusMarkup;
  }

  private positionFor(cardEl: HTMLElement): void {
    const rect = cardEl.getBoundingClientRect();
    const tipRect = this.el.getBoundingClientRect();
    const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
    const vh = typeof window !== "undefined" ? window.innerHeight : 768;
    const tipW = tipRect.width || 240;
    const tipH = tipRect.height || 100;

    let left = rect.left + rect.width / 2 - tipW / 2;
    left = Math.max(VIEWPORT_MARGIN, Math.min(vw - tipW - VIEWPORT_MARGIN, left));

    let top = rect.top - tipH - ANCHOR_GAP;
    let placement: "above" | "below" = "above";
    if (top < VIEWPORT_MARGIN) {
      top = rect.bottom + ANCHOR_GAP;
      placement = "below";
    }
    top = Math.max(VIEWPORT_MARGIN, Math.min(vh - tipH - VIEWPORT_MARGIN, top));

    this.el.dataset.placement = placement;
    this.el.style.left = `${Math.round(left)}px`;
    this.el.style.top = `${Math.round(top)}px`;
  }
}
