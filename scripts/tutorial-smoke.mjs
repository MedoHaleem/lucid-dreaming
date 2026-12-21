import { spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Guided Tutorial real-browser smoke (ticket 05).
 *
 * Plays the full 14-step tutorial in headless Chrome against the built
 * `dist/index.html?fast=1` from a clean localStorage, driving every step with
 * real DOM clicks (never by calling private methods). It also checks:
 *   - spotlight targets resolve, are visible and paint above the backdrop;
 *   - coach panel / modal layering (panel above the veil, Exit clickable);
 *   - Escape + outside click keep a strict picker open;
 *   - rapid same-tick double-clicks cannot skip or duplicate steps;
 *   - clean mid-prompt Exit teardown and an ungated standard New Dreamer;
 *   - completion persistence (badge gone, Guided Tutorial stays top-level);
 *   - deterministic replay from Title, the Replay Tutorial CTA and the
 *     direct-End-Turn ending path;
 *   - screenshots at key steps (TUTORIAL_SHOTS_DIR overrides the temp dir);
 *   - zero console/page errors, failed requests and external requests.
 *
 * Usage: npm run test:tutorial   (builds first)
 * Env: TUTORIAL_HTML=<built index.html>, TUTORIAL_SHOTS_DIR=<dir>, CHROME_PATH,
 *      TUTORIAL_KEEP_SHOTS=1 (keep screenshots from a previous run).
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const builtFile = process.env.TUTORIAL_HTML
  ? path.resolve(process.env.TUTORIAL_HTML)
  : path.join(root, "dist", "index.html");
const shotsDir = process.env.TUTORIAL_SHOTS_DIR
  ? path.resolve(process.env.TUTORIAL_SHOTS_DIR)
  : path.join(tmpdir(), "lucid-tutorial-smoke-shots");
const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter(Boolean);
const chromePath = chromeCandidates.find((candidate) => existsSync(candidate));

if (!chromePath) {
  console.error("No Chrome/Edge binary found. Set CHROME_PATH to run the tutorial smoke test.");
  process.exit(1);
}
if (!existsSync(builtFile)) {
  console.error("dist/index.html is missing. Run `npm run build` first.");
  process.exit(1);
}

mkdirSync(shotsDir, { recursive: true });
if (!process.env.TUTORIAL_KEEP_SHOTS) {
  for (const name of ["steps.json", "report.json"]) {
    try {
      rmSync(path.join(shotsDir, name), { force: true });
    } catch {
      // best effort
    }
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function waitForFile(file, timeoutMs) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (existsSync(file)) return;
    await sleep(50);
  }
  throw new Error(`Timed out waiting for ${file}`);
}

async function waitJson(url, timeoutMs = 10000) {
  const started = Date.now();
  for (;;) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch {
      // Chrome may still be starting its debugging port.
    }
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out fetching ${url}`);
    await sleep(100);
  }
}

class Devtools {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.errors = [];
    this.requests = [];
    this.failedRequests = [];
    this.consoleErrors = [];
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        const pending = this.pending.get(message.id);
        if (!pending) return;
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(JSON.stringify(message.error)));
        else pending.resolve(message.result);
        return;
      }
      if (message.method === "Runtime.exceptionThrown") {
        const details = message.params.exceptionDetails;
        this.errors.push(details.exception?.description ?? details.text);
      }
      if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
        this.errors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" "));
        this.consoleErrors.push(this.errors[this.errors.length - 1]);
      }
      if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
        this.errors.push(message.params.entry.text);
      }
      if (message.method === "Network.requestWillBeSent") {
        this.requests.push(message.params.request.url);
      }
      if (message.method === "Network.loadingFailed") {
        this.failedRequests.push(
          `${message.params.errorText ?? "failed"} ${message.params.type ?? ""} ${message.params.canceled ? "(canceled)" : ""}`.trim(),
        );
      }
      if (
        message.method === "Network.responseReceived" &&
        message.params.response.status >= 400
      ) {
        this.failedRequests.push(`HTTP ${message.params.response.status} ${message.params.response.url}`);
      }
    };
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout after 20s: ${method}`));
      }, 20000);
      this.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try {
        this.ws.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  async evaluate(expression) {
    const result = await this.send("Runtime.evaluate", {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
  }
}

// ── In-page audit (runs in Chrome, reads the real rendered DOM) ───────────────
const AUDIT_SOURCE = String.raw`(selectors) => {
  const round = (value) => Math.round(value);
  const rect = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: round(r.x), y: round(r.y), w: round(r.width), h: round(r.height), right: round(r.right), bottom: round(r.bottom) };
  };
  const describe = (el) => {
    if (!el) return null;
    const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 4).join(".") : "";
    return (el.id ? "#" + el.id : el.tagName.toLowerCase()) + (cls ? "." + cls : "");
  };
  const visible = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    return {
      display: cs.display,
      visibility: cs.visibility,
      opacity: Number(cs.opacity),
      pointerEvents: cs.pointerEvents,
      w: round(r.width),
      h: round(r.height),
      visible: cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.01 && r.width > 0 && r.height > 0,
    };
  };
  const panel = document.querySelector(".tutorial-coach-panel");
  const panelRect = rect(panel);
  const backdrop = document.querySelector(".tutorial-backdrop");
  const focusEls = Array.from(document.querySelectorAll(".tutorial-focus"));
  const infoFor = (el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const vis = visible(el);
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const top = document.elementFromPoint(cx, cy);
    let maxZ = 0;
    let zOwner = null;
    for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
      const z = parseInt(getComputedStyle(node).zIndex, 10);
      if (Number.isFinite(z) && z > maxZ) {
        maxZ = z;
        zOwner = describe(node);
      }
    }
    const parent = el.parentElement;
    const ringOnSelf = cs.boxShadow !== "none";
    const ringOnParent = parent ? getComputedStyle(parent).boxShadow !== "none" : false;
    const inViewport = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    return {
      desc: describe(el),
      cardId: el.dataset ? el.dataset.cardId || null : null,
      actorId: el.dataset ? el.dataset.actorId || null : null,
      rect: rect(el),
      ...vis,
      inViewport,
      interactive: el.matches(".card, #dlg, button, [role='button']"),
      zIndex: cs.zIndex,
      maxAncestorZ: maxZ,
      zOwner,
      ringOnSelf,
      ringOnParent,
      topAtCenter: describe(top),
      centerHitsTarget: Boolean(top && (top === el || el.contains(top))),
      centerInPanel: Boolean(panelRect && cx >= panelRect.x && cx <= panelRect.right && cy >= panelRect.y && cy <= panelRect.bottom),
      overlapWithPanel: panelRect
        ? Math.max(0, Math.min(r.right, panelRect.right) - Math.max(r.left, panelRect.x)) *
          Math.max(0, Math.min(r.bottom, panelRect.bottom) - Math.max(r.top, panelRect.y))
        : 0,
    };
  };
  const perSelector = selectors.map((selector) => {
    let elements = [];
    try {
      elements = Array.from(document.querySelectorAll(selector));
    } catch (error) {
      return { selector, error: String(error), matched: 0, focused: 0, focusedVisible: 0, infos: [] };
    }
    const focused = elements.filter((el) => el.classList.contains("tutorial-focus"));
    const infos = focused.map(infoFor);
    return {
      selector,
      matched: elements.length,
      focused: focused.length,
      focusedVisible: infos.filter((info) => info.visible && info.inViewport).length,
      infos,
    };
  });
  const focusedUnion = new Set(perSelector.flatMap((entry) => entry.infos.map((info) => info.desc)));
  const veil = document.getElementById("veil");
  const dlg = document.getElementById("dlg");
  const bEnd = document.getElementById("bEnd");
  const exitButton = document.querySelector(".tutorial-exit");
  let exitOverPoint = null;
  if (exitButton) {
    const r = exitButton.getBoundingClientRect();
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    exitOverPoint = {
      rect: rect(exitButton),
      top: describe(top),
      hit: Boolean(top && (top === exitButton || exitButton.contains(top))),
    };
  }
  const cards = {};
  for (const el of document.querySelectorAll("#stage .card[data-card-id]")) {
    cards[el.dataset.cardId] = {
      down: el.classList.contains("down"),
      actor: el.dataset.actorId || null,
      rest: el.dataset.rest ?? null,
      playable: el.dataset.playable ?? null,
      upgradedClass: el.classList.contains("actor--upgraded"),
      cand: el.classList.contains("cand"),
    };
  }
  const backdropInfo = backdrop
    ? {
        className: backdrop.className,
        dataHidden: backdrop.dataset.hidden ?? null,
        isHiddenClass: backdrop.classList.contains("is-hidden"),
        opacity: Number(getComputedStyle(backdrop).opacity),
        pointerEvents: getComputedStyle(backdrop).pointerEvents,
        zIndex: getComputedStyle(backdrop).zIndex,
        rect: rect(backdrop),
        position: getComputedStyle(backdrop).position,
        background: getComputedStyle(backdrop).backgroundColor,
      }
    : null;
  const stage = document.getElementById("stage");
  return {
    pill: document.querySelector(".tutorial-step-pill")?.textContent.trim() ?? null,
    title: document.querySelector(".tutorial-coach-title")?.textContent.trim() ?? null,
    body: document.querySelector(".tutorial-coach-body")?.innerText.trim() ?? null,
    panelStep: panel?.dataset.step ?? null,
    panelDock: panel?.dataset.dock ?? null,
    panelHorizontal: panel?.dataset.horizontal ?? null,
    panelFlipped: panel ? panel.classList.contains("is-flipped") : null,
    panel: panel
      ? {
          rect: panelRect,
          zIndex: getComputedStyle(panel).zIndex,
          position: getComputedStyle(panel).position,
          parent: panel.parentElement?.tagName ?? null,
          overVeil: panel.classList.contains("is-over-veil"),
          display: getComputedStyle(panel).display,
          visibility: getComputedStyle(panel).visibility,
          opacity: Number(getComputedStyle(panel).opacity),
        }
      : null,
    backdrop: backdropInfo,
    focusCount: focusEls.length,
    perSelector,
    strayFocus: focusEls.map(describe).filter((desc) => !focusedUnion.has(desc)),
    targetOverlapTotal: perSelector.reduce(
      (sum, entry) => sum + entry.infos.reduce((inner, info) => inner + info.overlapWithPanel, 0),
      0,
    ),
    targetCentersInPanel: perSelector.flatMap((entry) =>
      entry.infos.filter((info) => info.centerInPanel).map((info) => entry.selector + " -> " + info.desc),
    ),
    veilOpen: !veil.hidden,
    dlg: {
      open: !veil.hidden,
      className: dlg.className,
      upgradeModal: dlg.classList.contains("upgrade-modal"),
      focused: dlg.classList.contains("tutorial-focus"),
      title: dlg.querySelector("h2")?.textContent.trim() ?? null,
      text: dlg.innerText.trim(),
      buttons: Array.from(dlg.querySelectorAll("button")).map((button) => ({
        optionId: button.dataset.optionId ?? null,
        action: button.dataset.action ?? null,
        text: button.textContent.trim(),
        disabled: button.disabled,
      })),
      optionIds: Array.from(dlg.querySelectorAll("button[data-option-id]")).map((button) => button.dataset.optionId),
    },
    cands: Array.from(document.querySelectorAll("#stage .card.cand")).map((el) => el.dataset.cardId),
    cards,
    ap: document.getElementById("acts")?.textContent.trim() ?? null,
    scoreHud: document.getElementById("score-hud")?.textContent.trim() ?? null,
    bEndDisabled: bEnd?.disabled ?? null,
    bEndHidden: bEnd ? bEnd.hidden : null,
    exitOverPoint,
    exitExists: Boolean(exitButton),
    stageClassName: stage?.className ?? null,
    wrapClassName: document.getElementById("wrap")?.className ?? null,
    veilHidden: veil.hidden,
    stored: (() => {
      try {
        return localStorage.getItem("ld_tutorial_completed");
      } catch (error) {
        return "storage-error:" + String(error);
      }
    })(),
    viewport: {
      w: innerWidth,
      h: innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body.scrollWidth,
    },
  };
}`;

// Expected spotlight selectors per step (independent copy of spec §5.2 / script.ts).
const STEP_TITLES = {
  1: "Welcome to Lucid Dreaming",
  2: "Action Points & Embrace",
  3: "Claim the Memory",
  4: "Push Back Threats",
  5: "Target the Enemy",
  6: "Challenge the Unknown",
  7: "The Dark Turn",
  8: "Companions in the Dream",
  9: "Use Your Ally's Power",
  10: "Contests & The Locked Room",
  11: "YOUR WORST FEAR!",
  12: "Escape to Grow Stronger",
  13: "Permanent Upgrade!",
  14: "Final Scene — Free Play!",
};
const STEP_SELECTORS = {
  1: ["#score-hud", "#memory-zone"],
  2: ["#ap-counter", '[data-actor-id="ability:embrace"]'],
  3: ['[data-card-id="bmem:5"]', ".score-preview-badge"],
  4: ['[data-actor-id="ability:fight"]'],
  5: ['[data-card-id="enemy:roommate"]'],
  6: ['[data-actor-id="ability:challenge"]'],
  7: ["#end-turn-btn"],
  8: ['[data-actor-id="ability:help"]'],
  9: ['[data-actor-id="ally:angel"]'],
  10: ["#locked-room-zone", "#contest-hud"],
  11: ['[data-card-id="fear:worst"]'],
  12: ['[data-actor-id="ability:run"]'],
  13: [".upgrade-modal"],
  14: [],
};

const profile = mkdtempSync(path.join(tmpdir(), "lucid-dreaming-tutorial-"));
const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    "--disable-gpu",
    "--disable-extensions",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--window-size=1440,1100",
    "about:blank",
  ],
  { stdio: "ignore" },
);

let ws;
try {
  const portFile = path.join(profile, "DevToolsActivePort");
  await waitForFile(portFile, 15000);
  const port = Number(readFileSync(portFile, "utf8").split(/\r?\n/)[0]);
  await waitJson(`http://127.0.0.1:${port}/json/version`);
  const pages = await waitJson(`http://127.0.0.1:${port}/json/list`);
  const target = pages.find((page) => page.type === "page");
  if (!target) throw new Error("Chrome did not expose a page target");

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  const cdp = new Devtools(ws);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Log.enable");
  await cdp.send("Network.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
  // Seed Math.random only for the standard New Dreamer check; the tutorial
  // engine uses its own seeded PRNG and never depends on Math.random.
  const seed = Number(process.env.E2E_SEED ?? 20261217) >>> 0;
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      let state = ${seed};
      Math.random = () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    })();`,
  });
  const pageUrl = `${pathToFileURL(builtFile).href}?fast=1`;

  const screenshots = [];
  const evidence = { generatedAt: new Date().toISOString(), builtFile, shotsDir, steps: {}, notes: [] };

  // ── helpers ────────────────────────────────────────────────────────────────
  async function waitFor(expression, description, timeoutMs = 8000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      try {
        if (await cdp.evaluate(expression)) return true;
      } catch {
        // A navigation or teardown may invalidate the context for one tick.
      }
      await sleep(30);
    }
    throw new Error(`Timed out waiting for: ${description}`);
  }

  async function shot(name) {
    const { data } = await cdp.send("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
    });
    const file = path.join(shotsDir, `${name}.png`);
    writeFileSync(file, Buffer.from(data, "base64"));
    screenshots.push(file);
    console.log(`  screenshot: ${file}`);
    return file;
  }

  async function domClick(selector, label = selector) {
    const clicked = await cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return false;
      el.click();
      return true;
    })()`);
    assert(clicked, `Missing click target: ${label}`);
  }

  async function sameTickDoubleClick(selector, label = selector) {
    const clicks = await cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return 0;
      el.click();
      el.click();
      return 2;
    })()`);
    assert(clicks === 2, `Could not double-click ${label}`);
  }

  async function mouseClick(x, y) {
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x,
      y,
      button: "none",
      buttons: 0,
    });
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x,
      y,
      button: "left",
      buttons: 1,
      clickCount: 1,
    });
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x,
      y,
      button: "left",
      buttons: 0,
      clickCount: 1,
    });
  }

  async function pressEscape() {
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    });
    await cdp.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    });
  }

  async function setViewport(width, height, mobile) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
    await sleep(120);
  }

  async function captureAudit(selectors) {
    return cdp.evaluate(`(${AUDIT_SOURCE})(${JSON.stringify(selectors)})`);
  }

  /**
   * Mobile geometry audit: coach panel box vs every candidate card and preview
   * badge. `candidates`/`badges` carry viewport-relative boxes, visibility,
   * panel-overlap area and center hit-testing so the Run M pass can assert
   * that the panel never covers a candidate or the Step 3 badge at 390×844.
   */
  async function mobileLayoutAudit() {
    return cdp.evaluate(`(() => {
      const round = (value) => Math.round(value);
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { x: round(r.x), y: round(r.y), w: round(r.width), h: round(r.height), right: round(r.right), bottom: round(r.bottom) };
      };
      const overlap = (a, b) => {
        if (!a || !b) return 0;
        return Math.max(0, Math.min(a.right, b.right) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y));
      };
      const panelEl = document.querySelector(".tutorial-coach-panel");
      const panelBox = box(panelEl);
      const panelStyle = panelEl ? getComputedStyle(panelEl) : null;
      const inViewport = (b) => Boolean(b && b.w > 0 && b.h > 0 && b.right > 0 && b.bottom > 0 && b.x < innerWidth && b.y < innerHeight);
      const visible = (el) => {
        const cs = getComputedStyle(el);
        return cs.display !== "none" && cs.visibility !== "hidden" && Number(cs.opacity) > 0.01 && inViewport(box(el));
      };
      const describe = (el) => el ? (el.id ? "#" + el.id : el.tagName.toLowerCase() + "." + String(el.className || "").trim().split(/\\s+/).join(".")) : null;
      const items = (selector) => Array.from(document.querySelectorAll(selector)).map((el) => {
        const b = box(el);
        const r = el.getBoundingClientRect();
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return {
          ...(el.dataset.cardId ? { cardId: el.dataset.cardId } : {}),
          ...(el.dataset.previewTarget ? { previewTarget: el.dataset.previewTarget } : {}),
          ...b,
          visible: visible(el),
          inViewport: inViewport(b),
          overlapPanel: overlap(b, panelBox),
          focused: el.classList.contains("tutorial-focus"),
          topAtCenter: describe(top),
          centerHits: Boolean(top && (top === el || el.contains(top))),
        };
      });
      return {
        viewport: { w: innerWidth, h: innerHeight, scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth },
        panel: panelEl ? {
          ...panelBox,
          visible: panelStyle.display !== "none" && panelStyle.visibility !== "hidden" && Number(panelStyle.opacity) > 0.01 && panelBox.w > 0 && panelBox.h > 0,
          dock: panelEl.dataset.dock ?? null,
          horizontal: panelEl.dataset.horizontal ?? null,
          flipped: panelEl.classList.contains("is-flipped"),
        } : null,
        candidates: items("#stage .card.cand"),
        badges: items(".score-preview-badge"),
      };
    })()`);
  }

  async function waitBoardIdle(label) {
    await waitFor(
      `!document.getElementById("bEnd").disabled && document.querySelectorAll("#stage .card.cand").length === 0`,
      `board idle (${label})`,
    );
  }

  async function waitWaking() {
    await waitFor(
      `!document.getElementById("veil").hidden && document.querySelector("#dlg h2")?.textContent.trim() === "You wake at peace" && !!document.querySelector('#dlg [data-action="start-real"]')`,
      "tutorial waking score sheet",
      12000,
    );
  }

  async function titleState() {
    return cdp.evaluate(`(() => {
      const app = document.getElementById("app");
      const wrap = document.getElementById("wrap");
      const veil = document.getElementById("veil");
      const leftovers = Array.from(document.querySelectorAll(
        ".tutorial-focus, .tutorial-coach-panel, .tutorial-coach-nudge, .tutorial-backdrop, .tutorial-active, " +
        ".tutorial-score-hud, .tutorial-zone-anchor, .tutorial-contest-anchor, .is-over-veil, .upgrade-modal, " +
        "#score-hud, #memory-zone, #locked-room-zone, #contest-hud, #ap-counter"
      )).map((el) => (el.id ? "#" + el.id : el.className));
      return {
        h1: document.querySelector("#app h1")?.textContent.trim() ?? null,
        appHidden: app.hidden,
        wrapHidden: wrap.hidden,
        veilHidden: veil.hidden,
        start: document.querySelector('[data-action="begin"]')?.textContent.trim() ?? null,
        tutorial: document.querySelector('[data-action="tutorial"]')?.textContent.trim() ?? null,
        tutorialCount: document.querySelectorAll('[data-action="tutorial"]').length,
        badge: document.querySelector(".tut-badge")?.textContent.trim() ?? null,
        badgeCount: document.querySelectorAll(".tut-badge").length,
        stored: (() => { try { return localStorage.getItem("ld_tutorial_completed"); } catch (error) { return "storage-error:" + String(error); } })(),
        leftovers,
        cands: document.querySelectorAll("#stage .cand, #stage .dim").length,
        dlgChildren: document.getElementById("dlg")?.childElementCount ?? null,
        dlgClass: document.getElementById("dlg")?.className ?? null,
        stageClassName: document.getElementById("stage")?.className ?? null,
        wrapClassName: wrap.className,
      };
    })()`);
  }

  function assertCleanTitle(state, { label, completed }) {
    assert(state.h1 === "Lucid Dreaming", `${label}: title heading missing (${state.h1})`);
    assert(state.appHidden === false, `${label}: #app should be visible`);
    assert(state.wrapHidden === true, `${label}: #wrap should be hidden`);
    assert(state.veilHidden === true, `${label}: #veil should be hidden`);
    assert(state.start === "New Dreamer", `${label}: New Dreamer CTA missing (${state.start})`);
    assert(state.tutorial && state.tutorial.includes("Guided Tutorial"), `${label}: Guided Tutorial CTA missing (${state.tutorial})`);
    assert(state.tutorialCount === 1, `${label}: expected exactly one top-level Guided Tutorial button`);
    if (completed) {
      assert(state.badgeCount === 0, `${label}: First Time? badge should be gone after completion`);
      assert(state.stored === "1", `${label}: ld_tutorial_completed should be "1", got ${JSON.stringify(state.stored)}`);
    } else {
      assert(state.badge === "First Time?", `${label}: First Time? badge should be present (${state.badge})`);
      assert(state.stored === null, `${label}: ld_tutorial_completed should be absent, got ${JSON.stringify(state.stored)}`);
    }
    assert(state.leftovers.length === 0, `${label}: tutorial leftovers in DOM: ${state.leftovers.join(", ")}`);
    assert(state.cands === 0, `${label}: picker highlights left in DOM`);
    assert(state.dlgChildren === 0, `${label}: #dlg should be empty`);
    assert(!state.stageClassName.includes("tutorial-active"), `${label}: #stage still tutorial-active`);
    assert(!state.wrapClassName.includes("tutorial-active"), `${label}: #wrap still tutorial-active`);
  }

  async function waitTitle(options) {
    await waitFor(
      `document.readyState === "complete" && document.querySelector("#app h1")?.textContent.trim() === "Lucid Dreaming" && document.getElementById("app").hidden === false && document.getElementById("wrap").hidden === true`,
      `${options.label} title screen`,
    );
    // Let view transitions / overlay teardown settle for a beat.
    await sleep(120);
    const state = await titleState();
    assertCleanTitle(state, options);
    return state;
  }

  async function waitStepAudit(step, { condition, label, timeoutMs = 9000 } = {}) {
    const title = STEP_TITLES[step];
    const selectors = STEP_SELECTORS[step];
    const started = Date.now();
    let last = null;
    for (;;) {
      last = await captureAudit(selectors);
      const targetsReady = selectors.every((selector) => {
        const entry = last.perSelector.find((item) => item.selector === selector);
        return entry && entry.matched >= 1 && entry.focused === entry.matched && entry.focusedVisible === entry.matched;
      });
      // Steps 3/5/13 intentionally sit over a picker/modal; every other step
      // must also have an idle, enabled board so state assertions read the
      // post-resolution snapshot rather than the pre-sync transition frame.
      const settled = [3, 5, 13].includes(step) || last.bEndDisabled === false;
      // Step 14 fades the dimmer out over 220ms; wait for it to be truly gone.
      const freePlaySettled = step !== 14 || Boolean(last.backdrop && last.backdrop.isHiddenClass && last.backdrop.opacity < 0.02);
      const ready =
        last.pill === `Step ${step} of 14` &&
        last.title === title &&
        targetsReady &&
        settled &&
        freePlaySettled &&
        (selectors.length > 0 || last.focusCount === 0) &&
        (!condition || condition(last));
      if (ready) return last;
      if (Date.now() - started > timeoutMs) {
        throw new Error(
          `Timed out waiting for step ${step} ("${title}")${label ? ` [${label}]` : ""}: ` +
            JSON.stringify({
              pill: last.pill,
              title: last.title,
              focusCount: last.focusCount,
              perSelector: last.perSelector.map((entry) => `${entry.selector}:${entry.matched}/${entry.focused}/${entry.focusedVisible}`),
              panel: last.panel,
              backdrop: last.backdrop && { isHidden: last.backdrop.isHiddenClass, opacity: last.backdrop.opacity },
              dlg: last.dlg && { title: last.dlg.title, className: last.dlg.className },
            }),
        );
      }
      await sleep(35);
    }
  }

  function summarizeStep(step, audit, runLabel) {
    const focusBits = audit.perSelector
      .map((entry) => `${entry.selector} ${entry.focused}/${entry.matched} focused, ${entry.focusedVisible} visible`)
      .join(" | ");
    const panel = audit.panel
      ? `${audit.panelDock}/${audit.panelHorizontal}${audit.panelFlipped ? "/flipped" : ""} ${audit.panel.rect.w}x${audit.panel.rect.h} z=${audit.panel.zIndex}${audit.panel.overVeil ? " over-veil" : ""}`
      : "NO PANEL";
    const backdrop = audit.backdrop
      ? audit.backdrop.isHiddenClass
        ? `hidden(opacity ${audit.backdrop.opacity})`
        : `shown(opacity ${audit.backdrop.opacity}, z=${audit.backdrop.zIndex})`
      : "MISSING";
    const maxZ = Math.max(0, ...audit.perSelector.flatMap((entry) => entry.infos.map((info) => info.maxAncestorZ)));
    const overlap = audit.targetOverlapTotal;
    console.log(
      `[${runLabel}] Step ${step} of 14 "${audit.title}" — focus: ${focusBits || "(none)"} | ring z>=${maxZ} | backdrop ${backdrop} | panel ${panel} | panel∩targets=${overlap}px²`,
    );
  }

  function assertStepAudit(step, audit, { runLabel, screenshots: takeShot }) {
    const selectors = STEP_SELECTORS[step];
    assert(audit.pill === `Step ${step} of 14`, `${runLabel} step ${step}: pill is ${audit.pill}`);
    assert(audit.panel, `${runLabel} step ${step}: coach panel missing`);
    assert(audit.panel.display !== "none" && audit.panel.visibility !== "hidden" && audit.panel.opacity > 0.9, `${runLabel} step ${step}: coach panel not visible`);
    assert(audit.exitExists, `${runLabel} step ${step}: Exit Tutorial control missing`);
    assert(Array.isArray(audit.strayFocus) && audit.strayFocus.length === 0, `${runLabel} step ${step}: stray spotlight rings: ${(audit.strayFocus || []).join(", ")}`);
    if (step !== 14) {
      assert(audit.backdrop, `${runLabel} step ${step}: backdrop missing`);
      assert(!audit.backdrop.isHiddenClass && audit.backdrop.dataHidden === "false", `${runLabel} step ${step}: backdrop should be shown`);
      assert(audit.backdrop.opacity >= 0.98, `${runLabel} step ${step}: backdrop opacity ${audit.backdrop.opacity}`);
      assert(audit.backdrop.rect.w >= audit.viewport.w - 2 && audit.backdrop.rect.h >= audit.viewport.h - 2, `${runLabel} step ${step}: backdrop does not cover the viewport (${JSON.stringify(audit.backdrop.rect)} vs ${audit.viewport.w}x${audit.viewport.h})`);
      assert(audit.backdrop.pointerEvents === "none", `${runLabel} step ${step}: backdrop must not swallow clicks (pointer-events: ${audit.backdrop.pointerEvents})`);
    } else {
      assert(audit.backdrop, `${runLabel} step 14: backdrop missing`);
      assert(audit.backdrop.isHiddenClass && audit.backdrop.dataHidden === "true", `${runLabel} step 14: backdrop should be hidden`);
      assert(audit.backdrop.opacity < 0.05, `${runLabel} step 14: backdrop opacity should be ~0, got ${audit.backdrop.opacity}`);
      assert(audit.focusCount === 0, `${runLabel} step 14: ${audit.focusCount} focus ring(s) should be gone`);
    }
    for (const selector of selectors) {
      const entry = audit.perSelector.find((item) => item.selector === selector);
      assert(entry, `${runLabel} step ${step}: no audit entry for ${selector}`);
      assert(entry.matched >= 1, `${runLabel} step ${step}: ${selector} matched 0 elements`);
      assert(entry.focused === entry.matched, `${runLabel} step ${step}: ${selector} focused ${entry.focused}/${entry.matched}`);
      assert(entry.focusedVisible === entry.matched, `${runLabel} step ${step}: ${selector} visible ${entry.focusedVisible}/${entry.matched}`);
      for (const info of entry.infos) {
        assert(info.visible, `${runLabel} step ${step}: ${selector} (${info.desc}) has zero box / hidden style: ${JSON.stringify(info)}`);
        assert(info.inViewport, `${runLabel} step ${step}: ${selector} (${info.desc}) is outside the viewport: ${JSON.stringify(info.rect)}`);
        assert(info.maxAncestorZ >= 900, `${runLabel} step ${step}: ${selector} (${info.desc}) is not lifted above the z=900 backdrop (max z ${info.maxAncestorZ} from ${info.zOwner})`);
        assert(info.ringOnSelf || info.ringOnParent, `${runLabel} step ${step}: ${selector} (${info.desc}) has no spotlight ring box-shadow`);
        assert(!info.centerInPanel, `${runLabel} step ${step}: ${selector} (${info.desc}) center is covered by the coach panel`);
        if (info.interactive && info.pointerEvents !== "none") {
          assert(info.centerHitsTarget, `${runLabel} step ${step}: ${selector} (${info.desc}) is obscured at its center by ${info.topAtCenter}`);
        }
      }
      assert(entry.infos.every((info) => info.overlapWithPanel === 0), `${runLabel} step ${step}: coach panel overlaps ${selector} by ${entry.infos.reduce((sum, info) => sum + info.overlapWithPanel, 0)}px²`);
    }
    if (selectors.length === 0) {
      assert(audit.focusCount === 0, `${runLabel} step 14: unexpected spotlight rings: ${audit.focusCount}`);
    }
    assert(audit.stageClassName.includes("tutorial-active"), `${runLabel} step ${step}: #stage should be tutorial-active`);
    summarizeStep(step, audit, runLabel);
    evidence.steps[`${runLabel}-step-${step}`] = audit;
    return audit;
  }

  async function runTutorialFlow({ runLabel, takeShots, useMakePeace }) {
    // ── Step 1 ──────────────────────────────────────────────────────────────
    let audit = await waitStepAudit(1);
    assertStepAudit(1, audit, { runLabel, screenshots: takeShots });
    assert(audit.scoreHud === "Bright 0 · Dark 0", `${runLabel} step 1: score HUD ${audit.scoreHud}`);
    assert(audit.ap.includes("Actions left 3"), `${runLabel} step 1: AP ${audit.ap}`);
    assert(audit.backdrop && !audit.backdrop.isHiddenClass, `${runLabel} step 1: backdrop should be shown`);
    if (takeShots) await shot("01-step1-welcome");
    await waitBoardIdle(`${runLabel} step 1`);
    await domClick('[data-tutorial-action="continue"]', "Step 1 Continue");

    // ── Step 2: off-target nudge + double-click Embrace ─────────────────────
    audit = await waitStepAudit(2);
    assertStepAudit(2, audit, { runLabel, screenshots: takeShots });
    await waitBoardIdle(`${runLabel} step 2`);
    // Off-script click on Fight must be absorbed (no AP change, no prompt, nudge).
    await domClick('[data-actor-id="ability:fight"]', "off-target Fight");
    await sleep(60);
    const nudgeState = await cdp.evaluate(`({
      pill: document.querySelector(".tutorial-step-pill")?.textContent.trim() ?? null,
      nudged: document.querySelector(".tutorial-coach-panel")?.classList.contains("tutorial-coach-nudge") ?? false,
      cands: [...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId),
      veilOpen: !document.getElementById("veil").hidden,
      ap: document.getElementById("acts")?.textContent.trim() ?? null,
    })`);
    assert(nudgeState.pill === "Step 2 of 14", `${runLabel} step 2: off-target click advanced to ${nudgeState.pill}`);
    assert(nudgeState.nudged, `${runLabel} step 2: off-target click did not nudge the coach panel`);
    assert(nudgeState.cands.length === 0 && !nudgeState.veilOpen, `${runLabel} step 2: off-target click opened a prompt`);
    assert(nudgeState.ap.includes("Actions left 3"), `${runLabel} step 2: off-target click changed AP (${nudgeState.ap})`);
    console.log(`[${runLabel}] Step 2 off-script Fight click: absorbed, coach nudged, AP unchanged`);
    await sameTickDoubleClick('[data-actor-id="ability:embrace"]', "Embrace");
    await sleep(350); // let the nudge animation finish

    // ── Step 3: preview badge + pick bmem:5 ─────────────────────────────────
    audit = await waitStepAudit(3, {
      condition: (value) => value.cands.length === 3 && value.cands.includes("bmem:5"),
      label: "embrace picker",
    });
    assertStepAudit(3, audit, { runLabel, screenshots: takeShots });
    await waitFor(
      `[...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).sort().join(",") === "bmem:5,dmem:2,enemy:roommate"`,
      "step 3 candidates (bmem:5, dmem:2, enemy:roommate)",
    );
    const badge = await cdp.evaluate(`(() => {
      const card = document.querySelector('#stage .card[data-card-id="bmem:5"]');
      const el = card?.querySelector(".score-preview-badge");
      const cs = el ? getComputedStyle(el) : null;
      return el ? {
        count: document.querySelectorAll(".score-preview-badge").length,
        text: el.textContent,
        innerText: el.innerText,
        brightDelta: el.dataset.brightDelta,
        brightTotal: el.dataset.brightTotal,
        rect: (() => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
        zIndex: cs.zIndex,
        focused: el.classList.contains("tutorial-focus"),
      } : null;
    })()`);
    assert(badge, `${runLabel} step 3: no score-preview-badge on bmem:5`);
    assert(badge.count === 1, `${runLabel} step 3: expected only the allowed bmem:5 preview badge, got ${badge.count} badge(s)`);
    const badgeTargets = await cdp.evaluate(`[...document.querySelectorAll(".score-preview-badge")].map((el) => el.closest(".card")?.dataset.cardId ?? null)`);
    assert(badgeTargets.length === 1 && badgeTargets[0] === "bmem:5", `${runLabel} step 3: forbidden candidates must not carry preview badges (got ${JSON.stringify(badgeTargets)})`);
    assert(badge.text.includes("+6 Bright"), `${runLabel} step 3: badge missing "+6 Bright": ${badge.text}`);
    assert(badge.text.includes("Memories Contest: 0 → +5"), `${runLabel} step 3: badge missing contest line: ${badge.text}`);
    assert(badge.text.includes("+11 Bright total"), `${runLabel} step 3: badge missing total: ${badge.text}`);
    assert(badge.brightDelta === "+6", `${runLabel} step 3: data-bright-delta ${badge.brightDelta}`);
    assert(badge.brightTotal === "+11", `${runLabel} step 3: data-bright-total ${badge.brightTotal}`);
    assert(badge.focused, `${runLabel} step 3: score preview badge should carry .tutorial-focus`);
    assert(badge.zIndex === "960", `${runLabel} step 3: badge z-index ${badge.zIndex}`);
    console.log(`[${runLabel}] Step 3 preview badge: only bmem:5 is badged (1 badge, forbidden candidates carry none): +6 Bright / Memories Contest: 0 → +5 / +11 Bright total (${badge.rect.w}x${badge.rect.h}, z=${badge.zIndex})`);
    if (takeShots) await shot("02-step3-score-preview");
    await domClick('[data-card-id="bmem:5"]', "bmem:5 pick");

    // ── Step 4: Fight ───────────────────────────────────────────────────────
    audit = await waitStepAudit(4);
    assertStepAudit(4, audit, { runLabel, screenshots: takeShots });
    await waitBoardIdle(`${runLabel} step 4`);
    assert(audit.scoreHud === "Bright 11 · Dark 0", `${runLabel} step 4: after Embrace the live score HUD should read Bright 11 · Dark 0, got ${audit.scoreHud}`);
    assert(audit.ap.includes("Actions left 2"), `${runLabel} step 4: AP ${audit.ap}`);
    await domClick('[data-actor-id="ability:fight"]', "Fight");

    // ── Step 5: target enemy:roommate ───────────────────────────────────────
    audit = await waitStepAudit(5);
    assertStepAudit(5, audit, { runLabel, screenshots: takeShots });
    await waitFor(
      `[...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).sort().join(",") === "dmem:2,enemy:roommate"`,
      "step 5 candidates (dmem:2, enemy:roommate)",
    );
    await domClick('[data-card-id="enemy:roommate"]', "enemy:roommate pick");

    // ── Step 6: double-click Challenge (auto refresh must resolve) ──────────
    audit = await waitStepAudit(6);
    assertStepAudit(6, audit, { runLabel, screenshots: takeShots });
    await waitBoardIdle(`${runLabel} step 6`);
    await sameTickDoubleClick('[data-actor-id="ability:challenge"]', "Challenge");

    // ── Step 7: no lingering refresh picker, 0 AP, double-click End Turn ────
    audit = await waitStepAudit(7, {
      condition: (value) => value.cands.length === 0 && !value.veilOpen && value.bEndDisabled === false,
      label: "after auto refresh",
    });
    assertStepAudit(7, audit, { runLabel, screenshots: takeShots });
    assert(audit.cands.length === 0, `${runLabel} step 7: refresh picker lingered: ${audit.cands.join(", ")}`);
    assert(audit.veilOpen === false, `${runLabel} step 7: a dialog lingered after Challenge`);
    assert(audit.ap.includes("Actions left 0"), `${runLabel} step 7: expected 0 AP after Challenge, got ${audit.ap}`);
    assert(audit.scoreHud === "Bright 11 · Dark 0", `${runLabel} step 7: score HUD ${audit.scoreHud}`);
    assert(audit.cards["ability:embrace"]?.rest === "0", `${runLabel} step 7: Bright refresh should have readied Embrace (rest ${audit.cards["ability:embrace"]?.rest})`);
    assert(audit.cards["ability:challenge"]?.rest === "1", `${runLabel} step 7: Challenge should rest 1 (rest ${audit.cards["ability:challenge"]?.rest})`);
    console.log(`[${runLabel}] Step 6 Challenge: refresh auto-resolved (Embrace rest 0, Challenge rest 1), no picker-> Step 7`);
    await waitBoardIdle(`${runLabel} step 7`);
    await sameTickDoubleClick("#bEnd", "End Turn (Step 7)");

    // ── Step 8: help -> angel -> Recruit ─────────────────────────────────────
    audit = await waitStepAudit(8, {
      condition: (value) => value.cands.length === 0 && !value.veilOpen && value.bEndDisabled === false,
      label: "after double End Turn",
    });
    assertStepAudit(8, audit, { runLabel, screenshots: takeShots });
    assert(audit.ap.includes("Actions left 3"), `${runLabel} step 8: AP should refill to 3 after End Turn, got ${audit.ap}`);
    assert(audit.scoreHud === "Bright 15 · Dark 3", `${runLabel} step 8: post-Dark-Turn score should be Bright 15 · Dark 3, got ${audit.scoreHud}`);
    assert(audit.veilOpen === false, `${runLabel} step 8: auto-dismissed summary left the veil open`);
    assert(audit.dlg.open === false, `${runLabel} step 8: a summary dialog is still open`);
    // A duplicate End Turn would have resolved round two as well; make sure nothing else is queued.
    await sleep(400);
    const afterEndTurn = await cdp.evaluate(`({
      pill: document.querySelector(".tutorial-step-pill")?.textContent.trim() ?? null,
      veilOpen: !document.getElementById("veil").hidden,
      cands: [...document.querySelectorAll("#stage .card.cand")].length,
      ap: document.getElementById("acts")?.textContent.trim() ?? null,
    })`);
    assert(afterEndTurn.pill === "Step 8 of 14" && !afterEndTurn.veilOpen && afterEndTurn.cands === 0, `${runLabel} step 7: double End Turn was not absorbed: ${JSON.stringify(afterEndTurn)}`);
    assert(afterEndTurn.ap.includes("Actions left 3"), `${runLabel} step 7: double End Turn consumed a second turn (${afterEndTurn.ap})`);
    console.log(`[${runLabel}] Step 7 End Turn double-click: absorbed (Round 2 started once, AP 3, score 15/3, summaries auto-dismissed)`);
    await waitBoardIdle(`${runLabel} step 8`);
    await domClick('[data-actor-id="ability:help"]', "Ask for Help");
    await waitFor(
      `[...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).sort().join(",") === "ally:angel,ally:dad"`,
      "step 8 candidates (ally:angel, ally:dad)",
    );
    await domClick('[data-card-id="ally:angel"]', "ally:angel pick");
    await waitFor(`!!document.querySelector('#dlg [data-option-id="recruit"]')`, "Recruit option dialog");
    const helpDialog = await waitFor(`(() => {
      const panel = document.querySelector(".tutorial-coach-panel");
      const exit = document.querySelector(".tutorial-exit");
      if (!panel || !exit || panel.parentElement !== document.body) return false;
      const r = exit.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return top === exit || exit.contains(top);
    })()`, "coach panel above the help option dialog with Exit hit-testable");
    assert(helpDialog, `${runLabel} step 8: Exit Tutorial not reachable over the help dialog`);
    const helpAudit = await captureAudit([]);
    assert(helpAudit.veilOpen, `${runLabel} step 8: help option dialog should be open`);
    assert(helpAudit.dlg.title === "your Guardian Angel", `${runLabel} step 8: option dialog title ${helpAudit.dlg.title}`);
    assert(helpAudit.dlg.optionIds.join(",") === "use,recruit", `${runLabel} step 8: options ${helpAudit.dlg.optionIds.join(",")}`);
    assert(helpAudit.dlg.buttons.some((button) => button.optionId === "recruit" && button.text.startsWith("Recruit it as a lasting ability")), `${runLabel} step 8: Recruit button text missing: ${JSON.stringify(helpAudit.dlg.buttons)}`);
    assert(helpAudit.dlg.buttons.every((button) => button.text !== "Cancel"), `${runLabel} step 8: strict help dialog should not offer Cancel`);
    assert(helpAudit.panel?.parent === "BODY" && helpAudit.panel?.overVeil === true, `${runLabel} step 8: coach panel should be relocated above the veil`);
    assert(Number(helpAudit.panel?.zIndex) >= 5000, `${runLabel} step 8: panel z ${helpAudit.panel?.zIndex} should sit above the veil`);
    assert(helpAudit.exitOverPoint?.hit === true, `${runLabel} step 8: Exit Tutorial is covered by ${helpAudit.exitOverPoint?.top}`);
    console.log(`[${runLabel}] Step 8 option dialog "your Guardian Angel": options [use, recruit], no Cancel; coach panel over-veil z=${helpAudit.panel.zIndex}, Exit hit-test OK`);
    if (takeShots) await shot("03-step8-option-dialog-over-veil");
    await domClick('#dlg [data-option-id="recruit"]', "Recruit");

    // ── Step 9: ally:angel -> dmem:3 ────────────────────────────────────────
    audit = await waitStepAudit(9, {
      condition: (value) => value.cands.length === 0 && !value.veilOpen,
      label: "after Recruit",
    });
    assertStepAudit(9, audit, { runLabel, screenshots: takeShots });
    assert(audit.panel?.overVeil === false, `${runLabel} step 9: coach panel should return from <body> to #wrap after the dialog closes`);
    assert(audit.dlg.open === false, `${runLabel} step 9: Recruit dialog still open`);
    assert(audit.ap.includes("Actions left 2"), `${runLabel} step 9: AP after Ask for Help ${audit.ap}`);
    await waitBoardIdle(`${runLabel} step 9`);
    await domClick('[data-actor-id="ally:angel"]', "Recruited Guardian Angel");
    await waitFor(
      `[...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).join(",") === "dmem:3"`,
      "step 9 candidate (only dmem:3)",
    );
    await domClick('[data-card-id="dmem:3"]', "dmem:3 pick");

    // ── Step 10: contests + locked room, double-click End Turn ──────────────
    audit = await waitStepAudit(10);
    assertStepAudit(10, audit, { runLabel, screenshots: takeShots });
    const step10State = await cdp.evaluate(`({
      helpRest: document.querySelector('#stage .card[data-actor-id="ability:help"]')?.dataset.rest ?? null,
      angelRest: document.querySelector('#stage .card[data-actor-id="ally:angel"]')?.dataset.rest ?? null,
      ap: document.getElementById("acts")?.textContent.trim() ?? null,
      veilOpen: !document.getElementById("veil").hidden,
      cands: [...document.querySelectorAll("#stage .card.cand")].length,
    })`);
    // Step 10 activates right after the Angel resolves, still inside Round 2:
    // Ask for Help is a Light Rest (1); the Angel has just been played and rests 2.
    assert(step10State.helpRest === "1", `${runLabel} step 10: Ask for Help should be resting 1 in Round 2 (rest ${step10State.helpRest})`);
    assert(step10State.angelRest === "2", `${runLabel} step 10: Guardian Angel should be resting 2 in Round 2 (rest ${step10State.angelRest})`);
    assert(step10State.ap.includes("Actions left 1"), `${runLabel} step 10: AP after angel ${step10State.ap}`);
    assert(step10State.veilOpen === false && step10State.cands === 0, `${runLabel} step 10: Step 10 should start idle with no prompt`);
    assert(audit.ap.includes("Actions left 1"), `${runLabel} step 10: audit AP after angel ${audit.ap}`);
    const roomState = await cdp.evaluate(`({ roomHidden: document.getElementById("bRoom")?.hidden ?? null, roomAnchor: !!document.getElementById("locked-room-zone"), contestAnchor: !!document.getElementById("contest-hud") })`);
    assert(roomState.roomAnchor && roomState.contestAnchor, `${runLabel} step 10: locked-room/contest anchors missing`);
    assert(roomState.roomHidden === true, `${runLabel} step 10: #bRoom should stay hidden (no locked-room card in this preset)`);
    if (takeShots) await shot("04-step10-contests-and-locked-room");
    await waitBoardIdle(`${runLabel} step 10`);
    await sameTickDoubleClick("#bEnd", "End Turn (Step 10)");

    // ── Step 11: fear info, Continue ────────────────────────────────────────
    audit = await waitStepAudit(11, {
      condition: (value) => value.cands.length === 0 && !value.veilOpen && value.bEndDisabled === false,
      label: "after Step 10 End Turn",
    });
    assertStepAudit(11, audit, { runLabel, screenshots: takeShots });
    assert(audit.ap.includes("Actions left 3"), `${runLabel} step 11: AP after Step 10 End Turn ${audit.ap}`);
    assert(audit.scoreHud === "Bright 29 · Dark 3", `${runLabel} step 11: expected Bright 29 · Dark 3 entering Hell, got ${audit.scoreHud}`);
    assert(audit.veilOpen === false, `${runLabel} step 11: Step 10 summary should have auto-dismissed`);
    assert(audit.cards["fear:worst"] && audit.cards["fear:worst"].down === false, `${runLabel} step 11: fear:worst should be face up in the scene`);
    assert(audit.cards["ally:angel"]?.actor === "ally:angel", `${runLabel} step 11: recruited angel actor missing`);
    await sleep(350);
    const stillStep11 = await cdp.evaluate(`document.querySelector(".tutorial-step-pill")?.textContent.trim() ?? null`);
    assert(stillStep11 === "Step 11 of 14", `${runLabel} step 10: double End Turn was not absorbed (now ${stillStep11})`);
    console.log(`[${runLabel}] Step 10 End Turn double-click: absorbed (Hell scene once, fear face up, AP 3, score 29/3)`);
    if (takeShots) await shot("05-step11-fear");
    await waitBoardIdle(`${runLabel} step 11`);
    await domClick('[data-tutorial-action="continue"]', "Step 11 Continue");

    // ── Step 12: double-click Run ───────────────────────────────────────────
    audit = await waitStepAudit(12);
    assertStepAudit(12, audit, { runLabel, screenshots: takeShots });
    assert(audit.cards["fear:worst"] && audit.cards["fear:worst"].down === false, `${runLabel} step 12: fear should still be face up`);
    if (takeShots) await shot("06-step12-fear-run");
    await waitBoardIdle(`${runLabel} step 12`);
    await sameTickDoubleClick('[data-actor-id="ability:run"]', "Run");

    // ── Step 13: upgrade modal (both dialogs) ───────────────────────────────
    const step13Condition = (value) =>
      value.veilOpen &&
      value.dlg.title === "You grow stronger" &&
      value.dlg.upgradeModal &&
      value.dlg.focused &&
      value.dlg.optionIds.join(",") === "upgrade,ally,act" &&
      value.panel?.overVeil === true &&
      value.panel?.parent === "BODY" &&
      value.exitOverPoint?.hit === true;
    audit = await waitStepAudit(13, { condition: step13Condition, label: "You grow stronger dialog" });
    assertStepAudit(13, audit, { runLabel: `${runLabel} (upgrade offer)`, screenshots: takeShots });
    assert(audit.dlg.buttons.some((button) => button.text.startsWith("Upgrade an ability")), `${runLabel} step 13: "Upgrade an ability" option missing`);
    assert(audit.dlg.buttons.every((button) => button.text !== "Cancel" && button.text !== "Back"), `${runLabel} step 13: first upgrade offer should not be cancelable`);
    assert(audit.panel?.overVeil === true && audit.panel?.parent === "BODY", `${runLabel} step 13: coach panel not above the upgrade modal`);
    assert(audit.exitOverPoint?.hit === true, `${runLabel} step 13: Exit Tutorial covered over the upgrade modal by ${audit.exitOverPoint?.top}`);
    const runOnce = await cdp.evaluate(`({
      ap: document.getElementById("acts")?.textContent.trim() ?? null,
      runRest: document.querySelector('#stage .card[data-actor-id="ability:run"]')?.dataset.rest ?? null,
      runPlayable: document.querySelector('#stage .card[data-actor-id="ability:run"]')?.dataset.playable ?? null,
      scoreHud: document.getElementById("score-hud")?.textContent.trim() ?? null,
      dialogCount: document.querySelectorAll("#dlg").length,
      upgradeModals: document.querySelectorAll(".upgrade-modal").length,
    })`);
    assert(runOnce.ap.includes("Actions left 2"), `${runLabel} step 13: double Run should spend exactly 1 AP (${runOnce.ap})`);
    assert(runOnce.runRest === "2", `${runLabel} step 13: Run should rest 2 (got ${runOnce.runRest})`);
    assert(runOnce.scoreHud === "Bright 24 · Dark 7", `${runLabel} step 13: prompt-time score should be Bright 24 · Dark 7, got ${runOnce.scoreHud}`);
    assert(runOnce.upgradeModals === 1, `${runLabel} step 13: expected exactly one upgrade modal, got ${runOnce.upgradeModals}`);
    console.log(`[${runLabel}] Step 12 Run double-click: absorbed (AP 2, Run rest 2, score 24/7, one upgrade dialog)`);
    if (takeShots) await shot("07-step13-upgrade-offer");
    await domClick('#dlg [data-option-id="upgrade"]', "Upgrade an ability");
    await waitFor(`document.querySelector("#dlg h2")?.textContent.trim() === "Upgrade which ability?"`, "Upgrade which ability dialog");
    audit = await waitStepAudit(13, {
      condition: (value) =>
        value.veilOpen &&
        value.dlg.title === "Upgrade which ability?" &&
        value.dlg.upgradeModal &&
        value.dlg.focused &&
        value.dlg.optionIds.join(",") === "help,fight,embrace,challenge,run,collapse" &&
        value.panel?.overVeil === true &&
        value.exitOverPoint?.hit === true,
      label: "Upgrade which ability dialog",
    });
    assertStepAudit(13, audit, { runLabel: `${runLabel} (ability list)`, screenshots: takeShots });
    assert(audit.dlg.buttons.some((button) => button.text === "Back"), `${runLabel} step 13: Back option missing on the ability list`);
    assert(audit.dlg.buttons.find((button) => button.optionId === "embrace")?.text.includes("Make Peace"), `${runLabel} step 13: Embrace option should describe Make Peace`);
    assert(audit.panel?.overVeil === true, `${runLabel} step 13: coach panel should stay over the veil for the second dialog`);
    assert(audit.exitOverPoint?.hit === true, `${runLabel} step 13: Exit Tutorial covered over the ability list by ${audit.exitOverPoint?.top}`);
    console.log(`[${runLabel}] Step 13: .upgrade-modal + .tutorial-focus apply to BOTH dialogs; options [${audit.dlg.optionIds.join(", ")}] + Back; coach stays over veil and Exit hit-tests OK`);
    if (takeShots) await shot("08-step13-upgrade-abilities");
    await domClick('#dlg [data-option-id="embrace"]', "Embrace -> Make Peace");

    // ── Step 14: free play ──────────────────────────────────────────────────
    audit = await waitStepAudit(14, {
      label: "free play ready",
      condition: (value) =>
        !value.veilOpen &&
        value.bEndDisabled === false &&
        value.ap.includes("Actions left 3") &&
        value.scoreHud === "Bright 24 · Dark 11" &&
        value.cards["ally:mom"] && !value.cards["ally:mom"].down &&
        value.cards["bmem:7"] && !value.cards["bmem:7"].down &&
        value.cards["ability:embrace"]?.upgradedClass === true &&
        value.cards["ability:embrace"]?.playable === "true",
    });
    assertStepAudit(14, audit, { runLabel, screenshots: takeShots });
    assert(audit.backdrop?.isHiddenClass === true && audit.backdrop?.dataHidden === "true", `${runLabel} step 14: backdrop should be hidden`);
    assert(audit.focusCount === 0, `${runLabel} step 14: focus rings should be cleared`);
    assert(audit.veilOpen === false, `${runLabel} step 14: no dialog should be open`);
    assert(audit.cands.length === 0, `${runLabel} step 14: no picker should be open on entry`);
    assert(audit.bEndDisabled === false, `${runLabel} step 14: End Turn must be enabled for free play`);
    assert(audit.ap.includes("Actions left 3"), `${runLabel} step 14: AP ${audit.ap}`);
    assert(audit.cards["ability:embrace"]?.actor === "ability:embrace", `${runLabel} step 14: upgraded Embrace actor missing`);
    assert(audit.cards["ability:embrace"]?.playable === "true" && audit.cards["ability:embrace"]?.rest === "0", `${runLabel} step 14: upgraded Make Peace should be ready`);
    assert(audit.cards["ally:mom"] && !audit.cards["ally:mom"].down, `${runLabel} step 14: ally:mom should be face up in the final scene`);
    assert(audit.cards["bmem:7"] && !audit.cards["bmem:7"].down, `${runLabel} step 14: bmem:7 should be face up in the final scene`);
    assert(audit.cards["ally:mom"].cand === false && audit.cards["bmem:7"].cand === false, `${runLabel} step 14: scene cards should not be picker candidates`);
    console.log(`[${runLabel}] Step 14 free play: backdrop hidden (opacity ${audit.backdrop.opacity}), 0 focus rings, board ungated (End Turn enabled, AP 3, scene ally:mom + bmem:7, score 24/11, Make Peace ready)`);
    if (takeShots) await shot("09-step14-free-play");
    if (useMakePeace) {
      await domClick('[data-actor-id="ability:embrace"]', "upgraded Make Peace");
      await waitFor(
        `[...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).sort().join(",") === "ally:mom,bmem:7"`,
        "Make Peace candidates (ally:mom, bmem:7)",
      );
      await domClick('[data-card-id="bmem:7"]', "bmem:7 Make Peace pick");
      await waitFor(
        `!document.getElementById("bEnd").disabled && document.querySelectorAll("#stage .card.cand").length === 0 && document.getElementById("score-hud")?.textContent.trim() === "Bright 37 · Dark 11"`,
        "Make Peace resolved (score 37/11)",
      );
      const afterPeace = await cdp.evaluate(`({
        pill: document.querySelector(".tutorial-step-pill")?.textContent.trim() ?? null,
        ap: document.getElementById("acts")?.textContent.trim() ?? null,
        score: document.getElementById("score-hud")?.textContent.trim() ?? null,
        veilOpen: !document.getElementById("veil").hidden,
      })`);
      assert(afterPeace.pill === "Step 14 of 14", `${runLabel} step 14: Make Peace changed the step to ${afterPeace.pill}`);
      assert(afterPeace.ap.includes("Actions left 2"), `${runLabel} step 14: Make Peace should spend 1 AP (${afterPeace.ap})`);
      assert(afterPeace.score === "Bright 37 · Dark 11", `${runLabel} step 14: Make Peace score should be Bright 37 · Dark 11 (${afterPeace.score})`);
      console.log(`[${runLabel}] Step 14 Make Peace on bmem:7: AP 2, score 37/11, still Step 14 and still ungated`);
      if (takeShots) await shot("10-step14-after-make-peace");
    }
    await waitBoardIdle(`${runLabel} step 14`);
    await domClick("#bEnd", "End Turn (Step 14)");

    // ── Waking Score sheet ──────────────────────────────────────────────────
    await waitWaking();
    await sleep(160);
    const end = await cdp.evaluate(`(() => {
      const dlg = document.getElementById("dlg");
      const veil = document.getElementById("veil");
      return {
        title: dlg.querySelector("h2")?.textContent.trim() ?? null,
        paragraphs: Array.from(dlg.querySelectorAll(":scope > p")).map((p) => p.textContent.trim()),
        bonusLines: Array.from(dlg.querySelectorAll(":scope > ul > li")).map((li) => li.textContent.trim()),
        details: dlg.querySelector("details > summary")?.textContent.trim() ?? null,
        buttons: Array.from(dlg.querySelectorAll("button")).map((button) => ({ action: button.dataset.action ?? null, text: button.textContent.trim() })),
        stored: (() => { try { return localStorage.getItem("ld_tutorial_completed"); } catch (error) { return "storage-error:" + String(error); } })(),
        veilHidden: veil.hidden,
        leftovers: Array.from(document.querySelectorAll(
          ".tutorial-focus, .tutorial-coach-panel, .tutorial-coach-nudge, .tutorial-backdrop, .tutorial-active, " +
          ".tutorial-score-hud, .tutorial-zone-anchor, .tutorial-contest-anchor, .is-over-veil, .upgrade-modal, " +
          "#score-hud, #memory-zone, #locked-room-zone, #contest-hud, #ap-counter"
        )).map((el) => (el.id ? "#" + el.id : el.className)),
        stageClassName: document.getElementById("stage")?.className ?? null,
      };
    })()`);
    assert(end.title === "You wake at peace", `${runLabel}: ending title ${end.title}`);
    assert(end.veilHidden === false, `${runLabel}: waking sheet should be visible`);
    assert(end.paragraphs.includes("The visions have run out."), `${runLabel}: ending reason missing (${JSON.stringify(end.paragraphs)})`);
    assert(end.paragraphs.includes("Bright 53, dark 11."), `${runLabel}: ending score line should be "Bright 53, dark 11." (${JSON.stringify(end.paragraphs)})`);
    const expectedBonus = [
      "Allies and enemies: 4 allies, 1 enemies. Bright +5",
      "Memories: 2 bright memories, 1 dark memories. Bright +5",
      "Places: 2 bright places, 1 dark places. Bright +5",
    ];
    assert(JSON.stringify(end.bonusLines) === JSON.stringify(expectedBonus), `${runLabel}: contest lines mismatch: ${JSON.stringify(end.bonusLines)}`);
    assert(end.details === "What you carried back", `${runLabel}: standard memory breakdown missing (${end.details})`);
    const endButtons = end.buttons.map((button) => button.text);
    assert(endButtons.includes("Start Your First Real Dream"), `${runLabel}: missing primary "Start Your First Real Dream" CTA (${endButtons.join(", ")})`);
    assert(endButtons.includes("Replay Tutorial"), `${runLabel}: missing Replay Tutorial CTA`);
    assert(endButtons.includes("Main Menu"), `${runLabel}: missing Main Menu CTA`);
    assert(endButtons.includes("Read the dream journal"), `${runLabel}: missing journal CTA`);
    assert(end.buttons.find((button) => button.text === "Start Your First Real Dream")?.action === "start-real", `${runLabel}: primary CTA data-action should be start-real`);
    assert(end.buttons.find((button) => button.text === "Replay Tutorial")?.action === "replay-tutorial", `${runLabel}: Replay data-action should be replay-tutorial`);
    assert(end.buttons.find((button) => button.text === "Main Menu")?.action === "main-menu", `${runLabel}: Main Menu data-action should be main-menu`);
    assert(end.stored === "1", `${runLabel}: ld_tutorial_completed should be "1" on the waking sheet, got ${JSON.stringify(end.stored)}`);
    assert(end.leftovers.length === 0, `${runLabel}: tutorial artifacts left behind on the waking sheet: ${end.leftovers.join(", ")}`);
    assert(!end.stageClassName.includes("tutorial-active"), `${runLabel}: #stage still tutorial-active on the waking sheet`);
    console.log(`[${runLabel}] Waking sheet: "You wake at peace" — "The visions have run out." — Bright 53, dark 11; contest lines ${end.bonusLines.length}/3; CTAs start-real/replay-tutorial/main-menu/journal; ld_tutorial_completed="1"; 0 tutorial leftovers`);
    evidence.steps[`${runLabel}-waking`] = end;
    await shot(takeShots ? "11-waking-score-sheet" : `${runLabel}-waking-score-sheet`);
    return end;
  }

  // ── 1. Clean title → full tutorial run (Upgrade → Embrace → Make Peace) ────
  console.log("── Run A: clean title → full 14-step tutorial (Make Peace path) ──");
  await cdp.send("Page.navigate", { url: pageUrl });
  await waitFor(`document.readyState === "complete" && !!document.querySelector("#app h1")`, "first title screen", 15000);
  // A fresh temp profile is a clean localStorage; prove it before relying on it.
  const preStored = await cdp.evaluate(`localStorage.getItem("ld_tutorial_completed")`);
  assert(preStored === null, `Expected a clean localStorage, got ld_tutorial_completed=${JSON.stringify(preStored)}`);
  let title = await waitTitle({ label: "initial", completed: false });
  assert(title.tutorial.includes("First Time?"), `Initial title: Guided Tutorial button should contain the First Time? badge (${title.tutorial})`);
  console.log(`✓ Clean title: "New Dreamer" + top-level "Guided Tutorial" with .tut-badge "First Time?"; ld_tutorial_completed absent`);
  await shot("00-title-clean");

  await domClick('[data-action="tutorial"]', "Guided Tutorial");
  // Immediately after the click: board replaces setup (no rank screen appears).
  await waitFor(`document.getElementById("wrap").hidden === false && document.getElementById("app").hidden === true`, "tutorial board replaces title immediately");
  const noSetup = await cdp.evaluate(`({ setup: document.querySelectorAll(".setup-rank, [data-rank-index]").length, h2: document.querySelector("#app h2")?.textContent ?? null, rankTable: document.querySelectorAll("#app .rk").length, appHidden: document.getElementById("app").hidden })`);
  assert(noSetup.setup === 0 && noSetup.rankTable === 0 && noSetup.appHidden === true && noSetup.h2 === null, `Guided Tutorial should skip setup/ranking: ${JSON.stringify(noSetup)}`);
  console.log(`✓ Guided Tutorial → board immediately (no setup/ranking DOM); opening deal resolves into Step 1`);

  await runTutorialFlow({ runLabel: "A", takeShots: true, useMakePeace: true });

  // ── Main Menu → persistent top-level entry without badge ─────────────────
  await domClick('#dlg [data-action="main-menu"]', "Main Menu");
  title = await waitTitle({ label: "after Main Menu", completed: true });
  assert(title.start === "New Dreamer" && title.tutorial.includes("Guided Tutorial"), "Top-level buttons missing after completion");
  assert(title.badgeCount === 0 && title.badge === null, "First Time? badge should be gone after completion");
  console.log(`✓ Main Menu → Title: .tut-badge gone, "Guided Tutorial" still top-level next to "New Dreamer"; ld_tutorial_completed="1"; no tutorial leftovers`);
  evidence.steps["A-title-after-completion"] = title;
  await shot("12-title-after-completion");

  // ── 2. Replay from Title → deterministic fresh run + mid-prompt exit ─────
  console.log("── Run B: replay from Title, deterministic reset, Escape/outside-click resilience, mid-prompt Exit, standard New Dreamer ──");
  await domClick('[data-action="tutorial"]', "Guided Tutorial (replay)");
  let replayAudit = await waitStepAudit(1);
  assertStepAudit(1, replayAudit, { runLabel: "B", screenshots: true });
  assert(replayAudit.ap.includes("Actions left 3"), `Replay: AP should reset to 3 (${replayAudit.ap})`);
  assert(replayAudit.scoreHud === "Bright 0 · Dark 0", `Replay: score should reset to 0/0 (${replayAudit.scoreHud})`);
  assert(replayAudit.stored === "1", `Replay: completion flag should persist ("${replayAudit.stored}")`);
  for (const id of ["bmem:5", "enemy:roommate", "dmem:2"]) {
    assert(replayAudit.cards[id] && replayAudit.cards[id].down === false, `Replay: deterministic scene card ${id} should be face up`);
  }
  for (const id of ["ally:pet", "ally:angel", "ally:dad", "dmem:3", "fear:worst", "enemy:boss", "bmem:7", "ally:mom"]) {
    assert(replayAudit.cards[id] && replayAudit.cards[id].down === true, `Replay: ${id} should still be face-down (deterministic deal)`);
  }
  assert(replayAudit.cards["ability:embrace"]?.rest === "0" && replayAudit.cards["ability:embrace"]?.playable === "true", "Replay: Embrace should start ready");
  console.log(`✓ Replay from Title: fresh Step 1 — AP 3, score 0/0, same face-up deal (bmem:5, enemy:roommate, dmem:2), same face-down visions, all abilities reset`);
  await shot("13-replay-step1-fresh");

  // Mobile pass at Step 1 before leaving desktop layout.
  await setViewport(390, 844, true);
  await sleep(350);
  let mobileAudit = await waitStepAudit(1, { label: "mobile step 1", timeoutMs: 6000 });
  const mobile = await cdp.evaluate(`({
    innerWidth: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    panel: (() => { const el = document.querySelector(".tutorial-coach-panel"); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), dock: el.dataset.dock, horizontal: el.dataset.horizontal, flipped: el.classList.contains("is-flipped") }; })(),
    scoreHud: (() => { const el = document.getElementById("score-hud"); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
    memoryZone: (() => { const el = document.getElementById("memory-zone"); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })(),
  })`);
  const mobileProblems = [];
  if (mobile.scrollWidth > mobile.innerWidth) mobileProblems.push(`page horizontal overflow: scrollWidth ${mobile.scrollWidth} > ${mobile.innerWidth}`);
  if (!mobileAudit.backdrop || mobileAudit.backdrop.rect.w < 388) mobileProblems.push("backdrop does not cover the mobile viewport");
  for (const selector of STEP_SELECTORS[1]) {
    const entry = mobileAudit.perSelector.find((item) => item.selector === selector);
    if (!entry || entry.focusedVisible < 1) mobileProblems.push(`${selector} not visible on mobile`);
    else if (entry.infos.some((info) => !info.inViewport)) mobileProblems.push(`${selector} outside the mobile viewport`);
    else if (entry.infos.some((info) => info.overlapWithPanel > 0)) mobileProblems.push(`coach panel overlaps ${selector} on mobile by ${entry.infos.reduce((sum, info) => sum + info.overlapWithPanel, 0)}px²`);
  }
  if (!mobile.panel || mobile.panel.x < 0 || mobile.panel.x + mobile.panel.w > mobile.innerWidth + 1) mobileProblems.push(`coach panel outside the mobile viewport: ${JSON.stringify(mobile.panel)}`);
  if (mobileProblems.length > 0) {
    console.log(`⚠ MOBILE Step 1 findings: ${mobileProblems.join("; ")}`);
    evidence.notes.push(`Mobile step 1: ${mobileProblems.join("; ")}`);
  } else {
    console.log(`✓ Mobile 390×844 Step 1: no page overflow, both spotlights visible in viewport, coach ${mobile.panel.w}x${mobile.panel.h} docked ${mobile.panel.dock}/${mobile.panel.horizontal} without covering #score-hud or #memory-zone`);
  }
  evidence.steps["B-mobile-step1"] = { audit: mobileAudit, mobile, problems: mobileProblems };
  await shot("14-mobile-step1");
  await setViewport(1440, 1100, false);
  await sleep(350);
  await waitStepAudit(1, { label: "back to desktop step 1" });
  await waitBoardIdle("Run B step 1");
  await domClick('[data-tutorial-action="continue"]', "Step 1 Continue (Run B)");

  // Step 2 → Embrace picker → Escape / outside click must not cancel.
  await waitStepAudit(2);
  await waitBoardIdle("Run B step 2");
  await domClick('[data-actor-id="ability:embrace"]', "Embrace (Run B)");
  await waitFor(
    `[...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).sort().join(",") === "bmem:5,dmem:2,enemy:roommate"`,
    "Run B step 3 Embrace picker",
  );
  await waitStepAudit(3, { label: "Run B picker open" });
  const pickerBaseline = await cdp.evaluate(`({
    cands: [...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).sort(),
    bEndDisabled: document.getElementById("bEnd").disabled,
    pill: document.querySelector(".tutorial-step-pill")?.textContent.trim() ?? null,
    ap: document.getElementById("acts")?.textContent.trim() ?? null,
    score: document.getElementById("score-hud")?.textContent.trim() ?? null,
    focus: [...document.querySelectorAll(".tutorial-focus")].length,
    badges: document.querySelectorAll(".score-preview-badge").length,
  })`);
  assert(pickerBaseline.cands.join(",") === "bmem:5,dmem:2,enemy:roommate", `Run B: picker candidates ${pickerBaseline.cands.join(",")}`);
  assert(pickerBaseline.bEndDisabled === true, "Run B: End Turn should be disabled while the picker is open");
  assert(pickerBaseline.pill === "Step 3 of 14", `Run B: picker should be in Step 3 (${pickerBaseline.pill})`);
  assert(pickerBaseline.ap.includes("Actions left 3"), `Run B: Embrace cost should not be charged before the pick (${pickerBaseline.ap})`);
  assert(pickerBaseline.score === "Bright 0 · Dark 0", `Run B: score should still be 0/0 while picking (${pickerBaseline.score})`);
  assert(pickerBaseline.badges === 1 && pickerBaseline.focus >= 2, `Run B: allowed score preview badge/focus not rendered while picking (badges ${pickerBaseline.badges}, focus ${pickerBaseline.focus})`);

  // Escape: strict picker stays open, coach nudges.
  await pressEscape();
  await sleep(60);
  const afterEscape = await cdp.evaluate(`({
    cands: [...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).sort(),
    nudged: document.querySelector(".tutorial-coach-panel")?.classList.contains("tutorial-coach-nudge") ?? false,
    bEndDisabled: document.getElementById("bEnd").disabled,
    pill: document.querySelector(".tutorial-step-pill")?.textContent.trim() ?? null,
    focus: [...document.querySelectorAll(".tutorial-focus")].length,
    badges: document.querySelectorAll(".score-preview-badge").length,
    veilOpen: !document.getElementById("veil").hidden,
  })`);
  assert(afterEscape.cands.join(",") === "bmem:5,dmem:2,enemy:roommate", `Escape cancelled/changed the strict picker: ${afterEscape.cands.join(",")}`);
  assert(afterEscape.nudged, "Escape on the strict picker did not nudge the coach panel");
  assert(afterEscape.bEndDisabled === true && afterEscape.pill === "Step 3 of 14", "Escape changed the picker state");
  assert(afterEscape.focus >= 2 && afterEscape.badges === 1 && !afterEscape.veilOpen, "Escape removed the allowed preview badge/focus or opened a dialog");
  console.log(`✓ Escape with picker open: picker intact (3 candidates, #bEnd still disabled, Step 3, 1 allowed preview badge, 2+ focus rings), coach nudged`);
  await sleep(340);

  // Outside click on empty stage space: strict picker stays open, coach nudges.
  const outsidePoint = await cdp.evaluate(`(() => {
    const stage = document.getElementById("stage");
    const r = stage.getBoundingClientRect();
    const x0 = Math.max(r.left + 8, 0), x1 = Math.min(r.right - 8, innerWidth - 8);
    const y0 = Math.max(r.top + 8, 0), y1 = Math.min(r.bottom - 8, innerHeight - 8);
    for (let y = y0; y < y1; y += 14) {
      for (let x = x0; x < x1; x += 14) {
        const el = document.elementFromPoint(x, y);
        if (!el) continue;
        if (el.closest(".card") || el.closest("button") || el.closest(".tutorial-coach-panel") || el.closest("#dlg")) continue;
        if (el.closest("#stage")) return { x: Math.round(x), y: Math.round(y), target: el.tagName + "." + String(el.className || "").slice(0, 80) };
      }
    }
    return null;
  })()`);
  assert(outsidePoint, "Could not find empty stage space for the outside-click test");
  await mouseClick(outsidePoint.x, outsidePoint.y);
  await sleep(70);
  const afterOutside = await cdp.evaluate(`({
    cands: [...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).sort(),
    nudged: document.querySelector(".tutorial-coach-panel")?.classList.contains("tutorial-coach-nudge") ?? false,
    bEndDisabled: document.getElementById("bEnd").disabled,
    pill: document.querySelector(".tutorial-step-pill")?.textContent.trim() ?? null,
    focus: [...document.querySelectorAll(".tutorial-focus")].length,
    badges: document.querySelectorAll(".score-preview-badge").length,
    veilOpen: !document.getElementById("veil").hidden,
  })`);
  assert(afterOutside.cands.join(",") === "bmem:5,dmem:2,enemy:roommate", `Outside click cancelled/changed the strict picker: ${afterOutside.cands.join(",")}`);
  assert(afterOutside.nudged, `Outside click at (${outsidePoint.x},${outsidePoint.y}) on ${outsidePoint.target} did not nudge the coach panel`);
  assert(afterOutside.bEndDisabled === true && afterOutside.pill === "Step 3 of 14", "Outside click changed the picker state");
  assert(afterOutside.focus >= 2 && afterOutside.badges === 1 && !afterOutside.veilOpen, "Outside click removed the allowed badge/focus or opened a dialog");
  console.log(`✓ Outside click at (${outsidePoint.x},${outsidePoint.y}) on ${outsidePoint.target}: picker intact, coach nudged, nothing cancelled or mutated`);
  await sleep(360);

  // Exit Tutorial must be hit-testable and clickable above the picker/backdrop.
  const exitHit = await cdp.evaluate(`(() => {
    const button = document.querySelector(".tutorial-exit");
    if (!button) return { found: false };
    const r = button.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const top = document.elementFromPoint(x, y);
    const cs = getComputedStyle(button);
    return {
      found: true,
      x: Math.round(x), y: Math.round(y),
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      top: top ? top.tagName + "." + String(top.className || "").slice(0, 80) : null,
      hit: Boolean(top && (top === button || button.contains(top))),
      panelZ: getComputedStyle(document.querySelector(".tutorial-coach-panel")).zIndex,
      pointerEvents: cs.pointerEvents,
    };
  })()`);
  assert(exitHit.found, "Run B: Exit Tutorial button missing");
  assert(exitHit.pointerEvents !== "none", "Run B: Exit Tutorial has pointer-events none");
  assert(exitHit.hit, `Run B: Exit Tutorial is covered at its center by ${exitHit.top} (rect ${JSON.stringify(exitHit.rect)})`);
  console.log(`✓ Exit Tutorial over open picker: elementFromPoint(${exitHit.x},${exitHit.y}) = ${exitHit.top} (button hit, panel z=${exitHit.panelZ})`);
  evidence.steps["B-exit-hit"] = exitHit;
  await shot("15-picker-open-before-exit");
  await mouseClick(exitHit.x, exitHit.y);
  title = await waitTitle({ label: "after mid-prompt Exit", completed: true });
  assert(title.stored === "1", "Mid-prompt Exit must not clear ld_tutorial_completed");
  assert(title.badgeCount === 0, "Badge should stay gone after a completed run is replayed and exited");
  console.log(`✓ Real mouse click on Exit Tutorial mid-picker → Title clean: 0 tutorial-* artifacts, no #score-hud/#memory-zone/#locked-room-zone/#contest-hud/#ap-counter, veil hidden, #dlg empty, no .cand/.dim; ld_tutorial_completed="1"`);
  await shot("16-title-after-mid-prompt-exit");

  // ── Standard New Dreamer after the aborted tutorial: board must be ungated ─
  await domClick('[data-action="begin"]', "New Dreamer");
  await waitFor(`document.querySelector("#app h2")?.textContent.trim() === "Your bright memories"`, "standard bright ranking after tutorial exit");
  const rankLeftovers = await cdp.evaluate(`document.querySelectorAll(".tutorial-focus, .tutorial-coach-panel, .tutorial-backdrop, #score-hud, #memory-zone, #locked-room-zone, #contest-hud, #ap-counter, .tutorial-active").length`);
  assert(rankLeftovers === 0, `Standard ranking inherited ${rankLeftovers} tutorial artifact(s)`);
  const completeRanking = async (heading) => {
    await waitFor(`document.querySelector("#app h2")?.textContent.trim() === ${JSON.stringify(heading)}`, heading);
    for (let index = 0; index < 10; index++) {
      await cdp.evaluate(`document.querySelector('[data-rank-index="${index}"]').click()`);
    }
    assert(await cdp.evaluate(`document.querySelector('[data-action="done"]').disabled === false`), `${heading}: done should unlock after all ten weights are placed`);
    await cdp.evaluate(`document.querySelector('[data-action="done"]').click()`);
  };
  await completeRanking("Your bright memories");
  await completeRanking("Your dark memories");

  const standardIdleState = `(() => {
    const veil = document.getElementById("veil");
    const open = !veil.hidden;
    const cands = [...document.querySelectorAll("#stage .card.cand")];
    return {
      open,
      title: open ? (document.querySelector("#dlg h2")?.textContent.trim() ?? "") : "",
      cands: cands.map((el) => el.dataset.cardId),
      endDisabled: document.getElementById("bEnd").disabled,
      boardHidden: document.getElementById("wrap").hidden,
    };
  })()`;
  async function driveStandardUntilIdle(label, timeoutMs = 12000) {
    const started = Date.now();
    for (;;) {
      const state = await cdp.evaluate(standardIdleState);
      if (state.open) {
        if (state.title === "The dream, as you remember it") {
          await cdp.evaluate(`document.querySelector('#dlg [data-action="continue"]')?.click()`);
          await sleep(20);
          continue;
        }
        if (await cdp.evaluate(`!!Array.from(document.querySelectorAll("#dlg button")).find((b) => b.textContent.trim() === "Continue")`)) {
          await cdp.evaluate(`Array.from(document.querySelectorAll("#dlg button")).find((b) => b.textContent.trim() === "Continue").click()`);
          await sleep(20);
          continue;
        }
        throw new Error(`${label}: unexpected dialog "${state.title}"`);
      }
      if (state.cands.length > 0) {
        await cdp.evaluate(`(() => {
          const cards = [...document.querySelectorAll("#stage .card.cand")];
          const safe = cards.find((card) => card.querySelector(".tg")?.textContent !== "FEAR");
          (safe ?? cards[0])?.click();
        })()`);
        await sleep(20);
        continue;
      }
      if (!state.boardHidden && !state.endDisabled) return;
      if (Date.now() - started > timeoutMs) throw new Error(`${label}: timed out; last state ${JSON.stringify(state)}`);
      await sleep(30);
    }
  }
  await driveStandardUntilIdle("standard board after tutorial exit");
  const standardBoard = await cdp.evaluate(`({
    wrapHidden: document.getElementById("wrap").hidden,
    appHidden: document.getElementById("app").hidden,
    ap: document.getElementById("acts")?.textContent.trim() ?? null,
    tutorialArtifacts: document.querySelectorAll(".tutorial-focus, .tutorial-coach-panel, .tutorial-coach-nudge, .tutorial-backdrop, .tutorial-active, .tutorial-score-hud, .tutorial-zone-anchor, .tutorial-contest-anchor, .is-over-veil, #score-hud, #memory-zone, #locked-room-zone, #contest-hud, #ap-counter").length,
    cardCount: document.querySelectorAll("#stage .card").length,
  })`);
  assert(standardBoard.wrapHidden === false && standardBoard.appHidden === true, "Standard board did not open after ranking");
  assert(standardBoard.tutorialArtifacts === 0, `Standard board has ${standardBoard.tutorialArtifacts} tutorial artifact(s)`);
  assert(standardBoard.ap.includes("Actions left 3"), `Standard board AP should be 3 (${standardBoard.ap})`);
  const findPlayableSimple = () =>
    cdp.evaluate(`(() => {
      const ids = ["ability:fight", "ability:embrace"];
      return ids.find((id) => {
        const card = document.querySelector('#stage .card[data-card-id="' + id + '"]');
        return card && card.dataset.rest === "0" && card.dataset.playable === "true";
      }) ?? null;
    })()`);
  let playableSimple = await findPlayableSimple();
  if (!playableSimple) {
    // The seeded opening after the tutorial runs depends on the Math.random
    // state; if neither Fight nor Embrace is ready, End Turn once and retry.
    await cdp.evaluate(`document.getElementById("bEnd").click()`);
    await driveStandardUntilIdle("standard board End Turn after tutorial exit");
    const endTurnState = await cdp.evaluate(`({
      ap: document.getElementById("acts")?.textContent.trim() ?? null,
      tutorialArtifacts: document.querySelectorAll(".tutorial-focus, .tutorial-coach-panel, .tutorial-coach-nudge, .tutorial-backdrop, .tutorial-active, #score-hud, #memory-zone, #locked-room-zone, #contest-hud, #ap-counter").length,
    })`);
    assert(endTurnState.tutorialArtifacts === 0, "Standard board End Turn produced tutorial artifacts");
    assert(endTurnState.ap.includes("Actions left 3"), `Standard board End Turn should start the next round with 3 AP (${endTurnState.ap})`);
    console.log(`  standard board: no simple ability ready in round 1 → End Turn resolved normally (next round AP 3, no tutorial artifacts)`);
    playableSimple = await findPlayableSimple();
  }
  if (playableSimple) {
    await domClick(`[data-card-id="${playableSimple}"]`, `${playableSimple} on standard board`);
    await driveStandardUntilIdle(`${playableSimple} played on standard board`);
    const afterStandard = await cdp.evaluate(`({
      ap: document.getElementById("acts")?.textContent.trim() ?? null,
      tutorialArtifacts: document.querySelectorAll(".tutorial-focus, .tutorial-coach-panel, .tutorial-coach-nudge, .tutorial-backdrop, .tutorial-active, #score-hud, #memory-zone, #locked-room-zone, #contest-hud, #ap-counter").length,
    })`);
    assert(afterStandard.ap.includes("Actions left 2"), `Standard board action should spend 1 AP without tutorial gating (${afterStandard.ap})`);
    assert(afterStandard.tutorialArtifacts === 0, "Standard board action produced tutorial artifacts");
    console.log(`✓ New Dreamer after Exit → ranking → standard board (${standardBoard.cardCount} cards); ${playableSimple} played with a normal picker → AP 3→2, no coach/nudge/backdrop/anchors (fully ungated)`);
  } else {
    console.log(`✓ New Dreamer after Exit → ranking → standard board (${standardBoard.cardCount} cards); normal End Turn worked with no tutorial artifacts; no simple ability was ready in either opening round (board is ungated, no coach/nudge/backdrop/anchors)`);
  }
  evidence.steps["B-standard-board"] = { standardBoard, playableSimple };

  // ── 3. Reload → direct End Turn path → Replay Tutorial CTA ────────────────
  console.log("── Run C: reload (persisted completion) → direct End Turn path → Replay Tutorial CTA ──");
  await cdp.send("Page.navigate", { url: pageUrl });
  await waitFor(`document.readyState === "complete" && !!document.querySelector("#app h1")`, "title after reload", 15000);
  title = await waitTitle({ label: "after reload", completed: true });
  console.log(`✓ Reload: completion persisted — no .tut-badge, "Guided Tutorial" still top-level; clean Title`);
  await shot("17-title-reloaded-completed");
  await domClick('[data-action="tutorial"]', "Guided Tutorial (Run C)");
  await runTutorialFlow({ runLabel: "C", takeShots: false, useMakePeace: false });

  const replayCta = await cdp.evaluate(`(() => {
    const button = document.querySelector('#dlg [data-action="replay-tutorial"]');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert(replayCta, "Replay Tutorial CTA missing on the direct-path ending");
  let afterReplay = await waitStepAudit(1, { label: "after Replay Tutorial CTA" });
  assertStepAudit(1, afterReplay, { runLabel: "C-replay", screenshots: false });
  assert(afterReplay.ap.includes("Actions left 3") && afterReplay.scoreHud === "Bright 0 · Dark 0", `Replay Tutorial CTA did not reset state (AP ${afterReplay.ap}, score ${afterReplay.scoreHud})`);
  assert(afterReplay.cards["bmem:5"] && !afterReplay.cards["bmem:5"].down && afterReplay.cards["enemy:roommate"] && !afterReplay.cards["enemy:roommate"].down && afterReplay.cards["dmem:2"] && !afterReplay.cards["dmem:2"].down, "Replay Tutorial CTA did not deal the deterministic opening scene");
  assert(afterReplay.veilOpen === false && afterReplay.stored === "1", "Replay Tutorial CTA should open fresh board with no dialog and keep completion");
  console.log(`✓ Waking sheet "Replay Tutorial" CTA → fresh deterministic Step 1 (AP 3, score 0/0, bmem:5 + enemy:roommate + dmem:2 face up, same deal), completion flag kept`);
  evidence.steps["C-replay-from-cta"] = afterReplay;

  // Leave clean (also proves replay can be exited from Step 1).
  await waitBoardIdle("Run C replay step 1");
  await domClick('[data-tutorial-action="exit"]', "Exit Tutorial (after Replay CTA)");
  title = await waitTitle({ label: "after final Exit", completed: true });
  console.log(`✓ Exit from the replayed run → clean Title again (no tutorial leftovers, no badge, Guided Tutorial present)`);

  // ── 4. Mobile 390×844: Title → Guided Tutorial → Step 1 → Step 2 Embrace → Step 3 picker ──
  console.log("── Run M: mobile 390×844 — Title → Guided Tutorial → Step 1 → Step 2 Embrace → Step 3 picker ──");
  await setViewport(390, 844, true);
  await sleep(350);
  title = await waitTitle({ label: "mobile", completed: true });
  assert(title.tutorial.includes("Guided Tutorial"), "Mobile title: Guided Tutorial CTA missing");
  await domClick('[data-action="tutorial"]', "Guided Tutorial (mobile)");
  await waitFor(
    `document.getElementById("wrap").hidden === false && document.getElementById("app").hidden === true`,
    "mobile tutorial board replaces title",
  );

  async function assertMobileLayout(label, { expectCandidates = 0, expectBadges = 0 } = {}) {
    const layout = await mobileLayoutAudit();
    const problems = [];
    if (layout.viewport.scrollWidth > layout.viewport.w) {
      problems.push(`page horizontal overflow: scrollWidth ${layout.viewport.scrollWidth} > ${layout.viewport.w}`);
    }
    if (!layout.panel || !layout.panel.visible) {
      problems.push("coach panel not visible");
    } else if (layout.panel.x < 0 || layout.panel.x + layout.panel.w > layout.viewport.w + 1) {
      problems.push(`coach panel outside the mobile viewport: ${JSON.stringify(layout.panel)}`);
    }
    if (layout.candidates.length !== expectCandidates) {
      problems.push(`expected ${expectCandidates} candidate card(s), found ${layout.candidates.length}`);
    }
    if (layout.badges.length !== expectBadges) {
      problems.push(`expected ${expectBadges} preview badge(s), found ${layout.badges.length}`);
    }
    for (const card of layout.candidates) {
      if (!card.visible) problems.push(`candidate ${card.cardId} not visible (${JSON.stringify(card)})`);
      if (!card.inViewport) problems.push(`candidate ${card.cardId} outside the mobile viewport`);
      if (card.overlapPanel !== 0) problems.push(`coach panel overlaps candidate ${card.cardId} by ${card.overlapPanel}px²`);
      if (!card.centerHits) problems.push(`candidate ${card.cardId} is covered at its center by ${card.topAtCenter}`);
    }
    for (const badge of layout.badges) {
      if (!badge.visible) problems.push(`preview badge on ${badge.previewTarget} not visible`);
      if (!badge.inViewport) problems.push(`preview badge on ${badge.previewTarget} outside the mobile viewport`);
      if (badge.overlapPanel !== 0) problems.push(`coach panel overlaps preview badge on ${badge.previewTarget} by ${badge.overlapPanel}px²`);
      if (!badge.focused) problems.push(`preview badge on ${badge.previewTarget} is not spotlighted`);
    }
    if (label.includes("Step 3")) {
      const badgeIds = layout.badges.map((badge) => badge.previewTarget).sort();
      if (badgeIds.length !== 1 || badgeIds[0] !== "bmem:5") {
        problems.push(`expected only the bmem:5 preview badge, got ${JSON.stringify(badgeIds)}`);
      }
    }
    if (problems.length > 0) {
      throw new Error(`Mobile ${label}: ${problems.join("; ")} | layout ${JSON.stringify(layout)}`);
    }
    const panel = layout.panel;
    console.log(`✓ Mobile ${label}: 390×844, no page overflow; coach ${panel.w}x${panel.h} at (${panel.x},${panel.y}) ${panel.dock}/${panel.horizontal}${panel.flipped ? "/flipped" : ""} clean; ${layout.candidates.length} candidate(s) + ${layout.badges.length} badge(s) visible, in viewport, panel-overlap 0px²`);
    evidence.steps[`M-mobile-${label.replace(/\s+/g, "-").toLowerCase()}`] = layout;
    return layout;
  }

  let mobileStepAudit = await waitStepAudit(1, { label: "Run M mobile Step 1", timeoutMs: 9000 });
  assertStepAudit(1, mobileStepAudit, { runLabel: "M-mobile", screenshots: true });
  await assertMobileLayout("Step 1");
  await waitBoardIdle("Run M mobile step 1");
  await domClick('[data-tutorial-action="continue"]', "Step 1 Continue (mobile)");

  // On a 390×844 phone the ability bar (and its #ap-counter) sits below the
  // fold; a player scrolls down to it. Bring the active target into view before
  // applying the same focus/visibility/z-index audit used on desktop.
  await waitFor(
    `document.querySelector(".tutorial-step-pill")?.textContent.trim() === "Step 2 of 14"`,
    "Run M mobile Step 2 pill",
  );
  await cdp.evaluate(
    `document.querySelector('[data-actor-id="ability:embrace"]').scrollIntoView({ block: "center", inline: "center" })`,
  );
  await sleep(300);
  mobileStepAudit = await waitStepAudit(2, { label: "Run M mobile Step 2", timeoutMs: 9000 });
  assertStepAudit(2, mobileStepAudit, { runLabel: "M-mobile", screenshots: true });
  await assertMobileLayout("Step 2");
  await shot("18-mobile-step2-embrace");
  await waitBoardIdle("Run M mobile step 2");
  await domClick('[data-actor-id="ability:embrace"]', "Embrace (mobile)");
  await waitFor(
    `[...document.querySelectorAll("#stage .card.cand")].map((el) => el.dataset.cardId).sort().join(",") === "bmem:5,dmem:2,enemy:roommate"`,
    "Run M mobile Step 3 candidates",
  );
  // The Step 3 picker lives in the scene grid near the top of the phone table.
  await cdp.evaluate(`window.scrollTo(0, 0)`);
  await sleep(300);
  await waitFor(
    `(() => { const el = document.querySelector('#stage .card[data-card-id="bmem:5"]'); if (!el) return false; const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })()`,
    "Run M mobile Step 3 bmem:5 in viewport",
  );
  mobileStepAudit = await waitStepAudit(3, {
    label: "Run M mobile Step 3 picker",
    condition: (value) => value.cands.length === 3 && value.cands.includes("bmem:5"),
    timeoutMs: 9000,
  });
  assertStepAudit(3, mobileStepAudit, { runLabel: "M-mobile", screenshots: true });
  const mobileStep3 = await assertMobileLayout("Step 3 picker", { expectCandidates: 3, expectBadges: 1 });
  assert(
    mobileStep3.badges.map((badge) => badge.previewTarget).join(",") === "bmem:5",
    `Mobile Step 3: expected only the bmem:5 badge, got ${mobileStep3.badges.map((badge) => badge.previewTarget).join(",")}`,
  );
  assert(
    mobileStepAudit.cands.join(",") === "bmem:5,dmem:2,enemy:roommate",
    `Mobile Step 3: candidates ${mobileStepAudit.cands.join(",")}`,
  );
  assert(
    mobileStepAudit.cands.includes("bmem:5") && mobileStepAudit.cands.length === 3,
    `Mobile Step 3: picker should stay open with all 3 candidates (${mobileStepAudit.cands.join(",")})`,
  );
  await shot("19-mobile-step3-picker");
  // Leave the mobile run clean (real click on the always-available Exit).
  await domClick('[data-tutorial-action="exit"]', "Exit Tutorial (mobile Step 3)");
  title = await waitTitle({ label: "after mobile Run M Exit", completed: true });
  await setViewport(1440, 1100, false);
  await sleep(250);

  // ── Final global checks ──────────────────────────────────────────────────
  const external = cdp.requests.filter((url) => /^https?:\/\//i.test(url));
  assert(external.length === 0, `The page attempted external network requests: ${external.slice(0, 5).join(", ")}`);
  console.log(`✓ Zero external network requests (${cdp.requests.length} local file/data requests observed)`);
  const realFailed = cdp.failedRequests.filter((entry) => !/canceled/.test(entry));
  assert(cdp.errors.length === 0, `Browser console/page errors:\n${cdp.errors.join("\n")}`);
  assert(realFailed.length === 0, `Failed network requests:\n${realFailed.join("\n")}`);
  console.log(`✓ Zero console/page errors and zero failed requests`);

  evidence.screenshots = screenshots;
  evidence.errors = cdp.errors;
  evidence.failedRequests = cdp.failedRequests;
  evidence.requests = cdp.requests;
  evidence.mobile = {
    runBStep1: { audit: mobileAudit, state: mobile, problems: mobileProblems },
    runM: { finalStepAudit: mobileStepAudit, step3Layout: mobileStep3 },
  };
  writeFileSync(path.join(shotsDir, "steps.json"), JSON.stringify(evidence.steps, null, 2));
  writeFileSync(
    path.join(shotsDir, "report.json"),
    JSON.stringify(
      {
        generatedAt: evidence.generatedAt,
        builtFile: evidence.builtFile,
        screenshots: evidence.screenshots,
        errors: evidence.errors,
        failedRequests: evidence.failedRequests,
        requestCount: evidence.requests.length,
        mobile: evidence.mobile,
        mobileProblems: [...mobileProblems, ...evidence.notes],
        stepKeys: Object.keys(evidence.steps),
      },
      null,
      2,
    ),
  );
  console.log(`\nTutorial smoke passed. Evidence: ${path.join(shotsDir, "report.json")} | ${path.join(shotsDir, "steps.json")} | ${screenshots.length} screenshots`);
} catch (error) {
  console.error("Tutorial smoke failed:", error);
  process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {
    // Chrome may already have closed the socket.
  }
  chrome.kill();
  await sleep(150);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // A lingering Chrome process can keep a file open on Windows; leaving a temp profile is harmless.
  }
}
