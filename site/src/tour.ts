/** THE TOUR: which rendering draws which stretch of the loop.
 *
 * One pass of the loop used to be one rendering from its first season to its
 * last, so a visitor who stayed two minutes saw one way of drawing the record
 * and had to stay half an hour to learn there were others. The loop is now
 * cut into stretches, and each stretch is given to a rendering in turn:
 *
 *   the seasons before 2015-16   four at a time
 *   2015-16                      whole
 *   the seasons after it         two at a time
 *
 * A stretch has a slot, a place in the order of renderings, and every pass
 * moves each stretch on by one place. So one pass shows every rendering, and
 * as many passes as there are renderings show every stretch in every one of
 * them, 2015-16 included.
 *
 * Where the rendering changes, the picture dips to the bare court and comes
 * back (`tourDip`), so a change reads as a change and not as a fault.
 *
 * Everything here is a function of the loop time and the schedule.
 */

import type { Schedule } from "./timeline";
import { WINDOW_YEAR } from "./timeline";

/** How many seasons one rendering draws before 2015-16, and after it. */
const SEASONS_BEFORE = 4;
const SEASONS_AFTER = 2;
/** The places of the stretches before 2015-16 on the first pass, in order.
 *  Places count along the order of renderings the caller keeps (THE PLATE,
 *  THE FIELD, THE LEDGER, THE MEASURE, THE HAND), so the first pass opens on
 *  THE FIELD, whose colours and key say what the piece is about, and reaches
 *  THE MEASURE for the seasons in which the cameras arrive. */
const BEFORE_SLOTS = [1, 0, 2, 4, 3];
/** The place that draws 2015-16 on the first pass: THE HAND. */
const WINDOW_SLOT = 4;
/** The places of the stretches after 2015-16, in order. The first pass ends
 *  on the rendering that drew 2015-16. */
const AFTER_SLOTS = [1, 0, 2, 3, 4];
/** How long the picture takes to leave before a change of rendering, and to
 *  come back after it, in seconds. */
export const TOUR_DIP_SECONDS = 0.45;

interface Stretch {
  /** Loop seconds at which the stretch begins. The first begins at zero, so
   *  the prelude belongs to it; the last runs to the loop's end, so the coda
   *  belongs to it. */
  start: number;
  slot: number;
}

const stretches = new WeakMap<Schedule, Stretch[]>();

function stretchesOf(schedule: Schedule): Stretch[] {
  const have = stretches.get(schedule);
  if (have) return have;
  const out: Stretch[] = [];
  const segs = schedule.segments;
  const w = segs.findIndex((s) => s.year === WINDOW_YEAR);
  const split = w < 0 ? segs.length : w;
  for (let i = 0, b = 0; i < split; i += SEASONS_BEFORE, b++) {
    out.push({ start: i === 0 ? 0 : segs[i]!.start, slot: BEFORE_SLOTS[b % BEFORE_SLOTS.length]! });
  }
  if (w >= 0) {
    out.push({ start: segs[w]!.start, slot: WINDOW_SLOT });
    for (let i = w + 1, b = 0; i < segs.length; i += SEASONS_AFTER, b++) {
      out.push({ start: segs[i]!.start, slot: AFTER_SLOTS[b % AFTER_SLOTS.length]! });
    }
  }
  stretches.set(schedule, out);
  return out;
}

function fold(t: number, schedule: Schedule): number {
  return ((t % schedule.duration) + schedule.duration) % schedule.duration;
}

/** The place, in an order of `count` renderings, that draws loop time `t`. */
export function tourPlace(t: number, schedule: Schedule, count: number): number {
  const local = fold(t, schedule);
  const pass = Math.floor(Math.max(0, t) / schedule.duration);
  const all = stretchesOf(schedule);
  let slot = all[0]?.slot ?? 0;
  for (const s of all) {
    if (s.start > local) break;
    slot = s.slot;
  }
  return (slot + pass) % count;
}

/** The pass in which the rendering at `place` draws the stretch that holds
 *  loop-local second `local`. */
export function tourPass(place: number, local: number, schedule: Schedule, count: number): number {
  const at0 = tourPlace(fold(local, schedule), schedule, count);
  return (((place - at0) % count) + count) % count;
}

/**
 * How much of the picture stands at `t`: one away from any change of
 * rendering, zero at the instant of one. The loop's own turn is a change too,
 * but the coda has already emptied the court by then and the prelude has not
 * yet filled it, so nothing shows there either way.
 */
export function tourDip(t: number, schedule: Schedule, count: number): number {
  const local = fold(t, schedule);
  const all = stretchesOf(schedule);
  let nearest = Infinity;
  for (let i = 1; i < all.length; i++) {
    if (all[i]!.slot % count === all[i - 1]!.slot % count) continue;
    nearest = Math.min(nearest, Math.abs(local - all[i]!.start));
  }
  const k = Math.min(1, nearest / TOUR_DIP_SECONDS);
  return k * k * (3 - 2 * k);
}
