import { ABILITY_KEYS, ABILITY_RULES, type AbilityCost } from "./abilities";
import type { ActionDescriptor, AskSettings, DreamContext, ShowCardsSettings } from "./contracts";
import { ENEMY_IDS, ENEMY_RULES } from "./enemies";
import { FearLifecycle } from "./fear";
import { LOCATION_IDS, LOCATION_RULES, currentLocationRule, locationRestriction } from "./locations";
import { BRIGHT_MEMORIES, DARK_MEMORIES } from "./memories";
import { POWER_IDS, POWER_RULES, type PowerAvailability } from "./powers";
import { createRandom } from "./random";
import { scoreDream } from "./scoring";
import {
  abilityActorId,
  enemyCardId,
  FEAR_CARD_ID,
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
  type EnemyId,
  type MemoryRanks,
  type RandomSource,
  type Resolution,
  type SpotTone,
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

  private finalAnnouncementSent = false;
  private started = false;
  /** True while a public flow (start/play/endTurn/openLockedRoom) is running. */
  private _busy = false;

  constructor(private readonly options: DreamOptions) {
    const preset = options.tutorialPreset;
    this.rng = preset ? createRandom(preset.seed) : (options.rng ?? createRandom());
    this.state = {
      abilities: Object.fromEntries(
        ABILITY_KEYS.map((key) => [key, { rest: 0, upgraded: false }]),
      ) as Record<AbilityKey, AbilityState>,
      bonus: 0,
      used: 0,
      uses: 0,
      challenged: false,
      round: 0,
      slots: 1,
      log: [],
      marks: [],
      sceneLogStart: 0,
      over: null,
    };

    const built = buildCards(preset ? preset.ranks : options.ranks);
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
      visionIds = this.rng.shuffle(built.visionIds);
      roomIds = visionIds.splice(0, 3);
      const half = Math.ceil(visionIds.length / 2);
      const fearIndex = half + this.rng.int(visionIds.length - half + 1);
      visionIds.splice(fearIndex, 0, FEAR_CARD_ID);

      for (const card of cards) card.seen = false;
      const firstRoomId = roomIds[0];
      const firstRoomCard = firstRoomId ? byId.get(firstRoomId) : undefined;
      if (firstRoomCard) firstRoomCard.seen = true;

      locationIds = this.rng.shuffle(built.locationIds);
    }

    this.zones = new DreamZones(
      cards,
      { visionIds, lockedRoomIds: roomIds, locationIds },
      this.rng,
    );
    this.fear = new FearLifecycle(this.zones);
  }

  get host(): DreamHost {
    return this.options.host;
  }

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    await this.runFlow(() => this.startRound());
  }

  async play(actorId: string): Promise<void> {
    if (this._busy || this.state.over) return;
    const actor = this.findActor(actorId);
    if (!actor) throw new Error(`Unknown actor: ${actorId}`);
    if (!this.actorAvailability(actorId).playable) return;

    await this.runFlow(async () => {
      let result: Resolution;
      if (actor.kind === "ability") {
        result = await ABILITY_RULES[actor.key].resolve(this, actor.upgraded);
      } else {
        result = await this.usePower(actor.cardId);
      }
      if (!result) return;

      this.applyCost(actor);
      await this.settle();
      await this.offerUpgrade();
      if (result === "end") await this.afterScene();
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
    const cardViews: Record<string, CardView> = {};
    for (const card of this.zones.allCards()) cardViews[card.id] = toCardView(card);
    const score = scoreDream(this.zones);
    const max = 3 + this.state.bonus;

    return {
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
      },
      slots: this.state.slots,
      round: this.state.round,
      log: [...this.state.log],
      marks: [...this.state.marks],
      sceneLogStart: this.state.sceneLogStart,
      fear: {
        appearances: this.fear.appearances,
        momUsed: this.fear.momUsed,
        pendingUpgrades: this.fear.pendingUpgrades,
      },
      score,
      outcome: this.state.over
        ? { why: this.state.over.why, title: score.title }
        : null,
    };
  }

  // ── DreamHost boundary helpers ────────────────────────────────────────────

  log(text: string): void {
    this.state.log.push(text);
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
  ): Promise<string | null> {
    const cards = [...cardIds];
    const answer = await this.host.choose({
      kind: "pickFromFan",
      title,
      cardIds: cards,
      cancelable,
    });
    if (answer.kind !== "pickFromFan") throw new Error("Host answered the wrong choice");
    if (answer.cardId !== null && !cards.includes(answer.cardId)) {
      throw new Error(`Host selected a card outside the fan: ${answer.cardId}`);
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

    if (this.state.round > 0) {
      for (const key of ABILITY_KEYS) {
        if (this.state.abilities[key].rest > 0) this.state.abilities[key].rest -= 1;
      }
      this.zones.tickAllyRests();
    }

    this.state.used = 0;
    this.state.uses = 0;
    this.state.challenged = false;
    this.state.sceneLogStart = this.state.log.length;
    if (this.state.sceneLogStart > 0) this.state.marks.push(this.state.sceneLogStart);

    if (this.zones.visionCount() === 0 && !this.zones.heldId) {
      this.finish("The visions have run out.");
      return;
    }

    if (!this.zones.activeLocationId) {
      if (this.zones.locationCount() === 0) {
        this.finish("There are no more places to dream.");
        return;
      }
      this.zones.drawNextLocation();
      await this.settle(650);
    }

    const location = this.zones.activeLocationCard();
    const firstVisit = (location.rounds ?? 0) === 0;
    location.rounds = (location.rounds ?? 0) + 1;
    this.state.round += 1;
    this.log(`${location.name}${(location.rounds ?? 0) > 1 ? " returns" : ""}.`);
    if (firstVisit) {
      await this.cue({ kind: "locationArrive", cardId: location.id, tone: location.tone ?? "?" });
    }

    this.zones.beginSceneFromHeld();
    await this.settle(200);

    for (let index = 0; index < (location.draw ?? 0); index++) {
      await this.drawVision();
    }
    await this.arrive(location);
  }

  private async arrive(location: Card): Promise<void> {
    const rule = currentLocationRule(this);
    if (rule?.announce) await this.spot(location.id, `${location.name}: ${location.text}`);
    await rule?.enter?.(this, location);
    await this.unspot();
  }

  takeVision(cardId?: string): string | null {
    if (cardId === undefined && this.zones.visionCount() === 0) return null;
    return this.zones.takeFromVisions(cardId);
  }

  checkFinalScene(): void {
    if (this.zones.finalScene && !this.finalAnnouncementSent) {
      this.finalAnnouncementSent = true;
      this.log("The last visions. This is the final scene.");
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
    }
  }

  async drawVision(): Promise<string | null> {
    if (this.zones.visionCount() === 0) return null;
    const cardId = this.zones.takeFromVisions();
    await this.revealVision(cardId);
    return cardId;
  }

  async pushAway(cardId: string): Promise<void> {
    if (this.fear.isFear(cardId)) {
      await this.fear.escape(this, cardId);
      return;
    }
    this.zones.returnToVisions(cardId, { shuffle: false, fresh: true });
    this.log(`${this.zones.card(cardId).name} drifts farthest from you.`);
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

  async leaveLocation(keep: boolean): Promise<void> {
    if (this.zones.activeLocationId) {
      this.zones.moveActiveLocationTo(keep ? "memory" : "banished");
    }
    await this.settle();
  }

  async refresh(title: string): Promise<void> {
    const resting = this.actorIds().filter((id) => this.actorRest(id) > 0);
    if (resting.length === 0) return;
    const chosen = await this.pickOnBoard(title, resting, false);
    if (!chosen) return;
    this.setActorRest(chosen, 0);
    this.log(`${this.actorName(chosen)} is ready again.`);
    await this.cue({ kind: "abilityRefresh", actorId: chosen });
    await this.settle();
  }

  private async resolveEndTurn(): Promise<void> {
    await this.cue({ kind: "turnEnd" });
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
      const done: string[] = [];
      for (;;) {
        const darkCard = this.zones
          .sceneCards()
          .filter((card) => this.zones.alignmentOf(card.id) === "dark" && !done.includes(card.id))
          .sort((a, b) => b.v - a.v)[0];
        if (!darkCard) break;
        done.push(darkCard.id);
        await this.spot(
          darkCard.id,
          `${darkCard.name}: ${darkCard.text}`,
          darkCard.contentId === "devil" ? "fear" : "threat",
        );
        await this.resolveDarkCard(darkCard);
        await this.unspot();
      }

      const enemies = this.zones
        .sceneCards()
        .filter((card) => card.kind === "enemy")
        .map((card) => card.id);
      for (const enemyId of enemies) {
        const victimPool = this.zones.sceneCards().filter((card) => card.kind === "ally");
        if (victimPool.length === 0) continue;
        const victim = this.rng.pick(victimPool);
        const enemy = this.zones.card(enemyId);
        await this.spot(enemyId, `${enemy.name} pushes an ally away.`, "threat");
        await this.cue({ kind: "enemyShove", enemyId, victimId: victim.id });
        this.zones.returnToVisions(victim.id, { shuffle: true, fresh: true });
        this.log(`${victim.name} drifts away, back into the dream.`);
        await this.cue({ kind: "deckShuffle" });
        await this.unspot();
      }
    }

    const location = this.zones.activeLocation();
    const locationRule = currentLocationRule(this);
    if (location && locationRule?.afterDark) {
      await locationRule.afterDark(this, location);
    }

    await this.afterScene();
  }

  private async resolveDarkCard(card: Card): Promise<void> {
    if (card.kind === "dmem") {
      const victims = this.zones.sceneCards().filter((item) => item.kind === "bmem");
      if (victims.length === 0) return;
      const victim = this.rng.pick(victims);
      await this.cue({ kind: "darkSinge", cardId: victim.id });
      this.zones.moveToBanished(victim.id);
      this.log(`${card.name} banishes ${victim.name}.`);
      await this.settle(700);
      return;
    }
    if (card.kind === "enemy") {
      const rule = ENEMY_RULES[card.contentId as EnemyId];
      if (!rule) throw new Error(`Unknown enemy: ${card.contentId}`);
      await rule.resolveDark(this);
    }
  }

  private async afterScene(): Promise<void> {
    const caught = this.fear.inScene();
    await this.settle(300);

    for (const cardId of this.zones.sceneIdsInOrder) {
      this.zones.moveToMemory(cardId);
      await this.settle(170);
    }

    if (this.zones.activeLocationId) {
      const location = this.zones.activeLocationCard();
      if ((location.rounds ?? 0) >= 2 || this.zones.finalScene || caught) {
        this.zones.moveActiveLocationTo("memory");
        this.log(`${location.name} drifts into memory.`);
        await this.settle(400);
      }
    }

    await this.showSummary();

    if (caught) {
      await this.cue({ kind: "nightmareJolt" });
      this.finish("YOUR WORST FEAR caught up with you. You jolt awake.");
      return;
    }
    if (this.zones.finalScene) {
      this.finish("The visions have run out.");
      return;
    }

    await this.wait(300);
    await this.startRound();
  }

  private async showSummary(): Promise<void> {
    const lines = this.state.log.slice(this.state.sceneLogStart);
    if (lines.length === 0) return;
    await this.host.present({ type: "summary", lines: [...lines] });
  }

  private finish(why: string): void {
    if (this.state.over) return;
    this.state.over = { why };
    this.log(why);
  }

  private async unlock(): Promise<void> {
    if (this.zones.lockedRoomIdsInOrder.length === 0 || this.state.over) return;
    this.log("You open the locked room.");
    await this.cue({ kind: "unlockRoom" });
    const cards = this.zones.drainLockedRoom();
    for (const cardId of cards) {
      await this.revealVision(cardId);
    }
    await this.refresh("The locked room clears your mind. Refresh 1 ability.");
  }

  // ── Upgrade choice ────────────────────────────────────────────────────────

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
            left.map((key) => {
              const rule = ABILITY_RULES[key];
              return {
                id: key,
                label: `${rule.name} becomes ${rule.upgradedName}`,
                detail: rule.upgradedText,
              };
            }),
            { cancelable: true, cancelLabel: "Back" },
          );
          if (!chosen) continue;
          this.state.abilities[chosen as AbilityKey].upgraded = true;
          break;
        }
      }
      this.log("Your lucid state deepens.");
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
    if (actor.kind === "ability") return ABILITY_RULES[actor.key].cost(actor.upgraded);
    return ALLY_POWER_COST;
  }

  private applyCost(actor: ActorRef): void {
    const cost = this.costFor(actor);
    // An effect can remove its own actor (Best Friend borrowing Help and
    // choosing itself to step back, for example). The action was still taken,
    // so its budget and hospital use are charged; a vanished actor needs no rest.
    if (this.findActor(actor.id)) this.setActorRest(actor.id, cost.restTurns);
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
    if (cost.actionPoints > 0 && this.state.used >= 3 + this.state.bonus) {
      return { playable: false, whyNot: "no actions left" };
    }

    const action: ActionDescriptor =
      actor.kind === "ability"
        ? { kind: "ability", key: actor.key, borrowed: false }
        : { kind: "ally", cardId: actor.cardId };
    const locationBlock = locationRestriction(this, action);
    if (locationBlock) return { playable: false, whyNot: locationBlock };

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

function buildCards(ranks: MemoryRanks): BuiltCards {
  const cards: Card[] = [];
  const visionIds: string[] = [];
  const locationIds: string[] = [];

  const add = (card: Omit<Card, "orig" | "seen" | "altered">): Card => {
    const built: Card = {
      ...card,
      seen: false,
      orig: { kind: card.kind, v: card.v, text: card.text },
      altered: { pacified: false, drained: false, transmuted: false },
    };
    cards.push(built);
    return built;
  };

  BRIGHT_MEMORIES.forEach((name, index) => {
    const id = `bmem:${index}`;
    add({
      id,
      contentId: id,
      kind: "bmem",
      name,
      v: ranks.bright[index] ?? index + 1,
      text: "",
    });
    visionIds.push(id);
  });

  DARK_MEMORIES.forEach((name, index) => {
    const id = `dmem:${index}`;
    add({
      id,
      contentId: id,
      kind: "dmem",
      name,
      v: ranks.dark[index] ?? index + 1,
      text: "Banishes a bright memory.",
    });
    visionIds.push(id);
  });

  for (const id of POWER_IDS) {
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

  for (const id of ENEMY_IDS) {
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

  add({
    id: FEAR_CARD_ID,
    contentId: "fear",
    kind: "fear",
    name: "YOUR WORST FEAR",
    v: 11,
    text: "If it reaches your memory, the dream ends. It cannot be banished.",
  });

  for (const id of LOCATION_IDS) {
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
  return view;
}
