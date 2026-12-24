/**
 * Photographs the 3D town and saves JPEGs.
 *
 *   node scripts/town-capture.mjs <folder> '<name>' '<pose as JSON>' ['<name>' '<pose>' ...]
 *
 * The name `time` measures milliseconds per frame instead; TOWN_CPU=1 does without the
 * graphics card. A pose is described in scripts/town-lab.ts. Nothing here is part of the build.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [folder, ...jobs] = process.argv.slice(2);
if (!folder || jobs.length === 0 || jobs.length % 2) {
  console.error("Usage: node scripts/town-capture.mjs <folder> <name> <pose> [<name> <pose> ...]");
  process.exit(1);
}
const chromePath = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].filter(Boolean).find((candidate) => existsSync(candidate));
if (!chromePath) {
  console.error("No Chrome or Edge found. Set CHROME_PATH.");
  process.exit(1);
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const server = await createServer({ root, logLevel: "error", server: { port: 0, host: "127.0.0.1", hmr: false, watch: null } });
await server.listen();
const { port } = server.httpServer.address();
const profile = mkdtempSync(path.join(tmpdir(), "lucid-town-"));
const chrome = spawn(chromePath, [
  "--headless=new", "--no-first-run", "--no-default-browser-check", process.env.TOWN_CPU ? "--disable-gpu" : "--ignore-gpu-blocklist", "--hide-scrollbars",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1600,900", "about:blank",
], { stdio: "ignore" });
let failed = false;
try {
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 200 && !existsSync(portFile); i++) await sleep(50);
  await sleep(150);
  const debug = readFileSync(portFile, "utf8").split("\n")[0];
  const page = `http://127.0.0.1:${port}/scripts/town-lab.html`;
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
      failed = true;
      console.log("EXCEPTION", message.params.exceptionDetails.exception?.description?.slice(0, 1500));
    } else if (message.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(message.params.type)) {
      console.log(message.params.type, message.params.args.map((a) => a.value ?? a.description).join(" ").slice(0, 2500));
    }
  };
  const send = (method, params = {}) => new Promise((resolve) => {
    waiting.set(++id, resolve);
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (expression) => {
    const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result?.value;
  };
  await send("Runtime.enable");
  for (let i = 0; i < 300 && !failed; i++) {
    if (await evaluate("Boolean(window.lab && window.lab.ready)")) break;
    await sleep(100);
  }
  if (!failed) console.log(`built in ${await evaluate("window.lab.buildMs")} ms`);
  mkdirSync(folder, { recursive: true });
  for (let i = 0; i < jobs.length && !failed; i += 2) {
    const [name, pose] = [jobs[i], jobs[i + 1]];
    if (name === "time") {
      console.log("ms per frame", (await evaluate(`window.lab.time(${pose})`)).toFixed(2));
      continue;
    }
    const picture = await evaluate(`window.lab.pose(${pose})`);
    writeFileSync(path.join(folder, `${name}.jpg`), Buffer.from(picture.split(",")[1], "base64"));
    console.log(`${name}.jpg`);
  }
  socket.close();
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  chrome.kill();
  await server.close();
  await sleep(300);
  try {
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  } catch {
    // Windows can hold the profile a little longer; it lives in the temp folder.
  }
}
process.exit(failed ? 1 : 0);
