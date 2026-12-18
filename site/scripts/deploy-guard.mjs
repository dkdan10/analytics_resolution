#!/usr/bin/env node
/**
 * Stand between the build and the publish.
 *
 * `gh-pages -d dist` publishes whatever `dist/` holds, and `npm run build`
 * fills `dist/` from whatever happens to be checked out. Chained with nothing
 * in front of them, the two would put a half-finished branch, a tree carrying
 * uncommitted edits, or a commit that was never pushed onto the live site,
 * whether or not the acceptance gate had ever run on it.
 *
 *   node scripts/deploy-guard.mjs pre     before the publishing build
 *
 * PRE refuses unless the checkout is the release branch, clean, and exactly
 * what the remote holds, and a BARE run of the acceptance gate ends green (any
 * flag makes the gate print a reduced verdict, and a reduced verdict is not
 * the gate). The cheap local facts are read first, so a wrong branch is turned
 * away before the remote is asked and before the gate is run, and read again
 * once the gate has ended, so an edit made while it ran is not waved through.
 * `npm run deploy:pages` runs it, then the build, then the publish.
 *
 * THERE IS NO OVERRIDE. No flag, no second argument, and no environment
 * variable the guard reads. Git is asked about this checkout with the
 * variables that would point it at another one withheld, and with the
 * untracked-file policy spelled out, so neither the caller's shell nor its
 * git configuration can quiet a refusal. A refusal is answered by making the
 * condition true.
 *
 * IT GOES RED ON EVERY USE. The decision is one pure function, `verdict`, and
 * before any real state is read it is handed one seeded defect per condition
 * and one sound input. A seeded defect that passes, one that is refused for
 * the wrong reason, or a sound input that is refused, ends the run there.
 *
 * FAILING CLOSED. The exit code starts as a failure and is cleared only where
 * a complete verdict came back clean, so a crash, a git command that did not
 * answer, or a path nobody thought of all refuse.
 */

import { spawn, spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SELF = fileURLToPath(import.meta.url);
const SITE = resolve(dirname(SELF), "..");
const REPO = resolve(SITE, "..");

const RELEASE_BRANCH = "master";
const REMOTE = "origin";
/** Branches are named by their full ref, so that a tag sharing the release
 *  branch's name can neither stand in for it nor make git hedge its answer. */
const HEADS = "refs/heads/";
const GATE = { cmd: "python3", args: ["pipeline/qa.py"] };
/** The gate holds its output back when it writes to a pipe, and the guard
 *  reads it through one. This asks for each line as it is printed; it is not
 *  a flag, so the run is still the bare one. */
const GATE_ENV = { PYTHONUNBUFFERED: "1" };
/** The gate's last line, as its final print writes it. A reduced run says
 *  green too, with the parenthesis in front of the colon. */
const GREEN = "QA GREEN:";
const REDUCED = "(REDUCED";
/** The variables git itself treats as belonging to one repository (its own
 *  `rev-parse --local-env-vars` list). They are withheld from every git call
 *  here, so each answer is about this checkout wherever the caller's shell
 *  happens to point. */
const GIT_REPO_ENV = [
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_CONFIG",
  "GIT_CONFIG_PARAMETERS",
  "GIT_CONFIG_COUNT",
  "GIT_OBJECT_DIRECTORY",
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_IMPLICIT_WORK_TREE",
  "GIT_GRAFT_FILE",
  "GIT_INDEX_FILE",
  "GIT_NO_REPLACE_OBJECTS",
  "GIT_REPLACE_REF_BASE",
  "GIT_PREFIX",
  "GIT_INTERNAL_SUPER_PREFIX",
  "GIT_SHALLOW_FILE",
  "GIT_COMMON_DIR",
];
/** Whether untracked files count is otherwise a matter of configuration, and
 *  a clean tree must not be something a setting can declare. */
const UNTRACKED = "--untracked-files=all";
/** How much of an object id, and how many changed paths, a refusal prints. */
const SHORT_ID = 12;
const STATUS_LINES_SHOWN = 6;

const USAGE =
  "usage: node scripts/deploy-guard.mjs pre   (no flags; there is no override)";

// ---------------------------------------------------------------------------
// The decision. Pure: everything it knows arrives in `inputs`.
// ---------------------------------------------------------------------------

const isId = (s) => typeof s === "string" && s.length > 0;

/**
 * @param inputs `{stage, branch, status, head, originHead, gate}`.
 *   A fact that could not be read arrives as null and is a refusal, never a pass.
 * @returns `{ok, failures: [{condition, why}]}`, one failure per condition that does not hold.
 */
export function verdict(inputs) {
  const failures = [];
  const fail = (condition, why) => failures.push({ condition, why });
  const { stage } = inputs;
  const short = (id) => (isId(id) ? id.slice(0, SHORT_ID) : "unreadable");
  const dirty = (status) =>
    typeof status !== "string"
      ? "git status did not answer"
      : status.split("\n").filter(Boolean).slice(0, STATUS_LINES_SHOWN).join("; ");

  if (stage !== "pre") {
    fail("stage", `unknown subcommand ${JSON.stringify(stage)}`);
    return { ok: false, failures };
  }

  const remote = `${REMOTE}/${RELEASE_BRANCH}`;
  if (inputs.branch !== RELEASE_BRANCH) {
    fail("branch", `on ${inputs.branch ?? "a detached HEAD"}, and only ${RELEASE_BRANCH} is published`);
  }
  if (inputs.status !== "") {
    fail("clean", `the working tree is not clean: ${dirty(inputs.status)}`);
  }
  if (!isId(inputs.head)) {
    fail("origin", `HEAD could not be read, so it is not known to be what ${remote} holds`);
  } else if (inputs.head !== inputs.originHead) {
    fail(
      "origin",
      isId(inputs.originHead)
        ? `HEAD is ${short(inputs.head)} and ${remote} is ${short(inputs.originHead)}`
        : `${remote} could not be fetched, so HEAD ${short(inputs.head)} is not known to be pushed`,
    );
  }
  const gate = inputs.gate;
  const line = gate && typeof gate.lastLine === "string" ? gate.lastLine : "";
  if (!gate) {
    fail("gate", "the acceptance gate was not run");
  } else if (gate.exit !== 0) {
    fail("gate", `the acceptance gate exited ${gate.exit}: ${line || "no output"}`);
  } else if (line.includes(REDUCED)) {
    fail("reduced", `the acceptance gate ran reduced, and only a bare run is the gate: ${line}`);
  } else if (!line.startsWith(GREEN)) {
    fail("gate", `the acceptance gate did not end on "${GREEN}": ${line || "no output"}`);
  }

  return { ok: failures.length === 0, failures };
}

// ---------------------------------------------------------------------------
// The demonstration. One sound input, and one defect at a time.
// ---------------------------------------------------------------------------

const SEED_ID = (ch) => ch.repeat(SHORT_ID);
/** What every defect below swaps in: an id no sound input carries. */
const SPOILED = SEED_ID("9");

function soundInput(stage) {
  // A fresh object per call, so one defect cannot leak into the next.
  return {
    stage,
    branch: RELEASE_BRANCH,
    status: "",
    head: SEED_ID("f"),
    originHead: SEED_ID("f"),
    gate: { exit: 0, lastLine: `${GREEN} seeded` },
  };
}

/** `[name, stage, the one condition it must be refused for, the defect]`. */
export const SEEDS = [
  ["wrong branch", "pre", "branch", (i) => (i.branch = "render/seeded")],
  ["detached HEAD", "pre", "branch", (i) => (i.branch = null)],
  ["dirty tree", "pre", "clean", (i) => (i.status = " M site/src/main.ts")],
  ["unreadable tree state", "pre", "clean", (i) => (i.status = null)],
  ["HEAD is not the remote's", "pre", "origin", (i) => (i.originHead = SPOILED)],
  ["remote not fetched", "pre", "origin", (i) => (i.originHead = null)],
  ["HEAD unreadable", "pre", "origin", (i) => (i.head = i.originHead = null)],
  ["gate red", "pre", "gate", (i) => (i.gate = { exit: 1, lastLine: "QA RED: seeded" })],
  ["gate green but a failing exit", "pre", "gate", (i) => (i.gate.exit = 1)],
  ["gate killed before it finished", "pre", "gate", (i) => (i.gate.exit = null)],
  ["gate exits clean without a green line", "pre", "gate", (i) => (i.gate.lastLine = "QA RED: seeded")],
  ["gate exits clean having printed nothing", "pre", "gate", (i) => (i.gate.lastLine = "")],
  ["green that does not open the last line", "pre", "gate", (i) => (i.gate.lastLine = `seeded ${GREEN}`)],
  ["gate not run", "pre", "gate", (i) => (i.gate = null)],
  [
    "gate green (reduced)",
    "pre",
    "reduced",
    (i) => (i.gate.lastLine = `QA GREEN ${REDUCED} - seeded): seeded`),
  ],
  ["unknown subcommand", "publish", "stage", () => {}],
];

/** @returns the list of ways the decision failed its own demonstration; empty when it holds. */
export function selfCheck(decide = verdict) {
  const problems = [];
  const sound = decide(soundInput("pre"));
  if (!sound.ok) {
    const why = sound.failures.map((f) => f.condition).join(", ");
    problems.push(`a sound pre input was refused for [${why}]`);
  }
  for (const [name, stage, expect, spoil] of SEEDS) {
    const input = soundInput(stage);
    spoil(input);
    const v = decide(input);
    const got = v.failures.map((f) => f.condition);
    if (v.ok) problems.push(`seeded defect "${name}" was let through`);
    else if (got.length !== 1 || got[0] !== expect) {
      problems.push(`seeded defect "${name}" was refused for [${got.join(", ")}], not for [${expect}]`);
    }
  }
  return problems;
}

// ---------------------------------------------------------------------------
// The shell. It reads facts and reports; it decides nothing.
// ---------------------------------------------------------------------------

const GIT_ENV = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !GIT_REPO_ENV.includes(name)),
);

/** A git answer, or null when git refused: null is a refusal downstream. */
function git(...args) {
  const r = spawnSync("git", args, { cwd: REPO, env: GIT_ENV, encoding: "utf8" });
  return r.status === 0 ? r.stdout.replace(/\n+$/, "") : null;
}

/** The checked-out branch by its short name, or null on a detached HEAD. */
function currentBranch() {
  const ref = git("symbolic-ref", "-q", "HEAD");
  return ref !== null && ref.startsWith(HEADS) ? ref.slice(HEADS.length) : null;
}

/** Run the bare gate, passing its output through as it arrives. */
function runGate() {
  return new Promise((done) => {
    const child = spawn(GATE.cmd, GATE.args, {
      cwd: REPO,
      env: { ...process.env, ...GATE_ENV },
      stdio: ["ignore", "pipe", "inherit"],
    });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
      process.stdout.write(chunk);
    });
    child.on("error", () => done({ exit: null, lastLine: "" }));
    child.on("close", (code) => {
      const lines = out.split("\n").map((l) => l.trimEnd()).filter(Boolean);
      done({ exit: code, lastLine: lines.at(-1) ?? "" });
    });
  });
}

function refuse(stage, failures, note) {
  console.error(`deploy-guard ${stage}: REFUSED`);
  for (const f of failures) console.error(`  ${f.condition}: ${f.why}`);
  if (note) console.error(`  ${note}`);
  process.exitCode = 1;
}

function pass(message) {
  console.log(message);
  process.exitCode = 0;
}

/** Everything `pre` can learn without the remote or the gate. */
function checkoutFacts() {
  return {
    branch: currentBranch(),
    status: git("status", "--porcelain", UNTRACKED),
    head: git("rev-parse", "HEAD"),
  };
}

async function pre() {
  const inputs = { stage: "pre", ...checkoutFacts(), originHead: null, gate: null };
  // Dearest last. A fact not yet read stays null and so stays a refusal; the
  // only thing set aside is the reporting of it, and only on a path that is
  // already refusing. The pass below is reached by a complete verdict alone.
  const besides = (v, ...pending) => v.failures.filter((f) => !pending.includes(f.condition));
  const untouched = "Nothing was built or published.";

  let early = besides(verdict(inputs), "origin", "gate", "reduced");
  if (early.length > 0) {
    return refuse("pre", early, `Stopped before asking the remote or running the gate. ${untouched}`);
  }

  if (git("fetch", "--quiet", REMOTE, `${HEADS}${RELEASE_BRANCH}`) !== null) {
    inputs.originHead = git("rev-parse", "--verify", "--quiet", "FETCH_HEAD^{commit}");
  }
  early = besides(verdict(inputs), "gate", "reduced");
  if (early.length > 0) {
    return refuse("pre", early, `Stopped before running the gate. ${untouched}`);
  }

  console.log(`deploy-guard pre: running the bare acceptance gate (${GATE.cmd} ${GATE.args.join(" ")})`);
  inputs.gate = await runGate();
  // The gate runs long enough for the checkout to move under it, so the local
  // facts are read afresh and the verdict is on what is there now.
  Object.assign(inputs, checkoutFacts());
  const v = verdict(inputs);
  if (!v.ok) return refuse("pre", v.failures, untouched);
  const at = inputs.head.slice(0, SHORT_ID);
  pass(`deploy-guard pre: ok - ${RELEASE_BRANCH} at ${at} is clean, pushed and gated`);
}

async function main(argv) {
  // A failure until a complete verdict says otherwise.
  process.exitCode = 1;

  const problems = selfCheck();
  if (problems.length > 0) {
    console.error("deploy-guard: the guard failed its own demonstration, so nothing it says can be trusted");
    for (const p of problems) console.error(`  ${p}`);
    return;
  }
  console.log(`deploy-guard: ${SEEDS.length} seeded defects refused, each for its own reason`);

  const commands = { pre };
  if (argv.length !== 1 || !Object.hasOwn(commands, argv[0])) {
    console.error(USAGE);
    return;
  }
  await commands[argv[0]]();
}

/** Run unless this file is provably being imported by another script. Any
 *  doubt runs the shell, because the one outcome that must not happen is a
 *  guard that exits clean having checked nothing. With no entry script at all
 *  (code evaluated from the command line), the runtime's own word that this
 *  module is not the entry point is the proof; a runtime that does not say
 *  leaves the doubt, and the shell runs. */
function importedBy(entry) {
  if (entry === undefined) return import.meta.main === false;
  try {
    return realpathSync(entry) !== realpathSync(SELF);
  } catch {
    return false;
  }
}

if (!importedBy(process.argv[1])) await main(process.argv.slice(2));
