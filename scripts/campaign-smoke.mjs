/**
 * Plays the campaign in a real browser, from the built page:
 * title → town → a word with a townsperson → walk → talk → dream → waking → town, then a phone visit and the ending.
 *
 *   node scripts/campaign-smoke.mjs
 *
 * CAMPAIGN_HTML  another built page to test (default dist/index.html)
 * CAMPAIGN_SHOTS a folder for screenshots
 * CAMPAIGN_GPU=1 use the graphics card; without it the town is drawn by the processor
 * CAMPAIGN_FULL=1 play at normal pace instead of ?fast=1
 * CAMPAIGN_PATIENT=mariam visit Mariam, with Kamal already at peace (default kamal)
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const page = path.resolve(process.env.CAMPAIGN_HTML ?? path.join(root, "dist", "index.html"));
const shots = process.env.CAMPAIGN_SHOTS;
const fast = process.env.CAMPAIGN_FULL ? "" : "?fast=1";
/** `label` is what the marker over the patient says. */
const PATIENTS = {
  kamal: { name: "Ustaz Kamal Mansour", label: "Kamal", other: "mariam" },
  mariam: { name: "Mariam Adel", label: "Mariam", other: "kamal" },
};
const patient = process.env.CAMPAIGN_PATIENT ?? "kamal";
if (!PATIENTS[patient]) {
  console.error(`Unknown patient "${patient}". Use ${Object.keys(PATIENTS).join(" or ")}.`);
  process.exit(1);
}
const { name: patientName, label, other } = PATIENTS[patient];
const chromePath = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean).find((candidate) => existsSync(candidate));
if (!chromePath) {
  console.error("No Chrome or Edge found. Set CHROME_PATH.");
  process.exit(1);
}
if (!existsSync(page)) {
  console.error(`${page} is missing. Build first.`);
  process.exit(1);
}
if (shots) mkdirSync(shots, { recursive: true });

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const profile = mkdtempSync(path.join(tmpdir(), "lucid-campaign-"));
const chrome = spawn(chromePath, [
  "--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--hide-scrollbars", "--mute-audio",
  ...(process.env.CAMPAIGN_GPU ? ["--ignore-gpu-blocklist"] : ["--disable-gpu"]),
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1280,720", "about:blank",
], { stdio: "ignore" });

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
  const requests = [];
  socket.onmessage = ({ data }) => {
    const { id: reply, result, error, method, params } = JSON.parse(data);
    if (reply) {
      const pending = waiting.get(reply);
      waiting.delete(reply);
      if (error) pending?.reject(new Error(JSON.stringify(error)));
      else pending?.resolve(result);
    } else if (method === "Runtime.exceptionThrown") {
      errors.push(params.exceptionDetails.exception?.description ?? params.exceptionDetails.text);
    } else if (method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(params.type)) {
      errors.push(params.args.map((arg) => arg.value ?? arg.description ?? "").join(" "));
    } else if (method === "Log.entryAdded" && params.entry.level === "error") {
      errors.push(params.entry.text);
    } else if (method === "Network.requestWillBeSent") {
      requests.push(params.request.url);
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
  const until = async (expression, what, timeout = 20000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await run(expression)) return Date.now() - start;
      await sleep(30);
    }
    throw new Error(`Timed out waiting for ${what}`);
  };
  const shoot = async (name) => {
    if (!shots) return;
    const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    writeFileSync(path.join(shots, `${name}.jpg`), Buffer.from(data, "base64"));
  };
  /** Whether a panel's edge is a brushed picture instead of a straight line with round corners. */
  const isPainted = (selector, part = "") => run(`(() => {
    const { borderImageSource, borderRadius } = getComputedStyle(document.querySelector("${selector}"), "${part}");
    return borderImageSource.startsWith("url(") && borderRadius === "0px";
  })()`);
  const click = (selector) => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const hold = (code, down) => {
    const key = code.startsWith("Key") ? code.slice(3).toLowerCase() : code === "ShiftLeft" ? "Shift" : code;
    return send("Input.dispatchKeyEvent", { type: down ? "rawKeyDown" : "keyUp", code, key });
  };
  const size = (width, height, mobile) =>
    send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: mobile ? 2 : 1, mobile });

  for (const domain of ["Page", "Runtime", "Log", "Network"]) await send(`${domain}.enable`);
  await send("Network.setBlockedURLs", { urls: ["http://*", "https://*"] });
  await send("Page.addScriptToEvaluateOnNewDocument", {
    source: `(() => {
      let state = 20261224;
      Math.random = () => {
        state = (state + 0x6D2B79F5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), state | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      window.longest = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) window.longest = Math.max(window.longest, entry.duration);
      }).observe({ type: "longtask" });
    })();`,
  });
  await size(1280, 720, false);
  await send("Page.navigate", { url: pathToFileURL(page).href + fast });

  const enterTown = async () => {
    await until('!!document.querySelector(\'[data-action="campaign"]\')', "the title page");
    await sleep(600);
    await run("window.longest = 0");
    await click('[data-action="campaign"]');
    const took = await until('document.querySelector("#street, .street")?.dataset.ready === "true"', "the town", 40000);
    return { took, longest: Math.round(await run("window.longest")) };
  };
  /** Reads a conversation to its next choice. */
  const readOn = async () => {
    for (let i = 0; i < 60; i++) {
      if (await run('!!document.querySelector(".talk__choices button")')) return;
      if (await run('document.querySelector(".talk").hidden')) return;
      await click(".talk .talk__next");
      await sleep(40);
    }
    throw new Error("The conversation never reached a choice");
  };

  /** Asks what they dream of: the town gives way to the dream for as long as the answer lasts. */
  const tellDream = async () => {
    await run(`(() => {
      window.longestFrame = 0;
      let last = performance.now();
      const watch = (now) => {
        window.longestFrame = Math.max(window.longestFrame, now - last);
        last = now;
        if (window.longestFrame >= 0) requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    })()`);
    await click('[data-option-id="dream"]');
    assert(await run('document.getElementById("town").dataset.scene === "dream" && document.querySelector(".street").dataset.scene === "dream"'), "The dream is told without a picture");
    let told = 0;
    for (; await run('document.getElementById("town").dataset.scene === "dream"'); told++) {
      assert(told < 10, "The dream is never told to its end");
      const drawn = await run('+document.querySelector(".street").dataset.frames');
      await sleep(shots ? 2600 : 500);
      assert((await run('+document.querySelector(".street").dataset.frames')) > drawn, "The dream stands still");
      await shoot(`05-dream-${told + 1}`);
      const line = await run('document.querySelector(".talk__line").textContent');
      // The first press may only finish the line that is being written.
      for (let i = 0; i < 3 && (await run(`document.getElementById("town").dataset.scene === "dream" && document.querySelector(".talk__line").textContent === ${JSON.stringify(line)}`)); i++) {
        await click(".talk .talk__next");
        await sleep(60);
      }
    }
    const longest = await run('(() => { const longest = Math.round(window.longestFrame); window.longestFrame = -Infinity; return longest; })()');
    await sleep(700);
    await shoot("05-dream-told");
    assert(await run('!document.querySelector(".street").dataset.scene && !!document.querySelector(\'[data-option-id="dream"][data-asked]\')'), "The talk did not come back after the dream");
    console.log(`✓ ${label}'s dream was shown in ${told} shots; the longest frame took ${longest} ms`);
  };

  /** Puts a night in progress into this browser's storage. */
  const remember = (statuses, endingSeen = false) => {
    const patients = Object.fromEntries(Object.entries(statuses).map(([id, status]) =>
      [id, { status, tries: status === "healed" ? 1 : 0, lastWaking: status === "healed" ? "bright" : null }]));
    return run(`localStorage.setItem("ld_campaign", ${JSON.stringify(JSON.stringify({ version: 1, patients, endingSeen }))})`);
  };
  const progress = () => run('JSON.parse(localStorage.getItem("ld_campaign"))');

  // ── Title → town ─────────────────────────────────────────────────────────
  if (patient === "mariam") {
    await until('document.readyState === "complete"', "the page");
    await remember({ mariam: "new", kamal: "healed" });
  }
  const { took, longest } = await enterTown();
  console.log(`✓ the town opened in ${took} ms; longest freeze ${longest} ms`);
  await sleep(900);
  await shoot("01-arrival");
  assert(await isPainted(".street__hint"), "The walking hint is not painted");
  assert(await isPainted(".street__mark", "::before"), "The patients' name labels are not painted");
  const frames = await run('+document.querySelector(".street").dataset.frames');
  await sleep(2000);
  const rate = ((await run('+document.querySelector(".street").dataset.frames')) - frames) / 2;
  console.log(`✓ about ${Math.round(rate)} frames a second`);
  assert(rate > 8, "The town is too slow to walk in");

  // ── A word with somebody in the street ─────────────────────────────────────
  const kept = JSON.stringify(await progress());
  await hold("KeyW", true);
  await until('document.querySelector(".street").dataset.near === "idris"', "somebody to talk to", 12000);
  await hold("KeyW", false);
  await hold("KeyE", true);
  await hold("KeyE", false);
  await until('!document.querySelector(".talk").hidden', "a word in the street");
  const greeted = await run('document.querySelector(".talk").getAttribute("aria-label")');
  await sleep(1500);
  await shoot("01b-townsperson");
  await readOn();
  assert(await run('document.querySelector(".talk").hidden && !document.querySelector(".street").dataset.focus'), "The street did not go on after the talk");
  assert(JSON.stringify(await progress()) === kept, "A word in the street was saved as progress");
  console.log(`✓ had a word with ${greeted}`);
  await sleep(1100);
  // The talk turned the hero round. Look down the middle of the street again, with the patient a little to their own side of it.
  for (let i = 0; i < 30; i++) {
    const aside = await run(`(() => {
      const { left, width } = [...document.querySelectorAll(".street__mark")].find((box) => box.querySelector("b").textContent === "${label}").getBoundingClientRect();
      return left + width / 2 - innerWidth / 2 ${patient === "kamal" ? "- 90" : "+ 90"};
    })()`);
    if (Math.abs(aside) < 15) break;
    const mouse = (type, x) => send("Input.dispatchMouseEvent", { type, x, y: 260, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    const to = 640 + Math.max(-90, Math.min(90, aside * 0.25));
    await mouse("mousePressed", 640);
    await mouse("mouseMoved", to);
    await mouse("mouseReleased", to);
    await sleep(60);
  }

  // ── Walk to the patient and talk ───────────────────────────────────────────
  await hold("ShiftLeft", true);
  await hold("KeyW", true);
  await sleep(1500);
  await shoot("02-street");
  const walkStarted = Date.now();
  while (!(await run(`document.querySelector(".street").dataset.near === "${patient}"`))) {
    // Keep off the parked taxi, then drift towards the patient's marker.
    const aside = await run(`(() => {
      const mark = [...document.querySelectorAll(".street__mark")].find((box) => box.querySelector("b").textContent === "${label}");
      const { left, width } = mark.getBoundingClientRect();
      const far = parseInt(mark.querySelector("small").textContent);
      return far > ${patient === "kamal" ? 9 : 12} || far < 2 ? 0 : left + width / 2 - innerWidth / 2;
    })()`);
    const side = aside > 0 ? "KeyD" : "KeyA";
    if (Math.abs(aside) > 40) {
      await hold(side, true);
      await sleep(60);
      await hold(side, false);
    }
    await sleep(100);
    if (Date.now() - walkStarted > 25000) {
      await shoot("lost");
      throw new Error(`Never reached ${patientName}`);
    }
  }
  for (const key of ["KeyW", "ShiftLeft"]) await hold(key, false);
  await sleep(300);
  await shoot("03-near");
  assert(await run('!document.querySelector(".street__talk").hidden'), "The talk prompt is missing");
  await hold("KeyE", true);
  await hold("KeyE", false);
  await until('!document.querySelector(".talk").hidden', "the conversation");
  assert(await run('document.querySelector(".talk").getAttribute("aria-label")') === patientName, "Wrong patient");
  console.log(`✓ walked to ${patientName} and started talking`);
  await sleep(1300);
  await shoot("04-talk");
  await readOn();
  await sleep(200);
  await shoot("05-questions");
  assert(await isPainted(".talk"), "The conversation panel is not painted");
  assert(await run('document.querySelector(\'[data-option-id="look"]\').disabled'), "The dream opens before anything was asked");
  await click('.talk__choices button:not([data-option-id="dream"])');
  assert(!(await run('document.getElementById("town").dataset.scene')), "Another answer took the picture from the talk");
  await readOn();
  await tellDream();
  await click('[data-option-id="look"]');
  await readOn();
  await sleep(200);
  await shoot("06-entry");
  await click('[data-option-id^="bmem:"]');
  if (!fast) {
    await sleep(900);
    await shoot("06b-falling-asleep");
    assert(await run('document.getElementById("wrap").hidden && document.getElementById("town").dataset.asleep === "true"'),
      "The dream opened before the hero fell asleep");
    console.log("✓ the town swims away before the dream");
  }

  // ── The dream ────────────────────────────────────────────────────────────
  const rules = '[...document.querySelectorAll("#dlg button")].find((b) => /know the rules/.test(b.textContent))';
  await until(`!document.getElementById("wrap").hidden || !!${rules}`, "the dream");
  if (await run(`!!${rules}`)) await run(`${rules}.click()`);
  await until('!document.getElementById("wrap").hidden', "the board");
  const asleep = await run('+document.querySelector(".street").dataset.frames');
  await sleep(400);
  assert((await run('+document.querySelector(".street").dataset.frames')) === asleep, "The town still draws behind the dream");
  await shoot("07-dream");
  assert(await run('document.querySelectorAll("#stage .bg-place").length === 1 && !document.querySelector("#parallax-sanctuary")?.checkVisibility()'), "The patient's room is not behind the board");
  const cards = await run('[...document.querySelectorAll("#stage .card")].map((el) => el.dataset.cardId)');
  console.log(`✓ the dream started with ${cards.length} cards; the town stopped drawing`);
  const dreamStarted = Date.now();
  let waking = "";
  let turns = 0;
  while (!waking) {
    waking = await run(`(() => {
      const veil = document.getElementById("veil");
      if (!veil.hidden) {
        if (document.querySelector('#dlg [data-action="return-town"]')) return document.querySelector("#dlg h2").textContent;
        const buttons = [...document.querySelectorAll("#dlg button:not(:disabled)")];
        (buttons.find((b) => /^Continue/.test(b.textContent.trim())) ?? document.querySelector('#dlg [data-action="continue"]') ?? buttons[0])?.click();
        return "";
      }
      const pick = document.querySelector(".card.cand");
      if (pick) pick.click();
      else if (!document.getElementById("bEnd").disabled) { document.getElementById("bEnd").click(); window.turnsPlayed = (window.turnsPlayed ?? 0) + 1; }
      return "";
    })()`);
    await sleep(20);
    if (Date.now() - dreamStarted > 90000) {
      await shoot("stuck");
      throw new Error("The dream never ended");
    }
  }
  turns = await run("window.turnsPlayed");
  await shoot("08-waking");
  assert(await isPainted("#dlg.waking"), "The results are not painted");
  assert(await run('document.activeElement === document.querySelector(\'#dlg [data-action="return-town"]\')'), "The keyboard does not wait at the way back to town");
  console.log(`✓ the dream ended after ${turns} turns: "${waking}"`);

  // ── Back in town ─────────────────────────────────────────────────────────
  const press = async (key, text, modifiers = 0) => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key, text, modifiers, windowsVirtualKeyCode: key === "Tab" ? 9 : 13 });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key, modifiers, windowsVirtualKeyCode: key === "Tab" ? 9 : 13 });
  };
  const SHIFT = 8;
  await press("Tab", undefined, SHIFT);
  await press("Enter", "\r");
  assert(await run('document.querySelector("#dlg details").open'), "The keyboard cannot open the score");
  await shoot("08b-score");
  await press("Tab");
  await press("Enter", "\r");
  await until('!document.getElementById("town").hidden && !document.querySelector(".talk").hidden', "the waking talk");
  await sleep(1200);
  await shoot("09-back");
  const after = (await progress()).patients;
  assert(after[patient].tries === 1, `The dream was counted ${after[patient].tries} times`);
  assert(after[other].status === (patient === "mariam" ? "healed" : "new"), "The other patient changed too");
  await shoot("09b-told");
  await readOn();
  // A win can be the second one, and then the ending follows at once.
  const won = after[patient].status === "healed" && after[other].status === "healed";
  if (won) await readOn();
  if (await run('!document.querySelector(".talk").hidden')) await click(`[data-option-id="${won ? "stay" : "later"}"]`);
  await until('document.querySelector(".talk").hidden', "the talk to close");
  const awake = await run('+document.querySelector(".street").dataset.frames');
  await sleep(500);
  assert((await run('+document.querySelector(".street").dataset.frames')) > awake, "The town did not come back to life");
  console.log(`✓ back in town; ${patientName} is "${after[patient].status}"`);
  await click('.town__hud [data-action="patients"]');
  await sleep(300);
  await shoot("10-patients");
  assert(await run('document.querySelectorAll(".patient").length') === 2, "The patient list is incomplete");
  assert(await isPainted(".patient"), "The patient cards are not painted");
  await click('.town__hud [data-action="title"]');
  await until('!!document.querySelector(\'[data-action="campaign"]\') && !document.getElementById("town")', "the title page again");
  console.log("✓ patient list and way back to the title");

  // ── A phone ──────────────────────────────────────────────────────────────
  await size(390, 844, true);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await remember({ mariam: "new", kamal: "new" });
  await send("Page.reload");
  await sleep(500);
  await enterTown();
  await sleep(600);
  await shoot("11-phone");
  const heading = () => run('document.querySelector(".street__mark:not([hidden]) small")?.textContent');
  const before = await heading();
  const touch = (type, x, y) => send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  await touch("touchStart", 90, 640);
  for (let step = 1; step <= 6; step++) await touch("touchMove", 90, 640 - step * 9);
  await sleep(1800);
  await shoot("12-phone-walk");
  assert(await run('!document.querySelector(".street__stick").hidden'), "The thumb stick is missing");
  await touch("touchEnd");
  assert(before !== (await heading()), "The thumb stick did not move the hero");
  assert(await run("document.documentElement.scrollWidth <= innerWidth"), "The phone page scrolls sideways");
  console.log("✓ a phone walks with the thumb stick");

  // The list stands on a still picture, so whatever moves there was moved by the scrolling.
  await click('.town__hud [data-action="patients"]');
  await click(`[data-patient="${patient}"] [data-action="talk"]`);
  await readOn();
  for (const [held, width, height] of [["narrow", 320, 640], ["upright", 390, 844], ["sideways", 844, 390]]) {
    await size(width, height, true);
    await sleep(300);
    await shoot(`12b-panel-${held}`);
    const { left, top, right, bottom } = await run('document.querySelector(".talk").getBoundingClientRect().toJSON()');
    assert(left >= 0 && top >= 0 && right <= width && bottom <= height, `The conversation does not fit on a phone (${held})`);
    assert(await run("document.documentElement.scrollWidth <= innerWidth"), `The conversation scrolls the phone page sideways (${held})`);
    assert(await run(`(() => {
      const line = document.createRange();
      line.selectNodeContents(document.querySelector(".talk__line"));
      return line.getBoundingClientRect().bottom <= document.querySelector(".talk__choices").getBoundingClientRect().top;
    })()`), `The answers cover what was said (${held})`);
  }
  const { x, y, width } = await run('document.querySelector(".talk").getBoundingClientRect().toJSON()');
  const topEdge = async () => (await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: y - 12, width: x + width + 12, height: 12, scale: 1 } })).data;
  /** The strip once two pictures of it in a row are the same: a busy computer may still be drawing the turned page. */
  const stillEdge = async () => {
    let last = await topEdge();
    for (let i = 0; i < 20; i++) {
      await sleep(150);
      const next = await topEdge();
      if (next === last) return next;
      last = next;
    }
    throw new Error("The painted edge never stands still");
  };
  const unscrolled = await stillEdge();
  assert(await run('(() => { const panel = document.querySelector(".talk"); panel.scrollTop = 9999; return panel.scrollTop > 0; })()'), "A long conversation does not scroll inside its panel");
  await sleep(200);
  const scrolled = await stillEdge();
  if (shots && scrolled !== unscrolled) {
    for (const [name, png] of Object.entries({ unscrolled, scrolled })) writeFileSync(path.join(shots, `12c-edge-${name}.png`), Buffer.from(png, "base64"));
  }
  assert(scrolled === unscrolled, "The painted edge scrolls along with the conversation");
  console.log("✓ the conversation fits on a phone, and scrolls inside its painted edge");

  // ── The ending ───────────────────────────────────────────────────────────
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  await size(1280, 720, false);
  await remember({ mariam: "healed", kamal: "healed" });
  await send("Page.reload");
  await sleep(500);
  await until('!!document.querySelector(\'[data-action="campaign"]\')', "the title page");
  await click('[data-action="campaign"]');
  await until('!!document.querySelector(".talk") && !document.querySelector(".talk").hidden', "the ending", 40000);
  assert(await run('document.getElementById("town").dataset.scene === "ending" && document.querySelector(".street").dataset.scene === "ending"'), "The ending does not play in the town");
  for (let line = 1; !(await run('!!document.querySelector(".talk__choices button")')); line++) {
    assert(line < 20, "The ending never reached its choice");
    if (shots) await sleep(3500);
    await shoot(`13-ending-${line}`);
    // The first press writes the line out, the second goes on.
    const text = await run('document.querySelector(".talk__spoken").textContent');
    for (let press = 0; press < 2; press++) {
      if (await run(`!!document.querySelector(".talk__choices button") || document.querySelector(".talk__spoken").textContent !== ${JSON.stringify(text)}`)) break;
      await click(".talk .talk__next");
      await sleep(40);
    }
  }
  if (shots) await sleep(4000);
  await shoot("13-ending-choice");
  await click('[data-option-id="stay"]');
  await until('document.querySelector(".talk").hidden', "the ending to close");
  assert((await progress()).endingSeen, "The ending was not remembered");
  await until('document.querySelector(".street")?.dataset.ready === "true"', "the town after the ending", 40000);
  await sleep(900);
  assert(await run('document.getElementById("town").dataset.view === "street"'), "The player is not back on the street");
  await shoot("14-at-peace");
  console.log("✓ the ending plays once and gives the street back");

  const outside = requests.filter((url) => /^https?:/i.test(url));
  assert(outside.length === 0, `External requests: ${outside.slice(0, 3).join(", ")}`);
  assert(errors.length === 0, `Browser errors:\n${errors.slice(0, 5).join("\n")}`);
  console.log("✓ no console errors or warnings and no external requests");
  console.log("Campaign smoke passed.");
} catch (error) {
  console.error("Campaign smoke failed:", error);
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
