/** THE BRUSH: one tracked path laid as a loaded brushstroke.
 *
 * THE HAND's first paint was tuned so that thousands of paths add up to a
 * soft haze. This is the opposite material: paint that covers. A stroke is
 * wide and nearly opaque, so the one laid last sits on top of the ones
 * before it, and a floor of them reads as layers rather than as a glow.
 *
 * Nothing here is random. What varies along a stroke is the measured speed
 * of the body that made it:
 *
 *   slow    the brush stays, the line is wide, and below the slowest tenth
 *           of all measured speeds it leaves a pool;
 *   fast    the line thins, and above the fastest tenth it breaks into
 *           beads, the way a flung line of paint does.
 *
 * A stroke carries one colour, as a brush does: the league's zone the body
 * stood in at the vertex named by `hueAt` (by default where its path ends,
 * which for a canvas of the crowd is the moment the shot went up). The ball
 * is the plate's bone.
 */

import type { Strokes } from "../data";
import { STROKE_START, type Reach } from "../game";
import { BONE_RGB, ZONE_RGB } from "../palette";
import type { View } from "../plate";
import { zoneAt } from "../zone";

/** The slowest tenth, the median and the fastest tenth of measured speeds,
 *  in feet a second (`paint.json:speed_ft_s`). */
export interface Speeds {
  v10: number;
  v50: number;
  v90: number;
}

export type BrushGeometry = Pick<Strokes, "first" | "count" | "kind" | "x" | "y" | "dt" | "arc">;

/** Half the line's width at the median speed, in tenths of a foot. */
const BRUSH_R = 2.1;
/** The narrowest and widest the line gets, as multiples of that. */
const BRUSH_THIN = 0.5;
const BRUSH_WIDE = 2.2;
/** How much of what is under a stroke it covers. */
const BRUSH_COVER = 0.9;
/** The ball's line is thinner than a body's: it is a smaller thing. */
const BALL_R = 0.6;
/** The dark edge that separates a stroke from the paint under it, in pixels
 *  beyond the line on each side, and how dark it is. */
const EDGE_PX = 0.9;
const EDGE_ALPHA = 0.42;
/** Beads are laid this many line-widths apart. */
const BEAD_GAP = 3.2;
const BEAD_MOST = 16;
/** A pool is at most this many times the line's half-width. */
const POOL_MOST = 2.6;

const ZONE = ZONE_RGB.map((s) => `rgb(${s})`);
const BONE = `rgb(${BONE_RGB})`;

function colourOf(s: BrushGeometry, i: number, hueAt: number): string {
  if (s.kind[i] === 1) return BONE;
  const v = s.first[i]! + Math.min(s.count[i]! - 1, Math.max(0, Math.round(hueAt)));
  return ZONE[zoneAt(s.x[v]!, s.y[v]!)] ?? BONE;
}

/**
 * Lay stroke `i` from `tail` to `head` (reaches: a vertex index and the part
 * of the way to the next). `weight` scales the width, for a possession shown
 * on its own. The context's own alpha is respected, so a caller can dim a
 * whole layer.
 */
export function brushStroke(
  ctx: CanvasRenderingContext2D,
  view: View,
  s: BrushGeometry,
  i: number,
  head: Reach,
  sp: Speeds,
  tail: Reach = STROKE_START,
  weight = 1,
  hueAt: number = Infinity,
): void {
  const first = s.first[i]!;
  const n = s.count[i]!;
  const to = Math.min(n - 1, Math.max(0, head));
  const from = Math.min(to, Math.max(0, tail));
  if (!(to > from)) return;
  const ball = s.kind[i] === 1;
  const colour = colourOf(s, i, hueAt);
  const base = BRUSH_R * weight * (ball ? BALL_R : 1);
  const kLo = Math.floor(from) + 1;
  const kHi = Math.ceil(to);
  const outer = ctx.globalAlpha;

  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  // Two passes over the same segments: every edge first, then every line, so
  // one segment's edge never cuts across the line of the one before it.
  for (const pass of ["edge", "line"] as const) {
    ctx.globalAlpha = outer * (pass === "edge" ? EDGE_ALPHA : BRUSH_COVER);
    ctx.strokeStyle = pass === "edge" ? "#000" : colour;
    ctx.fillStyle = ctx.strokeStyle;
    const grow = pass === "edge" ? EDGE_PX : 0;
    for (let k = kLo; k <= kHi; k++) {
      const a = first + k - 1;
      const b = first + k;
      const dt = s.dt[b]!;
      if (dt === 0) continue;
      const lo = k === kLo ? from - (k - 1) : 0;
      const hi = k === kHi ? to - (k - 1) : 1;
      // The measured mean speed over this span, feet a second: `arc` is the
      // distance summed at the feed's full rate, in tenths of a foot.
      const arc = s.arc[b]!;
      const v = arc / 10 / (dt / 25);
      const rad = base * Math.min(BRUSH_WIDE, Math.max(BRUSH_THIN, Math.sqrt(sp.v50 / Math.max(v, 0.01))));
      const x0 = view.sx(s.x[a]!);
      const y0 = view.sy(s.y[a]!);
      const x1 = view.sx(s.x[b]!);
      const y1 = view.sy(s.y[b]!);
      const px = view.s(rad) + grow;

      if (v > sp.v90 && !ball) {
        const beads = Math.max(1, Math.min(BEAD_MOST, Math.round(arc / (BEAD_GAP * 2 * rad))));
        for (let d = 0; d < beads; d++) {
          const t = (d + 0.5) / beads;
          if (t < lo || t > hi) continue;
          ctx.beginPath();
          ctx.arc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, px, 0, Math.PI * 2);
          ctx.fill();
        }
        continue;
      }

      ctx.lineWidth = px * 2;
      ctx.beginPath();
      if (lo > 0) ctx.moveTo(x0 + (x1 - x0) * lo, y0 + (y1 - y0) * lo);
      else ctx.moveTo(x0, y0);
      if (hi === 1) ctx.lineTo(x1, y1);
      else ctx.lineTo(x0 + (x1 - x0) * hi, y0 + (y1 - y0) * hi);
      ctx.stroke();

      if (v < sp.v10 && lo === 0 && hi === 1 && !ball) {
        // The body stood: the longer it stood, the more the brush left.
        const stood = Math.min(POOL_MOST, 1 + (dt / 25) * 0.6);
        ctx.beginPath();
        ctx.arc((x0 + x1) / 2, (y0 + y1) / 2, view.s(base * stood) + grow, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.globalAlpha = outer;
}
