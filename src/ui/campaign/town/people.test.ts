import { describe, expect, it } from "vitest";
import { soften } from "./people";
import { PAINTS } from "./skeleton";

type Point = readonly [number, number, number];
type Shade = readonly [number, number, number];

/** Two triangles that share the edge from (0,0,0) to (0,1,0); the second is folded back by `fold` degrees. */
function pair(fold: number, colors: readonly [Shade, Shade], paint: (typeof PAINTS)[number] = "cloth") {
  const turn = (fold * Math.PI) / 180;
  const points: Point[] = [[0, 0, 0], [0, 1, 0], [-1, 0, 0], [Math.cos(turn), 0, -Math.sin(turn)]];
  const triangles = [[0, 1, 2], [1, 0, 3]] as const;
  const model = {
    corners: 6,
    position: Float32Array.from(triangles.flat().flatMap((at) => points[at]!)),
    normal: new Int8Array(24).fill(5),
    color: Uint8Array.from(triangles.flatMap((_, t) => [0, 1, 2].flatMap(() => [...colors[t]!, PAINTS.indexOf(paint)]))),
  };
  soften(model, [0, 1, 2].map((k) => triangles.map((triangle) => triangle[k]!)));
  return {
    facing: (corner: number) => [...model.normal.subarray(corner * 4, corner * 4 + 3)],
    color: (corner: number) => [...model.color.subarray(corner * 4, corner * 4 + 3)],
    model,
  };
}
/** Corner 0 of the first triangle and corner 1 of the second lie at one point. */
const [HERE, THERE] = [0, 4];
const [RED, RUST, CREAM]: Shade[] = [[200, 60, 40], [170, 40, 30], [240, 230, 200]] as unknown as Shade[];

describe("rounding the people", () => {
  it("lets a gentle fold face one way at its edge", () => {
    const { facing } = pair(40, [RED, RED]);
    expect(facing(HERE)).toEqual(facing(THERE));
    expect(facing(HERE)).not.toEqual(facing(2));
    expect(Math.hypot(...facing(HERE))).toBeCloseTo(127, -0.5);
  });

  it("keeps a real edge sharp", () => {
    const { facing, color } = pair(80, [RED, RUST]);
    expect(facing(HERE)).toEqual(facing(2));
    expect(facing(HERE)).not.toEqual(facing(THERE));
    expect([color(HERE), color(THERE)]).toEqual([RED, RUST]);
  });

  it("runs the colours of neighbouring planes together", () => {
    const { color } = pair(10, [RED, RUST]);
    expect(color(HERE)).toEqual(color(THERE));
    expect(color(HERE)[0]).toBeGreaterThan(RUST[0]);
    expect(color(HERE)[0]).toBeLessThan(RED[0]);
  });

  it("keeps the stripes of a towel, but still rounds it", () => {
    const { color, facing } = pair(10, [RED, CREAM]);
    expect([color(HERE), color(THERE)]).toEqual([RED, CREAM]);
    expect(facing(HERE)).toEqual(facing(THERE));
  });

  it("knows the edging of the coat's belt, and light and shade in a face", () => {
    const coat = pair(10, [RED, RUST], "coat");
    expect(coat.color(HERE)).not.toEqual(coat.color(THERE));
    const face = pair(10, [RED, CREAM], "face");
    expect(face.color(HERE)).toEqual(face.color(THERE));
  });

  it("leaves the paint and the light at each corner alone", () => {
    const { model } = pair(40, [RED, RUST]);
    for (let c = 0; c < 6; c++) expect([model.normal[c * 4 + 3], model.color[c * 4 + 3]]).toEqual([5, PAINTS.indexOf("cloth")]);
  });
});
