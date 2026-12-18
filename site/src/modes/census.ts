/** THE CENSUS: the league's own seven zones, counted on the floor.
 *
 * Every shot the record holds is filed by the NBA under one of seven zones
 * (`SHOT_ZONE_BASIC`). Each zone's name is cut into the court at the mean
 * distance and bearing of the shots filed under it, in the league's colour for
 * it, at a size whose area is its share of the season, with that share under
 * the name. The board moves from one season's shares to the next as the next
 * season arrives, so over thirty seasons MID-RANGE shrinks and the threes grow
 * where the viewer is looking.
 *
 * In 2015-16 the season is counted as it was filed: one night, then day by
 * day on the same calendar the field under it folds on, each zone's count
 * running under its name. The close then sets what the cameras recorded
 * against what the shot record kept.
 *
 * Every place is `seasons.json:classification_place`, every size a share,
 * every count the record's. A frame is a function of the loop time alone.
 *
 * The layout helpers in the first half of this file place words clear of one
 * another; THE STACK's NAME operation uses `filing` and `strikeTicks` for the
 * other five taxonomies.
 */

import { factNum, type Place, type Season } from "../data";
import type { DayPoints, WindowFoldClock } from "../field";
import { drawSlug, strike, STRIKE_LETTER_SPACING, struckFigure } from "../inscription";
import { BONE_RGB, INSCRIPTION_FAMILY, ZONE_RGB } from "../palette";
import { COURT } from "../plate";
import {
  CENSUS_FIELD_DIM,
  CENSUS_HEAD_ALPHA,
  CENSUS_SHARE_SCALE,
  CENSUS_SUB_ALPHA,
  CENSUS_TICK_ALPHA,
  CENSUS_TICK_TENTHS,
  CENSUS_TICK_WEIGHT,
  CENSUS_WORD_ALPHA,
  MACHINE_SAW_SCALE,
  MACHINE_SAW_SCOPE_OFFSET_PX,
  STRIKE_FLOOR_TENTHS,
  STRIKE_MAX_TENTHS,
} from "../scalars";
import type { Act } from "../timeline";
import {
  CENSUS_MACHINE_SAW_SPAN,
  CENSUS_REMAINDER_SECONDS,
  MACHINE_SAW_TITLE,
  WINDOW_BEATS,
  WINDOW_ONE_WITHDRAW_SPAN,
  progressInWindowSpan,
  windowSecondAtPhase,
} from "../window-score";
import { ZONE_NAMES } from "../zone";
import { drawSeasonField, windowBaseClock } from "./fieldlayer";
import { actCueLevel, drawActCue } from "./shared";
import { drawOpeningPlay } from "./players";
import type { Frame } from "./types";

/** Where the plate speaks, in court tenths. Above the arc, where no season has
 *  marks, and below the baseline, where the record has none either. */
const HEADER_AT = { x: 0, y: 402 };

/** The boundaries the census names: it has no native boundary event — its
 *  taxonomy turnover happens most seasons, not at the acts. */
const CUED_ACTS: readonly Act[] = [2, 5];


/** Where the share figure is struck beneath its word, as a fraction of the
 *  word's size. One number for the pen and the collision test, so the figure
 *  tested is the figure drawn. */
const FIGURE_DROP = 0.95;

/** One category, ready to be struck. Court tenths throughout — nothing here
 *  depends on the viewport, so the plate files the same way on every screen. */
export interface Filed {
  name: string;
  /** Arrived-scaled count and its share of the season so far. */
  n: number;
  share: number;
  /** The record's own place for it. `dist` is never perturbed. */
  dist: number;
  bearing: number;
  /** Cap height, in court tenths: STRIKE_MAX * sqrt(share), so AREA ∝ share. */
  size: number;
  /** The cap height the word comes to rest at once its filing has arrived,
   *  from the same counts at an arrival of one. What `strikeWords` asks the
   *  slug floor about, so a figure is struck in every frame of a filing or in
   *  none. At rest it is `size` exactly. */
  rest: number;
  /** What the word's letters cover about the point it is struck at, and the
   *  same for the share figure struck beneath it. The collision test's whole
   *  input besides the place. */
  glyphs: Glyphs;
  figureGlyphs: Glyphs;
  /** How far the bearing had to move to find room. Zero for most. */
  moved: number;
  /** In the named set AND large enough to strike. Everything else is a tick. */
  named: boolean;
  /** Set when the plate could find no clear bearing at this radius. */
  homeless: boolean;
  /** The record placed it, but not anywhere this halfcourt reaches. Measured,
   *  and true of the three backcourt categories in every season. */
  beyond: boolean;
  /** The league's own zone index, when this filing IS the zone taxonomy. */
  zone: number;
}

/** What a struck line's letters cover, in court tenths, about the point it is
 *  struck at: back and forward along the line it reads along, up (away from
 *  the hoop, the way its letters stand) and down. */
export interface Glyphs {
  back: number;
  fore: number;
  up: number;
  down: number;
}

/**
 * A string's struck letters in COURT TENTHS at a given size.
 *
 * Measured once per string at a fixed nominal size through a ruler of its own,
 * never through the live view. That is the invariant THE LEDGER keeps, and it
 * holds here for the same reason: if any of this geometry needed
 * `view.scale`, the layout would differ between screens and the plate would file
 * the same season two ways.
 *
 * The letters themselves and not a proportion of the size: the collision test
 * is only as true as the rectangle it is given, and an allowance kept around a
 * word, once the word is turned, collides at its corners where no letter is.
 */
const NOMINAL_PX = 100;
const measured = new Map<string, Glyphs>();
let ruler: CanvasRenderingContext2D | null = null;

/** The ruler, set the way `strike` sets its pen: the same face, letter-spacing
 *  and baseline, or the collision boxes would be measuring a different string
 *  from the one drawn. */
function struckRuler(align: CanvasTextAlign): CanvasRenderingContext2D {
  ruler ??= document.createElement("canvas").getContext("2d")!;
  ruler.font = `${NOMINAL_PX}px ${INSCRIPTION_FAMILY}`;
  ruler.letterSpacing = `${NOMINAL_PX * STRIKE_LETTER_SPACING}px`;
  ruler.textAlign = align;
  ruler.textBaseline = "middle";
  return ruler;
}

function scaled(g: Glyphs, k: number): Glyphs {
  return { back: g.back * k, fore: g.fore * k, up: g.up * k, down: g.down * k };
}

function glyphsOf(text: string, sizeTenths: number): Glyphs {
  let per = measured.get(text);
  if (per === undefined) {
    const m = struckRuler("center").measureText(text);
    per = {
      back: m.actualBoundingBoxLeft / NOMINAL_PX,
      fore: m.actualBoundingBoxRight / NOMINAL_PX,
      up: m.actualBoundingBoxAscent / NOMINAL_PX,
      down: m.actualBoundingBoxDescent / NOMINAL_PX,
    };
    measured.set(text, per);
  }
  return scaled(per, sizeTenths);
}





/** Drop the rulers' maps. Registered in probe/shared.ts:cold() — an
 *  unregistered cache does not produce a false IMPURE, it produces a false
 *  PURE, because every history then shares the same stale map. */
export function clearCensusCaches(): void {
  measured.clear();
  settled.clear();
  tallies = new WeakMap();
}

/**
 * The season's categories under one taxonomy, placed and sized.
 *
 * Counts are arrived-scaled, so words swell and settle as the season fills and
 * the census is the record deciding what a shot is AT THE MOMENT IT DECIDES IT
 * rather than a summary after the fact. A category whose arrived count has not
 * reached one yet is not there at all.
 */
export function filing(
  season: Season,
  taxonomy: string,
  arrived: number,
  /** The league's seven regions in the league's own order, from the season's
   *  own sample artifact — the same order `palette.ts` declares its hues in.
   *  Read rather than written here: the region names are the record's. */
  zoneNames: readonly string[],
  /** How many of this taxonomy's categories cover the bulk of the season —
   *  `vocabulary.covering_90pct`, the measurement THE LEDGER's label budget
   *  also reads. */
  named: number,
): Filed[] {
  const a = Math.min(1, Math.max(0, arrived));
  const counts = season.classification[taxonomy] ?? {};
  const places = season.classification_place?.[taxonomy] ?? {};
  // ONE population: the shots the record both named AND placed. Until
  // 2026-08-09 a word was SIZED from `classification` — the whole population,
  // the pin's pile included — and PLACED from `classification_place`, whose
  // mean excludes the pile. So in the dunk-convention seasons a DUNK SHOT
  // word sized by the season's whole dunk population claimed a mean position
  // computed from the few dunks the record actually placed. Both halves now
  // read the placed population: area ∝ share stays literally true of the
  // shots the word claims, and the refused rest is the pin's — drawn once,
  // named by the caption, receipted by PLACEMENT.
  let placedTotal = 0;
  for (const name of Object.keys(counts)) placedTotal += places[name]?.n_placed ?? 0;
  const classified = Math.round(placedTotal * a);
  // The same count with the whole filing arrived, where every word comes to
  // rest. Written as the arrival-one case of the line above, so a settled
  // frame's `size` and `rest` are one number.
  const settled = Math.round(placedTotal);
  const out: Filed[] = [];
  for (const name of Object.keys(counts)) {
    const p: Place | undefined = places[name];
    // A category the record named and placed none of has nowhere to be struck.
    // That is a fact about the record, not a gap: it is the blind era's rim.
    if (!p || p.dist_ft === undefined || p.bearing_rad === undefined) continue;
    const n = Math.round(p.n_placed * a);
    if (n < 1) continue;
    const share = classified ? n / classified : 0;
    const size = STRIKE_MAX_TENTHS * Math.sqrt(share);
    const restShare = settled ? Math.round(p.n_placed) / settled : 0;
    const dist = p.dist_ft * 10;
    const figure = size * CENSUS_SHARE_SCALE;
    out.push({
      name: name.toUpperCase(),
      n,
      share,
      dist,
      bearing: p.bearing_rad,
      size,
      rest: STRIKE_MAX_TENTHS * Math.sqrt(restShare),
      // The word is struck STRAIGHT, tangent to the hoop at its centre, so what
      // it covers is a rectangle and not an arc at its own radius: a long word
      // close to the hoop reaches far outside any radius band of its own.
      glyphs: glyphsOf(name.toUpperCase(), size),
      figureGlyphs: glyphsOf(struckFigure(share), figure),
      moved: 0,
      // Filled in below, once the whole taxonomy is ranked.
      named: false,
      homeless: false,
      beyond: dist * Math.abs(Math.cos(p.bearing_rad)) > COURT.x1
        || dist * Math.sin(p.bearing_rad) > COURT.y1
        || dist * Math.sin(p.bearing_rad) < COURT.y0,
      // -1 unless this filing IS the zone taxonomy, in which case the word may
      // take the league's own hue for its own region.
      zone: taxonomy === "ZONE" ? zoneNames.indexOf(name) : -1,
    });
  }
  // Largest first: the biggest share gets the place the record gave it, and
  // everything else defers to it. Ties by name so the order is total and the
  // layout is a pure function of the season.
  out.sort((x, y) => y.share - x.share || (x.name < y.name ? -1 : 1));

  // WHICH CATEGORIES ARE NAMED, and it is two measurements rather than one.
  // `covering_90pct` is the same measured driver THE LEDGER's label budget is;
  // STRIKE_FLOOR_TENTHS is the point below which a word would be whispered
  // instead of struck. A category failing either is a tick and a count.
  for (let i = 0; i < out.length; i++) {
    out[i]!.named = i < named && out[i]!.size >= STRIKE_FLOOR_TENTHS && !out[i]!.beyond;
  }
  return out;
}













/** Every category leaves a mark whether or not it is named. The tick count IS
 *  the taxonomy's size, which is the growth made visible without a digit. */
export function strikeTicks(f: Frame, words: Filed[], alpha: number): void {
  const { ctx, view } = f;
  if (alpha <= 0.01) return;
  const arm = view.s(CENSUS_TICK_TENTHS);
  ctx.save();
  ctx.strokeStyle = `rgba(${BONE_RGB}, ${alpha * CENSUS_TICK_ALPHA})`;
  ctx.lineWidth = Math.max(1, view.scale * CENSUS_TICK_WEIGHT);
  ctx.beginPath();
  for (const w of words) {
    // The tick sits at the record's own place, NOT at the bearing collision may
    // have moved the word to. The word can be nudged; the measurement cannot.
    const x = view.sx(w.dist * Math.cos(w.bearing - w.moved));
    const y = view.sy(w.dist * Math.sin(w.bearing - w.moved));
    ctx.moveTo(x - arm, y);
    ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm);
    ctx.lineTo(x, y + arm);
  }
  ctx.stroke();
  ctx.restore();
}

/** One zone's standing at one instant: where its name is cut, how large, and
 *  what it counts. Two of these blend, which a laid-out word cannot. */
interface Standing {
  name: string;
  zone: number;
  share: number;
  n: number;
  dist: number;
  bearing: number;
  /** The bearing the record gives, before any move for room: where the tick stands. */
  home: number;
  size: number;
  /** 0..1: how far the name is cut. A zone with no room, or beyond the floor,
   *  keeps its tick and loses its name. */
  shown: number;
}

type Board = Map<number, Standing>;

function ease(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

function lerp(a: number, b: number, m: number): number {
  return a + (b - a) * m;
}

/**
 * The league's seven zones for one season, from a count per zone.
 *
 * A zone's size is its share of every shot counted, the unplaced ones
 * included, so MID-RANGE reads the same figure here as the plate's numeral.
 * Its place is the mean distance and bearing of the shots the record placed.
 */
function boardFrom(season: Season, counts: ArrayLike<number>, total: number): Board {
  const places = season.classification_place?.ZONE ?? {};
  const board: Board = new Map();
  ZONE_NAMES.forEach((name, zone) => {
    const p: Place | undefined = places[name];
    if (!p || p.dist_ft === undefined || p.bearing_rad === undefined) return;
    const n = counts[zone] ?? 0;
    const share = total > 0 ? n / total : 0;
    const size = STRIKE_MAX_TENTHS * Math.sqrt(share);
    const dist = p.dist_ft * 10;
    const x = dist * Math.cos(p.bearing_rad);
    const y = dist * Math.sin(p.bearing_rad);
    // A zone whose shots average out beyond this half court has no place on it.
    if (Math.abs(x) > COURT.x1 || y > COURT.y1 || y < COURT.y0) return;
    board.set(zone, {
      name: name.toUpperCase(), zone, share, n, dist,
      bearing: p.bearing_rad, home: p.bearing_rad, size,
      shown: size >= STRIKE_FLOOR_TENTHS ? 1 : 0,
    });
  });
  return board;
}

/** A season's settled board. A pure function of the season, kept per season
 *  object so the layout is worked out once. */
const settled = new Map<Season, Board>();

function settledBoard(season: Season): Board {
  let b = settled.get(season);
  if (!b) {
    const counts = ZONE_NAMES.map((name) => season.classification.ZONE?.[name] ?? 0);
    b = boardFrom(season, counts, season.attempts);
    settled.set(season, b);
  }
  return b;
}

/** Two boards, `m` of the way from the first to the second. A zone only one
 *  of them holds fades in or out at the place the one that holds it gives. */
function blend(a: Board, b: Board, m: number): Board {
  const out: Board = new Map();
  for (const zone of new Set([...a.keys(), ...b.keys()])) {
    const p = a.get(zone);
    const q = b.get(zone);
    if (p && q) {
      out.set(zone, {
        name: q.name, zone,
        share: lerp(p.share, q.share, m), n: Math.round(lerp(p.n, q.n, m)),
        dist: lerp(p.dist, q.dist, m), bearing: lerp(p.bearing, q.bearing, m),
        home: lerp(p.home, q.home, m), size: lerp(p.size, q.size, m),
        shown: lerp(p.shown, q.shown, m),
      });
    } else if (q) {
      out.set(zone, { ...q, shown: q.shown * m });
    } else if (p) {
      out.set(zone, { ...p, shown: p.shown * (1 - m) });
    }
  }
  return out;
}

/** Past this cosine of its bearing a zone lies along a sideline. */
const SIDELINE_COS = 0.8;
/** How far a name's face is lifted from the league's colour toward bone, so
 *  the darker hues can be read on the dark floor. */
const FACE_LIFT = 0.3;
const faces: string[] = ZONE_RGB.map((rgb) => {
  const from = rgb.split(",").map(Number);
  const to = BONE_RGB.split(",").map(Number);
  return from.map((c, i) => Math.round(c + (to[i]! - c) * FACE_LIFT)).join(", ");
});
function faceOf(zone: number): string {
  return faces[zone] ?? BONE_RGB;
}

/** The smallest a zone's figure is set, in pixels, so the number under a
 *  small name can still be read. */
const FIGURE_MIN_PX = 13;

/**
 * Cut a board into the floor: a tick where each zone's shots fall, its name in
 * the league's own colour for it, and one figure under the name.
 */
function strikeBoard(
  f: Frame,
  board: Board,
  alpha: number,
  figureOf: (s: Standing) => string,
): void {
  const { ctx, view } = f;
  if (alpha <= 0.01) return;
  const arm = view.s(CENSUS_TICK_TENTHS);
  ctx.save();
  ctx.strokeStyle = `rgba(${BONE_RGB}, ${alpha * CENSUS_TICK_ALPHA})`;
  ctx.lineWidth = Math.max(1, view.scale * CENSUS_TICK_WEIGHT);
  ctx.beginPath();
  for (const s of board.values()) {
    const x = view.sx(s.dist * Math.cos(s.home));
    const y = view.sy(s.dist * Math.sin(s.home));
    ctx.moveTo(x - arm, y);
    ctx.lineTo(x + arm, y);
    ctx.moveTo(x, y - arm);
    ctx.lineTo(x, y + arm);
  }
  ctx.stroke();
  ctx.restore();
  for (const s of board.values()) {
    const a = alpha * s.shown;
    const px = view.s(s.size);
    if (a <= 0.01 || px < 1) continue;
    const x = view.sx(s.dist * Math.cos(s.bearing));
    const y = view.sy(s.dist * Math.sin(s.bearing));
    // A name along a sideline is set along it; every other name is set level,
    // whatever the mean bearing of its shots, so it reads as a label.
    const rotation = Math.abs(Math.cos(s.bearing)) > SIDELINE_COS
      ? Math.PI / 2 - s.bearing
      : 0;
    strike(ctx, s.name, x, y, px, a * CENSUS_WORD_ALPHA, rotation, faceOf(s.zone));
    const sub = Math.max(FIGURE_MIN_PX, px * CENSUS_SHARE_SCALE);
    const drop = Math.max(px * FIGURE_DROP, px * 0.55 + sub * 0.8);
    strike(ctx, figureOf(s), x - Math.sin(rotation) * drop, y + Math.cos(rotation) * drop,
           sub, a * CENSUS_WORD_ALPHA * 0.85, rotation);
  }
}

const shareFigure = (s: Standing): string => `${struckFigure(s.share)}%`;
const countFigure = (s: Standing): string => Math.round(s.n).toLocaleString();

function strikeHeading(f: Frame, lines: string[], alpha: number): void {
  drawSlug(f.ctx, f.view, lines, HEADER_AT, f.remains * CENSUS_HEAD_ALPHA * alpha);
}

/** What the board is, in one line under the heading. It stands down while an
 *  act's title is up, which takes the same band. */
function strikeKey(f: Frame, alpha: number): void {
  const title = Math.max(0, ...CUED_ACTS.map((act) => actCueLevel(f, act)));
  drawSlug(f.ctx, f.view, ["EACH ZONE NAMED WHERE ITS SHOTS FELL · SIZED BY ITS SHARE"],
    HEADER_AT, f.remains * CENSUS_SUB_ALPHA * alpha * (1 - title), "aside", KEY_DROP_PX);
}

/** How far under the heading the key line stands, in pixels. */
const KEY_DROP_PX = 62;

/** The field under the board: the league's colours, dimmed so the names lead. */
function censusField(f: Frame, window: boolean): void {
  drawSeasonField(f, {
    coloured: true, dim: f.remains * CENSUS_FIELD_DIM, reveal: true, prewarm: true,
    ...(window ? { entry: WINDOW_ONE_WITHDRAW_SPAN, entryEven: true } : {}),
  });
}

/**
 * An ordinary season: the board moves from last season's shares to this one's
 * as this season's shots arrive, so across the thirty seasons MID-RANGE shrinks
 * and the threes grow in front of the viewer. The count restarts each season
 * because it counts this season's shots.
 */
function drawCensusSeason(f: Frame, season: Season): void {
  const { st, data, remains } = f;
  const now = settledBoard(season);
  const before = st.prev !== null ? data.byYear.get(st.prev) : undefined;
  const board = before ? blend(settledBoard(before), now, st.arrived) : now;
  strikeBoard(f, board, remains * (before ? 1 : st.arrived), shareFigure);
  const counted = Math.round(season.attempts * st.arrived);
  strikeHeading(f, [`${season.season}  ·  ${counted.toLocaleString()} SHOTS COUNTED`,
    `BY THE NBA'S OWN ${ZONE_NAMES.length} ZONES`], 1);
  strikeKey(f, 1);
  censusField(f, false);
}

/** The window season's calendar as a count per zone: what the board reads
 *  while the season is counted day by day. */
interface Tally {
  /** The night's own day. */
  seed: Float64Array;
  /** `cum[d * Z + z]`: zone z's count over the window's days before d, the
   *  night's day left out. */
  cum: Float64Array;
  /** `day[d * Z + z]`: zone z's count on day d. */
  day: Float64Array;
}

const Z = ZONE_NAMES.length;
let tallies = new WeakMap<DayPoints, Tally>();

function tallyOf(dayPts: DayPoints, seedDay: number, windowLast: number): Tally {
  let t = tallies.get(dayPts);
  if (t) return t;
  const seed = new Float64Array(Z);
  const day = new Float64Array((windowLast + 2) * Z);
  for (let i = 0; i < dayPts.n; i++) {
    const d = dayPts.day[i]!;
    const z = dayPts.zone[i]!;
    if (d > windowLast || z >= Z) continue;
    if (d === seedDay) seed[z]! += dayPts.count[i]!;
    else day[d * Z + z]! += dayPts.count[i]!;
  }
  const cum = new Float64Array((windowLast + 3) * Z);
  for (let d = 0; d <= windowLast + 1; d++) {
    for (let z = 0; z < Z; z++) cum[(d + 1) * Z + z] = cum[d * Z + z]! + day[d * Z + z]!;
  }
  t = { seed, cum, day };
  tallies.set(dayPts, t);
  return t;
}

/** The count per zone where the calendar stands: the night's day rising, then
 *  the window's days in order, a day's shots landing during its own passage.
 *  The same reading the field's fold takes, so the count and the marks agree. */
function countsAt(t: Tally, clock: WindowFoldClock, windowLast: number): Float64Array {
  const out = new Float64Array(Z);
  if (clock.dayFrac <= 0) {
    for (let z = 0; z < Z; z++) out[z] = clock.rise * t.seed[z]!;
    return out;
  }
  const d0 = Math.min(windowLast + 1, Math.floor(clock.dayFrac));
  const part = clock.dayFrac - d0;
  for (let z = 0; z < Z; z++) {
    out[z] = t.seed[z]! + t.cum[d0 * Z + z]! + part * t.day[d0 * Z + z]!;
  }
  return out;
}

function sum(a: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i]!;
  return s;
}

/** A calendar day of the window season, as the record writes its dates. */
function dateOf(day0: string, day: number): string {
  const [y, m, d] = day0.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + day)).toISOString().slice(0, 10);
}

/** A board from a running count, standing where the season's settled board
 *  stands: only sizes and figures move, so a name never jumps for room while
 *  the first days' shares swing. */
function runningBoard(season: Season, counts: ArrayLike<number>): Board {
  const total = sum(counts);
  const rest = settledBoard(season);
  const out: Board = new Map();
  for (const [zone, s] of rest) {
    const n = counts[zone] ?? 0;
    const share = total > 0 ? n / total : 0;
    out.set(zone, { ...s, n, share, size: STRIKE_MAX_TENTHS * Math.sqrt(share) });
  }
  return out;
}

/** How long the board takes to hand over to the card, and the card back. */
const CARD_TURN_SECONDS = 3;

/**
 * The window season, counted as it was filed.
 *
 * The season before leaves across the first beat with its board. The night's
 * shots are then counted, then the window's days in calendar order on the
 * clock the field folds on, each zone's count ticking under its name. When
 * the close begins the count runs on to the whole season, and the card says
 * what the cameras saw against what the record kept. The season's settled
 * board returns under the card's last seconds, so the next season moves off
 * from it.
 */
/** The share of the opening beat one heading takes to leave, and the next to
 *  arrive after it. */
const HEADING_TURN = 0.12;

function drawCensusWindow(f: Frame, season: Season, dayPts: DayPoints): void {
  const { st, data, remains } = f;
  const meta = season.points_by_day!;
  const windowLast = meta.window_last_day;
  const seedDay = data.slateFile?.day ?? -1;
  const clock = windowBaseClock(st.phase, season)!;
  const second = windowSecondAtPhase(st.phase);
  const night = WINDOW_BEATS[1];
  const cardAt = windowSecondAtPhase(CENSUS_MACHINE_SAW_SPAN.from);
  const closeAt = cardAt - CENSUS_REMAINDER_SECONDS;
  const end = windowSecondAtPhase(CENSUS_MACHINE_SAW_SPAN.to);

  if (st.phase < night.from) {
    // The season before, leaving with its field.
    const before = st.prev !== null ? data.byYear.get(st.prev) : undefined;
    const through = progressInWindowSpan(st.phase, WINDOW_ONE_WITHDRAW_SPAN);
    const left = ease(through);
    // One heading at a time: the season before gives its line up early in the
    // beat and this season's comes in after it, so the two never share it.
    const headOut = ease(through / HEADING_TURN);
    const headIn = ease((through - HEADING_TURN) / HEADING_TURN);
    if (before) {
      strikeBoard(f, settledBoard(before), remains * (1 - left), shareFigure);
      strikeHeading(f, [`${before.season}  ·  ${before.attempts.toLocaleString()} SHOTS COUNTED`,
        `BY THE NBA'S OWN ${Z} ZONES`], 1 - headOut);
    }
    strikeHeading(f, [`${season.season}  ·  COUNTED DAY BY DAY`,
      `${meta.window_days} DAYS, AS THE RECORD FILED THEM`], headIn);
    censusField(f, true);
    return;
  }

  const tally = tallyOf(dayPts, seedDay, windowLast);
  const whole = ZONE_NAMES.map((name) => season.classification.ZONE?.[name] ?? 0);
  if (second < cardAt) {
    let counts: ArrayLike<number>;
    let heading: string[];
    if (second < closeAt) {
      counts = countsAt(tally, clock, windowLast);
      const counted = Math.round(sum(counts)).toLocaleString();
      heading = clock.dayFrac <= 0
        ? [`${dateOf(meta.day0, Math.max(0, seedDay))}  ·  ONE NIGHT`, `${counted} SHOTS COUNTED`]
        : [`${dateOf(meta.day0, Math.min(windowLast, Math.floor(clock.dayFrac)))}  ·  DAY `
            + `${Math.min(meta.window_days, Math.floor(clock.dayFrac) + 1)} OF ${meta.window_days}`,
          `${counted} SHOTS COUNTED`];
    } else {
      // The count runs on from the window's last day to the whole season.
      const u = ease((second - closeAt) / CENSUS_REMAINDER_SECONDS);
      const last = countsAt(tally, { rise: 1, dayFrac: meta.window_days, flood: false }, windowLast);
      counts = whole.map((n, z) => lerp(last[z]!, n, u));
      heading = [`${season.season}  ·  THE WHOLE SEASON`,
        `${Math.round(sum(counts)).toLocaleString()} SHOTS COUNTED`];
    }
    const rising = ease((second - windowSecondAtPhase(night.from)) / CARD_TURN_SECONDS);
    strikeBoard(f, runningBoard(season, counts), remains * rising, countFigure);
    strikeHeading(f, heading, rising);
    strikeKey(f, rising);
    censusField(f, true);
    return;
  }

  // The card: what the cameras saw, against what the record kept.
  const into = second - cardAt;
  const out = ease((second - (end - CARD_TURN_SECONDS)) / CARD_TURN_SECONDS);
  const board = remains * Math.max(1 - ease(into / CARD_TURN_SECONDS), out);
  strikeBoard(f, settledBoard(season), board, board === remains * out ? shareFigure : countFigure);
  strikeHeading(f, [`${season.season}  ·  ${season.attempts.toLocaleString()} SHOTS COUNTED`,
    `BY THE NBA'S OWN ${Z} ZONES`], out);
  strikeMachineSaw(f, into, 1 - out);
  censusField(f, true);
}

/** When each line of the card arrives, in seconds from the card's start, and
 *  how long it takes. The big figure leads; the record's one position answers
 *  it last. */
const CARD = {
  figure: { at: 0, over: 7 },
  first: { at: 6, over: 4 },
  second: { at: 9, over: 4 },
  kept: { at: 13, over: 2 },
  scope: { at: 15, over: 2 },
} as const;

function strikeMachineSaw(f: Frame, into: number, alpha: number): void {
  const { ctx, view, data, remains } = f;
  const w = data.window;
  if (!w || alpha <= 0.01) return;
  const inv = w.inventory;
  const up = (step: { at: number; over: number }): number => ease((into - step.at) / step.over);
  const grown = (n: number, k: number): string => Math.round(n * k).toLocaleString();
  const positions = factNum(data.facts, "schema.positions_per_shot");
  const figure = view.s(STRIKE_MAX_TENTHS * MACHINE_SAW_SCALE);
  const a = remains * alpha;
  const k0 = up(CARD.figure);
  strike(ctx, grown(inv.body_positions, k0), view.sx(0), view.sy(230), figure,
         a * CENSUS_WORD_ALPHA * Math.min(1, k0 * 4));
  drawSlug(ctx, view, [MACHINE_SAW_TITLE], { x: 0, y: 230 },
           a * Math.min(1, k0 * 4), "aside", figure * 0.75);
  const k1 = up(CARD.first);
  drawSlug(ctx, view, [
    `${grown(inv.moments, k1)} MOMENTS · ${grown(inv.miles_run, k1)} MILES · `
      + `${grown(inv.touches, k1)} TOUCHES`,
  ], { x: 0, y: 130 }, a * Math.min(1, k1 * 3));
  const k2 = up(CARD.second);
  drawSlug(ctx, view, [
    "",
    `${grown(inv.passes, k2)} PASSES · ${grown(inv.drives, k2)} DRIVES · `
      + `${grown(inv.hours_tracked, k2)} HOURS`,
  ], { x: 0, y: 130 }, a * Math.min(1, k2 * 3));
  drawSlug(ctx, view, [
    "THE RECORD KEPT",
    `${positions} POSITION PER SHOT`,
  ], { x: 0, y: 60 }, a * up(CARD.kept), "voice");
  drawSlug(ctx, view, [
    `${w.corpus.games_parsed} OF ${factNum(data.facts, "season.games_full").toLocaleString()} GAMES`,
  ], { x: 0, y: 60 }, a * up(CARD.scope), "aside", MACHINE_SAW_SCOPE_OFFSET_PX);
}

export interface CensusStop {
  taxonomy: string | null;
  title: string;
  from: number;
  to: number;
}

/** The window season's stops in this rendering, for the rail: the three
 *  shared beats the count runs through, then the card. */
export function censusStops(): CensusStop[] {
  const [one, night, season] = WINDOW_BEATS;
  return [
    { taxonomy: "ZONE", title: "the season before leaves", from: one.from, to: one.to },
    { taxonomy: "ZONE", title: "one night, counted", from: night.from, to: night.to },
    { taxonomy: "ZONE", title: "day by day", from: season.from, to: CENSUS_MACHINE_SAW_SPAN.from },
    { taxonomy: null, title: MACHINE_SAW_TITLE,
      from: CENSUS_MACHINE_SAW_SPAN.from, to: CENSUS_MACHINE_SAW_SPAN.to },
  ];
}

export function drawCensusHand(f: Frame): void {
  const { st, data } = f;
  const season = data.byYear.get(st.year!)!;
  // The calendar is asked for on the window season's own frames; until it is
  // here the season is drawn as any other, and the count joins when it lands.
  const dayPts = st.act === 3 && data.window !== null && season.points_by_day
    ? data.pointsByDay(st.year!)
    : null;
  if (dayPts) drawCensusWindow(f, season, dayPts);
  else drawCensusSeason(f, season);
  drawOpeningPlay(f, 300);
  for (const act of CUED_ACTS) drawActCue(f, act);
}
