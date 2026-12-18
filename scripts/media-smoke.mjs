import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/**
 * Proves that the standalone single-file HTML really carries all embedded art,
 * living card WebMs, parallax WebPs, and phase-locked Lyria 4 stems offline:
 * - opens the extracted release or release/Lucid-Dreaming.html directly via file://
 *   with ALL http://* and https://* network requests blocked
 * - loads the ranking art (10 embedded WebP memory illustrations)
 * - unlocks audio with a real trusted click
 * - waits for all 4 phase-locked Lyria 4 stems to decode and start together
 * - verifies board illustrations, parallax sanctuary, and embedded data:video/webm loops
 *
 * Usage: MEDIA_HTML=release/Lucid-Dreaming.html node scripts/media-smoke.mjs
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mediaHtml = path.resolve(process.env.MEDIA_HTML ?? path.join(root, "dist", "index.html"));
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
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const failures = [];
function check(ok, message) {
  if (ok) console.log(`✓ ${message}`);
  else {
    failures.push(message);
    console.error(`✗ ${message}`);
  }
}

if (!chromePath) {
  console.error("No Chrome/Edge binary found. Set CHROME_PATH to run the media smoke test.");
  process.exit(1);
}
if (!existsSync(mediaHtml)) {
  console.error(`Missing media test HTML: ${mediaHtml}`);
  process.exit(1);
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
      // Chrome may still be starting.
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
        this.errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
      }
      if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
        this.errors.push(message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" "));
      }
      if (message.method === "Log.entryAdded" && message.params.entry.level === "error") {
        this.errors.push(message.params.entry.text);
      }
      if (message.method === "Network.requestWillBeSent") {
        const reqUrl = message.params.request.url;
        this.requests.push(reqUrl);
        if (/^https?:\/\//i.test(reqUrl)) {
          this.errors.push(`External HTTP request attempted: ${reqUrl}`);
        }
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
    const result = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
  }
}

async function waitFor(cdp, expression, description, timeoutMs = 8000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await cdp.evaluate(expression)) return;
    await sleep(40);
  }
  throw new Error(`Timed out waiting for: ${description}`);
}

const profile = mkdtempSync(path.join(tmpdir(), "lucid-media-smoke-"));
const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    "--disable-gpu",
    "--disable-extensions",
    "--no-first-run",
    "--no-default-browser-check",
    "--remote-debugging-port=0",
    "--autoplay-policy=no-user-gesture-required",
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
  await cdp.send("Network.setBlockedURLs", { urls: ["http://*", "https://*"] });
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });

  // Instrument Web Audio before any module executes, without changing game code.
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      const dbg = (window.__mediaDebug = { contexts: 0, decoded: [], started: [], errors: [] });
      const Original = window.AudioContext || window.webkitAudioContext;
      if (!Original) return;
      class InstrumentedAudioContext extends Original {
        constructor(...args) {
          super(...args);
          dbg.contexts++;
        }
        decodeAudioData(...args) {
          return super.decodeAudioData(...args).then((buffer) => {
            dbg.decoded.push({ duration: +buffer.duration.toFixed(2), channels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
            return buffer;
          }).catch((error) => {
            dbg.errors.push(String(error));
            throw error;
          });
        }
        createBufferSource() {
          const source = super.createBufferSource();
          const originalStart = source.start.bind(source);
          source.start = (...args) => {
            dbg.started.push({
              duration: source.buffer ? +source.buffer.duration.toFixed(2) : null,
              when: typeof args[0] === "number" ? args[0] : 0,
              loop: source.loop,
              loopStart: source.loopStart,
              loopEnd: source.loopEnd,
            });
            return originalStart(...args);
          };
          return source;
        }
      }
      window.AudioContext = InstrumentedAudioContext;
      if (window.webkitAudioContext) window.webkitAudioContext = InstrumentedAudioContext;
    })();`,
  });
  // Do not use ?fast=1 here: fast mode intentionally makes DreamAudio silent.
  await cdp.send("Page.navigate", { url: pathToFileURL(mediaHtml).href });
  await waitFor(cdp, 'document.readyState === "complete" && !!document.querySelector("#app h1")', "setup screen");

  // Trusted click on "Begin a new dream" -> pointerdown unlocks Web Audio.
  const beginPoint = await cdp.evaluate(`(() => {
    const r = document.querySelector('[data-action="begin"]').getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: beginPoint.x, y: beginPoint.y });
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: beginPoint.x, y: beginPoint.y, button: "left", clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: beginPoint.x, y: beginPoint.y, button: "left", clickCount: 1 });
  await waitFor(cdp, 'document.querySelector("#app h2")?.textContent === "Your bright memories"', "bright ranking screen");

  // 1. Ranking illustrations: all 10 images decoded from embedded WebP data URLs.
  await waitFor(
    cdp,
    `(() => { const imgs = [...document.querySelectorAll('.rk-art')]; return imgs.length === 10 && imgs.every((i) => i.complete && i.naturalWidth > 0); })()`,
    "ranking artwork",
    8000,
  );
  const rankingArt = await cdp.evaluate(`(() => {
    const imgs = [...document.querySelectorAll('.rk-art')];
    return {
      count: imgs.length,
      loaded: imgs.filter((i) => i.complete && i.naturalWidth > 0).length,
      dataUrls: imgs.filter((i) => i.currentSrc.startsWith('data:image/webp;base64,')).length,
      sample: imgs.slice(0, 2).map((i) => ({ w: i.naturalWidth, h: i.naturalHeight, bytes: i.currentSrc.length })),
    };
  })()`);
  check(rankingArt.count === 10 && rankingArt.loaded === 10, `ranking art decoded: ${rankingArt.loaded}/${rankingArt.count} embedded WebP images`);
  check(rankingArt.dataUrls === 10, "every ranking illustration is an embedded data:image/webp URL");

  // 2. Audio: all 4 Lyria 4 stems decoded and started on the same AudioContext timestamp.
  let audio;
  try {
    await waitFor(
      cdp,
      `(() => {
        const d = window.__mediaDebug;
        return d && d.contexts > 0
          && d.decoded.filter((b) => b.duration > 30).length >= 4
          && d.started.filter((s) => s.duration > 30).length >= 4;
      })()`,
      "Lyria 4 phase-locked stem decode + start",
      15000,
    );
    audio = await cdp.evaluate("window.__mediaDebug");
  } catch (error) {
    audio = await cdp.evaluate("window.__mediaDebug ?? null");
    check(false, `Lyria 4 stem decode + start (${error.message}; debug=${JSON.stringify(audio)})`);
  }
  if (audio) {
    const musicBuffers = audio.decoded.filter((b) => b.duration > 30);
    const musicSources = audio.started.filter((s) => s.duration > 30);
    const whenTimes = musicSources.map((s) => s.when ?? 0);
    const phaseSpread = whenTimes.length > 0 ? Math.max(...whenTimes) - Math.min(...whenTimes) : 999;
    check(musicBuffers.length >= 4, `Lyria 4 stems decoded: ${musicBuffers.length} stems (${musicBuffers.map((b) => `${b.duration}s`).join(", ")})`);
    check(musicSources.length >= 4 && phaseSpread <= 0.05, `phase-locked stems started together: ${musicSources.length} sources (spread ${phaseSpread.toFixed(4)}s)`);
    check(audio.errors.length === 0, `no audio decode errors (${audio.errors.length})`);
  }

  // 3. Finish ranking and load the real board; count every rendered illustration.
  for (const heading of ["Your bright memories", "Your dark memories"]) {
    await waitFor(cdp, `document.querySelector("#app h2")?.textContent === ${JSON.stringify(heading)}`, heading);
    for (let index = 0; index < 10; index++) {
      await cdp.evaluate(`document.querySelector('[data-rank-index="${index}"]').click()`);
      await sleep(16);
    }
    await waitFor(cdp, 'document.querySelector(\'[data-action="done"]\')?.disabled === false', "done button enabled");
    await cdp.evaluate('document.querySelector(\'[data-action="done"]\').click()');
  }
  await waitFor(
    cdp,
    `(() => { const over = !!document.querySelector('#dlg [data-action="again"]'); return !document.getElementById('wrap').hidden && !over; })()`,
    "game board",
    12000,
  );
  // Dismiss any opening prompts (e.g. location peek / summary) until ready.
  for (let step = 0; step < 30; step++) {
    const state = await cdp.evaluate(`(() => {
      const veil = document.getElementById("veil");
      const open = !veil.hidden;
      const buttons = open ? [...document.querySelectorAll("#dlg button:not(:disabled)")].map((b) => b.textContent.trim()) : [];
      return { open, buttons, disabled: document.getElementById('bEnd').disabled, cands: document.querySelectorAll('.card.cand').length };
    })()`);
    if (!state.open && !state.disabled && state.cands === 0) break;
    if (state.open && state.buttons.includes("Continue")) {
      await cdp.evaluate('[...document.querySelectorAll("#dlg button")].find((b) => b.textContent.trim() === "Continue").click()');
    } else if (state.cands > 0) {
      await cdp.evaluate('document.querySelector(".card.cand")?.click()');
    } else if (state.open) {
      await cdp.evaluate('document.querySelector("#dlg .fanc")?.click()');
    }
    await sleep(60);
  }
  await sleep(500);
  await waitFor(
    cdp,
    `(() => { const imgs = [...document.querySelectorAll('#stage .card:not(.down) img.art')]; return imgs.length > 0 && imgs.every((i) => i.complete && i.naturalWidth > 0); })()`,
    "board card artwork",
    8000,
  );
  const boardArt = await cdp.evaluate(`(() => {
    const faceImgs = [...document.querySelectorAll('#stage .card:not(.down) img.art')];
    const bgImgs = [...document.querySelectorAll('#stage-bg img.bg-layer')];
    const all = [...faceImgs, ...bgImgs];
    const broken = all.filter((i) => !(i.complete && i.naturalWidth > 0));
    const classes = {};
    for (const img of faceImgs) {
      const face = img.closest('.f')?.className || 'unknown';
      classes[face] = (classes[face] || 0) + 1;
    }
    return {
      faceCount: faceImgs.length,
      bgCount: bgImgs.length,
      bgLoaded: bgImgs.filter((i) => i.complete && i.naturalWidth > 0).length,
      loaded: all.length - broken.length,
      total: all.length,
      dataUrls: all.filter((i) => i.currentSrc.startsWith('data:image/webp;base64,')).length,
      classes,
      broken: broken.map((i) => i.className),
    };
  })()`);
  check(boardArt.faceCount > 0 && boardArt.bgCount === 3 && boardArt.loaded === boardArt.total, `board art decoded: ${boardArt.loaded}/${boardArt.total} images (${boardArt.faceCount} face-up cards + ${boardArt.bgCount} backdrops)`);
  check(boardArt.dataUrls === boardArt.total, "every board illustration and backdrop is an embedded data:image/webp URL");
  const studioRuntime = await cdp.evaluate(`(() => {
    const videos = [...document.querySelectorAll('#stage video.living-art')];
    const parallaxHost = document.getElementById('parallax-sanctuary');
    const planes = parallaxHost ? [...parallaxHost.querySelectorAll('.parallax-plane')] : [];
    return {
      videoCount: videos.length,
      videoDataUrls: videos.filter((v) => v.currentSrc.startsWith('data:video/webm;base64,') || v.src.startsWith('data:video/webm;base64,')).length,
      videoErrors: videos.filter((v) => v.error).length,
      parallaxPresent: Boolean(parallaxHost),
      planeCount: planes.length,
      planeDataUrls: planes.filter((p) => p.src.startsWith('data:image/webp;base64,')).length,
    };
  })()`);
  const builtHtml = readFileSync(mediaHtml, "utf8");
  const embeddedWebmMatches = builtHtml.match(/data:video\/webm;base64,[A-Za-z0-9+/=]+/g) ?? [];
  check(
    embeddedWebmMatches.length >= 10,
    `bundle embeds living-card + morph WebM data URLs (${embeddedWebmMatches.length} found)`,
  );
  // On a random round-1 deal, 0 living videos or 0 parallax planes can legitimately be mounted.
  // Always decode at least one embedded WebM video over file:// so this check is never vacuous.
  const sampleVideoProbe =
    studioRuntime.videoCount > 0
      ? { ok: studioRuntime.videoDataUrls === studioRuntime.videoCount && studioRuntime.videoErrors === 0, source: "mounted" }
      : await cdp.evaluate(`(async () => {
          const src = ${JSON.stringify(embeddedWebmMatches[0] ?? "")};
          if (!src) return { ok: false, source: "missing" };
          const video = document.createElement("video");
          video.muted = true;
          video.playsInline = true;
          video.preload = "auto";
          const result = await new Promise((resolve) => {
            const timer = setTimeout(() => resolve({ ok: false, source: "probe-timeout" }), 5000);
            video.onloadeddata = () => { clearTimeout(timer); resolve({ ok: video.videoWidth > 0 && !video.error, source: "probe" }); };
            video.onerror = () => { clearTimeout(timer); resolve({ ok: false, source: "probe-error" }); };
            video.src = src;
          });
          video.remove();
          return result;
        })()`);
  check(studioRuntime.parallaxPresent, "parallax sanctuary container mounted in #stage-bg over file://");
  check(
    studioRuntime.videoDataUrls === studioRuntime.videoCount && sampleVideoProbe.ok,
    `embedded living-card WebM videos decoded (${studioRuntime.videoDataUrls}/${studioRuntime.videoCount} mounted, check=${sampleVideoProbe.source})`,
  );
  check(studioRuntime.planeDataUrls === studioRuntime.planeCount, `embedded parallax WebP planes (${studioRuntime.planeDataUrls}/${studioRuntime.planeCount} data:image/webp)`);
  check(studioRuntime.videoErrors === 0, `no living-card video errors (${studioRuntime.videoErrors})`);
  const external = cdp.requests.filter((url) => /^https?:\/\//i.test(url));
  check(external.length === 0, `no external network requests while art and music loaded (${external.length})`);
  check(cdp.errors.length === 0, `no browser console errors (${cdp.errors.length})${cdp.errors.length ? `: ${cdp.errors.join(" | ")}` : ""}`);

  console.log(`\nArt: ${rankingArt.loaded} ranking images + ${boardArt.faceCount} card faces + ${boardArt.bgLoaded} backdrops loaded from data URLs.`);
  console.log(`Music: ${audio?.decoded?.filter((b) => b.duration > 30).length ?? 0} full tracks decoded, ${audio?.started?.filter((s) => s.duration > 30).length ?? 0} full track source(s) started.`);
  if (failures.length > 0) {
    console.error(`\n${failures.length} media check(s) failed.`);
    process.exitCode = 1;
  } else {
    console.log("Offline media smoke passed: art and music are embedded and working.");
  }
} catch (error) {
  console.error("Offline media smoke failed:", error);
  process.exitCode = 1;
} finally {
  try {
    ws?.close();
  } catch {
    // Chrome may already have closed.
  }
  chrome.kill();
  await sleep(160);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // A lingering Chrome process can keep a temp profile open; harmless.
  }
}
