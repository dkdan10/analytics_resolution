/** THE MEASURE — one published statistic, made in public, then orphaned.
 *
 * The other four hands draw what the record holds. This one draws what the
 * record was ONCE ABLE to produce, and then cannot.
 *
 * The NBA publishes closest-defender distance in a handful of categories —
 * Very Tight, Tight, Open, Wide Open — and still does. It is not observed; it
 * is manufactured, out of optical geometry, by choosing an instant and cutting
 * a continuous quantity into boxes. For the span of the window that geometry
 * was public, so for that span the manufacture can be watched. After the
 * corpus's last archive, only the output has been published. Every count and
 * every date below comes from window.json and facts.json.
 *
 * So this hand spans the whole timeline, because its subject is a statistic's
 * three states and only one of them is in the window:
 *
 *   Acts 0-I   no such measure exists. The record does not say who was near.
 *   Act II     the league begins publishing it; nobody outside can make it.
 *              The category names cut into the floor, with no figures.
 *   Act III    it is made, out of every game in the corpus, in four beats.
 *   Acts IV-V  the figures hold above empty calipers for the rest of the loop.
 *              The number outlives its evidence.
 *
 * Everything is a pure function of the scrub float, like every other hand:
 * beats are phase windows, the flood is a slice of a fixed-order array, and
 * nothing is held between frames.
 *
 * No figure is written here. Every number resolves to a key in window.json.
 */

import {
  factExternal,
  factNum,
  type Measures,
  type Strokes,
  type WindowFile,
} from "../data";
import { contextDisplay, setContextDisplay } from "../display";
import { drawSlug, slugBox } from "../inscription";
import { CUT_BEAT_SECONDS } from "../render";
import { BONE_RGB, INSCRIPTION_FAMILY } from "../palette";
import { prefixSurface } from "../prefix";
import { FREE_THROW_R, type View } from "../plate";
import {
  CALIPER_SERIF,
  FLOOD_ALPHA_BASE,
  FLOOD_ALPHA_FRESH,
  NAMES_ONLY_ALPHA,
  SLUG_MIN_PX,
} from "../scalars";
import { CUT_YEAR } from "../timeline";
import { FREE_THROW_Y, THREE_R } from "../zone";
import {
  MEASURE_CLOSE_TERMINAL_FROM,
  MEASURE_CLOSE_TERMINAL_TO,
  MEASURE_WINDOW_TERMINAL_SPAN,
  WINDOW_BEATS,
  WINDOW_DURATION_SECONDS,
  WINDOW_SEASON_CREST,
} from "../window-score";
import { drawSeasonField } from "./fieldlayer";
import {
  clipToCourt, drawScene, sceneProgramme, scenesAt, spell, type ScenePlay, type SceneSlot,
} from "./players";
import { arrivedThrough, cumulativeByDay, drawActCue, seasonClock } from "./shared";
import type { Frame } from "./types";

/** The four beats of Act III. Defined in timeline.ts, because the rail lists
 *  them too and both must agree on where each begins. */
const BEAT = Object.fromEntries(
  WINDOW_BEATS.map((b) => [b.id, [b.from, b.to] as const]),
) as Record<(typeof WINDOW_BEATS)[number]["id"], readonly [number, number]>;

/** Compatibility export; the terminal-date score is centralized. */
export { MEASURE_WINDOW_TERMINAL_SPAN };

/** Where the close states the recovered set, in court tenths: on the
 *  centreline over the arc, read against a field the close has all but
 *  emptied. */
const SCOPE_CLOSE_Y = 250;

/**
 * How many calipers are ever drawn at once.
 *
 * Looked at by eye at several times this and it was exactly the failure this
 * project is built against: a caliper is a long line, and that many crossing
 * one halfcourt is a tangle in which nothing can be read - not one measure, not
 * the figures settling underneath. The flood has to read as weather over the
 * floor, with a legible leading edge.
 *
 * The true scale is never hidden by this: the counter beside the flood carries
 * the real number, and the drawn-against-measured fraction is struck on the
 * floor so the sample confesses itself rather than implying it is everything.
 */
const CALIPER_BUDGET = 150;

function win(phase: number, [a, b]: readonly [number, number]): number {
  return Math.max(0, Math.min(1, (phase - a) / (b - a)));
}

/**
 * A beat's own envelope, and why the ramps are short.
 *
 * Only one beat is drawn at a time, so a long fade out into a long fade in is
 * not a cross-dissolve — it is an empty plate. Measured across the three
 * internal boundaries before this was shortened: the flood dimmed to nothing
 * over three and a half seconds, the plate held one hairline, and the next beat
 * took nearly three more to arrive. Beats now hold almost to their edge and the
 * handover is quick, which is the only honest way to have soft edges without a
 * gap between them. The ramps exist so nothing snaps on; they are not
 * transitions.
 */
function fade(x: number, inAt = 0.01, outAt = 0.99): number {
  return Math.min(1, Math.min(x / inAt, (1 - x) / (1 - outAt)));
}

/** A measured figure as a struck numeral, in the piece's own face. */
function struck(v: number): string {
  return v.toFixed(1).replace(".", "·");
}

// --- marks -------------------------------------------------------------------

/**
 * THE CALIPER — the statistic itself, drawn as the thing it measures.
 *
 * A hairline between two points on the floor, serifed at both ends. Not a bar,
 * not a gauge: the segment IS the number, at the scale the floor is drawn in,
 * so its length can be read against the court's own geometry.
 */
export function caliper(
  ctx: CanvasRenderingContext2D,
  view: View,
  sx: number,
  sy: number,
  dx: number,
  dy: number,
  alpha: number,
  serif: number = CALIPER_SERIF,
): void {
  if (alpha <= 0.01) return;
  ctx.save();
  caliperInBatch(ctx, view, sx, sy, dx, dy, alpha, serif);
  ctx.restore();
}

/** The same exact stroke, for a caller that owns one save/restore around a
 * flood. Per-record save/restore was pure state churn: no caliper changes the
 * transform, clip, composite mode or line cap, and every mutable value it does
 * use is assigned below before drawing. */
function caliperInBatch(
  ctx: CanvasRenderingContext2D,
  view: View,
  sx: number,
  sy: number,
  dx: number,
  dy: number,
  alpha: number,
  serif: number,
): void {
  if (alpha <= 0.01) return;
  const x0 = view.sx(sx);
  const y0 = view.sy(sy);
  const x1 = view.sx(dx);
  const y1 = view.sy(dy);
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const nx = -Math.sin(ang) * serif;
  const ny = Math.cos(ang) * serif;

  ctx.strokeStyle = `rgba(${BONE_RGB}, ${alpha})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.moveTo(x0 - nx, y0 - ny);
  ctx.lineTo(x0 + nx, y0 + ny);
  ctx.moveTo(x1 - nx, y1 - ny);
  ctx.lineTo(x1 + nx, y1 + ny);
  ctx.stroke();
}

// --- the ruler ---------------------------------------------------------------

/**
 * THE RULER. The league's four names are a cut of one distance, the feet
 * between a shooter and the nearest defender, and the names mean nothing
 * until that is shown. So the distance is laid out as a ruler above the arc:
 * the four bands at the feet `window.json:contest.buckets` gives them, and
 * over it every measured shot so far, counted by the half foot. One shot is
 * one bar; a night is a ragged outline; a season is the distribution the four
 * published percentages are cut from.
 *
 * In court tenths. The ruler is not at the court's scale: a foot of distance
 * is drawn `perFt` tenths wide so the bands can carry their names.
 */
const RULER = { x0: -210, perFt: 40, feet: 10, y: 318, bar: 44, binFt: 0.5 } as const;
/** One bin per half foot up to the ruler's end, and one for everything past it. */
const RULER_BINS = Math.round(RULER.feet / RULER.binFt) + 1;

function rulerX(ft: number): number {
  return RULER.x0 + RULER.perFt * Math.min(ft, RULER.feet + RULER.binFt);
}

/** Count the measured distances of records `from`..`to` into the ruler's bins. */
function distanceBins(m: Measures, from: number, to: number, into: Float64Array): Float64Array {
  const perBin = RULER.binFt * 10;
  for (let i = Math.max(0, from); i < Math.min(m.n, to); i++) {
    into[Math.min(RULER_BINS - 1, Math.floor(m.dist[i]! / perBin))]! += 1;
  }
  return into;
}

function feet(v: number): string {
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

/**
 * The ruler at one instant: its line and band edges, the bands' names and
 * feet, the bars when there is something measured to count, and the league's
 * four shares when the piece has reached them.
 */
function drawRuler(
  f: Frame, w: WindowFile, alpha: number, shares: number, bins: Float64Array | null,
): void {
  if (alpha <= 0.01) return;
  const { ctx, view } = f;
  const buckets = w.contest.buckets;
  const room = contextDisplay(ctx) === "room";
  const y0 = view.sy(RULER.y);
  const xL = view.sx(rulerX(0));
  const xR = view.sx(rulerX(RULER.feet + RULER.binFt));
  const bandOf = (ft: number): number => {
    for (let b = buckets.length - 1; b >= 0; b--) if (ft >= buckets[b]!.lo_ft) return b;
    return 0;
  };

  ctx.save();
  if (bins) {
    let peak = 0;
    for (let i = 0; i < RULER_BINS; i++) peak = Math.max(peak, bins[i]!);
    if (peak > 0) {
      const wide = view.s(RULER.perFt * RULER.binFt);
      for (let i = 0; i < RULER_BINS; i++) {
        if (!bins[i]) continue;
        const h = Math.max(1, view.s(RULER.bar) * bins[i]! / peak);
        // Neighbouring bands are told apart by weight, never by hue: colour
        // in this piece is the league's zones and nothing else.
        const weight = bandOf(i * RULER.binFt) % 2 === 0 ? 0.78 : 0.5;
        ctx.fillStyle = `rgba(${BONE_RGB}, ${alpha * weight})`;
        ctx.fillRect(view.sx(rulerX(i * RULER.binFt)) + 0.5, y0 - h, wide - 1, h);
      }
    }
  }

  ctx.strokeStyle = `rgba(${BONE_RGB}, ${alpha * 0.8})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(xL, y0);
  ctx.lineTo(xR, y0);
  for (const b of buckets) {
    const x = view.sx(rulerX(b.lo_ft));
    ctx.moveTo(x, y0 - 4);
    ctx.lineTo(x, y0 + 6);
  }
  ctx.moveTo(xR - 5, y0 - 4);
  ctx.lineTo(xR, y0);
  ctx.lineTo(xR - 5, y0 + 4);
  ctx.stroke();

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const namePx = Math.max(room ? 13 : 10, 8.5 * (view.scale / 2));
  buckets.forEach((b, i) => {
    const hi = b.hi_ft ?? RULER.feet + RULER.binFt;
    const cx = (view.sx(rulerX(b.lo_ft)) + view.sx(rulerX(hi))) / 2;
    const band = view.s(RULER.perFt * (hi - b.lo_ft)) - 6;
    const name = b.name.toUpperCase();
    let px = namePx;
    ctx.font = `${px}px ${INSCRIPTION_FAMILY}`;
    ctx.letterSpacing = `${px * 0.1}px`;
    const across = ctx.measureText(name).width;
    if (across > band) {
      px = Math.max(8, px * band / across);
      ctx.font = `${px}px ${INSCRIPTION_FAMILY}`;
      ctx.letterSpacing = `${px * 0.1}px`;
    }
    let y = y0 + 7 + px * 0.75;
    ctx.fillStyle = `rgba(${BONE_RGB}, ${alpha * 0.92})`;
    ctx.fillText(name, cx, y);
    y += px * 1.25;
    ctx.fillStyle = `rgba(${BONE_RGB}, ${alpha * 0.62})`;
    ctx.fillText(b.hi_ft === null ? `${feet(b.lo_ft)} FT OR MORE`
      : `${feet(b.lo_ft)} TO ${feet(b.hi_ft)} FT`, cx, y);
    if (shares > 0.01) {
      const big = px * 1.5;
      y += px * 0.6 + big * 0.75;
      ctx.font = `${big}px ${INSCRIPTION_FAMILY}`;
      ctx.letterSpacing = "0px";
      ctx.fillStyle = `rgba(${BONE_RGB}, ${alpha * shares})`;
      ctx.fillText(`${struck(100 * b.share)}%`, cx, y);
    }
    void i;
  });
  ctx.letterSpacing = "0px";
  ctx.restore();
}

/** Where a block of caption stands over the ruler, in court tenths. */
const CAPTION_Y = 402;

// --- the sticks --------------------------------------------------------------

/** How strongly one stick of the accumulated season is laid. Thousands cross,
 *  and the floor is meant to stop being readable as single shots. */
const FLOOD_LAID = 0.05;
/** How many sticks one cached step of the season carries. */
const FLOOD_STEP = 1024;

/**
 * One measured shot: a line from the shooter to the nearest defender, with the
 * shooter's end solid and the defender's open, as the first possession drew
 * the two players.
 */
function stick(
  ctx: CanvasRenderingContext2D, view: View, m: Measures, i: number, alpha: number,
  ends: boolean,
): void {
  if (alpha <= 0.01) return;
  const x0 = view.sx(m.x[i]!);
  const y0 = view.sy(m.y[i]!);
  const x1 = view.sx(m.dx[i]!);
  const y1 = view.sy(m.dy[i]!);
  ctx.strokeStyle = `rgba(${BONE_RGB}, ${alpha})`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  if (!ends) return;
  const r = Math.max(1.6, view.s(2.4));
  ctx.fillStyle = `rgba(${BONE_RGB}, ${alpha})`;
  ctx.beginPath();
  ctx.arc(x0, y0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(x1, y1, r, 0, Math.PI * 2);
  ctx.stroke();
}

/** The newest sticks before `upto`, the freshest brightest, ends drawn. */
function freshSticks(
  ctx: CanvasRenderingContext2D, view: View, m: Measures, from: number, upto: number,
  a: number, floor: number,
): void {
  const lo = Math.max(from, upto - CALIPER_BUDGET);
  ctx.save();
  for (let i = lo; i < upto; i++) {
    const age = (upto - i) / Math.max(1, upto - lo);
    const fresh = (1 - age) * (1 - age);
    stick(ctx, view, m, i, a * (floor + FLOOD_ALPHA_FRESH * fresh), true);
  }
  ctx.restore();
}

/** Every stick of the season before `upto`, laid faint and left to pile up:
 *  the cached surface at its last whole step and the tail past it. */
function laidSticks(f: Frame, m: Measures, upto: number, alpha: number): void {
  if (alpha <= 0.002 || upto <= 0) return;
  const { ctx, view, dpr } = f;
  const dw = Math.max(1, Math.round(view.width * dpr));
  const dh = Math.max(1, Math.round(view.height * dpr));
  const steps = Math.floor(upto / FLOOD_STEP);
  const bake = (c: CanvasRenderingContext2D, a: number, b: number): void => {
    for (let i = a; i < Math.min(b, m.n); i++) stick(c, view, m, i, FLOOD_LAID, false);
  };
  const surface = prefixSurface(
    `measure.flood|${m.n}|${Math.round(view.width)}x${Math.round(view.height)}|${dpr}`,
    steps, dw, dh, dpr, FLOOD_STEP, bake);
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  if (surface) ctx.drawImage(surface, 0, 0, view.width, view.height);
  bake(ctx, steps * FLOOD_STEP, upto);
  ctx.restore();
}

// --- the three states --------------------------------------------------------

/** Acts 0-I: the record does not say who was near. */
function drawAbsent(f: Frame): void {
  const { ctx, view, st, remains } = f;
  // Nothing is being measured here, so the field keeps most of its strength -
  // the absence is the subject and the marks are what is absent from.
  drawSeasonField(f, { dim: remains * 0.8, reveal: true, prewarm: true });
  // In over the first third of the season, out over the last.
  const held = Math.min(1, st.phase * 3) * Math.min(1, (1 - st.phase) * 3);
  // It stands in the band the cut's statement takes, so either side of the cut
  // its ramp runs from the edge of the cut's beat instead of the boundary, at
  // the same pace: it is gone while the statement is up rather than set into it.
  const cutAt = f.schedule.byYear.get(CUT_YEAR)?.start;
  const season = f.schedule.byYear.get(st.year!)?.duration;
  const clear = cutAt === undefined || !season ? 1
    : Math.min(1, Math.max(0, (Math.abs(st.t - cutAt) - CUT_BEAT_SECONDS) * 3 / season));
  drawSlug(ctx, view, ["THE RECORD DOES NOT SAY WHO WAS NEAR"], { x: 0, y: 300 },
    remains * Math.min(held, clear) * 0.55);
}

/** Act II: the names arrive; the values cannot be made by anyone outside. */
function drawNamesOnly(f: Frame, w: WindowFile | null): void {
  const { ctx, view, st, remains } = f;
  drawSeasonField(f, { dim: remains * 0.55, reveal: true, prewarm: true });
  if (!w) return;
  // The ruler with its four names and no shot on it: the league has said what
  // the bands are, and nobody outside can fill them.
  const up = Math.min(1, st.phase * 2);
  drawRuler(f, w, remains * up * (NAMES_ONLY_ALPHA + 0.2), 0, null);
  drawSlug(ctx, view, [
    `THE LEAGUE BEGINS PUBLISHING THESE ${spell(w.contest.buckets.length)} CATEGORIES`,
    "HOW FAR THE NEAREST DEFENDER STOOD FROM THE SHOOTER",
  ], { x: 0, y: CAPTION_Y }, remains * up * 0.5);
}

/** Acts IV-V: the figures outlive the evidence that made them. */
function drawOrphaned(f: Frame, w: WindowFile | null): void {
  const { ctx, view, st, remains } = f;
  // The field recedes hard here. These acts are the piece's longest stretch and
  // the thing to be seen in them is four figures standing over four measures
  // with nothing inside them; at full strength the late-era rim blazes and the
  // empty calipers cannot be found at all.
  drawSeasonField(f, { dim: remains * 0.4, reveal: true, prewarm: true });
  if (!w) return;

  const buckets = w.contest.buckets;
  // The ruler keeps its four shares and has no shot left on it. This is the
  // piece's argument as a mark rather than as a sentence, and it holds for
  // every act after the window, most of the loop.
  drawRuler(f, w, remains * 0.78, 0.95, null);

  // Said once, on the first season after the window closes - which is read off
  // the corpus's own last date, not written here.
  const closedIn = w.corpus.date_last ? Number(w.corpus.date_last.slice(0, 4)) : null;

  // The figures above are shares of the RECOVERED set, and they hold here for
  // the rest of the loop with no evidence under them at all - so the one place
  // a viewer sees them longest is the place the selection must be stated.
  //
  // Not where the close states it, when there is a better place. There the
  // window's field is nearly gone; here the late seasons' three-point band is
  // lit, and the close's line sits on it. The court leaves one stretch of the
  // centreline clear, between the top of the free-throw circle and the crown
  // of the arc, which the drained mid-range keeps dark.
  //
  // In the near profile the line stands there whole, midway between the two,
  // when it is short enough to stand wholly under the arc. The room profile's
  // type is set larger than its court size, and on a laptop's window the
  // whole line is wider than the arc there: the arc's own line would run
  // through its first and last words. So in that profile it is broken at its
  // separator, the selection over its share, and the two lines stand in that
  // stretch together (`scopeUnderArc`). A line that fits nowhere under the
  // arc, in either profile, stays on the close's line, above the crown, where
  // nothing engraved crosses it.
  //
  // On the season after the window the line changes place without travelling:
  // the crown of the arc lies between the two places, and a line carried from
  // one to the other would be struck through by it on the way. It leaves the
  // close's line over the first half of the time that season's own sentences
  // take to come up and comes up in its own place over the second, so it is
  // never on the floor twice and is whole when they are.
  if (w.bias.scope) {
    const clearY = (FREE_THROW_Y + FREE_THROW_R + THREE_R) / 2;
    const scope = w.bias.scope;
    const box = slugBox(ctx, view, scope);
    const perTenth = view.s(1);
    const underArc = Math.hypot(box.width / 2 / perTenth, clearY + box.height / 2 / perTenth)
      < THREE_R;
    const stand = (lines: string[], y: number, share: number): void =>
      drawSlug(ctx, view, lines, { x: 0, y }, remains * 0.4 * share);
    const arrived = closedIn !== null && st.year === closedIn ? Math.min(1, st.phase * 2) : 1;
    const leaving = Math.max(0, 1 - arrived * 2);
    const coming = Math.max(0, arrived * 2 - 1);
    const broken = contextDisplay(ctx) === "room" ? scopeUnderArc(ctx, view, scope) : null;
    if (broken) {
      stand([scope], SCOPE_CLOSE_Y, leaving);
      stand(broken.lines, broken.y, coming);
    } else if (underArc) {
      stand([scope], SCOPE_CLOSE_Y, leaving);
      stand([scope], clearY, coming);
    } else {
      stand([scope], SCOPE_CLOSE_Y, 1);
    }
  }
  if (closedIn !== null && st.year === closedIn) {
    drawSlug(ctx, view, [
      `THE LEAGUE STILL PUBLISHES THESE ${spell(buckets.length)} CATEGORIES`,
      "THESE ARE THE LAST FIGURES ANYONE OUTSIDE COULD COMPUTE",
    ], { x: 0, y: CAPTION_Y }, remains * Math.min(1, st.phase * 2) * 0.5);
  }
}

/** The pen `scopeUnderArc` sets the broken line on. It is never shown and it
 *  keeps nothing a frame reads: every measurement is taken fresh. */
let scopeRuler: CanvasRenderingContext2D | null = null;

/**
 * The recovered-set line broken at its separator, and the anchor at which the
 * two lines stand under the arc and over the free-throw circle, or null when
 * the line has no separator to break at or the two do not fit there.
 *
 * The lines are measured by setting them through `drawSlug` on a pen of their
 * own, at this view and in this profile, so their size, face and leading are
 * that function's own: a copy of any of them kept here would go stale without
 * a word. Each line's box is its ink as it is set. A line stands under the arc
 * when its two top corners are inside the arc's circle, and over the
 * free-throw circle when its foot is above that circle's top, which every
 * line centred on the court's axis spans. Those bounds leave the anchor a
 * range, and the block stands at its middle, so it is as far from the arc as
 * from the circle.
 */
function scopeUnderArc(
  ctx: CanvasRenderingContext2D,
  view: View,
  scope: string,
): { lines: string[]; y: number } | null {
  const lines = scope.split(" · ");
  if (lines.length !== 2) return null;
  scopeRuler ??= document.createElement("canvas").getContext("2d")!;
  const pen = scopeRuler;
  setContextDisplay(pen, contextDisplay(ctx));
  const set: { y: number; up: number; down: number; reach: number }[] = [];
  pen.fillText = (text: string, _x: number, y: number): void => {
    const m = pen.measureText(text);
    set.push({
      y,
      up: m.actualBoundingBoxAscent,
      down: m.actualBoundingBoxDescent,
      reach: Math.max(m.actualBoundingBoxLeft, m.actualBoundingBoxRight),
    });
  };
  // Set with its anchor on the hoop's line, so each line's place below is its
  // offset from wherever the block is stood.
  drawSlug(pen, view, lines, { x: 0, y: 0 }, 1);
  if (set.length !== lines.length) return null;

  const hoop = view.sy(0);
  const arc = view.s(THREE_R);
  const circleTop = view.sy(FREE_THROW_Y + FREE_THROW_R);
  // In court tenths above the hoop's line: the highest the anchor may stand
  // with every line under the arc, and the lowest with every line over the
  // free-throw circle.
  let highest = Infinity;
  let lowest = -Infinity;
  for (const l of set) {
    if (l.reach >= arc) return null;
    highest = Math.min(highest, (l.y - l.up - hoop + Math.sqrt(arc * arc - l.reach * l.reach))
      / view.scale);
    lowest = Math.max(lowest, (l.y + l.down - circleTop) / view.scale);
  }
  if (!(lowest < highest)) return null;
  return { lines, y: (lowest + highest) / 2 };
}

// --- the players and the line between two of them ------------------------------

/** What the opening beat needs to put its one scene on the floor. */
interface Floor {
  strokes: Strokes;
  programme: SceneSlot[];
  /** Seconds into the window. */
  sec: number;
}

/**
 * The one scene THE MEASURE plays: ten players and the ball run up to a shot,
 * and the instant the ball leaves, the line from the shooter to the nearest
 * defender is drawn and its length struck beside it. The line and the figure
 * are that shot's own row of the release measurements, the same row the night
 * and the season then draw as one stick among thousands.
 */
function drawMeasuredScene(
  f: Frame, w: WindowFile, m: Measures, floor: Floor, play: ScenePlay, a: number,
): void {
  const { ctx, view } = f;
  const { scene } = play.slot;
  const afterSeconds = play.after * play.slot.after;
  drawScene(ctx, view, floor.strokes, play, a, {
    standDown: play.after / 0.55,
    settle: (play.after - 0.15) / 0.75,
  });
  if (!(play.after > 0)) return;

  const i = scene.measure;
  const env = a * play.alpha;
  const drawn = Math.min(1, afterSeconds / 0.35);
  const sx = m.x[i]!;
  const sy = m.y[i]!;
  const ex = sx + (m.dx[i]! - sx) * drawn;
  const ey = sy + (m.dy[i]! - sy) * drawn;
  ctx.save();
  ctx.strokeStyle = `rgba(${BONE_RGB}, ${env})`;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(view.sx(sx), view.sy(sy));
  ctx.lineTo(view.sx(ex), view.sy(ey));
  ctx.stroke();
  ctx.restore();

  // The figure stands beside the line's middle, set outward from it so it
  // never sits on the line or on either player; near a sideline it turns in.
  const mx = (sx + m.dx[i]!) / 2;
  const my = (sy + m.dy[i]!) / 2;
  const reach = Math.abs(m.dx[i]! - sx) / 2 + 22;
  const right = Math.abs(mx) > 150 ? mx < 0 : mx >= 0;
  const room = contextDisplay(ctx) === "room";
  const px = Math.max(room ? 18 : 12, 20 * (view.scale / 2));
  const sub = Math.max(room ? 13 : SLUG_MIN_PX, px * 0.5);
  const lx = view.sx(mx + (right ? reach : -reach));
  const ly = view.sy(my);
  const figure = env * Math.min(1, afterSeconds / 0.5);
  const name = (w.contest.buckets[m.bucket[i]!]?.name ?? "").toUpperCase();
  ctx.save();
  ctx.textAlign = right ? "left" : "right";
  ctx.textBaseline = "middle";
  ctx.font = `${px}px ${INSCRIPTION_FAMILY}`;
  ctx.fillStyle = `rgba(${BONE_RGB}, ${figure})`;
  ctx.fillText(`${struck(m.dist[i]! / 10)} FT`, lx, ly - (name ? sub * 0.6 : 0));
  if (name) {
    ctx.font = `${sub}px ${INSCRIPTION_FAMILY}`;
    ctx.letterSpacing = `${sub * 0.14}px`;
    ctx.fillStyle = `rgba(${BONE_RGB}, ${figure * 0.8})`;
    ctx.fillText(name, lx, ly + px * 0.62);
    ctx.letterSpacing = "0px";
  }
  ctx.restore();
}

/** The records of the slate's night, as a range of the day-ordered file. */
function nightRange(m: Measures, day: number): { from: number; to: number; cum: Int32Array } {
  const span = m.day[m.n - 1]!;
  const cum = cumulativeByDay(m, m.day, m.n, (d) => d, span);
  return {
    from: day > 0 ? cum[Math.min(span, day - 1)]! : 0,
    to: cum[Math.min(span, day)]!,
    cum,
  };
}

/** How far the night has got: every shot of it by nine tenths of the beat. */
function nightReached(k: number, from: number, to: number): number {
  return from + Math.round((to - from) * Math.min(1, k * 1.1));
}

function dateOf(day0: string, day: number): string {
  const d = new Date(`${day0}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + day);
  return d.toISOString().slice(0, 10);
}

// --- Act III, four beats -----------------------------------------------------

/** ONE — a single possession, and the one distance measured at its end. */
function beatOne(f: Frame, w: WindowFile, k: number, m: Measures | null,
                 floor: Floor | null): void {
  const { ctx, view, remains } = f;
  const a = fade(k) * remains;
  if (!floor || !m || !floor.programme.length) return;
  const play = scenesAt(floor.programme.slice(0, 1), floor.sec)[0];
  if (play) drawMeasuredScene(f, w, m, floor, play, a);

  // Once the line is drawn the ruler comes up with that one shot on it, and
  // the caption turns from what is on the floor to what the ruler is.
  const after = play ? play.after * play.slot.after : 0;
  const told = Math.max(0, Math.min(1, (after - 0.7) / 0.9));
  if (told > 0 && play) {
    const one = new Float64Array(RULER_BINS);
    const i = play.slot.scene.measure;
    drawRuler(f, w, a * told, 0, distanceBins(m, i, i + 1, one));
  }
  drawSlug(ctx, view, [
    "ONE SHOT · THE DISTANCE AT THE MOMENT THE BALL LEAVES THE HAND",
    "SOLID: THE TEAM WITH THE BALL · OPEN: THE TEAM DEFENDING",
  ], { x: 0, y: CAPTION_Y }, a * 0.7 * (1 - told), "voice");
  drawSlug(ctx, view, [
    `THE NBA FILES EVERY SHOT UNDER ONE OF ${spell(w.contest.buckets.length)} NAMES`,
    "BY HOW FAR THE NEAREST DEFENDER STOOD",
  ], { x: 0, y: CAPTION_Y }, a * 0.7 * told, "voice");
}

/** THE NIGHT — every shot of the first possession's evening, each a stick
 *  with a shooter's end and a defender's, struck in as it was measured. */
function beatNight(f: Frame, w: WindowFile, k: number, m: Measures | null): void {
  const { ctx, view, remains } = f;
  const sf = f.data.slateFile;
  if (!m || !m.n || !sf) return;
  const a = fade(k) * remains;
  const { from, to } = nightRange(m, sf.day);
  const upto = nightReached(k, from, to);

  ctx.save();
  clipToCourt(ctx, view);
  for (let i = from; i < Math.max(from, upto - CALIPER_BUDGET); i++) {
    stick(ctx, view, m, i, a * NIGHT_LAID, true);
  }
  freshSticks(ctx, view, m, from, upto, a, NIGHT_LAID);
  ctx.restore();

  drawRuler(f, w, a, 0, distanceBins(m, from, upto, new Float64Array(RULER_BINS)));
  drawSlug(ctx, view, [
    `${sf.date} · ${(upto - from).toLocaleString()} SHOTS MEASURED THAT NIGHT`,
    `${spell(sf.span.archives)} GAMES · EACH LINE A SHOOTER AND THE NEAREST DEFENDER`,
  ], { x: 0, y: CAPTION_Y }, a * 0.6);
}

/** How strongly one of the night's sticks stands once it is no longer new. */
const NIGHT_LAID = 0.2;

/** THE SEASON — every measure the corpus holds, on its real calendar,
 *  compressed through the one authored easing (`seasonClock`). The night's
 *  sticks stay on the floor until the calendar reaches their own day, so the
 *  floor never empties between the two beats, and the sticks pile up past
 *  reading while the ruler above them settles into a distribution. */
function beatSeason(f: Frame, w: WindowFile, k: number, m: Measures | null): void {
  const { ctx, view, remains } = f;
  const a = fade(k) * remains;
  if (!m || !m.n) return;
  const sf = f.data.slateFile;
  const span = m.day[m.n - 1]!;
  const night = sf ? nightRange(m, sf.day) : null;
  const cum = night ? night.cum : cumulativeByDay(m, m.day, m.n, (d) => d, span);
  const upto = arrivedThrough(cum, seasonClock(k) * (span + 1));

  ctx.save();
  clipToCourt(ctx, view);
  laidSticks(f, m, upto, a);
  const bins = distanceBins(m, 0, upto, new Float64Array(RULER_BINS));
  if (night && upto < night.to) {
    // The night, still standing, sinking to the weight of everything else.
    const sink = Math.min(1, k / 0.06);
    const held = NIGHT_LAID + (FLOOD_LAID * 2 - NIGHT_LAID) * sink;
    ctx.save();
    for (let i = Math.max(night.from, upto); i < night.to; i++) {
      stick(ctx, view, m, i, a * held, sink < 1);
    }
    ctx.restore();
    distanceBins(m, Math.max(night.from, upto), night.to, bins);
  }
  freshSticks(ctx, view, m, 0, upto, a, FLOOD_ALPHA_BASE);
  ctx.restore();

  // The league's four figures condense out of the flood at the crest.
  const settle = Math.max(0, Math.min(1,
    (k - WINDOW_SEASON_CREST) / (1 - WINDOW_SEASON_CREST)));
  drawRuler(f, w, a, settle, bins);

  const day0 = w.measures_bin.day0;
  const days = factNum(f.data.facts, "window.days_inclusive");
  const counted = upto + (night && upto < night.to ? night.to - Math.max(night.from, upto) : 0);
  drawSlug(ctx, view, [
    `${day0 && upto > 0 ? `${dateOf(day0, m.day[upto - 1] ?? 0)} · ` : ""}`
      + `${counted.toLocaleString()} SHOTS MEASURED`,
    `${w.corpus.games_parsed} GAMES · ${days} DAYS`,
  ], { x: 0, y: CAPTION_Y }, a * 0.6);
}

// THE INSTANT is not drawn (decided 2026-08-10): the gather-versus-release
// finding stays in window.json (`gather_rule`, `approach_curve_ft`), undrawn.

/**
 * THE CLOSE — the corpus's last archive. The sticks go; the ruler, its
 * distribution and the four figures stay.
 *
 * The last game in the public tracking files is dated
 * `window.json:corpus.date_last`; the earliest artifact showing the feed
 * already dead is dated `facts.json:external.endpoint_known_dead_by`. The day
 * it closed is between the two and nobody outside recorded it, so the piece
 * shows both dates, each saying only what it is a date of.
 */
function beatClose(f: Frame, w: WindowFile, k: number, m: Measures | null): void {
  const { ctx, view, remains } = f;
  const remain = Math.max(0, 1 - k / 0.92);
  const a = remains * Math.min(1, k / 0.01);

  if (m && m.n) {
    ctx.save();
    clipToCourt(ctx, view);
    laidSticks(f, m, m.n, a * remain * remain);
    ctx.restore();
  }
  drawRuler(f, w, a, 1,
    m && m.n ? distanceBins(m, 0, m.n, new Float64Array(RULER_BINS)) : null);
  // What survives the close is a proportion of the recovered subset, and it
  // survives for the rest of the loop. It says so.
  if (w.bias.scope) drawSlug(ctx, view, [w.bias.scope], { x: 0, y: SCOPE_CLOSE_Y }, a * 0.4);

  const closing = Math.max(0, Math.min(1,
    (k - MEASURE_CLOSE_TERMINAL_FROM)
      / (MEASURE_CLOSE_TERMINAL_TO - MEASURE_CLOSE_TERMINAL_FROM)));
  // The caveat on the set the figures are shares of, then the two dates.
  drawSlug(ctx, view, w.bias.disclosure, { x: 0, y: CAPTION_Y },
    a * 0.5 * Math.min(1, k / 0.08) * (1 - closing));
  if (closing > 0 && w.corpus.date_last) {
    const deadBy = factExternal<string>(f.data.facts, "endpoint_known_dead_by");
    drawSlug(ctx, view, [
      `${w.corpus.date_last} · THE LAST GAME IN THE PUBLIC TRACKING DATA`,
      `${deadBy} · THE PUBLIC FEED WAS ALREADY DEAD`,
    ], { x: 0, y: CAPTION_Y }, a * closing * 0.55);
  }
}

// --- the hand ----------------------------------------------------------------

export function drawMeasureHand(f: Frame): void {
  const { ctx, view, st, data, remains } = f;
  const w = data.window;

  if (st.act === 3 && w) {
    // The field recedes almost entirely: for the whole of the window's dilated
    // segment the caliper is the subject and the dots are only where it lands.
    drawSeasonField(f, { dim: remains * 0.45, reveal: true, prewarm: true });
    const m = data.measures();
    const p = st.phase;
    const strokes = data.strokes();
    const season = data.byYear.get(st.year!);
    const sf = data.slateFile;
    const floor: Floor | null = strokes && data.paint && m && season && sf
      ? {
        strokes,
        programme: sceneProgramme(strokes, data.paint, m, season, sf.day),
        sec: p * WINDOW_DURATION_SECONDS,
      }
      : null;
    if (p < BEAT.one[1]) beatOne(f, w, win(p, BEAT.one), m, floor);
    else if (p < BEAT.night[1]) beatNight(f, w, win(p, BEAT.night), m);
    else if (p < BEAT.season[1]) beatSeason(f, w, win(p, BEAT.season), m);
    else beatClose(f, w, win(p, BEAT.close), m);
    return;
  }

  if (st.act <= 1) {
    drawAbsent(f);
    return;
  }
  if (st.act === 2) {
    drawNamesOnly(f, w);
    return;
  }
  drawOrphaned(f, w);

  // Nothing to draw the measure from: say so rather than showing an empty floor.
  if (!w && st.act >= 3) {
    drawSlug(ctx, view, ["THE WINDOW STAGE HAS NOT BEEN RUN"], { x: 0, y: 300 },
      remains * 0.3);
  }

  // The Act V boundary named. Act II is omitted: the league's bucket
  // names arriving on the annulus IS this hand's Act II event (drawNamesOnly).
  drawActCue(f, 5);
}
