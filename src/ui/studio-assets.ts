export interface LivingLoopAsset {
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly durationS: number;
}

export interface MorphAsset {
  readonly url: string;
  readonly posterUrl: string;
  readonly bytes: number;
  readonly posterBytes?: number;
  readonly durationS: number;
}

export interface ParallaxPlaneAsset {
  readonly url: string;
  readonly depth: number;
  readonly bytes: number;
}

export interface ParallaxLocationAsset {
  readonly planes: readonly ParallaxPlaneAsset[];
}

export interface StemTrackAsset {
  readonly url: string;
  readonly bytes: number;
  readonly durationS: number;
}

export type StemName = "core" | "bright" | "dark" | "tension";
export type StingerKey = "wake_bright" | "wake_dark" | "wake_tie";
export type MorphKey = "fear_1_to_2" | "fear_2_to_3" | "transmute_starlight";

export interface StudioManifest {
  readonly version: number;
  readonly loops: Readonly<Record<string, LivingLoopAsset>>;
  readonly morphs: Readonly<Record<MorphKey, MorphAsset>>;
  readonly parallax: Readonly<Record<string, ParallaxLocationAsset>>;
  readonly stems: {
    readonly durationS: number;
    readonly loopStart: number;
    readonly loopEnd: number;
    readonly tracks: Readonly<Record<StemName, StemTrackAsset>>;
  };
  readonly stingers: Readonly<Record<StingerKey, StemTrackAsset>>;
}

const manifestModules = import.meta.glob<StudioManifest>("../assets/studio/manifest.json", {
  eager: true,
  import: "default",
});

const studioMediaModules = import.meta.glob<string>("../assets/studio/**/*.{webm,webp,ogg}", {
  eager: true,
  import: "default",
});

const MEDIA_BY_REL = new Map<string, string>();
for (const [assetPath, url] of Object.entries(studioMediaModules)) {
  const match = assetPath.match(/\/assets\/studio\/(.+)$/);
  if (match?.[1]) MEDIA_BY_REL.set(match[1], url);
}

function resolveEmbeddedUrl(rawUrl: string): string {
  const rel = rawUrl.replace(/^\.\/assets\//, "").replace(/^\.\//, "");
  return MEDIA_BY_REL.get(rel) ?? rawUrl;
}

function buildEmbeddedManifest(): StudioManifest | null {
  const raw = Object.values(manifestModules)[0];
  if (!raw || raw.version !== 1) return null;

  const loops: Record<string, LivingLoopAsset> = {};
  for (const [k, v] of Object.entries(raw.loops)) {
    loops[k] = { ...v, url: resolveEmbeddedUrl(v.url) };
  }

  const morphs = {} as Record<MorphKey, MorphAsset>;
  for (const k of ["fear_1_to_2", "fear_2_to_3", "transmute_starlight"] as const) {
    const v = raw.morphs[k];
    morphs[k] = {
      ...v,
      url: resolveEmbeddedUrl(v.url),
      posterUrl: resolveEmbeddedUrl(v.posterUrl),
    };
  }

  const parallax: Record<string, ParallaxLocationAsset> = {};
  for (const [loc, stack] of Object.entries(raw.parallax)) {
    parallax[loc] = {
      planes: stack.planes.map((p) => ({ ...p, url: resolveEmbeddedUrl(p.url) })),
    };
  }

  const tracks = {} as Record<StemName, StemTrackAsset>;
  for (const name of ["core", "bright", "dark", "tension"] as const) {
    const t = raw.stems.tracks[name];
    tracks[name] = { ...t, url: resolveEmbeddedUrl(t.url) };
  }

  const stingers = {} as Record<StingerKey, StemTrackAsset>;
  for (const key of ["wake_bright", "wake_dark", "wake_tie"] as const) {
    const s = raw.stingers[key];
    stingers[key] = { ...s, url: resolveEmbeddedUrl(s.url) };
  }

  return {
    version: raw.version,
    loops,
    morphs,
    parallax,
    stems: {
      durationS: raw.stems.durationS,
      loopStart: raw.stems.loopStart,
      loopEnd: raw.stems.loopEnd,
      tracks,
    },
    stingers,
  };
}

const EMBEDDED_MANIFEST = buildEmbeddedManifest();

let testOverride: StudioManifest | null | undefined = undefined;

/** Overrides manifest loading in unit tests without hitting disk/media. */
export function setStudioManifestForTest(manifest: StudioManifest | null | undefined): void {
  testOverride = manifest;
}

/** Returns the Vite-inlined studio manifest synchronously (used by sound-assets). */
export function embeddedStudioManifest(): StudioManifest | null {
  return EMBEDDED_MANIFEST;
}

/** Decodes a data: URL directly via Uint8Array.fromBase64/atob so file:// opens need zero fetch(). */
export async function urlToArrayBuffer(url: string): Promise<ArrayBuffer> {
  if (url.startsWith("data:")) {
    const comma = url.indexOf(",");
    const base64 = url.slice(comma + 1);
    const fromBase64 = (
      Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array }
    ).fromBase64;
    if (typeof fromBase64 === "function") {
      const bytes = fromBase64(base64);
      return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
        ? (bytes.buffer as ArrayBuffer)
        : (bytes.slice().buffer as ArrayBuffer);
    }
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
  return response.arrayBuffer();
}

/**
 * Returns the embedded studio manifest. Under Vitest without an explicit
 * `setStudioManifestForTest`, returns `null` so existing tests stay isolated.
 */
export function loadStudioManifest(): Promise<StudioManifest | null> {
  if (testOverride !== undefined) return Promise.resolve(testOverride);
  if (typeof process !== "undefined" && process.env?.VITEST) {
    return Promise.resolve(null);
  }
  return Promise.resolve(EMBEDDED_MANIFEST);
}

export interface LivingLoopEligibility {
  readonly faceUp: boolean;
  readonly onStage: boolean;
  readonly weightTier?: string | null;
  readonly transmuted?: boolean;
  readonly inspected?: boolean;
  readonly candidate?: boolean;
}

const HERO_LOOP_IDS = new Set(["fear:worst", "ally:angel", "ally:imag"]);

/** Returns the living WebM loop asset for an eligible face-up on-stage card, or null. */
export function livingLoopForCard(
  manifest: StudioManifest | null,
  cardId: string,
  eligibility: LivingLoopEligibility,
): LivingLoopAsset | null {
  if (!manifest || !eligibility.faceUp || !eligibility.onStage) return null;
  const eligible =
    HERO_LOOP_IDS.has(cardId) ||
    eligibility.weightTier === "apex" ||
    Boolean(eligibility.transmuted) ||
    Boolean(eligibility.inspected) ||
    Boolean(eligibility.candidate);
  if (!eligible) return null;
  const stem = cardId.replaceAll(":", "_");
  return manifest.loops[stem] ?? null;
}

export function morphForEvent(
  manifest: StudioManifest | null,
  kind: MorphKey,
): MorphAsset | null {
  if (!manifest) return null;
  return manifest.morphs[kind] ?? null;
}

export function parallaxForLocation(
  manifest: StudioManifest | null,
  contentId: string | null | undefined,
): ParallaxLocationAsset | null {
  if (!manifest || !contentId) return null;
  return manifest.parallax[contentId] ?? null;
}
