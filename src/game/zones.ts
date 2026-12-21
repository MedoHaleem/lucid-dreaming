import type {
  AllySlot,
  Alignment,
  Card,
  CardSnapshot,
  RandomSource,
  VisionBookmark,
  VisionBookmarkAlign,
  VisionKnowledgeView,
  ZoneView,
} from "./types";
import { freshAlterations, wakingAllyValue } from "./types";

export type ZoneName =
  | "visions"
  | "scene"
  | "memory"
  | "banished"
  | "lockedRoom"
  | "locations"
  | "allies"
  | "activeLocation"
  | "held";

export interface ZoneInitial {
  visionIds: string[];
  lockedRoomIds: string[];
  locationIds: string[];
}

export interface ReturnToVisionsOptions {
  shuffle: boolean;
  fresh: boolean;
}

/**
 * The dream's card zones and every legal move between them.
 *
 * Zone membership, face-up state, reset-from-original behavior, final-scene
 * detection and bright/dark classification all belong here. Rule modules
 * describe intent; none of them edits a zone array directly.
 */
export class DreamZones {
  private readonly byId: Map<string, Card>;
  private visionIds: string[];
  private locationIds: string[];
  private sceneIds: string[] = [];
  private memoryIds: string[] = [];
  private banishedIds: string[] = [];
  private roomIds: string[];
  private alliedSlots: AllySlot[] = [];
  private activePlaceId: string | null = null;
  private heldPlaceId: string | null = null;
  /** Cards kept on the active location into Round 2 (e.g. Time Loop). */
  private persistingSceneIds: string[] = [];
  private _finalScene = false;
  /** When true (the Infinite Library), vision shuffling is blocked for the round. */
  shufflingBlocked = false;
  private resetCardHook: ((card: Card) => void) | null = null;
  /**
   * Lucid Bookmarks: cards whose identity the player has learned from public
   * moves (bottom returns, Mom, Dad, the Devil, ...). Cards leave this map
   * whenever they leave the visions; real shuffles clear it.
   */
  private knownVisions = new Map<string, VisionBookmark>();

  constructor(
    cards: readonly Card[],
    initial: ZoneInitial,
    private readonly rng: RandomSource,
  ) {
    this.byId = new Map(cards.map((card) => [card.id, card]));
    this.visionIds = [...initial.visionIds];
    this.roomIds = [...initial.lockedRoomIds];
    this.locationIds = [...initial.locationIds];
  }

  /** Optional hook run after resetCard (e.g. re-applying Depth I Repressed/Fragile flags). */
  setResetCardHook(hook: ((card: Card) => void) | null): void {
    this.resetCardHook = hook;
  }

  /**
   * Independent zone copy for rollouts and tools. Known Lucid Bookmarks keep
   * their positions; `shuffleUnknownVisions` permutes unbookmarked visions and
   * face-down locked-room cards together with the supplied RNG, so callers never
   * learn hidden vision order or what is in the locked room.
   */
  fork(
    rng: RandomSource,
    options: { shuffleUnknownVisions?: boolean; shuffleLocations?: boolean } = {},
  ): DreamZones {
    const cards = [...this.byId.values()].map(cloneCard);
    const clone = new DreamZones(
      cards,
      {
        visionIds: [...this.visionIds],
        lockedRoomIds: [...this.roomIds],
        locationIds: [...this.locationIds],
      },
      rng,
    );
    clone.sceneIds = [...this.sceneIds];
    clone.memoryIds = [...this.memoryIds];
    clone.banishedIds = [...this.banishedIds];
    clone.alliedSlots = this.alliedSlots.map((slot) => ({ ...slot }));
    clone.activePlaceId = this.activePlaceId;
    clone.heldPlaceId = this.heldPlaceId;
    clone.persistingSceneIds = [...this.persistingSceneIds];
    clone._finalScene = this._finalScene;
    clone.shufflingBlocked = this.shufflingBlocked;
    clone.resetCardHook = this.resetCardHook;
    clone.knownVisions = new Map(
      [...this.knownVisions.entries()].map(([id, bookmark]) => [id, { ...bookmark }]),
    );
    if (options.shuffleUnknownVisions) {
      const isUnknownVision = (id: string): boolean => !clone.knownVisions.has(id);
      const faceDownRoom = new Set(clone.roomIds.filter((id) => !clone.card(id).seen));
      const pool = [...clone.visionIds.filter(isUnknownVision), ...faceDownRoom];
      rng.shuffle(pool);
      // The fear is never dealt into the locked room, so other cards refill those slots.
      const forRoom = pool
        .filter((id) => clone.card(id).kind !== "fear")
        .slice(0, faceDownRoom.size);
      const forVisions = pool.filter((id) => !forRoom.includes(id));
      // A card once seen in the room can sit in the visions again: here it is face-down.
      for (const id of forRoom) clone.card(id).seen = false;
      clone.roomIds = clone.roomIds.map((id) => (faceDownRoom.has(id) ? forRoom.shift()! : id));
      clone.visionIds = clone.visionIds.map((id) =>
        isUnknownVision(id) ? forVisions.shift()! : id,
      );
    }
    if (options.shuffleLocations) rng.shuffle(clone.locationIds);
    return clone;
  }

  /** Clear end-of-round anchored protection from every card. */
  clearAnchored(): void {
    for (const card of this.byId.values()) {
      card.altered.anchored = false;
    }
  }

  card(cardId: string): Card {
    const card = this.byId.get(cardId);
    if (!card) throw new Error(`Unknown card: ${cardId}`);
    return card;
  }

  allCards(): readonly Card[] {
    return [...this.byId.values()];
  }

  get finalScene(): boolean {
    return this._finalScene;
  }

  get activeLocationId(): string | null {
    return this.activePlaceId;
  }

  get heldId(): string | null {
    return this.heldPlaceId;
  }

  get visionIdsInOrder(): readonly string[] {
    return [...this.visionIds];
  }

  get locationIdsInOrder(): readonly string[] {
    return [...this.locationIds];
  }

  get sceneIdsInOrder(): readonly string[] {
    return [...this.sceneIds];
  }

  get memoryIdsInOrder(): readonly string[] {
    return [...this.memoryIds];
  }

  get banishedIdsInOrder(): readonly string[] {
    return [...this.banishedIds];
  }

  get lockedRoomIdsInOrder(): readonly string[] {
    return [...this.roomIds];
  }

  get allySlots(): readonly AllySlot[] {
    return this.alliedSlots.map((slot) => ({ ...slot }));
  }

  visionCount(): number {
    return this.visionIds.length;
  }

  locationCount(): number {
    return this.locationIds.length;
  }

  hasVision(cardId: string): boolean {
    return this.visionIds.includes(cardId);
  }

  hasInScene(cardId: string): boolean {
    return this.sceneIds.includes(cardId);
  }

  hasInMemory(cardId: string): boolean {
    return this.memoryIds.includes(cardId);
  }

  hasInBanished(cardId: string): boolean {
    return this.banishedIds.includes(cardId);
  }

  activeLocation(): Card | null {
    return this.activePlaceId ? this.card(this.activePlaceId) : null;
  }

  activeLocationCard(): Card {
    if (!this.activePlaceId) throw new Error("There is no active location");
    return this.card(this.activePlaceId);
  }

  allySlot(cardId: string): AllySlot | null {
    return this.alliedSlots.find((slot) => slot.cardId === cardId) ?? null;
  }

  sceneCards(): Card[] {
    return this.sceneIds.map((id) => this.card(id));
  }

  memoryCards(): Card[] {
    return this.memoryIds.map((id) => this.card(id));
  }

  lockedRoomCards(): Card[] {
    return this.roomIds.map((id) => this.card(id));
  }

  /** Canonical bright/dark reading of a card, including a location's dynamic tone. */
  alignmentOf(cardId: string): Alignment {
    const card = this.card(cardId);
    if (card.kind === "fear") return "fear";
    if (card.kind === "loc") return card.tone === "b" ? "bright" : card.tone === "d" ? "dark" : "uncertain";
    return card.kind === "ally" || card.kind === "bmem" ? "bright" : "dark";
  }

  zoneOf(cardId: string): ZoneName | "unplaced" {
    if (this.visionIds.includes(cardId)) return "visions";
    if (this.sceneIds.includes(cardId)) return "scene";
    if (this.memoryIds.includes(cardId)) return "memory";
    if (this.banishedIds.includes(cardId)) return "banished";
    if (this.roomIds.includes(cardId)) return "lockedRoom";
    if (this.locationIds.includes(cardId)) return "locations";
    if (this.alliedSlots.some((slot) => slot.cardId === cardId)) return "allies";
    if (this.activePlaceId === cardId) return "activeLocation";
    if (this.heldPlaceId === cardId) return "held";
    if (this.persistingSceneIds.includes(cardId)) return "held";
    return "unplaced";
  }

  private detach(cardId: string): void {
    this.knownVisions.delete(cardId);
    if (removeOne(this.visionIds, cardId)) return;
    if (removeOne(this.locationIds, cardId)) return;
    if (removeOne(this.sceneIds, cardId)) return;
    if (removeOne(this.memoryIds, cardId)) return;
    if (removeOne(this.banishedIds, cardId)) return;
    if (removeOne(this.roomIds, cardId)) return;
    const allyIndex = this.alliedSlots.findIndex((slot) => slot.cardId === cardId);
    if (allyIndex >= 0) {
      this.alliedSlots.splice(allyIndex, 1);
      return;
    }
    if (this.activePlaceId === cardId) {
      this.activePlaceId = null;
      return;
    }
    if (this.heldPlaceId === cardId) {
      this.heldPlaceId = null;
      return;
    }
    removeOne(this.persistingSceneIds, cardId);
  }

  resetCard(cardId: string): void {
    const card = this.card(cardId);
    const original: CardSnapshot = card.orig;
    card.kind = original.kind;
    card.v = original.v;
    card.text = original.text;
    card.altered = freshAlterations();
    this.resetCardHook?.(card);
  }

  /**
   * Record that the player has seen where a vision sits. Fear uses its
   * canonical name; uncertain places (never in the vision pile in normal
   * play) fall back to dark so the bookmark type stays two-aligned.
   */
  private markKnown(cardId: string): void {
    const card = this.card(cardId);
    const alignment = this.alignmentOf(cardId);
    const align: VisionBookmarkAlign =
      alignment === "fear" ? "fear" : alignment === "bright" ? "bright" : "dark";
    this.knownVisions.set(cardId, {
      align,
      label: card.name,
    });
  }

  /** Remove the top vision, or a named vision, and mark when the draw pile empties. */
  takeFromVisions(cardId?: string): string {
    let taken: string;
    if (cardId === undefined) {
      const first = this.visionIds.shift();
      if (first === undefined) throw new Error("No vision left in the draw pile");
      taken = first;
    } else {
      const index = this.visionIds.indexOf(cardId);
      if (index < 0) throw new Error(`Card is not in the visions: ${cardId}`);
      [taken] = this.visionIds.splice(index, 1) as [string];
    }
    this.knownVisions.delete(taken);
    if (this.visionIds.length === 0) this._finalScene = true;
    return taken;
  }

  returnToVisions(cardId: string, options: ReturnToVisionsOptions): void {
    this.detach(cardId);
    if (options.fresh) this.resetCard(cardId);
    if (options.shuffle && !this.shufflingBlocked) {
      // A random insertion makes the whole pile unknowable again.
      this.knownVisions.clear();
      const index = this.rng.int(this.visionIds.length + 1);
      this.visionIds.splice(index, 0, cardId);
    } else if (options.shuffle && this.shufflingBlocked) {
      // Library blocks shuffling: insert face-down midway down the pile without disturbing bookmarks.
      const index = Math.floor(this.visionIds.length / 2);
      this.visionIds.splice(index, 0, cardId);
    } else {
      this.visionIds.push(cardId);
      // A deterministic push to the bottom is public knowledge.
      this.markKnown(cardId);
    }
  }

  shuffleVisions(): void {
    if (this.shufflingBlocked) return;
    this.rng.shuffle(this.visionIds);
    this.knownVisions.clear();
  }

  /** The Labyrinth: shuffle the remaining location draw deck. */
  shuffleLocations(): void {
    if (this.locationIds.length <= 1) return;
    this.rng.shuffle(this.locationIds);
  }

  /** Remove a specific card from the locked room (e.g. The Leviathan release). */
  takeFromLockedRoom(cardId: string): string {
    const index = this.roomIds.indexOf(cardId);
    if (index < 0) throw new Error(`Card is not in the locked room: ${cardId}`);
    const [taken] = this.roomIds.splice(index, 1) as [string];
    this.card(taken).seen = false;
    return taken;
  }

  /** False Awakening: clear Lucid Bookmarks while optionally preserving a top-stacked Fear. */
  clearKnownVisions(options?: { preserveTopFear?: boolean }): void {
    const top = this.visionIds[0];
    const kept =
      options?.preserveTopFear && top && this.knownVisions.get(top)?.align === "fear"
        ? { id: top, bookmark: this.knownVisions.get(top)! }
        : null;
    this.knownVisions.clear();
    if (kept) this.knownVisions.set(kept.id, kept.bookmark);
  }

  /** Tuck a card `depth` cards beneath the top of the visions (clamped) and mark it known. */
  tuckIntoVisions(cardId: string, depth: number): void {
    this.detach(cardId);
    const index = Math.max(0, Math.min(depth, this.visionIds.length));
    this.visionIds.splice(index, 0, cardId);
    this.markKnown(cardId);
  }

  /** Banish a card straight from the visions pile; emptying the pile marks the final scene. */
  banishVision(cardId: string): void {
    const index = this.visionIds.indexOf(cardId);
    if (index < 0) throw new Error(`Card is not in the visions: ${cardId}`);
    this.visionIds.splice(index, 1);
    this.knownVisions.delete(cardId);
    if (this.visionIds.length === 0) this._finalScene = true;
    this.banishedIds.push(cardId);
  }

  /** The Warden + Mom: move a vision exactly `depth` cards from the top (or bottom if shorter). */
  moveVisionAtDepth(cardId: string, depth: number): void {
    const index = this.visionIds.indexOf(cardId);
    if (index < 0) throw new Error(`Card is not in the visions: ${cardId}`);
    this.visionIds.splice(index, 1);
    const target = Math.max(0, Math.min(depth, this.visionIds.length));
    this.visionIds.splice(target, 0, cardId);
    this.markKnown(cardId);
  }

  /** Dad's power: replace the top N visions with a permutation of exactly those cards. */
  reorderTopVisions(orderedIds: readonly string[]): void {
    const top = this.visionIds.slice(0, orderedIds.length);
    if (top.length !== orderedIds.length || !sameMembers(top, orderedIds)) {
      throw new Error("The new order must be a permutation of the current top visions");
    }
    this.visionIds.splice(0, orderedIds.length, ...orderedIds);
    // The player ordered these cards with Dad, so all of them are now known.
    for (const id of orderedIds) this.markKnown(id);
  }

  /**
   * Public reveal (Lucid Sight, Dad's fan): every shown card that is still in
   * the visions becomes known, even if the player goes on to cancel the fan.
   */
  markVisionsKnown(cardIds: readonly string[]): void {
    for (const id of cardIds) {
      if (this.visionIds.includes(id)) this.markKnown(id);
    }
  }

  moveVisionToTop(cardId: string): void {
    const index = this.visionIds.indexOf(cardId);
    if (index < 0) throw new Error(`Card is not in the visions: ${cardId}`);
    this.visionIds.splice(index, 1);
    this.visionIds.unshift(cardId);
    this.markKnown(cardId);
  }

  moveVisionToBottom(cardId: string): void {
    const index = this.visionIds.indexOf(cardId);
    if (index < 0) throw new Error(`Card is not in the visions: ${cardId}`);
    this.visionIds.splice(index, 1);
    this.visionIds.push(cardId);
    this.markKnown(cardId);
  }

  /** Soul Mate: put the chosen upcoming place first and the other farthest away. */
  promoteLocation(chosenId: string, otherId: string): void {
    if (chosenId === otherId) throw new Error("Soul Mate needs two different locations");
    if (!this.locationIds.includes(chosenId) || !this.locationIds.includes(otherId)) {
      throw new Error("Both locations must still be upcoming");
    }
    this.locationIds = this.locationIds.filter((id) => id !== chosenId && id !== otherId);
    this.locationIds.unshift(chosenId);
    this.locationIds.push(otherId);
  }

  /** The Dentist: bring the last N visions (the farthest ones) to the top. */
  moveLastVisionsToFront(count: number): void {
    if (count <= 0 || this.visionIds.length <= count) return;
    const tail = this.visionIds.splice(-count);
    this.visionIds.unshift(...tail);
    // Dentist only moves cards: whatever was known stays known, unknown stays unknown.
  }

  takeNextLocation(): string {
    const id = this.locationIds.shift();
    if (id === undefined) throw new Error("No location left to draw");
    return id;
  }

  /** Deal the next location from the draw pile and make it active. */
  drawNextLocation(): string {
    const id = this.takeNextLocation();
    this.card(id).rounds = 0;
    this.activePlaceId = id;
    this.shufflingBlocked = false;
    return id;
  }

  addToScene(cardId: string): void {
    this.detach(cardId);
    this.sceneIds.push(cardId);
  }

  moveToMemory(cardId: string): void {
    this.detach(cardId);
    this.memoryIds.push(cardId);
  }

  moveToBanished(cardId: string): void {
    this.detach(cardId);
    this.banishedIds.push(cardId);
  }

  lockInRoom(cardId: string, faceUp: boolean): void {
    this.detach(cardId);
    this.card(cardId).seen = faceUp;
    this.roomIds.push(cardId);
  }

  drainLockedRoom(): string[] {
    const ids = this.roomIds.splice(0);
    for (const id of ids) this.card(id).seen = false;
    return ids;
  }

  holdForNextRound(cardId: string): void {
    if (!this.sceneIds.includes(cardId)) throw new Error(`Only a scene card can be held: ${cardId}`);
    this.detach(cardId);
    this.heldPlaceId = cardId;
  }

  /** Keep a card (e.g. Time Loop) in the scene into Round 2 alongside any held card. */
  persistForNextRound(cardId: string): void {
    if (!this.sceneIds.includes(cardId)) throw new Error(`Only a scene card can persist: ${cardId}`);
    this.detach(cardId);
    if (!this.persistingSceneIds.includes(cardId)) {
      this.persistingSceneIds.push(cardId);
    }
  }

  /** Start a fresh scene with any Toy Store held card plus persisting cards (e.g. Time Loop). */
  beginSceneFromHeld(): void {
    const next: string[] = [];
    if (this.heldPlaceId) next.push(this.heldPlaceId);
    for (const id of this.persistingSceneIds) {
      if (!next.includes(id)) next.push(id);
    }
    this.sceneIds = next;
    this.heldPlaceId = null;
    this.persistingSceneIds = [];
  }

  recruitAllyFromScene(cardId: string, replaceCardId: string | null): void {
    if (replaceCardId) {
      const index = this.alliedSlots.findIndex((slot) => slot.cardId === replaceCardId);
      if (index < 0) throw new Error(`Ally is not recruited: ${replaceCardId}`);
      this.alliedSlots.splice(index, 1);
      this.resetCard(replaceCardId);
      const oldCard = this.card(replaceCardId);
      oldCard.v = 0;
      oldCard.seen = true;
      this.memoryIds.push(replaceCardId);
    }
    if (!this.sceneIds.includes(cardId)) throw new Error(`Only a scene ally can be recruited: ${cardId}`);
    this.detach(cardId);
    this.alliedSlots.push({ cardId, rest: 0 });
  }

  /** Waking: recruited allies move into memory at half their printed value (rounded up). */
  wakeRecruitedAlliesToMemory(): string[] {
    const ids = this.alliedSlots.map((slot) => slot.cardId);
    this.alliedSlots = [];
    for (const id of ids) {
      this.resetCard(id);
      const card = this.card(id);
      card.v = wakingAllyValue(card.orig.v);
      card.seen = true;
      this.memoryIds.push(id);
    }
    return ids;
  }

  setAllyRest(cardId: string, rest: number): void {
    const slot = this.allySlot(cardId);
    if (!slot) throw new Error(`Ally is not recruited: ${cardId}`);
    slot.rest = rest;
  }

  tickAllyRests(): void {
    for (const slot of this.alliedSlots) {
      if (slot.rest > 0) slot.rest -= 1;
    }
  }

  moveActiveLocationTo(destination: "memory" | "banished"): string {
    const id = this.activePlaceId;
    if (!id) throw new Error("There is no active location to remove");
    this.activePlaceId = null;
    this.shufflingBlocked = false;
    if (destination === "memory") this.memoryIds.push(id);
    else this.banishedIds.push(id);
    return id;
  }

  snapshot(): ZoneView {
    return {
      visions: [...this.visionIds],
      scene: [...this.sceneIds],
      memory: [...this.memoryIds],
      banished: [...this.banishedIds],
      lockedRoom: [...this.roomIds],
      locations: [...this.locationIds],
      allies: this.alliedSlots.map((slot) => ({ ...slot })),
      activeLocation: this.activePlaceId,
      held: this.heldPlaceId,
      persisting: [...this.persistingSceneIds],
      finalScene: this._finalScene,
    };
  }

  /** Plain-JSON view of the Lucid Bookmarks knowledge for the snapshot. */
  visionKnowledge(): VisionKnowledgeView {
    const known: Record<string, VisionBookmark> = {};
    for (const id of this.visionIds) {
      const bookmark = this.knownVisions.get(id);
      if (bookmark) known[id] = { align: bookmark.align, label: bookmark.label };
    }
    const top = this.visionIds[0];
    const topThreat = top && known[top]?.align === "fear" ? top : null;
    return { known, topThreat };
  }
}

function cloneCard(card: Card): Card {
  return {
    ...card,
    orig: { ...card.orig },
    altered: { ...card.altered },
  };
}

function removeOne(items: string[], value: string): boolean {
  const index = items.indexOf(value);
  if (index < 0) return false;
  items.splice(index, 1);
  return true;
}

function sameMembers(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const counts = new Map<string, number>();
  for (const id of a) counts.set(id, (counts.get(id) ?? 0) + 1);
  for (const id of b) {
    const count = counts.get(id) ?? 0;
    if (count === 0) return false;
    if (count === 1) counts.delete(id);
    else counts.set(id, count - 1);
  }
  return counts.size === 0;
}
