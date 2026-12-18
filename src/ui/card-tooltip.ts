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
  private readonly sizeCache = new Map<string, { w: number; h: number }>();
  private cardRectCache = new WeakMap<HTMLElement, DOMRect>();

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

  private readonly onScroll = (): void => {
    this.cardRectCache = new WeakMap<HTMLElement, DOMRect>();
    this.hide();
  };

  private readonly onResize = (): void => {
    this.sizeCache.clear();
    this.cardRectCache = new WeakMap<HTMLElement, DOMRect>();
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
    window.addEventListener("scroll", this.onScroll, { passive: true, capture: true });
    window.addEventListener("resize", this.onResize, { passive: true });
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
      window.removeEventListener("scroll", this.onScroll, { capture: true });
      window.removeEventListener("resize", this.onResize);
      window.removeEventListener("blur", this.onDismiss);
    }
    this.cardRectCache = new WeakMap<HTMLElement, DOMRect>();
    this.hide();
  }

  destroy(): void {
    this.detach();
    this.sizeCache.clear();
    this.el.remove();
  }

  setTarget(cardEl: HTMLElement, payload: CardTooltipData | null): void {
    this.payloads.set(cardEl, payload);
    this.cardRectCache.delete(cardEl);
    if (this.activeEl === cardEl) {
      if (!payload || !payload.text.trim() || cardEl.classList.contains("down")) {
        this.hide();
      } else {
        const cardRect = cardEl.getBoundingClientRect();
        if (cardRect.width > 0 && cardRect.height > 0) this.cardRectCache.set(cardEl, cardRect);
        this.renderPayload(payload);
        this.positionFor(cardRect);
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
    if (cardEl === this.activeEl && !this.el.hidden) return;
    if (cardEl.classList.contains("down")) {
      this.hide();
      return;
    }
    const payload = this.payloads.get(cardEl);
    if (!payload || !payload.text.trim()) {
      this.hide();
      return;
    }
    // Read anchor geometry before mutating tooltip DOM so cached hovers trigger
    // zero forced synchronous layouts.
    let cardRect = this.cardRectCache.get(cardEl);
    if (!cardRect) {
      cardRect = cardEl.getBoundingClientRect();
      if (cardRect.width > 0 && cardRect.height > 0) this.cardRectCache.set(cardEl, cardRect);
    }
    if (typeof document !== "undefined" && !this.el.isConnected) {
      document.body.appendChild(this.el);
    }
    this.activeEl = cardEl;
    this.renderPayload(payload);
    this.el.hidden = false;
    this.positionFor(cardRect);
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

  private positionFor(rect: DOMRect): void {
    let cached = this.lastSig ? this.sizeCache.get(this.lastSig) : undefined;
    if (!cached) {
      const tipRect = this.el.getBoundingClientRect();
      if (tipRect.width > 0 && tipRect.height > 0 && this.lastSig) {
        cached = { w: tipRect.width, h: tipRect.height };
        this.sizeCache.set(this.lastSig, cached);
      } else {
        cached = { w: tipRect.width || 240, h: tipRect.height || 100 };
      }
    }
    const vw = typeof window !== "undefined" ? window.innerWidth : 1024;
    const vh = typeof window !== "undefined" ? window.innerHeight : 768;
    const tipW = cached.w;
    const tipH = cached.h;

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
