/**
 * Photographs the 3D town and saves JPEGs.
 *
 *   node scripts/town-capture.mjs <folder> '<name>' '<pose as JSON>' ['<name>' '<pose>' ...]
 *
 * The name `time` measures milliseconds per frame instead; TOWN_CPU=1 does without the
 * graphics card. A pose is described in scripts/town-lab.ts. scripts/town-look.mjs takes a
 * fixed set of views and compares them. Nothing here is part of the build.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { bytesOf, serveTown } from "./lib/town-page.mjs";

const [folder, ...jobs] = process.argv.slice(2);
if (!folder || jobs.length === 0 || jobs.length % 2) {
  console.error("Usage: node scripts/town-capture.mjs <folder> <name> <pose> [<name> <pose> ...]");
  process.exit(1);
}
let failed = false;
let server;
let town;
try {
  server = await serveTown();
  town = await server.open({ gpu: !process.env.TOWN_CPU });
  console.log(`built in ${town.buildMs} ms`);
  mkdirSync(folder, { recursive: true });
  for (let i = 0; i < jobs.length; i += 2) {
    const [name, pose] = [jobs[i], JSON.parse(jobs[i + 1])];
    if (name === "time") {
      console.log("ms per frame", (await town.lab("time", pose)).toFixed(2));
      continue;
    }
    writeFileSync(path.join(folder, `${name}.jpg`), bytesOf(await town.lab("pose", pose)));
    console.log(`${name}.jpg`);
  }
} catch (error) {
  failed = true;
  console.error(error);
} finally {
  await town?.close();
  await server?.close();
}
process.exit(failed ? 1 : 0);
