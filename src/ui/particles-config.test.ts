import { describe, expect, it } from "vitest";
import {
  buildAbilityWakeSparks,
  buildFearAuraEmitter,
  buildFearDissolveBurst,
  buildFearEscapeBurst,
  buildFearStageOptions,
  buildImagTransmuteBurst,
  buildLocationFlakeBurst,
  buildMemoryRibbonPath,
  buildOverlayBaseOptions,
  buildSkyOptions,
  buildUnlockRoomBurst,
  cardRibbonTone,
  resolveSkyProfile,
} from "./particles-config";

function extractColors(options: unknown): string[] {
  const found: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value)) {
      found.push(value.toLowerCase());
    } else if (Array.isArray(value)) {
      value.forEach(visit);
    } else if (value && typeof value === "object") {
      Object.values(value).forEach(visit);
    }
  };
  visit(options);
  return found;
}

describe("tsParticles Starry Night sky configurations", () => {
  it("selects distinct location-reactive sky profiles and only mists Dormitory while uncertain", () => {
    expect(resolveSkyProfile({ atmo: "heaven", locationId: "heaven" })).toBe("halo");
    expect(resolveSkyProfile({ atmo: "bright", locationId: "home" })).toBe("halo");
    expect(resolveSkyProfile({ atmo: "hell", locationId: "hell" })).toBe("ember");
    expect(resolveSkyProfile({ atmo: "uncertain", locationId: "dorm" })).toBe("mist");
    // Once Dormitory resolves bright or dark, it leaves mist mode.
    expect(resolveSkyProfile({ atmo: "bright", locationId: "dorm" })).toBe("night");
    expect(resolveSkyProfile({ atmo: "dark", locationId: "dorm" })).toBe("night");
    expect(resolveSkyProfile({ atmo: "none", locationId: null })).toBe("night");
  });

  it("uses simplexNoise path and trail effect with non-fullscreen transparent canvas", () => {
    const night = buildSkyOptions({ atmo: "none", locationId: null });
    expect(night.fullScreen).toEqual({ enable: false });
    expect(night.particles?.move?.path?.enable).toBe(true);
    expect(night.particles?.move?.path?.generator).toBe("simplexNoise");
    expect(night.particles?.effect).toMatchObject({ type: "trail" });

    const colors = extractColors(night.particles?.paint);
    expect(colors).not.toContain("#000000");
    expect(colors.length).toBeGreaterThanOrEqual(3);
  });

  it("shifts turbulence, direction, halo emitters, and palette across Heaven/Home, Hell, and Dormitory", () => {
    const halo = buildSkyOptions({ atmo: "heaven", locationId: "heaven" });
    const ember = buildSkyOptions({ atmo: "hell", locationId: "hell" });
    const mist = buildSkyOptions({ atmo: "uncertain", locationId: "dorm" });

    // Hell rises upward faster with warm ember hues.
    expect(ember.particles?.move?.direction).toBe("top");
    const emberSpeed = ember.particles?.move?.speed as { min: number; max: number };
    const haloSpeed = halo.particles?.move?.speed as { min: number; max: number };
    expect(emberSpeed.max).toBeGreaterThan(haloSpeed.max);
    expect(extractColors(ember.particles?.paint)).toContain("#ff5a3c");

    // Heaven/Home adds concentric golden starlight halo emitters on the perimeter.
    expect(extractColors(halo.particles?.paint)).toContain("#ffd36a");
    expect(Array.isArray(halo.emitters) && halo.emitters.length).toBe(4);

    // Dormitory drifts slowly as pale mist.
    const mistOpacity = (mist.particles?.opacity as { value: { max: number } }).value.max;
    expect(mistOpacity).toBeLessThanOrEqual(0.32);
    expect(extractColors(mist.particles?.paint)).toContain("#d9d3e6");
  });

  it("configures overlay and Fear stage containers with fullScreen disabled and active emitters", () => {
    const overlay = buildOverlayBaseOptions();
    expect(overlay.fullScreen).toEqual({ enable: false });
    expect(overlay.particles?.number?.value).toBe(0);

    const emitter = buildFearAuraEmitter({ x: 400, y: 120, w: 160, h: 240 }, { w: 1880, h: 900 }, 2);
    const fearStage = buildFearStageOptions(emitter);
    expect(fearStage.fullScreen).toEqual({ enable: false });
    expect(Array.isArray(fearStage.emitters) && fearStage.emitters).toHaveLength(1);
  });
});

describe("tsParticles mechanic choreographies", () => {
  const cardBox = { x: 400, y: 200, w: 160, h: 240 };
  const locBox = { x: 420, y: 460, w: 336, h: 208 };
  const memBox = { x: 1600, y: 600, w: 160, h: 240 };
  const stageSize = { w: 1880, h: 900 };

  it("builds Imaginary Friend's violet border peel-off and contracting cadmium-gold spiral dashes", () => {
    const burst = buildImagTransmuteBurst(cardBox);
    const outward = burst.filter((p) => p.shape === "circle");
    const inward = burst.filter((p) => p.shape === "line");
    expect(outward.length).toBeGreaterThanOrEqual(16);
    expect(inward.length).toBeGreaterThanOrEqual(20);

    const cx = cardBox.x + cardBox.w / 2;
    const cy = cardBox.y + cardBox.h / 2;
    for (const p of outward) {
      expect((p.x - cx) * p.vx + (p.y - cy) * p.vy).toBeGreaterThan(0);
    }
    // Spiral arms contract radially toward card center over time.
    const firstDist = Math.hypot(inward[0]!.x - cx, inward[0]!.y - cy);
    const lastDist = Math.hypot(inward[inward.length - 1]!.x - cx, inward[inward.length - 1]!.y - cy);
    expect(lastDist).toBeLessThan(firstDist * 0.45);
    for (const p of inward) {
      expect((p.x - cx) * p.vx + (p.y - cy) * p.vy).toBeLessThan(0);
      expect(["#ffd36a", "#ffdf8b", "#fff2d6"]).toContain(p.color.toLowerCase());
    }
  });

  it("builds curved memory ribbons with concentric splash rings and Make Peace mid-flight silver bleach", () => {
    const bright = buildMemoryRibbonPath(cardBox, memBox, "bright", false);
    const dark = buildMemoryRibbonPath(cardBox, memBox, "dark", false);
    const peace = buildMemoryRibbonPath(cardBox, memBox, "dark", true);

    expect(bright.samples.length).toBeGreaterThanOrEqual(16);
    // Concentric double-ring splash has two distinct arrival timings.
    const splashDelays = new Set(bright.splash.map((p) => p.delayMs));
    expect(splashDelays.size).toBe(2);
    expect(bright.samples[0]!.color.toLowerCase()).toBe("#ffd36a");
    expect(dark.samples[0]!.color.toLowerCase()).toBe("#9d8ad9");

    // Make Peace begins twilight-violet and bleaches into weightless pale-silver dust mid-flight.
    expect(peace.samples[0]!.color.toLowerCase()).toBe("#9d8ad9");
    const late = peace.samples[peace.samples.length - 1]!;
    expect(["#e6e8f4", "#f5f7ff", "#d8deee"]).toContain(late.color.toLowerCase());

    // Ribbon arches above the straight chord between source and Memory.
    const mid = bright.samples[Math.floor(bright.samples.length / 2)]!;
    const chordMidY = (cardBox.y + cardBox.h / 2 + memBox.y + memBox.h / 2) / 2;
    expect(mid.y).toBeLessThan(chordMidY - 12);

    const fresh = {
      origV: 1,
      altered: {
        pacified: false,
        drained: false,
        transmuted: false,
        embraced: false,
        repressed: false,
        fragile: false,
        anchored: false,
      },
    };
    expect(cardRibbonTone({ id: "bmem:0", contentId: "0", kind: "bmem", name: "", v: 1, text: "", seen: true, ...fresh })).toBe("bright");
    expect(cardRibbonTone({ id: "dmem:0", contentId: "0", kind: "dmem", name: "", v: 1, text: "", seen: true, ...fresh })).toBe("dark");
    expect(cardRibbonTone({ id: "loc:dorm", contentId: "dorm", kind: "loc", name: "", v: 1, text: "", seen: true, tone: "?", ...fresh })).toBe("uncertain");
  });

  it("flakes elongated upward paint-stroke fragments along a banished Location's edges", () => {
    const flakes = buildLocationFlakeBurst(locBox, "bright");
    expect(flakes.length).toBeGreaterThanOrEqual(20);
    for (const flake of flakes) {
      expect(flake.shape).toBe("line");
      expect(flake.vy).toBeLessThan(0);
      const onHorizEdge = Math.abs(flake.y - locBox.y) <= 10 || Math.abs(flake.y - (locBox.y + locBox.h)) <= 10;
      const onVertEdge = Math.abs(flake.x - locBox.x) <= 10 || Math.abs(flake.x - (locBox.x + locBox.w)) <= 10;
      expect(onHorizEdge || onVertEdge).toBe(true);
    }
  });

  it("escalates YOUR WORST FEAR localized dread emitter across appearances 1, 2, and 3 (values 15, 17, 19)", () => {
    const tier1 = buildFearAuraEmitter(cardBox, stageSize, 1);
    const tier2 = buildFearAuraEmitter(cardBox, stageSize, 2);
    const tier3 = buildFearAuraEmitter(cardBox, stageSize, 3);

    expect(tier1.name).toBe("fear-aura");
    expect(Number(tier3.rate?.quantity)).toBeGreaterThan(Number(tier1.rate?.quantity));
    expect(Number(tier3.rate?.delay)).toBeLessThanOrEqual(Number(tier1.rate?.delay));
    expect(Number(tier2.rate?.quantity)).toBeGreaterThanOrEqual(Number(tier1.rate?.quantity));
    const expectedX = ((cardBox.x + cardBox.w / 2) / stageSize.w) * 100;
    expect(Number(tier1.position?.x)).toBeCloseTo(expectedX, 1);
  });

  it("shatters Fear into radiant gold sparks on escape and dissolves into harmless ash on 4th appearance without star polygons", () => {
    const escape = buildFearEscapeBurst(cardBox);
    const dissolve = buildFearDissolveBurst(cardBox);
    const room = buildUnlockRoomBurst({ x: 1620, y: 16, w: 200, h: 240 });
    const wake = buildAbilityWakeSparks(cardBox);

    expect(escape.some((p) => p.color.toLowerCase() === "#ffd36a")).toBe(true);
    expect(escape.some((p) => p.color.toLowerCase() === "#b82d46")).toBe(true);
    expect(dissolve.every((p) => p.vy < 0)).toBe(true);
    expect(dissolve.some((p) => p.color.toLowerCase() === "#c2c6da")).toBe(true);
    expect(dissolve.some((p) => p.color.toLowerCase() === "#ff5a3c")).toBe(false);

    // Starlight instead of star glyphs (docs/STARRY-NIGHT.md): only circle/line strokes.
    for (const p of [...escape, ...dissolve, ...room, ...wake]) {
      expect(["circle", "line"]).toContain(p.shape);
    }

    // Wake sparks progress over time around all four sides of the ability card.
    const delays = wake.map((p) => p.delayMs);
    expect(Math.max(...delays)).toBeGreaterThan(100);
    expect(wake.some((p) => Math.abs(p.y - cardBox.y) <= 6)).toBe(true);
    expect(wake.some((p) => Math.abs(p.y - (cardBox.y + cardBox.h)) <= 6)).toBe(true);
    expect(wake.some((p) => Math.abs(p.x - cardBox.x) <= 6)).toBe(true);
    expect(wake.some((p) => Math.abs(p.x - (cardBox.x + cardBox.w)) <= 6)).toBe(true);
  });
});
