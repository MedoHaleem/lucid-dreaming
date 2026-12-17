import { describe, expect, it } from "vitest";
import {
  buildAbilityWakeSparks,
  buildFearAuraEmitter,
  buildFearDissolveBurst,
  buildFearEscapeBurst,
  buildImagTransmuteBurst,
  buildLocationFlakeBurst,
  buildMemoryRibbonPath,
  buildOverlayBaseOptions,
  buildSkyOptions,
  buildUnlockRoomBurst,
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
  it("selects distinct location-reactive sky profiles for heaven/home, hell, uncertain/dorm, and default night", () => {
    expect(resolveSkyProfile({ lean: "neutral", atmo: "heaven", locationId: "heaven" })).toBe("halo");
    expect(resolveSkyProfile({ lean: "bright", atmo: "bright", locationId: "home" })).toBe("halo");
    expect(resolveSkyProfile({ lean: "dark", atmo: "hell", locationId: "hell" })).toBe("ember");
    expect(resolveSkyProfile({ lean: "neutral", atmo: "uncertain", locationId: "dorm" })).toBe("mist");
    expect(resolveSkyProfile({ lean: "neutral", atmo: "none", locationId: null })).toBe("night");
  });

  it("uses simplexNoise path and trail effect with non-fullscreen transparent canvas", () => {
    const night = buildSkyOptions({ lean: "neutral", atmo: "none", locationId: null });
    expect(night.fullScreen).toEqual({ enable: false });
    expect(night.particles?.move?.path?.enable).toBe(true);
    expect(night.particles?.move?.path?.generator).toBe("simplexNoise");
    expect(night.particles?.effect).toMatchObject({ type: "trail" });

    const colors = extractColors(night.particles?.paint);
    // Prussian blue, cobalt, and pale ochre palette — never flat black.
    expect(colors).not.toContain("#000000");
    expect(colors.length).toBeGreaterThanOrEqual(3);
  });

  it("shifts turbulence, direction, and palette across Heaven/Home, Hell, and Dormitory", () => {
    const halo = buildSkyOptions({ lean: "bright", atmo: "heaven", locationId: "heaven" });
    const ember = buildSkyOptions({ lean: "dark", atmo: "hell", locationId: "hell" });
    const mist = buildSkyOptions({ lean: "neutral", atmo: "uncertain", locationId: "dorm" });

    // Hell rises upward faster with warm ember hues.
    expect(ember.particles?.move?.direction).toBe("top");
    const emberSpeed = ember.particles?.move?.speed as { min: number; max: number };
    const haloSpeed = halo.particles?.move?.speed as { min: number; max: number };
    expect(emberSpeed.max).toBeGreaterThan(haloSpeed.max);
    expect(extractColors(ember.particles?.paint)).toContain("#ff5a3c");

    // Heaven/Home features luminous gold halos.
    expect(extractColors(halo.particles?.paint)).toContain("#ffd36a");

    // Dormitory drifts slowly as pale mist.
    const mistOpacity = (mist.particles?.opacity as { value: { max: number } }).value.max;
    expect(mistOpacity).toBeLessThanOrEqual(0.32);
    expect(extractColors(mist.particles?.paint)).toContain("#d9d3e6");
  });

  it("configures the overlay container with zero idle particles and fullScreen disabled", () => {
    const overlay = buildOverlayBaseOptions();
    expect(overlay.fullScreen).toEqual({ enable: false });
    expect(overlay.particles?.number?.value).toBe(0);
  });
});

describe("tsParticles mechanic choreographies", () => {
  const cardBox = { x: 400, y: 200, w: 160, h: 240 };
  const locBox = { x: 420, y: 460, w: 336, h: 208 };
  const memBox = { x: 1600, y: 600, w: 160, h: 240 };
  const stageSize = { w: 1880, h: 900 };

  it("builds Imaginary Friend's dual-phase violet peel-off and inward cadmium-gold spiral", () => {
    const burst = buildImagTransmuteBurst(cardBox);
    const outward = burst.filter((p) => p.phase === "peel");
    const inward = burst.filter((p) => p.phase === "swirl");
    expect(outward.length).toBeGreaterThanOrEqual(14);
    expect(inward.length).toBeGreaterThanOrEqual(16);

    const cx = cardBox.x + cardBox.w / 2;
    const cy = cardBox.y + cardBox.h / 2;
    // Outward violet flecks velocity points away from card center.
    for (const p of outward) {
      const dot = (p.x - cx) * p.vx + (p.y - cy) * p.vy;
      expect(dot).toBeGreaterThan(0);
    }
    // Inward cadmium-gold dashes curve inward toward card center.
    for (const p of inward) {
      const dot = (p.x - cx) * p.vx + (p.y - cy) * p.vy;
      expect(dot).toBeLessThan(0);
      expect(["#ffd36a", "#ffdf8b", "#fff2d6"]).toContain(p.color.toLowerCase());
    }
  });

  it("builds curved memory ribbons for bright, dark, and Make Peace bleached transfers", () => {
    const bright = buildMemoryRibbonPath(cardBox, memBox, "bright", false);
    const dark = buildMemoryRibbonPath(cardBox, memBox, "dark", false);
    const peace = buildMemoryRibbonPath(cardBox, memBox, "dark", true);

    expect(bright.samples.length).toBeGreaterThanOrEqual(12);
    expect(bright.splash.length).toBeGreaterThanOrEqual(10);
    expect(bright.samples[0]!.color.toLowerCase()).toBe("#ffd36a");
    expect(dark.samples[0]!.color.toLowerCase()).toBe("#9d8ad9");

    // Make Peace begins twilight-violet and bleaches into weightless pale-silver dust mid-flight.
    expect(peace.samples[0]!.color.toLowerCase()).toBe("#9d8ad9");
    const late = peace.samples[peace.samples.length - 1]!;
    expect(["#e6e8f4", "#f5f7ff", "#d8deee"]).toContain(late.color.toLowerCase());

    // Ribbon arches smoothly above the straight chord between source and Memory.
    const mid = bright.samples[Math.floor(bright.samples.length / 2)]!;
    const chordMidY = (cardBox.y + cardBox.h / 2 + memBox.y + memBox.h / 2) / 2;
    expect(mid.y).toBeLessThan(chordMidY - 12);
  });

  it("flakes elongated upward paint-stroke fragments along a banished Location's edges", () => {
    const flakes = buildLocationFlakeBurst(locBox, "bright");
    expect(flakes.length).toBeGreaterThanOrEqual(20);
    for (const flake of flakes) {
      expect(flake.shape).toBe("line");
      expect(flake.vy).toBeLessThan(0); // drifts upward like flaking oil paint
      // Spawned near one of the four edges of the location card.
      const onHorizEdge = Math.abs(flake.y - locBox.y) <= 10 || Math.abs(flake.y - (locBox.y + locBox.h)) <= 10;
      const onVertEdge = Math.abs(flake.x - locBox.x) <= 10 || Math.abs(flake.x - (locBox.x + locBox.w)) <= 10;
      expect(onHorizEdge || onVertEdge).toBe(true);
    }
  });

  it("escalates YOUR WORST FEAR localized dread emitter across appearances 1, 2, and 3 (values 11, 13, 15)", () => {
    const tier1 = buildFearAuraEmitter(cardBox, stageSize, 1);
    const tier2 = buildFearAuraEmitter(cardBox, stageSize, 2);
    const tier3 = buildFearAuraEmitter(cardBox, stageSize, 3);

    expect(tier1.name).toBe("fear-aura");
    expect(Number(tier3.rate?.quantity)).toBeGreaterThan(Number(tier1.rate?.quantity));
    expect(Number(tier3.rate?.delay)).toBeLessThanOrEqual(Number(tier1.rate?.delay));
    expect(Number(tier2.rate?.quantity)).toBeGreaterThanOrEqual(Number(tier1.rate?.quantity));
    // Anchored at the fear card's percentage center inside the stage.
    const expectedX = ((cardBox.x + cardBox.w / 2) / stageSize.w) * 100;
    expect(Number(tier1.position?.x)).toBeCloseTo(expectedX, 1);
  });

  it("shatters Fear outward into radiant gold sparks on escape and dissolves into harmless ash on 4th appearance", () => {
    const escape = buildFearEscapeBurst(cardBox);
    const dissolve = buildFearDissolveBurst(cardBox);

    expect(escape.some((p) => p.color.toLowerCase() === "#ffd36a")).toBe(true);
    expect(escape.some((p) => p.color.toLowerCase() === "#b82d46")).toBe(true);
    expect(dissolve.length).toBeGreaterThanOrEqual(24);
    // 4th appearance dissolves into pale drifting ash, not harsh crimson embers.
    expect(dissolve.every((p) => p.vy < 0)).toBe(true);
    expect(dissolve.some((p) => p.color.toLowerCase() === "#c2c6da")).toBe(true);
    expect(dissolve.some((p) => p.color.toLowerCase() === "#ff5a3c")).toBe(false);
  });

  it("emits an expanding lantern-gold ring for Locked Room and traces all four frame edges on ability wake", () => {
    const room = buildUnlockRoomBurst({ x: 1620, y: 16, w: 200, h: 240 });
    expect(room.length).toBeGreaterThanOrEqual(24);
    expect(room.every((p) => ["#ffd36a", "#ffdf8b", "#fff4d2", "#e5b459"].includes(p.color.toLowerCase()))).toBe(true);

    const wake = buildAbilityWakeSparks(cardBox);
    expect(wake.length).toBeGreaterThanOrEqual(24);
    // Cascade progresses over time around all four sides of the ability card.
    const delays = wake.map((p) => p.delayMs);
    expect(Math.max(...delays)).toBeGreaterThan(100);
    const topEdge = wake.some((p) => Math.abs(p.y - cardBox.y) <= 6);
    const bottomEdge = wake.some((p) => Math.abs(p.y - (cardBox.y + cardBox.h)) <= 6);
    const leftEdge = wake.some((p) => Math.abs(p.x - cardBox.x) <= 6);
    const rightEdge = wake.some((p) => Math.abs(p.x - (cardBox.x + cardBox.w)) <= 6);
    expect(topEdge && bottomEdge && leftEdge && rightEdge).toBe(true);
  });
});
