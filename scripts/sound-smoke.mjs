/**
 * Listens to the campaign in a real browser, from the built page: title, town,
 * a walk, a talk, falling asleep, a dream and waking. Reports how loud each
 * scene is and which effects were played.
 *
 *   node scripts/sound-smoke.mjs
 *
 * SOUND_HTML    another built page to test (default dist/index.html)
 * SOUND_OUT     a folder for the recording (WAV)
 * SOUND_PATIENT mariam or kamal (default)
 * SOUND_LEVELS  music, ambience and effects from 0 to 1, e.g. 0,1,0 to hear the ambience alone
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const page = path.resolve(process.env.SOUND_HTML ?? path.join(root, "dist", "index.html"));
const patient = process.env.SOUND_PATIENT === "mariam" ? "mariam" : "kamal";
const levels = process.env.SOUND_LEVELS?.split(",").map(Number);
const chromePath = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean).find((candidate) => existsSync(candidate));
if (!chromePath || !existsSync(page)) {
  console.error(chromePath ? `${page} is missing. Build first.` : "No Chrome or Edge found. Set CHROME_PATH.");
  process.exit(1);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const profile = mkdtempSync(path.join(tmpdir(), "lucid-sound-"));
const chrome = spawn(chromePath, [
  "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--mute-audio", "--ignore-gpu-blocklist",
  "--autoplay-policy=no-user-gesture-required", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1280,720", "about:blank",
], { stdio: "ignore" });

/** Tells one sound file from another. */
function fingerprint(bytes) {
  let sum = bytes.length;
  for (let i = bytes.length >> 1; i < Math.min(bytes.length, (bytes.length >> 1) + 3000); i++) sum = (Math.imul(sum, 31) + bytes[i]) | 0;
  return sum;
}

/** Runs before the game: copies everything that goes to the speakers, and notes every sound that starts. */
const EAR = `window.fingerprint = ${fingerprint};
(() => {
  const ear = (window.ear = { left: [], right: [], rate: 0, effects: [], failed: 0, seconds: 0 });
  const connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to === this.context.destination && !this.isEar) {
      const { context } = this;
      ear.rate = context.sampleRate;
      const tap = context.createScriptProcessor(4096, 2, 2);
      tap.isEar = true;
      tap.onaudioprocess = ({ inputBuffer }) => {
        for (const [side, i] of [["left", 0], ["right", 1]]) {
          const data = inputBuffer.getChannelData(i);
          const half = new Int16Array(data.length / 2);
          for (let k = 0; k < half.length; k++) half[k] = Math.max(-1, Math.min(1, (data[2 * k] + data[2 * k + 1]) / 2)) * 32767;
          ear[side].push(half);
        }
        ear.seconds += 4096 / context.sampleRate;
      };
      connect.call(this, tap);
      connect.call(tap, context.destination);
    }
    return connect.call(this, to, ...rest);
  };
  const decode = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = async function (raw, ...rest) {
    const print = window.fingerprint(new Uint8Array(raw));
    try {
      const buffer = await decode.call(this, raw, ...rest);
      buffer.print = print;
      return buffer;
    } catch (error) {
      ear.failed++;
      throw error;
    }
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...when) {
    ear.effects.push([ear.seconds, this.buffer?.print ?? 0, this.loop]);
    return start.apply(this, when);
  };
})();`;

/** Every sound comes out of the page with the bytes it went in with. */
const nameOf = new Map();
for (const folder of ["ambience", "sfx", "sfx/campaign", "music", "music/campaign"]) {
  const dir = path.join(root, "src", "assets", folder);
  for (const name of existsSync(dir) ? readdirSync(dir) : []) {
    if (!name.endsWith(".mp3")) continue;
    nameOf.set(fingerprint(readFileSync(path.join(dir, name))), name.slice(0, -4));
  }
}

let socket;
try {
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 300 && !existsSync(portFile); i++) await sleep(50);
  await sleep(150);
  const debug = readFileSync(portFile, "utf8").split(/\r?\n/)[0];
  const target = await (await fetch(`http://127.0.0.1:${debug}/json/new?about:blank`, { method: "PUT" })).json();
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = reject;
  });
  let id = 0;
  const waiting = new Map();
  const errors = [];
  socket.onmessage = ({ data }) => {
    const { id: reply, result, error, method, params } = JSON.parse(data);
    if (reply) {
      const pending = waiting.get(reply);
      waiting.delete(reply);
      if (error) pending?.reject(new Error(JSON.stringify(error)));
      else pending?.resolve(result);
    } else if (method === "Runtime.exceptionThrown") {
      errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(++id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (expression, what, timeout = 30000) => {
    const begun = Date.now();
    while (!(await run(expression))) {
      if (Date.now() - begun > timeout) throw new Error(`Timed out waiting for ${what}`);
      await sleep(40);
    }
  };
  const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const key = (code, down) => send("Input.dispatchKeyEvent", { type: down ? "rawKeyDown" : "keyUp", code, key: code.slice(3).toLowerCase() });

  /** `[name, from, to]` in seconds of recording. */
  const scenes = [];
  const scene = async (name, work) => {
    const from = await run("window.ear.seconds");
    await work();
    scenes.push([name, from, await run("window.ear.seconds")]);
  };
  const nextLines = async (count, pause) => {
    for (let i = 0; i < count && !(await run('document.querySelector(".talk").hidden || !!document.querySelector(".talk__choices button")')); i++) {
      await click(".talk .talk__next");
      await click(".talk .talk__next");
      await sleep(pause);
    }
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: EAR });
  await send("Page.navigate", { url: pathToFileURL(page).href });
  await until('!!document.querySelector(\'[data-action="campaign"]\')', "the title page");
  const patients = Object.fromEntries(["mariam", "kamal"].map((who) => [who, { status: who === patient ? "talked" : "new", tries: who === patient ? 1 : 0, lastWaking: who === patient ? "tie" : null }]));
  await run(`localStorage.setItem("ld_campaign", ${JSON.stringify(JSON.stringify({ version: 1, patients, endingSeen: false }))})`);
  if (levels) {
    await run(`localStorage.setItem("lucid-dreaming.sound", ${JSON.stringify(JSON.stringify({ music: levels[0], ambience: levels[1], effects: levels[2], muted: false }))})`);
    await send("Page.reload");
    await until('document.readyState === "complete" && !!document.querySelector(\'[data-action="campaign"]\')', "the title page again");
  }
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x: 5, y: 5, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 5, y: 5, button: "left", clickCount: 1 });
  await scene("title", () => sleep(4000));
  await click('[data-action="campaign"]');
  await until('document.querySelector(".street")?.dataset.ready === "true"', "the town", 40000);
  await sleep(2600);
  await scene("town, standing", () => sleep(6000));
  await scene("town, walking", async () => {
    await key("KeyW", true);
    await sleep(6000);
    await key("KeyW", false);
  });
  await click('.town__hud [data-action="patients"]');
  await scene("patient list", () => sleep(3000));
  await click(`[data-patient="${patient}"] [data-action="talk"]`);
  await sleep(2200);
  await scene("talk", () => nextLines(8, 1500));
  await click('[data-option-id^="bmem:"]');
  await scene("falling asleep", () => sleep(3000));
  await until('!document.getElementById("wrap").hidden', "the board");
  await sleep(2500);

  const turn = `(() => {
    if (!document.getElementById("veil").hidden) {
      if (document.querySelector('#dlg [data-action="return-town"]')) return true;
      const buttons = [...document.querySelectorAll("#dlg button:not(:disabled)")];
      (buttons.find((b) => /^Continue/.test(b.textContent.trim())) ?? buttons[0])?.click();
      return false;
    }
    const pick = document.querySelector(".card.cand");
    if (pick) pick.click();
    else if (!document.getElementById("bEnd").disabled) document.getElementById("bEnd").click();
    return false;
  })()`;
  let awake = false;
  await scene("dream, three rounds or more", async () => {
    const begun = Date.now();
    while (!awake && Date.now() - begun < 38000) {
      awake = await run(turn);
      await sleep(60);
    }
  });

  const { rate, failed, seconds } = await run("({ rate: window.ear.rate / 2, failed: window.ear.failed, seconds: window.ear.seconds })");
  const sides = [];
  for (const side of ["left", "right"]) {
    await run(`window.all = new Uint8Array(new Int16Array(window.ear.${side}.flatMap((chunk) => [...chunk])).buffer); 0`);
    const bytes = await run("window.all.length");
    const parts = [];
    for (let at = 0; at < bytes; at += 600000) {
      parts.push(Buffer.from(await run(`(() => { let text = ""; const part = window.all.subarray(${at}, ${at + 600000}); for (let i = 0; i < part.length; i += 8192) text += String.fromCharCode(...part.subarray(i, i + 8192)); return btoa(text); })()`), "base64"));
    }
    const all = Buffer.concat(parts);
    sides.push(new Int16Array(all.buffer, all.byteOffset, all.length / 2));
  }
  const effects = (await run("window.ear.effects")).map(([at, print, loop]) => ({ at, loop, name: nameOf.get(print) ?? null })).filter(({ name }) => name);

  const db = (value) => 20 * Math.log10(value + 1e-9);
  let loudest = 0;
  for (const [name, from, to] of scenes) {
    let [sum, peak, count] = [0, 0, 0];
    for (const side of sides) {
      for (let i = Math.floor(from * rate); i < Math.min(side.length, to * rate); i++) {
        const value = side[i] / 32768;
        sum += value * value;
        peak = Math.max(peak, Math.abs(value));
        count++;
      }
    }
    loudest = Math.max(loudest, peak);
    const level = db(Math.sqrt(sum / count));
    const heard = [...new Set(effects.filter(({ at }) => at >= from - 0.1 && at < to).map((entry) => entry.name))];
    console.log(`${name.padEnd(28)} ${(to - from).toFixed(0).padStart(3)} s  average ${level.toFixed(1)} dB  peak ${db(peak).toFixed(1)} dB\n    ${heard.join(", ")}`);
    assert(levels || level > -46, `"${name}" is almost silent`);
  }
  if (process.env.SOUND_OUT) {
    mkdirSync(process.env.SOUND_OUT, { recursive: true });
    const both = new Int16Array(sides[0].length * 2);
    for (let i = 0; i < sides[0].length; i++) [both[2 * i], both[2 * i + 1]] = [sides[0][i], sides[1][i]];
    const file = path.join(process.env.SOUND_OUT, `campaign-${patient}.wav`);
    spawnSync("ffmpeg", ["-v", "error", "-y", "-f", "s16le", "-ar", String(rate), "-ac", "2", "-i", "-", file], { input: Buffer.from(both.buffer), maxBuffer: 2 ** 28 });
    writeFileSync(path.join(process.env.SOUND_OUT, `campaign-${patient}.json`), JSON.stringify({ scenes, effects }, null, 1));
  }
  const names = new Set(effects.map(({ name }) => name));
  const played = (test) => [...names].some(test);
  assert(failed === 0, `${failed} sounds could not be decoded`);
  assert(seconds > 40, "Too little was recorded");
  if (!levels) {
    assert(played((name) => name.startsWith("step_")), "The hero walks without footsteps");
    assert(played((name) => name.startsWith("amb_")), "There is no ambience");
    for (const track of ["town", `talk_${patient}`]) assert(names.has(track), `"${track}" never played`);
    assert(played((name) => name.startsWith(`${patient}_`)), "The dream has no music of its own");
  }
  assert(loudest < 0.999, "The mix is too loud and breaks up");
  assert(errors.length === 0, `Browser errors:\n${errors.slice(0, 5).join("\n")}`);
  console.log("Sound smoke passed.");
} catch (error) {
  console.error("Sound smoke failed:", error);
  process.exitCode = 1;
} finally {
  socket?.close();
  chrome.kill();
  await sleep(250);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 });
  } catch {
    // Chrome can hold its profile a little longer on Windows; a leftover temp folder does no harm.
  }
}
