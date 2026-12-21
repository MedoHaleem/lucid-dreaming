import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Visual and interaction audit for the built single-file game.
 *
 * It captures the Starry Night surfaces at 1440x1100 and checks the things a
 * screenshot alone cannot prove: text contrast, card overflow, semantic
 * button states, keyboard focus, hover elevation, ambient canvas output and
 * the grayscale + blur hierarchy pass.
 *
 * Env: VISUAL_HTML=<built index.html>, VISUAL_OUT_DIR=<screenshots + report
 *      folder, default docs/visual>, E2E_SEED=<shuffle seed>, CHROME_PATH.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const builtFile = process.env.VISUAL_HTML
  ? path.resolve(process.env.VISUAL_HTML)
  : path.join(root, "dist", "index.html");
const outDir = process.env.VISUAL_OUT_DIR
  ? path.resolve(process.env.VISUAL_OUT_DIR)
  : path.join(root, "docs", "visual");
const reportFile = path.join(outDir, "audit-report.json");
const chromeCandidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean);
const chromePath = chromeCandidates.find((candidate) => existsSync(candidate));

if (!chromePath) {
  console.error("No Chrome/Edge binary found. Set CHROME_PATH to run the visual audit.");
  process.exit(1);
}
if (!existsSync(builtFile)) {
  console.error("dist/index.html is missing. Run the production build first.");
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failures = [];
const checks = [];
function check(condition, message) {
  if (condition) {
    checks.push({ ok: true, message });
    console.log(`✓ ${message}`);
  } else {
    failures.push(message);
    checks.push({ ok: false, message });
    console.error(`✗ ${message}`);
  }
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
      }
      if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
        this.errors.push(message.params.entry.text);
      }
    };
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.nextId;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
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

  async screenshot(fileName, clip) {
    const params = { format: "png", fromSurface: true };
    if (clip) params.clip = { ...clip, scale: 1 };
    const { data } = await this.send("Page.captureScreenshot", params);
    writeFileSync(path.join(outDir, fileName), Buffer.from(data, "base64"));
    console.log(`  capture ${fileName}`);
  }
}

async function waitFor(cdp, expression, description, timeoutMs = 7000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await cdp.evaluate(expression)) return;
    await sleep(30);
  }
  throw new Error(`Timed out waiting for: ${description}`);
}

function contrastScript() {
  return `(() => {
    const parse = (value) => {
      const match = value.match(/rgba?\\(([^)]+)\\)/);
      if (!match) return null;
      const parts = match[1].split(/[,\\s/]+/).filter(Boolean).map(Number);
      return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
    };
    const composite = (fg, bg) => ({
      r: fg.r * fg.a + bg.r * (1 - fg.a),
      g: fg.g * fg.a + bg.g * (1 - fg.a),
      b: fg.b * fg.a + bg.b * (1 - fg.a),
      a: 1,
    });
    const luminance = (c) => {
      const channel = (v) => {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b);
    };
    const ratio = (a, b) => {
      const l1 = luminance(a), l2 = luminance(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    };
    const backdrop = { r: 13, g: 17, b: 44, a: 1 };
    const min = new Map();
    const consider = (key, el, inheritedBg) => {
      if (!el) return;
      const style = getComputedStyle(el);
      const fgRaw = parse(style.color);
      if (!fgRaw) return;
      const bgRaw = parse(inheritedBg ?? style.backgroundColor);
      if (!bgRaw) return;
      let bg = backdrop;
      if (bgRaw.a > 0) {
        // Stack semi-transparent wash layers over the worst-case deep stage base.
        bg = composite({ ...bgRaw, a: bgRaw.a }, backdrop);
      }
      const fg = fgRaw.a < 1 ? composite(fgRaw, bg) : fgRaw;
      const r = ratio(fg, bg);
      const prev = min.get(key);
      if (!prev || r < prev.ratio) {
        min.set(key, { ratio: Number(r.toFixed(2)), text: (el.textContent || '').trim().slice(0, 42), fg: style.color, bg: inheritedBg ?? style.backgroundColor });
      }
    };
    const cards = [...document.querySelectorAll('.card:not(.static):not(.down)')];
    for (const card of cards) {
      const bd = card.querySelector('.bd');
      if (!bd) continue;
      const bdStyle = getComputedStyle(bd);
      const cls = [...card.querySelector('.f').classList].find((c) => /^f[bdanf]$/.test(c)) || 'card';
      consider('board .nm ' + cls, bd.querySelector('.nm'), bdStyle.backgroundColor);
      consider('board .tx ' + cls, bd.querySelector('.tx'), bdStyle.backgroundColor);
      consider('board .val ' + cls, card.querySelector('.val'));
      consider('board .tg ' + cls, card.querySelector('.tg'));
    }
    for (const card of document.querySelectorAll('#dlg .card.static')) {
      const bd = card.querySelector('.bd');
      if (!bd) continue;
      const bdStyle = getComputedStyle(bd);
      const cls = [...card.querySelector('.f').classList].find((c) => /^f[bdanf]$/.test(c)) || 'card';
      consider('reading .nm ' + cls, bd.querySelector('.nm'), bdStyle.backgroundColor);
      consider('reading .tx ' + cls, bd.querySelector('.tx'), bdStyle.backgroundColor);
      consider('reading .val ' + cls, card.querySelector('.val'));
      consider('reading .tg ' + cls, card.querySelector('.tg'));
    }
    return [...min.entries()].map(([key, value]) => ({ key, ...value })).sort((a, b) => a.ratio - b.ratio);
  })()`;
}

const profile = mkdtempSync(path.join(tmpdir(), "lucid-dreaming-visual-"));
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
    "--force-device-scale-factor=1",
    // Headless Chrome on Windows defaults to (hover: none)/(pointer: none),
    // which would make the desktop hover checks test the phone CSS. Pin the
    // initial environment to a fine desktop pointer; the mobile pass below
    // turns touch emulation on explicitly and restores this afterwards.
    "--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4",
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
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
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
  await cdp.send("Page.navigate", { url: `${pathToFileURL(builtFile).href}?fast=1` });
  await waitFor(cdp, 'document.readyState === "complete" && !!document.querySelector("#app h1")', "setup screen");
  await cdp.evaluate(
    "Promise.all([document.fonts.load('700 40px Caveat'), document.fonts.load('700 40px \\\"Cinzel Decorative\\\"'), document.fonts.load('600 20px Cinzel'), document.fonts.load('700 20px Cinzel')]).then(() => true)",
  );
  await waitFor(cdp, "document.fonts.status === 'loaded'", "local fonts");
  await sleep(250);

  const fontStatus = await cdp.evaluate(`(() => ({
    caveatLoaded: document.fonts.check('700 40px Caveat'),
    cinzelLoaded: document.fonts.check('600 20px Cinzel'),
    cinzelDecorativeLoaded: document.fonts.check('700 40px "Cinzel Decorative"'),
    titleFamily: getComputedStyle(document.querySelector('#app h1')).fontFamily,
    georgiaItalic: getComputedStyle(document.querySelector('#app h1')).fontFamily,
    pagePaint: getComputedStyle(document.getElementById('page-paint')).backgroundImage.slice(0, 80),
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))()`);
  check(fontStatus.caveatLoaded, "bundled Caveat lettering is loaded locally");
  check(
    fontStatus.cinzelLoaded && fontStatus.cinzelDecorativeLoaded && /Cinzel Decorative/i.test(fontStatus.titleFamily),
    "self-hosted Cinzel 600/700 and Cinzel Decorative 700 carry the title (no Georgia fallback)",
  );
  check(fontStatus.scrollWidth <= fontStatus.innerWidth, "intro page has no horizontal overflow");

  await cdp.screenshot("01-intro.png");
  const introBox = await cdp.evaluate(`(() => {
    const r = document.querySelector('#app h1').getBoundingClientRect();
    return { top: Math.round(r.top), height: Math.round(r.height), fontSize: getComputedStyle(document.querySelector('#app h1')).fontSize };
  })()`);

  await cdp.evaluate('document.querySelector(\'[data-action="begin"]\').click()');
  await waitFor(cdp, 'document.querySelector("#app h2")?.textContent === "Your bright memories"', "bright ranking");
  for (let index = 0; index < 10; index++) {
    await cdp.evaluate(`document.querySelector('[data-rank-index="${index}"]').click()`);
    await sleep(12);
  }
  await sleep(180);
  await cdp.screenshot("02-memory-ranking.png");
  // Weight tiers 8–10 light up the numeral badge; they must not move the
  // badge, the name plate or the card. This expression is reused for the dark
  // memories screen so both rankings prove identical geometry.
  const rankGeometryExpression = `(() => {
    const cards = [...document.querySelectorAll('.rk')];
    const overflows = cards.filter((card) => {
      const body = card.querySelector('.rk-body');
      return body && (body.scrollHeight > body.clientHeight + 1 || card.scrollWidth > card.clientWidth + 1);
    }).length;
    const rects = cards.slice(0, 2).map((c) => { const r = c.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; });
    const geometries = cards.map((card) => {
      const r = card.getBoundingClientRect();
      const badge = card.querySelector('.v');
      const b = badge.getBoundingClientRect();
      const plate = card.querySelector('.rk-body').getBoundingClientRect();
      return {
        size: [Math.round(r.width), Math.round(r.height)],
        badge: [Math.round(b.left - r.left), Math.round(b.top - r.top), Math.round(b.width), Math.round(b.height)],
        // Name plates are bottom-aligned and grow upward with wrapped names,
        // so their height varies by copy; the anchored frame is the invariant.
        plate: [Math.round(plate.width), Math.round(plate.left - r.left), Math.round(r.bottom - plate.bottom)],
        tier: card.dataset.weightTier || '',
        badgePosition: getComputedStyle(badge).position,
        badgeShadow: getComputedStyle(badge).boxShadow,
      };
    });
    const same = (key) => geometries.every((g) => g[key].join() === geometries[0][key].join());
    const tiered = geometries.filter((g) => g.tier);
    const neutralShadow = geometries.find((g) => !g.tier)?.badgeShadow ?? '';
    return {
      count: cards.length,
      selected: cards.filter((c) => c.querySelector('.v').textContent.trim() !== '·').length,
      overflows,
      rects,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      geometry: {
        uniformSize: same('size'),
        alignedBadges: same('badge'),
        alignedPlates: same('plate'),
        tiered: tiered.length,
        tieredAnchored: tiered.every((g) => g.badgePosition === 'absolute'),
        tieredGlowing: tiered.every((g) => g.badgeShadow !== 'none' && g.badgeShadow !== neutralShadow),
      },
    };
  })()`;
  const ranking = await cdp.evaluate(rankGeometryExpression);
  check(ranking.count === 10 && ranking.selected === 10, "ten bright memories can be ranked");
  check(ranking.overflows === 0, "ranking cards contain their labels without overflow");
  check(ranking.scrollWidth <= ranking.innerWidth, "ranking page has no horizontal overflow");
  check(
    ranking.geometry.uniformSize && ranking.geometry.alignedBadges && ranking.geometry.alignedPlates,
    "bright weight tiers keep every card, badge and name plate in the same place",
  );
  check(
    ranking.geometry.tiered === 3 && ranking.geometry.tieredAnchored && ranking.geometry.tieredGlowing,
    "bright heavy/apex badges glow in place and stay absolutely anchored",
  );

  await cdp.evaluate('document.querySelector(\'[data-action="done"]\').click()');
  await waitFor(cdp, 'document.querySelector("#app h2")?.textContent === "Your dark memories"', "dark ranking");
  for (let index = 0; index < 10; index++) {
    await cdp.evaluate(`document.querySelector('[data-rank-index="${index}"]').click()`);
    await sleep(8);
  }
  await sleep(180);
  const darkRanking = await cdp.evaluate(rankGeometryExpression);
  check(
    darkRanking.count === 10 &&
      darkRanking.geometry.tiered === 3 &&
      darkRanking.geometry.uniformSize &&
      darkRanking.geometry.alignedBadges &&
      darkRanking.geometry.alignedPlates &&
      darkRanking.geometry.tieredAnchored &&
      darkRanking.geometry.tieredGlowing,
    "dark weight tiers keep every card, badge and name plate in the same place",
  );
  await cdp.evaluate('document.querySelector(\'[data-action="done"]\').click()');

  async function dialogState() {
    return cdp.evaluate(`(() => {
      const veil = document.getElementById("veil");
      const open = !veil.hidden;
      return {
        open,
        title: open ? (document.querySelector("#dlg h2")?.textContent ?? "") : "",
        buttons: open ? [...document.querySelectorAll("#dlg button:not(:disabled)")].map((b) => b.textContent.trim()) : [],
        over: open && !!document.querySelector('#dlg [data-action="again"]'),
        candidates: [...document.querySelectorAll(".card.cand")].map((el) => el.dataset.cardId),
        endDisabled: document.getElementById("bEnd").disabled,
        boardHidden: document.getElementById("wrap").hidden,
      };
    })()`);
  }

  let summaryCaptured = false;
  async function driveUntilIdle(label, timeoutMs = 12000) {
    const started = Date.now();
    for (;;) {
      const state = await dialogState();
      if (state.open) {
        if (state.over) throw new Error(`${label}: unexpected ending`);
        if (state.title === "The dream, as you remember it") {
          if (!summaryCaptured) {
            summaryCaptured = true;
            await sleep(180);
            const sumInfo = await cdp.evaluate(`(() => {
              const imgs = [...document.querySelectorAll('#dlg img.j-stamp')];
              return { total: imgs.length, loaded: imgs.filter((i) => i.complete && i.naturalWidth === 192).length };
            })()`);
            check(sumInfo.total > 0 && sumInfo.loaded === sumInfo.total, `Round summary displays loaded 192x192 marginalia stamps (${sumInfo.loaded}/${sumInfo.total})`);
            await cdp.screenshot("08b-round-summary.png");
          }
          await cdp.evaluate('document.querySelector(\'#dlg [data-action="continue"]\').click()');
          await sleep(15);
          continue;
        }
        if (state.buttons.includes("Continue")) {
          await cdp.evaluate('[...document.querySelectorAll("#dlg button")].find((b) => b.textContent.trim() === "Continue").click()');
          await sleep(15);
          continue;
        }
        throw new Error(`${label}: unexpected dialog "${state.title}" [${state.buttons.join(", ")}]`);
      }
      if (state.candidates.length > 0) {
        await cdp.evaluate(`(() => {
          const candidates = [...document.querySelectorAll(".card.cand")];
          const safe = candidates.find((card) => card.querySelector(".tg")?.textContent !== "FEAR");
          (safe ?? candidates[0])?.click();
        })()`);
        await sleep(15);
        continue;
      }
      if (!state.boardHidden && !state.endDisabled) {
        console.log(`  ${label}`);
        return;
      }
      if (Date.now() - started > timeoutMs) throw new Error(`${label}: timed out`);
      await sleep(25);
    }
  }

  await driveUntilIdle("first scene ready");
  await sleep(600);

  const boardMetrics = await cdp.evaluate(`(() => {
    const stage = document.getElementById('stage');
    const stageRect = stage.getBoundingClientRect();
    const cards = [...document.querySelectorAll('#stage .card')];
    const faceCards = cards.filter((card) => !card.classList.contains('down') && !card.dataset.actor);
    const abilities = cards.filter((card) => card.dataset.actor === 'ability');
    const overflow = [];
    for (const card of cards.filter((item) => !item.classList.contains('down') && !item.classList.contains('static'))) {
      const f = card.querySelector('.f'); const hd = card.querySelector('.hd'); const bd = card.querySelector('.bd');
      if (!f || !hd || !bd) continue;
      const fr = f.getBoundingClientRect(), hr = hd.getBoundingClientRect(), br = bd.getBoundingClientRect();
      if (bd.scrollHeight > bd.clientHeight + 1 || br.bottom > fr.bottom - 1 || hr.bottom > br.top + 1 || bd.scrollWidth > bd.clientWidth + 1) {
        overflow.push({ id: card.dataset.cardId, reason: 'geometry', fr: [fr.width, fr.height], hr: [hr.top, hr.bottom], br: [br.top, br.bottom, bd.scrollHeight, bd.clientHeight], text: bd.textContent.trim().slice(0, 80) });
      }
    }
    const textSizes = [...document.querySelectorAll('#stage .card:not(.static) .tx')].map((el) => parseFloat(getComputedStyle(el).fontSize));
    const nameSizes = [...document.querySelectorAll('#stage .card:not(.static) .nm')].map((el) => parseFloat(getComputedStyle(el).fontSize));
    const ready = abilities.filter((card) => card.dataset.playable === 'true' && card.dataset.rest === '0');
    const resting = abilities.filter((card) => card.dataset.rest !== '0');
    const invalid = abilities.filter((card) => card.dataset.rest === '0' && card.dataset.playable === 'false');
    const canvas = document.getElementById('flow-field');
    let canvasInk = 0, canvasAlphaSum = 0;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      if (ctx && canvas.width > 0) {
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 3; i < data.length; i += 4) { if (data[i] > 0) { canvasInk++; canvasAlphaSum += data[i]; } }
      }
    }
    const bgLayers = [...document.querySelectorAll('.bg-layer')].map((img) => ({ src: img.className, loaded: img.complete && img.naturalWidth > 0, w: img.naturalWidth, h: img.naturalHeight, opacity: getComputedStyle(img).opacity }));
    const halo = document.querySelector('.halo-memory');
    const cypress = document.querySelector('.cypress-right');
    const needle = document.getElementById('contest-needle');
    const needleTrack = needle?.closest('.contest-balance__track');
    const contestHit = document.getElementById('contest-scale-hit');
    const namedCards = cards.filter((card) => (card.style.getPropertyValue('view-transition-name') || '').startsWith('card-'));
    const classedCards = cards.filter((card) => card.style.getPropertyValue('view-transition-class') === 'dream-card');
    const sceneRots = cards
      .filter((card) => !card.dataset.actor && !card.classList.contains('down'))
      .map((card) => {
        const match = /rotate\\((-?\\d+(?:\\.\\d+)?)deg\\)/.exec(card.style.transform);
        return match ? Number(match[1]) : null;
      })
      .filter((value) => value !== null);
    return {
      stage: { w: Math.round(stageRect.width), h: Math.round(stageRect.height), atmo: stage.dataset.atmo, lean: stage.dataset.lean },
      cards: cards.length, faceCards: faceCards.length, abilities: abilities.length,
      ready: ready.map((c) => c.dataset.cardId), resting: resting.map((c) => c.dataset.cardId), invalid: invalid.map((c) => c.dataset.cardId),
      overflow,
      text: { min: Math.min(...textSizes), median: [...textSizes].sort((a,b)=>a-b)[Math.floor(textSizes.length/2)], max: Math.max(...textSizes), nameMedian: [...nameSizes].sort((a,b)=>a-b)[Math.floor(nameSizes.length/2)] },
      canvas: { w: canvas?.width ?? 0, h: canvas?.height ?? 0, ink: canvasInk, alphaSum: canvasAlphaSum },
      bgLayers,
      halo: halo ? { w: halo.offsetWidth, h: halo.offsetHeight, rings: halo.querySelectorAll('i').length } : null,
      cypress: cypress ? { w: cypress.getBoundingClientRect().width, h: cypress.getBoundingClientRect().height } : null,
      tabbable: cards.filter((card) => card.tabIndex === 0 && !card.classList.contains('down')).length,
      roleButtons: cards.filter((card) => card.getAttribute('role') === 'button').length,
      ariaMissing: cards.filter((card) => card.getAttribute('role') === 'button' && !card.getAttribute('aria-label')).length,
      documentScroll: [document.documentElement.scrollWidth, window.innerWidth],
      stageIsolation: getComputedStyle(stage).isolation,
      feel: {
        needle: needle && needleTrack
          ? {
              present: true,
              side: needle.dataset.side,
              leftPct: needleTrack.getBoundingClientRect().width > 0
                ? Math.round(((needle.getBoundingClientRect().left + needle.getBoundingClientRect().width / 2 - needleTrack.getBoundingClientRect().left) / needleTrack.getBoundingClientRect().width) * 1000) / 10
                : null,
              legend: needle.closest('.contest-balance')?.getAttribute('aria-label') ?? '',
            }
          : { present: false },
        contestHitHeight: contestHit ? Math.round(contestHit.getBoundingClientRect().height) : 0,
        namedCards: namedCards.length,
        classedCards: classedCards.length,
        astroRot: stage.style.getPropertyValue('--astro-rot'),
        location: stage.dataset.location ?? null,
        sceneRots,
      },
    };
  })()`);

  await cdp.screenshot("03-board-opening.png");
  check(boardMetrics.cards === 58 && boardMetrics.faceCards >= 3, `board renders ${boardMetrics.cards} cards with a populated scene`);
  check(boardMetrics.overflow.length === 0, `all face-up board cards contain their title and rules (${boardMetrics.overflow.length} clipped)`);
  if (boardMetrics.overflow.length) console.log(JSON.stringify(boardMetrics.overflow, null, 2));
  check(boardMetrics.bgLayers.every((layer) => layer.loaded), "all three score-reactive backdrops are painted and loaded");
  check(
    boardMetrics.feel.needle.present &&
      boardMetrics.feel.needle.side === "tie" &&
      boardMetrics.feel.needle.leftPct >= 48 &&
      boardMetrics.feel.needle.leftPct <= 52 &&
      /Bright 0, Dark 0/.test(boardMetrics.feel.needle.legend),
    `contest balance needle is present and centred on the opening tie (${boardMetrics.feel.needle.leftPct}%, ${boardMetrics.feel.needle.legend})`,
  );
  check(
    boardMetrics.feel.contestHitHeight >= 44,
    `contest scale touch wrapper is at least 44px tall (${boardMetrics.feel.contestHitHeight}px)`,
  );
  check(
    boardMetrics.feel.namedCards === 0 && boardMetrics.feel.classedCards === 0,
    `stationary board cards carry no permanent View Transition names (${boardMetrics.feel.namedCards} named)`,
  );
  check(
    boardMetrics.feel.astroRot === "30deg" && boardMetrics.feel.sceneRots.some((angle) => angle !== 0),
    `astro watermark starts a notch into its round orbit and tabletop cards rest at organic angles (${boardMetrics.feel.astroRot})`,
  );
  check(boardMetrics.canvas.w > 0 && boardMetrics.canvas.ink > 0, `flow-field canvas is drawing (${boardMetrics.canvas.ink} lit pixels)`);
  check(boardMetrics.halo?.rings === 4 && boardMetrics.cypress?.h > 100, "Memory pile halo and cypress framing are present");
  check(boardMetrics.ariaMissing === 0, "keyboard-focusable cards all have accessible names");
  check(boardMetrics.documentScroll[0] <= boardMetrics.documentScroll[1], "desktop board has no horizontal overflow");
  check(boardMetrics.ready.length > 0, `at least one ability advertises a ready interactive state (${boardMetrics.ready.join(", ")})`);

  const boardContrast = await cdp.evaluate(contrastScript());
  const lowBoard = boardContrast.filter((entry) => entry.ratio < 4.5);
  check(lowBoard.length === 0, `board text surfaces meet 4.5:1 contrast (lowest ${boardContrast[0]?.ratio}:1 on ${boardContrast[0]?.key})`);
  if (lowBoard.length) console.log(JSON.stringify(lowBoard, null, 2));
  const valContrast = boardContrast.filter((entry) => entry.key.includes(".val "));
  check(
    valContrast.length > 0 && valContrast.every((entry) => entry.ratio >= 4.5),
    `weight badges stay high contrast (lowest ${valContrast.sort((a, b) => a.ratio - b.ratio)[0]?.ratio}:1) for the grayscale pass`,
  );

  // Save the backdrop alone in each score mood so its "painted around a hole"
  // composition can be inspected without cards or HUD covering it.
  const stageClip = await cdp.evaluate(`(() => {
    const r = document.getElementById('stage').getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  })()`);
  await cdp.evaluate(`(() => {
    const selectors = ['#stage .card', '.zone', '.zl', '#strip', '#acts', '#bRoom', '#stage-ornaments', '#fx-layer', '#fx-particles', '#fear-particles', '#sky-particles', '#flow-field', '.pointer-aura'];
    for (const el of document.querySelectorAll(selectors.join(','))) el.style.visibility = 'hidden';
    for (const img of document.querySelectorAll('#stage-bg .bg-layer')) img.style.transition = 'none';
  })()`);
  for (const mode of ["neutral", "bright", "dark"]) {
    await cdp.evaluate(`(() => {
      const stage = document.getElementById('stage');
      stage.dataset.atmo = ${JSON.stringify(mode === "neutral" ? "none" : mode)};
      for (const img of document.querySelectorAll('#stage-bg .bg-layer')) {
        img.style.opacity = img.classList.contains('bg-${mode}') ? '1' : '0';
      }
    })()`);
    await sleep(140);
    await cdp.screenshot(`backdrop-${mode}.png`, stageClip);
  }
  await cdp.evaluate(`(() => {
    const selectors = ['#stage .card', '.zone', '.zl', '#strip', '#acts', '#bRoom', '#stage-ornaments', '#fx-layer', '#fx-particles', '#fear-particles', '#sky-particles', '#flow-field', '.pointer-aura'];
    for (const el of document.querySelectorAll(selectors.join(','))) el.style.visibility = '';
    const stage = document.getElementById('stage');
    stage.dataset.atmo = ${JSON.stringify(boardMetrics.stage.atmo)};
    stage.dataset.lean = ${JSON.stringify(boardMetrics.stage.lean)};
    for (const img of document.querySelectorAll('#stage-bg .bg-layer')) {
      img.style.transition = '';
      img.style.opacity = img.classList.contains('bg-neutral') ? '1' : '0';
    }
  })()`);
  await sleep(150);

  async function hoverCard(selector) {
    const rect = await cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: 'center', inline: 'center' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!rect) return null;
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: rect.x, y: rect.y });
    // Let the lift transition finish even when the particle layer is still warming up.
    await waitFor(
      cdp,
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        const value = getComputedStyle(el).translate;
        const y = parseFloat(value.split(/\\s+/)[1] ?? "0");
        return y <= -4.98;
      })()`,
      "ready ability hover lift",
      3000,
    ).catch(() => {});
    await sleep(120);
    return cdp.evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      const s = getComputedStyle(el);
      const glow = getComputedStyle(el, '::after');
      return {
        translate: s.translate,
        filter: s.filter,
        glowOpacity: glow.opacity,
        glowShadow: glow.boxShadow,
        pointerAura: getComputedStyle(document.querySelector('.pointer-aura')).opacity,
        pointing: document.getElementById('stage').classList.contains('is-pointing'),
        cursor: s.cursor,
      };
    })()`);
  }

  const readySelector = `.card[data-card-id="${boardMetrics.ready[0]}"]`;
  const hover = await hoverCard(readySelector);
  check(Boolean(hover) && hover.pointing, "pointer reaction is active over a ready ability");
  check(
    Boolean(hover) && parseFloat(hover.translate.split(/\s+/)[1] ?? "0") <= -4.8,
    `ready ability lifts on hover (${hover?.translate})`,
  );
  check(
    Boolean(hover) &&
      parseFloat(hover.glowOpacity) > 0.9 &&
      /247, 203, 126/.test(hover.glowShadow) &&
      hover.filter === "none",
    `ready ability fades in its pre-painted warm elevation shadow without flattening the 3D card (glow opacity ${hover?.glowOpacity})`,
  );
  await cdp.screenshot("04-ability-hover.png");
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 8, y: 8 });
  await sleep(900);
  const pointerExit = await cdp.evaluate(`(() => ({
    pointing: document.getElementById('stage').classList.contains('is-pointing'),
    auraOpacity: getComputedStyle(document.querySelector('.pointer-aura')).opacity,
  }))()`);
  check(!pointerExit.pointing && parseFloat(pointerExit.auraOpacity) < 0.1, `pointer glow eases back after exit (aura ${pointerExit.auraOpacity})`);

  const focus = await cdp.evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(readySelector)});
    if (!el) return null;
    el.focus({ focusVisible: true });
    const s = getComputedStyle(el);
    return { active: document.activeElement === el, matches: el.matches(':focus-visible'), outline: s.outline, offset: s.outlineOffset };
  })()`);
  check(Boolean(focus?.matches && parseFloat(focus.outline) >= 3), `ready cards show a strong keyboard focus outline (${focus?.outline})`);
  await cdp.screenshot("05-keyboard-focus.png");

  // Abilities a place has locked (the Grave) are greyed out on the card itself, so leave them out.
  const restingStyle = await cdp.evaluate(`(() => {
    const card = document.querySelector('.card[data-actor="ability"][data-rest]:not([data-rest="0"])') ||
      document.querySelector('.card[data-actor="ability"][data-playable="false"]:not([class*="actor-locked--"])');
    if (!card) return null;
    const s = getComputedStyle(card);
    const face = getComputedStyle(card.querySelector('.f'));
    const pill = card.querySelector('.actor-rest-pill');
    return {
      id: card.dataset.cardId,
      opacity: s.opacity,
      filter: s.filter,
      faceOpacity: face.opacity,
      faceFilter: face.filter,
      pillOpacity: pill ? getComputedStyle(pill).opacity : null,
      lift: card.dataset.lift,
      rest: card.dataset.rest,
      playable: card.dataset.playable,
    };
  })()`);
  if (restingStyle) {
    check(
      parseFloat(restingStyle.faceOpacity) < 0.8 || /saturate/.test(restingStyle.faceFilter),
      `resting or unavailable ability dims its faces, not its status pill (${restingStyle.id}, face opacity ${restingStyle.faceOpacity})`,
    );
    check(
      restingStyle.opacity === "1" && restingStyle.filter === "none",
      "3D card container stays unflattened (no opacity/filter on .card)",
    );
  } else {
    console.log("· no resting ability on the opening board; skipped resting state check");
  }

  const simpleAbility = await cdp.evaluate(`(() => {
    const ids = ["ability:fight", "ability:embrace"];
    return ids.find((id) => {
      const card = document.querySelector('.card[data-card-id="' + id + '"]');
      return card && card.dataset.rest === "0" && card.dataset.playable === "true";
    }) ?? null;
  })()`);

  let selectionMetrics = null;
  if (simpleAbility) {
    await cdp.evaluate(`document.querySelector('.card[data-card-id="${simpleAbility}"]').click()`);
    await waitFor(cdp, 'document.querySelectorAll(".card.cand").length > 0', "target candidates", 6000);
    await sleep(560);
    const selection = await cdp.evaluate(`(() => {
      const cands = [...document.querySelectorAll('.card.cand')];
      const dimmed = [...document.querySelectorAll('.card.dim')];
      const first = cands[0];
      const ring = first ? getComputedStyle(first, '::after') : null;
      return {
        candidates: cands.length,
        dimmed: dimmed.length,
        ringColor: ring?.borderColor,
        ringWidth: ring?.borderWidth,
        ringShadow: ring?.boxShadow,
        candLift: first ? getComputedStyle(first).translate : null,
        candLiftAttr: first?.dataset.lift,
        nonCandidateLift: dimmed[0]?.dataset.lift,
        nonCandidateOpacity: dimmed[0] ? getComputedStyle(dimmed[0].querySelector('.f')).opacity : null,
        nonCandidateCardOpacity: dimmed[0] ? getComputedStyle(dimmed[0]).opacity : null,
        stageText: document.getElementById('strip').textContent,
      };
    })()`);
    selectionMetrics = selection;
    check(selection.candidates > 0, `active target state presents ${selection.candidates} candidate(s)`);
    check(selection.ringColor === "rgb(255, 211, 106)", `candidate ring uses the single bright gold (${selection.ringColor})`);
    check(selection.candLiftAttr === "true" && selection.nonCandidateLift === "false", "candidates lift while non-candidates flatten");
    check(
      parseFloat(selection.nonCandidateOpacity) < 0.6 && selection.nonCandidateCardOpacity === "1",
      `non-candidates are noticeably dimmed on their faces without flattening the 3D card (face opacity ${selection.nonCandidateOpacity})`,
    );
    await cdp.screenshot("06-target-selection.png");
    await cdp.evaluate(`(() => {
      const candidates = [...document.querySelectorAll('.card.cand')];
      const safe = candidates.find((card) => card.querySelector('.tg')?.textContent !== 'FEAR');
      (safe ?? candidates[0])?.click();
    })()`);
    await driveUntilIdle("ability resolution settled");
    await sleep(250);
  } else {
    console.log("· no simple ability was ready on this seed; skipped target selection capture");
  }

  // Open a real zoomed card preview to check reading scale and contrast.
  // Skip cards without rules text, and face-up cards on a pile (locked room, banished): those open the pile's list.
  const previewId = await cdp.evaluate(`(() => {
    const piles = ['zLoc', 'zVis', 'zRoom', 'zBan', 'zMem'].map((id) => document.getElementById(id).getBoundingClientRect());
    const onPile = (el) => {
      const r = el.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      return piles.some((p) => x >= p.left && x <= p.right && y >= p.top && y <= p.bottom);
    };
    const card = [...document.querySelectorAll('#stage .card:not(.down):not([data-actor])')].find((el) => el.dataset.lift === 'true' && !el.classList.contains('spot') && el.querySelector('.tx')?.textContent.trim() && !onPile(el));
    if (!card) return null;
    card.click();
    return card.dataset.cardId;
  })()`);
  let readingMetrics = null;
  if (previewId) {
    await waitFor(cdp, '!document.getElementById("veil").hidden && !!document.querySelector("#dlg .card.static")', "card preview");
    await sleep(180);
    const reading = await cdp.evaluate(`(() => {
      const card = document.querySelector('#dlg .card.static');
      const tx = card.querySelector('.tx');
      const nm = card.querySelector('.nm');
      const f = card.querySelector('.f');
      const bd = card.querySelector('.bd');
      const fr = f.getBoundingClientRect(), br = bd.getBoundingClientRect();
      return {
        scale: card.dataset.scale,
        txSize: parseFloat(getComputedStyle(tx).fontSize),
        txWeight: getComputedStyle(tx).fontWeight,
        txFamily: getComputedStyle(tx).fontFamily,
        nmFamily: getComputedStyle(nm).fontFamily,
        nmStyle: getComputedStyle(nm).fontStyle,
        nmSize: parseFloat(getComputedStyle(nm).fontSize),
        textOverflow: bd.scrollHeight > bd.clientHeight + 1 || br.bottom > fr.bottom + 1,
        size: [Math.round(card.getBoundingClientRect().width), Math.round(card.getBoundingClientRect().height)],
      };
    })()`);
    readingMetrics = reading;
    check(reading.scale === "reading", "zoomed inspection card uses the reading scale");
    check(reading.txSize >= 14 && reading.txSize <= 16, `reading rules use 14–16px normal sans-serif (${reading.txSize}px, weight ${reading.txWeight})`);
    check(/Georgia/i.test(reading.nmFamily) && reading.nmStyle === "italic", "card names use italic Georgia");
    check(!reading.textOverflow, "zoomed card text fits its frame");
    await cdp.screenshot("07-card-preview.png");
    const readingContrast = await cdp.evaluate(contrastScript());
    const lowReading = readingContrast.filter((entry) => entry.key.startsWith("reading") && entry.ratio < 4.5);
    check(lowReading.length === 0, `zoomed card reading surfaces meet 4.5:1 contrast (lowest ${readingContrast.filter((e) => e.key.startsWith('reading'))[0]?.ratio}:1)`);
    if (lowReading.length) console.log(JSON.stringify(lowReading, null, 2));
    await cdp.evaluate('document.querySelector(\'#dlg [data-action="close"]\').click()');
    await waitFor(cdp, 'document.getElementById("veil").hidden === true', "preview to close");
  } else {
    check(false, "could not find a face-up card to preview");
  }

  // Advance to a second, busier round first so the Dream Journal capture shows
  // multiple scenes, separators, and bespoke marginalia stamps (and summary too).
  await cdp.evaluate('document.getElementById("bEnd").click()');
  await driveUntilIdle("second scene ready after end turn");
  await sleep(350);

  // Dream Journal: local Caveat script, warm paper, populated multi-scene stamps.
  await cdp.evaluate('document.getElementById("bJour").click()');
  await waitFor(cdp, '!document.getElementById("veil").hidden && document.querySelector("#dlg h2")?.textContent === "Dream journal"', "journal");
  await sleep(220);
  const journal = await cdp.evaluate(`(() => {
    const dlg = document.getElementById('dlg');
    const h2 = dlg.querySelector('h2');
    const s = getComputedStyle(dlg);
    const imgs = [...dlg.querySelectorAll('img.j-stamp')];
    return {
      fontFamily: s.fontFamily,
      headingFont: getComputedStyle(h2).fontFamily,
      headingText: h2.textContent,
      entries: dlg.querySelectorAll('li:not(.sep)').length,
      separators: dlg.querySelectorAll('li.sep').length,
      stampsTotal: imgs.length,
      stampsLoaded: imgs.filter((i) => i.complete && i.naturalWidth === 192).length,
      fontLoaded: document.fonts.check('700 40px Caveat'),
      scriptOnlyInPaper: getComputedStyle(document.getElementById('ctl')).fontFamily,
    };
  })()`);
  check(/Caveat/.test(journal.fontFamily) && journal.fontLoaded, "Dream Journal uses the bundled handwritten Caveat face");
  check(!/Caveat/i.test(journal.scriptOnlyInPaper), "Caveat is reserved for paper/journal surfaces, not HUD controls");
  check(journal.entries >= 3 && journal.stampsTotal === journal.entries && journal.stampsLoaded === journal.stampsTotal, `Dream Journal renders loaded 192x192 stamps for every entry (${journal.stampsLoaded}/${journal.stampsTotal} loaded, ${journal.entries} entries, ${journal.separators} sep)`);
  await cdp.screenshot("08-dream-journal.png");
  await cdp.evaluate('document.querySelector(\'#dlg [data-action="close"]\').click()');
  await waitFor(cdp, 'document.getElementById("veil").hidden === true', "journal to close");

  const roundTwo = await cdp.evaluate(`(() => {
    const abilities = [...document.querySelectorAll('.card[data-actor="ability"]')];
    const ready = abilities.filter((c) => c.dataset.playable === 'true' && c.dataset.rest === '0');
    const stage = document.getElementById('stage');
    const needle = document.getElementById('contest-needle');
    const needleTrack = needle?.closest('.contest-balance__track');
    // --sky-top is not inherited: it lives on the wash itself.
    const wash = stage.querySelector('.sky-wash');
    const skyTop = getComputedStyle(wash).getPropertyValue('--sky-top').trim();
    return {
      atmo: stage.dataset.atmo,
      lean: stage.dataset.lean,
      location: stage.dataset.location ?? null,
      astroRot: stage.style.getPropertyValue('--astro-rot'),
      skyTop,
      needle: needle && needleTrack
        ? {
            side: needle.dataset.side,
            leftPct: Math.round(((needle.getBoundingClientRect().left + needle.getBoundingClientRect().width / 2 - needleTrack.getBoundingClientRect().left) / Math.max(1, needleTrack.getBoundingClientRect().width)) * 1000) / 10,
            legend: needle.closest('.contest-balance')?.getAttribute('aria-label') ?? '',
          }
        : null,
      sceneCards: document.querySelectorAll('#stage .card:not(.down):not([data-actor])').length,
      ready: ready.map((c) => c.dataset.cardId),
      resting: abilities.filter((c) => c.dataset.rest !== '0').map((c) => c.dataset.cardId),
      endTurnBg: getComputedStyle(document.getElementById('bEnd')).backgroundColor,
      restingStyle: (() => {
        const card = abilities.find((c) => c.dataset.rest !== '0');
        if (!card) return null;
        const style = getComputedStyle(card);
        const face = getComputedStyle(card.querySelector('.f'));
        const pill = card.querySelector('.actor-rest-pill');
        return {
          id: card.dataset.cardId,
          opacity: style.opacity,
          filter: style.filter,
          faceOpacity: face.opacity,
          faceFilter: face.filter,
          pillOpacity: pill ? getComputedStyle(pill).opacity : null,
          lift: card.dataset.lift,
          transform: card.style.transform,
        };
      })(),
      goldCount: [...document.querySelectorAll('#stage *')].filter((el) => {
        const s = getComputedStyle(el);
        return [s.borderColor, s.backgroundColor, s.color].some((v) => v === 'rgb(255, 211, 106)');
      }).length,
    };
  })()`);
  console.log("  round two state:", JSON.stringify(roundTwo));
  await cdp.screenshot("09-board-round-two.png");
  // Which place round two brings depends on the seed, so put Hell on the stage by hand.
  const hellSkyTop = await cdp.evaluate(`(() => {
    const stage = document.getElementById('stage');
    const wash = stage.querySelector('.sky-wash');
    const { atmo, location } = stage.dataset;
    wash.style.transition = 'none';
    stage.dataset.atmo = 'hell';
    stage.dataset.location = 'hell';
    const skyTop = getComputedStyle(wash).getPropertyValue('--sky-top').trim();
    stage.dataset.atmo = atmo;
    if (location) stage.dataset.location = location;
    else delete stage.dataset.location;
    wash.style.transition = '';
    return skyTop;
  })()`);

  await cdp.evaluate(`(() => {
    const style = document.createElement('style');
    style.id = 'visual-audit-filter';
    style.textContent = '#stage, #ctl { filter: grayscale(1) blur(0.85px); }';
    document.head.appendChild(style);
  })()`);
  await sleep(200);
  await cdp.screenshot("10-grayscale-blur.png");
  const grayscale = await cdp.evaluate(`(() => {
    const ready = [...document.querySelectorAll('.card[data-actor="ability"]')].filter((c) => c.dataset.playable === 'true' && c.dataset.rest === '0');
    const primary = document.getElementById('bEnd');
    const ring = document.querySelector('.card.cand');
    return {
      filter: getComputedStyle(document.getElementById('stage')).filter,
      ready: ready.map((card) => {
        const f = getComputedStyle(card.querySelector('.f'));
        return { id: card.dataset.cardId, border: f.borderTopColor, shadow: f.boxShadow.slice(0, 90) };
      }),
      end: { color: getComputedStyle(primary).color, bg: getComputedStyle(primary).backgroundColor, bgImage: getComputedStyle(primary).backgroundImage },
    };
  })()`);
  console.log("  grayscale + blur state:", JSON.stringify(grayscale));
  await cdp.evaluate('document.getElementById("visual-audit-filter")?.remove()');
  check(roundTwo.ready.length > 0, "a second round still exposes at least one bright-gold ready ability after use/rest states");
  check(roundTwo.lean === "neutral" || roundTwo.lean === "bright" || roundTwo.lean === "dark", `score-reactive backdrop lean is ${roundTwo.lean} and atmosphere is ${roundTwo.atmo}`);
  check(
    roundTwo.astroRot === "60deg",
    `astrolabe watermark advances by +30° on the next round (${roundTwo.astroRot})`,
  );
  check(
    /#2a1026|rgb\(42,\s*16,\s*38\)/i.test(hellSkyTop),
    `Hell keys the upper-sky wash to crimson-plum (${hellSkyTop})`,
  );
  // The seed decides who leads. The sun (Bright) end is on the left, the crescent (Dark) end on the right.
  const [, needleBright, needleDark] = /Bright (\d+), Dark (\d+)/.exec(roundTwo.needle?.legend ?? "") ?? [];
  const needleLead = Math.sign(Number(needleBright) - Number(needleDark));
  const needleOffset = (roundTwo.needle?.leftPct ?? NaN) - 50;
  check(
    needleLead > 0
      ? roundTwo.needle.side === "bright" && needleOffset < 0 && /Bright leads/.test(roundTwo.needle.legend)
      : needleLead < 0
        ? roundTwo.needle.side === "dark" && needleOffset > 0 && /Dark leads/.test(roundTwo.needle.legend)
        : needleLead === 0 && roundTwo.needle.side === "tie" && Math.abs(needleOffset) <= 2,
    `balance needle follows the score (${roundTwo.needle?.leftPct}%, ${roundTwo.needle?.legend})`,
  );
  if (roundTwo.restingStyle) {
    check(
      parseFloat(roundTwo.restingStyle.faceOpacity) < 0.8 &&
        roundTwo.restingStyle.lift === "false" &&
        roundTwo.restingStyle.opacity === "1" &&
        roundTwo.restingStyle.filter === "none",
      `resting sideways ability dims its leaf faces while the card stays in 3D (${roundTwo.restingStyle.id}, face opacity ${roundTwo.restingStyle.faceOpacity})`,
    );
    if (roundTwo.restingStyle.pillOpacity !== null) {
      check(
        roundTwo.restingStyle.pillOpacity === "1",
        "the Rests / Wakes Next pill stays at full contrast above the dimmed face",
      );
    }
  }
  check(grayscale.ready.length > 0 && grayscale.ready.every((item) => item.border === "rgb(255, 211, 106)"), "in grayscale + blur, ready ability frames remain the brightest high-contrast border");
  check(
    /255, 211, 106/.test(grayscale.end.bgImage) || /255, 223, 139/.test(grayscale.end.bgImage),
    "in grayscale + blur, the primary End turn button still separates as a bright plane",
  );

  // Mobile width check and capture. Park the desktop pointer first: left where
  // it is, it would hover the score pills and hold their breakdown open.
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 4, y: 1090 });
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  // Let the desktop→phone card FLIP transitions settle before measuring bounds.
  await sleep(1000);
  const mobile = await cdp.evaluate(`(() => {
    const stage = document.getElementById('stage');
    const wrap = document.getElementById('wrap');
    const stageRect = stage.getBoundingClientRect();
    // Buried pile cards are display: none and measure as an empty box at 0,0.
    const cards = [...document.querySelectorAll('#stage .card')].filter((card) => card.getClientRects().length > 0);
    const outsideCards = cards.filter((card) => {
      const r = card.getBoundingClientRect();
      return r.left < stageRect.left - 1 || r.right > stageRect.right + 1;
    });
    const outside = outsideCards.length;
    const abilities = [...document.querySelectorAll('.card[data-actor="ability"]')];
    const rows = new Set(abilities.map((card) => Math.round(card.getBoundingClientRect().top))).size;
    const smallest = Math.min(...abilities.map((card) => parseFloat(getComputedStyle(card).fontSize)));
    return {
      page: [document.documentElement.scrollWidth, window.innerWidth],
      wrap: [wrap.clientWidth, wrap.scrollWidth],
      stage: Math.round(stageRect.width),
      layout: stage.dataset.layout,
      outside,
      cardCount: cards.length,
      abilityRows: rows,
      smallestAbilityPx: smallest,
      height: Math.round(stageRect.height),
      violations: outsideCards.map((card) => {
        const r = card.getBoundingClientRect();
        return {
          id: card.dataset.cardId,
          kind: card.dataset.kind || card.dataset.actor || 'pile',
          down: card.classList.contains('down'),
          left: Math.round(r.left - stageRect.left),
          right: Math.round(r.right - stageRect.left),
          transform: card.style.transform,
        };
      }),
      labels: [...document.querySelectorAll('#stage .zl')].map((label) => {
        const r = label.getBoundingClientRect();
        return {
          text: label.textContent,
          left: Math.round(r.left - stageRect.left),
          right: Math.round(r.right - stageRect.left),
          top: Math.round(r.top - stageRect.top),
          inlineLeft: label.style.left,
          inlineRight: label.style.right,
        };
      }),
      zones: Object.fromEntries(['zLoc', 'zVis', 'zRoom', 'zBan', 'zMem'].map((id) => {
        const z = document.getElementById(id);
        return [id, { left: z?.style.left, top: z?.style.top, width: z?.style.width, height: z?.style.height }];
      })),
    };
  })()`);
  console.log("  mobile state:", JSON.stringify(mobile, null, 2));
  check(
    mobile.page[0] <= mobile.page[1] && mobile.wrap[1] <= mobile.wrap[0] + 1,
    "mobile page and board have no horizontal overflow",
  );
  check(
    mobile.layout === "mobile" && mobile.stage <= 390,
    `mobile uses the dedicated phone layout (${mobile.stage}px stage, ${mobile.height}px tall)`,
  );
  check(
    mobile.outside === 0 && mobile.cardCount > 20,
    `every visible mobile card stays inside the stage bounds (${mobile.cardCount} cards, ${mobile.outside} outside)`,
  );
  check(
    mobile.abilityRows >= 2 && mobile.smallestAbilityPx >= 10,
    `abilities form a readable action grid (${mobile.abilityRows} rows, smallest base ${mobile.smallestAbilityPx}px)`,
  );
  await cdp.screenshot("11-mobile-board.png");
  // One screen: at real browser heights the whole turn is visible, nothing
  // scrolls, no two cards touch and nothing on the board prints under 12px.
  for (const [width, height] of [[390, 664], [360, 560], [390, 844]]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await sleep(900);
    const fit = await cdp.evaluate(`(() => {
      const root = document.documentElement;
      const box = (el) => el.getBoundingClientRect();
      const stage = box(document.getElementById('stage'));
      const live = [...document.querySelectorAll('#stage .card:not(.down):not(.is-pile)')]
        .filter((card) => card.getClientRects().length > 0);
      const rects = live.map(box);
      const outside = rects.filter((r) =>
        r.left < stage.left - 2 || r.right > stage.right + 2 || r.top < 0 || r.bottom > innerHeight).length;
      let overlaps = 0;
      rects.forEach((a, i) => rects.slice(0, i).forEach((b) => {
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4) overlaps += 1;
      }));
      const end = box(document.getElementById('bEnd'));
      const small = live.flatMap((card) => [...card.querySelectorAll('.nm, .tx, .tg')])
        .filter((el) => el.getClientRects().length > 0 && parseFloat(getComputedStyle(el).fontSize) < 12).length;
      return {
        page: [root.scrollWidth, root.scrollHeight],
        cards: live.length,
        outside,
        overlaps,
        small,
        end: end.height > 0 && end.bottom <= innerHeight && end.right <= innerWidth,
      };
    })()`);
    check(
      fit.page[0] <= width && fit.page[1] <= height && fit.cards >= 8 &&
        fit.outside === 0 && fit.overlaps === 0 && fit.small === 0 && fit.end,
      `the whole turn fits one ${width}×${height} screen (${JSON.stringify(fit)})`,
    );
    if (height === 664) await cdp.screenshot("12-mobile-short-screen.png");
  }

  // Touch contract: first tap floats an inspection dock; outside tap dismisses
  // it without touching the Dream state.
  const touchArm = await cdp.evaluate(`(() => {
    const card = [...document.querySelectorAll('.card[data-actor="ability"]')]
      .find((c) => c.dataset.playable === 'true' && c.dataset.rest === '0');
    if (!card) return null;
    const id = card.dataset.cardId;
    const fire = (target, type) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: 'touch', pointerId: 7 }));
    fire(card, 'pointerdown');
    card.click();
    const armed = card.classList.contains('is-touch-armed');
    const inspected = card.classList.contains('is-inspected');
    const lift = getComputedStyle(card).translate;
    const peek = document.getElementById('touch-peek');
    const peekText = peek?.textContent ?? '';
    const commit = peek?.querySelector('[data-sheet="commit"]')?.textContent ?? null;
    return { id, armed, inspected, lift, peekText, commit };
  })()`);
  await cdp.evaluate(
    "document.querySelector('.card.is-touch-armed')?.scrollIntoView({ block: 'center', inline: 'center' })",
  );
  await sleep(260);
  await cdp.screenshot("13-mobile-touch-inspect.png");
  const touchDismissed = await cdp.evaluate(`(() => {
    const stage = document.getElementById('stage');
    stage.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 7 }));
    return {
      armed: document.querySelectorAll('.card.is-touch-armed').length,
      peek: Boolean(document.getElementById('touch-peek')),
    };
  })()`);
  check(
    Boolean(
      touchArm?.armed &&
        touchArm.inspected &&
        touchArm.peekText.includes("Tap again to play") &&
        touchArm.commit === "Play" &&
        /Flick up/.test(touchArm.peekText),
    ),
    `first touch on a ready ability lifts it and floats its full text (${touchArm?.id ?? "none"})`,
  );
  check(
    touchDismissed.armed === 0 && !touchDismissed.peek,
    "tapping outside an inspected card dismisses it without playing",
  );

  // Pinned end-turn preview, scary-fear warning hooks and the 1×/2× speed HUD.
  await cdp.evaluate("window.scrollTo(0, 0)");
  await sleep(140);
  const previewOpen = await cdp.evaluate(`(() => {
    const btn = document.getElementById('bPreview');
    if (!btn) return null;
    btn.click();
    // Some scenes hold no threat: then the preview says so and shows only the location's fate.
    const nothingActs = [...document.querySelectorAll('[aria-live]')]
      .some((region) => region.textContent.includes('No dark cards will act.'));
    return {
      open: btn.getAttribute('aria-pressed') === 'true' && (
        document.querySelectorAll('.preview-exec-badge, .tactical-intent-legend, #tactical-overlay-svg').length > 0 ||
        (nothingActs && Boolean(document.querySelector('.preview-location-pill')))
      ),
      label: btn.textContent,
    };
  })()`);
  await sleep(180);
  await cdp.screenshot("14-mobile-pinned-preview.png");
  const previewClosed = await cdp.evaluate(`(() => {
    const btn = document.getElementById('bPreview');
    btn.click();
    return {
      closed: btn.getAttribute('aria-pressed') === 'false' &&
      document.querySelectorAll('.preview-exec-badge, .tactical-intent-legend, #tactical-overlay-svg').length === 0,
    };
  })()`);
  // Compatibility with the report metrics key used below.
  const previewToggle = { open: previewOpen?.open, closed: previewClosed.closed };
  check(Boolean(previewOpen?.open), "Preview scene end pins threat badges / intent legend without hover or long-press");
  check(Boolean(previewClosed.closed), "the pinned preview closes cleanly on a second press");

  // Mobile journal stamp check (56×56px under @media max-width, zero horizontal overflow).
  await cdp.evaluate('document.getElementById("bJour").click()');
  await waitFor(cdp, '!document.getElementById("veil").hidden && document.querySelector("#dlg h2")?.textContent === "Dream journal"', "mobile journal");
  await sleep(160);
  const mobileJournal = await cdp.evaluate(`(() => {
    const dlg = document.getElementById('dlg');
    const stamps = [...dlg.querySelectorAll('img.j-stamp')].map((img) => {
      const r = img.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), ok: img.complete && img.naturalWidth === 192 };
    });
    return {
      overflow: dlg.scrollWidth > dlg.clientWidth + 1,
      stamps,
    };
  })()`);
  check(
    !mobileJournal.overflow && mobileJournal.stamps.length > 0 && mobileJournal.stamps.every((s) => s.w === 56 && s.h === 56 && s.ok),
    `mobile Dream Journal renders 56×56px stamps without horizontal overflow (${mobileJournal.stamps.length} stamps)`,
  );
  await cdp.evaluate('document.querySelector(\'#dlg [data-action="close"]\').click()');
  await waitFor(cdp, 'document.getElementById("veil").hidden === true', "mobile journal to close");

  const speedToggle = await cdp.evaluate(`(() => {
    const btn = document.getElementById('bSpeed');
    if (!btn) return null;
    const before = { label: btn.textContent, pressed: btn.getAttribute('aria-pressed'), pace: document.documentElement.dataset.pace };
    btn.click();
    const fast = { label: btn.textContent, pressed: btn.getAttribute('aria-pressed'), pace: document.documentElement.dataset.pace };
    btn.click();
    const back = { label: btn.textContent, pressed: btn.getAttribute('aria-pressed'), pace: document.documentElement.dataset.pace };
    return { before, fast, back };
  })()`);
  check(
    Boolean(speedToggle?.fast.label.includes("2×") && speedToggle.fast.pressed === "true" && speedToggle.fast.pace === "2"),
    "Speed HUD toggles to 2× (presentation only) and back",
  );
  check(
    Boolean(speedToggle?.back.label.includes("1×") && speedToggle.back.pressed === "false" && speedToggle.back.pace === "1"),
    "Speed HUD restores 1× after a second press",
  );

  // Upward touch drag (>40px) is the second commit path for an inspected card.
  const flickCommit = await cdp.evaluate(`(async () => {
    const card = [...document.querySelectorAll('.card[data-actor="ability"]')]
      .find((c) => c.dataset.playable === 'true' && c.dataset.rest === '0');
    if (!card) return null;
    const fire = (target, type, x, y) => target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerType: 'touch', pointerId: 11, clientX: x, clientY: y,
    }));
    const r = card.getBoundingClientRect();
    const x = r.left + r.width / 2;
    const startY = r.top + r.height * 0.65;
    fire(card, 'pointerdown', x, startY);
    card.click();
    const armedBefore = card.classList.contains('is-inspected') && Boolean(document.getElementById('touch-peek'));
    fire(card, 'pointerdown', x, startY);
    fire(card, 'pointermove', x, startY - 39);
    const armedAt39 = document.querySelectorAll('.card.is-touch-armed').length;
    fire(card, 'pointermove', x, startY - 48);
    fire(card, 'pointerup', x, startY - 48);
    await new Promise((resolve) => setTimeout(resolve, 90));
    return {
      armedBefore,
      armedAt39,
      armedAfter: document.querySelectorAll('.card.is-touch-armed').length,
      peekAfter: Boolean(document.getElementById('touch-peek')),
      committed: document.getElementById('bEnd').disabled === true,
    };
  })()`);
  check(
    Boolean(
      flickCommit?.armedBefore &&
        flickCommit.armedAt39 === 1 &&
        flickCommit.armedAfter === 0 &&
        !flickCommit.peekAfter &&
        flickCommit.committed,
    ),
    "a 39px lift stays armed; flicking the inspected card up 48px commits and clears the dock",
  );
  await sleep(1200);

  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
  await sleep(120);
  check(cdp.errors.length === 0, `browser console is clean (${cdp.errors.length} errors)`);
  if (cdp.errors.length) console.log(cdp.errors.join("\n"));

  const report = {
    generatedAt: new Date().toISOString(),
    seed,
    viewport: { desktop: [1440, 1100], mobile: [390, 844] },
    checks,
    failures,
    metrics: { fontStatus, introBox, ranking, darkRanking, board: boardMetrics, boardContrast, hover, pointerExit, focus, restingStyle, selection: selectionMetrics, reading: readingMetrics, journal, roundTwo, grayscale, mobile, touchArm, flickCommit, previewToggle, speedToggle },
  };
  writeFileSync(reportFile, JSON.stringify(report, null, 2));
  console.log(`\nAudit report written to ${path.relative(root, reportFile)}`);

  if (failures.length > 0) {
    console.error(`\n${failures.length} visual audit check(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log("Visual audit passed.");
  }
} catch (error) {
  console.error("Visual audit failed:", error);
  process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {
    // Chrome may already have closed the socket.
  }
  chrome.kill();
  await sleep(180);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // A lingering Chrome process can keep a file open on Windows; leaving a temp profile is harmless.
  }
}
