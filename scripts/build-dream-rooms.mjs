/**
 * Photographs the rooms the patients dream of, for the back of the board while the banisher plays their dream:
 * the town's own renderer, nobody there, and a quiet middle with what the room is known by at its edges.
 *
 *   node scripts/build-dream-rooms.mjs [<python with Pillow>]
 *
 * Writes src/assets/campaign/room_<patient>.webp. Run it again after a change to a room in dream-rooms.ts.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { convertRawToWebp } from "./lib/art-pipeline.mjs";
import { bytesOf, serveTown } from "./lib/town-page.mjs";

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src/assets/campaign");
const [WIDTH, HEIGHT, QUALITY] = [1280, 720, 60];
/** Where each picture is taken from, in the town's metres. */
const VIEWS = {
  // From behind her counter: the shelves on both sides, and the night where the queue was.
  mariam: { eye: [0, 1.72, -4.05], at: [0, 1.3, 0], fov: 78 },
  // From the last row: the windows over the river, the door and the map of the Nile, and the board far off.
  kamal: { eye: [-35.1, 8.35, 3.7], at: [-35.1, 7.7, -5], fov: 76 },
};

const python = process.argv[2] ?? "python";
const folder = mkdtempSync(path.join(tmpdir(), "lucid-rooms-"));
let server;
let town;
try {
  server = await serveTown();
  town = await server.open();
  for (const [patient, shot] of Object.entries(VIEWS)) {
    // Twice the size, so that the strokes are smoothed on the way down.
    const pose = { width: WIDTH * 2, height: HEIGHT * 2, dream: [patient, 0, 2], only: [], shot };
    const raw = path.join(folder, `${patient}.jpg`);
    writeFileSync(raw, bytesOf(await town.lab("pose", pose)));
    const { info, bytes } = convertRawToWebp(python, raw, path.join(out, `room_${patient}.webp`), WIDTH, HEIGHT, QUALITY, 6);
    console.log(`room_${patient}.webp  ${info}  ${(bytes / 1024).toFixed(1)} KB`);
  }
} catch (error) {
  process.exitCode = 1;
  console.error(error);
} finally {
  await town?.close();
  await server?.close();
  rmSync(folder, { recursive: true, force: true });
}
