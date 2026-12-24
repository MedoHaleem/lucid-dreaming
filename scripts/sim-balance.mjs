import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const MODES = ["all", "full-a", "wave2-a", "full-b10", "full-b15", "full-b20", "bosses", "cards", "compare", "patients"];
const POLICIES = ["greedy", "lookahead"];
const DEPTH_NAMES = { I: 1, II: 2, III: 3, IV: 4, V: 5 };

/**
 * Real-engine Monte Carlo balance simulator for Lucid Dreaming (base game, Waves 1 + 2, campaign patients).
 *
 * Usage:
 *   node scripts/sim-balance.mjs [--mode all|full-a|wave2-a|full-b10|full-b15|full-b20|bosses|cards|compare|patients]
 *                                [--policy greedy|lookahead (default: lookahead)] [--runs N]
 *                                [--depths 0,1,2,3,4,5 or I,II,III,IV,V (default: all; cards: 2)] [--seed N] [--json path]
 *
 * `compare` always runs both policies; `bosses` always runs Depths III and V;
 * `patients` plays the base deck and each patient's deck on the same seeds and has no depths:
 * first with nothing carried in, then with each memory the patient offers.
 */
const USAGE = `Usage: node scripts/sim-balance.mjs [--mode ${MODES.join("|")}] [--policy greedy|lookahead (default: lookahead)] [--runs N] [--depths 0,1,2,3,4,5 or I,II,III,IV,V (default: all; cards: 2)] [--seed N] [--json out.json]`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseInteger(flag, text) {
  const value = /^-?\d+$/.test(text) ? Number(text) : NaN;
  if (!Number.isSafeInteger(value)) throw new Error(`Invalid ${flag}: "${text}" (expected a whole number)`);
  return value;
}

function parseChoice(flag, text, allowed) {
  if (!allowed.includes(text)) {
    throw new Error(`Invalid ${flag}: "${text}" (expected ${allowed.join(", ")})`);
  }
  return text;
}

function parseDepths(text) {
  const depths = text.split(",").map((item) => {
    const name = item.trim();
    if (/^[0-5]$/.test(name)) return Number(name);
    const roman = DEPTH_NAMES[name.toUpperCase()];
    if (roman === undefined) {
      throw new Error(`Invalid --depths: "${name}" in "${text}" (expected a comma list of 0-5 or I-V)`);
    }
    return roman;
  });
  return [...new Set(depths)];
}

function parseArgs(argv) {
  const opts = {
    mode: "all",
    policy: "lookahead",
    runs: 500,
    depths: null,
    seed: 20261219,
    json: null,
  };
  const given = new Set();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    }
    if (!["--mode", "--policy", "--runs", "--seed", "--depths", "--json"].includes(arg)) {
      throw new Error(`Unknown flag: ${arg}`);
    }
    const value = argv[++i];
    if (value === undefined || value === "" || value.startsWith("--")) {
      throw new Error(`Missing value for ${arg}`);
    }
    given.add(arg);
    if (arg === "--mode") opts.mode = parseChoice(arg, value, MODES);
    else if (arg === "--policy") opts.policy = parseChoice(arg, value, POLICIES);
    else if (arg === "--runs") opts.runs = parseInteger(arg, value);
    else if (arg === "--seed") opts.seed = parseInteger(arg, value);
    else if (arg === "--depths") opts.depths = parseDepths(value);
    else opts.json = value;
  }
  if (opts.runs <= 0) throw new Error(`Invalid --runs: "${opts.runs}" (expected 1 or more)`);
  opts.depths ??= opts.mode === "cards" ? [2] : [0, 1, 2, 3, 4, 5];
  if (opts.mode === "compare" && given.has("--policy")) {
    console.warn("Note: --policy is ignored in compare mode, which always runs both policies.");
  }
  if (opts.mode === "bosses" && given.has("--depths")) {
    console.warn("Note: --depths is ignored in bosses mode, which always runs Depths III and V.");
  }
  if (opts.mode === "patients" && given.has("--depths")) {
    console.warn("Note: --depths is ignored in patients mode, which plays by base rules.");
  }
  return opts;
}

function fmtRow(s) {
  const c = s.contestBrightRates.map((v) => `${v.toFixed(0)}%`).join("/");
  return [
    s.label.padEnd(20),
    `D${s.depth}`,
    String(s.runs).padStart(5),
    `${s.winRate.toFixed(1)}%`.padStart(6),
    `${s.meanMargin >= 0 ? "+" : ""}${s.meanMargin.toFixed(1)}`.padStart(6),
    `${s.fearCaughtRate.toFixed(1)}%`.padStart(6),
    s.meanRounds.toFixed(1).padStart(5),
    s.meanApPerRound.toFixed(2).padStart(5),
    c.padStart(12),
    s.aborted > 0 ? `(${s.aborted} aborted)` : "",
  ].join(" | ");
}

function fmtDiag(s) {
  return [
    `unspentAP_cooldownLocked=${s.unspentAP_cooldownLocked.toFixed(2)}`,
    `avgUpgradesEarned=${s.avgUpgradesEarned.toFixed(2)}`,
    `avgAlliesRecruited=${s.avgAlliesRecruited.toFixed(2)}`,
    `brightPtsBanishedByDarkMem=${s.brightPtsBanishedByDarkMem.toFixed(2)}`,
    `brightPtsDrainedOrFlipped=${s.brightPtsDrainedOrFlipped.toFixed(2)}`,
    `lockedRoomNetBreachPts=${s.lockedRoomNetBreachPts.toFixed(2)}`,
  ].join(" | ");
}

function printHeader() {
  console.log(
    [
      "Mode / Boss".padEnd(20),
      "Dp",
      " Runs",
      "  Win%",
      "Margin",
      " Fear%",
      "  Rnd",
      " AP/R",
      "    A/M/P B%",
    ].join(" | "),
  );
  console.log("-".repeat(98));
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`${err.message}\n${USAGE}`);
    process.exitCode = 1;
    return;
  }
  const t0 = Date.now();
  const server = await createServer({
    root,
    appType: "custom",
    server: { middlewareMode: true, hmr: false, ws: false },
    logLevel: "error",
  });

  try {
    const sim = await server.ssrLoadModule("/src/game/sim.ts");
    const payload = { mode: opts.mode, runs: opts.runs, seed: opts.seed, tables: {} };

    const MODE_SPECS = {
      "full-a": { label: "Full Mode A", poolMode: "dream-weave", edition: "full", memoryCount: 10 },
      "wave2-a": { label: "Wave 2 Mode A", poolMode: "dream-weave", edition: "wave2", memoryCount: 10 },
      "full-b10": { label: "Full Mode B 10+10", poolMode: "deep-rem", edition: "full", memoryCount: 10 },
      "full-b15": { label: "Full Mode B 15+15", poolMode: "deep-rem", edition: "full", memoryCount: 15 },
      "full-b20": { label: "Full Mode B 20+20", poolMode: "deep-rem", edition: "full", memoryCount: 20 },
    };

    if (opts.mode === "compare") {
      console.log(`\n=== Policy Comparison: Greedy vs 1-Turn EV Lookahead (Full Mode A, ${opts.runs} runs/depth, seed=${opts.seed}) ===`);
      console.log("Dp |  Greedy% | Lookahd% | Delta pp | G.Margin | L.Margin |  G.Fear% |  L.Fear% | L.RawDiff | L.AP/R | L.A/M/P B%");
      console.log("-".repeat(114));
      const rows = [];
      for (const depth of opts.depths) {
        const cfg = { poolMode: "dream-weave", edition: "full", depth, memoryCount: 10, fullMemories: false };
        const cellSeed = opts.seed + depth * 10_000_000;
        const { summary: greedy } = await sim.runSimBatch("Greedy", cfg, opts.runs, cellSeed, "greedy");
        const { summary: lookahead } = await sim.runSimBatch("Lookahead", cfg, opts.runs, cellSeed, "lookahead");
        const contestRates = lookahead.contestBrightRates.map((v) => `${v.toFixed(0)}%`).join("/");
        console.log(
          [
            `D${depth}`,
            `${greedy.winRate.toFixed(1)}%`.padStart(8),
            `${lookahead.winRate.toFixed(1)}%`.padStart(8),
            `${lookahead.winRate - greedy.winRate >= 0 ? "+" : ""}${(lookahead.winRate - greedy.winRate).toFixed(1)}`.padStart(8),
            `${greedy.meanMargin >= 0 ? "+" : ""}${greedy.meanMargin.toFixed(1)}`.padStart(8),
            `${lookahead.meanMargin >= 0 ? "+" : ""}${lookahead.meanMargin.toFixed(1)}`.padStart(8),
            `${greedy.fearCaughtRate.toFixed(1)}%`.padStart(8),
            `${lookahead.fearCaughtRate.toFixed(1)}%`.padStart(8),
            `${lookahead.meanRawDiff >= 0 ? "+" : ""}${lookahead.meanRawDiff.toFixed(1)}`.padStart(9),
            lookahead.meanApPerRound.toFixed(2).padStart(6),
            contestRates.padStart(10),
          ].join(" | "),
        );
        console.log(`  Greedy diag: ${fmtDiag(greedy)}`);
        console.log(`  Lookahead diag: ${fmtDiag(lookahead)}`);
        if (greedy.aborted + lookahead.aborted > 0) {
          console.log(`  Aborted runs: greedy ${greedy.aborted}, lookahead ${lookahead.aborted}`);
        }
        rows.push({ depth, greedy, lookahead });
      }
      payload.tables.compare = rows;
    } else if (opts.mode === "bosses") {
      for (const depth of [3, 5]) {
        console.log(`\n=== 8-Boss Convergence (Full Mode A, Depth ${depth}, ${opts.runs} runs/boss, policy=${opts.policy}) ===`);
        printHeader();
        const rows = await sim.runBossSweep(opts.runs, depth, opts.seed + depth * 100_000, opts.policy);
        for (const r of rows) {
          console.log(fmtRow(r));
          console.log(`  diag: ${fmtDiag(r)}`);
        }
        const wins = rows.map((r) => r.winRate);
        console.log(
          `Band spread: ${(Math.max(...wins) - Math.min(...wins)).toFixed(1)} pp (${Math.min(...wins).toFixed(1)}% – ${Math.max(...wins).toFixed(1)}%)`,
        );
        payload.tables[`bosses_d${depth}`] = rows;
      }
    } else if (opts.mode === "patients") {
      const { PATIENT_DECKS } = await server.ssrLoadModule("/src/game/campaign/patients.ts");
      console.log(`\n=== Campaign patients vs base deck (${opts.runs} runs/deck, policy=${opts.policy}, seed=${opts.seed}) ===`);
      printHeader();
      const rows = [];
      const decks = [["base", "base"]];
      for (const [id, patient] of Object.entries(PATIENT_DECKS)) {
        decks.push([id, { patient }], ...patient.carry.map((carry) => [carry, { patient, carry }]));
      }
      for (const [label, source] of decks) {
        const { summary } = await sim.runSimBatch(label, source, opts.runs, opts.seed, opts.policy);
        rows.push(summary);
        const delta = summary.winRate - rows[0].winRate;
        console.log(`${fmtRow(summary)}${source === "base" ? "" : `${delta >= 0 ? "+" : ""}${delta.toFixed(1)} pp vs base`}`);
        for (const [cardId, rate] of Object.entries(summary.effectRates)) {
          console.log(`  ${cardId.padEnd(26)} seen in ${rate.toFixed(1)}% of runs`);
        }
      }
      payload.tables.patients = rows;
    } else if (opts.mode === "cards") {
      for (const depth of opts.depths) {
        console.log(`\n=== Per-Card Marginal Impact (Full Mode A, Depth ${depth}, ${opts.runs} runs, policy=${opts.policy}) ===`);
        const { baseline, cards } = await sim.runCardMarginalAudit(opts.runs, opts.seed, opts.policy, depth);
        printHeader();
        console.log(fmtRow(baseline));
        console.log(`  diag: ${fmtDiag(baseline)}`);
        console.log("\nKind   | Card ID             | Name                           | Bracket    | Runs |   Win% | Delta pp | B.Mean | Margin | Flag");
        console.log("-".repeat(124));
        for (const c of cards) {
          console.log(
            `${c.kind.padEnd(6)} | ${c.cardId.padEnd(19)} | ${c.name.padEnd(30)} | ${c.valueBracket.padEnd(10)} | ${String(c.draftedRuns).padStart(4)} | ${`${c.winRate.toFixed(1)}%`.padStart(6)} | ${`${c.winDeltaPp >= 0 ? "+" : ""}${c.winDeltaPp.toFixed(1)}`.padStart(8)} | ${`${c.bracketMeanWinDeltaPp >= 0 ? "+" : ""}${c.bracketMeanWinDeltaPp.toFixed(1)}`.padStart(6)} | ${`${c.meanMargin >= 0 ? "+" : ""}${c.meanMargin.toFixed(1)}`.padStart(6)} | ${c.outlier ? "OUTLIER" : ""}`,
          );
        }
        const outliers = cards.filter((c) => c.outlier);
        console.log(`\nBracket outliers beyond ±3.5 pp: ${outliers.length}`);
        for (const c of outliers) {
          console.log(
            `  ${c.cardId} (${c.valueBracket}): ${c.winDeltaPp >= 0 ? "+" : ""}${c.winDeltaPp.toFixed(1)} pp vs bracket ${c.bracketMeanWinDeltaPp >= 0 ? "+" : ""}${c.bracketMeanWinDeltaPp.toFixed(1)} pp`,
          );
        }
        payload.tables[`cards_d${depth}`] = { baseline, cards };
      }
    } else {
      const keys =
        opts.mode === "all" ? ["full-a", "wave2-a", "full-b15", "full-b20"] : [opts.mode];
      for (const key of keys) {
        const spec = MODE_SPECS[key];
        console.log(`\n=== ${spec.label} (${opts.runs} runs/depth, policy=${opts.policy}, seed=${opts.seed}) ===`);
        printHeader();
        const rows = [];
        for (const depth of opts.depths) {
          const { summary } = await sim.runSimBatch(
            spec.label,
            {
              poolMode: spec.poolMode,
              edition: spec.edition,
              depth,
              memoryCount: spec.memoryCount,
              fullMemories: spec.poolMode === "deep-rem" && spec.memoryCount > 10,
            },
            opts.runs,
            opts.seed + depth * 10_000_000 + key.length * 100_000,
            opts.policy,
          );
          rows.push(summary);
          console.log(fmtRow(summary));
          console.log(`  diag: ${fmtDiag(summary)}`);
        }
        payload.tables[key] = rows;
      }
    }

    if (opts.json) {
      const outPath = path.resolve(root, opts.json);
      writeFileSync(outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
      console.log(`\nSaved JSON report to ${outPath}`);
    }
    console.log(`\nElapsed: ${((Date.now() - t0) / 1000).toFixed(2)}s`);
  } finally {
    await server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
