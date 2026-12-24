import type { DreamContext } from "../contracts";
import type { FearEntry } from "../deck";
import type { EnemyRule } from "../enemies";
import type { LocationRule } from "../locations";
import type { PowerRule } from "../powers";
import { abilityActorId, type AllyId, type EnemyId, type LocationId } from "../types";
import { openBright } from "./patient";

const restingAbilities = (ctx: DreamContext): string[] =>
  ctx.actorIds().filter((id) => id.startsWith("ability:") && ctx.actorRest(id) > 0);

const names = (ctx: DreamContext, actorIds: readonly string[]): string =>
  actorIds.map((id) => ctx.actorName(id)).join(" and ");

const SENIOR: PowerRule = {
  id: "mariam_senior",
  name: "the Senior Pharmacist",
  value: 4,
  text: "Every resting ability rests 1 round less.",
  available(ctx) {
    return restingAbilities(ctx).length > 0
      ? { ok: true, reason: null }
      : { ok: false, reason: "no ability is resting" };
  },
  async resolve(ctx) {
    const resting = restingAbilities(ctx);
    ctx.log(
      "ally_teacher_light",
      `${this.name} covers for ${names(ctx, resting)}: 1 round less to rest.`,
    );
    for (const id of resting) {
      ctx.setActorRest(id, ctx.actorRest(id) - 1);
      await ctx.cue({ kind: "abilityRefresh", actorId: id });
    }
    await ctx.settle();
    return true;
  },
};

const PRESCRIPTION: EnemyRule = {
  id: "mariam_prescription",
  name: "the Melting Prescription",
  value: 3,
  text: "The highest bright card here and the lowest dark memory here trade values, if the bright card is higher.",
  async resolveDark(ctx, self) {
    const bright = openBright(ctx)[0];
    const dark = ctx.zones
      .sceneCards()
      .filter((card) => card.kind === "dmem" && !card.altered.anchored)
      .sort((a, b) => a.v - b.v)[0];
    if (!bright || !dark || bright.v <= dark.v) return;
    const amount = bright.v - dark.v;
    bright.v -= amount;
    bright.altered.drained = true;
    dark.v += amount;
    dark.altered.pacified = false;
    await ctx.cue({ kind: "partnerDrain", cardIds: [bright.id], amount });
    ctx.log(
      "ally_therapist_swap",
      `${self?.name ?? this.name} swaps ${bright.name} (now ${bright.v}) with ${dark.name} (now ${dark.v}).`,
    );
    await ctx.settle(700);
  },
};

const PHONE: EnemyRule = {
  id: "mariam_phone",
  name: "the Ringing Phone",
  value: 4,
  text: "Every ability you used this round rests 1 round longer.",
  async resolveDark(ctx, self) {
    const resting = ctx.state.abilitiesPlayedThisRound
      .map(abilityActorId)
      .filter((id) => ctx.actorRest(id) > 0);
    if (resting.length === 0) return;
    for (const id of resting) ctx.setActorRest(id, ctx.actorRest(id) + 1);
    ctx.log(
      "enemy_boss_exhaust",
      `${self?.name ?? this.name} keeps ${names(ctx, resting)} busy 1 round longer.`,
    );
    await ctx.cue({ kind: "bossSlam", actorIds: resting });
    await ctx.settle(700);
  },
};

const DAWN: LocationRule = {
  id: "mariam_dawn",
  name: "the Pharmacy At Dawn",
  tone: "b",
  draw: 3,
  value: 4,
  announce: true,
  text: "After dark cards act, if you left an action unused, the highest bright memory here gains +3.",
  afterDarkText: "strengthens the highest bright memory if an action is left unused",
  async afterDark(ctx, location) {
    if (ctx.state.used >= 3 + ctx.state.bonus + ctx.state.roundBonus) return;
    const target = ctx.zones
      .sceneCards()
      .filter((card) => card.kind === "bmem")
      .sort((a, b) => b.v - a.v)[0];
    if (!target) return;
    target.v += 3;
    ctx.log("loc_rooftop_lift", `${location.name} lifts ${target.name} to value ${target.v}.`);
    await ctx.settle();
  },
};

const QUEUE: LocationRule = {
  id: "mariam_queue",
  name: "the Three A.M. Queue",
  tone: "d",
  draw: 5,
  value: 4,
  announce: true,
  text: "Only 2 abilities this turn.",
  restrict(ctx, action) {
    if (action.borrowed) return null;
    return ctx.state.uses >= 2 ? `only 2 abilities in ${this.name}` : null;
  },
};

export const MARIAM_FEAR: FearEntry = {
  cardId: "fear:mariam",
  contentId: "mariam",
  name: "The Wrong Name",
  value: 15,
  text: "When it appears, choose 1 ready ability to rest 1. If it reaches your memory, the dream ends. It cannot be banished.",
};

export async function wrongNameEnters(ctx: DreamContext): Promise<void> {
  const rested = await ctx.restChosenReadyCoreAbility(
    `${MARIAM_FEAR.name}: choose a ready ability to rest 1.`,
    1,
  );
  if (!rested) return;
  ctx.log("fear_boss_exhaust", `${MARIAM_FEAR.name} rests ${ctx.actorName(rested)}.`);
  await ctx.cue({ kind: "bossSlam", actorIds: [rested] });
  await ctx.settle(350);
}

export const MARIAM_ALLIES = { mariam_senior: SENIOR } satisfies Partial<Record<AllyId, PowerRule>>;
export const MARIAM_ENEMIES = {
  mariam_prescription: PRESCRIPTION,
  mariam_phone: PHONE,
} satisfies Partial<Record<EnemyId, EnemyRule>>;
export const MARIAM_LOCATIONS = {
  mariam_dawn: DAWN,
  mariam_queue: QUEUE,
} satisfies Partial<Record<LocationId, LocationRule>>;
