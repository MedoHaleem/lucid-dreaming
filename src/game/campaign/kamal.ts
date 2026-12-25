import type { DreamContext } from "../contracts";
import type { FearEntry } from "../deck";
import type { EnemyRule } from "../enemies";
import type { LocationRule } from "../locations";
import type { PowerRule } from "../powers";
import type { AllyId, Card, EnemyId, LocationId } from "../types";
import { openBright } from "./patient";

/** Lowers a card, never below 0, and returns how much it lost. */
async function drain(ctx: DreamContext, card: Card, most: number): Promise<number> {
  const amount = Math.min(card.v, most);
  card.v -= amount;
  card.altered.drained = true;
  await ctx.cue({ kind: "partnerDrain", cardIds: [card.id], amount });
  return amount;
}

const AHWAGY: PowerRule = {
  id: "kamal_ahwagy",
  name: "the Ahwagy Who Remembers",
  value: 4,
  text: "See the whole locked room. You may bring 1 card here.",
  available(ctx) {
    return ctx.zones.lockedRoomIdsInOrder.length > 0
      ? { ok: true, reason: null }
      : { ok: false, reason: "the locked room is empty" };
  },
  async resolve(ctx) {
    const locked = [...ctx.zones.lockedRoomIdsInOrder];
    for (const id of locked) ctx.zones.card(id).seen = true;
    const chosen = await ctx.pickFromFan(
      "The Ahwagy remembers them all. Bring back which card?",
      locked,
      true,
      "recover",
    );
    // Having looked is worth the action, so taking nothing is not a cancel.
    if (!chosen) {
      ctx.log("unlock_room", `${this.name} looks into the locked room with you.`);
      return true;
    }
    ctx.log("unlock_room", `${this.name} brings ${ctx.zones.card(chosen).name} out of the locked room.`);
    await ctx.revealVision(chosen);
    return true;
  },
};

const STREET: EnemyRule = {
  id: "kamal_street",
  name: "the Erased Street",
  value: 4,
  text: "Lowers the highest bright card here by 1 for each dark card here.",
  async resolveDark(ctx, self) {
    const target = openBright(ctx)[0];
    if (!target || target.v === 0) return;
    const darkCards = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "dark").length;
    const lost = await drain(ctx, target, darkCards);
    ctx.log(
      "enemy_partner_drain",
      `${self?.name ?? this.name} wears down ${target.name} by ${lost} (value ${target.v}).`,
    );
    await ctx.settle(700);
  },
};

const MAP: EnemyRule = {
  id: "kamal_map",
  name: "the Unlabelled Map",
  value: 3,
  text: "The highest bright card here loses half its value (rounded up).",
  async resolveDark(ctx, self) {
    const target = openBright(ctx)[0];
    if (!target || target.v === 0) return;
    await drain(ctx, target, Math.ceil(target.v / 2));
    ctx.log(
      "enemy_backseat_drain",
      `${self?.name ?? this.name} blots out half of ${target.name} (value ${target.v}).`,
    );
    await ctx.settle(700);
  },
};

const AHWA: LocationRule = {
  id: "kamal_ahwa",
  name: "the Ahwa Of Stars",
  tone: "b",
  draw: 3,
  value: 4,
  announce: true,
  text: "On arrival, halve the highest dark card. With an ally here, it counts 0.",
  async enter(ctx, location) {
    const scene = ctx.zones.sceneCards();
    const target = scene
      .filter((card) => ctx.zones.alignmentOf(card.id) === "dark")
      .sort((a, b) => b.v - a.v)[0];
    if (!target || target.v === 0) return;
    target.v = scene.some((card) => card.kind === "ally") ? 0 : Math.floor(target.v / 2);
    ctx.log("loc_happy_banish", `${location.name} softens ${target.name} (value ${target.v}).`);
    await ctx.settle();
  },
};

const CLASSROOM: LocationRule = {
  id: "kamal_classroom",
  name: "the Silent Classroom",
  tone: "d",
  draw: 4,
  value: 4,
  announce: true,
  text: "On arrival, locks the lowest bright card in the locked room. If that was opened, pushes it away.",
  async enter(ctx, location) {
    const target = openBright(ctx).at(-1);
    if (!target) return;
    // Nobody opens the room twice, so a card shut in it then would be lost.
    if (ctx.state.lockedRoomOpened) {
      ctx.log("loc_home_sweep", `${location.name} forgets ${target.name}.`);
      await ctx.pushAway(target.id);
      return;
    }
    await ctx.cue({ kind: "exLock", cardIds: [target.id] });
    ctx.zones.lockInRoom(target.id, true);
    ctx.log("loc_waxmuseum_lock", `${location.name} shuts ${target.name} in the locked room.`);
    await ctx.settle();
  },
};

export const KAMAL_FEAR: FearEntry = {
  cardId: "fear:kamal",
  contentId: "kamal",
  name: "The Empty Chair",
  value: 15,
  text: "If it reaches your memory, you wake troubled at once, whatever the score. It cannot be banished. When it appears, the highest bright memory here fades by 3.",
};

export async function emptyChairEnters(ctx: DreamContext): Promise<void> {
  const target = openBright(ctx).find((card) => card.kind === "bmem");
  if (!target || target.v === 0) return;
  await drain(ctx, target, 3);
  ctx.log("fragile_drain", `${KAMAL_FEAR.name} fades ${target.name} (value ${target.v}).`);
  await ctx.settle(350);
}

export const KAMAL_ALLIES = { kamal_ahwagy: AHWAGY } satisfies Partial<Record<AllyId, PowerRule>>;
export const KAMAL_ENEMIES = {
  kamal_street: STREET,
  kamal_map: MAP,
} satisfies Partial<Record<EnemyId, EnemyRule>>;
export const KAMAL_LOCATIONS = {
  kamal_ahwa: AHWA,
  kamal_classroom: CLASSROOM,
} satisfies Partial<Record<LocationId, LocationRule>>;
