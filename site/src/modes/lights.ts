/** THE LIGHTS: tracked players as points of light in the league's colours.
 *
 * THE FIELD colours a shot by the zone the NBA filed it under. In 2015-16
 * the same rule is put on the bodies: a player is a small light, and its
 * colour is the zone it is standing in at that instant, so a cut from the
 * corner to the rim changes colour as it crosses the lines. One possession
 * first, then a night of them, then the season, and what the lights leave
 * behind adds up to the zones themselves, drawn by where people stood. The
 * ball belongs to no zone and stays the plate's bone.
 *
 * Timing is `modes/crowd.ts`'s; this file is only the material.
 */

import type { Strokes } from "../data";
import {
  possessionFrames, strokeReach, strokeSpans, STROKE_START, WHOLE_STROKE, type Reach,
} from "../game";
import { BONE_RGB, ZONE_RGB } from "../palette";
import { COURT, type View } from "../plate";
import { prefixSurface } from "../prefix";
import { secondsFor, WINDOW_YEAR } from "../timeline";
import { CROWD_SPANS_FROM_ONE, windowOneClipSeconds } from "../window-score";
import { zoneAt } from "../zone";
import { canvasAt, crowdOf, CROWD_LAYERS, layerLaid, type Crowd } from "./crowd";
import type { Frame } from "./types";

type Lines = Pick<Strokes, "first" | "count" | "kind" | "x" | "y">;

/** What one finished path leaves on the floor, and how wide, in pixels. */
const LAID_ALPHA = 0.07;
const LAID_PX = 1.6;
/** How much of the accumulated floor shows under the shots. The shots are in
 *  the same colours, so the floor is held under them. */
const FLOOR_ALPHA = 0.6;
/** The lit part of a path behind its light, in frames of the feed. */
const TAIL_FRAMES = 18;
const TAIL_ALPHA = 0.55;
/** A light's radius in pixels, for one possession and for the crowd. */
const LIGHT_ONE_PX = 4.2;
const LIGHT_CROWD_PX = 2.2;
/** How many possessions one cached step of a layer carries. */
const LIGHT_STEP = 32;
/** The close. The lights come back and take the floor up, possession by
 *  possession in the order it was laid: each runs its path once more, this
 *  many seconds for the whole of it, and the path goes with it. The floor is
 *  bare `LIFT_REST` seconds before the season ends. */
const LIFT_SECONDS = 0.6;
const LIFT_REST = 2.5;
const LIFT_STEP = 32;
/** A lifted path is cut this much wider than it was laid, so none is left. */
const LIFT_PX = LAID_PX + 2;
/** The feed's rate, frames a second. */
const HZ = 25;

function rgbAt(s: Lines, i: number, v: number): string {
  if (s.kind[i] === 1) return BONE_RGB;
  return ZONE_RGB[zoneAt(s.x[v]!, s.y[v]!)] ?? BONE_RGB;
}

/** A path from `tail` to `head`, each span in the colour of the zone at its
 *  far end. */
function line(
  ctx: CanvasRenderingContext2D, view: View, s: Lines, i: number,
  head: Reach, tail: Reach, alpha: number, px: number,
): void {
  const first = s.first[i]!;
  const n = s.count[i]!;
  const to = Math.min(n - 1, Math.max(0, head));
  const from = Math.min(to, Math.max(0, tail));
  if (!(to > from)) return;
  const kLo = Math.floor(from) + 1;
  const kHi = Math.ceil(to);
  ctx.lineWidth = s.kind[i] === 1 ? px * 0.7 : px;
  ctx.lineCap = "round";
  for (let k = kLo; k <= kHi; k++) {
    const a = first + k - 1;
    const b = first + k;
    const lo = k === kLo ? from - (k - 1) : 0;
    const hi = k === kHi ? to - (k - 1) : 1;
    const x0 = view.sx(s.x[a]!);
    const y0 = view.sy(s.y[a]!);
    const x1 = view.sx(s.x[b]!);
    const y1 = view.sy(s.y[b]!);
    ctx.strokeStyle = `rgba(${rgbAt(s, i, b)}, ${alpha})`;
    ctx.beginPath();
    ctx.moveTo(x0 + (x1 - x0) * lo, y0 + (y1 - y0) * lo);
    ctx.lineTo(x0 + (x1 - x0) * hi, y0 + (y1 - y0) * hi);
    ctx.stroke();
  }
}

/** The light itself, standing at a reach along its path. */
function light(
  ctx: CanvasRenderingContext2D, view: View, s: Lines, i: number,
  head: Reach, alpha: number, px: number,
): void {
  const first = s.first[i]!;
  const n = s.count[i]!;
  const h = Math.min(n - 1, Math.max(0, head));
  const v = Math.min(n - 2, Math.floor(h));
  if (v < 0) return;
  const part = h - v;
  const cx = s.x[first + v]! + (s.x[first + v + 1]! - s.x[first + v]!) * part;
  const cy = s.y[first + v]! + (s.y[first + v + 1]! - s.y[first + v]!) * part;
  const ball = s.kind[i] === 1;
  const rgb = ball ? BONE_RGB : (ZONE_RGB[zoneAt(cx, cy)] ?? BONE_RGB);
  const r = ball ? px * 0.6 : px;
  const x = view.sx(cx);
  const y = view.sy(cy);
  ctx.fillStyle = `rgba(${rgb}, ${alpha * 0.22})`;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

function smooth(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

/** The whole of 2015-16's lights for this frame, under the shots. */
export function drawLights(f: Frame): void {
  const { ctx, view, st, data, dpr, remains } = f;
  if (st.act !== 3) return;
  const sec = st.phase * secondsFor(WINDOW_YEAR);
  const env = remains;
  if (env <= 0.002) return;
  const cf = data.crowdFile;
  const cs = cf ? data.crowd() : null;
  const c: Crowd | null = cf && cs ? crowdOf(cs, cf) : null;
  // The close: once the season's last possession is down, the floor is
  // taken up again, and what is left is what the record kept, the shots.
  const liftFrom = CROWD_SPANS_FROM_ONE.seasonTo + (c ? c.frames / HZ : 5) + 0.5;
  const liftTo = secondsFor(WINDOW_YEAR) - LIFT_REST - LIFT_SECONDS;
  const liftRoom = Math.max(0.001, liftTo - liftFrom);
  if (sec >= liftTo + LIFT_SECONDS) return;

  ctx.save();
  ctx.beginPath();
  ctx.rect(view.sx(COURT.x0), view.sy(COURT.y1),
    view.s(COURT.x1 - COURT.x0), view.s(COURT.y1 - COURT.y0));
  ctx.clip();

  // ONE: the possession every rendering opens on, the found game's own.
  const gm = data.game();
  const gf = data.gameFile;
  const spans = CROWD_SPANS_FROM_ONE;
  // It dims into the floor as the night's lights come up around it.
  // It is the first thing taken up in the close.
  const alone = (1 - 0.75 * smooth((sec - spans.nightFrom) / 8))
    * (1 - smooth((sec - liftFrom) / 3));
  if (gm && gf) {
    const pos = possessionFrames(gf);
    const sp = strokeSpans(gm, gf);
    const upto = Math.min(pos.f1, pos.f0 + windowOneClipSeconds(st.phase) * gf.hz);
    // The lights leave over the possession's last half second.
    const lit = Math.min(1, (pos.f1 - upto) / (gf.hz / 2));
    if (upto > pos.f0) {
      ctx.globalCompositeOperation = "lighter";
      for (const ballPass of [false, true]) {
        for (let i = 0; i < gm.n; i++) {
          if ((gm.kind[i] === 1) !== ballPass) continue;
          const at0 = sp.start[i]!;
          if (at0 >= upto || at0 + sp.dur[i]! <= pos.f0) continue;
          const from = strokeReach(gm, i, pos.f0 - at0);
          const head = strokeReach(gm, i, upto - at0);
          ctx.globalAlpha = env * alone;
          line(ctx, view, gm, i, head, from, 0.5, 2);
          if (lit > 0) {
            const tail = strokeReach(gm, i, Math.max(pos.f0, upto - TAIL_FRAMES) - at0);
            line(ctx, view, gm, i, head, tail, TAIL_ALPHA * lit, 3);
            light(ctx, view, gm, i, head, lit, LIGHT_ONE_PX);
          }
        }
      }
      ctx.globalCompositeOperation = "source-over";
    }
  }

  // THE NIGHT AND THE SEASON: the crowd. What has finished is kept as a
  // floor of thin lines; what is being laid carries its light.
  if (c) {
    const dw = Math.max(1, Math.round(view.width * dpr));
    const dh = Math.max(1, Math.round(view.height * dpr));
    const geom = `${Math.round(view.width)}x${Math.round(view.height)}|${dpr}`;
    const whole = (cx: CanvasRenderingContext2D, cv: number): void => {
      for (let i = c.first[cv]!; i < c.first[cv]! + c.count[cv]!; i++) {
        line(cx, view, c.s, i, WHOLE_STROKE, STROKE_START, LAID_ALPHA, LAID_PX);
      }
    };
    /** Cut one possession's paths out of a surface. */
    const cut = (cx: CanvasRenderingContext2D, cv: number): void => {
      cx.lineCap = "round";
      cx.lineJoin = "round";
      cx.lineWidth = LIFT_PX;
      cx.strokeStyle = "#000";
      for (let i = c.first[cv]!; i < c.first[cv]! + c.count[cv]!; i++) {
        const first = c.s.first[i]!;
        const n = c.s.count[i]!;
        if (n < 2) continue;
        cx.beginPath();
        cx.moveTo(view.sx(c.s.x[first]!), view.sy(c.s.y[first]!));
        for (let k = 1; k < n; k++) cx.lineTo(view.sx(c.s.x[first + k]!), view.sy(c.s.y[first + k]!));
        cx.stroke();
      }
    };
    for (const layer of CROWD_LAYERS) {
      const laid = layerLaid(c, layer, spans, sec);
      if (laid.started === 0) continue;
      const n = layer === "night" ? c.night.length : c.season;
      // Where the lift has got to in this layer's order: possessions whose
      // light has finished its run are `lifted`, and `lifting` have begun.
      const at = sec >= liftFrom ? (sec - liftFrom) / liftRoom * n : -1;
      const done = sec >= liftFrom + LIFT_SECONDS
        ? (sec - LIFT_SECONDS - liftFrom) / liftRoom * n : -1;
      const lifting = Math.min(n, Math.floor(at) + 1);
      const lifted = Math.min(n, Math.floor(done) + 1);
      if (lifted >= n && n > 0) continue;
      const liftSteps = Math.floor(Math.max(0, lifted) / LIFT_STEP);
      const steps = Math.floor(laid.done / LIGHT_STEP);
      const baseKey = `field.lights.${layer}|${c.s.n}|${geom}`;
      const base = (cx: CanvasRenderingContext2D, a: number, b: number): void => {
        for (let j = a; j < b; j++) whole(cx, canvasAt(c, layer, j));
      };
      ctx.globalAlpha = Math.min(1, env * FLOOR_ALPHA);
      if (liftSteps > 0) {
        // The whole floor of this layer with the first possessions cut out
        // of it, a step at a time: a surface that only ever has cuts added.
        const left = prefixSurface(
          `field.lights.lift.${layer}|${c.s.n}|${geom}`, liftSteps, dw, dh, dpr, LIFT_STEP,
          (cx, a, b) => {
            if (a === 0) {
              const all = Math.floor(n / LIGHT_STEP);
              const floor = prefixSurface(baseKey, all, dw, dh, dpr, LIGHT_STEP, base);
              if (floor) cx.drawImage(floor, 0, 0, view.width, view.height);
              for (let j = all * LIGHT_STEP; j < n; j++) whole(cx, canvasAt(c, layer, j));
            }
            cx.globalCompositeOperation = "destination-out";
            for (let j = a; j < Math.min(b, n); j++) cut(cx, canvasAt(c, layer, j));
            cx.globalCompositeOperation = "source-over";
          });
        if (left) ctx.drawImage(left, 0, 0, view.width, view.height);
      } else {
        const floor = prefixSurface(baseKey, steps, dw, dh, dpr, LIGHT_STEP, base);
        if (floor) ctx.drawImage(floor, 0, 0, view.width, view.height);
        for (let j = steps * LIGHT_STEP; j < laid.done; j++) whole(ctx, canvasAt(c, layer, j));
      }
      // The lights that are taking paths up, each at its place along its own.
      if (lifting > 0) {
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = env;
        for (let j = Math.max(0, lifted); j < lifting; j++) {
          const u = (sec - (liftFrom + liftRoom * (j / n))) / LIFT_SECONDS;
          if (!(u > 0 && u < 1)) continue;
          const cv = canvasAt(c, layer, j);
          const lit = Math.min(1, u * 6, (1 - u) * 6);
          for (let i = c.first[cv]!; i < c.first[cv]! + c.count[cv]!; i++) {
            light(ctx, view, c.s, i, strokeReach(c.s, i, u * c.frames), lit, LIGHT_CROWD_PX);
          }
        }
        ctx.globalCompositeOperation = "source-over";
      }
      for (const { at, frames } of laid.live) {
        const cv = canvasAt(c, layer, at);
        // A light leaves over its possession's last half second.
        const lit = Math.min(1, (c.frames - frames) / 12);
        for (let i = c.first[cv]!; i < c.first[cv]! + c.count[cv]!; i++) {
          const head = strokeReach(c.s, i, frames);
          ctx.globalCompositeOperation = "source-over";
          ctx.globalAlpha = Math.min(1, env * FLOOR_ALPHA);
          line(ctx, view, c.s, i, head, STROKE_START, LAID_ALPHA, LAID_PX);
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = env;
          line(ctx, view, c.s, i, head, strokeReach(c.s, i, frames - TAIL_FRAMES),
            TAIL_ALPHA * lit, LAID_PX);
          light(ctx, view, c.s, i, head, lit, LIGHT_CROWD_PX);
        }
      }
      ctx.globalCompositeOperation = "source-over";
    }
  }
  ctx.restore();
}
