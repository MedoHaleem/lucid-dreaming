import { terrorContestIndex } from "./expansion";
import { wakingTitleFor, type Alignment, type CardView, type ContestResult, type ScoreView } from "./types";
import type { DreamZones } from "./zones";

export interface ScoreOptions {
  /** Depth V rule: tied contests award +5 to Dark instead of no bonus. */
  darkWinsTies?: boolean;
}

export interface TallyOptions extends ScoreOptions {
  /** Card id whose value counts as 0 (used by Make Peace target previews). */
  zeroUid?: string | null;
  /** Card ids whose values count as 0 (previewing multiple pacified cards). */
  zeroUids?: readonly string[];
  /** Preview-only value replacements (e.g. half-value Embrace or waking allies). */
  valueOverrides?: Readonly<Record<string, number>>;
}

export interface ContestTally {
  brightValues: number;
  darkValues: number;
  brightCounts: [number, number, number];
  darkCounts: [number, number, number];
  /** +5 when bright wins, -5 when dark wins, 0 on a tie (bright perspective). */
  bonuses: [number, number, number];
  /** True when the contest tied and `darkWinsTies` awarded +5 to Dark. */
  tieToDark: [boolean, boolean, boolean];
  brightTotal: number;
  darkTotal: number;
}

const SINGULAR: Readonly<Record<string, string>> = {
  allies: "ally",
  enemies: "enemy",
  memories: "memory",
  places: "place",
};

/** A number with one of the contest labels: "2 bright memories", but "1 bright memory". */
export function countOf(count: number, label: string): string {
  return `${count} ${count === 1 ? label.replace(/\w+$/, (noun) => SINGULAR[noun] ?? noun) : label}`;
}

export type ScorableCard = Pick<CardView, "id" | "kind" | "contentId" | "v" | "tone">;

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

function cardAlignment(card: Pick<ScorableCard, "kind" | "tone">): Alignment {
  if (card.kind === "fear") return "fear";
  if (card.kind === "loc") {
    return card.tone === "b" ? "bright" : card.tone === "d" ? "dark" : "uncertain";
  }
  return card.kind === "ally" || card.kind === "bmem" ? "bright" : "dark";
}

/** Shared scoring & contest/tie tally used by both `scoreDream()` and `preview.ts`. */
export function tallyContests(
  cards: readonly ScorableCard[],
  options: TallyOptions = {},
): ContestTally {
  const brightCounts: [number, number, number] = [0, 0, 0];
  const darkCounts: [number, number, number] = [0, 0, 0];
  let brightValues = 0;
  let darkValues = 0;

  for (const card of cards) {
    const override = options.valueOverrides?.[card.id];
    const value =
      override !== undefined
        ? override
        : card.id === options.zeroUid || options.zeroUids?.includes(card.id)
          ? 0
          : card.v;
    const alignment = cardAlignment(card);
    if (alignment === "bright") brightValues += value;
    else if (alignment === "dark" || alignment === "fear") darkValues += value;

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
      case "terror": {
        const contestIndex = terrorContestIndex(card);
        if (contestIndex !== null) darkCounts[contestIndex] += 1;
        break;
      }
      case "loc":
        if (alignment === "bright") brightCounts[2] += 1;
        else if (alignment === "dark") darkCounts[2] += 1;
        break;
      case "fear":
        break;
    }
  }

  const bonuses: [number, number, number] = [0, 0, 0];
  const tieToDark: [boolean, boolean, boolean] = [false, false, false];
  let brightTotal = brightValues;
  let darkTotal = darkValues;

  for (let index = 0; index < 3; index++) {
    const brightCount = brightCounts[index]!;
    const darkCount = darkCounts[index]!;
    if (brightCount > darkCount) {
      bonuses[index] = 5;
      brightTotal += 5;
    } else if (darkCount > brightCount) {
      bonuses[index] = -5;
      darkTotal += 5;
    } else if (options.darkWinsTies) {
      bonuses[index] = -5;
      tieToDark[index] = true;
      darkTotal += 5;
    }
  }

  return {
    brightValues,
    darkValues,
    brightCounts,
    darkCounts,
    bonuses,
    tieToDark,
    brightTotal,
    darkTotal,
  };
}

/**
 * Scores a dream's memory. Card values and the three +5 contests meet here.
 * The result is plain data so both the waking screen and tests read one source.
 */
export function scoreDream(zones: DreamZones, options: ScoreOptions = {}): ScoreView {
  const memoryCards = zones.memoryCards();
  const tally = tallyContests(memoryCards, options);
  const fearInMemory = memoryCards.some((card) => card.kind === "fear");

  const contests: ContestResult[] = CONTESTS.map((contest, index) => {
    const brightCount = tally.brightCounts[index]!;
    const darkCount = tally.darkCounts[index]!;
    const bonusValue = tally.bonuses[index]!;
    const bonus =
      bonusValue > 0
        ? "Bright +5"
        : tally.tieToDark[index]
          ? "Dark +5 (tie)"
          : bonusValue < 0
            ? "Dark +5"
            : "Tie, no bonus";
    return {
      title: contest.title,
      brightLabel: contest.brightLabel,
      darkLabel: contest.darkLabel,
      brightCount,
      darkCount,
      bonusLine: `${contest.title}: ${countOf(brightCount, contest.brightLabel)}, ${countOf(darkCount, contest.darkLabel)}. ${bonus}`,
      ...(tally.tieToDark[index] ? { tieToDark: true as const } : {}),
    };
  });

  const outcome = fearInMemory
    ? "dark"
    : tally.brightTotal > tally.darkTotal
      ? "bright"
      : tally.darkTotal > tally.brightTotal
        ? "dark"
        : "tie";
  return {
    bright: tally.brightTotal,
    dark: tally.darkTotal,
    title: wakingTitleFor(outcome),
    contests,
    bonusLines: contests.map((contest) => contest.bonusLine),
  };
}
