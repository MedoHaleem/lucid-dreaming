import { ABILITY_KEYS, ABILITY_RULES, type AbilityCost } from "./abilities";
import type { ActionDescriptor, AskSettings, DreamContext, ShowCardsSettings } from "./contracts";
import { openOnPatient, type PatientDeck } from "./campaign/patient";
import { BASE_DECK, expansionDeck, type DeckList } from "./deck";
import { collectorRestsAbility, ENEMY_RULES } from "./enemies";
import {
  ExpansionRuntime,
  TERROR_REVEAL_EFFECTS,
  TERROR_RULES,
  bossCardId,
  buildExpansionPool,
  isBreachCard,
  isExpansionCardId,
  terrorCardId,
  type ExpansionConfig,
} from "./expansion";
import { FearLifecycle } from "./fear";
import { LOCATION_RULES, currentLocationRule, locationRestriction } from "./locations";
import { POWER_RULES, type PowerAvailability } from "./powers";
import { createRandom } from "./random";
import { scoreDream } from "./scoring";
import {
  abilityActorId,
  enemyCardId,
  FEAR_CARD_ID,
  freshAlterations,
  locationCardId,
  powerCardId,
  type AbilityKey,
  type AbilityState,
  type ActorView,
  type AllyId,
  type Card,
  type CardView,
  type ChoiceOption,
  type DreamChoice,
  type DreamCue,
  type DreamHost,
  type DreamSnapshot,
  type DreamState,
  type FanIntent,
  type EnemyId,
  type JournalEntry,
  type JournalEntryKind,
  type JournalFinishKind,
  type MemoryRanks,
  type RandomSource,
  type Resolution,
  type SpotTone,
  type TerrorId,
  type TutorialPreset,
} from "./types";
import { DreamZones } from "./zones";

export type { TutorialPreset } from "./types";

const ALLY_POWER_COST: AbilityCost = { actionPoints: 1, hospitalUses: 1, restTurns: 2 };

export interface DreamOptions {
  ranks: MemoryRanks;
  host: DreamHost;
  rng?: RandomSource;
  /**
   * Deterministic starting stacks for the guided tutorial. When provided, the
   * preset's ranks and seed win over `ranks` and `rng`, the initial shuffle is
   * skipped, no locked-room cards are dealt, and cards outside the preset
   * stay unplaced. Omit it for a normal randomized game.
   */
  tutorialPreset?: TutorialPreset;
  /** Optional Shadows of the Subconscious expansion configuration. Omit for vanilla Base Mode. */
  expansion?: ExpansionConfig;
  /** Selected 10 bright & 10 dark memory indices (0..14) sampled for expansion ranking. */
  memoryIndices?: { bright: number[]; dark: number[] };
  /**
   * A campaign patient's deck in place of the base deck, played by base rules
   * with the patient's own `ranks`. Never combined with `expansion` or `tutorialPreset`.
   */
  patient?: PatientDeck;
  /** Card id of the memory carried into the patient's dream, one of the patient's `carry`. */
  carry?: string;
}

type ActorRef =
  | { id: string; kind: "ability"; key: AbilityKey; rest: number; upgraded: boolean }
  | { id: string; kind: "ally"; cardId: string; rest: number; upgraded: false };

type Availability = { playable: boolean; whyNot: string | null };

/**
 * The DOM-free game module. The browser adapter and headless tests drive the
 * same small interface: start(), play(), endTurn(), openLockedRoom() and a
 * read-only snapshot. Choices and presentation go through DreamHost.
 */
export class Dream implements DreamContext {
  readonly zones: DreamZones;
  readonly fear: FearLifecycle;
  readonly rng: RandomSource;
  readonly state: DreamState;
  readonly expansion: ExpansionRuntime | null;

  private finalAnnouncementSent = false;
  private started = false;
  /** True while a public flow (start/play/endTurn/openLockedRoom) is running. */
  private _busy = false;
  /** Core ability uses this round (excludes recruited ally powers, matching GLOSSARY.md). */
  private abilityUsesThisRound = 0;
  /** Remembers Infinite Library's shuffle-block while Travel Companion blanks it for the round. */
  private suppressedShuffleBlock = false;
  /** True when the current play() action executed Fight or Run (directly or borrowed). */
  private playUsedFightOrRun = false;
  /** The ability or ally being used, until its cost is applied. */
  private actorInUse: ActorRef | null = null;
  /** Opening journal lines waiting for something to really happen (see withIntro). */
  private pendingIntros: JournalEntry[] = [];

  constructor(private readonly options: DreamOptions) {
    const preset = options.tutorialPreset;
    const patient = options.patient;
    if (patient && (preset || options.expansion)) {
      throw new Error("A patient's dream cannot be combined with an expansion or the tutorial");
    }
    const { carry } = options;
    if (carry && !patient?.carry.includes(carry)) {
      throw new Error(`This dream has no such memory to carry in: ${carry}`);
    }
    this.rng = preset ? createRandom(preset.seed) : (options.rng ?? createRandom());
    this.state = {
      abilities: Object.fromEntries(
        ABILITY_KEYS.map((key) => [key, { rest: 0, upgraded: false }]),
      ) as Record<AbilityKey, AbilityState>,
      bonus: 0,
      roundBonus: 0,
      used: 0,
      uses: 0,
      challenged: false,
      allyPushBlocked: false,
      locationTextBlanked: false,
      cloudscapeRefreshUsed: false,
      abilitiesUsedThisRound: [],
      abilitiesPlayedThisRound: [],
      round: 0,
      phase: "draw",
      lockedRoomOpened: false,
      slots: 1,
      log: [],
      journal: [],
      marks: [],
      sceneLogStart: 0,
      over: null,
      diagnostics: {
        brightPtsBanishedByDarkMem: 0,
        lockedRoomNetBreachPts: 0,
      },
    };

    const expansionConfig = preset ? undefined : options.expansion;
    let built: BuiltCards;
    let fearCardId = FEAR_CARD_ID;
    let bossId = null;

    if (expansionConfig) {
      const pool = buildExpansionPool(expansionConfig, this.rng, options.memoryIndices);
      bossId = pool.bossId;
      fearCardId = bossId ? bossCardId(bossId) : FEAR_CARD_ID;
      this.expansion = new ExpansionRuntime(
        expansionConfig,
        bossId,
        pool.brightIndices,
        pool.darkIndices,
      );
      built = buildCards(options.ranks, expansionDeck(pool, this.expansion), this.expansion);
    } else {
      this.expansion = null;
      const deck = patient ?? BASE_DECK;
      fearCardId = deck.fear.cardId;
      built = buildCards((preset ?? patient ?? options).ranks, deck, null);
    }

    const cards = built.cards;
    const byId = new Map(cards.map((card) => [card.id, card]));

    let visionIds: string[];
    let roomIds: string[];
    let locationIds: string[];

    if (preset) {
      // The tutorial owns the exact stacks: no shuffle, no auto-dealt locked
      // room, and no fear insertion. Cards outside the preset stay unplaced.
      visionIds = [...preset.visionIds];
      roomIds = [];
      locationIds = [...preset.locationIds];
      for (const card of cards) card.seen = false;
    } else {
      const lockedRoomCount = this.expansion?.lockedRoomSize ?? 3;
      visionIds = this.rng.shuffle(built.visionIds);
      roomIds = visionIds.splice(0, lockedRoomCount);
      const half = Math.ceil(visionIds.length / 2);
      const fearIndex = half + this.rng.int(visionIds.length - half + 1);
      visionIds.splice(fearIndex, 0, fearCardId);
      if (patient) openOnPatient(patient, { visionIds, roomIds }, this.rng, carry);

      for (const card of cards) card.seen = false;
      const firstRoomId = roomIds[0];
      const firstRoomCard = firstRoomId ? byId.get(firstRoomId) : undefined;
      if (firstRoomCard) firstRoomCard.seen = true;

      locationIds = this.rng.shuffle(built.locationIds);
    }

    if (carry) byId.get(carry)!.carried = true;

    this.zones = new DreamZones(
      cards,
      { visionIds, lockedRoomIds: roomIds, locationIds },
      this.rng,
    );
    if (this.expansion?.hasRepressedAndFragile) {
      this.zones.setResetCardHook(applyDepthOneMemoryFlags);
    }
    this.fear = new FearLifecycle(this.zones, {
      cardId: fearCardId,
      bossId,
      baseOffset: this.expansion?.hasEnduringNightmare ? 15 : 13,
      maxAppearances: this.expansion ? this.expansion.fearCrumbleAt : 4,
      maxUpgrades: this.expansion ? this.expansion.upgradeCap : Number.POSITIVE_INFINITY,
      onEnter: patient?.fearOnEnter,
    });
  }

  get host(): DreamHost {
    return this.options.host;
  }

  /**
   * Supported fork seam for tools and simulators: returns an independent copy
   * of this Dream with a fresh host and RNG. Zone, fear and expansion state are
   * copied through their own modules; no caller reaches into private fields.
   */
  fork(options: {
    host: DreamHost;
    rng: RandomSource;
    shuffleUnknownVisions?: boolean;
    shuffleLocations?: boolean;
  }): Dream {
    const zones = this.zones.fork(options.rng, {
      shuffleUnknownVisions: options.shuffleUnknownVisions,
      shuffleLocations: options.shuffleLocations,
    });
    const fear = this.fear.fork(zones);
    const expansion = this.expansion?.fork() ?? null;
    const abilities = {} as Record<AbilityKey, AbilityState>;
    for (const key of ABILITY_KEYS) abilities[key] = { ...this.state.abilities[key] };
    const state: DreamState = {
      ...this.state,
      abilities,
      abilitiesUsedThisRound: [...this.state.abilitiesUsedThisRound],
      abilitiesPlayedThisRound: [...this.state.abilitiesPlayedThisRound],
      log: [...this.state.log],
      journal: this.state.journal.map((entry) => ({ ...entry })),
      marks: [...this.state.marks],
      over: this.state.over ? { ...this.state.over } : null,
      diagnostics: { ...this.state.diagnostics },
    };
    const clone = Object.create(Dream.prototype) as Dream;
    Object.assign(clone, {
      options: { ...this.options, host: options.host, rng: options.rng },
      zones,
      fear,
      rng: options.rng,
      state,
      expansion,
      finalAnnouncementSent: this.finalAnnouncementSent,
      started: this.started,
      _busy: false,
      abilityUsesThisRound: this.abilityUsesThisRound,
      suppressedShuffleBlock: this.suppressedShuffleBlock,
      playUsedFightOrRun: false,
      actorInUse: null,
      pendingIntros: [],
    });
    return clone;
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await this.runFlow(async () => {
      await this.offerEarlyLucidSpark();
      await this.startRound();
    });
  }

  async play(actorId: string): Promise<void> {
    if (this._busy || this.state.over) return;
    const actor = this.findActor(actorId);
    if (!actor) throw new Error(`Unknown actor: ${actorId}`);
    if (!this.actorAvailability(actorId).playable) return;

    await this.runFlow(async () => {
      const cost = this.costFor(actor);
      const wasCloudscapeActive = this.isCloudscapeActive();
      this.playUsedFightOrRun = false;
      this.actorInUse = actor;
      let result: Resolution;
      try {
        if (actor.kind === "ability") {
          result = await ABILITY_RULES[actor.key].resolve(this, actor.upgraded);
        } else {
          result = await this.usePower(actor.cardId);
        }
        if (!result) return;

        if (actor.kind === "ability") this.recordAbilityUsed(actor.key);
        this.applyCost(actor, cost);
        this.actorInUse = null;
        await this.settle();
        if (
          this.playUsedFightOrRun &&
          wasCloudscapeActive &&
          !this.state.cloudscapeRefreshUsed
        ) {
          this.state.cloudscapeRefreshUsed = true;
          await this.refreshUpTo(
            1,
            "the Floating Cloudscape: refresh 1 other resting ability or recruited ally?",
            { excludeCardId: actor.id },
          );
        }
        await this.offerUpgrade();
        if (result === "end") await this.afterScene();
      } finally {
        this.playUsedFightOrRun = false;
        this.actorInUse = null;
      }
    });
  }

  async endTurn(): Promise<void> {
    if (this._busy || this.state.over) return;
    await this.runFlow(() => this.resolveEndTurn());
  }

  async openLockedRoom(): Promise<void> {
    if (this._busy || this.state.over) return;
    await this.runFlow(() => this.unlock());
  }

  get snapshot(): DreamSnapshot {
    this.fear.syncDynamicValue(this.zones);
    const cardViews: Record<string, CardView> = {};
    for (const card of this.zones.allCards()) cardViews[card.id] = toCardView(card);
    const score = scoreDream(this.zones, {
      darkWinsTies: this.expansion?.darkWinsContestTies ?? false,
    });
    const max = 3 + this.state.bonus + this.state.roundBonus;

    const snap: DreamSnapshot = {
      cards: cardViews,
      zones: this.zones.snapshot(),
      visionKnowledge: this.zones.visionKnowledge(),
      actors: this.actorIds().map((id) => this.actorView(id)),
      actions: {
        max,
        left: Math.max(0, max - this.state.used),
        used: this.state.used,
        uses: this.state.uses,
        bonus: this.state.bonus,
        roundBonus: this.state.roundBonus,
      },
      slots: this.state.slots,
      round: this.state.round,
      phase: this.state.phase,
      lockedRoomOpened: this.state.lockedRoomOpened,
      locationTextBlanked: this.state.locationTextBlanked,
      allyPushBlocked: this.state.allyPushBlocked,
      log: [...this.state.log],
      journal: this.state.journal.map((entry) => ({ ...entry })),
      marks: [...this.state.marks],
      sceneLogStart: this.state.sceneLogStart,
      fear: {
        appearances: this.fear.appearances,
        momUsed: this.fear.momUsed,
        pendingUpgrades: this.fear.pendingUpgrades,
        upgradesEarned: this.fear.upgradesEarned,
        maxUpgrades:
          this.fear.maxUpgrades === Number.POSITIVE_INFINITY ? null : this.fear.maxUpgrades,
        maxAppearances: this.fear.maxAppearances,
      },
      score,
      outcome: this.state.over
        ? { ...this.state.over, title: score.title }
        : null,
      diagnostics: { ...this.state.diagnostics },
    };
    if (this.expansion) {
      snap.expansion = this.expansion.toSnapshot(this.fear.upgradesEarned);
      snap.expansion.runBlocked = this.isConsecutiveRunBlocked();
    }
    return snap;
  }

  // ── DreamHost boundary helpers ────────────────────────────────────────────

  log(kind: JournalEntryKind, text: string): void {
    for (const entry of this.pendingIntros.splice(0)) this.writeLog(entry);
    this.writeLog({ kind, text });
  }

  private writeLog(entry: JournalEntry): void {
    this.state.log.push(entry.text);
    this.state.journal.push({ ...entry });
  }

  /**
   * Journal an opening line only once the work it introduces really happens:
   * it is written just before the first line that follows, or when the work
   * succeeds silently, and never when the player cancels.
   */
  async withIntro(
    kind: JournalEntryKind,
    text: string,
    work: () => Promise<Resolution>,
  ): Promise<Resolution> {
    const intro: JournalEntry = { kind, text };
    this.pendingIntros.push(intro);
    let result: Resolution = false;
    try {
      result = await work();
    } finally {
      const index = this.pendingIntros.indexOf(intro);
      if (index >= 0) {
        this.pendingIntros.splice(index, 1);
        if (result) this.writeLog(intro);
      }
    }
    return result;
  }

  private async wait(ms: number): Promise<void> {
    await this.host.present({ type: "wait", ms });
  }

  async settle(ms = 420): Promise<void> {
    await this.host.present({ type: "render" });
    await this.wait(ms);
  }

  async spot(cardId: string, caption: string, tone: SpotTone = "boon"): Promise<void> {
    await this.host.present({ type: "spot", cardId, caption, tone });
    await this.wait(900);
  }

  async unspot(): Promise<void> {
    await this.host.present({ type: "unspot" });
    await this.wait(220);
  }

  async cue(cue: DreamCue): Promise<void> {
    await this.host.present({ type: "cue", cue });
  }

  async pickOnBoard(
    title: string,
    candidateIds: readonly string[],
    cancelable = true,
  ): Promise<string | null> {
    const candidates = [...candidateIds];
    if (candidates.length === 0) return null;
    await this.host.present({ type: "render" });
    const answer = await this.host.choose({
      kind: "pickOnBoard",
      title,
      candidateIds: candidates,
      cancelable,
    });
    if (answer.kind !== "pickOnBoard") throw new Error("Host answered the wrong choice");
    if (answer.cardId !== null && !candidates.includes(answer.cardId)) {
      throw new Error(`Host selected a card outside the choice: ${answer.cardId}`);
    }
    return answer.cardId;
  }

  async pickFromFan(
    title: string,
    cardIds: readonly string[],
    cancelable = true,
    intent?: FanIntent,
  ): Promise<string | null> {
    const cards = [...cardIds];
    const answer = await this.host.choose({
      kind: "pickFromFan",
      title,
      cardIds: cards,
      cancelable,
      ...(intent ? { intent } : {}),
    });
    if (answer.kind !== "pickFromFan") throw new Error("Host answered the wrong choice");
    if (answer.cardId !== null && !cards.includes(answer.cardId)) {
      throw new Error(`Host selected a card outside the fan: ${answer.cardId}`);
    }
    if (answer.cardId === null && !cancelable) {
      throw new Error("Host cancelled a required choice");
    }
    return answer.cardId;
  }

  async orderCards(title: string, cardIds: readonly string[]): Promise<string[] | null> {
    const cards = [...cardIds];
    const answer = await this.host.choose({
      kind: "orderCards",
      title,
      cardIds: cards,
      cancelable: true,
    });
    if (answer.kind !== "orderCards") throw new Error("Host answered the wrong choice");
    if (answer.cardIds !== null) {
      const same =
        answer.cardIds.length === cards.length &&
        new Set(answer.cardIds).size === cards.length &&
        answer.cardIds.every((id) => cards.includes(id));
      if (!same) throw new Error("Host returned an invalid card order");
    }
    return answer.cardIds;
  }

  async ask(
    title: string,
    options: readonly ChoiceOption[],
    settings: AskSettings = {},
  ): Promise<string | null> {
    const cancelable = settings.cancelable ?? false;
    const request: DreamChoice = {
      kind: "chooseOption",
      title,
      options: [...options],
      cancelable,
      cancelLabel: settings.cancelLabel,
      note: settings.note,
    };
    const answer = await this.host.choose(request);
    if (answer.kind !== "chooseOption") throw new Error("Host answered the wrong choice");
    if (answer.optionId !== null) {
      if (!options.some((option) => option.id === answer.optionId)) {
        throw new Error(`Host selected an unknown option: ${answer.optionId}`);
      }
    } else if (!cancelable) {
      throw new Error("Host cancelled a required choice");
    }
    return answer.optionId;
  }

  async showCards(
    title: string,
    cardIds: readonly string[],
    settings: ShowCardsSettings = {},
  ): Promise<void> {
    await this.host.present({
      type: "showCards",
      title,
      cardIds: [...cardIds],
      buttonLabel: settings.buttonLabel ?? "Continue",
      note: settings.note,
    });
  }

  // ── Round lifecycle ───────────────────────────────────────────────────────

  private async runFlow(work: () => Promise<void>): Promise<void> {
    // A flow is a single transaction: overlapping public calls are dropped
    // instead of interleaving their prompts, cues and state changes.
    if (this._busy) return;
    this._busy = true;
    try {
      await work();
      if (this.state.over) await this.host.present({ type: "finished" });
    } finally {
      this._busy = false;
    }
  }

  private async startRound(): Promise<void> {
    if (this.state.over) return;
    this.state.phase = "draw";

    if (this.state.round > 0) {
      for (const key of ABILITY_KEYS) {
        if (this.state.abilities[key].rest > 0) this.state.abilities[key].rest -= 1;
      }
      this.zones.tickAllyRests();
    }

    this.state.used = 0;
    this.state.uses = 0;
    this.state.roundBonus = 0;
    this.abilityUsesThisRound = 0;
    this.state.challenged = false;
    this.state.allyPushBlocked = false;
    this.state.locationTextBlanked = false;
    if (this.suppressedShuffleBlock) {
      this.suppressedShuffleBlock = false;
      if (this.zones.activeLocation()?.contentId === "library") {
        this.zones.shufflingBlocked = true;
      }
    }
    this.state.cloudscapeRefreshUsed = false;
    this.state.abilitiesUsedThisRound = [];
    this.state.abilitiesPlayedThisRound = [];
    this.state.sceneLogStart = this.state.log.length;
    if (this.state.sceneLogStart > 0) this.state.marks.push(this.state.sceneLogStart);

    if (this.zones.visionCount() === 0 && !this.zones.heldId) {
      this.finish("end_visions_out", "The visions have run out.");
      return;
    }

    if (!this.zones.activeLocationId) {
      if (this.zones.locationCount() === 0) {
        this.finish("end_no_places", "There are no more places to dream.");
        return;
      }
      this.zones.drawNextLocation();
      await this.settle(650);
    }

    const location = this.zones.activeLocationCard();
    const firstVisit = (location.rounds ?? 0) === 0;
    location.rounds = (location.rounds ?? 0) + 1;
    this.state.round += 1;
    const isReturn = (location.rounds ?? 0) > 1;
    this.log(isReturn ? "loc_return" : "loc_enter", `${location.name}${isReturn ? " returns" : ""}.`);
    if (firstVisit) {
      await this.cue({ kind: "locationArrive", cardId: location.id, tone: location.tone ?? "?" });
    }

    this.zones.beginSceneFromHeld();
    await this.settle(200);

    for (let index = 0; index < (location.draw ?? 0); index++) {
      await this.drawVision();
    }
    await this.arrive(location, firstVisit);
    if (!this.state.over) this.state.phase = "player";
  }

  private async arrive(location: Card, firstVisit: boolean): Promise<void> {
    const rule = currentLocationRule(this);
    if (firstVisit) {
      if (rule?.announce) await this.spot(location.id, `${location.name}: ${location.text}`);
    }
    await rule?.extraReveal?.(this, location);
    if (firstVisit) {
      if (
        this.expansion?.hasDeepVault &&
        location.tone === "d" &&
        this.expansion.hasRemainingDarkPlaceFatigue
      ) {
        const fatigueRest = this.expansion.hasEnduringNightmare ? 2 : 1;
        const chosen = await this.restChosenReadyCoreAbility(
          `Dark-Place Fatigue: choose a ready ability to rest ${fatigueRest}.`,
          fatigueRest,
        );
        if (chosen) {
          this.expansion.darkPlaceFatigueCount += 1;
          await this.cue({ kind: "workDrain", sourceId: location.id, targetIds: [chosen] });
          this.log("dark_place_fatigue", `Dark-Place Fatigue rests ${this.actorName(chosen)}.`);
          await this.settle(350);
        }
      }
      await rule?.enter?.(this, location);
    }
    await this.unspot();
  }

  takeVision(cardId?: string): string | null {
    if (cardId === undefined && this.zones.visionCount() === 0) return null;
    return this.zones.takeFromVisions(cardId);
  }

  checkFinalScene(): void {
    if (this.zones.finalScene && !this.finalAnnouncementSent) {
      this.finalAnnouncementSent = true;
      this.log("final_scene", "The last visions. This is the final scene.");
    }
  }

  async revealVision(cardId: string): Promise<void> {
    this.checkFinalScene();
    const survives = await this.fear.appear(this, cardId);
    if (!survives) return;
    this.zones.addToScene(cardId);
    if (!this.fear.isFear(cardId)) {
      await this.cue({ kind: "cardDeal", cardId });
    }
    await this.settle(400);
    if (this.fear.isFear(cardId)) {
      await this.cue({ kind: "fearEnter", cardId, appearances: this.fear.appearances });
      await this.fear.afterEnter(this, cardId);
      return;
    }
    const card = this.zones.card(cardId);
    if (card.kind === "terror") {
      await TERROR_REVEAL_EFFECTS[card.contentId as TerrorId]?.({
        log: (kind, text) => this.log(kind, text),
        drawVision: () => this.drawVision(),
        clearKnownVisions: (options) => this.zones.clearKnownVisions(options),
        moveLastVisionsToFront: (count) => this.zones.moveLastVisionsToFront(count),
        visionCount: () => this.zones.visionCount(),
      });
    }
  }

  async drawVision(): Promise<string | null> {
    if (this.zones.visionCount() === 0) return null;
    const cardId = this.zones.takeFromVisions();
    await this.revealVision(cardId);
    return cardId;
  }

  async pushAway(cardId: string, options?: { fromFightOrRun?: boolean }): Promise<void> {
    if (this.fear.isFear(cardId)) {
      await this.fear.escape(this, cardId);
      return;
    }
    const activeLoc = this.zones.activeLocation();
    const labyrinthShuffle =
      Boolean(options?.fromFightOrRun) &&
      activeLoc?.contentId === "labyrinth" &&
      !this.isLocationTextBlanked() &&
      !this.zones.shufflingBlocked;
    this.zones.returnToVisions(cardId, { shuffle: labyrinthShuffle, fresh: true });
    this.log(
      labyrinthShuffle ? "loc_labyrinth_shuffle" : "vision_drifts_farthest",
      labyrinthShuffle
        ? `${this.zones.card(cardId).name} is shuffled into the visions.`
        : `${this.zones.card(cardId).name} drifts farthest from you.`,
    );
    await this.settle();
  }

  async banishFromScene(cardId: string): Promise<boolean> {
    if (this.fear.isFear(cardId)) {
      await this.fear.escape(this, cardId);
      return true;
    }
    this.zones.moveToBanished(cardId);
    return false;
  }

  async leaveLocation(keep: boolean, reason?: "run" | "collapse"): Promise<void> {
    // Leaving cannot be cancelled any more, so an ability that led here through
    // an ally (Ask for Help → Best Friend → Run) already counts as used.
    if (this.actorInUse?.kind === "ability") this.recordAbilityUsed(this.actorInUse.key);
    if (reason === "run") {
      const location = this.zones.activeLocation();
      const locationRule = currentLocationRule(this);
      if (location && locationRule?.onLeaveByRun) {
        await locationRule.onLeaveByRun(this, location);
      }
    }
    if (this.zones.activeLocationId) {
      this.zones.moveActiveLocationTo(keep ? "memory" : "banished");
    }
    await this.settle();
  }

  recordAbilityUsed(key: AbilityKey): void {
    if (key === "fight" || key === "run") {
      this.playUsedFightOrRun = true;
    }
    if (!this.state.abilitiesUsedThisRound.includes(key)) {
      this.state.abilitiesUsedThisRound.push(key);
    }
  }

  isLocationTextBlanked(): boolean {
    return this.state.locationTextBlanked;
  }

  blankLocationTextForRound(): void {
    this.state.locationTextBlanked = true;
    if (this.zones.shufflingBlocked) {
      this.suppressedShuffleBlock = true;
      this.zones.shufflingBlocked = false;
    }
  }

  blockAllyPushesForRound(): void {
    this.state.allyPushBlocked = true;
  }

  isAllyPushBlocked(): boolean {
    if (this.state.allyPushBlocked) return true;
    const activeLoc = this.zones.activeLocation();
    return activeLoc?.contentId === "aquarium" && !this.isLocationTextBlanked();
  }

  isTimeLoopActive(): boolean {
    return this.zones.hasInScene(terrorCardId("timeloop"));
  }

  private isCloudscapeActive(): boolean {
    const activeLoc = this.zones.activeLocation();
    return activeLoc?.contentId === "cloudscape" && !this.isLocationTextBlanked();
  }

  /** Depth III+: Run cannot be used two scenes in a row, except at Floating Cloudscape. */
  isConsecutiveRunBlocked(): boolean {
    return Boolean(
      this.expansion?.hasNoConsecutiveRun &&
        this.expansion.ranLastScene &&
        !this.isCloudscapeActive(),
    );
  }

  private isStairwellActive(): boolean {
    const activeLoc = this.zones.activeLocation();
    return activeLoc?.contentId === "stairwell" && !this.isLocationTextBlanked();
  }

  /** Endless Stairwell only lowers a rest to 1; everywhere else a refresh readies the actor. */
  private refreshedRest(): number {
    return this.isStairwellActive() ? 1 : 0;
  }

  /** Resting actors a refresh would really change. */
  private refreshableActorIds(excludeCardId?: string): string[] {
    const targetRest = this.refreshedRest();
    return this.actorIds().filter(
      (id) => id !== excludeCardId && this.actorRest(id) > targetRest,
    );
  }

  canRefreshAny(excludeCardId?: string): boolean {
    return !this.isTimeLoopActive() && this.refreshableActorIds(excludeCardId).length > 0;
  }

  async refresh(title: string): Promise<void> {
    if (this.isTimeLoopActive()) {
      this.log("timeloop_block", "Time Loop blocks refreshing resting abilities and allies.");
      return;
    }
    const resting = this.refreshableActorIds();
    if (resting.length === 0) return;
    const chosen = await this.pickOnBoard(title, resting, false);
    if (!chosen) return;
    const targetRest = this.refreshedRest();
    this.setActorRest(chosen, targetRest);
    this.log(
      targetRest === 1 ? "loc_stairwell_rest" : "actor_ready",
      targetRest === 1
        ? `${this.actorName(chosen)} drops to rest 1 (Endless Stairwell).`
        : `${this.actorName(chosen)} is ready again.`,
    );
    await this.cue({ kind: "abilityRefresh", actorId: chosen });
    await this.settle();
  }

  async refreshUpTo(
    count: number,
    title: string,
    options: { excludeCardId?: string } = {},
  ): Promise<number> {
    if (this.isTimeLoopActive()) {
      this.log("timeloop_block", "Time Loop blocks refreshing resting abilities and allies.");
      return 0;
    }
    let refreshed = 0;
    const targetRest = this.refreshedRest();
    for (let step = 0; step < count; step++) {
      const resting = this.refreshableActorIds(options.excludeCardId);
      if (resting.length === 0) break;
      const prompt = count === 1 ? title : `${title} (${step + 1} of ${count})`;
      const chosen = await this.pickOnBoard(prompt, resting, true);
      if (!chosen) break;
      this.setActorRest(chosen, targetRest);
      this.log(
        targetRest === 1 ? "loc_stairwell_rest" : "actor_ready",
        targetRest === 1
          ? `${this.actorName(chosen)} drops to rest 1 (Endless Stairwell).`
          : `${this.actorName(chosen)} is ready again.`,
      );
      await this.cue({ kind: "abilityRefresh", actorId: chosen });
      await this.settle();
      refreshed += 1;
    }
    return refreshed;
  }

  /**
   * Actors a rest effect can pick. The one being used right now is left out:
   * its own cost is applied afterwards and would overwrite the effect.
   */
  readyActorIds(): string[] {
    return this.actorIds().filter(
      (id) => id !== this.actorInUse?.id && this.actorRest(id) === 0,
    );
  }

  async restChosenReadyCoreAbility(title: string, restTurns: number): Promise<string | null> {
    const candidates = this.readyActorIds().filter((id) => id.startsWith("ability:"));
    if (candidates.length === 0) return null;
    const chosen = await this.pickOnBoard(title, candidates, false);
    if (!chosen) return null;
    this.setActorRest(chosen, restTurns);
    return chosen;
  }

  grantRoundActionBonus(amount = 1): void {
    this.state.roundBonus += amount;
  }

  private async resolveEndTurn(): Promise<void> {
    this.state.phase = "dark";
    await this.cue({ kind: "turnEnd" });
    this.fear.syncDynamicValue(this.zones);
    const activeRule = currentLocationRule(this);
    if (activeRule?.blocksDarkTurn) {
      const blockedIds = this.zones
        .sceneCards()
        .filter((card) => this.zones.alignmentOf(card.id) === "dark")
        .map((card) => card.id);
      if (blockedIds.length > 0) {
        await this.cue({ kind: "heavenShield", cardIds: blockedIds });
        await this.settle(320);
      }
    } else {
      // Snapshot acting queue once: dmem, enemy, and the Doppelganger Fear.
      // Ties: dmem before enemy before doppel-fear, then scene order.
      const queue = this.zones
        .sceneCards()
        .map((card, index) => ({ card, index }))
        .filter(
          ({ card }) =>
            card.kind === "dmem" ||
            card.kind === "enemy" ||
            (card.kind === "fear" && this.isDoppelActing(card)),
        )
        .sort((a, b) => {
          const pa = a.card.kind === "dmem" ? 0 : a.card.kind === "enemy" ? 1 : 2;
          const pb = b.card.kind === "dmem" ? 0 : b.card.kind === "enemy" ? 1 : 2;
          return b.card.v - a.card.v || pa - pb || a.index - b.index;
        })
        .map(({ card }) => card);
      let enemyActed = false;
      let darkMemoriesActed = 0;
      for (const darkCard of queue) {
        if (!this.zones.hasInScene(darkCard.id)) continue;
        const isEnemy = darkCard.kind === "enemy";
        await this.spot(
          darkCard.id,
          `${darkCard.name}: ${darkCard.text}`,
          darkCard.contentId === "devil" || darkCard.kind === "fear" ? "fear" : "threat",
        );
        if (darkCard.kind === "dmem") {
          await this.resolveDarkCard(darkCard, darkMemoriesActed === 0);
          darkMemoriesActed += 1;
        } else {
          await this.resolveDarkCard(darkCard);
        }
        if (isEnemy) enemyActed = true;
        await this.unspot();
      }

      if (enemyActed) await this.drainFragileMemories();

      await this.runEnemyShoves();

      if (this.zones.hasInScene(terrorCardId("falling"))) {
        const victim = this.zones
          .sceneCards()
          .filter(
            (card) => this.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored,
          )
          .sort((a, b) => b.v - a.v)[0];
        if (victim) {
          await this.spot(terrorCardId("falling"), "Falling Forever claims a bright card.", "fear");
          await this.cue({ kind: "darkSinge", cardId: victim.id });
          this.zones.moveToBanished(victim.id);
          this.log("falling_banish", `Falling Forever banishes ${victim.name}.`);
          await this.settle(500);
          await this.unspot();
        }
      }

      if (this.zones.hasInScene(terrorCardId("undertow"))) {
        const drainedIds: string[] = [];
        for (const card of this.zones.sceneCards()) {
          if (this.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored) {
            card.v = Math.max(0, card.v - 2);
            card.altered.drained = true;
            drainedIds.push(card.id);
          }
        }
        if (drainedIds.length > 0) {
          await this.spot(terrorCardId("undertow"), "Drowning Undertow pulls bright cards under.", "fear");
          await this.cue({ kind: "partnerDrain", cardIds: drainedIds });
          this.log("undertow_drain", "Drowning Undertow reduces every unanchored bright card by 2.");
          await this.settle(400);
          await this.unspot();
        }
        if (!this.isAllyPushBlocked()) {
          const allyPool = this.zones
            .sceneCards()
            .filter((card) => card.kind === "ally" && !card.altered.anchored);
          if (allyPool.length > 0) {
            const victim = this.rng.pick(allyPool);
            await this.spot(terrorCardId("undertow"), "Drowning Undertow sweeps an ally away.", "fear");
            this.zones.returnToVisions(victim.id, { shuffle: true, fresh: true });
            this.log("undertow_push", `Drowning Undertow pushes ${victim.name} back into the visions.`);
            if (!this.zones.shufflingBlocked) await this.cue({ kind: "deckShuffle" });
            await this.settle(400);
            await this.unspot();
          }
        }
      }

      if (this.zones.hasInScene(terrorCardId("intruder"))) {
        const target = this.zones
          .sceneCards()
          .filter(
            (card) => this.zones.alignmentOf(card.id) === "bright" && !card.altered.anchored,
          )
          .sort((a, b) => b.v - a.v)[0];
        if (target) {
          await this.spot(terrorCardId("intruder"), "Shadow Intruder locks a bright card away.", "fear");
          await this.cue({ kind: "exLock", cardIds: [target.id] });
          this.zones.lockInRoom(target.id, true);
          this.log("intruder_lock", `Shadow Intruder locks ${target.name} face-up in the locked room.`);
          await this.settle(400);
          await this.unspot();
        }
      }
    }

    this.fear.syncDynamicValue(this.zones);
    const location = this.zones.activeLocation();
    const locationRule = currentLocationRule(this);
    if (location && locationRule?.afterDark) {
      await locationRule.afterDark(this, location);
    }

    await this.afterScene();
  }

  private isDoppelActing(card: Card): boolean {
    return this.fear.bossId === "doppel" && this.fear.isFear(card.id);
  }

  private async drainFragileMemories(): Promise<void> {
    const fragileDrained: string[] = [];
    for (const card of this.zones.sceneCards()) {
      if (card.altered.fragile && !card.altered.anchored) {
        card.v = Math.max(0, card.v - 2);
        card.altered.drained = true;
        fragileDrained.push(card.id);
      }
    }
    if (fragileDrained.length > 0) {
      this.log("fragile_drain", "Fragile bright memories lose 2 value under enemy pressure.");
      await this.cue({ kind: "partnerDrain", cardIds: fragileDrained });
      await this.settle(400);
    }
  }

  /** Used by Depth III+ Post-Dark Collapse: the highest surviving Enemy acts. */
  async runHighestSurvivingEnemy(): Promise<void> {
    if (currentLocationRule(this)?.blocksDarkTurn) return;
    const enemy = this.zones
      .sceneCards()
      .filter((card) => card.kind === "enemy")
      .sort((a, b) => b.v - a.v)[0];
    if (!enemy) return;
    await this.spot(enemy.id, `${enemy.name}: ${enemy.text}`, "threat");
    await this.resolveDarkCard(enemy);
    await this.unspot();
    await this.drainFragileMemories();
  }

  private async runEnemyShoves(): Promise<void> {
    if (this.isAllyPushBlocked()) return;
    const enemies = this.zones
      .sceneCards()
      .filter((card) => card.kind === "enemy")
      .map((card) => card.id);
    for (const enemyId of enemies) {
      const victimPool = this.zones
        .sceneCards()
        .filter((card) => card.kind === "ally" && !card.altered.anchored);
      if (victimPool.length === 0) continue;
      const victim = this.rng.pick(victimPool);
      const enemy = this.zones.card(enemyId);
      await this.spot(enemyId, `${enemy.name} pushes an ally away.`, "threat");
      await this.cue({ kind: "enemyShove", enemyId, victimId: victim.id });
      this.zones.returnToVisions(victim.id, { shuffle: true, fresh: true });
      this.log("ally_drifts_away", `${victim.name} drifts away, back into the dream.`);
      if (!this.zones.shufflingBlocked) await this.cue({ kind: "deckShuffle" });
      await this.unspot();
    }
  }

  private async drainHighestUnanchoredBright(
    label: string,
    kind: JournalEntryKind = "repressed_drain",
  ): Promise<boolean> {
    const drainTarget = this.zones
      .sceneCards()
      .filter(
        (item) => this.zones.alignmentOf(item.id) === "bright" && !item.altered.anchored,
      )
      .sort((a, b) => b.v - a.v)[0];
    if (!drainTarget) return false;
    drainTarget.v = Math.max(0, drainTarget.v - 2);
    drainTarget.altered.drained = true;
    this.log(kind, `${label} drains 2 from ${drainTarget.name}.`);
    await this.cue({ kind: "partnerDrain", cardIds: [drainTarget.id] });
    await this.settle(350);
    return true;
  }

  private async resolveDarkCard(card: Card, allowBanish = true): Promise<void> {
    if (card.kind === "dmem") {
      if (!allowBanish) {
        // Only the highest-value Dark Memory banishes (or triggers Repressed);
        // each additional Dark Memory is exactly -2 attrition.
        await this.drainHighestUnanchoredBright(card.name, "dark_mem_drain");
        return;
      }
      const poolroomsSuppress =
        this.zones.activeLocation()?.contentId === "poolrooms" &&
        this.zones.activeLocation()?.tone === "?" &&
        !this.isLocationTextBlanked();
      if (card.altered.repressed && !poolroomsSuppress) {
        await this.drainHighestUnanchoredBright(`Repressed ${card.name}`, "repressed_drain");
      }
      const victims = this.zones
        .sceneCards()
        .filter((item) => item.kind === "bmem" && !item.altered.anchored);
      if (victims.length === 0) return;
      const victim = this.rng.pick(victims);
      await this.cue({ kind: "darkSinge", cardId: victim.id });
      this.zones.moveToBanished(victim.id);
      this.state.diagnostics.brightPtsBanishedByDarkMem += victim.v;
      this.log("dark_mem_banish", `${card.name} banishes ${victim.name}.`);
      await this.settle(700);
      return;
    }
    if (card.kind === "enemy") {
      const rule = ENEMY_RULES[card.contentId as EnemyId];
      if (!rule) throw new Error(`Unknown enemy: ${card.contentId}`);
      await rule.resolveDark(this, card);
      return;
    }
    if (
      card.kind === "fear" &&
      this.fear.bossId === "doppel" &&
      this.fear.isFear(card.id)
    ) {
      const chosen = [...this.zones.sceneCards(), ...this.zones.memoryCards()]
        .filter((entry) => entry.kind === "enemy")
        .sort((a, b) => b.v - a.v)[0];
      if (!chosen) return;
      if (chosen.contentId === "collector") {
        this.log("doppel_echo", "The Doppelgänger echoes your Debt Collector.");
        await collectorRestsAbility(this);
        await this.settle(600);
        return;
      }
      this.log("doppel_echo", `The Doppelgänger echoes ${chosen.name}.`);
      const rule = ENEMY_RULES[chosen.contentId as EnemyId];
      if (rule) await rule.resolveDark(this, card);
    }
  }

  private async afterScene(): Promise<void> {
    const caught = this.fear.inScene();
    await this.settle(300);

    const activeLocation = this.zones.activeLocation();
    const stayingForRound2 =
      Boolean(activeLocation) &&
      (activeLocation!.rounds ?? 0) < 2 &&
      !this.zones.finalScene &&
      !caught;
    const timeLoopId = terrorCardId("timeloop");
    for (const cardId of this.zones.sceneIdsInOrder) {
      if (stayingForRound2 && cardId === timeLoopId) {
        this.zones.persistForNextRound(cardId);
        this.log("loc_store_hold", "Time Loop stays on the active location into Round 2.");
        continue;
      }
      this.zones.moveToMemory(cardId);
      await this.settle(170);
    }
    this.zones.clearAnchored();
    this.fear.syncDynamicValue(this.zones);

    if (this.zones.activeLocationId) {
      const location = this.zones.activeLocationCard();
      if ((location.rounds ?? 0) >= 2 || this.zones.finalScene || caught) {
        this.zones.moveActiveLocationTo("memory");
        this.log("loc_to_memory", `${location.name} drifts into memory.`);
        await this.settle(400);
      }
    }

    if (this.expansion) {
      this.expansion.ranLastScene = this.expansion.ranThisScene;
      this.expansion.ranThisScene = false;
    }

    await this.showSummary();

    if (caught) {
      await this.cue({ kind: "nightmareJolt" });
      this.finish("end_fear_caught", `${this.zones.card(this.fear.cardId).name} caught up with you. You jolt awake.`);
      return;
    }
    if (this.zones.finalScene) {
      this.finish("end_visions_out", "The visions have run out.");
      return;
    }

    await this.wait(300);
    await this.startRound();
  }

  private async showSummary(): Promise<void> {
    const lines = this.state.log.slice(this.state.sceneLogStart);
    if (lines.length === 0) return;
    const entries = this.state.journal
      .slice(this.state.sceneLogStart)
      .map((entry) => ({ ...entry }));
    await this.host.present({ type: "summary", lines: [...lines], entries });
  }

  private finish(kind: JournalFinishKind, why: string): void {
    if (this.state.over) return;
    const woken = this.zones.wakeRecruitedAlliesToMemory();
    if (woken.length > 0) {
      this.log("ally_retreat_room", "Recruited allies join your memory at half value.");
    }
    if (this.expansion?.hasDeepVault) {
      const breachCards = this.zones
        .lockedRoomCards()
        .filter((card) => isBreachCard(card))
        .sort((a, b) => b.v - a.v);
      const limit = this.expansion.breachLimit;
      const escaping = limit === "all" ? breachCards : breachCards.slice(0, limit);
      if (escaping.length > 0) {
        this.expansion.breachTriggered = true;
        for (const card of escaping) {
          card.seen = false;
          this.state.diagnostics.lockedRoomNetBreachPts +=
            this.zones.alignmentOf(card.id) === "bright" ? -card.v : card.v;
          this.zones.moveToMemory(card.id);
          this.log("waking_dark_breach", `Waking Dark Breach: ${card.name} escapes the locked room into memory.`);
        }
      }
    }
    this.fear.syncDynamicValue(this.zones);
    this.state.over = kind === "end_fear_caught" ? { why, byFear: true } : { why };
    this.log(kind, why);
  }

  private async unlock(): Promise<void> {
    if (
      this.state.lockedRoomOpened ||
      this.zones.lockedRoomIdsInOrder.length === 0 ||
      this.state.over
    ) {
      return;
    }
    if (this.isTimeLoopActive()) {
      this.log("timeloop_block", "Time Loop prevents opening the locked room.");
      return;
    }
    this.state.lockedRoomOpened = true;
    this.log("unlock_room", "You open the locked room.");
    await this.cue({ kind: "unlockRoom" });
    const cards = this.zones.drainLockedRoom();
    for (const cardId of cards) {
      await this.revealVision(cardId);
    }
    await this.refresh("The locked room clears your mind. Refresh 1 ability.");
  }

  // ── Upgrade choice ────────────────────────────────────────────────────────

  private abilityUpgradeOptions(keys: readonly AbilityKey[]): ChoiceOption[] {
    return keys.map((key) => {
      const rule = ABILITY_RULES[key];
      return {
        id: key,
        label: `${rule.name} becomes ${rule.upgradedName}`,
        detail: rule.upgradedText,
      };
    });
  }

  /** Early Lucid Spark: Depths 0–III start with 1 chosen ability upgrade (counts toward the cap). */
  private async offerEarlyLucidSpark(): Promise<void> {
    if (!this.expansion || this.expansion.depth > 3) return;
    const chosen = await this.ask(
      "Lucid Spark: choose 1 ability to upgrade.",
      this.abilityUpgradeOptions(ABILITY_KEYS),
      { cancelable: false },
    );
    if (!chosen) return;
    this.state.abilities[chosen as AbilityKey].upgraded = true;
    this.fear.upgradesEarned += 1;
    this.log("lucid_deepens", "Your lucid state deepens.");
    await this.cue({ kind: "upgradeChosen" });
    await this.settle();
  }

  private async offerUpgrade(): Promise<void> {
    while (this.fear.takePendingUpgrade()) {
      for (;;) {
        const left = ABILITY_KEYS.filter((key) => !this.state.abilities[key].upgraded);
        const options: ChoiceOption[] = [];
        if (left.length > 0) options.push({ id: "upgrade", label: "Upgrade an ability" });
        if (this.state.slots < 2) options.push({ id: "ally", label: "Add space for another ally" });
        options.push({ id: "act", label: "Get +1 action, permanently" });

        const choice = await this.ask("You grow stronger", options, { cancelable: false });
        if (choice === "act") {
          this.state.bonus += 1;
          break;
        }
        if (choice === "ally") {
          this.state.slots += 1;
          await this.settle();
          break;
        }
        if (choice === "upgrade") {
          const chosen = await this.ask(
            "Upgrade which ability?",
            this.abilityUpgradeOptions(left),
            { cancelable: true, cancelLabel: "Back" },
          );
          if (!chosen) continue;
          this.state.abilities[chosen as AbilityKey].upgraded = true;
          break;
        }
      }
      this.log("lucid_deepens", "Your lucid state deepens.");
      await this.cue({ kind: "upgradeChosen" });
      await this.settle();
    }
  }

  // ── Actors, abilities and powers ──────────────────────────────────────────

  private findActor(actorId: string): ActorRef | null {
    if (actorId.startsWith("ability:")) {
      const key = actorId.slice("ability:".length) as AbilityKey;
      if (!ABILITY_KEYS.includes(key)) return null;
      const ability = this.state.abilities[key];
      return { id: actorId, kind: "ability", key, rest: ability.rest, upgraded: ability.upgraded };
    }
    const slot = this.zones.allySlot(actorId);
    if (!slot) return null;
    return { id: actorId, kind: "ally", cardId: actorId, rest: slot.rest, upgraded: false };
  }

  actorIds(): string[] {
    return [
      ...ABILITY_KEYS.map((key) => abilityActorId(key)),
      ...this.zones.allySlots.map((slot) => slot.cardId),
    ];
  }

  actorName(actorId: string): string {
    const actor = this.findActor(actorId);
    if (!actor) throw new Error(`Unknown actor: ${actorId}`);
    if (actor.kind === "ability") {
      const rule = ABILITY_RULES[actor.key];
      return actor.upgraded ? rule.upgradedName : rule.name;
    }
    return this.zones.card(actor.cardId).name;
  }

  actorRest(actorId: string): number {
    const actor = this.findActor(actorId);
    if (!actor) throw new Error(`Unknown actor: ${actorId}`);
    return actor.rest;
  }

  setActorRest(actorId: string, rest: number): void {
    const actor = this.findActor(actorId);
    if (!actor) throw new Error(`Unknown actor: ${actorId}`);
    if (actor.kind === "ability") this.state.abilities[actor.key].rest = rest;
    else this.zones.setAllyRest(actor.cardId, rest);
  }

  private costFor(actor: ActorRef): AbilityCost {
    const base =
      actor.kind === "ability"
        ? ABILITY_RULES[actor.key].cost(actor.upgraded)
        : ALLY_POWER_COST;
    let actionPoints = base.actionPoints;
    const blanked = this.isLocationTextBlanked();
    const activeLocId = blanked ? null : this.zones.activeLocation()?.contentId ?? null;

    if (actor.kind === "ability") {
      if (this.zones.hasInScene(terrorCardId("paralysis")) && this.abilityUsesThisRound >= 1) {
        actionPoints += 1;
      }
      if (this.zones.hasInScene(terrorCardId("scream")) && actor.key === "help") {
        actionPoints += 1;
      }
      if (activeLocId === "labyrinth" && (actor.key === "fight" || actor.key === "run")) {
        actionPoints += 1;
      }
      if (
        activeLocId === "stage" &&
        (actor.key === "help" || (actor.key === "embrace" && !actor.upgraded))
      ) {
        actionPoints += 1;
      }
      if (activeLocId === "stairwell" && actor.key === "run") {
        actionPoints += 1;
      }
      if (
        this.fear.bossId === "labyrinth" &&
        this.fear.inScene() &&
        (actor.key === "run" || actor.key === "collapse")
      ) {
        actionPoints += 1;
      }
      if (this.fear.bossId === "mask" && this.fear.inScene() && actor.key === "help") {
        actionPoints += 1;
      }
    } else {
      if (this.zones.hasInScene(terrorCardId("scream"))) actionPoints += 1;
      if (this.fear.bossId === "marionette" && this.fear.inScene()) actionPoints += 1;
    }

    let restTurns = base.restTurns;
    if (
      actor.kind === "ability" &&
      this.expansion?.hasHeavyRecovery &&
      !actor.upgraded &&
      (actor.key === "embrace" || actor.key === "collapse")
    ) {
      restTurns = Math.max(restTurns, 3);
    }
    if (
      actor.kind === "ability" &&
      this.expansion?.hasHeavyRecovery &&
      (actor.key === "help" || actor.key === "challenge")
    ) {
      restTurns = Math.max(restTurns, 3);
    }
    if (
      actor.kind === "ability" &&
      this.zones.hasInScene(terrorCardId("teeth")) &&
      this.abilityUsesThisRound === 0
    ) {
      restTurns = Math.max(restTurns, 3);
    }
    return { ...base, actionPoints, restTurns };
  }

  private applyCost(actor: ActorRef, cost: AbilityCost = this.costFor(actor)): void {
    // An effect can remove its own actor (Best Friend borrowing Help and
    // choosing itself to step back, for example). The action was still taken,
    // so its budget and hospital use are charged; a vanished actor needs no rest.
    if (this.findActor(actor.id)) this.setActorRest(actor.id, cost.restTurns);
    if (actor.kind === "ability") {
      this.abilityUsesThisRound += cost.hospitalUses;
      const played = this.state.abilitiesPlayedThisRound;
      if (!played.includes(actor.key)) played.push(actor.key);
    }
    this.state.uses += cost.hospitalUses;
    this.state.used += cost.actionPoints;
  }

  powerAvailability(cardId: string): PowerAvailability {
    const card = this.zones.card(cardId);
    if (card.kind !== "ally") return { ok: false, reason: "not an ally" };
    const rule = POWER_RULES[card.contentId as AllyId];
    if (!rule) return { ok: false, reason: "nothing to do right now" };
    return rule.available(this, cardId);
  }

  canUsePower(cardId: string): boolean {
    return this.powerAvailability(cardId).ok;
  }

  async usePower(cardId: string): Promise<Resolution> {
    const card = this.zones.card(cardId);
    const rule = POWER_RULES[card.contentId as AllyId];
    if (!rule) return false;
    return rule.resolve(this, cardId);
  }

  actorAvailability(actorId: string): Availability {
    const actor = this.findActor(actorId);
    if (!actor) return { playable: false, whyNot: "unknown actor" };
    if (actor.rest > 0) return { playable: false, whyNot: "resting" };

    const cost = this.costFor(actor);
    const actionsLeft = 3 + this.state.bonus + this.state.roundBonus - this.state.used;
    if (cost.actionPoints > 0 && cost.actionPoints > actionsLeft) {
      return {
        playable: false,
        whyNot:
          actionsLeft > 0
            ? `costs ${cost.actionPoints} actions, only ${actionsLeft} left`
            : "no actions left",
      };
    }

    const action: ActionDescriptor =
      actor.kind === "ability"
        ? { kind: "ability", key: actor.key, borrowed: false }
        : { kind: "ally", cardId: actor.cardId };
    const locationBlock = locationRestriction(this, action);
    if (locationBlock) return { playable: false, whyNot: locationBlock };

    // Sleep Paralysis blocks Run and surcharges core abilities after the first each round (see costFor).
    if (
      this.zones.hasInScene(terrorCardId("paralysis")) &&
      action.kind === "ability" &&
      action.key === "run"
    ) {
      return { playable: false, whyNot: "blocked by Sleep Paralysis" };
    }

    if (
      this.isConsecutiveRunBlocked() &&
      action.kind === "ability" &&
      action.key === "run"
    ) {
      return { playable: false, whyNot: "cannot Run two scenes in a row" };
    }

    if (actor.kind === "ability") {
      const rule = ABILITY_RULES[actor.key];
      if (!rule.possible(this)) return { playable: false, whyNot: rule.whyNot(this) };
    } else {
      const power = this.powerAvailability(actor.cardId);
      if (!power.ok) {
        return { playable: false, whyNot: power.reason ?? "nothing to do right now" };
      }
    }
    return { playable: true, whyNot: null };
  }

  private actorView(actorId: string): ActorView {
    const actor = this.findActor(actorId);
    if (!actor) throw new Error(`Unknown actor: ${actorId}`);
    const availability = this.actorAvailability(actorId);

    if (actor.kind === "ability") {
      const rule = ABILITY_RULES[actor.key];
      return {
        id: actorId,
        kind: "ability",
        key: actor.key,
        name: actor.upgraded ? rule.upgradedName : rule.name,
        text: actor.upgraded ? rule.upgradedText : rule.text,
        rest: actor.rest,
        upgraded: actor.upgraded,
        playable: availability.playable,
        whyNot: availability.whyNot,
      };
    }

    const card = this.zones.card(actor.cardId);
    return {
      id: actorId,
      kind: "ally",
      cardId: actor.cardId,
      name: card.name,
      text: card.text,
      rest: actor.rest,
      upgraded: false,
      playable: availability.playable,
      whyNot: availability.whyNot,
    };
  }
}

// ── Card construction ──────────────────────────────────────────────────────────

interface BuiltCards {
  cards: Card[];
  visionIds: string[];
  locationIds: string[];
}

function applyDepthOneMemoryFlags(card: Card): void {
  if (card.orig.kind === "dmem" && card.orig.v >= 8) {
    card.altered.repressed = true;
  } else if (card.orig.kind === "bmem" && card.orig.v >= 8) {
    card.altered.fragile = true;
  }
}

function buildCards(
  ranks: MemoryRanks,
  deck: DeckList,
  expansion: ExpansionRuntime | null,
): BuiltCards {
  const cards: Card[] = [];
  const visionIds: string[] = [];
  const locationIds: string[] = [];

  const add = (card: Omit<Card, "orig" | "seen" | "altered">): Card => {
    const built: Card = {
      ...card,
      seen: false,
      orig: { kind: card.kind, v: card.v, text: card.text },
      altered: freshAlterations(),
      ...(expansion && isExpansionCardId(card.id) ? { isExpansion: true } : {}),
    };
    if (expansion?.hasRepressedAndFragile) applyDepthOneMemoryFlags(built);
    cards.push(built);
    return built;
  };

  deck.bright.forEach(({ id, name }, slot) => {
    add({ id, contentId: id, kind: "bmem", name, v: ranks.bright[slot] ?? slot + 1, text: "" });
    visionIds.push(id);
  });

  deck.dark.forEach(({ id, name }, slot) => {
    add({
      id,
      contentId: id,
      kind: "dmem",
      name,
      v: ranks.dark[slot] ?? slot + 1,
      text: "Banishes a bright memory.",
    });
    visionIds.push(id);
  });

  for (const id of deck.allyIds) {
    const rule = POWER_RULES[id];
    const cardId = powerCardId(id);
    add({
      id: cardId,
      contentId: id,
      kind: "ally",
      name: rule.name,
      v: rule.value,
      text: rule.text,
    });
    visionIds.push(cardId);
  }

  for (const id of deck.enemyIds) {
    const rule = ENEMY_RULES[id];
    const cardId = enemyCardId(id);
    add({
      id: cardId,
      contentId: id,
      kind: "enemy",
      name: rule.name,
      v: rule.value,
      text: rule.text,
    });
    visionIds.push(cardId);
  }

  for (const id of deck.terrorIds) {
    const rule = TERROR_RULES[id];
    const cardId = terrorCardId(id);
    add({
      id: cardId,
      contentId: id,
      kind: "terror",
      name: rule.name,
      v: rule.value,
      text: rule.text,
    });
    visionIds.push(cardId);
  }

  const { fear } = deck;
  add({
    id: fear.cardId,
    contentId: fear.contentId,
    kind: "fear",
    name: fear.name,
    v: fear.value,
    text: fear.text,
  });

  for (const id of deck.locationIds) {
    const rule = LOCATION_RULES[id];
    const cardId = locationCardId(id);
    add({
      id: cardId,
      contentId: id,
      kind: "loc",
      name: rule.name,
      v: rule.value,
      text: rule.text,
      tone: rule.tone,
      origTone: rule.tone,
      draw: rule.draw,
      rounds: 0,
    });
    locationIds.push(cardId);
  }

  return { cards, visionIds, locationIds };
}

function toCardView(card: Card): CardView {
  const view: CardView = {
    id: card.id,
    contentId: card.contentId,
    kind: card.kind,
    name: card.name,
    v: card.v,
    text: card.text,
    seen: card.seen,
    origV: card.orig.v,
    altered: { ...card.altered },
  };
  if (card.tone !== undefined) view.tone = card.tone;
  if (card.origTone !== undefined) view.origTone = card.origTone;
  if (card.draw !== undefined) view.draw = card.draw;
  if (card.rounds !== undefined) view.rounds = card.rounds;
  if (card.isExpansion) view.isExpansion = true;
  if (card.carried) view.carried = true;
  return view;
}
