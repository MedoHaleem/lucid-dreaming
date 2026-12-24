/**
 * Judges how the 3D town looks: photographs a fixed set of views, measures how bright the
 * important places are, times a frame and counts what it asks of the graphics card.
 *
 *   node scripts/town-look.mjs <folder> [<folder of an earlier run>]
 *
 * With an earlier run it also writes compare.html, which shows both next to each other.
 * TOWN_VIEWS=arrival,mariam takes only those views and TOWN_TIME=0 skips the timing and counting, for
 * quick looks in between. Nothing here is part of the build.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { bytesOf, serveTown } from "./lib/town-page.mjs";

const [folder, earlier] = process.argv.slice(2);
if (!folder || (earlier && !existsSync(path.join(earlier, "look.json")))) {
  console.error(folder ? `${earlier} holds no look.json from an earlier run.` : "Usage: node scripts/town-look.mjs <folder> [<earlier folder>]");
  process.exit(1);
}

/** Always the same minute of the night, so that the sky and the people are the same in every run. */
const NIGHT = { night: 40, time: 12 };
const AT_KAMAL = { ...NIGHT, talk: "kamal" };
const AT_MARIAM = { ...NIGHT, talk: "mariam" };

/** What is photographed (see `Pose` in scripts/town-lab.ts) and the areas measured in it: middle and size in metres. */
const VIEWS = [
  { name: "arrival", title: "Arriving in the street", pose: { ...NIGHT, hero: [-34.4, 0.6, Math.PI / 2] }, areas: [
    { name: "banisher's coat", at: [-34.4, 1, 0.6], size: [0.3, 0.5] },
    { name: "road beside him", at: [-31, 0, -0.6], size: [0.8, 0.16] },
    { name: "road between the lamps", at: [-20.4, 0, -3], size: [1.6, 0.2] },
    { name: "near houses", at: [-27, 5.6, -6], size: [2.2, 2.4] },
    { name: "far houses", at: [23, 5.6, -10], size: [6, 5] },
  ] },
  { name: "approach", title: "Coming up to Mariam", pose: { ...NIGHT, hero: [15.6, -1.6, 2.45] }, areas: [
    { name: "pharmacy interior", at: [14.6, 1.7, -7.8], size: [2, 0.9] },
    { name: "tiles at its door", at: [16, 0.12, -5.2], size: [1.2, 0.2] },
    { name: "road before it", at: [15, 0, -2.6], size: [0.8, 0.14] },
  ] },
  { name: "mariam", title: "Talking with Mariam", pose: { ...AT_MARIAM, speaking: "mariam" }, areas: [
    { name: "Mariam's face", at: [18.58, 1.61, -5.22], size: [0.1, 0.13] },
    { name: "Mariam's coat", at: [18.5, 1.34, -5.1], size: [0.08, 0.12] },
    { name: "bare wall behind her", at: [18.5, 1.6, -8.5], size: [0.5, 0.6] },
    { name: "shelves behind her", at: [14.74, 1.48, -8.3], size: [0.7, 0.6] },
    { name: "floor behind her", at: [18.86, 0.12, -7.25], size: [0.5, 0.2] },
  ] },
  { name: "kamal", title: "Talking with Kamal", pose: { ...AT_KAMAL, speaking: "kamal" }, areas: [
    { name: "Kamal's face", at: [-13.56, 1.17, 3.49], size: [0.09, 0.13] },
    { name: "wall behind him", at: [-16.2, 1.43, 8.6], size: [0.3, 0.3] },
    { name: "floor behind him", at: [-12.44, 0.12, 5.51], size: [0.9, 0.3] },
  ] },
  { name: "answer", title: "The banisher answers", pose: { ...AT_KAMAL, answer: true, speaking: "banisher" }, areas: [
    { name: "banisher's face", at: [-12.55, 1.63, 2.23], size: [0.1, 0.13] },
    { name: "wall behind the banisher", at: [-8.72, 0.73, -6], size: [0.7, 0.8] },
    { name: "road behind the banisher", at: [-9.19, 0, -1.66], size: [1.2, 0.3] },
  ] },
  { name: "windows", title: "Upper windows from beside the ahwa", pose: { ...NIGHT, shot: { eye: [-8.2, 1.7, 3.2], at: [-3.4, 4.6, -6], fov: 55 } }, areas: [
    { name: "a lit window", at: [-3.26, 5.05, -6], size: [0.5, 0.7] },
  ] },
  { name: "square", title: "The square and a parked car", pose: { ...NIGHT, hero: [13.6, 0.4, 1.45] }, areas: [
    { name: "road under the car", at: [18.16, 0, 3.03], size: [1.2, 0.1] },
    { name: "mosque wall", at: [42.5, 3.76, -7.14], size: [2.4, 1.6] },
  ] },
].filter(({ name }) => !process.env.TOWN_VIEWS || process.env.TOWN_VIEWS.split(",").includes(name));

/** Frames timed as the game draws them, at its two extremes. Without a graphics card a frame may take 25 ms. */
const TIMES = [
  { name: "street", pose: { ...NIGHT, hero: [-34.4, 0.6, Math.PI / 2] } },
  { name: "pharmacy", pose: { ...NIGHT, hero: [15.6, -1.6, 2.45] } },
  { name: "talk with Kamal", pose: AT_KAMAL },
];
const SCREENS = [
  { name: "1280x720 without a graphics card", gpu: false, size: { width: 1280, height: 720 }, frames: 80 },
  { name: "1920x1080 with a graphics card", gpu: true, size: { width: 1920, height: 1080 }, frames: 120 },
];

const started = Date.now();
const look = { areas: {}, times: {}, costs: {}, openMs: {} };
let failed = false;
let server;
const towns = [];
try {
  mkdirSync(folder, { recursive: true });
  server = await serveTown();
  const wanted = SCREENS.filter(({ gpu }) => gpu || process.env.TOWN_TIME !== "0");
  const opened = await Promise.allSettled(wanted.map(async (screen) => {
    const town = await server.open(screen);
    towns.push(town);
    return { screen, town };
  }));
  for (const { reason } of opened) if (reason) throw reason;
  const [onCard] = opened.map(({ value }) => value).filter(({ screen }) => screen.gpu);
  for (const { name, pose, areas } of VIEWS) {
    const { picture, areas: found } = await onCard.town.lab("look", pose, areas);
    writeFileSync(path.join(folder, `${name}.jpg`), bytesOf(picture));
    for (const { name: area, ...measured } of found) look.areas[area] = { view: name, ...measured };
  }
  if (process.env.TOWN_TIME !== "0") for (const { value: { screen, town } } of opened) {
    look.openMs[screen.name] = town.buildMs;
    for (const { name, pose } of TIMES) look.times[`${name}, ${screen.name}`] = await town.lab("time", { ...pose, ...screen.size }, screen.frames);
    if (screen.gpu) for (const { name, pose } of TIMES) look.costs[name] = await town.lab("cost", { ...pose, ...screen.size });
  }
  writeFileSync(path.join(folder, "look.json"), `${JSON.stringify(look, null, 2)}\n`);
  report();
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  for (const town of towns) await town.close();
  await server?.close();
}
process.exit(failed ? 1 : 0);

function report() {
  const before = earlier && JSON.parse(readFileSync(path.join(earlier, "look.json"), "utf8"));
  const rows = [
    ["Brightness, 0 to 255", ...(before ? ["before"] : []), "now"],
    ...Object.entries(look.areas).map(([name, { brightness }]) => [name, ...(before ? [before.areas[name]?.brightness.toFixed(0) ?? "-"] : []), brightness.toFixed(0)]),
    ["Milliseconds per frame", ...(before ? ["before"] : []), "now"],
    ...Object.entries(look.times).map(([name, ms]) => [name, ...(before ? [before.times[name]?.toFixed(1) ?? "-"] : []), ms.toFixed(1)]),
    ...[["Draw calls", "calls", 0], ["Triangles", "triangles", 0], ["Milliseconds to hand over a frame", "submitMs", 2], ["Milliseconds when the sharpness changes", "rescaleMs", 1]].flatMap(([title, key, digits]) => [
      [title, ...(before ? ["before"] : []), "now"],
      ...Object.entries(look.costs).map(([name, cost]) => [name, ...(before ? [before.costs?.[name]?.[key].toFixed(digits) ?? "-"] : []), cost[key].toFixed(digits)]),
    ]),
    ["Milliseconds on the graphics card", ...(before ? ["before"] : []), "now"],
    ...Object.entries(look.costs).flatMap(([name, { passMs }]) => ["scene", "painter", "varnish", "edges"].map((pass, i) =>
      [`${name}, ${pass}`, ...(before ? [before.costs?.[name]?.passMs[i]?.toFixed(2) ?? "-"] : []), passMs[i]?.toFixed(2) ?? "-"])),
  ];
  const wide = Math.max(...rows.map(([name]) => name.length));
  for (const [name, ...cells] of rows) console.log(name.padEnd(wide + 2), ...cells.map((cell) => cell.padStart(8)));
  if (before) {
    writeFileSync(path.join(folder, "compare.html"), comparison(rows));
    console.log(`Before and after: ${path.resolve(folder, "compare.html")}`);
  }
  console.log(`Done in ${Math.round((Date.now() - started) / 1000)} s`);
}

/** One page that holds everything it shows, so it can be moved or sent. */
function comparison(rows) {
  const picture = (from, name) => {
    const file = path.join(from, `${name}.jpg`);
    return existsSync(file) ? `<img alt="" src="data:image/jpeg;base64,${readFileSync(file).toString("base64")}">` : "<p>No picture</p>";
  };
  const marks = (view) => Object.entries(look.areas).filter(([, area]) => area.view === view).map(([name, { box: [x, y, w, h] }]) =>
    `<i title="${name}" style="left:${x * 100}%;top:${y * 100}%;width:${w * 100}%;height:${h * 100}%"></i>`).join("");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>The town, before and after</title><style>
body{margin:24px;background:#101426;color:#dfe6ff;font:15px/1.5 system-ui}h2{margin:28px 0 8px;font-size:17px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:10px}figure{margin:0;position:relative}img{display:block;width:100%}
figcaption{position:absolute;left:0;top:0;padding:2px 10px;background:#101426cc}i{position:absolute;display:none;outline:1px solid #fff}.pair:hover i{display:block}
td{padding:2px 18px 2px 0;text-align:right}td:first-child{text-align:left}</style>
<h1>The town, before and after</h1><p>Point at a pair to see where the brightness was measured.</p>
${VIEWS.map(({ name, title }) => `<h2>${title}</h2><div class="pair">${[[earlier, "Before"], [folder, "After"]].map(([from, label]) =>
    `<figure>${picture(from, name)}<figcaption>${label}</figcaption>${marks(name)}</figure>`).join("")}</div>`).join("\n")}
<h2>Figures</h2><table>${rows.map((cells) => `<tr>${cells.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("")}</table></html>`;
}
