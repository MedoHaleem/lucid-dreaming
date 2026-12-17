export function byId<T extends HTMLElement = HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing element #${id}`);
  return element as T;
}

export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}

/** Reset the shared dialog element before a new overlay fills it. */
export function prepareDialog(): HTMLDivElement {
  const dialog = byId<HTMLDivElement>("dlg");
  dialog.className = "box";
  dialog.style.maxWidth = "";
  dialog.replaceChildren();
  return dialog;
}

export function showVeil(): void {
  byId("veil").hidden = false;
}

export function hideVeil(): void {
  byId("veil").hidden = true;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
