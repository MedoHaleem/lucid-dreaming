/**
 * Hand-drawn vector ornaments for the Starry Night design language.
 *
 * Bright cards carry a concentric sun/star sigil; dark cards carry a crescent
 * and cypress-flame sigil. The stage uses the same shapes at architectural
 * scale, plus cypress silhouettes that frame the peripheral HUD.
 */

export type CardMotif = "sun" | "crescent" | "eclipse" | "lucid" | "mist";

const SUN_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<circle cx="12" cy="12" r="8.7" fill="none" stroke="currentColor" stroke-width="1.05" opacity=".62"/>' +
  '<circle cx="12" cy="12" r="5.6" fill="none" stroke="currentColor" stroke-width="1.35" stroke-dasharray="1.6 2.2"/>' +
  '<circle cx="12" cy="12" r="2.25" fill="currentColor"/>' +
  '<path d="M12 1.4v2.4M12 20.2v2.4M1.4 12h2.4M20.2 12h2.4M4.5 4.5l1.7 1.7M17.8 17.8l1.7 1.7M19.5 4.5l-1.7 1.7M6.2 17.8l-1.7 1.7" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".82"/>' +
  "</svg>";

const CRESCENT_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<path d="M16.5 2.3a9 9 0 1 0 5.2 16A10.2 10.2 0 0 1 16.5 2.3Z" fill="currentColor" opacity=".93"/>' +
  '<path d="M5.2 22.2c1.8-3.8.6-6 3-9.3 1.7 2.8.8 4.8 2.5 7.4-1.5.6-2.3-.2-2.9-1.1-.9 1.6-1.5 2.4-2.6 3Z" fill="currentColor" opacity=".68"/>' +
  '<circle cx="18.7" cy="5.6" r=".85" fill="currentColor" opacity=".8"/>' +
  "</svg>";

const ECLIPSE_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<circle cx="12" cy="12" r="8.8" fill="none" stroke="currentColor" stroke-width="1.08" stroke-dasharray="1.2 2.3" opacity=".62"/>' +
  '<path d="M15.5 3.6a8.8 8.8 0 1 0 5 15A9.8 9.8 0 0 1 15.5 3.6Z" fill="currentColor"/>' +
  '<path d="M6.7 21.8c2-4.1.4-6.3 2.7-9.9 2.1 2.5 1 5.1 2.8 7.7-.8.7-2.1.3-2.9-1.2-.7 1.6-1.4 2.5-2.6 3.4Z" fill="currentColor" opacity=".62"/>' +
  "</svg>";

const LUCID_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".55"/>' +
  '<circle cx="12" cy="12" r="5.5" fill="none" stroke="currentColor" stroke-width="1.25" stroke-dasharray=".8 2"/>' +
  '<path d="M12 2.4l1.85 7.75L21.6 12l-7.75 1.85L12 21.6l-1.85-7.75L2.4 12l7.75-1.85Z" fill="currentColor"/>' +
  '<circle cx="12" cy="12" r="1.5" fill="currentColor" opacity=".9"/>' +
  "</svg>";

const MIST_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
  '<path d="M3.2 9.3c3.4-4 7.2-4.5 10.2-2.3 2.2 1.6 4 1.9 7.2.1M3 13.4c3.7-2.3 7-2.2 9.8.1 2 1.6 4.2 2 8 .2M4.8 17.8c2.9-1.7 5.6-1.4 7.6.3 1.6 1.3 3.4 1.5 5.5.7" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
  '<circle cx="17.8" cy="6.1" r="1.35" fill="currentColor" opacity=".8"/>' +
  "</svg>";

const SIGILS: Record<CardMotif, string> = {
  sun: SUN_SVG,
  crescent: CRESCENT_SVG,
  eclipse: ECLIPSE_SVG,
  lucid: LUCID_SVG,
  mist: MIST_SVG,
};

export function cardSigilMarkup(motif: CardMotif): string {
  return `<span class="sigil sigil-${motif}" aria-hidden="true">${SIGILS[motif]}</span>`;
}

/**
 * Eight moon phases laid out on the astrolabe's lunar orbit. Each glyph is
 * drawn around its own origin so the parent transform can point the lit limb
 * outward. All shapes are fill-only (no background-coloured cut-outs), which
 * keeps the phases legible over the painted sky.
 */
const ASTROLABE_MOON_PHASES: readonly string[] = [
  // New moon: a thin ring and a spark of earthshine.
  '<circle r="8.4" fill="none" stroke="currentColor" stroke-width="1.2"/><circle r="1.5" fill="currentColor" opacity=".55"/>',
  // Waxing crescent (lit on the right).
  '<path d="M 0 -8.4 A 8.4 8.4 0 0 1 0 8.4 A 6.4 8.4 0 0 1 0 -8.4 Z" fill="currentColor"/>',
  // First quarter.
  '<path d="M 0 -8.4 A 8.4 8.4 0 0 1 0 8.4 Z" fill="currentColor"/>',
  // Waxing gibbous.
  '<path d="M 0 -8.4 A 8.4 8.4 0 0 1 0 8.4 A 6.4 8.4 0 0 0 0 -8.4 Z" fill="currentColor"/>',
  // Full moon.
  '<circle r="8.4" fill="currentColor"/>',
  // Waning gibbous.
  '<path d="M 0 -8.4 A 8.4 8.4 0 0 0 0 8.4 A 6.4 8.4 0 0 1 0 -8.4 Z" fill="currentColor"/>',
  // Last quarter.
  '<path d="M 0 -8.4 A 8.4 8.4 0 0 0 0 8.4 Z" fill="currentColor"/>',
  // Waning crescent (lit on the left).
  '<path d="M 0 -8.4 A 8.4 8.4 0 0 0 0 8.4 A 6.4 8.4 0 0 0 0 -8.4 Z" fill="currentColor"/>',
];

/**
 * Inline sacred-geometry astrolabe / armillary sphere. Concentric dotted
 * rings, an orbit-tick ruler, inclined armillary bands and eight moon phases
 * sit on the outer rim, leaving the central Dream Scene lane empty (CSS also
 * masks a soft hole over the middle). The board advances it by a notch each
 * round in spec-atmosphere.css and it stays static under reduced motion.
 */
function astrolabeMarkup(): string {
  const centre = 400;
  const ticks: string[] = [];
  for (let index = 0; index < 72; index += 1) {
    const major = index % 6 === 0;
    const inner = major ? 356 : 372;
    const outer = major ? 388 : 382;
    const angle = index * 5;
    ticks.push(
      `<line x1="${centre}" y1="${centre - outer}" x2="${centre}" y2="${centre - inner}" transform="rotate(${angle} ${centre} ${centre})"/>`,
    );
  }
  const moons = ASTROLABE_MOON_PHASES.map((phase, index) => {
    const angle = -90 + index * 45;
    const radians = (angle * Math.PI) / 180;
    const x = (centre + Math.cos(radians) * 314).toFixed(1);
    const y = (centre + Math.sin(radians) * 314).toFixed(1);
    return (
      `<g class="astrolabe__moon astrolabe__moon--${index}" transform="translate(${x} ${y}) rotate(${angle})">` +
      `${phase}</g>`
    );
  }).join("");

  return (
    '<svg class="astrolabe" viewBox="0 0 800 800" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">' +
    '<g class="astrolabe__rings" fill="none" stroke="currentColor" stroke-linecap="round">' +
    '<circle class="astrolabe__ring astrolabe__ring--outer" cx="400" cy="400" r="390" stroke-width="1.5" stroke-dasharray="1 7.5"/>' +
    '<circle class="astrolabe__ring" cx="400" cy="400" r="368" stroke="#9db4ff" stroke-width="1" opacity=".62"/>' +
    '<circle class="astrolabe__ring astrolabe__ring--ecliptic" cx="400" cy="400" r="342" stroke-width="1.15" stroke-dasharray="10 6 2 6"/>' +
    '<circle class="astrolabe__ring" cx="400" cy="400" r="326" stroke="#9db4ff" stroke-width="1.5" stroke-dasharray=".8 6.4"/>' +
    '<circle class="astrolabe__ring astrolabe__ring--inner" cx="400" cy="400" r="252" stroke-width="1" stroke-dasharray="3 11" opacity=".66"/>' +
    '<circle class="astrolabe__ring astrolabe__ring--inner" cx="400" cy="400" r="214" stroke="#9db4ff" stroke-width="1.25" stroke-dasharray=".8 8"/>' +
    "</g>" +
    '<g class="astrolabe__ticks" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round">' +
    ticks.join("") +
    "</g>" +
    '<g class="astrolabe__bands" fill="none" stroke="#9db4ff" stroke-width="1" opacity=".5">' +
    '<ellipse cx="400" cy="400" rx="354" ry="124" transform="rotate(-24 400 400)"/>' +
    '<ellipse cx="400" cy="400" rx="232" ry="86" transform="rotate(32 400 400)" stroke="currentColor" stroke-dasharray="4 9"/>' +
    "</g>" +
    '<g class="astrolabe__moons">' +
    moons +
    "</g>" +
    "</svg>"
  );
}

/** Static ornament layer placed inside #stage behind zones and cards. */
export function stageOrnamentsMarkup(): string {
  return (
    '<svg class="frame-swirls" viewBox="0 0 1100 900" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
    "<defs>" +
    '<linearGradient id="swirl-gold" x1="0" y1="0" x2="1" y2=".35">' +
    '<stop offset="0" stop-color="#f3cc7d" stop-opacity=".06"/>' +
    '<stop offset=".3" stop-color="#f8cf7b" stop-opacity=".52"/>' +
    '<stop offset=".64" stop-color="#d99d50" stop-opacity=".26"/>' +
    '<stop offset="1" stop-color="#f4bd62" stop-opacity=".04"/>' +
    "</linearGradient>" +
    '<linearGradient id="swirl-blue" x1="0" y1="1" x2="1" y2="0">' +
    '<stop offset="0" stop-color="#7797e5" stop-opacity=".06"/>' +
    '<stop offset=".42" stop-color="#6586da" stop-opacity=".42"/>' +
    '<stop offset=".76" stop-color="#8a7acb" stop-opacity=".25"/>' +
    '<stop offset="1" stop-color="#729bdc" stop-opacity=".03"/>' +
    "</linearGradient>" +
    "</defs>" +
    '<g fill="none" stroke-linecap="round" vector-effect="non-scaling-stroke">' +
    '<path d="M-24 248C42 142 152 72 280 64C362 59 426 84 464 134C494 174 462 220 410 226C358 232 320 196 338 160C352 132 392 128 412 151" stroke="url(#swirl-gold)" stroke-width="8" opacity=".76"/>' +
    '<path d="M32 72C92 154 24 248 52 346C76 430 36 480 20 540" stroke="url(#swirl-blue)" stroke-width="6" opacity=".72"/>' +
    '<path d="M1104 84C1010 102 984 180 924 200C860 222 808 196 786 152C770 120 790 86 826 82" stroke="url(#swirl-gold)" stroke-width="6" opacity=".74"/>' +
    '<path d="M1092 520C1020 560 1050 660 980 704C920 742 850 716 838 662C830 624 856 596 890 600C918 604 938 634 920 658" stroke="url(#swirl-blue)" stroke-width="7" opacity=".76"/>' +
    '<path d="M158 902C260 846 360 862 452 830C560 792 622 840 730 824C840 808 920 842 1010 800C1050 782 1090 786 1112 762" stroke="url(#swirl-gold)" stroke-width="7" opacity=".62"/>' +
    '<path d="M300 15C430 -7 540 27 620 18C710 7 790 10 862 37" stroke="url(#swirl-blue)" stroke-width="5" opacity=".62"/>' +
    '<path d="M-8 604C46 568 94 590 128 622C158 650 148 688 114 694" stroke="url(#swirl-gold)" stroke-width="4" stroke-dasharray="36 15 7 14" opacity=".52"/>' +
    '<path d="M994 314C1028 336 1042 388 1014 420C994 444 962 438 958 411" stroke="url(#swirl-gold)" stroke-width="3.5" stroke-dasharray="2 10 28 11" opacity=".55"/>' +
    "</g>" +
    "</svg>" +
    '<div class="starlight-halo halo-memory" aria-hidden="true"><i></i><i></i><i></i><i></i><b></b></div>' +
    '<svg class="cypress cypress-right" viewBox="0 0 240 900" preserveAspectRatio="xMaxYMax meet" aria-hidden="true" focusable="false">' +
    "<defs>" +
    '<linearGradient id="cypress-body" x1="0" y1="1" x2=".8" y2="0">' +
    '<stop offset="0" stop-color="#080c22"/>' +
    '<stop offset=".42" stop-color="#12193a"/>' +
    '<stop offset=".76" stop-color="#1e1d46"/>' +
    '<stop offset="1" stop-color="#30264d"/>' +
    "</linearGradient>" +
    '<linearGradient id="cypress-rim" x1="0" y1="0" x2="1" y2="0">' +
    '<stop offset="0" stop-color="#e5ad5d" stop-opacity="0"/>' +
    '<stop offset=".52" stop-color="#e5ad5d" stop-opacity=".34"/>' +
    '<stop offset="1" stop-color="#7e80c8" stop-opacity=".16"/>' +
    "</linearGradient>" +
    '<linearGradient id="cypress-shadow" x1="0" y1="1" x2="0" y2="0">' +
    '<stop offset="0" stop-color="#070b20"/>' +
    '<stop offset=".6" stop-color="#171a3d"/>' +
    '<stop offset="1" stop-color="#2a244c"/>' +
    "</linearGradient>" +
    "</defs>" +
    '<path d="M144 902C134 822 154 754 138 694C120 630 142 574 124 522C106 470 128 420 110 372C94 326 110 292 96 250C80 200 98 158 88 112C82 82 102 44 112 2C124 56 142 88 144 132C150 178 134 218 154 266C174 314 150 364 170 414C192 464 164 516 184 566C204 618 180 670 200 726C218 778 200 840 222 902Z" fill="url(#cypress-body)"/>' +
    '<path d="M98 115C64 168 84 222 58 280C40 322 58 358 40 400C84 370 68 322 100 278C126 242 106 192 122 146Z" fill="url(#cypress-shadow)"/>' +
    '<path d="M148 332C122 384 144 430 116 486C102 514 116 548 102 582C134 552 126 512 152 476C174 444 160 392 174 362Z" fill="url(#cypress-shadow)" opacity=".92"/>' +
    '<path d="M168 588C140 636 158 686 132 734C120 758 128 792 118 820C150 788 146 748 168 710C190 674 178 634 190 604Z" fill="url(#cypress-shadow)" opacity=".86"/>' +
    '<path d="M112 14C126 66 143 98 145 138C151 184 136 226 154 270C172 318 152 364 170 417C190 467 164 518 184 570" fill="none" stroke="url(#cypress-rim)" stroke-width="2.4" stroke-linecap="round"/>' +
    "</svg>" +
    '<svg class="cypress cypress-left" viewBox="0 0 280 320" preserveAspectRatio="xMinYMax meet" aria-hidden="true" focusable="false">' +
    "<defs>" +
    '<linearGradient id="cypress-left-body" x1="0" y1="1" x2=".9" y2="0">' +
    '<stop offset="0" stop-color="#080b20"/>' +
    '<stop offset=".52" stop-color="#161a3c"/>' +
    '<stop offset="1" stop-color="#32284f"/>' +
    "</linearGradient>" +
    "</defs>" +
    '<path d="M-16 322C20 288 12 250 42 216C64 190 58 152 82 128C76 160 92 178 80 212C68 242 96 260 78 286C70 296 72 312 70 322Z" fill="url(#cypress-left-body)"/>' +
    '<path d="M42 322C62 286 54 260 86 228C114 198 106 164 134 140C128 178 148 196 128 230C112 256 132 278 118 302C112 312 114 316 114 322Z" fill="url(#cypress-left-body)"/>' +
    '<path d="M112 322C134 290 132 266 160 242C186 220 182 196 206 184C200 212 216 228 192 252C172 272 184 288 170 322Z" fill="url(#cypress-left-body)" opacity=".9"/>' +
    '<path d="M82 132C74 170 94 188 80 225C70 252 94 265 80 290" fill="none" stroke="#d9a55d" stroke-opacity=".23" stroke-width="1.8" stroke-linecap="round"/>' +
    '<path d="M132 146C128 178 148 200 128 231C114 254 132 280 120 302" fill="none" stroke="#b6a8e0" stroke-opacity=".18" stroke-width="1.6" stroke-linecap="round"/>' +
    "</svg>" +
    '<div class="sky-wash" aria-hidden="true"></div>' +
    '<div class="atmo-bloom" aria-hidden="true"></div>' +
    astrolabeMarkup() +
    '<div class="film-grain" aria-hidden="true"></div>'
  );
}
