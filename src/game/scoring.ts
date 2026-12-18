import type { ContestResult, ScoreView } from "./types";
import type { DreamZones } from "./zones";

interface ContestDefinition {
  title: string;
  brightLabel: string;
  darkLabel: string;
}

const CONTESTS: readonly ContestDefinition[] = [
  {
    title: "Allies and enemies",
    brightLabel: "allies",
    darkLabel: "enemies",
  },
  {
    title: "Memories",
    brightLabel: "bright memories",
    darkLabel: "dark memories",
  },
  {
    title: "Places",
    brightLabel: "bright places",
    darkLabel: "dark places",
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
  const brightCounts = [0, 0, 0];
  const darkCounts = [0, 0, 0];

  for (const card of memory) {
    const alignment = zones.alignmentOf(card.id);
    if (alignment === "bright") bright += card.v;
    else if (alignment === "dark" || alignment === "fear") dark += card.v;

    switch (card.kind) {
      case "ally":
        brightCounts[0] += 1;
        break;
      case "enemy":
        darkCounts[0] += 1;
        break;
      case "bmem":
        brightCounts[1] += 1;
        break;
      case "dmem":
        darkCounts[1] += 1;
        break;
      case "loc":
        if (alignment === "bright") brightCounts[2] += 1;
        else if (alignment === "dark") darkCounts[2] += 1;
        break;
    }
  }

  const contests: ContestResult[] = CONTESTS.map((contest, index) => {
    const brightCount = brightCounts[index]!;
    const darkCount = darkCounts[index]!;
    if (brightCount > darkCount) bright += 5;
    if (darkCount > brightCount) dark += 5;
    const bonus = brightCount > darkCount ? "Bright +5" : darkCount > brightCount ? "Dark +5" : "Tie, no bonus";
    return {
      title: contest.title,
      brightLabel: contest.brightLabel,
      darkLabel: contest.darkLabel,
      brightCount,
      darkCount,
      bonusLine: `${contest.title}: ${brightCount} ${contest.brightLabel}, ${darkCount} ${contest.darkLabel}. ${bonus}`,
    };
  });

  return {
    bright,
    dark,
    title: bright > dark ? "You wake at peace" : dark > bright ? "You wake troubled" : "You wake unsure",
    contests,
    bonusLines: contests.map((contest) => contest.bonusLine),
  };
}
