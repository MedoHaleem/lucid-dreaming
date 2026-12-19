import { Dream } from "./dream";
import {
  BOSS_ARCHETYPE_IDS,
  ExpansionRuntime,
  rankMultisetForCount,
  resolveMemoryCount,
  sampleExpansionMemories,
} from "./expansion";
import { FearLifecycle } from "./fear";
import { createRandom } from "./random";
import {
  abilityActorId,
  powerCardId,
  type AbilityKey,
  type AbilityState,
  type BossArchetypeId,
  type Card,
  type DreamAnswer,
  type DreamChoice,
  type DreamHost,
  type DreamState,
  type ExpansionConfig,
  type JournalEntryKind,
  type LucidityDepth,
  type MemoryRanks,
  type RandomSource,
} from "./types";
import { DreamZones } from "./zones";

export type SimPolicy = "greedy" | "lookahead";

export interface SimRunResult {
  won: boolean;
  margin: number;
  fearCaught: boolean;
  rounds: number;
  actionsTaken: number;
  contestsBright: [boolean, boolean, boolean];
  bossId: BossArchetypeId | null;
  draftedCards: string[];
  aborted: boolean;
  rawDiff: number;
  fearInMemory: boolean;
  unspentAP_cooldownLocked: number;
  upgradesEarned: number;
  alliesRecruited: number;
  brightPtsBanishedByDarkMem: number;
  brightPtsDrainedOrFlipped: number;
  lockedRoomNetBreachPts: number;
}

export interface SimCellSummary {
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
  unspentAP_cooldownLocked: number;
  avgUpgradesEarned: number;
  avgAlliesRecruited: number;
  brightPtsBanishedByDarkMem: number;
  brightPtsDrainedOrFlipped: number;
  lockedRoomNetBreachPts: number;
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

function createExpertResponder(getDream: () => Dream): (req: DreamChoice) => DreamAnswer {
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
        t.includes("weight")
      ) {
        const cardIds = ids.filter((id) => !id.startsWith("ability:"));
        const threat = pickHighestThreat(dream, cardIds);
        if (threat && threatScore(dream, dream.zones.card(threat)) > 0) {
          return { kind: "pickOnBoard", cardId: threat };
        }
        if (req.cancelable && (t.includes("second card") || t.includes("optional") || t.includes("secret room"))) {
          return { kind: "pickOnBoard", cardId: null };
        }
        return { kind: "pickOnBoard", cardId: pickLowestBright(dream, cardIds) ?? ids[0] ?? null };
      }

      const fallbackCards = ids.filter((id) => !id.startsWith("ability:"));
      return { kind: "pickOnBoard", cardId: pickHighestThreat(dream, fallbackCards) ?? ids[0] ?? null };
    }

    if (req.kind === "pickFromFan") {
      const ids = req.cardIds;
      if (ids.length === 0) return { kind: "pickFromFan", cardId: null };
      const t = req.title.toLowerCase();
      if (t.includes("banish") || t.includes("push") || t.includes("farthest")) {
        const dark = pickHighestThreat(
          dream,
          ids.filter((id) => dream.zones.alignmentOf(id) !== "bright" && !dream.fear.isFear(id)),
        );
        return { kind: "pickFromFan", cardId: dark ?? (req.cancelable ? null : ids[0] ?? null) };
      }
      // Promoting next location / bright card
      const bright = ids.filter((id) => dream.zones.alignmentOf(id) === "bright");
      return { kind: "pickFromFan", cardId: bright[0] ?? ids[0] ?? null };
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
        const hasFragile = dream.zones.sceneCards().some((c) => c.altered.fragile);
        return { kind: "chooseOption", optionId: hasFragile ? "boost" : "swap" };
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

function chooseNextAction(dream: Dream): string | "open_room" | null {
  const snap = dream.snapshot;
  if (snap.outcome || snap.actions.left <= 0) return null;

  const playable = (id: string) => dream.actorAvailability(id).playable;
  const scene = dream.zones.sceneCards();
  const fearInScene = dream.fear.inScene();
  const activeLoc = dream.zones.activeLocation();
  const timeLoop = dream.isTimeLoopActive();
  const darkThreats = scene.filter((c) => dream.zones.alignmentOf(c.id) !== "bright");
  const canOpenRoom =
    !snap.lockedRoomOpened && !timeLoop && dream.zones.lockedRoomIdsInOrder.length > 0;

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
  const fearApproaching =
    !fearInScene &&
    (dream.zones.visionKnowledge().topThreat !== null ||
      (dream.fear.appearances === 0 && snap.round >= 4) ||
      dream.zones.visionCount() <= 18);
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

function buildRanks(memoryCount: number, rng: RandomSource): MemoryRanks {
  const base = rankMultisetForCount(memoryCount as 10 | 15 | 20);
  return {
    bright: rng.shuffle([...base]),
    dark: rng.shuffle([...base]),
  };
}

function cloneCard(card: Card): Card {
  return {
    ...card,
    orig: { ...card.orig },
    altered: { ...card.altered },
  };
}

/**
 * Lossless, non-cheating clone of a live `Dream` for 1-turn EV rollouts.
 * Unknown (non-bookmarked) visions are shuffled with a fresh rollout RNG so
 * the lookahead policy never peeks at hidden card order.
 */
function cloneDreamForRollout(
  src: Dream,
  rolloutSeed: number,
  host: DreamHost,
): Dream {
  const rng = createRandom(rolloutSeed);
  const srcZones = src.zones as unknown as Record<string, unknown>;
  const srcById = srcZones.byId as Map<string, Card>;
  const clonedCards = new Map<string, Card>();
  for (const [id, card] of srcById.entries()) {
    clonedCards.set(id, cloneCard(card));
  }

  const visionIds = [...(srcZones.visionIds as string[])];
  const knownMap = srcZones.knownVisions as Map<string, { align: string; label: string }>;
  // Fair rollout: randomize positions of non-bookmarked visions without touching known ones.
  const unknownPositions: number[] = [];
  const unknownIds: string[] = [];
  for (let i = 0; i < visionIds.length; i += 1) {
    const id = visionIds[i]!;
    if (!knownMap.has(id)) {
      unknownPositions.push(i);
      unknownIds.push(id);
    }
  }
  if (unknownIds.length > 1) {
    rng.shuffle(unknownIds);
    for (let i = 0; i < unknownPositions.length; i += 1) {
      visionIds[unknownPositions[i]!] = unknownIds[i]!;
    }
  }

  const zones = Object.create(DreamZones.prototype) as DreamZones;
  Object.assign(zones, {
    byId: clonedCards,
    visionIds,
    locationIds: rng.shuffle([...(srcZones.locationIds as string[])]),
    sceneIds: [...(srcZones.sceneIds as string[])],
    memoryIds: [...(srcZones.memoryIds as string[])],
    banishedIds: [...(srcZones.banishedIds as string[])],
    roomIds: [...(srcZones.roomIds as string[])],
    alliedSlots: (srcZones.alliedSlots as { cardId: string; rest: number }[]).map((s) => ({ ...s })),
    activePlaceId: srcZones.activePlaceId,
    heldPlaceId: srcZones.heldPlaceId,
    persistingSceneIds: [...(srcZones.persistingSceneIds as string[])],
    _finalScene: srcZones._finalScene,
    shufflingBlocked: srcZones.shufflingBlocked,
    resetCardHook: srcZones.resetCardHook,
    knownVisions: new Map(
      [...knownMap.entries()].map(([k, v]) => [k, { ...v }]),
    ),
    rng,
  });

  const srcFear = src.fear as unknown as Record<string, unknown>;
  const fear = Object.create(FearLifecycle.prototype) as FearLifecycle;
  Object.assign(fear, {
    zones,
    cardId: srcFear.cardId,
    bossId: srcFear.bossId,
    baseOffset: srcFear.baseOffset,
    maxAppearances: srcFear.maxAppearances,
    maxUpgrades: srcFear.maxUpgrades,
    appearances: srcFear.appearances,
    momUsed: srcFear.momUsed,
    pendingUpgrades: srcFear.pendingUpgrades,
    upgradesEarned: srcFear.upgradesEarned,
    baseValue: srcFear.baseValue,
  });

  let expansion: ExpansionRuntime | null = null;
  if (src.expansion) {
    expansion = new ExpansionRuntime(
      {
        poolMode: src.expansion.poolMode,
        edition: src.expansion.edition,
        depth: src.expansion.depth,
        bossId: src.expansion.bossId ?? "random",
        fullMemories: src.expansion.fullMemories,
        memoryCount: src.expansion.memoryCount,
      },
      src.expansion.bossId,
      src.expansion.memoryBrightIndices,
      src.expansion.memoryDarkIndices,
    );
    expansion.ranLastScene = src.expansion.ranLastScene;
    expansion.breachTriggered = src.expansion.breachTriggered;
    expansion.darkPlaceFatigueCount = src.expansion.darkPlaceFatigueCount;
    expansion.ranThisScene = src.expansion.ranThisScene;
  }

  const abilities = {} as Record<AbilityKey, AbilityState>;
  for (const [k, v] of Object.entries(src.state.abilities)) {
    abilities[k as AbilityKey] = { ...v };
  }
  const state: DreamState = {
    ...src.state,
    abilities,
    abilitiesUsedThisRound: [...src.state.abilitiesUsedThisRound],
    log: [...src.state.log],
    journal: src.state.journal.map((entry) => ({ ...entry })),
    marks: [...src.state.marks],
    over: src.state.over ? { ...src.state.over } : null,
  };

  const srcDream = src as unknown as Record<string, unknown>;
  const cloned = Object.create(Dream.prototype) as Dream;
  Object.assign(cloned, {
    options: { ...(srcDream.options as object), host, rng },
    zones,
    fear,
    rng,
    state,
    expansion,
    finalAnnouncementSent: srcDream.finalAnnouncementSent,
    started: srcDream.started,
    _busy: false,
    abilityUsesThisRound: srcDream.abilityUsesThisRound,
    suppressedShuffleBlock: srcDream.suppressedShuffleBlock,
    playUsedFightOrRun: false,
  });
  return cloned;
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
    return margin + (snap.score.title === "You wake at peace" ? 200 : -200);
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
  const upgradedCount = Object.values(dream.state.abilities).filter((a) => a.upgraded).length;
  const earnedUpgradeCount = upgradedCount + (dream.state.slots - 1) + dream.state.bonus;
  continuationValue += earnedUpgradeCount * 8.0 * progressLeft;

  // 3. Recruited allies offset their sacrificed memory value through future activations.
  for (const slot of dream.zones.allySlots) {
    const ally = dream.zones.card(slot.cardId);
    const strongBonus = STRONG_RECRUIT_TITLES.has(ally.name.toLowerCase()) ? 3 : 0;
    continuationValue += (ally.orig.v * 1.5 + strongBonus) * progressLeft;
  }

  // 4. Cooldown readiness tax: conserve Fight before Fear is due and penalize resting cores.
  const fearLikelySoon =
    !dream.fear.inScene() &&
    (dream.zones.visionKnowledge().topThreat !== null ||
      (dream.fear.appearances === 0 && snap.round >= 4) ||
      dream.zones.visionCount() <= 18);
  const isFightResting = dream.state.abilities.fight.rest > 0;
  if (isFightResting && fearLikelySoon) continuationValue -= 4.5;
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
): Promise<number> {
  let total = 0;
  for (let s = 0; s < samples; s += 1) {
    let summaryCaptured = false;
    let summaryCaught = false;
    let capturedVal = 0;
    let cloneRef!: Dream;
    const host: DreamHost = {
      present(event) {
        if (event.type === "summary" && !summaryCaptured) {
          summaryCaptured = true;
          // At `summary`, afterScene() has already moved a caught Fear from scene to memory.
          summaryCaught =
            cloneRef.fear.inScene() || cloneRef.zones.hasInMemory(cloneRef.fear.cardId);
          capturedVal = evaluatePostScene(cloneRef, summaryCaught, initialVisionCount);
        }
      },
      choose: async (req) => createExpertResponder(() => cloneRef)(req),
    };
    const clone = cloneDreamForRollout(liveDream, seedBase + s * 9973, host);
    cloneRef = clone;

    if (action === "open_room") {
      await clone.openLockedRoom();
    } else if (action !== "end_turn") {
      await clone.play(action);
    }

    // Only non-"end_turn" candidates run greedy follow-up actions for the rest of the turn;
    // "end_turn" must evaluate stopping immediately with no further actions!
    if (action !== "end_turn" && !summaryCaptured && !clone.state.over) {
      let steps = 0;
      while (!clone.state.over && !summaryCaptured && steps < 6) {
        steps += 1;
        const follow = chooseNextAction(clone);
        if (!follow) break;
        if (follow === "open_room") {
          const before = clone.state.lockedRoomOpened;
          await clone.openLockedRoom();
          if (clone.state.lockedRoomOpened === before) break;
        } else {
          const beforeUsed = clone.state.used;
          const beforeUses = clone.state.uses;
          await clone.play(follow);
          if (clone.state.used === beforeUsed && clone.state.uses === beforeUses) break;
        }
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
): Promise<string | "open_room" | null> {
  const snap = dream.snapshot;
  if (snap.outcome || snap.actions.left <= 0) return null;

  const candidates: (string | "open_room" | "end_turn")[] = ["end_turn"];
  for (const actor of snap.actors) {
    if (actor.playable) candidates.push(actor.id);
  }
  if (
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
    );
    if (ev > bestScore) {
      bestScore = ev;
      bestAction = act;
    }
  }
  return bestAction === "end_turn" ? null : bestAction;
}

export async function simulateSingleRun(
  config: ExpansionConfig,
  seed: number,
  policy: SimPolicy = "greedy",
): Promise<SimRunResult> {
  const rng = createRandom(seed);
  const edition = config.edition ?? "full";
  const memoryCount = resolveMemoryCount(config);
  const sampled = sampleExpansionMemories(rng, config.poolMode, memoryCount, edition);
  const ranks = buildRanks(memoryCount, rng);

  const telemetry = {
    unspentAP_cooldownLocked: 0,
    brightPtsBanishedByDarkMem: 0,
    brightPtsDrainedOrFlipped: 0,
    lockedRoomNetBreachPts: 0,
  };
  let onSummary: () => void = () => {};
  let dreamRef!: Dream;
  const host: DreamHost = {
    present(event) {
      if (event.type === "summary") onSummary();
    },
    choose: async (req) => createExpertResponder(() => dreamRef)(req),
  };

  const dream = new Dream({
    ranks,
    host,
    rng,
    expansion: config,
    memoryIndices: { bright: sampled.brightIndices, dark: sampled.darkIndices },
  });
  dreamRef = dream;
  const initialVisionCount = dream.zones.visionCount();

  const initialBrightIds = dream.zones
    .allCards()
    .filter((card) => dream.zones.alignmentOf(card.id) === "bright")
    .map((card) => card.id);
  const readBrightState = () => {
    const state = new Map<string, { v: number; bright: boolean }>();
    for (const id of initialBrightIds) {
      const card = dream.zones.card(id);
      state.set(id, { v: card.v, bright: dream.zones.alignmentOf(id) === "bright" });
    }
    return state;
  };
  let previousBright = readBrightState();
  const trackBrightAttrition = () => {
    const current = readBrightState();
    for (const [id, before] of previousBright) {
      if (!before.bright) continue;
      const after = current.get(id);
      if (!after) continue;
      if (!after.bright) telemetry.brightPtsDrainedOrFlipped += Math.max(0, before.v);
      else if (after.v < before.v) telemetry.brightPtsDrainedOrFlipped += before.v - after.v;
    }
    previousBright = current;
  };
  onSummary = trackBrightAttrition;

  const originalLog = dream.log.bind(dream);
  const originalMoveToBanished = dream.zones.moveToBanished.bind(dream.zones);
  const originalMoveToMemory = dream.zones.moveToMemory.bind(dream.zones);
  let lastBanished: { v: number; bright: boolean } | null = null;
  let lastMovedToMemory: { v: number; bright: boolean } | null = null;
  dream.zones.moveToBanished = (cardId) => {
    const card = dream.zones.card(cardId);
    lastBanished = { v: card.v, bright: dream.zones.alignmentOf(cardId) === "bright" };
    originalMoveToBanished(cardId);
  };
  dream.zones.moveToMemory = (cardId) => {
    const card = dream.zones.card(cardId);
    lastMovedToMemory = { v: card.v, bright: dream.zones.alignmentOf(cardId) === "bright" };
    originalMoveToMemory(cardId);
  };
  dream.log = (kind: JournalEntryKind, text: string) => {
    if (kind === "dark_mem_banish" && lastBanished) {
      if (lastBanished.bright) telemetry.brightPtsBanishedByDarkMem += lastBanished.v;
      lastBanished = null;
    } else if (kind === "waking_dark_breach" && lastMovedToMemory) {
      telemetry.lockedRoomNetBreachPts += lastMovedToMemory.bright
        ? -lastMovedToMemory.v
        : lastMovedToMemory.v;
      lastMovedToMemory = null;
    }
    originalLog(kind, text);
  };

  const draftedCards = dream.zones
    .allCards()
    .filter((c) => c.kind === "ally" || c.kind === "enemy" || c.kind === "loc" || c.kind === "terror")
    .map((c) => c.id);

  let actionsTaken = 0;
  let aborted = false;
  await dream.start();
  if (!dream.state.over) trackBrightAttrition();

  let guard = 0;
  while (!dream.state.over && guard < 80) {
    guard += 1;
    let roundActions = 0;
    let startedNextRound = false;
    while (!dream.state.over && roundActions < 12) {
      const next =
        policy === "lookahead"
          ? await chooseLookaheadAction(
              dream,
              seed + guard * 1009 + roundActions * 131,
              initialVisionCount,
            )
          : chooseNextAction(dream);
      if (!next) break;
      roundActions += 1;
      if (next === "open_room") {
        const before = dream.state.lockedRoomOpened;
        await dream.openLockedRoom();
        if (!dream.state.over) trackBrightAttrition();
        if (dream.state.lockedRoomOpened === before) break;
      } else {
        const roundBefore = dream.state.round;
        const beforeUsed = dream.state.used;
        const beforeUses = dream.state.uses;
        await dream.play(next);
        actionsTaken += 1;
        if (!dream.state.over) trackBrightAttrition();
        if (!dream.state.over && dream.state.round !== roundBefore) {
          startedNextRound = true;
          break;
        }
        if (dream.state.used === beforeUsed && dream.state.uses === beforeUses && !dream.state.over) {
          break;
        }
      }
    }
    if (dream.state.over) break;
    if (startedNextRound) continue;
    const endSnap = dream.snapshot;
    const leftover = endSnap.actions.left;
    if (leftover > 0 && endSnap.actors.every((actor) => !actor.playable)) {
      const cooldownBlocked = endSnap.actors.some(
        (actor) =>
          actor.rest > 0 ||
          actor.whyNot === "resting" ||
          (actor.whyNot?.startsWith("blocked") ?? false),
      );
      if (cooldownBlocked) telemetry.unspentAP_cooldownLocked += leftover;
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
  const upgradesEarned =
    Object.values(dream.state.abilities).filter((ability) => ability.upgraded).length +
    (dream.state.slots - 1) +
    dream.state.bonus;
  const alliesRecruited = dream.state.journal.filter((entry) => entry.kind === "ally_join").length;

  return {
    won: snap.score.title === "You wake at peace",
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
    unspentAP_cooldownLocked: telemetry.unspentAP_cooldownLocked,
    upgradesEarned,
    alliesRecruited,
    brightPtsBanishedByDarkMem: telemetry.brightPtsBanishedByDarkMem,
    brightPtsDrainedOrFlipped: telemetry.brightPtsDrainedOrFlipped,
    lockedRoomNetBreachPts: telemetry.lockedRoomNetBreachPts,
  };
}

export async function runSimBatch(
  label: string,
  config: ExpansionConfig,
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
  let upgradeSum = 0;
  let allySum = 0;
  let apLeftSum = 0;
  let banishedByDarkMemSum = 0;
  let drainedOrFlippedSum = 0;
  let breachSum = 0;
  const cBright: [number, number, number] = [0, 0, 0];

  for (let i = 0; i < runs; i += 1) {
    const res = await simulateSingleRun(config, baseSeed + i * 7919, policy);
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
    apLeftSum += res.unspentAP_cooldownLocked;
    upgradeSum += res.upgradesEarned;
    allySum += res.alliesRecruited;
    banishedByDarkMemSum += res.brightPtsBanishedByDarkMem;
    drainedOrFlippedSum += res.brightPtsDrainedOrFlipped;
    breachSum += res.lockedRoomNetBreachPts;
    for (let k = 0; k < 3; k += 1) {
      if (res.contestsBright[k]) cBright[k] += 1;
    }
  }

  const valid = Math.max(1, runs - aborted);
  return {
    summary: {
      label,
      depth: config.depth,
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
      unspentAP_cooldownLocked: apLeftSum / valid,
      avgUpgradesEarned: upgradeSum / valid,
      avgAlliesRecruited: allySum / valid,
      brightPtsBanishedByDarkMem: banishedByDarkMemSum / valid,
      brightPtsDrainedOrFlipped: drainedOrFlippedSum / valid,
      lockedRoomNetBreachPts: breachSum / valid,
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
): Promise<{ baseline: SimCellSummary; cards: CardDeltaSummary[] }> {
  const { summary: baseline, results } = await runSimBatch(
    "Full Mode A D2",
    { poolMode: "dream-weave", depth: 2, edition: "full" },
    runs,
    baseSeed,
    policy,
  );
  const sampleDream = new Dream({
    ranks: { bright: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], dark: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] },
    host: { present() {}, async choose() { return { kind: "pickOnBoard", cardId: null }; } },
    expansion: { poolMode: "deep-rem", depth: 2, edition: "full", memoryCount: 10 },
  });
  const metaById = new Map<string, { name: string; kind: string; value: number }>();
  for (const c of sampleDream.zones.allCards()) {
    if (c.kind === "ally" || c.kind === "enemy" || c.kind === "loc" || c.kind === "terror") {
      metaById.set(c.id, { name: c.name, kind: c.kind, value: c.orig.v });
    }
  }

  const acc = new Map<string, { runs: number; wins: number; margin: number }>();
  for (const res of results) {
    if (res.aborted) continue;
    for (const id of res.draftedCards) {
      const entry = acc.get(id) ?? { runs: 0, wins: 0, margin: 0 };
      entry.runs += 1;
      if (res.won) entry.wins += 1;
      entry.margin += res.margin;
      acc.set(id, entry);
    }
  }

  const cards: CardDeltaSummary[] = [];
  const bracketDeltas = new Map<string, number[]>();
  for (const [cardId, stat] of acc.entries()) {
    const meta = metaById.get(cardId);
    if (!meta) continue;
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
