/** The short guided entry: one quick pass along the loop, a different
 *  rendering for each stretch of it.
 *
 * It does not alter the loop. Each chapter shows a stretch of loop time
 * through the same renderer the full work uses, in one rendering: the first
 * season as it arrives, then every season up to the cameras as a time-lapse,
 * then 2015-16 built up from one possession to a night to the season, each
 * step in the rendering that shows it best, then the seasons since. This
 * module only maps overview time to loop time, a rendering and a crossfade.
 *
 * A chapter either PLAYS a stretch of the loop at a steady rate, or steps
 * through SEASONS: each season is shown as it stands once all its shots are
 * down, and dissolves into the next. Played straight through at that speed a
 * season would empty and refill several times a second.
 *
 * The chapters are in the loop's own order, so the overview reads as the
 * piece played fast, and the picture changes hands where a chapter ends.
 */

import type { ModeId } from "./modes";
import { ACT0_SECONDS, ARRIVAL_TAIL, CODA_SECONDS, WINDOW_YEAR, type Schedule, type Segment } from "./timeline";
import { CROWD_SPANS } from "./window-score";

export const OVERVIEW_INTRO_SECONDS = 5;
export const OVERVIEW_CODA_SECONDS = 6;
export const OVERVIEW_CROSSFADE_SECONDS = 1;

/** One chapter, resolved against a schedule. */
export interface OverviewChapter {
  id: string;
  mode: ModeId;
  /** What the chapter shows, for the title beside the rendering's name. */
  words: string;
  /** How long it lasts, in seconds of the overview. */
  seconds: number;
  /** A stretch of the loop played through, in loop seconds. */
  play?: { from: number; to: number };
  /** Or the seasons stepped through, each as it stands when complete. */
  seasons?: readonly Segment[];
}

/** Where in a season the time-lapse reads it: from just after its last shot
 *  has arrived to just before the next season begins to. */
const STANDS_FROM = ARRIVAL_TAIL + 0.05;
const STANDS_TO = 0.95;
/** How much of a season's turn in the time-lapse the dissolve into it takes. */
const DISSOLVE_SHARE = 0.6;

const resolved = new WeakMap<Schedule, OverviewChapter[]>();

/** The chapters between the intro and the coda, in order. */
export function overviewChapters(schedule: Schedule): readonly OverviewChapter[] {
  const have = resolved.get(schedule);
  if (have) return have;
  const segs = schedule.segments;
  const first = segs[0]!;
  const w = segs.findIndex((s) => s.year === WINDOW_YEAR);
  const out: OverviewChapter[] = [];
  // The first season as it arrives, at the loop's own rate.
  out.push({
    id: "first", mode: "plate", words: "EVERY SHOT, WHERE IT WAS TAKEN", seconds: 8,
    play: { from: first.start, to: first.start + first.duration },
  });
  if (w < 0) {
    out.push({
      id: "seasons", mode: "field", words: "SEASON BY SEASON, BY ZONE", seconds: 24,
      seasons: segs.slice(1),
    });
    resolved.set(schedule, out);
    return out;
  }
  const inWindow = (second: number): number => segs[w]!.start + second;
  out.push(
    // Every season from the second to the one before the cameras.
    {
      id: "before", mode: "field", words: "SEASON BY SEASON, BY ZONE", seconds: 16,
      seasons: segs.slice(1, w),
    },
    // 2015-16, one possession: the rendering that draws who guarded whom.
    {
      id: "one", mode: "measure", words: "ONE POSSESSION, AS THE CAMERAS SAW IT", seconds: 11,
      play: { from: inWindow(2), to: inWindow(13.5) },
    },
    // One night of them, struck into the plate.
    {
      id: "night", mode: "plate", words: "ONE NIGHT OF POSSESSIONS", seconds: 11,
      play: { from: inWindow(CROWD_SPANS.nightFrom), to: inWindow(CROWD_SPANS.nightTo - 1.5) },
    },
    // The season of them, in paint, at three times the loop's rate.
    {
      id: "season", mode: "hand", words: "THE TRACKED SEASON, POSSESSION ON POSSESSION", seconds: 16,
      play: { from: inWindow(CROWD_SPANS.seasonFrom - 2), to: inWindow(CROWD_SPANS.seasonFrom + 46) },
    },
    // The same season as the record words it, with the count beside it.
    {
      id: "words", mode: "ledger", words: "THE SAME SEASON, IN THE RECORD'S WORDS", seconds: 9,
      play: { from: inWindow(CROWD_SPANS.seasonFrom + 23), to: inWindow(CROWD_SPANS.seasonFrom + 47) },
    },
    // And the seasons since, to the last.
    {
      id: "since", mode: "field", words: "THE SEASONS SINCE", seconds: 11,
      seasons: segs.slice(w + 1),
    },
  );
  // A time-lapse with no season to show (a record that ends at 2015-16) has
  // no frame to give and takes no time.
  const shown = out.filter((c) => c.play || (c.seasons?.length ?? 0) > 0);
  resolved.set(schedule, shown);
  return shown;
}

/** The overview's length: the intro, the chapters and the coda. */
export function overviewSeconds(schedule: Schedule): number {
  let total = OVERVIEW_INTRO_SECONDS + OVERVIEW_CODA_SECONDS;
  for (const c of overviewChapters(schedule)) total += c.seconds;
  return total;
}

/** The stretches of loop time a chapter draws, for a probe that wants to
 *  look at the same frames: one for a played chapter, one for each season of
 *  a time-lapse. */
export function overviewRanges(c: OverviewChapter): { from: number; to: number }[] {
  if (c.play) return [c.play];
  return (c.seasons ?? []).map((seg) => ({
    from: seg.start + seg.duration * STANDS_FROM,
    to: seg.start + seg.duration * STANDS_TO,
  }));
}

/** The loop years a chapter needs the shots of, in the order it meets them. */
export function overviewYears(c: OverviewChapter, schedule: Schedule): number[] {
  if (c.seasons) return c.seasons.map((seg) => seg.year);
  const out: number[] = [];
  for (const seg of schedule.segments) {
    if (seg.start < c.play!.to && seg.start + seg.duration > c.play!.from) out.push(seg.year);
  }
  return out;
}

export interface OverviewSample {
  time: number;
  mode: ModeId | null;
}

export interface OverviewFrame {
  current: OverviewSample;
  /** The picture being left, held at its last instant; null when nothing is. */
  previous: OverviewSample | null;
  /** How much of `current` stands: one outside a crossfade. */
  mix: number;
  /** What the chapter shows, without the rendering's name. */
  words: string;
  section: "intro" | "chapter" | "coda";
  /** The chapter's id, or the section's name outside the chapters. */
  chapter: string;
  elapsed: number;
}

function smoothstep(x: number): number {
  const p = Math.min(1, Math.max(0, x));
  return p * p * (3 - 2 * p);
}

export function overviewAt(seconds: number, schedule: Schedule): OverviewFrame {
  const total = overviewSeconds(schedule);
  const elapsed = ((seconds % total) + total) % total;
  const chapters = overviewChapters(schedule);
  if (elapsed < OVERVIEW_INTRO_SECONDS) {
    return {
      current: { time: (elapsed / OVERVIEW_INTRO_SECONDS) * ACT0_SECONDS, mode: chapters[0]!.mode },
      previous: null,
      mix: 1,
      words: "AN OVERVIEW",
      section: "intro",
      chapter: "intro",
      elapsed,
    };
  }

  let local = elapsed - OVERVIEW_INTRO_SECONDS;
  let before: OverviewSample = { time: ACT0_SECONDS, mode: chapters[0]!.mode };
  for (const c of chapters) {
    const ranges = overviewRanges(c);
    if (local < c.seconds && ranges.length > 0) {
      const turn = c.seconds / ranges.length;
      const k = Math.min(ranges.length - 1, Math.floor(local / turn));
      const into = local - k * turn;
      const r = ranges[k]!;
      if (k > 0) before = { time: ranges[k - 1]!.to, mode: c.mode };
      // A chapter that carries straight on from the picture before it, in the
      // same rendering, has nothing to cross from.
      const carriesOn = before.mode === c.mode && Math.abs(before.time - r.from) < 1e-6;
      const fade = c.play ? OVERVIEW_CROSSFADE_SECONDS : Math.min(OVERVIEW_CROSSFADE_SECONDS, turn * DISSOLVE_SHARE);
      return {
        current: { time: r.from + (into / turn) * (r.to - r.from), mode: c.mode },
        previous: carriesOn ? null : before,
        mix: carriesOn ? 1 : smoothstep(into / fade),
        words: c.words,
        section: "chapter",
        chapter: c.id,
        elapsed,
      };
    }
    local -= c.seconds;
    if (ranges.length > 0) before = { time: ranges[ranges.length - 1]!.to, mode: c.mode };
  }

  const last = chapters[chapters.length - 1]!;
  return {
    current: {
      time: schedule.lastEnds + (local / OVERVIEW_CODA_SECONDS) * CODA_SECONDS,
      mode: last.mode,
    },
    previous: before,
    mix: smoothstep(local / OVERVIEW_CROSSFADE_SECONDS),
    words: "THE FULL WORK CONTINUES",
    section: "coda",
    chapter: "coda",
    elapsed,
  };
}
