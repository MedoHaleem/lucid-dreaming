import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// E2E_HTML lets the package check run the same journey against an extracted zip.
const builtFile = process.env.E2E_HTML
  ? path.resolve(process.env.E2E_HTML)
  : path.join(root, "dist", "index.html");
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
  console.error("No Chrome/Edge binary found. Set CHROME_PATH to run the browser smoke test.");
  process.exit(1);
}
if (!existsSync(builtFile)) {
  console.error("dist/index.html is missing. Run `npm run build` first.");
  process.exit(1);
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
      if (message.method === "Network.requestWillBeSent") {
        this.requests.push(message.params.request.url);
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
}

async function waitFor(cdp, expression, description, timeoutMs = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (await cdp.evaluate(expression)) return;
    await sleep(30);
  }
  throw new Error(`Timed out waiting for: ${description}`);
}

const profile = mkdtempSync(path.join(tmpdir(), "lucid-dreaming-e2e-"));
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
  if (process.env.E2E_OFFLINE) {
    // Prove the game is self-contained: external requests are blocked outright.
    await cdp.send("Network.setBlockedURLs", { urls: ["http://*", "https://*"] });
  }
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
  await cdp.send("Page.navigate", {
    url: `${pathToFileURL(builtFile).href}?fast=1`,
  });

  await waitFor(cdp, 'document.readyState === "complete" && !!document.querySelector("#app h1")', "setup screen");
  assert(
    await cdp.evaluate('document.querySelector("#app h1")?.textContent === "Lucid Dreaming"'),
    "The intro heading is missing",
  );
  assert(await cdp.evaluate('document.querySelector("#app details.box") !== null'), "How to play is missing");
  assert(await cdp.evaluate('document.getElementById("wrap").hidden === true'), "Board should be hidden on the intro screen");
  console.log("✓ intro screen and how-to-play");

  const completeRanking = async (heading) => {
    await waitFor(cdp, `document.querySelector("#app h2")?.textContent === ${JSON.stringify(heading)}`, heading);
    for (let index = 0; index < 10; index++) {
      await cdp.evaluate(`document.querySelector('[data-rank-index="${index}"]').click()`);
    }
    assert(
      await cdp.evaluate('document.querySelector(\'[data-action="done"]\').disabled === false'),
      `${heading}: done should unlock after all ten weights are placed`,
    );
    await cdp.evaluate('document.querySelector(\'[data-action="done"]\').click()');
  };

  await cdp.evaluate('document.querySelector(\'[data-action="begin"]\').click()');
  await waitFor(cdp, 'document.querySelector("#app h2")?.textContent === "Your bright memories"', "bright ranking screen");
  assert(
    await cdp.evaluate('document.querySelector(\'[data-action="done"]\').disabled === true'),
    "The ranking Next button should start disabled",
  );
  await completeRanking("Your bright memories");
  await completeRanking("Your dark memories");
  console.log("✓ ranked bright and dark memories");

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

  async function driveUntilIdle(label, timeoutMs = 10000) {
    const started = Date.now();
    let advanced = 0;
    for (;;) {
      const state = await dialogState();
      if (state.open) {
        if (state.over) throw new Error(`${label}: an ending appeared unexpectedly (${state.title})`);
        if (state.title === "The dream, as you remember it") {
          await cdp.evaluate('document.querySelector(\'#dlg [data-action="continue"]\').click()');
          advanced += 1;
          await sleep(15);
          continue;
        }
        if (state.buttons.includes("Continue")) {
          await cdp.evaluate('[...document.querySelectorAll("#dlg button")].find((b) => b.textContent.trim() === "Continue").click()');
          advanced += 1;
          await sleep(15);
          continue;
        }
        throw new Error(`${label}: unexpected dialog "${state.title}" with [${state.buttons.join(", ")}]`);
      }
      if (state.candidates.length > 0) {
        await cdp.evaluate(`(() => {
          const candidates = [...document.querySelectorAll(".card.cand")];
          const safe = candidates.find((card) => card.querySelector(".tg")?.textContent !== "FEAR");
          (safe ?? candidates[0])?.click();
        })()`);
        advanced += 1;
        await sleep(15);
        continue;
      }
      if (!state.boardHidden && !state.endDisabled) {
        console.log(`✓ ${label} (${advanced} prompt${advanced === 1 ? "" : "s"} answered)`);
        return;
      }
      if (Date.now() - started > timeoutMs) {
        throw new Error(`${label}: timed out; last state ${JSON.stringify(state)}`);
      }
      await sleep(25);
    }
  }

  await driveUntilIdle("first scene started");
  const cardCount = await cdp.evaluate('document.querySelectorAll("#stage .card").length');
  assert(cardCount === 58, `Expected 58 card elements after new-game setup, got ${cardCount}`);
  assert(
    await cdp.evaluate('document.getElementById("acts").textContent.includes("Actions left")'),
    "The action counter is missing",
  );
  assert(
    await cdp.evaluate('document.getElementById("wrap").hidden === false && document.getElementById("app").hidden === true'),
    "The game board should replace the setup screen",
  );
  console.log(`✓ board rendered with ${cardCount} card elements`);

  await cdp.evaluate('document.getElementById("bJour").click()');
  await waitFor(
    cdp,
    '!document.getElementById("veil").hidden && document.querySelector("#dlg h2")?.textContent === "Dream journal"',
    "journal dialog",
  );
  assert(
    (await cdp.evaluate('document.querySelectorAll("#dlg li").length')) > 0,
    "The journal should include the opening log",
  );
  await cdp.evaluate('document.querySelector(\'#dlg [data-action="close"]\').click()');
  await waitFor(cdp, 'document.getElementById("veil").hidden === true', "journal to close");
  console.log("✓ dream journal opens and closes");

  const playableSimpleAbility = await cdp.evaluate(`(() => {
    const ids = ["ability:fight", "ability:embrace"];
    return ids.find((id) => {
      const card = document.querySelector('.card[data-card-id="' + id + '"]');
      return card && card.dataset.rest === "0" && card.dataset.playable === "true";
    }) ?? null;
  })()`);
  if (playableSimpleAbility) {
    await cdp.evaluate(`document.querySelector('.card[data-card-id="${playableSimpleAbility}"]').click()`);
    await driveUntilIdle(`${playableSimpleAbility} played`);
    assert(
      await cdp.evaluate('document.getElementById("acts").textContent.includes("Actions left 2")'),
      "Playing an ability should spend one action and update the action counter",
    );
    assert(
      await cdp.evaluate(`document.querySelector('.card[data-card-id="${playableSimpleAbility}"]').style.transform.includes("rotate(90deg)")`),
      "A used ability should turn sideways",
    );
    console.log(`✓ ${playableSimpleAbility} completed through a board pick and rested`);
  } else {
    console.log("· no simple action available on this seeded opening; skipped ability-click check");
  }

  await cdp.evaluate('document.getElementById("bEnd").click()');
  await driveUntilIdle("end turn and second scene started");
  await cdp.evaluate('document.getElementById("bJour").click()');
  await waitFor(
    cdp,
    '!document.getElementById("veil").hidden && document.querySelector("#dlg h2")?.textContent === "Dream journal"',
    "journal after end turn",
  );
  const journalText = await cdp.evaluate('document.querySelector("#dlg").innerText');
  assert(journalText.includes("returns."), "The journal should include the returning location line for round two");
  assert(journalText.includes("The dream, as you remember it") === false, "The journal should not contain a summary heading");
  await cdp.evaluate('document.querySelector(\'#dlg [data-action="close"]\').click()');
  await waitFor(cdp, 'document.getElementById("veil").hidden === true', "journal to close after turn");
  console.log("✓ end turn, summary, and returning round");

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await sleep(150);
  const mobile = await cdp.evaluate(
    '({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, stageScrolls: document.getElementById("wrap").scrollWidth > document.getElementById("wrap").clientWidth })',
  );
  assert(
    mobile.scrollWidth <= mobile.innerWidth,
    `Mobile layout overflows the viewport: ${JSON.stringify(mobile)}`,
  );
  console.log("✓ mobile layout has no page-level horizontal overflow");

  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await sleep(100);

  const clickDialogButton = async (text, prefix = false) =>
    cdp.evaluate(`(() => {
      const wanted = ${JSON.stringify(text)};
      const button = [...document.querySelectorAll("#dlg button:not(:disabled)")]
        .find((item) => ${prefix ? "item.textContent.trim().startsWith(wanted)" : "item.textContent.trim() === wanted"});
      if (!button) return false;
      button.click();
      return true;
    })()`);

  let autoSteps = 0;
  let reachedEnd = false;
  for (; autoSteps < 2000; autoSteps++) {
    const state = await dialogState();
    if (state.open) {
      if (state.over) {
        reachedEnd = true;
        break;
      }
      if (state.title === "The dream, as you remember it") {
        await cdp.evaluate('document.querySelector(\'#dlg [data-action="continue"]\').click()');
        continue;
      }
      if (await clickDialogButton("Continue")) continue;

      const hasOrderButton = await cdp.evaluate(
        '[...document.querySelectorAll("#dlg button")].some((button) => button.textContent.trim() === "Done")',
      );
      if (hasOrderButton) {
        const ordered = await cdp.evaluate(`(() => {
          const fans = [...document.querySelectorAll("#dlg .fanc")];
          fans.forEach((fan) => fan.click());
          const done = [...document.querySelectorAll("#dlg button")].find((button) => button.textContent.trim() === "Done");
          if (!done || done.disabled) return false;
          done.click();
          return true;
        })()`);
        assert(ordered, "Autoplay could not complete an order-cards fan");
        continue;
      }
      if (await clickDialogButton("Recruit", true)) continue;
      if (await clickDialogButton("Get +1 action, permanently")) continue;
      if (await clickDialogButton("Upgrade an ability")) continue;

      const clickedFan = await cdp.evaluate(`(() => {
        const fan = document.querySelector("#dlg .fanc");
        if (!fan) return false;
        fan.click();
        return true;
      })()`);
      if (clickedFan) continue;
      throw new Error(`Autoplay cannot answer dialog "${state.title}" with [${state.buttons.join(", ")}]`);
    }

    if (state.candidates.length > 0) {
      await cdp.evaluate(`(() => {
        const candidates = [...document.querySelectorAll(".card.cand")];
        const safe = candidates.find((card) => card.querySelector(".tg")?.textContent !== "FEAR");
        (safe ?? candidates[0])?.click();
      })()`);
      continue;
    }

    if (state.boardHidden) throw new Error("Autoplay reached a hidden board unexpectedly");
    if (state.endDisabled) {
      await sleep(15);
      continue;
    }

    const playedActor = await cdp.evaluate(`(() => {
      const actor = [...document.querySelectorAll("#stage .card[data-actor]")]
        .find((card) => card.dataset.rest === "0" && card.dataset.playable === "true");
      if (!actor) return "";
      actor.click();
      return actor.dataset.cardId;
    })()`);
    if (playedActor) {
      if (autoSteps % 40 === 0) console.log(`  autoplay step ${autoSteps}: ${playedActor}`);
      continue;
    }

    await cdp.evaluate('document.getElementById("bEnd").click()');
  }

  assert(reachedEnd, `Autoplay did not reach a waking screen within ${autoSteps} steps`);
  console.log(`✓ full game reached waking through the browser after ${autoSteps} interactions`);
  await sleep(40);
  const endInfo = await dialogState();
  assert(/^You wake/.test(endInfo.title), `Unexpected ending title: ${endInfo.title}`);
  const endingReason = await cdp.evaluate('document.querySelector("#dlg p")?.textContent ?? ""');
  const allowedEndings = [
    "YOUR WORST FEAR caught up with you. You jolt awake. Once the fear reaches your memory, the score no longer counts.",
    "The visions have run out.",
    "There are no more places to dream.",
  ];
  assert(allowedEndings.includes(endingReason), `Unexpected ending reason: ${endingReason}`);
  console.log(`  ending: ${endInfo.title} — ${endingReason}`);
  assert(
    endInfo.buttons.includes("Dream again") && endInfo.buttons.includes("Read the dream journal"),
    "The ending screen is missing its actions",
  );
  assert(
    await cdp.evaluate('document.querySelector("#dlg details")?.textContent?.includes("What you carried back") === true'),
    "The ending screen is missing the memory breakdown",
  );

  await cdp.evaluate('document.querySelector(\'#dlg [data-action="journal"]\').click()');
  await waitFor(
    cdp,
    '!document.getElementById("veil").hidden && document.querySelector("#dlg h2")?.textContent === "Dream journal"',
    "journal from ending screen",
  );
  await cdp.evaluate('document.querySelector(\'#dlg [data-action="close"]\').click()');
  await waitFor(
    cdp,
    'document.querySelector(\'#dlg [data-action="again"]\') !== null',
    "ending screen to return from journal",
  );
  await cdp.evaluate('document.querySelector(\'#dlg [data-action="again"]\').click()');
  await waitFor(
    cdp,
    'document.getElementById("wrap").hidden === true && document.querySelector("#app h1")?.textContent === "Lucid Dreaming"',
    "setup screen after Dream again",
  );
  console.log("✓ ending, journal return, and Dream again reset");

  await sleep(100);
  const externalRequests = cdp.requests.filter((url) => /^https?:\/\//i.test(url));
  assert(
    externalRequests.length === 0,
    `The game attempted external network requests: ${externalRequests.slice(0, 5).join(", ")}`,
  );
  console.log("✓ zero external network requests (file/data only)");
  assert(cdp.errors.length === 0, `Browser console errors:\n${cdp.errors.join("\n")}`);
  console.log("E2E smoke passed.");
} catch (error) {
  console.error("E2E smoke failed:", error);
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
