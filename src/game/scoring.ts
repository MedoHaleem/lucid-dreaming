import type { Card, ContestResult, ScoreView } from "./types";
import type { DreamZones } from "./zones";

interface ContestDefinition {
  title: string;
  brightLabel: string;
  darkLabel: string;
  isBright(card: Card, zones: DreamZones): boolean;
  isDark(card: Card, zones: DreamZones): boolean;
}

const CONTESTS: readonly ContestDefinition[] = [
  {
    title: "Allies and enemies",
    brightLabel: "allies",
    darkLabel: "enemies",
    isBright: (card) => card.kind === "ally",
    isDark: (card) => card.kind === "enemy",
  },
  {
    title: "Memories",
    brightLabel: "bright memories",
    darkLabel: "dark memories",
    isBright: (card) => card.kind === "bmem",
    isDark: (card) => card.kind === "dmem",
  },
  {
    title: "Places",
    brightLabel: "bright places",
    darkLabel: "dark places",
    isBright: (card, zones) => card.kind === "loc" && zones.alignmentOf(card.id) === "bright",
    isDark: (card, zones) => card.kind === "loc" && zones.alignmentOf(card.id) === "dark",
  },
];

/**
 * Scores a dream's memory. Card values and the three +5 contests meet here.
 * The result is plain data so both the waking screen and tests read one source.
 */
export function scoreDream(zones: DreamZones): ScoreView {
  const memory = zones.memoryCards();
  let bright = 0;
  let dark = 0;

  for (const card of memory) {
    const alignment = zones.alignmentOf(card.id);
    if (alignment === "bright") bright += card.v;
    else if (alignment === "dark" || alignment === "fear") dark += card.v;
  }

  const contests: ContestResult[] = [];
  for (const contest of CONTESTS) {
    const brightCount = memory.filter((card) => contest.isBright(card, zones)).length;
    const darkCount = memory.filter((card) => contest.isDark(card, zones)).length;
    if (brightCount > darkCount) bright += 5;
    if (darkCount > brightCount) dark += 5;
    const bonus = brightCount > darkCount ? "Bright +5" : darkCount > brightCount ? "Dark +5" : "Tie, no bonus";
    contests.push({
      title: contest.title,
      brightLabel: contest.brightLabel,
      darkLabel: contest.darkLabel,
      brightCount,
      darkCount,
      bonusLine: `${contest.title}: ${brightCount} ${contest.brightLabel}, ${darkCount} ${contest.darkLabel}. ${bonus}`,
    });
  }

  return {
    bright,
    dark,
    title: bright > dark ? "You wake at peace" : dark > bright ? "You wake troubled" : "You wake unsure",
    contests,
    bonusLines: contests.map((contest) => contest.bonusLine),
  };
}
