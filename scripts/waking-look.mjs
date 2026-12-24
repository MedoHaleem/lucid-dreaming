/**
 * Photographs how a patient's dream ends, each way it can: the results at three sizes, then every line back in town.
 *
 *   node scripts/waking-look.mjs <folder>
 *
 * WAKING_ENDS=mariam-bright,kamal-fear takes only those (patient, then bright, dark, tie or fear), and WAKING_TOWN=0
 * skips the town. The dream is a real one whose memory is arranged before it is ended. The page is the game's own,
 * with the App put within reach; nothing of this is part of the build.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { servePages } from "./lib/town-page.mjs";

const folder = process.argv[2];
if (!folder) {
  console.error("Usage: node scripts/waking-look.mjs <folder>");
  process.exit(1);
}
const only = process.env.WAKING_ENDS?.split(",");
const ENDS = ["mariam", "kamal"].flatMap((patient) => ["bright", "dark", "tie", "fear"].map((end) => ({ patient, end })))
  .filter(({ patient, end }) => !only || only.includes(`${patient}-${end}`));
const SIZES = [["wide", 1280, 720], ["phone", 390, 844], ["narrow", 320, 640], ["sideways", 844, 390]];
/** What is in the memory at the end. The heaviest memory of either side weighs the same. */
const MEMORY = {
  bright: (id) => [`bmem:${id}_0`, `bmem:${id}_1`, "bmem:2", "ally:dad", `dmem:${id}_0`],
  dark: (id) => [`bmem:${id}_1`, `dmem:${id}_0`, `dmem:${id}_1`, "dmem:2", "enemy:boss"],
  tie: (id) => [`bmem:${id}_0`, `dmem:${id}_0`],
  fear: (id) => ["ally:dad", `dmem:${id}_1`, `fear:${id}`],
};
const reach = {
  name: "reach-the-app",
  transform: (code, id) => (/[\\/]src[\\/]main\.ts$/.test(id) ? code.replace("new App(", "window.game = new App(") : null),
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

mkdirSync(folder, { recursive: true });
const pages = await servePages([reach]);
let page;
try {
  page = await pages.open("index.html?fast=1");
  const { send, evaluate } = page;
  const until = async (expression, what) => {
    for (let i = 0; !(await evaluate(expression)); i++) {
      if (i === 900) throw new Error(`Timed out waiting for ${what}`);
      await sleep(50);
    }
  };
  const size = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: width < 1000 ? 2 : 1, mobile: width < 1000 });
  const shoot = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
    writeFileSync(path.join(folder, `${name}.jpg`), Buffer.from(data, "base64"));
  };

  // A computer set to less movement would start on the patient list.
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  for (const { patient, end } of ENDS) {
    const name = `${patient}-${end}`;
    await size(1280, 720);
    await until("Boolean(window.game)", "the game");
    await evaluate(`(() => {
      const met = { status: "talked", tries: 0, lastWaking: null };
      localStorage.setItem("ld_campaign", JSON.stringify({ version: 1, patients: { mariam: met, kamal: met }, endingSeen: false }));
      game.showSetup();
    })()`);
    // The title takes back the step it held in the browser's history, and that takes a moment.
    await sleep(300);
    await evaluate('document.querySelector(\'#app [data-action="campaign"]\').click()');
    if (process.env.WAKING_TOWN !== "0") await until('document.querySelector(".street")?.dataset.ready === "true"', "the town");
    await evaluate(`game.startCampaignDream("${patient}")`);
    await until('Boolean(game.dream) && !document.getElementById("wrap").hidden', "the dream");
    // The run is stopped where it stands, and ends the way the engine itself ends one.
    await evaluate(`(() => {
      const { dream } = game;
      for (const id of ${JSON.stringify(MEMORY[end](patient))}) dream.zones.moveToMemory(id);
      const fear = dream.zones.card("fear:${patient}").name;
      dream.finish(...(${end === "fear"} ? ["end_fear_caught", fear + " caught up with you. You jolt awake."] : ["end_visions_out", "The visions have run out."]));
      return game.showEnd(dream.snapshot, { ceremony: false });
    })()`);
    const scene = await evaluate("game.campaignRun.story.waking.scene");
    if (scene !== end) throw new Error(`${name} ended as "${scene}"`);
    for (const [label, width, height] of SIZES) {
      await size(width, height);
      await sleep(250);
      await shoot(`${name}-results-${label}`);
      const faults = await evaluate(`(() => {
        const sheet = document.getElementById("dlg");
        const { left, right, top, bottom } = sheet.getBoundingClientRect();
        const back = sheet.querySelector('[data-action="return-town"]');
        return [
          document.activeElement !== back && "the keyboard is not at the way back to town",
          (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight) && "the results do not fit on the screen",
          sheet.scrollWidth > sheet.clientWidth && "the results scroll sideways",
        ].filter(Boolean);
      })()`);
      if (faults.length > 0) throw new Error(`${name} (${label}): ${faults.join(", ")}`);
    }
    await evaluate('document.querySelector("#dlg summary").click()');
    await size(390, 844);
    await sleep(250);
    await shoot(`${name}-results-phone-score`);
    await size(1280, 720);
    await sleep(150);
    await shoot(`${name}-results-wide-score`);
    if (process.env.WAKING_TOWN !== "0") {
      await evaluate('document.querySelector(\'#dlg [data-action="return-town"]\').click()');
      await until('!document.querySelector(".talk").hidden', "the scene in town");
      const said = [];
      const spoken = () => evaluate('document.querySelector(".talk__spoken").textContent');
      while (!(await evaluate('document.querySelector(".talk").hidden || Boolean(document.querySelector(".talk__choices button"))'))) {
        const line = await spoken();
        await sleep(said.length === 0 ? 1300 : 300);
        // The first press writes the line out, the next goes on.
        await evaluate('document.querySelector(".talk__unwritten").textContent && document.querySelector(".talk__next").click()');
        await sleep(400);
        said.push(line);
        await shoot(`${name}-town-${said.length}`);
        await evaluate('document.querySelector(".talk__next").click()');
        await sleep(40);
      }
      console.log(`${name}\n  ${said.join("\n  ")}`);
    }
    console.log(`✓ ${name}`);
  }
} finally {
  await page?.close();
  await pages.close();
}
