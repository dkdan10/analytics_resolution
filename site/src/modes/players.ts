/**
 * THE PLAYERS: ten bodies and the ball, drawn as bodies.
 *
 * For 89 days the tracking feed held where every player and the ball were,
 * 25 times a second. The paint ships 249 five-second scenes of it, each the
 * run-up to one shot the record also filed. This file plays a scene as what
 * it is: five attackers, five defenders and a ball moving on the floor.
 *
 * Nothing here is invented. A body stands on its stored path at the stored
 * time (`game.ts:strokeReach`, the walk every stroke shares). Which five are
 * attacking is read from the shipped bytes, not assumed: the feed lists one
 * team's five and then the other's, the shooter is the body nearest the ball
 * when it leaves, and a scene is used only if the release measurement for
 * that same shot (`window_measures.bin`) names a nearest defender who is a
 * body of the OTHER five. Scenes that fail that are not played.
 */

import type { Measures, PaintFile, Season, Strokes } from "../data";
import { strokeReach } from "../game";
import { BONE_RGB } from "../palette";
import { COURT, type View } from "../plate";
import { WINDOW_BEATS, WINDOW_DURATION_SECONDS, WINDOW_ONE_LEAD_SECONDS } from "../window-score";
import { drawSlug } from "../inscription";
import { windowBaseClock } from "./fieldlayer";
import type { Frame } from "./types";

/** The columns a body's position is read from: the paint's, the game's and
 *  the slate's stroke tables all carry them. */
export interface Paths {
  first: Uint32Array;
  count: Uint16Array;
  x: Int16Array;
  y: Int16Array;
  dt: Uint16Array;
}

/** A body's radius in court tenths: about a foot, a shoulder's half-width,
 *  so the discs are the players at the scale the floor is drawn in. */
export const BODY_R = 10;
/** The ball's radius in court tenths: a little over its true 0.39 ft, so it
 *  is still a visible dot on a small window. */
export const BALL_R = 4.5;
/** How much of its recent path a body trails, in feed frames. */
const TRAIL_FRAMES = 28;
/** How near, in court tenths, a scene's shooter and defender must stand to
 *  the release measurement's two ends for the two to be one shot. */
const SAME_SHOT_TENTHS = 10;

export type BodyRole = "offence" | "defence" | "plain" | "ball";

/** Where stroke `i`'s body is `frames` after its first vertex. */
export function bodyAt(s: Paths, i: number, frames: number): { x: number; y: number } {
  const reach = strokeReach(s, i, frames);
  const first = s.first[i]!;
  const k = Math.min(s.count[i]! - 1, Math.floor(reach));
  const u = reach - k;
  const a = first + k;
  if (!(u > 0)) return { x: s.x[a]!, y: s.y[a]! };
  const b = a + 1;
  return { x: s.x[a]! + (s.x[b]! - s.x[a]!) * u, y: s.y[a]! + (s.y[b]! - s.y[a]!) * u };
}

/** One body, at a place. Attackers are solid, defenders open, the ball a
 *  small bright dot with a dark edge so it reads over the hand holding it. */
export function drawBody(
  ctx: CanvasRenderingContext2D,
  view: View,
  x: number,
  y: number,
  role: BodyRole,
  alpha: number,
  size = 1,
): void {
  if (alpha <= 0.01) return;
  const px = view.sx(x);
  const py = view.sy(y);
  if (role === "ball") {
    const r = Math.max(2.5, view.s(BALL_R) * size);
    ctx.beginPath();
    ctx.arc(px, py, r + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(8, 8, 8, ${alpha * 0.9})`;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
    ctx.fill();
    return;
  }
  const r = Math.max(4, view.s(BODY_R) * size);
  ctx.beginPath();
  ctx.arc(px, py, r, 0, Math.PI * 2);
  if (role === "defence") {
    ctx.fillStyle = `rgba(8, 8, 8, ${alpha * 0.55})`;
    ctx.fill();
    ctx.lineWidth = Math.max(1.5, r * 0.22);
    ctx.strokeStyle = `rgba(${BONE_RGB}, ${alpha * 0.95})`;
    ctx.stroke();
  } else {
    ctx.fillStyle = `rgba(${BONE_RGB}, ${alpha * (role === "plain" ? 0.8 : 0.92)})`;
    ctx.fill();
  }
}

/** The stretch of its path a body has just covered, as a thin line. */
export function drawTrail(
  ctx: CanvasRenderingContext2D,
  view: View,
  s: Paths,
  i: number,
  frames: number,
  alpha: number,
  length: number = TRAIL_FRAMES,
): void {
  if (alpha <= 0.01 || !(frames > 0)) return;
  const first = s.first[i]!;
  const to = strokeReach(s, i, frames);
  const from = strokeReach(s, i, Math.max(0, frames - length));
  if (!(to > from)) return;
  const at = (reach: number): [number, number] => {
    const k = Math.min(s.count[i]! - 1, Math.floor(reach));
    const u = reach - k;
    const a = first + k;
    if (!(u > 0)) return [view.sx(s.x[a]!), view.sy(s.y[a]!)];
    return [
      view.sx(s.x[a]! + (s.x[a + 1]! - s.x[a]!) * u),
      view.sy(s.y[a]! + (s.y[a + 1]! - s.y[a]!) * u),
    ];
  };
  ctx.beginPath();
  const [x0, y0] = at(from);
  ctx.moveTo(x0, y0);
  for (let k = Math.floor(from) + 1; k <= Math.floor(to); k++) {
    ctx.lineTo(view.sx(s.x[first + k]!), view.sy(s.y[first + k]!));
  }
  const [x1, y1] = at(to);
  ctx.lineTo(x1, y1);
  ctx.lineWidth = Math.max(1.25, view.s(1.6));
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = `rgba(${BONE_RGB}, ${alpha})`;
  ctx.stroke();
}

/** Keep what follows on the half court: a body beyond the centre line is in
 *  the data, but the floor drawn here ends there. */
export function clipToCourt(ctx: CanvasRenderingContext2D, view: View): void {
  ctx.beginPath();
  ctx.rect(view.sx(COURT.x0), view.sy(COURT.y1),
    view.s(COURT.x1 - COURT.x0), view.s(COURT.y1 - COURT.y0));
  ctx.clip();
}

// --- scenes ------------------------------------------------------------------

/** One paint canvas read as a play: who is where, who shoots, who is nearest. */
export interface Scene {
  canvas: number;
  /** Calendar days since the window opened (the release measurements' scale). */
  day: number;
  date: string;
  /** Stroke index per body slot: slots 0-4 are one team, 5-9 the other. */
  bodies: Int32Array;
  ball: number;
  /** Feed frames from the scene's first instant to the release. */
  frames: number;
  /** Body slots of the shooter and of the record's nearest defender. */
  shooter: number;
  defender: number;
  /** Index of this shot's release measurement in `window_measures.bin`. */
  measure: number;
}

let sceneCache = new WeakMap<object, Scene[]>();
let programmeCache = new WeakMap<object, SceneSlot[]>();

function framesOf(s: Paths, i: number): number {
  let frames = 0;
  const first = s.first[i]!;
  for (let k = 1; k < s.count[i]!; k++) frames += s.dt[first + k]!;
  return frames;
}

/** Every scene that can be played as two teams, in canvas order. */
export function scenesOf(s: Strokes, paint: PaintFile, m: Measures): Scene[] {
  const have = sceneCache.get(s);
  if (have) return have;
  // The release measurements, by calendar day, to find each scene's own.
  const byDay = new Map<number, number[]>();
  for (let i = 0; i < m.n; i++) {
    const d = m.day[i]!;
    let list = byDay.get(d);
    if (!list) byDay.set(d, list = []);
    list.push(i);
  }
  const byCanvas = new Map<number, number[]>();
  for (let i = 0; i < s.n; i++) {
    const c = s.canvas[i]!;
    let list = byCanvas.get(c);
    if (!list) byCanvas.set(c, list = []);
    list.push(i);
  }
  const whole = Math.round(paint.stroke_seconds * 25);
  const out: Scene[] = [];
  for (const [canvas, strokes] of [...byCanvas].sort((a, b) => a[0] - b[0])) {
    const bodies = new Int32Array(10).fill(-1);
    let ball = -1;
    let ok = strokes.length === 11;
    let frames = 0;
    for (const i of strokes) {
      const span = framesOf(s, i);
      frames = Math.max(frames, span);
      if (s.kind[i] === 1) {
        if (ball >= 0) ok = false;
        ball = i;
      } else {
        const slot = s.body[i]!;
        if (slot > 9 || bodies[slot]! >= 0) ok = false;
        else bodies[slot] = i;
      }
    }
    // A scene whose every path runs the whole span: a path cut by a gap in the
    // feed ships as a shorter stroke with no start time, and cannot be placed.
    if (!ok || ball < 0 || bodies.includes(-1)) continue;
    if (Math.abs(frames - whole) > 1) continue;
    if (strokes.some((i) => framesOf(s, i) !== frames)) continue;

    const end = (i: number): { x: number; y: number } => {
      const v = s.first[i]! + s.count[i]! - 1;
      return { x: s.x[v]!, y: s.y[v]! };
    };
    const b = end(ball);
    let shooter = 0;
    let best = Infinity;
    for (let slot = 0; slot < 10; slot++) {
      const p = end(bodies[slot]!);
      const d = Math.hypot(p.x - b.x, p.y - b.y);
      if (d < best) {
        best = d;
        shooter = slot;
      }
    }
    const sp = end(bodies[shooter]!);
    const dayIndex = s.day[strokes[0]!]!;
    const day = paint.day_offsets[dayIndex] ?? -1;
    let measure = -1;
    best = SAME_SHOT_TENTHS;
    for (const i of byDay.get(day) ?? []) {
      const d = Math.hypot(m.x[i]! - sp.x, m.y[i]! - sp.y);
      if (d <= best) {
        best = d;
        measure = i;
      }
    }
    if (measure < 0) continue;
    let defender = -1;
    best = SAME_SHOT_TENTHS;
    for (let slot = 0; slot < 10; slot++) {
      if (slot === shooter) continue;
      const p = end(bodies[slot]!);
      const d = Math.hypot(p.x - m.dx[measure]!, p.y - m.dy[measure]!);
      if (d <= best) {
        best = d;
        defender = slot;
      }
    }
    // The record's nearest defender has to be one of the other five, or the
    // two halves of the body list are not the two teams in this scene.
    if (defender < 0 || (defender < 5) === (shooter < 5)) continue;
    out.push({
      canvas, day, date: paint.day_dates[dayIndex] ?? "", bodies, ball, frames,
      shooter, defender, measure,
    });
  }
  sceneCache.set(s, out);
  return out;
}

/** A scene and when it plays, in seconds of the window. */
export interface SceneSlot {
  scene: Scene;
  /** The window second its first frame is shown. */
  at: number;
  /** Seconds from the release until the next scene takes the floor. */
  after: number;
}

/** Seconds a scene of the night, and of the season, holds the floor. */
const NIGHT_SLOT_SECONDS = 8;
const SEASON_SLOT_SECONDS = 7;
/** Seconds before the close in which no new scene starts. */
const SEASON_SLOT_CLEAR = 1.5;

/**
 * Which scene plays when: a function of the data alone.
 *
 * The first is the one shot every rendering opens the window on: the night's
 * longest attempt, run on the clip clock THE PLATE and THE HAND share. The
 * rest of that night's scenes follow through the night beat. Through the
 * season beat each slot takes the latest scene the calendar has reached that
 * has not played yet, so the dates on the floor and the date on the label
 * agree.
 */
export function sceneProgramme(
  s: Strokes, paint: PaintFile, m: Measures, season: Season, nightDay: number,
): SceneSlot[] {
  const have = programmeCache.get(s);
  if (have) return have;
  const scenes = scenesOf(s, paint, m);
  const out: SceneSlot[] = [];
  const hz = 25;
  const used = new Set<number>();
  const beat = (id: string): { from: number; to: number } => {
    const b = WINDOW_BEATS.find((x) => x.id === id)!;
    return { from: b.from * WINDOW_DURATION_SECONDS, to: b.to * WINDOW_DURATION_SECONDS };
  };
  const one = beat("one");
  const night = beat("night");
  const seasonBeat = beat("season");

  const ofNight = scenes.filter((sc) => sc.day === nightDay);
  const reach = (sc: Scene): number => Math.hypot(m.x[sc.measure]!, m.y[sc.measure]!);
  const hero = [...(ofNight.length ? ofNight : scenes)].sort((a, b) => reach(b) - reach(a))[0];
  if (!hero) {
    programmeCache.set(s, out);
    return out;
  }
  used.add(hero.canvas);
  out.push({
    scene: hero,
    at: WINDOW_ONE_LEAD_SECONDS,
    after: one.to - WINDOW_ONE_LEAD_SECONDS - hero.frames / hz,
  });
  // The night's scenes are centred in its beat, one straight after another.
  const nightScenes = Math.min(ofNight.length - 1,
    Math.floor((night.to - night.from) / NIGHT_SLOT_SECONDS));
  let at = night.from + (night.to - night.from - nightScenes * NIGHT_SLOT_SECONDS) / 2;
  for (const sc of ofNight) {
    if (used.has(sc.canvas) || at + NIGHT_SLOT_SECONDS > night.to + 1e-6) continue;
    used.add(sc.canvas);
    out.push({ scene: sc, at, after: NIGHT_SLOT_SECONDS - sc.frames / hz });
    at += NIGHT_SLOT_SECONDS;
  }
  for (at = seasonBeat.from; at + SEASON_SLOT_SECONDS <= seasonBeat.to - SEASON_SLOT_CLEAR + 1e-6;
    at += SEASON_SLOT_SECONDS) {
    const release = at + paint.stroke_seconds;
    const clock = windowBaseClock(release / WINDOW_DURATION_SECONDS, season);
    const reached = clock ? clock.dayFrac : 0;
    let pick: Scene | null = null;
    for (const sc of scenes) {
      if (used.has(sc.canvas) || sc.day === nightDay) continue;
      const better = pick === null
        || (sc.day <= reached
          ? pick.day > reached || sc.day > pick.day
          : pick.day > reached && sc.day < pick.day);
      if (better) pick = sc;
    }
    if (!pick) break;
    used.add(pick.canvas);
    out.push({ scene: pick, at, after: SEASON_SLOT_SECONDS - pick.frames / hz });
  }
  programmeCache.set(s, out);
  return out;
}

/** Empties what this file remembers. Nothing drawn depends on it. */
export function clearPlayerCaches(): void {
  sceneCache = new WeakMap();
  programmeCache = new WeakMap();
}

/** Where a slot stands at a window second. */
export interface ScenePlay {
  slot: SceneSlot;
  /** Feed frames into the scene, held at the release once it is reached. */
  frames: number;
  /** 0 until the release, then 0..1 across what follows it. */
  after: number;
  /** The scene's own envelope: up as it opens, down as it gives way. */
  alpha: number;
}

const smooth = (x: number): number => {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
};

/** Seconds a scene takes to come up, and to go. */
const SCENE_IN_SECONDS = 0.6;
const SCENE_OUT_SECONDS = 0.8;
/** How long before its first frame the opening scene stands on the floor,
 *  still, while the season before it recedes. */
const HERO_STAND_SECONDS = 1.6;

/** The scenes on the floor at window second `sec` (two while one gives way). */
export function scenesAt(programme: SceneSlot[], sec: number): ScenePlay[] {
  const out: ScenePlay[] = [];
  for (let k = 0; k < programme.length; k++) {
    const slot = programme[k]!;
    const lead = k === 0 ? HERO_STAND_SECONDS : 0;
    const release = slot.at + slot.scene.frames / 25;
    const end = release + slot.after;
    if (sec < slot.at - lead || sec >= end) continue;
    const up = smooth((sec - (slot.at - lead)) / SCENE_IN_SECONDS);
    const down = smooth((end - sec) / SCENE_OUT_SECONDS);
    out.push({
      slot,
      frames: Math.min(slot.scene.frames, Math.max(0, (sec - slot.at) * 25)),
      after: sec <= release ? 0 : Math.min(1, (sec - release) / slot.after),
      alpha: Math.min(up, down),
    });
  }
  return out;
}

export interface SceneLook {
  /** 0..1: how far the eight bodies not in the measurement, and the ball,
   *  have stood down, leaving the shooter and the nearest defender. */
  standDown?: number;
  /** Draw the shooter's ring once the ball has left. */
  ring?: boolean;
  /** 0..1: how far the shooter and the defender have drawn down toward the
   *  two ends of the line measured between them. */
  settle?: number;
}

/** One scene at one instant: trails, then the bodies, then the ball. */
export function drawScene(
  ctx: CanvasRenderingContext2D,
  view: View,
  s: Strokes,
  play: ScenePlay,
  alpha: number,
  look: SceneLook = {},
): void {
  const a = alpha * play.alpha;
  if (a <= 0.01) return;
  const { scene } = play.slot;
  const rest = 1 - smooth(look.standDown ?? 0);
  const attacking = scene.shooter < 5;
  ctx.save();
  clipToCourt(ctx, view);
  for (let slot = 0; slot < 10; slot++) {
    const involved = slot === scene.shooter || slot === scene.defender;
    drawTrail(ctx, view, s, scene.bodies[slot]!, play.frames,
      a * (involved ? 0.4 : 0.4 * rest) * (1 - play.after));
  }
  drawTrail(ctx, view, s, scene.ball, play.frames, a * 0.55 * rest * (1 - play.after), 14);
  // Defenders first, so an attacker is never hidden under the ring guarding it.
  for (const side of [false, true]) {
    for (let slot = 0; slot < 10; slot++) {
      if (((slot < 5) === attacking) !== side) continue;
      const involved = slot === scene.shooter || slot === scene.defender;
      const p = bodyAt(s, scene.bodies[slot]!, play.frames);
      drawBody(ctx, view, p.x, p.y, side ? "offence" : "defence", a * (involved ? 1 : rest),
        involved ? 1 - 0.62 * smooth(look.settle ?? 0) : 1);
    }
  }
  const b = bodyAt(s, scene.ball, play.frames);
  drawBody(ctx, view, b.x, b.y, "ball", a * rest);
  if (look.ring && play.after > 0) {
    // The instant the ball leaves, marked where the shooter stands.
    const p = bodyAt(s, scene.bodies[scene.shooter]!, play.frames);
    const u = Math.min(1, play.after * play.slot.after / 1.2);
    const r = view.s(BODY_R) * (1.2 + 2.4 * smooth(u));
    ctx.beginPath();
    ctx.arc(view.sx(p.x), view.sy(p.y), r, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = `rgba(${BONE_RGB}, ${a * 0.8 * (1 - u)})`;
    ctx.stroke();
  }
  ctx.restore();
}

// --- the opening play --------------------------------------------------------

/**
 * A small COUNT, spelled, as a wall label reads. It formats a number an
 * artifact supplies; it never supplies one.
 */
const WORDS = ["ZERO", "ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN",
  "EIGHT", "NINE", "TEN", "ELEVEN", "TWELVE"];

export function spell(n: number): string {
  return WORDS[n] ?? String(n);
}

/** The scenes this frame's data can play, or null before the paint is in. */
export function programmeOf(f: Frame): { strokes: Strokes; programme: SceneSlot[] } | null {
  const { data, st } = f;
  const strokes = data.strokes();
  const m = data.measures();
  const season = st.year === null ? undefined : data.byYear.get(st.year);
  const sf = data.slateFile;
  if (!strokes || !data.paint || !m || !season || !sf) return null;
  return { strokes, programme: sceneProgramme(strokes, data.paint, m, season, sf.day) };
}

/**
 * How every rendering that has no tracked motion of its own opens 2015-16:
 * the one shot, played once as the cameras held it, while the season before
 * recedes. The shooter is ringed the instant the ball leaves, which is the
 * only instant of these five seconds the shot record keeps.
 */
export function drawOpeningPlay(f: Frame, captionY: number, carryOn = false): void {
  const { ctx, view, st, data, remains } = f;
  if (st.act !== 3 || !data.paint) return;
  const one = WINDOW_BEATS.find((b) => b.id === "one")!;
  if (!carryOn && st.phase >= one.to) return;
  const floor = programmeOf(f);
  const hero = floor?.programme[0];
  if (!floor || !hero) return;
  const sec = st.phase * WINDOW_DURATION_SECONDS;
  // `carryOn`: the scenes go on through the night and the season, each ending
  // in its ring, for a rendering whose marks are the shots themselves.
  for (const play of scenesAt(carryOn ? floor.programme : [hero], sec)) {
    drawScene(ctx, view, floor.strokes, play, remains, {
      standDown: (play.after - 0.25) / 0.6,
      ring: true,
    });
    if (play.slot !== hero) continue;
    drawSlug(ctx, view, [
      `THE ${spell(Math.round(data.paint.stroke_seconds))} SECONDS BEFORE ONE SHOT · AS THE CAMERAS TRACKED THEM`,
      "SOLID: THE TEAM WITH THE BALL · OPEN: THE TEAM DEFENDING",
    ], { x: 0, y: captionY }, remains * play.alpha * 0.75, "voice");
  }
}

// --- the one possession, on the game's own paths ------------------------------

/** The columns of the found game's stroke table read here. */
interface GamePaths extends Paths {
  n: number;
  kind: Uint8Array;
}

/**
 * The bodies of the one possession THE PLATE and THE HAND draw from the found
 * game, standing at the head of the lines being laid. The game's table does
 * not say which five are which, so every body is drawn alike.
 *
 * `clipSeconds` is `window-score.ts:windowOneClipSeconds`: nothing through the
 * lead, then one for one. The bodies come up standing on the clip's first
 * frame as the lead ends, and stand down once the ball has left.
 */
export function drawClipBodies(
  ctx: CanvasRenderingContext2D,
  view: View,
  gm: GamePaths,
  starts: ArrayLike<number>,
  durations: ArrayLike<number>,
  clip: { f0: number; f1: number },
  hz: number,
  windowSeconds: number,
  alpha: number,
): void {
  const clipSeconds = Math.max(0, windowSeconds - WINDOW_ONE_LEAD_SECONDS);
  const length = (clip.f1 - clip.f0) / hz;
  const up = smooth((windowSeconds - (WINDOW_ONE_LEAD_SECONDS - HERO_STAND_SECONDS))
    / SCENE_IN_SECONDS);
  const down = 1 - smooth((clipSeconds - length - 0.4) / 1.6);
  const a = alpha * Math.min(up, down);
  if (a <= 0.01) return;
  const frame = Math.min(clip.f1, clip.f0 + clipSeconds * hz);
  ctx.save();
  clipToCourt(ctx, view);
  for (const ballPass of [false, true]) {
    for (let i = 0; i < gm.n; i++) {
      if ((gm.kind[i] === 1) !== ballPass) continue;
      const at0 = starts[i]!;
      if (at0 > frame || at0 + durations[i]! < frame) continue;
      const p = bodyAt(gm, i, frame - at0);
      drawBody(ctx, view, p.x, p.y, ballPass ? "ball" : "plain", a);
    }
  }
  ctx.restore();
}
