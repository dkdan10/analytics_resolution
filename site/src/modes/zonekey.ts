/** THE FIELD's key: the NBA's seven zones, each with its share of the season.
 *
 * The court shows where the colours are. This says what they are and how much
 * of the season each one took, so the thing the piece is about (the rust of
 * the mid-range giving way to the indigo of the three) can be read as a
 * number as well as seen as a colour. It stands in the margin beside the
 * court, where THE LEDGER keeps its table, and the court never moves.
 *
 * Every figure is `seasons.json:classification.ZONE` over the season's
 * attempts. From one
 * season to the next the figures and the rules run from the last season's to
 * this one's as this season's shots arrive.
 */

import type { Season } from "../data";
import { contextDisplay, ROOM_TEXT_MIN_PX } from "../display";
import { struckFigure } from "../inscription";
import { BONE_RGB, SLUG_FAMILY, ZONE_RGB } from "../palette";
import { COURT } from "../plate";
import { ARRIVAL_TAIL, SEASON_SECONDS, secondsFor } from "../timeline";
import { ZONE_NAMES } from "../zone";
import type { Frame } from "./types";

/** The same place THE LEDGER's table stands (`ledgertable.ts`). */
const SIDE_INSET_PX = 24;
const SIDE_GAP_PX = 18;
const SIDE_TOP_PX = 366;
/** The narrowest margin the key is set in. Narrower, there is no key. */
const MIN_WIDTH_PX = 200;
/** How bright the key is against the court's own marks. */
const KEY_ALPHA = 0.82;

function shareOf(s: Season, zone: string): number {
  const n = s.classification.ZONE?.[zone];
  return n && s.attempts ? n / s.attempts : 0;
}

/** The largest share any zone takes in any season: what a full-width rule
 *  stands for. Worked out from the corpus. */
let widest = 0;
function widestShare(seasons: Season[]): number {
  if (widest > 0) return widest;
  for (const s of seasons) for (const z of ZONE_NAMES) widest = Math.max(widest, shareOf(s, z));
  return widest;
}

function smooth(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

export function drawZoneKey(f: Frame): void {
  const { ctx, view, st, data, remains } = f;
  if (st.year === null || remains <= 0.002) return;
  const at = data.seasons.findIndex((s) => s.year === st.year);
  if (at < 0) return;
  const now = data.seasons[at]!;
  const before = data.seasons[at - 1] ?? now;

  const w = view.sx(COURT.x0) - SIDE_GAP_PX - SIDE_INSET_PX;
  if (w < MIN_WIDTH_PX) return;
  const room = contextDisplay(ctx) === "room";
  const floor = room ? ROOM_TEXT_MIN_PX.aside : ROOM_TEXT_MIN_PX.aside - 2;
  const px = Math.max(floor, Math.min(floor + 3, w / 19.5));
  const line = Math.round(px * 1.23);
  const row = line + 11;
  const x = SIDE_INSET_PX;
  if (SIDE_TOP_PX + line * 2 + row * ZONE_NAMES.length > view.height - 36) return;

  // The figures run over the time the season's shots take to arrive.
  const sIn = st.phase * secondsFor(st.year);
  const k = smooth(sIn / (SEASON_SECONDS * ARRIVAL_TAIL));
  const full = widestShare(data.seasons);

  ctx.save();
  ctx.font = `${px}px ${SLUG_FAMILY}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = `rgba(${BONE_RGB}, ${remains * KEY_ALPHA * 0.7})`;
  ctx.fillText("SHARE OF THE SEASON'S SHOTS", x, SIDE_TOP_PX + line / 2, w);
  let y = SIDE_TOP_PX + line + 8;
  ZONE_NAMES.forEach((name, zone) => {
    const share = shareOf(before, name) + (shareOf(now, name) - shareOf(before, name)) * k;
    const rgb = ZONE_RGB[zone] ?? BONE_RGB;
    const mid = y + line / 2;
    ctx.fillStyle = `rgba(${rgb}, ${remains})`;
    ctx.fillRect(x, mid - px * 0.36, px * 0.72, px * 0.72);
    ctx.fillStyle = `rgba(${BONE_RGB}, ${remains * KEY_ALPHA})`;
    ctx.textAlign = "right";
    const figure = `${struckFigure(share)}%`;
    ctx.fillText(figure, x + w, mid);
    // Room for the widest figure the column ever holds.
    const figureW = ctx.measureText(`${struckFigure(full)}%`).width;
    ctx.textAlign = "left";
    ctx.fillText(name.toUpperCase(), x + px * 1.2, mid, w - px * 1.2 - figureW - 8);
    // The rule under the row: as long as the zone's share is large.
    ctx.fillStyle = `rgba(${rgb}, ${remains * 0.9})`;
    ctx.fillRect(x, y + line + 2, Math.max(1, (w * share) / full), 3);
    y += row;
  });
  ctx.restore();
}
