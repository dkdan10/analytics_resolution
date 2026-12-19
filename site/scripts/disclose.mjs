/**
 * The disclosure, rendered from the register.
 *
 * Generates docs/material-scalars.md from site/src/scalars.ts, so the authored
 * constants the register declares can be read without opening the source. The
 * page is GENERATED and never edited by hand: run this after changing the
 * register and commit both together.
 *
 * Usage: npm run disclose             rewrite the page
 *        npm run disclose -- --check  exit 1 if the page on disk is stale (not run by any script)
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, "../src/scalars.ts");
const OUT = resolve(here, "../../docs/material-scalars.md");

/** Load the register. Same two-step the zone gate uses: Node strips types on
 *  its own from 23 on, and vite already brings esbuild for anything older, so
 *  no network install is involved either way. */
async function loadScalars() {
  try {
    return await import(SRC);
  } catch {
    const { transformSync } = await import("esbuild");
    const js = transformSync(await readFile(SRC, "utf8"), {
      loader: "ts",
      format: "esm",
    }).code;
    const url = `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`;
    return await import(url);
  }
}

const CLASS_NOTE = {
  measured:
    "read from `data/processed/` at runtime. These carry no value here — a " +
    "measurement copied into source stops being one.",
  geometry:
    "the floor, the rule book, or physics. Not chosen, and not measurable from " +
    "the shot record.",
  authored:
    "nobody measured it. It is a decision, written down here with what it " +
    "controls.",
};

function render(scalars) {
  const rows = Object.entries(scalars);
  const byClass = { measured: [], geometry: [], authored: [] };
  for (const [name, e] of rows) byClass[e.class].push([name, e]);
  const material = rows.filter(([, e]) => e.material).length;

  const out = [];
  out.push("# The material register");
  out.push("");
  out.push(
    "*Generated from `site/src/scalars.ts` by `npm run disclose`. Do not edit: " +
      "edit the register.*",
  );
  out.push("");
  out.push(
    "Grain is a measurement, not a mood: what varies in a mark from era to era " +
      "comes from a measured property of that era's record. The constants that " +
      "turn a measurement into a mark — its radius, stroke width, opacity, " +
      "colour, bead count, pooling, falloff or tone — are listed here as " +
      "`site/src/scalars.ts` declares them, each with what it controls. The page " +
      "lists what the register declares; nothing checks that it is every " +
      "constant a renderer uses.",
  );
  out.push("");
  out.push(
    `**${rows.length} scalars**, ${material} of them material: ` +
      `${byClass.measured.length} measured, ${byClass.geometry.length} geometry, ` +
      `${byClass.authored.length} authored.`,
  );
  for (const cls of ["measured", "geometry", "authored"]) {
    const list = byClass[cls];
    if (!list.length) continue;
    out.push("");
    out.push(`## ${cls}`);
    out.push("");
    out.push(`*${CLASS_NOTE[cls]}*`);
    out.push("");
    for (const [name, e] of list) {
      const value = e.class === "measured" ? `\`${e.from}\`` : `**${e.value}**`;
      out.push(`- **${name}** — ${value}${e.material ? "" : " *(not material)*"}  `);
      out.push(`  ${e.controls}`);
    }
  }
  out.push("");
  return out.join("\n");
}

const { SCALARS } = await loadScalars();
const page = render(SCALARS);
const check = process.argv.includes("--check");

let current = null;
try {
  current = await readFile(OUT, "utf8");
} catch {
  current = null;
}

if (check) {
  if (current !== page) {
    console.error(
      "disclose: docs/material-scalars.md is stale. Run `npm run disclose` and commit the result.",
    );
    process.exit(1);
  }
  console.log(
    `disclose: docs/material-scalars.md is current — ${Object.keys(SCALARS).length} scalars.`,
  );
} else {
  await writeFile(OUT, page);
  console.log(
    `disclose: docs/material-scalars.md written — ${Object.keys(SCALARS).length} scalars.`,
  );
}
