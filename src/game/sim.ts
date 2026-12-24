import type { PatientDeck } from "./campaign/patient";
import { Dream, type DreamOptions } from "./dream";
import { HeadlessHost } from "./headless-host";
import {
  BOSS_ARCHETYPE_IDS,
  rankMultisetForCount,
  resolveMemoryCount,
  sampleExpansionMemories,
} from "./expansion";
import { createRandom } from "./random";
import {
  abilityActorId,
  enemyCardId,
  locationCardId,
  powerCardId,
  wakingOutcome,
  type AbilityKey,
  type BossArchetypeId,
  type Card,
  type DreamAnswer,
  type DreamChoice,
  type DreamEvent,
  type ExpansionConfig,
  type JournalEntryKind,
  type LucidityDepth,
  type MemoryRanks,
  type RandomSource,
} from "./types";

export type SimPolicy = "greedy" | "lookahead";

/** One patient's deck, with the memory carried in, if any. */
export type PatientSource = Pick<DreamOptions, "carry"> & { patient: PatientDeck };

/** What a run is dealt from: an expansion pool, the base deck or one patient's deck. */
export type SimSource = ExpansionConfig | "base" | PatientSource;

/** Per-run loss telemetry shared by the engine bridge and summaries. */
export interface SimDiagnostics {
  unspentAP_cooldownLocked: number;
  brightPtsBanishedByDarkMem: number;
  brightPtsDrainedOrFlipped: number;
  lockedRoomNetBreachPts: number;
}

/** A non-memory card dealt into one run, with its printed value. */
export interface DraftedCard {
  id: string;
  name: string;
  kind: string;
  value: number;
}

export interface SimRunResult extends SimDiagnostics {
  won: boolean;
  margin: number;
  fearCaught: boolean;
  rounds: number;
  actionsTaken: number;
  contestsBright: [boolean, boolean, boolean];
  bossId: BossArchetypeId | null;
  draftedCards: DraftedCard[];
  aborted: boolean;
  rawDiff: number;
  fearInMemory: boolean;
  upgradesEarned: number;
  alliesRecruited: number;
  /** The patient's own cards whose effect did something at least once. */
  effectsSeen: string[];
}

export interface SimCellSummary extends SimDiagnostics {
  label: string;
  depth: LucidityDepth;
  policy: SimPolicy;
  runs: number;
  aborted: number;
  winRate: number;
  meanMargin: number;
  meanRawDiff: number;
  fearCaughtRate: number;
  fearInMemoryRate: number;
  meanRounds: number;
  meanApPerRound: number;
  contestBrightRates: [number, number, number];
  avgUpgradesEarned: number;
  avgAlliesRecruited: number;
  /** Patient runs only: how many percent of runs each unique card's effect was seen in. */
  effectRates: Record<string, number>;
}

export interface CardDeltaSummary {
  cardId: string;
  name: string;
  kind: string;
  valueBracket: string;
  draftedRuns: number;
  winRate: number;
  winDeltaPp: number;
  bracketMeanWinDeltaPp: number;
  outlier: boolean;
  meanMargin: number;
  marginDelta: number;
}

const DECOY_PRIORITY: readonly AbilityKey[] = [
  "challenge",
  "run",
  "collapse",
  "embrace",
  "help",
  "fight",
];

class SimHeadlessHost extends HeadlessHost {
  constructor(
    getDream: () => Dream,
    private readonly onEvent?: (event: DreamEvent) => void,
  ) {
    super(
      () => getDream().snapshot,
      (request) => createExpertResponder(getDream)(request),
    );
  }

  override present(event: DreamEvent): void {
    super.present(event);
    this.onEvent?.(event);
  }
}

const UPGRADE_PRIORITY: readonly AbilityKey[] = [
  "embrace",
  "fight",
  "collapse",
  "help",
  "run",
  "challenge",
];

const STRONG_RECRUIT_TITLES = new Set([
  "your guardian angel",
  "your inner child",
  "your future self",
  "your favorite teacher",
  "your travel companion",
  "your weighted blanket",
  "your mom",
  "your favorite toy",
  "your best friend",
  "your nightlight",
]);

function threatScore(dream: Dream, card: Card): number {
  if (dream.fear.isFear(card.id)) return 1000;
  if (card.altered.anchored) return -1;
  const align = dream.zones.alignmentOf(card.id);
  if (card.kind === "terror") return 80 + card.v * 4;
  if (card.kind === "enemy") return 45 + card.v * 5;
  if (align === "dark") return (card.altered.repressed ? 30 : 12) + card.v * 3;
  return 0;
}

function pickHighestThreat(dream: Dream, ids: readonly string[]): string | null {
  let best: string | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const score = threatScore(dream, dream.zones.card(id));
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

function pickBestBright(dream: Dream, ids: readonly string[], preferFragile = false): string | null {
  let best: string | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const id of ids) {
    const card = dream.zones.card(id);
    const score =
      card.v +
      (card.kind === "bmem" ? 4 : 0) +
      (preferFragile && card.altered.fragile ? 12 : 0) +
      (card.altered.anchored ? -5 : 0);
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

function pickLowestBright(dream: Dream, ids: readonly string[]): string | null {
  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const id of ids) {
    const card = dream.zones.card(id);
    const score = card.v + (card.kind === "ally" ? 10 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

/** Highest value for the player as the next location: bright adds it, dark costs it. */
function pickBestPlace(dream: Dream, ids: readonly string[]): string | null {
  const score = (id: string): number => {
    const card = dream.zones.card(id);
    return card.tone === "b" ? card.v : card.tone === "d" ? -card.v : 0;
  };
  return [...ids].sort((a, b) => score(b) - score(a))[0] ?? null;
}

/** Therapist's best swap: the lowest bright card trades values with the highest dark one. */
function bestTherapistSwap(
  dream: Dream,
): { brightId: string; darkId: string; gain: number } | null {
  const scene = dream.zones.sceneCards();
  const [bright] = scene
    .filter((card) => dream.zones.alignmentOf(card.id) === "bright")
    .sort((a, b) => a.v - b.v);
  const [dark] = scene
    .filter((card) => dream.zones.alignmentOf(card.id) === "dark")
    .sort((a, b) => b.v - a.v);
  if (!bright || !dark) return null;
  // The bright side gains the difference and the dark side loses it.
  return { brightId: bright.id, darkId: dark.id, gain: 2 * (dark.v - bright.v) };
}

const THERAPIST_BOOST = 3;

export function createExpertResponder(
  getDream: () => Dream,
): (req: DreamChoice) => DreamAnswer {
  return (req) => {
    const dream = getDream();

    if (req.kind === "pickOnBoard") {
      const ids = req.candidateIds;
      if (ids.length === 0) return { kind: "pickOnBoard", cardId: null };
      const t = req.title.toLowerCase();

      // Player-chosen arrival exhaust / rest decoy: protect Fight!
      if (t.includes("ready ability to rest") || t.includes("choose a ready ability")) {
        for (const key of DECOY_PRIORITY) {
          const aid = abilityActorId(key);
          if (ids.includes(aid)) return { kind: "pickOnBoard", cardId: aid };
        }
        return { kind: "pickOnBoard", cardId: ids[0] ?? null };
      }

      // Upgrade selection
      if (t.includes("upgrade")) {
        for (const key of UPGRADE_PRIORITY) {
          const aid = abilityActorId(key);
          if (ids.includes(aid)) return { kind: "pickOnBoard", cardId: aid };
        }
        return { kind: "pickOnBoard", cardId: ids[0] ?? null };
      }

      // Sacrificing a bright card (Campfire banish, replace ally) — must precede "refresh" check!
      if (t.includes("campfire: banish") || t.includes("moves to your memory (value 0)")) {
        if (t.includes("campfire: banish")) {
          const low = pickLowestBright(dream, ids);
          if (low && dream.zones.card(low).v <= 4) {
            return { kind: "pickOnBoard", cardId: low };
          }
          return { kind: "pickOnBoard", cardId: null };
        }
        return { kind: "pickOnBoard", cardId: pickLowestBright(dream, ids) };
      }

      // Refresh selection: prioritize Fight, Embrace, Help, Escape allies
      if (t.includes("refresh")) {
        const order = [
          abilityActorId("fight"),
          abilityActorId("embrace"),
          powerCardId("angel"),
          powerCardId("innerchild"),
          powerCardId("future"),
          powerCardId("teacher"),
          abilityActorId("help"),
          abilityActorId("collapse"),
        ];
        for (const preferred of order) {
          if (ids.includes(preferred)) return { kind: "pickOnBoard", cardId: preferred };
        }
        const actorSet = new Set(dream.actorIds());
        const sorted = [...ids]
          .filter((id) => actorSet.has(id))
          .sort((a, b) => dream.actorRest(b) - dream.actorRest(a));
        return { kind: "pickOnBoard", cardId: sorted[0] ?? ids[0] ?? null };
      }

      // Best Friend borrowed ability choice
      if (t.includes("best friend")) {
        const hasFear = dream.fear.inScene();
        const darkCount = dream.zones
          .sceneCards()
          .filter((c) => dream.zones.alignmentOf(c.id) !== "bright").length;
        const order: AbilityKey[] = hasFear
          ? ["fight", "run", "embrace", "collapse", "help", "challenge"]
          : darkCount > 0
            ? ["embrace", "fight", "help", "challenge", "run", "collapse"]
            : ["help", "challenge", "embrace", "fight", "run", "collapse"];
        for (const key of order) {
          const aid = abilityActorId(key);
          if (ids.includes(aid)) return { kind: "pickOnBoard", cardId: aid };
        }
      }

      // Ask for Help target: pick strongest ally
      if (t.includes("whom do you ask") || t.includes("ask for help")) {
        const sorted = [...ids].sort((a, b) => {
          const ca = dream.zones.card(a);
          const cb = dream.zones.card(b);
          const sa = (STRONG_RECRUIT_TITLES.has(ca.name.toLowerCase()) ? 10 : 0) + ca.v;
          const sb = (STRONG_RECRUIT_TITLES.has(cb.name.toLowerCase()) ? 10 : 0) + cb.v;
          return sb - sa;
        });
        return { kind: "pickOnBoard", cardId: sorted[0] ?? null };
      }

      // Therapist's swap: give the weakest bright card the strongest dark value.
      if (t.includes("to swap values")) {
        const swap = bestTherapistSwap(dream);
        const cardId = [swap?.brightId, swap?.darkId].find((id) => id && ids.includes(id));
        return { kind: "pickOnBoard", cardId: cardId ?? null };
      }

      // Protecting / anchoring / boosting bright cards
      if (
        t.includes("anchor") ||
        t.includes("gain +2") ||
        t.includes("gain +3") ||
        t.includes("brighten") ||
        t.includes("save") ||
        t.includes("clear fragile") ||
        t.includes("bright card")
      ) {
        const brightOnly = ids.filter((id) => dream.zones.alignmentOf(id) === "bright");
        if (t.includes("future self") && !dream.fear.inScene()) {
          const dark = pickHighestThreat(
            dream,
            ids.filter((id) => dream.zones.alignmentOf(id) !== "bright"),
          );
          if (dark) return { kind: "pickOnBoard", cardId: dark };
        }
        if (brightOnly.length > 0) {
          return {
            kind: "pickOnBoard",
            cardId: pickBestBright(dream, brightOnly, true),
          };
        }
      }

      // Pushing / banishing / embracing / pacifying / zeroing / collapsing
      if (
        t.includes("push") ||
        t.includes("banish") ||
        t.includes("pacify") ||
        t.includes("leave behind") ||
        t.includes("embrace") ||
        t.includes("make peace") ||
        t.includes("dark") ||
        t.includes("swap") ||
        t.includes("in the locked room") ||
        t.includes("weight")
      ) {
        const cardIds = ids.filter((id) => !id.startsWith("ability:"));
        const threat = pickHighestThreat(dream, cardIds);
        if (threat && threatScore(dream, dream.zones.card(threat)) > 0) {
          return { kind: "pickOnBoard", cardId: threat };
        }
        if (
          req.cancelable &&
          (t.includes("second card") ||
            t.includes("optional") ||
            t.includes("secret room") ||
            t.includes("in the locked room"))
        ) {
          return { kind: "pickOnBoard", cardId: null };
        }
        // Embrace saves a bright card, so it takes the best one; the rest give one up.
        if (t.includes("embrace")) {
          return { kind: "pickOnBoard", cardId: pickBestBright(dream, cardIds) };
        }
        return { kind: "pickOnBoard", cardId: pickLowestBright(dream, cardIds) ?? ids[0] ?? null };
      }

      const fallbackCards = ids.filter((id) => !id.startsWith("ability:"));
      return { kind: "pickOnBoard", cardId: pickHighestThreat(dream, fallbackCards) ?? ids[0] ?? null };
    }

    if (req.kind === "pickFromFan") {
      const ids = req.cardIds;
      if (ids.length === 0) return { kind: "pickFromFan", cardId: null };
      const bright = ids.filter((id) => dream.zones.alignmentOf(id) === "bright");
      const fallback = req.cancelable ? null : (ids[0] ?? null);
      switch (req.intent) {
        case "push":
        case "banish": {
          const dark = ids.filter(
            (id) => dream.zones.alignmentOf(id) !== "bright" && !dream.fear.isFear(id),
          );
          return { kind: "pickFromFan", cardId: pickHighestThreat(dream, dark) ?? fallback };
        }
        case "promote":
          return { kind: "pickFromFan", cardId: pickBestPlace(dream, ids) };
        case "reveal": {
          // With no bright vision to reveal, take the least dangerous one.
          const [mildest] = [...ids].sort(
            (a, b) =>
              threatScore(dream, dream.zones.card(a)) - threatScore(dream, dream.zones.card(b)),
          );
          return { kind: "pickFromFan", cardId: pickBestBright(dream, bright) ?? mildest ?? null };
        }
        default:
          return { kind: "pickFromFan", cardId: pickBestBright(dream, bright) ?? fallback };
      }
    }

    if (req.kind === "chooseOption") {
      const opts = req.options;
      if (opts.length === 0) return { kind: "chooseOption", optionId: null };
      const ids = opts.map((o) => o.id);
      // Ability choice (Upgrade which ability? / Early Lucid Spark)
      if (ids.every((id) => (UPGRADE_PRIORITY as readonly string[]).includes(id))) {
        for (const key of UPGRADE_PRIORITY) {
          if (ids.includes(key)) return { kind: "chooseOption", optionId: key };
        }
      }
      // Upgrade modal
      if (ids.includes("upgrade") || ids.includes("act")) {
        if (ids.includes("ally") && dream.state.slots < 2 && dream.state.round <= 4) {
          return { kind: "chooseOption", optionId: "ally" };
        }
        if (ids.includes("upgrade")) return { kind: "chooseOption", optionId: "upgrade" };
        if (ids.includes("act")) return { kind: "chooseOption", optionId: "act" };
      }
      // Ask for Help: recruit utility/escape allies when a slot is open, otherwise use power
      if (ids.includes("recruit") && ids.includes("use")) {
        const recruitOpen = dream.zones.allySlots.length < dream.state.slots;
        const isStrong = STRONG_RECRUIT_TITLES.has(req.title.toLowerCase());
        if (recruitOpen && isStrong) {
          return { kind: "chooseOption", optionId: "recruit" };
        }
        return { kind: "chooseOption", optionId: "use" };
      }
      // Therapist modal
      if (ids.includes("swap") && ids.includes("boost")) {
        const swapGain = bestTherapistSwap(dream)?.gain ?? 0;
        return { kind: "chooseOption", optionId: swapGain > THERAPIST_BOOST ? "swap" : "boost" };
      }
      return { kind: "chooseOption", optionId: opts[0]!.id };
    }

    // orderCards: put bright/ally cards first, dark/enemy/terror/fear last
    const ordered = [...req.cardIds].sort((a, b) => {
      const ca = dream.zones.card(a);
      const cb = dream.zones.card(b);
      const sa =
        dream.fear.isFear(a)
          ? 99
          : dream.zones.alignmentOf(a) === "bright"
            ? 0
            : ca.kind === "dmem"
              ? 10
              : ca.kind === "enemy"
                ? 20
                : 30;
      const sb =
        dream.fear.isFear(b)
          ? 99
          : dream.zones.alignmentOf(b) === "bright"
            ? 0
            : cb.kind === "dmem"
              ? 10
              : cb.kind === "enemy"
                ? 20
                : 30;
      return sa - sb || cb.v - ca.v;
    });
    return { kind: "orderCards", cardIds: ordered };
  };
}

const NOTHING_SKIPPED: ReadonlySet<string> = new Set();

/** `skipped` holds the actions already cancelled this turn, so they are not offered again. */
function chooseNextAction(
  dream: Dream,
  skipped: ReadonlySet<string> = NOTHING_SKIPPED,
): string | "open_room" | null {
  const snap = dream.snapshot;
  if (snap.outcome || snap.actions.left <= 0) return null;

  const playable = (id: string) => !skipped.has(id) && dream.actorAvailability(id).playable;
  const scene = dream.zones.sceneCards();
  const fearInScene = dream.fear.inScene();
  const activeLoc = dream.zones.activeLocation();
  const timeLoop = dream.isTimeLoopActive();
  const darkThreats = scene.filter((c) => dream.zones.alignmentOf(c.id) !== "bright");
  const canOpenRoom =
    !skipped.has("open_room") &&
    !snap.lockedRoomOpened &&
    !timeLoop &&
    dream.zones.lockedRoomIdsInOrder.length > 0;

  // 1. Fear emergency: escape immediately!
  if (fearInScene) {
    // Open Locked Room first if no direct escape is ready (to refresh Fight / draw an answer).
    const escapeOrder = [
      powerCardId("angel"),
      powerCardId("innerchild"),
      abilityActorId("fight"),
      dream.state.abilities.collapse.upgraded ? abilityActorId("collapse") : "",
      powerCardId("bff"),
      abilityActorId("run"),
      abilityActorId("help"),
      abilityActorId("collapse"),
    ].filter(Boolean);
    for (const id of escapeOrder) {
      if (playable(id)) return id;
    }
    if (canOpenRoom) return "open_room";
  }

  // Track whether Fear might be near the top / unrevealed in the second half of the deck.
  const fearApproaching = fearLikelySoon(dream);
  const hasStrongBackupEscape =
    playable(powerCardId("angel")) ||
    playable(powerCardId("innerchild")) ||
    (dream.state.abilities.collapse.upgraded && playable(abilityActorId("collapse")));

  // 2. Proactive Locked Room opening at Depth II+ on Heaven or clean mid/late bright scene
  if (
    canOpenRoom &&
    dream.expansion?.hasDeepVault &&
    (activeLoc?.contentId === "heaven" ||
      (snap.round >= 5 && darkThreats.length === 0 && !fearInScene))
  ) {
    return "open_room";
  }

  // 3. School Playground Challenge-first gate
  if (
    activeLoc?.contentId === "school" &&
    !dream.isLocationTextBlanked() &&
    !dream.state.challenged &&
    playable(abilityActorId("challenge"))
  ) {
    return abilityActorId("challenge");
  }

  // 4. High-value recruited allies (save Angel / Inner Child for Fear when it approaches!)
  for (const slot of dream.zones.allySlots) {
    const card = dream.zones.card(slot.cardId);
    if (!playable(slot.cardId)) continue;
    if (card.contentId === "angel" && !fearApproaching && darkThreats.some((d) => d.kind === "terror" || d.kind === "enemy")) {
      return slot.cardId;
    }
    if (card.contentId === "innerchild" && !fearApproaching && darkThreats.length > 0) {
      return slot.cardId;
    }
    if (card.contentId === "future" && (darkThreats.length > 0 || scene.length > 0)) {
      return slot.cardId;
    }
    if (
      card.contentId === "companion" &&
      activeLoc &&
      (activeLoc.tone !== "b" || scene.some((c) => dream.zones.alignmentOf(c.id) === "bright"))
    ) {
      return slot.cardId;
    }
    if (card.contentId === "teacher" && dream.actorIds().some((id) => dream.actorRest(id) > 0)) {
      return slot.cardId;
    }
    if (
      card.contentId === "blanket" &&
      scene.some((c) => dream.zones.alignmentOf(c.id) === "bright" && !c.altered.anchored)
    ) {
      return slot.cardId;
    }
    if (card.contentId === "nightlight" && darkThreats.some((d) => d.kind === "enemy")) {
      return slot.cardId;
    }
    if (card.contentId === "toy" && darkThreats.some((d) => !d.altered.repressed)) {
      return slot.cardId;
    }
    if (card.contentId === "mom" || card.contentId === "dad") {
      return slot.cardId;
    }
    if (card.contentId === "bff" && darkThreats.length > 0 && !fearApproaching) {
      return slot.cardId;
    }
  }

  // 5. Recruit/ask strong ally in scene
  if (playable(abilityActorId("help")) && scene.some((c) => c.kind === "ally")) {
    return abilityActorId("help");
  }

  // 6. Embrace dark threats (Make Peace pacifies terrors/repressed too!)
  if (playable(abilityActorId("embrace")) && darkThreats.length > 0) {
    return abilityActorId("embrace");
  }

  // 7. Fight serious enemies/terrors — strictly conserve Fight when Fear approaches and no strong backup exists
  const seriousThreat = darkThreats.some(
    (c) => c.kind === "enemy" || c.kind === "terror" || c.altered.repressed,
  );
  if (playable(abilityActorId("fight")) && darkThreats.length > 0) {
    if (!fearApproaching || hasStrongBackupEscape || (seriousThreat && darkThreats.length >= 3)) {
      return abilityActorId("fight");
    }
  }

  // 8. Challenge only when safe (never blind-draw Fear with no strong escape / last AP)
  if (
    playable(abilityActorId("challenge")) &&
    dream.zones.visionCount() > 5 &&
    snap.actions.left >= 2 &&
    (!fearApproaching || hasStrongBackupEscape) &&
    darkThreats.length <= 1
  ) {
    return abilityActorId("challenge");
  }

  // 9. Collapse (prefer upgraded Reshape when dark cards remain; avoid unupgraded unless dire)
  if (
    playable(abilityActorId("collapse")) &&
    (dream.state.abilities.collapse.upgraded
      ? darkThreats.length >= 1
      : darkThreats.length >= 3 && activeLoc?.tone === "d")
  ) {
    return abilityActorId("collapse");
  }

  // 10. Run if scene is overwhelmingly dark and no other line exists
  if (playable(abilityActorId("run")) && darkThreats.length >= 3) {
    return abilityActorId("run");
  }

  return null;
}

/** Runs one chosen action. Returns false when it was cancelled and cost nothing. */
async function takeAction(dream: Dream, action: string | "open_room"): Promise<boolean> {
  if (action === "open_room") {
    const before = dream.state.lockedRoomOpened;
    await dream.openLockedRoom();
    return dream.state.over !== null || dream.state.lockedRoomOpened !== before;
  }
  const { round, used, uses } = dream.state;
  await dream.play(action);
  return (
    dream.state.over !== null ||
    dream.state.round !== round ||
    dream.state.used !== used ||
    dream.state.uses !== uses
  );
}

function buildRanks(memoryCount: number, rng: RandomSource): MemoryRanks {
  const base = rankMultisetForCount(memoryCount as 10 | 15 | 20);
  return {
    bright: rng.shuffle([...base]),
    dark: rng.shuffle([...base]),
  };
}

function fearLikelySoon(dream: Dream): boolean {
  return (
    !dream.fear.inScene() &&
    (dream.zones.visionKnowledge().topThreat !== null ||
      (dream.fear.appearances === 0 && dream.state.round >= 4) ||
      dream.zones.visionCount() <= 18)
  );
}

function earnedUpgradeCount(dream: Dream): number {
  const upgradedAbilities = Object.values(dream.state.abilities).filter((a) => a.upgraded).length;
  return upgradedAbilities + (dream.state.slots - 1) + dream.state.bonus;
}

function evaluatePostScene(
  dream: Dream,
  fearCaughtAtSummary: boolean,
  initialVisionCount: number,
): number {
  dream.fear.syncDynamicValue(dream.zones);
  const snap = dream.snapshot;
  const margin = snap.score.bright - snap.score.dark;
  const fearCaught = fearCaughtAtSummary || Boolean(snap.outcome?.why.includes("caught up with you"));

  // Terminal evaluation (summary fires right before finish() when caught/finalScene).
  // Hard Nightmare Clause: waking with Fear in memory is always a troubled loss.
  if (snap.outcome || fearCaught || dream.zones.finalScene) {
    return margin + (wakingOutcome(snap.score) === "bright" ? 200 : -200);
  }

  // Non-terminal: current memory margin plus continuation equity.
  const progressLeft = Math.max(
    0,
    dream.zones.visionCount() / Math.max(1, initialVisionCount),
  );

  // 1. Remaining deck-stub equity: removing dark equity beats delaying it to the bottom.
  let remainingBrightVisionPts = 0;
  let remainingDarkVisionPts = 0;
  for (const id of dream.zones.visionIdsInOrder) {
    const card = dream.zones.card(id);
    const alignment = dream.zones.alignmentOf(id);
    if (alignment === "bright") remainingBrightVisionPts += card.v;
    else if (alignment === "dark" || alignment === "fear") remainingDarkVisionPts += card.v;
  }
  let continuationValue = 0.55 * (remainingBrightVisionPts - remainingDarkVisionPts);

  // 2. Earned permanent upgrades compound over the remaining rounds.
  continuationValue += earnedUpgradeCount(dream) * 8.0 * progressLeft;

  // 3. Recruited allies offset their sacrificed memory value through future activations.
  for (const slot of dream.zones.allySlots) {
    const ally = dream.zones.card(slot.cardId);
    const strongBonus = STRONG_RECRUIT_TITLES.has(ally.name.toLowerCase()) ? 3 : 0;
    continuationValue += (ally.orig.v * 1.5 + strongBonus) * progressLeft;
  }

  // 4. Cooldown readiness tax: conserve Fight before Fear is due and penalize resting cores.
  const isFightResting = dream.state.abilities.fight.rest > 0;
  if (isFightResting && fearLikelySoon(dream)) continuationValue -= 4.5;
  const restingCoreCount = Object.values(dream.state.abilities).filter((a) => a.rest > 0).length;
  continuationValue -= restingCoreCount * 0.75;

  return margin + continuationValue;
}

async function rolloutActionEV(
  liveDream: Dream,
  action: string | "open_room" | "end_turn",
  seedBase: number,
  samples: number,
  initialVisionCount: number,
  skipped: ReadonlySet<string>,
): Promise<number> {
  let total = 0;
  for (let s = 0; s < samples; s += 1) {
    let summaryCaptured = false;
    let summaryCaught = false;
    let capturedVal = 0;
    let cloneRef!: Dream;
    const host = new SimHeadlessHost(() => cloneRef, (event) => {
      if (event.type === "summary" && !summaryCaptured) {
        summaryCaptured = true;
        // At `summary`, afterScene() has already moved a caught Fear from scene to memory.
        summaryCaught =
          cloneRef.fear.inScene() || cloneRef.zones.hasInMemory(cloneRef.fear.cardId);
        capturedVal = evaluatePostScene(cloneRef, summaryCaught, initialVisionCount);
      }
    });
    const clone = liveDream.fork({
      host,
      rng: createRandom(seedBase + s * 9973),
      shuffleUnknownVisions: true,
      shuffleLocations: true,
    });
    cloneRef = clone;

    const skippedHere = new Set(skipped);
    if (action !== "end_turn" && !(await takeAction(clone, action))) skippedHere.add(action);

    // Only non-"end_turn" candidates run greedy follow-up actions for the rest of the turn;
    // "end_turn" must evaluate stopping immediately with no further actions!
    if (action !== "end_turn" && !summaryCaptured && !clone.state.over) {
      let steps = 0;
      while (!clone.state.over && !summaryCaptured && steps < 6) {
        steps += 1;
        const follow = chooseNextAction(clone, skippedHere);
        if (!follow) break;
        if (!(await takeAction(clone, follow))) skippedHere.add(follow);
      }
    }

    if (!summaryCaptured && !clone.state.over) {
      await clone.endTurn();
    }
    if (clone.state.over) {
      // finish() applies waking ally consolidation and Waking Dark Breach after
      // the summary event; evaluate terminal outcomes from the finalized state.
      const caught = summaryCaught || Boolean(clone.snapshot.outcome?.why.includes("caught up with you"));
      capturedVal = evaluatePostScene(clone, caught, initialVisionCount);
    } else if (!summaryCaptured) {
      capturedVal = evaluatePostScene(
        clone,
        Boolean(clone.snapshot.outcome?.why.includes("caught up with you")),
        initialVisionCount,
      );
    }
    total += capturedVal;
  }
  return total / samples;
}

async function chooseLookaheadAction(
  dream: Dream,
  seedBase: number,
  initialVisionCount: number,
  skipped: ReadonlySet<string>,
): Promise<string | "open_room" | null> {
  const snap = dream.snapshot;
  if (snap.outcome || snap.actions.left <= 0) return null;

  const candidates: (string | "open_room" | "end_turn")[] = ["end_turn"];
  for (const actor of snap.actors) {
    if (actor.playable && !skipped.has(actor.id)) candidates.push(actor.id);
  }
  if (
    !skipped.has("open_room") &&
    !snap.lockedRoomOpened &&
    !dream.isTimeLoopActive() &&
    dream.zones.lockedRoomIdsInOrder.length > 0
  ) {
    candidates.push("open_room");
  }
  if (candidates.length === 1) return null;

  let bestAction: string | "open_room" | "end_turn" = "end_turn";
  let bestScore = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < candidates.length; i += 1) {
    const act = candidates[i]!;
    // Actions touching unknown deck order get 2 Monte Carlo samples; deterministic local actions get 1.
    const stochastic =
      act === "open_room" ||
      act === abilityActorId("challenge") ||
      act === abilityActorId("collapse") ||
      act === abilityActorId("run") ||
      act === "end_turn";
    const ev = await rolloutActionEV(
      dream,
      act,
      seedBase + i * 31337,
      stochastic ? 2 : 1,
      initialVisionCount,
      skipped,
    );
    if (ev > bestScore) {
      bestScore = ev;
      bestAction = act;
    }
  }
  return bestAction === "end_turn" ? null : bestAction;
}

type BrightState = ReadonlyMap<string, { v: number; bright: boolean; zone: string }>;

export function readBrightState(dream: Dream, cardIds: readonly string[]): BrightState {
  return new Map(
    cardIds.map((id) => [
      id,
      {
        v: dream.zones.card(id).v,
        bright: dream.zones.alignmentOf(id) === "bright",
        zone: dream.zones.zoneOf(id),
      },
    ]),
  );
}

/** Bright points drained or flipped between two reads. An ally the player replaced is no loss. */
export function brightPointsLost(before: BrightState, after: BrightState): number {
  let lost = 0;
  for (const [id, was] of before) {
    const now = after.get(id);
    if (!was.bright || !now) continue;
    if (was.zone === "allies" && now.zone === "memory") continue;
    lost += Math.max(0, now.bright ? was.v - now.v : was.v);
  }
  return lost;
}

function dealFrom(
  source: SimSource,
  rng: RandomSource,
): Pick<DreamOptions, "ranks" | "expansion" | "memoryIndices" | "patient" | "carry"> {
  if (source === "base") return { ranks: buildRanks(10, rng) };
  if ("patient" in source) return { ranks: source.patient.ranks, ...source };
  const memoryCount = resolveMemoryCount(source);
  const sampled = sampleExpansionMemories(rng, source.poolMode, memoryCount, source.edition ?? "full");
  return {
    ranks: buildRanks(memoryCount, rng),
    expansion: source,
    memoryIndices: { bright: sampled.brightIndices, dark: sampled.darkIndices },
  };
}

/**
 * Kinds the patients' rules log their effects under. Other rules never open a
 * line of these kinds with a patient card's name.
 */
const PATIENT_EFFECT_KINDS: ReadonlySet<JournalEntryKind> = new Set<JournalEntryKind>([
  "ally_teacher_light",
  "ally_therapist_swap",
  "enemy_backseat_drain",
  "enemy_boss_exhaust",
  "enemy_partner_drain",
  "fear_boss_exhaust",
  "fragile_drain",
  "loc_happy_banish",
  "loc_rooftop_lift",
  "loc_waxmuseum_lock",
  "unlock_room",
]);

/** Ids of the patient's own cards, memories aside: those have no effect of their own. */
export function uniqueEffectCards(patient: PatientDeck): string[] {
  const own = (id: string): boolean => id.startsWith(`${patient.id}_`);
  return [
    ...patient.allyIds.filter(own).map(powerCardId),
    ...patient.enemyIds.filter(own).map(enemyCardId),
    ...patient.locationIds.filter(own).map(locationCardId),
    patient.fear.cardId,
  ];
}

export async function simulateSingleRun(
  source: SimSource,
  seed: number,
  policy: SimPolicy = "greedy",
): Promise<SimRunResult> {
  const rng = createRandom(seed);
  const deal = dealFrom(source, rng);

  const diagnostics: SimDiagnostics = {
    unspentAP_cooldownLocked: 0,
    brightPtsBanishedByDarkMem: 0,
    brightPtsDrainedOrFlipped: 0,
    lockedRoomNetBreachPts: 0,
  };
  let onSummary: () => void = () => {};
  let dreamRef!: Dream;
  const host = new SimHeadlessHost(() => dreamRef, (event) => {
    if (event.type === "summary") onSummary();
  });

  const dream = new Dream({
    ...deal,
    host,
    rng,
  });
  dreamRef = dream;
  const initialVisionCount = dream.zones.visionCount();

  const initialBrightIds = dream.zones
    .allCards()
    .filter((card) => dream.zones.alignmentOf(card.id) === "bright")
    .map((card) => card.id);
  let previousBright = readBrightState(dream, initialBrightIds);
  const trackBrightAttrition = () => {
    const current = readBrightState(dream, initialBrightIds);
    diagnostics.brightPtsDrainedOrFlipped += brightPointsLost(previousBright, current);
    previousBright = current;
  };
  onSummary = trackBrightAttrition;

  const draftedCards = dream.zones
    .allCards()
    .filter((c) => c.kind === "ally" || c.kind === "enemy" || c.kind === "loc" || c.kind === "terror")
    .map((c) => ({ id: c.id, name: c.name, kind: c.kind, value: c.orig.v }));

  const effectCards = (deal.patient ? uniqueEffectCards(deal.patient) : []).map((id) =>
    dream.zones.card(id),
  );
  const effectsSeen = new Set<string>();

  let actionsTaken = 0;
  let aborted = false;
  await dream.start();
  if (!dream.state.over) trackBrightAttrition();

  let guard = 0;
  while (!dream.state.over && guard < 80) {
    guard += 1;
    let roundActions = 0;
    let startedNextRound = false;
    const skipped = new Set<string>();
    while (!dream.state.over && roundActions < 12) {
      const next =
        policy === "lookahead"
          ? await chooseLookaheadAction(
              dream,
              seed + guard * 1009 + roundActions * 131,
              initialVisionCount,
              skipped,
            )
          : chooseNextAction(dream, skipped);
      if (!next) break;
      roundActions += 1;
      const roundBefore = dream.state.round;
      if (!(await takeAction(dream, next))) {
        // Cancelled: leave this one alone for the rest of the turn and try something else.
        skipped.add(next);
        continue;
      }
      if (next !== "open_room") actionsTaken += 1;
      if (!dream.state.over) trackBrightAttrition();
      if (!dream.state.over && dream.state.round !== roundBefore) {
        startedNextRound = true;
        break;
      }
    }
    if (dream.state.over) break;
    if (startedNextRound) continue;
    const endSnap = dream.snapshot;
    // A place that only restricts writes no journal line: it shows as a refused action.
    for (const card of effectCards) {
      if (endSnap.actors.some((actor) => actor.whyNot?.includes(card.name))) effectsSeen.add(card.id);
    }
    const leftover = endSnap.actions.left;
    if (leftover > 0 && endSnap.actors.every((actor) => !actor.playable)) {
      const cooldownBlocked = endSnap.actors.some(
        (actor) =>
          actor.rest > 0 ||
          actor.whyNot === "resting" ||
          (actor.whyNot?.startsWith("blocked") ?? false),
      );
      if (cooldownBlocked) diagnostics.unspentAP_cooldownLocked += leftover;
    }
    await dream.endTurn();
    if (!dream.state.over) trackBrightAttrition();
  }
  if (!dream.state.over) aborted = true;

  const snap = dream.snapshot;
  const rounds = Math.max(1, snap.round);
  const contestsBright: [boolean, boolean, boolean] = [
    snap.score.contests[0]!.brightCount > snap.score.contests[0]!.darkCount,
    snap.score.contests[1]!.brightCount > snap.score.contests[1]!.darkCount,
    snap.score.contests[2]!.brightCount > snap.score.contests[2]!.darkCount,
  ];
  const fearCaught = Boolean(snap.outcome?.why.includes("caught up with you"));
  const rawDiff =
    dream.zones
      .memoryCards()
      .reduce(
        (acc, c) =>
          acc +
          (dream.zones.alignmentOf(c.id) === "bright"
            ? c.v
            : dream.zones.alignmentOf(c.id) === "dark" || dream.zones.alignmentOf(c.id) === "fear"
              ? -c.v
              : 0),
        0,
      );
  const fearInMemory = dream.zones.hasInMemory(dream.fear.cardId);
  const upgradesEarned = earnedUpgradeCount(dream);
  const alliesRecruited = dream.state.journal.filter((entry) => entry.kind === "ally_join").length;
  for (const card of effectCards) {
    const acted = snap.journal.some(
      (entry) => PATIENT_EFFECT_KINDS.has(entry.kind) && entry.text.startsWith(card.name),
    );
    if (acted) effectsSeen.add(card.id);
  }
  diagnostics.brightPtsBanishedByDarkMem = snap.diagnostics?.brightPtsBanishedByDarkMem ?? 0;
  diagnostics.lockedRoomNetBreachPts = snap.diagnostics?.lockedRoomNetBreachPts ?? 0;

  return {
    won: wakingOutcome(snap.score) === "bright",
    margin: snap.score.bright - snap.score.dark,
    fearCaught,
    rounds,
    actionsTaken,
    contestsBright,
    bossId: dream.fear.bossId,
    draftedCards,
    aborted,
    rawDiff,
    fearInMemory,
    upgradesEarned,
    alliesRecruited,
    effectsSeen: [...effectsSeen],
    ...diagnostics,
  };
}

export async function runSimBatch(
  label: string,
  source: SimSource,
  runs: number,
  baseSeed: number,
  policy: SimPolicy = "greedy",
): Promise<{ summary: SimCellSummary; results: SimRunResult[] }> {
  const results: SimRunResult[] = [];
  let wins = 0;
  let marginSum = 0;
  let rawDiffSum = 0;
  let fearCaught = 0;
  let fearInMem = 0;
  let roundSum = 0;
  let apSum = 0;
  let aborted = 0;
  const diagnostics: SimDiagnostics = {
    unspentAP_cooldownLocked: 0,
    brightPtsBanishedByDarkMem: 0,
    brightPtsDrainedOrFlipped: 0,
    lockedRoomNetBreachPts: 0,
  };
  let upgradeSum = 0;
  let allySum = 0;
  const cBright: [number, number, number] = [0, 0, 0];
  const patient = typeof source === "object" && "patient" in source ? source.patient : null;
  const effectRuns = new Map((patient ? uniqueEffectCards(patient) : []).map((id) => [id, 0]));

  for (let i = 0; i < runs; i += 1) {
    const res = await simulateSingleRun(source, baseSeed + i * 7919, policy);
    results.push(res);
    if (res.aborted) {
      aborted += 1;
      continue;
    }
    if (res.won) wins += 1;
    marginSum += res.margin;
    rawDiffSum += res.rawDiff;
    if (res.fearCaught) fearCaught += 1;
    if (res.fearInMemory) fearInMem += 1;
    roundSum += res.rounds;
    apSum += res.actionsTaken / res.rounds;
    diagnostics.unspentAP_cooldownLocked += res.unspentAP_cooldownLocked;
    diagnostics.brightPtsBanishedByDarkMem += res.brightPtsBanishedByDarkMem;
    diagnostics.brightPtsDrainedOrFlipped += res.brightPtsDrainedOrFlipped;
    diagnostics.lockedRoomNetBreachPts += res.lockedRoomNetBreachPts;
    upgradeSum += res.upgradesEarned;
    allySum += res.alliesRecruited;
    for (const id of res.effectsSeen) effectRuns.set(id, (effectRuns.get(id) ?? 0) + 1);
    for (let k = 0; k < 3; k += 1) {
      if (res.contestsBright[k]) cBright[k] += 1;
    }
  }

  const valid = Math.max(1, runs - aborted);
  return {
    summary: {
      label,
      depth: typeof source === "object" && "depth" in source ? source.depth : 0,
      policy,
      runs,
      aborted,
      winRate: (wins / valid) * 100,
      meanMargin: marginSum / valid,
      meanRawDiff: rawDiffSum / valid,
      fearCaughtRate: (fearCaught / valid) * 100,
      fearInMemoryRate: (fearInMem / valid) * 100,
      meanRounds: roundSum / valid,
      meanApPerRound: apSum / valid,
      contestBrightRates: [
        (cBright[0] / valid) * 100,
        (cBright[1] / valid) * 100,
        (cBright[2] / valid) * 100,
      ],
      unspentAP_cooldownLocked: diagnostics.unspentAP_cooldownLocked / valid,
      avgUpgradesEarned: upgradeSum / valid,
      avgAlliesRecruited: allySum / valid,
      effectRates: Object.fromEntries(
        [...effectRuns].map(([id, count]) => [id, (count / valid) * 100]),
      ),
      brightPtsBanishedByDarkMem: diagnostics.brightPtsBanishedByDarkMem / valid,
      brightPtsDrainedOrFlipped: diagnostics.brightPtsDrainedOrFlipped / valid,
      lockedRoomNetBreachPts: diagnostics.lockedRoomNetBreachPts / valid,
    },
    results,
  };
}

export async function runBossSweep(
  runsPerBoss: number,
  depth: 3 | 5,
  baseSeed: number,
  policy: SimPolicy = "greedy",
): Promise<SimCellSummary[]> {
  const out: SimCellSummary[] = [];
  for (let i = 0; i < BOSS_ARCHETYPE_IDS.length; i += 1) {
    const bossId = BOSS_ARCHETYPE_IDS[i]!;
    const { summary } = await runSimBatch(
      bossId,
      { poolMode: "dream-weave", depth, edition: "full", bossId },
      runsPerBoss,
      baseSeed + i * 1_000_003,
      policy,
    );
    out.push(summary);
  }
  return out;
}

export async function runCardMarginalAudit(
  runs: number,
  baseSeed: number,
  policy: SimPolicy = "greedy",
  depth: LucidityDepth = 2,
): Promise<{ baseline: SimCellSummary; cards: CardDeltaSummary[] }> {
  const { summary: baseline, results } = await runSimBatch(
    `Full Mode A D${depth}`,
    { poolMode: "dream-weave", depth, edition: "full" },
    runs,
    baseSeed,
    policy,
  );
  const acc = new Map<string, { card: DraftedCard; runs: number; wins: number; margin: number }>();
  for (const res of results) {
    if (res.aborted) continue;
    for (const card of res.draftedCards) {
      const entry = acc.get(card.id) ?? { card, runs: 0, wins: 0, margin: 0 };
      entry.runs += 1;
      if (res.won) entry.wins += 1;
      entry.margin += res.margin;
      acc.set(card.id, entry);
    }
  }

  const cards: CardDeltaSummary[] = [];
  const bracketDeltas = new Map<string, number[]>();
  for (const [cardId, stat] of acc.entries()) {
    const meta = stat.card;
    const winRate = (stat.wins / stat.runs) * 100;
    const winDeltaPp = winRate - baseline.winRate;
    const valueBracket = `${meta.kind}:${meta.value}`;
    const bracket = bracketDeltas.get(valueBracket) ?? [];
    bracket.push(winDeltaPp);
    bracketDeltas.set(valueBracket, bracket);
    const meanMargin = stat.margin / stat.runs;
    cards.push({
      cardId,
      name: meta.name,
      kind: meta.kind,
      valueBracket,
      draftedRuns: stat.runs,
      winRate,
      winDeltaPp,
      bracketMeanWinDeltaPp: 0,
      outlier: false,
      meanMargin,
      marginDelta: meanMargin - baseline.meanMargin,
    });
  }
  for (const card of cards) {
    const deltas = bracketDeltas.get(card.valueBracket) ?? [];
    const bracketMean = deltas.reduce((sum, value) => sum + value, 0) / Math.max(1, deltas.length);
    card.bracketMeanWinDeltaPp = bracketMean;
    card.outlier = Math.abs(card.winDeltaPp - bracketMean) > 3.5;
  }
  cards.sort((a, b) => a.kind.localeCompare(b.kind) || a.winDeltaPp - b.winDeltaPp);
  return { baseline, cards };
}
