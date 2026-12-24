import { describe, expect, it } from "vitest";
import { BUILDINGS } from "./layout";
import { STRIDE } from "./mesh";
import { buildTown } from "./town";

describe("the town's geometry", () => {
  const { mesh, loose } = buildTown();

  it("has only finite numbers and stays light enough for a phone", () => {
    expect(mesh.data.every(Number.isFinite)).toBe(true);
    expect(mesh.triangles).toBeLessThan(260_000);
  });

  it("draws what a healing changes on its own, before and after", () => {
    const pieces = loose.map(({ patient, settled }) => `${patient} ${settled}`).sort();
    expect(pieces).toEqual(["kamal false", "kamal true", "mariam true"]);
    for (const piece of loose) {
      expect(piece.mesh.triangles).toBeGreaterThan(40);
      expect(piece.mesh.triangles).toBeLessThan(600);
      expect(piece.mesh.rounds).toBe(mesh.rounds);
    }
    const [empty, taken] = [false, true].map((settled) => loose.find((piece) => piece.patient === "kamal" && piece.settled === settled)!.mesh);
    expect(taken!.triangles).toBe(empty!.triangles);
  });

  it("gives the school the third floor Kamal taught on", () => {
    expect(BUILDINGS.find(({ id }) => id === "school")!.floors).toBe(3);
  });

  it("shares no paint id with the empty sky or the people", () => {
    for (const { data } of [mesh, ...loose.map((piece) => piece.mesh)]) for (let at = 9; at < data.length; at += STRIDE) {
      const id = data[at]!;
      if (id < 1 || id > 254) throw new Error(`Paint id ${id}`);
    }
  });
});
