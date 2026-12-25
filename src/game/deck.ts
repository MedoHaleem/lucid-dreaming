import { ENEMY_IDS } from "./enemies";
import {
  ALL_BRIGHT_MEMORIES,
  ALL_DARK_MEMORIES,
  bossArchetypeMeta,
  type ExpansionPoolSelection,
  type ExpansionRuntime,
} from "./expansion";
import { LOCATION_IDS } from "./locations";
import { BRIGHT_MEMORIES, DARK_MEMORIES } from "./memories";
import { POWER_IDS } from "./powers";
import { FEAR_CARD_ID, type AllyId, type EnemyId, type LocationId, type TerrorId } from "./types";

export interface MemoryEntry {
  /** Starts with `bmem:` or `dmem:`. */
  id: string;
  name: string;
}

export interface FearEntry {
  cardId: string;
  contentId: string;
  name: string;
  text: string;
  value: number;
}

/** Everything one dream is built from. Base, expansion and patient dreams each supply one. */
export interface DeckList {
  /** Memories take their weights from the ranks in this order. */
  bright: readonly MemoryEntry[];
  dark: readonly MemoryEntry[];
  allyIds: readonly AllyId[];
  enemyIds: readonly EnemyId[];
  terrorIds: readonly TerrorId[];
  locationIds: readonly LocationId[];
  fear: FearEntry;
}

const memories = (kind: "bmem" | "dmem", names: readonly string[]): MemoryEntry[] =>
  names.map((name, index) => ({ id: `${kind}:${index}`, name }));

const BASE_FEAR: FearEntry = {
  cardId: FEAR_CARD_ID,
  contentId: "fear",
  name: "YOUR WORST FEAR",
  text: "If it reaches your memory, you wake troubled at once, whatever the score. It cannot be banished.",
  value: 15,
};

export const BASE_DECK: DeckList = {
  bright: memories("bmem", BRIGHT_MEMORIES),
  dark: memories("dmem", DARK_MEMORIES),
  allyIds: POWER_IDS,
  enemyIds: ENEMY_IDS,
  terrorIds: [],
  locationIds: LOCATION_IDS,
  fear: BASE_FEAR,
};

function pickMemories(all: readonly MemoryEntry[], indices: readonly number[]): MemoryEntry[] {
  return indices.map((index) => {
    const entry = all[index];
    if (!entry) throw new Error(`Unknown memory index: ${index}`);
    return entry;
  });
}

export function expansionDeck(pool: ExpansionPoolSelection, expansion: ExpansionRuntime): DeckList {
  const value = expansion.hasEnduringNightmare ? 17 : BASE_FEAR.value;
  const boss = pool.bossId ? bossArchetypeMeta(pool.bossId) : null;
  return {
    bright: pickMemories(memories("bmem", ALL_BRIGHT_MEMORIES), pool.brightIndices),
    dark: pickMemories(memories("dmem", ALL_DARK_MEMORIES), pool.darkIndices),
    allyIds: pool.allyIds,
    enemyIds: pool.enemyIds,
    terrorIds: pool.terrorIds,
    locationIds: pool.locationIds,
    fear: boss
      ? { cardId: boss.cardId, contentId: boss.id, name: boss.name, text: boss.text, value }
      : { ...BASE_FEAR, value },
  };
}
