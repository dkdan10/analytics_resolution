/** The motion scan: is anything on screen moving?
 *
 * Renders every rendering across the whole loop at a fixed cadence, the way
 * playback would (caches warm), and measures how much each frame differs from
 * the one before. A second in which the picture changes by less than
 * `FROZEN` grey levels in total is frozen; a run of them is a stall a viewer
 * sits through. The scan prints the stalls by season and, with `--assert`,
 * fails if any is longer than `--max` seconds (three unless said).
 *
 *   npm run motion                         all six renderings, ten frames a second
 *   npm run motion -- --modes census,hand  only those
 *   npm run motion -- --assert --max 3     fail on a stall over three seconds
 *   npm run motion -- --detail             per-second motion for every ten seconds
 *   npm run motion -- --out <dir>          also write the per-frame rows as JSON
 *
 * It needs the dev server running on --port (5173 unless said).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = args[i + 1];
  return v === undefined || v.startsWith("--") ? true : v;
};
const FPS = Number(flag("fps", 10));
const PORT = Number(flag("port", 5173));
const MODES = String(flag("modes", "plate,field,ledger,census,measure,hand")).split(",");
const ASSERT = flag("assert", false) !== false;
const MAX = Number(flag("max", 3));
const DETAIL = flag("detail", false) !== false;
const OUT = flag("out", null);
/** Grey levels of change, averaged over the frame and summed over a second,
 *  below which the second counts as frozen, and as barely moving. */
const FROZEN = 0.01;
const SLOW = 0.08;

const browser = await chromium.launch({
  channel: "chrome", headless: true,
  args: ["--use-gl=angle", "--enable-gpu-rasterization", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.error("pageerror", String(e)));
await page.goto(`http://localhost:${PORT}/?probe=shots`, { waitUntil: "domcontentloaded" });
await page.waitForFunction(() => window.__probeDone !== undefined, null, { timeout: 120000 });

const segments = await page.evaluate(async () => {
  const d = await import("/src/data.ts");
  const tl = await import("/src/timeline.ts");
  const ins = await import("/src/inscription.ts");
  const r = await import("/src/render.ts");
  const sh = await import("/src/probe/shared.ts");
  const ws = await import("/src/window-score.ts");
  const data = await d.load();
  await sh.forceResidency(data, () => {});
  const schedule = tl.buildSchedule(data.seasons);
  const insc = ins.buildInscriptions(data.seasons, schedule);
  const tg = sh.makeTargetOf(1440, 810, 1, false);
  const small = document.createElement("canvas");
  small.width = 360;
  small.height = 202;
  const sctx = small.getContext("2d", { willReadFrequently: true });
  window.__scan = { data, schedule, insc, tg, r, sctx, small, prev: null };
  return {
    duration: schedule.duration,
    windowYear: tl.WINDOW_YEAR,
    beats: ws.WINDOW_BEATS.map((b) => ({ id: b.id, from: b.from, to: b.to })),
    segments: schedule.segments.map((s) => ({
      year: s.year, start: s.start, duration: s.duration,
      season: s.year === null ? null : data.byYear.get(s.year)?.season ?? String(s.year),
    })),
  };
});

const D = segments.duration;
/** Where a loop second falls: the season and the second within it. */
function label(t) {
  const seg = segments.segments.find((s) => t >= s.start && t < s.start + s.duration);
  if (!seg) return t < segments.segments[0].start ? `prelude+${t.toFixed(0)}` : "coda";
  if (seg.year === segments.windowYear) {
    const p = (t - seg.start) / seg.duration;
    const beat = segments.beats.find((b) => p >= b.from && p < b.to)?.id ?? "close";
    return `${seg.season}/${beat}+${(t - seg.start).toFixed(0)}`;
  }
  return `${seg.season}+${(t - seg.start).toFixed(0)}`;
}

function runs(sec, pred, minLen) {
  const out = [];
  let from = null;
  for (let i = 0; i <= sec.length; i++) {
    const ok = i < sec.length && pred(sec[i]);
    if (ok && from === null) from = i;
    if (!ok && from !== null) {
      if (i - from >= minLen) out.push([from, i]);
      from = null;
    }
  }
  return out;
}

if (OUT) mkdirSync(String(OUT), { recursive: true });
console.log(`loop ${D} s, ${FPS} frames a second, ${MODES.length} renderings`);
let worst = 0;
for (const mode of MODES) {
  const rows = [];
  const total = Math.floor(D * FPS);
  const CHUNK = 200;
  await page.evaluate(() => { window.__scan.prev = null; });
  for (let i0 = 0; i0 < total; i0 += CHUNK) {
    rows.push(...await page.evaluate(async ({ mode, i0, n, fps }) => {
      const S = window.__scan;
      const out = [];
      for (let i = i0; i < i0 + n; i++) {
        const t = i / fps;
        const c0 = performance.now();
        S.r.renderTo(S.tg, t, S.data, S.schedule, S.insc, mode);
        const ms = performance.now() - c0;
        S.sctx.drawImage(S.tg.ctx.canvas, 0, 0, S.small.width, S.small.height);
        const px = S.sctx.getImageData(0, 0, S.small.width, S.small.height).data;
        let lit = 0, sum = 0, mad = 0;
        const prev = S.prev;
        for (let k = 0; k < px.length; k += 4) {
          const v = Math.max(px[k], px[k + 1], px[k + 2]);
          sum += v;
          if (v > 14) lit++;
          if (prev) {
            mad += Math.max(Math.abs(px[k] - prev[k]), Math.abs(px[k + 1] - prev[k + 1]),
              Math.abs(px[k + 2] - prev[k + 2]));
          }
        }
        const n4 = px.length / 4;
        out.push([t, lit / n4, sum / n4, mad / n4, ms]);
        S.prev = new Uint8ClampedArray(px);
        await new Promise((res) => setTimeout(res, 0));
      }
      return out;
    }, { mode, i0, n: Math.min(CHUNK, total - i0), fps: FPS }));
  }
  if (OUT) {
    writeFileSync(`${OUT}/${mode}.json`,
      JSON.stringify({ mode, fps: FPS, cols: ["t", "lit", "mean", "mad", "ms"], rows }));
  }

  const sec = [];
  for (let k = 0; k < Math.floor(D); k++) {
    const part = rows.slice(k * FPS, (k + 1) * FPS);
    sec.push({
      motion: part.reduce((a, r) => a + r[3], 0),
      lit: part.reduce((a, r) => a + r[1], 0) / part.length,
      mean: part.reduce((a, r) => a + r[2], 0) / part.length,
    });
  }
  const frozen = runs(sec, (s) => s.motion < FROZEN, 2);
  const slow = runs(sec, (s) => s.motion < SLOW, 3);
  const span = (list) => list.reduce((a, [x, y]) => a + (y - x), 0);
  const longest = frozen.reduce((a, [x, y]) => Math.max(a, y - x), 0);
  worst = Math.max(worst, longest);
  const ms = rows.map((r) => r[4]).sort((a, b) => a - b);
  const mean = sec.reduce((a, s) => a + s.mean, 0) / sec.length;
  console.log(`\n${mode}: frozen ${span(frozen)} s, frozen or barely moving ${span(slow)} s, `
    + `longest frozen run ${longest} s, mean level ${mean.toFixed(1)}, `
    + `frame ms median ${ms[ms.length >> 1].toFixed(1)} p99 ${ms[Math.floor(ms.length * 0.99)].toFixed(1)} `
    + `max ${ms[ms.length - 1].toFixed(0)}`);
  const show = (list, min) => list.filter(([x, y]) => y - x >= min)
    .map(([x, y]) => `${x}-${y} (${y - x} s, ${label(x)} to ${label(y)})`).join(", ") || "none";
  console.log(`  frozen runs over ${MAX} s: ${show(frozen, MAX + 1)}`);
  console.log(`  barely moving runs of 6 s or more: ${show(slow, 6)}`);
  if (DETAIL) {
    for (let k = 0; k < sec.length; k += 10) {
      const cells = sec.slice(k, k + 10)
        .map((s) => String(Math.min(999, Math.round(100 * s.motion))).padStart(3)).join(" ");
      console.log(`  ${String(k).padStart(3)} ${label(k).padStart(20)} | ${cells}`
        + ` | lit ${(100 * sec[Math.min(sec.length - 1, k + 5)].lit).toFixed(1)}%`);
    }
  }
}
await browser.close();
if (ASSERT && worst > MAX) {
  console.error(`\nMOTION RED: a frozen run of ${worst} s, over the ${MAX} s allowed`);
  process.exit(1);
}
console.log(ASSERT ? `\nMOTION GREEN: no frozen run over ${MAX} s` : "");
