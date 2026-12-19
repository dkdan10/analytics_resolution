/**
 * The honesty check, at source level: no printed number is typed by hand.
 *
 * Every string or template literal in site/src that carries a digit is a
 * finding unless it is noise (a unit, a colour, a bare number formatted
 * elsewhere) or is listed in numbers-allowlist.json's `display` section with a
 * one-line reason. If the piece prints a figure, it reads it from an artifact.
 *
 * SCOPE. site/src/**\/*.ts, minus:
 *   scalars.ts    the register of authored constants; its literals are there on purpose
 *   probe/**      diagnostics. They never draw a gallery frame, and their
 *                 surface constants are the instrument's calibration.
 *
 * Usage: npm run check:numbers   (also runs inside npm test and npm run build)
 */

import { readdir, readFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const SRC = resolve(here, "../src");
const ALLOWLIST = resolve(here, "numbers-allowlist.json");

const SKIP_DISPLAY = [/^scalars\.ts$/, /^probe\//];

/** Fragments that carry a digit but say nothing: units, colours, canvas ids. */
const DISPLAY_NOISE = [
  /^\s*$/,
  /^[\d.]+$/,                       // a bare number formatted elsewhere
  /^#[0-9a-fA-F]{3,8}$/,            // hex colour
  /^\d*\.?\d*(px|em|rem|%|s|ms|deg)$/,
  /^2d$/,
  /^0$/,
  /^[0-5]$/,                        // the rail's number-key cases
  /^rgba?\(/,
  /^-?\d+(\.\d+)?(px|%)?\s*$/,
];

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = resolve(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (e.name.endsWith(".ts")) out.push(p);
  }
  return out;
}

/**
 * Split TypeScript into code, comments and string literals.
 *
 * Hand-rolled because this script is dependency-free on purpose and because a
 * regex cannot tell a `//` inside a string from a comment. `${...}` inside a
 * template is emitted as CODE, so a number in an interpolated expression is not
 * judged as display copy.
 */
function scan(src) {
  const out = [];
  let i = 0;
  let line = 1;
  let codeFrom = 0;
  let codeLine = 1;
  const push = (kind, from, to, atLine) => {
    if (to > from) out.push({ kind, text: src.slice(from, to), line: atLine });
  };
  const flushCode = (to) => {
    push("code", codeFrom, to, codeLine);
  };
  const openCode = (at, atLine) => {
    codeFrom = at;
    codeLine = atLine;
  };
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "\n") line++;
    if (c === "/" && d === "/") {
      flushCode(i);
      const start = i;
      const at = line;
      while (i < src.length && src[i] !== "\n") i++;
      push("comment", start, i, at);
      openCode(i, line);
      continue;
    }
    if (c === "/" && d === "*") {
      flushCode(i);
      const start = i;
      const at = line;
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") line++;
        i++;
      }
      i = Math.min(src.length, i + 2);
      push("comment", start, i, at);
      openCode(i, line);
      continue;
    }
    if (c === '"' || c === "'") {
      flushCode(i);
      const quote = c;
      const at = line;
      i++;
      const start = i;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === "\\") i++;
        else if (src[i] === "\n") break;
        i++;
      }
      push("string", start, i, at);
      i++;
      openCode(i, line);
      continue;
    }
    if (c === "`") {
      flushCode(i);
      i++;
      let chunk = i;
      const at = line;
      for (;;) {
        if (i >= src.length) break;
        if (src[i] === "\\") { i += 2; continue; }
        if (src[i] === "\n") line++;
        if (src[i] === "$" && src[i + 1] === "{") {
          push("string", chunk, i, at);
          i += 2;
          const exprFrom = i;
          let depth = 1;
          while (i < src.length && depth) {
            if (src[i] === "{") depth++;
            else if (src[i] === "}") depth--;
            else if (src[i] === "\n") line++;
            if (depth) i++;
          }
          push("code", exprFrom, i, at);
          i++;
          chunk = i;
          continue;
        }
        if (src[i] === "`") break;
        i++;
      }
      push("string", chunk, i, at);
      i++;
      openCode(i, line);
      continue;
    }
    i++;
  }
  flushCode(src.length);
  return out;
}

function isAllowed(list, file, needle) {
  return list.some(
    (e) =>
      (!e.file || e.file === file) &&
      (e.text === undefined || e.text === needle) &&
      (e.contains === undefined || needle.includes(e.contains)),
  );
}

async function main() {
  const allow = JSON.parse(await readFile(ALLOWLIST, "utf8"));
  const display = allow.display ?? [];
  const files = (await walk(SRC)).sort();
  const findings = [];

  for (const abs of files) {
    const file = relative(SRC, abs).split("\\").join("/");
    if (SKIP_DISPLAY.some((r) => r.test(file))) continue;
    const src = await readFile(abs, "utf8");
    for (const s of scan(src)) {
      if (s.kind !== "string") continue;
      const t = s.text;
      if (!/\d/.test(t) || DISPLAY_NOISE.some((r) => r.test(t))) continue;
      if (isAllowed(display, file, t)) continue;
      findings.push({ file, line: s.line, what: JSON.stringify(t) });
    }
  }

  if (findings.length) {
    console.error(`\nDISPLAY — ${findings.length} finding(s)`);
    for (const f of findings) {
      console.error(`  ${f.file}:${f.line}  ${f.what}`);
      console.error(
        "      a printed string carrying a digit: read it from an artifact, or allowlist it with a reason",
      );
    }
    console.error(
      `\ncheck-numbers: ${findings.length} finding(s) across ${files.length} files.\n` +
        "Every number the piece prints resolves to data/processed/ (rule 1, docs/verification.md).",
    );
    process.exit(1);
  }
  console.log(`check-numbers: clean — ${files.length} files, ${display.length} allowlisted.`);
}

await main();
