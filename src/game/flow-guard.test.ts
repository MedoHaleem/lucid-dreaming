import { describe, expect, it } from "vitest";
import { createHarness, pickBoard, presentedCues, type Harness } from "../test/helpers";
import { abilityActorId } from "./types";

interface Gate {
  promise: Promise<void>;
  open(): void;
}

function gate(): Gate {
  let open!: () => void;
  const promise = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/** Let every already-queued microtask/timer callback run. */
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** Snapshot of everything a duplicate flow call must leave untouched. */
function observeFlow(harness: Harness) {
  return {
    events: JSON.stringify(harness.host.events),
    choices: harness.host.choices.length,
    state: JSON.stringify(harness.dream.state),
    snapshot: JSON.stringify(harness.dream.snapshot),
  };
}

/** Record whether each call resolved or rejected without waiting for any of them. */
function track(promises: readonly Promise<void>[]): string[] {
  const outcomes: string[] = promises.map(() => "pending");
  promises.forEach((promise, index) => {
    promise.then(
      () => {
        outcomes[index] = "resolved";
      },
      (error: unknown) => {
        outcomes[index] = `rejected: ${String(error)}`;
      },
    );
  });
  return outcomes;
}

describe("Dream flow re-entrancy guard", () => {
  it("absorbs duplicate play, endTurn and openLockedRoom calls while a play prompt is open", async () => {
    const opened = gate();
    const release = gate();
    const { dream, host } = createHarness({
      responder: async (request) => {
        if (request.kind !== "pickOnBoard") {
          throw new Error(`Unexpected choice: ${request.title}`);
        }
        opened.open();
        await release.promise;
        return pickBoard("bmem:5");
      },
    });
    dream.zones.addToScene("bmem:5");

    const first = dream.play(abilityActorId("embrace"));
    await opened.promise;
    expect(host.choices).toHaveLength(1);

    const before = observeFlow({ dream, host });
    const duplicates = [
      // A different playable actor is still ignored while the flow is busy.
      dream.play(abilityActorId("fight")),
      // A call that would normally throw must also be ignored, not throw.
      dream.play("ability:not-an-ability"),
      dream.endTurn(),
      dream.openLockedRoom(),
    ];
    const outcomes = track(duplicates);
    await flush();

    try {
      expect(outcomes).toEqual(["resolved", "resolved", "resolved", "resolved"]);
      expect(observeFlow({ dream, host })).toEqual(before);
    } finally {
      release.open();
      await first;
      await Promise.allSettled(duplicates);
    }

    // The original flow ran exactly once and completed normally.
    const cues = presentedCues({ dream, host });
    expect(cues.filter((cue) => cue.kind === "embraceGlow")).toHaveLength(1);
    expect(cues.some((cue) => cue.kind === "turnEnd")).toBe(false);
    expect(host.choices).toHaveLength(1);
    expect(dream.snapshot.zones.memory).toEqual(["bmem:5"]);
    expect(dream.snapshot.actions.used).toBe(1);
    expect(dream.state.round).toBe(0);
    expect(dream.state.log.filter((line) => line === "You embrace your Favorite Trip.")).toHaveLength(1);

    // finally released the guard: the next public flow is accepted normally.
    await dream.endTurn();
    expect(dream.state.round).toBe(1);
    expect(presentedCues({ dream, host }).filter((cue) => cue.kind === "turnEnd")).toHaveLength(1);
  });

  it("absorbs duplicate flow calls while an endTurn flow is in progress", async () => {
    const held = gate();
    const release = gate();
    const { dream, host } = createHarness();
    dream.zones.addToScene("bmem:5");

    const originalPresent = host.present.bind(host);
    let heldOnce = false;
    host.present = async (event) => {
      if (!heldOnce && event.type === "cue" && event.cue.kind === "turnEnd") {
        heldOnce = true;
        held.open();
        await release.promise;
      }
      originalPresent(event);
    };

    const first = dream.endTurn();
    await held.promise;
    expect(heldOnce).toBe(true);

    const before = observeFlow({ dream, host });
    const duplicates = [
      dream.play(abilityActorId("fight")),
      dream.endTurn(),
      dream.openLockedRoom(),
    ];
    const outcomes = track(duplicates);
    await flush();

    try {
      expect(outcomes).toEqual(["resolved", "resolved", "resolved"]);
      expect(observeFlow({ dream, host })).toEqual(before);
    } finally {
      release.open();
      await first;
      await Promise.allSettled(duplicates);
    }

    // One end turn, one round advance, one copy of each moved card and cue.
    const cues = presentedCues({ dream, host });
    expect(cues.filter((cue) => cue.kind === "turnEnd")).toHaveLength(1);
    expect(host.choices).toHaveLength(0);
    expect(dream.state.round).toBe(1);
    expect(dream.snapshot.zones.memory).toEqual(["bmem:5"]);
    expect(dream.snapshot.zones.lockedRoom).toHaveLength(3);
  });

  it("absorbs duplicate flow calls while an openLockedRoom flow is in progress", async () => {
    const held = gate();
    const release = gate();
    const { dream, host } = createHarness();
    dream.zones.addToScene("bmem:5");
    const room = [...dream.zones.lockedRoomIdsInOrder];
    expect(room).toHaveLength(3);

    const originalPresent = host.present.bind(host);
    let heldOnce = false;
    host.present = async (event) => {
      if (!heldOnce && event.type === "cue" && event.cue.kind === "unlockRoom") {
        heldOnce = true;
        held.open();
        await release.promise;
      }
      originalPresent(event);
    };

    const first = dream.openLockedRoom();
    await held.promise;
    expect(heldOnce).toBe(true);

    const before = observeFlow({ dream, host });
    const duplicates = [
      dream.play(abilityActorId("fight")),
      dream.endTurn(),
      dream.openLockedRoom(),
    ];
    const outcomes = track(duplicates);
    await flush();

    try {
      expect(outcomes).toEqual(["resolved", "resolved", "resolved"]);
      expect(observeFlow({ dream, host })).toEqual(before);
    } finally {
      release.open();
      await first;
      await Promise.allSettled(duplicates);
    }

    // The room was drained and revealed exactly once; no end turn slipped in.
    const cues = presentedCues({ dream, host });
    expect(cues.filter((cue) => cue.kind === "unlockRoom")).toHaveLength(1);
    expect(cues.some((cue) => cue.kind === "turnEnd")).toBe(false);
    expect(host.choices).toHaveLength(0);
    expect(dream.snapshot.zones.lockedRoom).toEqual([]);
    expect(dream.snapshot.zones.scene).toEqual(["bmem:5", ...room]);
    expect(
      dream.snapshot.log.filter((line) => line === "You open the locked room."),
    ).toHaveLength(1);
    expect(room.every((id) => dream.snapshot.cards[id]?.seen === false)).toBe(true);
  });

  it("releases the guard when a flow throws, so the next action is accepted", async () => {
    let attempts = 0;
    const { dream, host } = createHarness({
      responder: (request) => {
        attempts += 1;
        if (attempts === 1) throw new Error("host exploded");
        if (request.kind !== "pickOnBoard") {
          throw new Error(`Unexpected choice: ${request.title}`);
        }
        return pickBoard("bmem:5");
      },
    });
    dream.zones.addToScene("bmem:5");

    await expect(dream.play(abilityActorId("embrace"))).rejects.toThrow("host exploded");
    expect(dream.snapshot.actions.used).toBe(0);
    expect(dream.snapshot.zones.memory).toEqual([]);

    // Without a finally release this second call would be silently absorbed.
    await dream.play(abilityActorId("embrace"));
    expect(dream.snapshot.zones.memory).toEqual(["bmem:5"]);
    expect(dream.snapshot.actions.used).toBe(1);
    expect(host.choices).toHaveLength(2);
  });
});
