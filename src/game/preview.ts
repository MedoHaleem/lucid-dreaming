import { tallyContests, type ContestTally } from "./scoring";
import {
  embracedDarkValue,
  FEAR_CARD_ID,
  wakingAllyValue,
  type Alignment,
  type CardView,
  type DreamSnapshot,
} from "./types";

/**
 * Pure "what happens if…" selectors for the end-turn preview and target
 * simulation. They read a DreamSnapshot only: no DOM, no mutation, no in-place
 * sorting, so they are safe on deep-frozen snapshots.
 */

export type ContestId = "companions" | "memories" | "places";

export interface ContestProjection {
  id: ContestId;
  label: string;
  title: string;
  brightLabel: string;
  darkLabel: string;
  bright: number;
  dark: number;
  /** +5 when bright wins, -5 when dark wins, 0 on a tie (bright perspective). */
  bonus: number;
}

/** What a Night Terror in the scene will do once the dark cards have acted. */
export interface TerrorThreat {
  uid: string;
  kind: "falling-banish" | "undertow-drain" | "undertow-push" | "intruder-lock";
  /** Scene cards it can hit, judged from the current board. Never empty. */
  targetUids: string[];
  /** True when chance, or a dark card acting first, decides which target is hit. */
  probabilistic: boolean;
}

export interface EndTurnPreview {
  /** Heaven is active and its text still applies, so no dark card acts. */
  heavenActive: boolean;
  /** Allies cannot be pushed out of the scene (Nightlight, Sunken Aquarium). */
  pushesBlocked: boolean;
  fearInScene: boolean;
  fearUid: string | null;
  executionOrder: { uid: string; step: number }[];
  threatArcs: {
    fromUid: string;
    toUid: string;
    kind: "corrupt-risk" | "shove-risk";
    probabilistic: boolean;
  }[];
  /** Night Terrors that will act after the dark cards, in resolution order. */
  terrorThreats: TerrorThreat[];
  locTransition: "STAY_ROUND_2" | "DRIFT_TO_MEMORY" | "BANISHED_BY_NEIGHBOR" | "NONE";
  /** True when hidden cards or chance can still change `locTransition`. */
  locTransitionUncertain: boolean;
  locationRound: number;
  heldByToyStoreUid: string | null;
  /** True when a dark resolution can change/push the projected Toy Store hold first. */
  heldByToyStoreProjected: boolean;
  /** Falling Forever's banish target, or null when absent or when a dark card may change it first. */
  fallingBanishUid: string | null;
  /** Active expansion location with an after-dark effect. */
  afterDarkEffect:
    | "subway"
    | "rooftop"
    | "mirror"
    | "aquarium"
    | "studio"
    | "basement"
    | "waxmuseum"
    | "crossroads"
    | "poolrooms"
    | null;
  locationId: string | null;
}

export type TargetPreviewMode = "embrace" | "makePeace" | "collapse" | "recruit";

export interface MemoryDeltaContest {
  id: ContestId;
  label: string;
  brightBefore: number;
  darkBefore: number;
  brightAfter: number;
  darkAfter: number;
  bonusBefore: number;
  bonusAfter: number;
  changed: boolean;
  text: string;
}

export interface MemoryDeltaPreview {
  mode: TargetPreviewMode;
  targetUid: string;
  contests: MemoryDeltaContest[];
  warnings: MemoryDeltaContest[];
  gains: MemoryDeltaContest[];
  /** Value-only bright change from cards entering/leaving the projected memory. */
  baseBrightDelta: number;
  /** Value-only dark change from cards entering/leaving the projected memory. */
  baseDarkDelta: number;
  /**
   * Total bright score change, including any contest bonus that is won or
   * lost because of this action. Equals `baseBrightDelta` plus the bonus swing
   * reported in `contests`.
   */
  brightDelta: number;
  /** Total dark score change, including contest bonus swings. */
  darkDelta: number;
  /** True when only one branch of the pending choice would produce this delta. */
  conditional: boolean;
}

interface ContestDefinition {
  id: ContestId;
  label: string;
  fallbackTitle: string;
  brightLabel: string;
  darkLabel: string;
}

const CONTEST_DEFINITIONS: readonly ContestDefinition[] = [
  {
    id: "companions",
    label: "Allies Contest",
    fallbackTitle: "Allies and enemies",
    brightLabel: "allies",
    darkLabel: "enemies",
  },
  {
    id: "memories",
    label: "Memories Contest",
    fallbackTitle: "Memories",
    brightLabel: "bright memories",
    darkLabel: "dark memories",
  },
  {
    id: "places",
    label: "Places Contest",
    fallbackTitle: "Places",
    brightLabel: "bright places",
    darkLabel: "dark places",
  },
];

/** Mirrors DreamZones.alignmentOf using only the plain snapshot card view. */
function viewAlignment(card: CardView): Alignment {
  if (card.kind === "fear") return "fear";
  if (card.kind === "loc") {
    return card.tone === "b" ? "bright" : card.tone === "d" ? "dark" : "uncertain";
  }
  return card.kind === "ally" || card.kind === "bmem" ? "bright" : "dark";
}

function sceneCardsOf(snapshot: DreamSnapshot): CardView[] {
  const cards: CardView[] = [];
  for (const id of snapshot.zones.scene) {
    const card = snapshot.cards[id];
    if (card) cards.push(card);
  }
  return cards;
}

/** Highest bright card in `sceneIds` (scene order breaks ties), matching STORE.afterDark. */
function toyStoreHeldUid(
  snapshot: DreamSnapshot,
  sceneIds: readonly string[],
): string | null {
  let best: CardView | null = null;
  for (const id of sceneIds) {
    const card = snapshot.cards[id];
    if (!card || viewAlignment(card) !== "bright") continue;
    if (!best || card.v > best.v) best = card;
  }
  return best?.id ?? null;
}

/**
 * Night Terrors act after every dark card and enemy push: Falling Forever,
 * then Drowning Undertow, then Shadow Intruder. When anything acts before one
 * of them its exact victim is open, so every card it could hit is listed.
 */
function forecastTerrors(
  sceneCards: readonly CardView[],
  darkCardsActFirst: boolean,
  pushesBlocked: boolean,
): TerrorThreat[] {
  const terror = (contentId: string): CardView | undefined =>
    sceneCards.find((card) => card.kind === "terror" && card.contentId === contentId);
  const exposed = sceneCards
    .filter((card) => viewAlignment(card) === "bright" && !card.altered.anchored)
    .sort((a, b) => b.v - a.v);
  const threats: TerrorThreat[] = [];
  let open = darkCardsActFirst;
  let remaining = exposed;

  const strikeHighest = (uid: string, kind: "falling-banish" | "intruder-lock"): void => {
    if (remaining.length === 0) return;
    threats.push({
      uid,
      kind,
      targetUids: open ? remaining.map((card) => card.id) : [remaining[0]!.id],
      probabilistic: open,
    });
    if (!open) remaining = remaining.slice(1);
  };

  const falling = terror("falling");
  if (falling) strikeHighest(falling.id, "falling-banish");

  const undertow = terror("undertow");
  if (undertow && remaining.length > 0) {
    threats.push({
      uid: undertow.id,
      kind: "undertow-drain",
      targetUids: remaining.map((card) => card.id),
      probabilistic: open,
    });
    const allies = remaining.filter((card) => card.kind === "ally");
    if (!pushesBlocked && allies.length > 0) {
      threats.push({
        uid: undertow.id,
        kind: "undertow-push",
        targetUids: allies.map((card) => card.id),
        probabilistic: open || allies.length > 1,
      });
      if (allies.length === 1 && !open) {
        remaining = remaining.filter((card) => card !== allies[0]);
      } else open = true;
    }
    // Drained values can tie at 0, and ties go to the earlier scene card.
    const drained = (card: CardView): number => Math.max(0, card.v - 2);
    remaining = [...remaining].sort(
      (a, b) => drained(b) - drained(a) || sceneCards.indexOf(a) - sceneCards.indexOf(b),
    );
  }

  const intruder = terror("intruder");
  if (intruder) strikeHighest(intruder.id, "intruder-lock");
  return threats;
}

interface LocationForecast {
  banished: boolean;
  tone: CardView["tone"];
  rounds: number;
  uncertain: boolean;
}

/**
 * Walks the acting cards in order and follows only what they do to the active
 * location: Backseat Driver ends it early and clouds it, Landlord clouds it,
 * and Annoying Neighbor banishes it if it is still bright by then.
 */
function forecastLocation(
  snapshot: DreamSnapshot,
  active: CardView,
  actingCards: readonly CardView[],
): LocationForecast {
  const forecast: LocationForecast = {
    banished: false,
    tone: active.tone,
    rounds: active.rounds ?? 0,
    uncertain: false,
  };
  const sceneCards = sceneCardsOf(snapshot);
  let alliesPresent = sceneCards.filter((card) => card.kind === "ally").length;
  let faceDownInRoom = 0;
  let faceUpDarkInRoom = 0;
  for (const id of snapshot.zones.lockedRoom) {
    const card = snapshot.cards[id];
    if (!card) continue;
    if (!card.seen) faceDownInRoom += 1;
    else if (viewAlignment(card) !== "bright") faceUpDarkInRoom += 1;
  }

  for (const acting of actingCards) {
    // The Doppelgänger copies the strongest enemy in the scene or in memory.
    const echoed =
      acting.kind === "fear"
        ? [...sceneCards, ...snapshot.zones.memory.map((id) => snapshot.cards[id])]
            .filter((card): card is CardView => card?.kind === "enemy")
            .sort((a, b) => b.v - a.v)[0]
        : acting;
    if (!echoed || echoed.kind !== "enemy") continue;

    switch (echoed.contentId) {
      case "ex":
        alliesPresent = sceneCards.filter(
          (card) => card.kind === "ally" && card.altered.anchored,
        ).length;
        break;
      case "rival":
        if (sceneCards.some((card) => card.kind === "ally" && !card.altered.anchored)) {
          alliesPresent = Math.max(0, alliesPresent - 1);
        }
        break;
      case "neighbor":
        if (forecast.tone === "b") {
          forecast.banished = true;
          return forecast;
        }
        break;
      case "backseat":
        if (forecast.tone === "b") {
          forecast.rounds = Math.max(forecast.rounds, 2);
          if (alliesPresent === 0) forecast.tone = "?";
        }
        break;
      case "landlord":
        if (faceUpDarkInRoom > 0) faceUpDarkInRoom -= 1;
        else if (forecast.tone === "b") {
          // A face-down card is flipped first; whether it is dark is still hidden.
          if (faceDownInRoom > 0) forecast.uncertain = true;
          else forecast.tone = "?";
        }
        if (faceDownInRoom > 0) faceDownInRoom -= 1;
        break;
      case "bully":
      case "pursuer":
      case "saboteur":
        // Each can take the last vision, which makes this the final scene.
        if (snapshot.zones.visions.length === 1) forecast.uncertain = true;
        break;
    }
  }
  return forecast;
}

/**
 * Mirrors Dream.resolveEndTurn / afterScene / STORE.afterDark for the current
 * board without touching the real state. Returns fresh objects every call.
 */
export function computeEndTurnPreview(snapshot: DreamSnapshot): EndTurnPreview {
  const sceneCards = sceneCardsOf(snapshot);
  const activeId = snapshot.zones.activeLocation;
  const active = activeId ? snapshot.cards[activeId] ?? null : null;
  const locationTextBlanked = Boolean(snapshot.locationTextBlanked);
  const heavenActive = active?.contentId === "heaven" && !locationTextBlanked;

  const fearCard = sceneCards.find((card) => card.id === FEAR_CARD_ID || card.kind === "fear");
  const fearInScene = Boolean(fearCard);
  const fearUid = fearCard?.id ?? null;

  // 1. Execution order of dark resolvers: dmem, enemy, and the Doppelgänger
  // Fear; descending by value, dmem before enemy before doppel-fear on ties,
  // then scene order.
  const executionOrder: EndTurnPreview["executionOrder"] = [];
  let actingCards: CardView[] = [];
  if (!heavenActive) {
    const darkResolvers = sceneCards
      .map((card, index) => ({ card, index }))
      .filter(
        ({ card }) =>
          card.kind === "dmem" ||
          card.kind === "enemy" ||
          (snapshot.expansion?.bossId === "doppel" && card.kind === "fear"),
      )
      .sort((a, b) => {
        const pa = a.card.kind === "dmem" ? 0 : a.card.kind === "enemy" ? 1 : 2;
        const pb = b.card.kind === "dmem" ? 0 : b.card.kind === "enemy" ? 1 : 2;
        return b.card.v - a.card.v || pa - pb || a.index - b.index;
      });
    actingCards = darkResolvers.map(({ card }) => card);
    darkResolvers.forEach(({ card }, index) => {
      executionOrder.push({ uid: card.id, step: index + 1 });
    });
  }

  const forecast = active ? forecastLocation(snapshot, active, actingCards) : null;
  // Annoying Neighbor can banish the Sunken Aquarium before allies are pushed.
  const pushesBlocked =
    Boolean(snapshot.allyPushBlocked) ||
    (active?.contentId === "aquarium" && !locationTextBlanked && !forecast?.banished);

  // 2. Threat arcs: every potential pair. Anchored cards are protected;
  // Debt Collector below value 6 tucks instead of shoving. Only the
  // highest-value Dark Memory banishes; extras drain the highest bright card.
  const threatArcs: EndTurnPreview["threatArcs"] = [];
  if (!heavenActive) {
    const highestDmem = sceneCards
      .map((card, index) => ({ card, index }))
      .filter(({ card }) => card.kind === "dmem")
      .sort((a, b) => b.card.v - a.card.v || a.index - b.index)[0]?.card;
    const bmems = sceneCards.filter((card) => card.kind === "bmem" && !card.altered.anchored);
    if (highestDmem) {
      for (const bright of bmems) {
        threatArcs.push({
          fromUid: highestDmem.id,
          toUid: bright.id,
          kind: "corrupt-risk",
          probabilistic: true,
        });
      }
    }
    const enemies = sceneCards.filter(
      (card) => card.kind === "enemy" && !(card.contentId === "collector" && card.v < 6),
    );
    const allies = sceneCards.filter((card) => card.kind === "ally" && !card.altered.anchored);
    for (const enemy of pushesBlocked ? [] : enemies) {
      for (const ally of allies) {
        threatArcs.push({
          fromUid: enemy.id,
          toUid: ally.id,
          kind: "shove-risk",
          probabilistic: true,
        });
      }
    }
  }

  // 3. Location transition: mirrors afterScene: rounds>=2 || finalScene || caught.
  // Dark cards that change the location act first, in execution order.
  const locationRound = active?.rounds ?? 0;
  const locTransitionUncertain = forecast?.uncertain ?? false;
  let locTransition: EndTurnPreview["locTransition"];
  if (!forecast) locTransition = "NONE";
  else if (forecast.banished) locTransition = "BANISHED_BY_NEIGHBOR";
  else if (forecast.rounds < 2 && !snapshot.zones.finalScene && !fearInScene) {
    locTransition = "STAY_ROUND_2";
  } else {
    locTransition = "DRIFT_TO_MEMORY";
  }

  // 4. Toy Store keeps the highest bright scene card (ties: first in scene).
  const heldByToyStoreUid =
    !locationTextBlanked && active?.contentId === "store" && locTransition === "STAY_ROUND_2"
      ? toyStoreHeldUid(snapshot, snapshot.zones.scene)
      : null;
  // Dark cards resolve (and can banish/push bright cards) before STORE.afterDark.
  const heldByToyStoreProjected =
    heldByToyStoreUid !== null &&
    (executionOrder.length > 0 || sceneCards.some((card) => card.kind === "enemy"));

  // 5. Expansion end-of-dark triggers (Night Terrors & afterDark locations).
  const terrorThreats = heavenActive
    ? []
    : forecastTerrors(sceneCards, executionOrder.length > 0, pushesBlocked);
  const falling = terrorThreats.find((threat) => threat.kind === "falling-banish");
  const fallingBanishUid = falling && !falling.probabilistic ? falling.targetUids[0]! : null;
  const afterDarkEffect: EndTurnPreview["afterDarkEffect"] =
    !locationTextBlanked &&
    (active?.contentId === "subway" ||
      active?.contentId === "rooftop" ||
      active?.contentId === "mirror" ||
      active?.contentId === "aquarium" ||
      active?.contentId === "studio" ||
      active?.contentId === "basement" ||
      active?.contentId === "waxmuseum" ||
      active?.contentId === "crossroads" ||
      active?.contentId === "poolrooms")
      ? active.contentId
      : null;

  return {
    heavenActive,
    pushesBlocked,
    fearInScene,
    fearUid,
    executionOrder,
    threatArcs,
    terrorThreats,
    locTransition,
    locTransitionUncertain,
    locationRound,
    heldByToyStoreUid,
    heldByToyStoreProjected,
    fallingBanishUid,
    afterDarkEffect,
    locationId: active ? active.id : null,
  };
}

/** Scores a projected memory list with the shared scoring.ts tally helper. */
function tallyCards(
  snapshot: DreamSnapshot,
  ids: readonly string[],
  zeroUids: readonly string[],
  darkWinsTies: boolean,
  valueOverrides: Readonly<Record<string, number>> = {},
): ContestTally {
  const cards: CardView[] = [];
  for (const id of ids) {
    const card = snapshot.cards[id];
    if (card) cards.push(card);
  }
  return tallyContests(cards, { zeroUids, valueOverrides, darkWinsTies });
}

function projectContests(snapshot: DreamSnapshot, tally: ContestTally): ContestProjection[] {
  return CONTEST_DEFINITIONS.map((definition, index) => {
    const scored = snapshot.score?.contests?.[index];
    return {
      id: definition.id,
      label: definition.label,
      title: scored?.title ?? definition.fallbackTitle,
      brightLabel: scored?.brightLabel ?? definition.brightLabel,
      darkLabel: scored?.darkLabel ?? definition.darkLabel,
      bright: tally.brightCounts[index],
      dark: tally.darkCounts[index],
      bonus: tally.bonuses[index],
    };
  });
}

function formatBonus(value: number): string {
  return value > 0 ? `+${value}` : String(value);
}

/**
 * Counterfactual target preview for using the selected targeting action on
 * `hoveredCardId`. Returns null when the target is not a known scene card.
 *
 * `embrace` is immediate: it compares current memory with current memory plus
 * the target, so its deltas are the actual post-Embrace score change. The
 * other modes project what end of turn would put into memory (current memory +
 * the scene, plus a drifting location) and apply their effect to that.
 */
export function simulateMemoryDelta(
  snapshot: DreamSnapshot,
  mode: TargetPreviewMode,
  hoveredCardId: string,
  baselinePreview?: EndTurnPreview,
): MemoryDeltaPreview | null {
  const target = snapshot.cards[hoveredCardId];
  if (!target || !snapshot.zones.scene.includes(hoveredCardId)) return null;

  const allySlotIds = snapshot.zones.allies.map((slot) => slot.cardId);
  const allyWakeValues: Record<string, number> = {};
  for (const id of allySlotIds) {
    const card = snapshot.cards[id];
    if (card) allyWakeValues[id] = wakingAllyValue(card.origV);
  }
  let projectedBefore: string[];
  let projectedAfter: string[];
  const zeroUidsAfter: string[] = [];
  const valueOverridesAfter: Record<string, number> = { ...allyWakeValues };

  if (mode === "embrace") {
    // The card locks into memory right now. Other scene cards, dark-turn
    // losses and any location drift are not part of the immediate gain.
    // Base Embrace halves a Dark Memory's value (rounded down).
    projectedBefore = [...snapshot.zones.memory, ...allySlotIds];
    projectedAfter = [...snapshot.zones.memory, ...allySlotIds, hoveredCardId];
    if (target.kind === "dmem") {
      valueOverridesAfter[hoveredCardId] = embracedDarkValue(target.v);
    }
  } else {
    const preview = baselinePreview ?? computeEndTurnPreview(snapshot);
    const active = preview.locationId ? snapshot.cards[preview.locationId] ?? null : null;
    const toyStoreStays = active?.contentId === "store" && preview.locTransition === "STAY_ROUND_2";
    // Baseline: what end of turn would put into memory without this action.
    // A neighbor-banish or a stay never adds the location; only a drift does.
    // A staying Toy Store holds the highest bright card out of memory until next round.
    // Recruited allies wake at half printed value (rounded up).
    projectedBefore = [
      ...snapshot.zones.memory,
      ...allySlotIds,
      ...(preview.heldByToyStoreUid
        ? snapshot.zones.scene.filter((id) => id !== preview.heldByToyStoreUid)
        : snapshot.zones.scene),
    ];
    if (preview.locTransition === "DRIFT_TO_MEMORY" && preview.locationId) {
      projectedBefore.push(preview.locationId);
    }
    switch (mode) {
      case "makePeace": {
        // Make Peace locks the card into memory right now (zeroing a dark target).
        // Because it leaves the scene before STORE.afterDark, a staying Toy Store
        // holds the highest remaining bright card in the scene instead.
        if (viewAlignment(target) === "dark") zeroUidsAfter.push(hoveredCardId);
        const remainingScene = snapshot.zones.scene.filter((id) => id !== hoveredCardId);
        const heldAfter = toyStoreStays ? toyStoreHeldUid(snapshot, remainingScene) : null;
        projectedAfter = [
          ...snapshot.zones.memory,
          ...allySlotIds,
          hoveredCardId,
          ...(heldAfter ? remainingScene.filter((id) => id !== heldAfter) : remainingScene),
        ];
        if (preview.locTransition === "DRIFT_TO_MEMORY" && preview.locationId) {
          projectedAfter.push(preview.locationId);
        }
        break;
      }
      case "collapse":
        // Collapse banishes the chosen card and the active location, skipping dark
        // turn and STORE.afterDark so all remaining scene cards enter memory.
        projectedAfter = [
          ...snapshot.zones.memory,
          ...allySlotIds,
          ...snapshot.zones.scene.filter((id) => id !== hoveredCardId),
        ];
        break;
      case "recruit": {
        // A recruited ally becomes an actor, and at waking it joins memory at
        // half its printed value (rounded up) while still counting as an ally body.
        // If slots are full, one existing ally moves to memory at value 0; the
        // preview assumes the lowest-value replacement.
        valueOverridesAfter[hoveredCardId] = wakingAllyValue(target.origV);
        if (allySlotIds.length >= snapshot.slots) {
          let replaced: string | null = null;
          let replacedValue = Number.POSITIVE_INFINITY;
          for (const id of allySlotIds) {
            const card = snapshot.cards[id];
            if (!card) continue;
            const half = wakingAllyValue(card.origV);
            if (half < replacedValue) {
              replaced = id;
              replacedValue = half;
            }
          }
          if (replaced) valueOverridesAfter[replaced] = 0;
        }
        const remainingScene = snapshot.zones.scene.filter((id) => id !== hoveredCardId);
        const heldAfter = toyStoreStays ? toyStoreHeldUid(snapshot, remainingScene) : null;
        projectedAfter = [
          ...snapshot.zones.memory,
          ...allySlotIds,
          hoveredCardId,
          ...(heldAfter ? remainingScene.filter((id) => id !== heldAfter) : remainingScene),
        ];
        if (preview.locTransition === "DRIFT_TO_MEMORY" && preview.locationId) {
          projectedAfter.push(preview.locationId);
        }
        break;
      }
    }
  }

  const darkWinsTies = snapshot.expansion?.depth === 5;
  const beforeTally = tallyCards(snapshot, projectedBefore, [], darkWinsTies, allyWakeValues);
  const afterTally = tallyCards(
    snapshot,
    projectedAfter,
    zeroUidsAfter,
    darkWinsTies,
    valueOverridesAfter,
  );
  const beforeContests = projectContests(snapshot, beforeTally);
  const afterContests = projectContests(snapshot, afterTally);

  const contests: MemoryDeltaContest[] = beforeContests.map((before, index) => {
    const after = afterContests[index]!;
    const changed = before.bonus !== after.bonus;
    return {
      id: before.id,
      label: before.label,
      brightBefore: before.bright,
      darkBefore: before.dark,
      brightAfter: after.bright,
      darkAfter: after.dark,
      bonusBefore: before.bonus,
      bonusAfter: after.bonus,
      changed,
      text: `${before.label}: ${formatBonus(before.bonus)} → ${formatBonus(after.bonus)}`,
    };
  });

  const warnings = contests.filter(
    (contest) => contest.changed && contest.bonusAfter < contest.bonusBefore,
  );
  const gains = contests.filter(
    (contest) => contest.changed && contest.bonusAfter > contest.bonusBefore,
  );

  return {
    mode,
    targetUid: hoveredCardId,
    contests,
    warnings,
    gains,
    baseBrightDelta: afterTally.brightValues - beforeTally.brightValues,
    baseDarkDelta: afterTally.darkValues - beforeTally.darkValues,
    brightDelta: afterTally.brightTotal - beforeTally.brightTotal,
    darkDelta: afterTally.darkTotal - beforeTally.darkTotal,
    conditional: mode === "recruit",
  };
}

/**
 * Maps the active board-pick title to the preview mode it represents. The
 * prefixes come from abilities.ts (Embrace/Make Peace, Reshape Collapse, Help).
 */
export function targetingModeFromSelection(
  snapshot: DreamSnapshot,
  selectionTitle: string | null,
): TargetPreviewMode | null {
  if (!selectionTitle) return null;
  if (selectionTitle.startsWith("Embrace which card")) {
    const embrace = snapshot.actors.find(
      (actor) => actor.kind === "ability" && actor.key === "embrace",
    );
    return embrace?.upgraded ? "makePeace" : "embrace";
  }
  if (selectionTitle.startsWith("Banish which card with the location")) return "collapse";
  if (selectionTitle.startsWith("Whom do you ask for help")) return "recruit";
  return null;
}
