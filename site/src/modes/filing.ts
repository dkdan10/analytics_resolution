/** A taxonomy filed on the floor: each of a season's categories placed where
 *  the record's shots under it fell, and sized by its share.
 *
 * THE STACK's NAME operation reads this for whichever taxonomy the season
 * files under: `filing` places and sizes the categories, `strikeTicks` leaves
 * a mark for every one of them, named or not. Every place is
 * `seasons.json:classification_place`, every size a share, and nothing here
 * depends on the viewport, so a season files the same way on every screen.
 *
 * (This was the first half of the rendering that counted the league's seven
 * zones on the floor. That count is now the table beside THE LEDGER's court
 * and the key beside THE FIELD's.)
 */

import type { Place, Season } from "../data";
import { STRIKE_LETTER_SPACING, struckFigure } from "../inscription";
import { BONE_RGB, INSCRIPTION_FAMILY } from "../palette";
import { COURT } from "../plate";
import {
  FILING_SHARE_SCALE,
  FILING_TICK_ALPHA,
  FILING_TICK_TENTHS,
  FILING_TICK_WEIGHT,
  STRIKE_FLOOR_TENTHS,
  STRIKE_MAX_TENTHS,
} from "../scalars";
import type { Frame } from "./types";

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

/** Drop the ruler's map. Registered in probe/shared.ts:cold() — an
 *  unregistered cache does not produce a false IMPURE, it produces a false
 *  PURE, because every history then shares the same stale map. */
export function clearFilingCaches(): void {
  measured.clear();
}

/**
 * The season's categories under one taxonomy, placed and sized.
 *
 * Counts are arrived-scaled, so words swell and settle as the season fills and
 * the filing is the record deciding what a shot is AT THE MOMENT IT DECIDES IT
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
    const figure = size * FILING_SHARE_SCALE;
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
  const arm = view.s(FILING_TICK_TENTHS);
  ctx.save();
  ctx.strokeStyle = `rgba(${BONE_RGB}, ${alpha * FILING_TICK_ALPHA})`;
  ctx.lineWidth = Math.max(1, view.scale * FILING_TICK_WEIGHT);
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
