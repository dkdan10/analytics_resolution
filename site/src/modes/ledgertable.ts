/** THE LEDGER's table: the season's shot descriptions, counted beside the court.
 *
 * The court shows the record's own phrase for a shot at the place the shot
 * fell. This is the same vocabulary as a table: each phrase that it takes to
 * cover the bulk of the season (`vocabulary.words_covering_90pct` of them),
 * most filed first, with how many shots it names, its share of the season and
 * how far out those shots were on average, then one line for every other
 * phrase together. It is drawn on the canvas, in the margin beside the court,
 * so the court itself never moves.
 *
 * From one season to the next the figures run from the last season's to this
 * one's as this season's shots arrive, and a row slides to its new rank when
 * the order changes. In 2015-16 the table counts as the record was filed: one
 * shot, one night, then the window's days in order (`ledger_days.json`), and
 * in the close the rest of the season.
 *
 * Every figure is read from `seasons.json` or `ledger_days.json`. A frame is
 * a function of the loop time: nothing here is kept between frames but tables
 * worked out from those two files (`clearLedgerTableCaches`).
 */

import type { LedgerDays, Season } from "../data";
import { contextDisplay, ROOM_TEXT_MIN_PX } from "../display";
import { BONE_RGB, SLUG_FAMILY } from "../palette";
import { COURT } from "../plate";
import {
  WINDOW_BEATS,
  WINDOW_ONE_LEAD_SECONDS,
  windowSecondAtPhase,
} from "../window-score";
import { windowBaseClock } from "./fieldlayer";
import type { Frame } from "./types";

// --- where the table stands ---------------------------------------------------

/** The table's left edge beside the court: the page's own words on the
 *  landing start at this inset (`#intro` in index.html). */
const SIDE_INSET_PX = 24;
/** Clear floor kept between the table and the court's sideline. */
const SIDE_GAP_PX = 18;
/** Where the table starts beside the court. The landing's title block ends
 *  above this in the left margin, and the rendering label of the other routes
 *  well above it, so the same place is free on every route. */
const SIDE_TOP_PX = 366;
/** Clear floor under a row's rule, before the next row's phrase. */
const ROW_GAP_PX = 3;
/** What is left free under the table: the landing's credit line. */
const SIDE_BOTTOM_PX = 36;
/** The narrowest box the table is set in. The record's longest phrase is a
 *  little wider than this at the smallest type; it is then set a few per
 *  cent narrow, which does not show. Below it there is no table. */
const MIN_WIDTH_PX = 225;
/** Above the court on a narrow screen: under the rendering label, and clear
 *  of the court's far edge. */
const STACK_TOP_PX = 64;
const STACK_GAP_PX = 10;
const STACK_INSET_PX = 16;
/** The widest the table is set above the court. */
const STACK_MAX_WIDTH_PX = 400;
/** The narrowest: a phrase and its two figures on one line. */
const STACK_MIN_WIDTH_PX = 300;
/** The fewest rows worth setting: two phrases and the rest. */
const MIN_ROWS = 3;

/** A phrase's distance is printed only where the record placed at least this
 *  share of the shots it names. In the 1990s and 2000s most layups, dunks and
 *  tips were filed at the rim with no place of their own, and the mean of the
 *  few that were placed is not the phrase's distance. Across the thirty
 *  seasons the placed share of a listed phrase is either under a quarter or
 *  over six tenths, so half divides them cleanly. */
const PLACED_SHARE_FOR_DISTANCE = 0.5;

/** How dim a row stands while it has counted nothing yet (2015-16). */
const UNCOUNTED_ALPHA = 0.38;
/** How long the count takes to run on from the window's last day to the whole
 *  season once the close begins, in seconds. */
export const LEDGER_REMAINDER_SECONDS = 6;
/** How long after the previous season's lead the one shot is filed, in
 *  seconds: the court has sunk by then and the word is read alone. */
export const LEDGER_ONE_AFTER_LEAD_SECONDS = 1;

interface Box {
  x: number;
  y: number;
  w: number;
  /** Type size, line height and one row's height, in pixels. */
  px: number;
  line: number;
  row: number;
  /** Rows the box holds, the line for every other phrase among them. */
  rows: number;
  /** Beside the court, a row is two lines and the box has a column key and a
   *  footnote; above it, a row is one line and carries no distance. */
  side: boolean;
  headerLines: number;
}

function tableBox(f: Frame): Box | null {
  const { view, ctx } = f;
  const room = contextDisplay(ctx) === "room";
  const floor = room ? ROOM_TEXT_MIN_PX.aside : ROOM_TEXT_MIN_PX.aside - 2;
  const courtLeft = view.sx(COURT.x0);
  const sideW = courtLeft - SIDE_GAP_PX - SIDE_INSET_PX;
  if (sideW >= MIN_WIDTH_PX) {
    const px = Math.max(floor, Math.min(floor + 3, sideW / 19.5));
    const line = Math.round(px * 1.23);
    const row = line * 2 + ROW_GAP_PX;
    const headerLines = 3;
    // The footnote under the table takes one line of what is free.
    const free = view.height - SIDE_BOTTOM_PX - SIDE_TOP_PX - headerLines * line - 8 - line;
    const rows = Math.floor(free / row);
    if (rows >= MIN_ROWS) {
      return { x: SIDE_INSET_PX, y: SIDE_TOP_PX, w: sideW, px, line, row, rows, side: true,
        headerLines };
    }
  }
  // No margin beside the court: the band above it, if it is tall enough.
  const w = Math.min(view.width - STACK_INSET_PX * 2, STACK_MAX_WIDTH_PX);
  const courtTop = view.sy(COURT.y1);
  if (w < STACK_MIN_WIDTH_PX) return null;
  const px = floor;
  const line = Math.round(px * 1.23);
  const row = line + 4;
  const headerLines = 2;
  const rows = Math.floor((courtTop - STACK_GAP_PX - STACK_TOP_PX - headerLines * line - 6) / row);
  if (rows < MIN_ROWS) return null;
  return { x: (view.width - w) / 2, y: STACK_TOP_PX, w, px, line, row, rows, side: false,
    headerLines };
}

// --- a season as a table --------------------------------------------------------

interface Entry {
  phrase: string;
  n: number;
  share: number;
  /** Mean distance in feet, or null where the record placed too few. */
  dist: number | null;
  /** Whether this is the first season the record files the phrase. */
  born: boolean;
}

interface SeasonTable {
  /** Every phrase of the season, most filed first, ties by name. */
  ranked: Entry[];
  by: Map<string, Entry>;
  /** How many of them cover the bulk of the season. */
  covering: number;
  total: number;
}

/**
 * Every phrase's first season, from `vocabulary.words_list` alone.
 *
 * THE FIRST SEASON OF THE CORPUS IS NOT A BIRTH SEASON. Nothing is new when
 * everything is: the record did not learn "Jump Shot" in its first season
 * here, that is merely the earliest season anyone holds. Only a phrase absent
 * from an earlier season we do hold has a birth to disclose.
 */
let firstFiled: Map<string, string> | null = null;
export function births(seasons: Season[]): Map<string, string> {
  if (firstFiled) return firstFiled;
  const seen = new Map<string, string>();
  const founding = new Set(seasons[0]?.vocabulary.words_list ?? []);
  for (const s of seasons) {
    for (const w of s.vocabulary.words_list) {
      if (!seen.has(w) && !founding.has(w)) seen.set(w, s.season);
    }
  }
  firstFiled = seen;
  return seen;
}

let tables = new WeakMap<Season, SeasonTable>();

function seasonTable(season: Season, seasons: Season[]): SeasonTable {
  let t = tables.get(season);
  if (t) return t;
  const counts = season.classification.DESCRIPTION ?? {};
  const places = season.classification_place?.DESCRIPTION ?? {};
  const born = births(seasons);
  const total = season.attempts;
  const ranked: Entry[] = Object.entries(counts)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([phrase, n]) => {
      const p = places[phrase];
      const placed = p && n > 0 ? p.n_placed / n : 0;
      return {
        phrase,
        n,
        share: total > 0 ? n / total : 0,
        dist: p && p.dist_ft !== undefined && placed >= PLACED_SHARE_FOR_DISTANCE
          ? p.dist_ft : null,
        born: born.get(phrase) === season.season,
      };
    });
  t = {
    ranked,
    by: new Map(ranked.map((e) => [e.phrase, e])),
    covering: season.vocabulary.words_covering_90pct,
    total,
  };
  tables.set(season, t);
  return t;
}

/** The largest share any one phrase reaches in any season: what a full-width
 *  rule stands for. Worked out from the corpus, never written down. */
let widest = 0;
function widestShare(seasons: Season[]): number {
  if (widest > 0) return widest;
  for (const s of seasons) {
    const d = s.classification.DESCRIPTION;
    if (!d || !s.attempts) continue;
    widest = Math.max(widest, Math.max(...Object.values(d)) / s.attempts);
  }
  return widest;
}

// --- the window season's calendar ---------------------------------------------

interface Tally {
  seedDay: number;
  /** Phrases, in the artifact's order. */
  P: number;
  /** The night's own day. */
  seed: Float64Array;
  /** `day[d * P + j]`: phrase j's count on day d, the night's day left out. */
  day: Float64Array;
  /** `cum[d * P + j]`: the same, over the days before d. */
  cum: Float64Array;
  /** One past the season's last day. */
  end: number;
  /** The pile the record declines to place: the night's, and over the days
   *  before each day, the night's left out. */
  pileSeed: number;
  pileDay: Float64Array;
  pileCum: Float64Array;
}

let tallies = new WeakMap<LedgerDays, Tally>();

function tallyOf(days: LedgerDays, seedDay: number): Tally {
  const have = tallies.get(days);
  if (have && have.seedDay === seedDay) return have;
  const P = days.phrases.length;
  const end = days.last_day + 1;
  const seed = new Float64Array(P);
  const day = new Float64Array((end + 1) * P);
  days.days.forEach((d, i) => {
    const row = days.counts[i]!;
    for (let j = 0; j < P; j++) {
      if (d === seedDay) seed[j] = row[j]!;
      else day[d * P + j] = row[j]!;
    }
  });
  const cum = new Float64Array((end + 2) * P);
  for (let d = 0; d <= end; d++) {
    for (let j = 0; j < P; j++) cum[(d + 1) * P + j] = cum[d * P + j]! + day[d * P + j]!;
  }
  let pileSeed = 0;
  const pileDay = new Float64Array(end + 1);
  days.days.forEach((d, i) => {
    if (d === seedDay) pileSeed = days.unplaced[i] ?? 0;
    else pileDay[d] = days.unplaced[i] ?? 0;
  });
  const pileCum = new Float64Array(end + 2);
  for (let d = 0; d <= end; d++) pileCum[d + 1] = pileCum[d]! + pileDay[d]!;
  const t: Tally = { seedDay, P, seed, day, cum, end, pileSeed, pileDay, pileCum };
  tallies.set(days, t);
  return t;
}

function ease(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, m: number): number {
  return a + (b - a) * m;
}

/**
 * Where THE LEDGER stands on the window season's calendar, for the table and
 * for the words on the court alike.
 *
 * `at` is one axis for the whole season: from minus one to zero the night's
 * own day rises, from zero the window's days pass in order on the clock the
 * field beneath folds on, and in the close it runs on through the rest of the
 * season's days to `end`. `one` is how far the one shot has been filed.
 */
export interface LedgerClock {
  second: number;
  at: number;
  one: number;
  /** One past the season's last day on the same axis. */
  end: number;
  /** How far the close's run-on to the whole season has come. */
  rest: number;
  beat: "one" | "night" | "season" | "close";
}

export function ledgerClock(f: Frame, days: LedgerDays): LedgerClock | null {
  const { st, data } = f;
  if (st.act !== 3 || st.year !== days.year) return null;
  const season = data.byYear.get(days.year);
  const base = season ? windowBaseClock(st.phase, season) : null;
  if (!base) return null;
  const second = windowSecondAtPhase(st.phase);
  const [, night, , close] = WINDOW_BEATS;
  const end = days.last_day + 1;
  const one = ease((second - WINDOW_ONE_LEAD_SECONDS - LEDGER_ONE_AFTER_LEAD_SECONDS) / 0.8);
  if (st.phase < night.from) return { second, at: -1, one, end, rest: 0, beat: "one" };
  if (st.phase < night.to) {
    return { second, at: -1 + base.rise, one, end, rest: 0, beat: "night" };
  }
  if (st.phase < close.from) {
    return { second, at: base.dayFrac, one, end, rest: 0, beat: "season" };
  }
  const rest = ease((second - windowSecondAtPhase(close.from)) / LEDGER_REMAINDER_SECONDS);
  return { second, at: lerp(days.window_days, end, rest), one, end, rest, beat: "close" };
}

/** Each phrase's count where the calendar stands, before rounding. */
function countsAt(days: LedgerDays, t: Tally, clock: LedgerClock): Float64Array {
  const { P } = t;
  const out = new Float64Array(P);
  const rise = Math.min(1, Math.max(0, clock.at + 1));
  for (let j = 0; j < P; j++) out[j] = rise * t.seed[j]!;
  if (clock.at > 0) {
    const d0 = Math.min(t.end, Math.floor(clock.at));
    const part = Math.min(1, clock.at - d0);
    for (let j = 0; j < P; j++) out[j]! += t.cum[d0 * P + j]! + part * t.day[d0 * P + j]!;
  }
  // The one shot is filed before its night is: it is one of the night's.
  const j = days.phrases.indexOf(days.one.action);
  if (j >= 0) out[j] = Math.max(out[j]!, clock.one);
  return out;
}

/**
 * How many shots the record has filed with no place by this point of the
 * calendar: the count the caption under the pile states, on the table's own
 * clock, so the two never disagree about how much of the season is in.
 */
export function unplacedAt(days: LedgerDays, seedDay: number, clock: LedgerClock): number {
  const t = tallyOf(days, seedDay);
  let n = Math.min(1, Math.max(0, clock.at + 1)) * t.pileSeed;
  if (clock.at > 0) {
    const d0 = Math.min(t.end, Math.floor(clock.at));
    n += t.pileCum[d0]! + Math.min(1, clock.at - d0) * t.pileDay[d0]!;
  }
  return Math.round(n);
}

/** A calendar day of the window season, as the record writes its dates. */
function dateOf(day0: string, day: number): string {
  const [y, m, d] = day0.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + day)).toISOString().slice(0, 10);
}

/** Drop the tables worked out from the artifacts. Called from the probes'
 *  cold start through `clearLedgerCaches`; it must change no pixel. */
export function clearLedgerTableCaches(): void {
  firstFiled = null;
  tables = new WeakMap();
  tallies = new WeakMap();
  widest = 0;
}

// --- one frame of the table ---------------------------------------------------

interface Row {
  phrase: string;
  /** Which row it stands on, counted from the first; fractional mid-slide. */
  slot: number;
  alpha: number;
  count: number;
  share: number;
  /** Feet; null prints the dash. */
  dist: number | null;
  /** How far the figures line is shown, and the distance within it. */
  figures: number;
  distance: number;
  born: boolean;
}

interface Sheet {
  head: string[];
  rows: Row[];
  /** The line for every other phrase: how many, their count and share. */
  rest: { slot: number; alpha: number; phrases: number; count: number; share: number;
    figures: number };
  /** A line under the table, or none. */
  foot: string | null;
  /** Whether the column key names the distance. */
  distance: number;
}

const DASH_NOTE = "— MOST WERE FILED WITH NO PLACE";

function shownOf(t: SeasonTable, cap: number): Entry[] {
  return t.ranked.slice(0, Math.max(1, Math.min(t.covering, cap)));
}

/** The stretch of a season, as a share of it, over which the table's rows
 *  move to the new order: about a second and a half, early, so two rows cross
 *  briefly and the order is then still for the rest of the season. */
const SLIDE_SPAN = { from: 0.03, to: 0.22 };

/**
 * An ordinary season: its figures `m` of the way from the season before's to
 * its own, its rows `slide` of the way to its own order. With no season
 * before, the table counts up from nothing.
 */
function seasonSheet(
  season: Season,
  now: SeasonTable,
  before: SeasonTable | null,
  m: number,
  slide: number,
  cap: number,
): Sheet {
  // A row leaving the listed ones is gone before the others move, and one
  // joining them comes up after they have.
  const leaving = 1 - ease(slide * 2.5);
  const joining = ease((slide - 0.6) * 2.5);
  const b = shownOf(now, cap);
  const a = before ? shownOf(before, cap) : [];
  const slotB = new Map(b.map((e, i) => [e.phrase, i]));
  const slotA = new Map(a.map((e, i) => [e.phrase, i]));
  const rows: Row[] = [];
  for (const phrase of new Set([...a.map((e) => e.phrase), ...b.map((e) => e.phrase)])) {
    const eb = now.by.get(phrase);
    const ea = before?.by.get(phrase);
    const inA = slotA.has(phrase);
    const inB = slotB.has(phrase);
    // A phrase joining the listed ones rises out of the line for the rest,
    // and one leaving them sinks back into it.
    const from = before ? (inA ? slotA.get(phrase)! : a.length) : slotB.get(phrase)!;
    const to = inB ? slotB.get(phrase)! : b.length;
    const dist = eb ? eb.dist : ea?.dist ?? null;
    rows.push({
      phrase,
      slot: lerp(from, to, slide),
      alpha: before ? (inA && inB ? 1 : inA ? leaving : joining) : Math.min(1, m * 3),
      count: Math.round(lerp(ea?.n ?? 0, eb?.n ?? 0, m)),
      share: before ? lerp(ea?.share ?? 0, eb?.share ?? 0, m) : eb?.share ?? 0,
      dist: ea && eb && ea.dist !== null && eb.dist !== null ? lerp(ea.dist, eb.dist, m) : dist,
      figures: 1,
      distance: 1,
      born: eb?.born ?? false,
    });
  }
  const restOf = (t: SeasonTable, shown: Entry[]) => {
    const n = shown.reduce((s, e) => s + e.n, 0);
    return { phrases: t.ranked.length - shown.length, count: t.total - n,
      share: t.total > 0 ? (t.total - n) / t.total : 0 };
  };
  const rb = restOf(now, b);
  const ra = before ? restOf(before, a) : null;
  const total = Math.round(lerp(before?.total ?? 0, now.total, m));
  const phrases = Math.round(lerp(before?.ranked.length ?? now.ranked.length, now.ranked.length, m));
  return {
    head: [`${season.season} · IN THE RECORD'S WORDS`,
      `${total.toLocaleString()} SHOTS · ${phrases} PHRASES`],
    rows,
    rest: {
      slot: lerp(ra ? a.length : b.length, b.length, slide),
      alpha: (ra ? 1 : Math.min(1, m * 3)) * (rb.phrases > 0 || (ra?.phrases ?? 0) > 0 ? 1 : 0),
      phrases: Math.round(lerp(ra?.phrases ?? rb.phrases, rb.phrases, m)),
      count: Math.round(lerp(ra?.count ?? 0, rb.count, m)),
      share: ra ? lerp(ra.share, rb.share, m) : rb.share,
      figures: 1,
    },
    foot: rows.some((r) => r.dist === null && r.alpha > 0.5) ? DASH_NOTE : null,
    distance: 1,
  };
}

/**
 * The window season, counted as it was filed. Its rows stand in the season's
 * own order from the start, so a row never moves while the first days' counts
 * swing; a row that has counted nothing yet stands dim.
 */
function windowSheet(
  f: Frame,
  season: Season,
  now: SeasonTable,
  before: SeasonTable | null,
  days: LedgerDays,
  clock: LedgerClock,
  cap: number,
): Sheet {
  const b = shownOf(now, cap);
  const tally = tallyOf(days, f.data.slateFile?.day ?? -1);
  const exact = countsAt(days, tally, clock);
  const column = new Map(days.phrases.map((p, j) => [p, j]));
  let total = 0;
  let used = 0;
  const counted = new Map<string, number>();
  for (let j = 0; j < tally.P; j++) {
    const n = Math.round(exact[j]!);
    counted.set(days.phrases[j]!, n);
    total += n;
    if (n > 0) used++;
  }
  // The season before leaves over the lead: its rows slide to this season's
  // order and its figures run down to nothing, which is where the count of
  // the window season starts.
  const lead = ease(clock.second / WINDOW_ONE_LEAD_SECONDS);
  const a = before && lead < 1 ? shownOf(before, cap) : [];
  const slotA = new Map(a.map((e, i) => [e.phrase, i]));
  const slotB = new Map(b.map((e, i) => [e.phrase, i]));
  // The whole season's distances return once the count has run on to it.
  const whole = clock.beat === "close" ? ease((clock.rest - 0.75) * 4) : 0;
  const rows: Row[] = [];
  for (const phrase of new Set([...a.map((e) => e.phrase), ...b.map((e) => e.phrase)])) {
    const eb = now.by.get(phrase);
    const ea = before?.by.get(phrase);
    const inA = slotA.has(phrase);
    const inB = slotB.has(phrase);
    const j = column.get(phrase);
    const live = j === undefined ? 0 : exact[j]!;
    const n = counted.get(phrase) ?? 0;
    const leaving = lead < 1 && ea ? Math.round(ea.n * (1 - lead)) : 0;
    rows.push({
      phrase,
      slot: lerp(inA ? slotA.get(phrase)! : a.length, inB ? slotB.get(phrase)! : b.length, lead),
      alpha: lerp(inA ? 1 : 0, inB ? lerp(UNCOUNTED_ALPHA, 1, Math.min(1, live)) : 0, lead),
      count: lead < 1 ? leaving : n,
      share: lead < 1 ? ea?.share ?? 0 : total > 0 ? n / total : 0,
      dist: lead < 1 ? ea?.dist ?? null : eb?.dist ?? null,
      figures: lead < 1 ? (inA ? 1 - lead : 0) : Math.min(1, live * 2),
      distance: lead < 1 ? 1 : whole,
      born: lead >= 1 && (eb?.born ?? false),
    });
  }
  const shownCount = b.reduce((s, e) => s + (counted.get(e.phrase) ?? 0), 0);
  const restCount = Math.max(0, total - shownCount);
  const restBefore = before ? before.ranked.length - a.length : 0;
  const head = clock.beat === "one"
    ? (clock.one < 0.5
      ? [`${season.season} · COUNTED AS IT WAS FILED`, `${days.window_days} DAYS OF IT, IN ORDER`]
      : [`${dateOf(days.day0, days.one.day)} · ONE SHOT`, ""])
    : clock.beat === "night"
      ? [`${dateOf(days.day0, days.one.day)} · ONE NIGHT`, ""]
      : clock.beat === "season"
        ? [`${dateOf(days.day0, Math.min(days.window_last_day, Math.floor(clock.at)))} · DAY `
            + `${Math.min(days.window_days, Math.floor(clock.at) + 1)} OF ${days.window_days}`, ""]
        : [`${season.season} · ${clock.rest < 1 ? "THE REST OF THE SEASON" : "THE WHOLE SEASON"}`,
          ""];
  if (head[1] === "") {
    head[1] = `${total.toLocaleString()} ${total === 1 ? "SHOT" : "SHOTS"} · `
      + `${used} ${used === 1 ? "PHRASE" : "PHRASES"}`;
  }
  const sample = f.data.samples.get(days.year);
  return {
    head,
    rows,
    rest: {
      slot: lerp(before && lead < 1 ? a.length : b.length, b.length, lead),
      alpha: lead < 1 ? lerp(restBefore > 0 ? 1 : 0, UNCOUNTED_ALPHA, lead)
        : lerp(UNCOUNTED_ALPHA, 1, Math.min(1, restCount)),
      phrases: lead < 1 ? restBefore : now.ranked.length - b.length,
      count: lead < 1
        ? Math.round((before ? before.total - a.reduce((s, e) => s + e.n, 0) : 0) * (1 - lead))
        : restCount,
      share: lead < 1 ? 0 : total > 0 ? restCount / total : 0,
      figures: lead < 1 ? 1 - lead : Math.min(1, restCount),
    },
    // What the court writes out of all this is one shot in so many: the
    // season's sample, whose size and population the sample file states.
    foot: whole > 0.5
      ? (rows.some((r) => r.dist === null && r.alpha > 0.5) ? DASH_NOTE : null)
      : sample && clock.beat !== "one"
        ? `THE COURT WRITES OUT ONE SHOT IN ${Math.round(sample.of_halfcourt_attempts / sample.n)}`
        : null,
    distance: lead < 1 ? 1 - lead : whole,
  };
}

/** The share as the table prints it. */
function shareText(share: number): string {
  return `${(100 * share).toFixed(1)}%`;
}

/**
 * Draw the table for this frame. `lit` names phrases being spoken on the
 * court at this instant, zero to one: the row that names the same phrase
 * stands brighter while its word is up.
 */
export function drawLedgerTable(f: Frame, lit?: Map<string, number>): void {
  const { ctx, st, data, remains } = f;
  if (st.year === null || remains <= 0.01) return;
  const box = tableBox(f);
  if (!box) return;
  const season = data.byYear.get(st.year);
  if (!season) return;
  const index = data.seasons.indexOf(season);
  // The season before in the record, the cut included: the table is one
  // continuous count, whatever the court does at that boundary.
  const prior = index > 0 ? data.seasons[index - 1]! : null;
  const now = seasonTable(season, data.seasons);
  const before = prior ? seasonTable(prior, data.seasons) : null;
  const cap = box.rows - 1;
  const days = data.ledgerDays;
  const clock = days ? ledgerClock(f, days) : null;
  const sheet = days && clock
    ? windowSheet(f, season, now, before, days, clock, cap)
    : seasonSheet(season, now, before, st.arrived,
      ease((st.phase - SLIDE_SPAN.from) / (SLIDE_SPAN.to - SLIDE_SPAN.from)), cap);

  const ink = (a: number): string => `rgba(${BONE_RGB}, ${Math.max(0, Math.min(1, a)) * remains})`;
  ctx.save();
  ctx.font = `${box.px}px ${SLUG_FAMILY}`;
  ctx.letterSpacing = "0px";
  ctx.textBaseline = "middle";
  const ch = ctx.measureText("0").width;
  const { x, w, line } = box;
  const right = x + w;
  // The three figures stand in columns: the widest count, share and distance
  // the record can give each end at the same place in every row.
  const countAt = x + ch * 7;
  const shareAt = countAt + ch * 8;
  const distAt = shareAt + ch * 10;
  const full = widestShare(data.seasons);

  // The heading: what is counted, then how much of it.
  ctx.textAlign = "left";
  ctx.fillStyle = ink(0.86);
  ctx.fillText(sheet.head[0]!, x, box.y + line / 2, w);
  ctx.fillStyle = ink(0.62);
  ctx.fillText(sheet.head[1]!, x, box.y + line * 1.5, w);
  let top = box.y + box.headerLines * line + 8;
  if (box.side) {
    const keyY = box.y + line * 2.5 + 2;
    ctx.textAlign = "right";
    ctx.fillStyle = ink(0.46);
    ctx.fillText("SHOTS", countAt, keyY);
    ctx.fillText("SHARE", shareAt, keyY);
    if (sheet.distance > 0.01) {
      ctx.fillStyle = ink(0.46 * sheet.distance);
      ctx.fillText("AVG DIST", distAt, keyY);
    }
  }
  ctx.fillStyle = ink(0.22);
  ctx.fillRect(x, top - 4, w, 1);
  top += 1;

  const rule = (y: number, share: number, a: number): void => {
    if (a <= 0.01 || share <= 0) return;
    ctx.fillStyle = ink(0.34 * a);
    ctx.fillRect(x, y, Math.max(1, w * Math.min(1, share / full)), 1.5);
  };

  for (const r of sheet.rows) {
    if (r.alpha <= 0.01 || r.slot > box.rows - 0.5) continue;
    const y = top + r.slot * box.row;
    const glow = lit?.get(r.phrase) ?? 0;
    const a = r.alpha;
    const tag = r.born ? "NEW" : "";
    const tagW = tag ? ctx.measureText(tag).width : 0;
    const nameW = ctx.measureText(r.phrase).width;
    ctx.textAlign = "left";
    ctx.fillStyle = ink(a * lerp(0.84, 1, glow));
    if (box.side) {
      // Set exactly as the archive filed it, lower-case `shot` and all.
      ctx.fillText(r.phrase, x, y + line / 2, w);
      const fa = a * r.figures;
      if (fa > 0.01) {
        ctx.textAlign = "right";
        ctx.fillStyle = ink(fa * lerp(0.6, 0.85, glow));
        ctx.fillText(r.count.toLocaleString(), countAt, y + line * 1.5);
        ctx.fillText(shareText(r.share), shareAt, y + line * 1.5);
        if (r.distance > 0.01) {
          ctx.fillStyle = ink(fa * r.distance * lerp(0.6, 0.85, glow));
          ctx.fillText(r.dist === null ? "—" : `${r.dist.toFixed(1)} FT`, distAt, y + line * 1.5);
        }
      }
      if (tag) {
        // On the phrase's line where the phrase leaves room, under it where
        // the figures do.
        ctx.textAlign = "right";
        ctx.fillStyle = ink(a * 0.95);
        if (nameW + ch * 2 + tagW <= w) ctx.fillText(tag, right, y + line / 2);
        else if (distAt + ch * 2 + tagW <= right) ctx.fillText(tag, right, y + line * 1.5);
      }
      rule(y + line * 2 - 1, r.share, a * r.figures * lerp(1, 1.6, glow));
    } else {
      const figuresW = ch * 16;
      ctx.fillText(r.phrase, x, y + line / 2, w - figuresW);
      const fa = a * r.figures;
      if (fa > 0.01) {
        ctx.textAlign = "right";
        ctx.fillStyle = ink(fa * 0.66);
        ctx.fillText(shareText(r.share), right, y + line / 2);
        ctx.fillText(r.count.toLocaleString(), right - ch * 8, y + line / 2);
      }
      rule(y + line + 1, r.share, a * r.figures);
    }
  }

  // Every other phrase, as one line.
  const o = sheet.rest;
  if (o.alpha > 0.01 && o.phrases > 0) {
    const y = top + o.slot * box.row;
    const name = `AND ${o.phrases} OTHER ${o.phrases === 1 ? "PHRASE" : "PHRASES"}`;
    ctx.textAlign = "left";
    ctx.fillStyle = ink(o.alpha * 0.6);
    const fa = o.alpha * o.figures;
    if (box.side) {
      ctx.fillText(name, x, y + line / 2, w);
      if (fa > 0.01) {
        ctx.textAlign = "right";
        ctx.fillStyle = ink(fa * 0.5);
        ctx.fillText(o.count.toLocaleString(), countAt, y + line * 1.5);
        ctx.fillText(shareText(o.share), shareAt, y + line * 1.5);
      }
    } else {
      ctx.fillText(name, x, y + line / 2, w - ch * 16);
      if (fa > 0.01) {
        ctx.textAlign = "right";
        ctx.fillStyle = ink(fa * 0.5);
        ctx.fillText(shareText(o.share), right, y + line / 2);
        ctx.fillText(o.count.toLocaleString(), right - ch * 8, y + line / 2);
      }
    }
    if (box.side && sheet.foot) {
      ctx.textAlign = "left";
      ctx.fillStyle = ink(o.alpha * 0.46);
      ctx.fillText(sheet.foot, x, y + box.row + line / 2 + 2, w);
    }
  }
  ctx.restore();
}
