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
  text: "The highest bright card loses 2. This card gains 2.",
  async resolveDark(ctx, self) {
    const name = self?.name ?? this.name;
    const target = openBright(ctx)[0];
    if (self) self.v += 2;
    if (!target || target.v === 0) {
      ctx.log("enemy_partner_drain", `${name} spreads${self ? ` (value ${self.v})` : ""}.`);
    } else {
      const amount = Math.min(target.v, 2);
      target.v -= amount;
      target.altered.drained = true;
      await ctx.cue({ kind: "partnerDrain", cardIds: [target.id], amount });
      ctx.log(
        "enemy_partner_drain",
        `${name} runs over ${target.name} (now ${target.v})${self ? ` and spreads (value ${self.v})` : ""}.`,
      );
    }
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
  text: "On arrival, you may push 1 dark card farthest from you.",
  async enter(ctx, location) {
    const dark = ctx.zones
      .sceneCards()
      .filter((card) => ctx.zones.alignmentOf(card.id) === "dark")
      .map((card) => card.id);
    if (dark.length === 0) return;
    const handed = await ctx.pickOnBoard(
      "The morning shift is here. Push which dark card farthest from you?",
      dark,
      true,
    );
    if (!handed) return;
    ctx.log("loc_home_sweep", `${location.name} takes ${ctx.zones.card(handed).name} off your hands.`);
    await ctx.pushAway(handed);
  },
};

/** The most cards the queue adds in one round. */
const LONGEST_QUEUE = 3;

const QUEUE: LocationRule = {
  id: "mariam_queue",
  name: "the Three A.M. Queue",
  tone: "d",
  draw: 4,
  value: 4,
  announce: true,
  text: "Each round, 1 more card for each resting ability (up to 3).",
  async extraReveal(ctx, location) {
    const waiting = Math.min(LONGEST_QUEUE, restingAbilities(ctx).length, ctx.zones.visionCount());
    if (waiting === 0) return;
    ctx.log("loc_library_reveal", `${location.name} grows by ${waiting === 1 ? "1 card" : `${waiting} cards`}.`);
    for (let index = 0; index < waiting; index++) await ctx.drawVision();
  },
};

export const MARIAM_FEAR: FearEntry = {
  cardId: "fear:mariam",
  contentId: "mariam",
  name: "The Wrong Name",
  value: 15,
  text: "If it reaches your memory, you wake troubled at once, whatever the score. It cannot be banished. When it appears, choose 1 ready ability to rest 1.",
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
