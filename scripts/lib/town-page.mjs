import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

/** Opens the project's own pages in a browser without a window, for the scripts that photograph them. */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const chromePath = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean).find((candidate) => existsSync(candidate));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Serves the project's sources; `open` starts a browser on one of its pages, with a graphics card or without one. */
export async function servePages(plugins = []) {
  if (!chromePath) throw new Error("No Chrome or Edge found. Set CHROME_PATH.");
  const server = await createServer({ root, plugins, logLevel: "error", server: { port: 0, host: "127.0.0.1", hmr: false, watch: null } });
  await server.listen();
  const { port } = server.httpServer.address();
  return {
    open: (page, { gpu = true } = {}) => openPage(`http://127.0.0.1:${port}/${page}`, gpu),
    close: () => server.close(),
  };
}

/** `open` starts a browser on scripts/town-lab.html and waits for the town. */
export async function serveTown() {
  const { open, close } = await servePages();
  return { open: async (options) => openTown(await open("scripts/town-lab.html", options)), close };
}

async function openTown({ evaluate, close }) {
  try {
    for (let i = 0; !(await evaluate("Boolean(window.lab && window.lab.ready)")); i++) {
      if (i === 600) throw new Error("The town did not open within a minute");
      await sleep(100);
    }
    /** Calls a function of the page's `lab` with values that survive JSON. */
    const lab = (name, ...values) => evaluate(`window.lab.${name}(${values.map((value) => JSON.stringify(value)).join(",")})`);
    return { buildMs: await evaluate("window.lab.buildMs"), lab, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function openPage(page, gpu) {
  const profile = mkdtempSync(path.join(tmpdir(), "lucid-town-"));
  const chrome = spawn(chromePath, [
    "--headless=new", "--no-first-run", "--no-default-browser-check", gpu ? "--ignore-gpu-blocklist" : "--disable-gpu", "--hide-scrollbars",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1600,900", "about:blank",
  ], { stdio: "ignore" });
  const close = async () => {
    chrome.kill();
    await sleep(300);
    try {
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Windows can hold the profile a little longer; it lives in the temp folder.
    }
  };
  /** Whatever the page reported as an error. */
  const errors = [];
  try {
    const portFile = path.join(profile, "DevToolsActivePort");
    for (let i = 0; i < 200 && !existsSync(portFile); i++) await sleep(50);
    await sleep(150);
    const debug = readFileSync(portFile, "utf8").split("\n")[0];
    const target = await (await fetch(`http://127.0.0.1:${debug}/json/new?${encodeURIComponent(page)}`, { method: "PUT" })).json();
    const socket = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve) => (socket.onopen = resolve));
    let id = 0;
    const waiting = new Map();
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id) {
        waiting.get(message.id)?.(message.result ?? message.error);
        waiting.delete(message.id);
      } else if (message.method === "Runtime.exceptionThrown") {
        errors.push(message.params.exceptionDetails.exception?.description?.slice(0, 1500) ?? message.params.exceptionDetails.text);
      } else if (message.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(message.params.type)) {
        const text = message.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 2500);
        if (message.params.type === "error") errors.push(text);
        else console.log("warning", text);
      }
    };
    const send = (method, params = {}) => new Promise((resolve) => {
      waiting.set(++id, resolve);
      socket.send(JSON.stringify({ id, method, params }));
    });
    /** Runs `expression` in the page and answers its value. Any error the page has reported by then is thrown. */
    const evaluate = async (expression) => {
      const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      if (errors.length > 0) throw new Error(`The page reported an error: ${errors.join("\n")}`);
      return result.result?.value;
    };
    await send("Runtime.enable");
    return { send, evaluate, close };
  } catch (error) {
    await close();
    throw error;
  }
}

/** The bytes of a picture that the page answered as a data URL. */
export const bytesOf = (picture) => Buffer.from(picture.split(",")[1], "base64");
