/** THE CROWD: when each of thousands of possessions is laid.
 *
 * 2015-16 is built as three steps of quantity: one possession, then a night
 * of them, then the season, and the floor is meant to get harder to read at
 * each. The first step is each rendering's own. This file is the other two:
 * which canvases of `crowd_*.bin` are on the floor at an instant of the
 * window, and how far each has been laid. A rendering draws them in its own
 * material (THE PLATE's bone lines, THE HAND's paint, THE FIELD's light); none
 * of them decides the timing.
 *
 * Everything here is a function of the instant: a canvas's start is fixed by
 * its place in the order, so the picture at a second of the window is the
 * same whichever way that second was reached.
 */

import type { CrowdFile, Strokes } from "../data";
import { arrivedExact, seasonClock } from "./shared";

/** The crowd's strokes grouped back into canvases. */
export interface Crowd {
  s: Strokes;
  /** Per canvas: its first stroke and how many it holds. */
  first: Int32Array;
  count: Uint8Array;
  /** The season's canvases are 0 to `season` - 1, day ascending. */
  season: number;
  /** The night's canvases, in the order they are laid. */
  night: Int32Array;
  /** Season canvases filed on or before each calendar day. */
  cum: Int32Array;
  /** The last calendar day a season canvas is filed on. */
  span: number;
  /** Frames in one canvas: the crowd's own stroke span at the feed's rate. */
  frames: number;
}

const built = new WeakMap<object, Crowd>();

export function clearCrowdCaches(): void {
  // A WeakMap keyed by the decoded asset holds nothing a frame depends on
  // beyond that asset, so there is nothing to empty: rebuilt, it is equal.
}

/** The feed's rate, frames a second. Every stroke table in the piece shares it. */
const HZ = 25;

export function crowdOf(s: Strokes, cf: CrowdFile): Crowd {
  const have = built.get(s);
  if (have) return have;
  const first = new Int32Array(cf.canvases).fill(-1);
  const count = new Uint8Array(cf.canvases);
  const day = new Uint8Array(cf.canvases);
  for (let i = 0; i < s.n; i++) {
    const c = s.canvas[i]!;
    if (first[c] === -1) {
      first[c] = i;
      day[c] = s.day[i]!;
    }
    count[c] = count[c]! + 1;
  }
  let span = 0;
  for (let c = 0; c < cf.season_canvases; c++) span = Math.max(span, day[c]!);
  const cum = new Int32Array(span + 1);
  for (let c = 0; c < cf.season_canvases; c++) cum[day[c]!] = cum[day[c]!]! + 1;
  for (let d = 1; d <= span; d++) cum[d] = cum[d]! + cum[d - 1]!;

  // The night is laid in an order that asserts nothing about it. The file
  // holds the night's canvases game by game, and in that order one game would
  // be painted, then the next. A bit-reversed walk spreads every prefix of the
  // order across all of them, so the floor holds several games at any moment.
  // The night is every canvas filed on its date: the ones the season keeps for
  // that day, and the further ones taken for the night alone.
  const pool: number[] = [];
  for (let c = 0; c < cf.season_canvases; c++) if (day[c] === cf.night.day) pool.push(c);
  for (let c = cf.season_canvases; c < cf.canvases; c++) pool.push(c);
  const night = new Int32Array(pool.length);
  let bits = 1;
  while (1 << bits < Math.max(1, pool.length)) bits++;
  let at = 0;
  for (let k = 0; k < 1 << bits && at < pool.length; k++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r = (r << 1) | ((k >> b) & 1);
    if (r < pool.length) night[at++] = pool[r]!;
  }

  const crowd: Crowd = {
    s, first, count, season: cf.season_canvases, night, cum, span,
    frames: Math.round(cf.stroke_seconds * HZ),
  };
  built.set(s, crowd);
  return crowd;
}

/** A layer at one instant: which canvases of its order are whole, which have
 *  begun, and how many frames each has been given. */
export interface Laid {
  /** Canvases 0 to `done` - 1 of the order are whole. */
  done: number;
  /** Canvases `done` to `started` - 1 have begun and may be part-laid. */
  started: number;
  /** Frames given to the canvas at a place in the order: none before it
   *  begins, the whole canvas once it is whole. */
  frames(at: number): number;
  /** The part-laid canvases: place in the order, frames given. */
  live: { at: number; frames: number }[];
}

/** When the night and the season run, in seconds of the window. */
export interface CrowdSpans {
  readonly nightFrom: number;
  readonly nightTo: number;
  readonly seasonFrom: number;
  readonly seasonTo: number;
}

function laidOf(c: Crowd, done: number, started: number, frames: (at: number) => number): Laid {
  const live: Laid["live"] = [];
  for (let j = done; j < started; j++) {
    const given = frames(j);
    if (given > 0 && given < c.frames) live.push({ at: j, frames: given });
  }
  return { done, started, frames, live };
}

/**
 * The night at `sec`. Each canvas is laid at the rate it was recorded at, so
 * a second of the night on screen is a second of somebody's possession. They
 * start a few at a time and then faster (the start of canvas j is the span
 * times the square root of j's place), so the floor can be read for the
 * night's first seconds and cannot by its last; the final one finishes as
 * the span ends.
 */
export function nightLaid(c: Crowd, spans: CrowdSpans, sec: number): Laid {
  const n = c.night.length;
  const each = c.frames / HZ;
  const room = Math.max(0.001, spans.nightTo - spans.nightFrom - each);
  const u = sec - spans.nightFrom;
  const frames = (j: number): number =>
    Math.max(0, Math.min(c.frames, (u - room * Math.sqrt(j / n)) * HZ));
  if (n === 0 || u <= 0) return laidOf(c, 0, 0, () => 0);
  const place = (t: number): number => (t <= 0 ? 0 : n * Math.min(1, t / room) ** 2);
  let started = Math.max(0, Math.min(n, Math.ceil(place(u))));
  let done = Math.max(0, Math.min(started, Math.floor(place(u - each))));
  // The two bounds are arithmetic on the same curve as `frames`; where
  // rounding puts one a canvas out, `frames` is the one that is right.
  while (started < n && frames(started) > 0) started++;
  while (done > 0 && frames(done - 1) < c.frames) done--;
  while (done < started && frames(done) >= c.frames) done++;
  return laidOf(c, done, started, frames);
}

/** How many of the season's canvases are in flight at once: a canvas is laid
 *  over the time it takes this many more to arrive behind it. */
const SEASON_IN_FLIGHT = 28;

/**
 * The season at `sec`: canvases arrive on the days they were recorded, the
 * calendar compressed through the one authored easing every day-paced layer
 * of the window shares (`seasonClock`). After the season ends the last few
 * finish at the rate they were recorded at, so none is left part-laid.
 */
export function seasonLaid(c: Crowd, spans: CrowdSpans, sec: number): Laid {
  if (c.season === 0 || sec <= spans.seasonFrom) return laidOf(c, 0, 0, () => 0);
  const k = Math.min(1, (sec - spans.seasonFrom) / (spans.seasonTo - spans.seasonFrom));
  const arrived = arrivedExact(c.cum, seasonClock(k) * (c.span + 1));
  const finishing = Math.max(0, sec - spans.seasonTo) / (c.frames / HZ);
  const frames = (j: number): number => (j >= arrived ? 0
    : c.frames * Math.min(1, (arrived - j) / SEASON_IN_FLIGHT + finishing));
  const started = Math.min(c.season, Math.ceil(arrived));
  let done = Math.max(0, Math.min(started, Math.floor(arrived) - SEASON_IN_FLIGHT));
  while (done < started && frames(done) >= c.frames) done++;
  return laidOf(c, done, started, frames);
}

/** The canvas at a place in a layer's order. */
export function canvasAt(c: Crowd, layer: "night" | "season", at: number): number {
  return layer === "night" ? c.night[at]! : at;
}

export const CROWD_LAYERS = ["night", "season"] as const;
export type CrowdLayer = (typeof CROWD_LAYERS)[number];

export function layerLaid(c: Crowd, layer: CrowdLayer, spans: CrowdSpans, sec: number): Laid {
  return layer === "night" ? nightLaid(c, spans, sec) : seasonLaid(c, spans, sec);
}

/**
 * Every segment of the crowd that is finished between two instants, in the
 * order it was laid: the night's, then the season's. A segment is the span
 * between two stored vertices of one path, and it counts as finished at the
 * instant its path's head reaches its far vertex.
 *
 * This is what lets a rendering keep the crowd on one surface that only ever
 * has segments added to it: the surface at a step of time is the surface at
 * the step before plus exactly these.
 */
export function segmentsBetween(
  c: Crowd, spans: CrowdSpans, secA: number, secB: number,
  each: (stroke: number, segment: number) => void,
): void {
  for (const layer of CROWD_LAYERS) {
    const a = layerLaid(c, layer, spans, secA);
    const b = layerLaid(c, layer, spans, secB);
    for (let j = a.done; j < b.started; j++) {
      const f0 = a.frames(j) / c.frames;
      const f1 = b.frames(j) / c.frames;
      if (!(f1 > f0)) continue;
      const cv = canvasAt(c, layer, j);
      for (let i = c.first[cv]!; i < c.first[cv]! + c.count[cv]!; i++) {
        const first = c.s.first[i]!;
        const n = c.s.count[i]!;
        let total = 0;
        for (let k = 1; k < n; k++) total += c.s.dt[first + k]!;
        const from = f0 * total;
        const to = f1 >= 1 ? Infinity : f1 * total;
        let cum = 0;
        for (let k = 1; k < n; k++) {
          cum += c.s.dt[first + k]!;
          if (cum > from && cum <= to) each(i, k);
        }
      }
    }
  }
}

/**
 * The segment each part-laid path is in the middle of at `sec`, and how far
 * along it the head stands: the wet tips of the crowd.
 */
export function tipsAt(
  c: Crowd, spans: CrowdSpans, sec: number,
  each: (stroke: number, segment: number, part: number) => void,
): void {
  for (const layer of CROWD_LAYERS) {
    const laid = layerLaid(c, layer, spans, sec);
    for (const { at, frames } of laid.live) {
      const cv = canvasAt(c, layer, at);
      const f = frames / c.frames;
      for (let i = c.first[cv]!; i < c.first[cv]! + c.count[cv]!; i++) {
        const first = c.s.first[i]!;
        const n = c.s.count[i]!;
        let total = 0;
        for (let k = 1; k < n; k++) total += c.s.dt[first + k]!;
        const head = f * total;
        let cum = 0;
        for (let k = 1; k < n; k++) {
          const d = c.s.dt[first + k]!;
          if (cum + d > head) {
            if (d > 0 && head > cum) each(i, k, (head - cum) / d);
            break;
          }
          cum += d;
        }
      }
    }
  }
}
