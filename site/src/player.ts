/**
 * The player: a panel of controls over the full work's own canvas.
 *
 * It holds no canvas context and draws nothing. The frame on screen is the
 * full work's, drawn by the same call from the same clock; the panel pauses
 * that clock, moves it, and chooses what draws it. The choice is one of six:
 * the TOUR, which gives each stretch of the loop to a different rendering in
 * turn (`tour.ts`), or one of the five renderings held for the whole loop.
 *
 * ONLY A NAME CHANGES THE RENDERING. A rendering's name holds that rendering
 * at the same instant of the loop; TOUR lets the tour go on from the same
 * instant. Every other control that moves the clock (the scrub, the steps,
 * the arrows, Home and End) first holds the rendering on screen when the
 * gesture begins, so moving through the loop changes when the picture is and
 * never how it is drawn. Pause does not hold anything.
 *
 * `update` runs on every frame, so it writes the DOM only when a value it
 * shows has changed.
 */

import type { Loaded } from "./data";
import { MODE_TITLES, modeAt, ROTATION_PASSES, rotationModes, type ModeId } from "./modes";
import {
  fmt,
  keyLine,
  Navigator,
  SCRUB_COARSE_S,
  SCRUB_STEP_S,
  windowSubStops,
} from "./navigator";
import { GROUND } from "./palette";
import {
  LOOP_END_GUARD_S,
  passLocal,
  STOP_TOLERANCE_S,
  stepFrom,
  toPass,
  wrapLoop,
} from "./route";
import { ACT_TITLES, stateAt, WINDOW_YEAR, type Schedule } from "./timeline";

/** What the panel moves: the full work's clock, and which rendering draws it. */
export interface PlayerTransport {
  seek(seconds: number): void;
  togglePause(): void;
  isPaused(): boolean;
  position(): number;
  /** The rendering held for the whole loop, or null while the tour plays. */
  pinned(): ModeId | null;
  /** Hold a rendering, or give the loop back to the tour with null. */
  pin(id: ModeId | null): void;
}

/**
 * How long, in milliseconds, a dragged pointer rests on the scrub before the
 * picture follows it; a release always commits.
 *
 * The constructor writes it to `document.body.dataset.dwell`, and every move
 * reads it back from there, so the rule can be changed from the console with
 * no rebuild: zero follows every move, and `Infinity` follows on release only.
 */
export const SCRUB_DWELL_MS = 120;

/** The group's heading, which also names it. */
const HEADING = "RENDERING";
/** The first choice: no rendering held. */
const TOUR = "TOUR";
/** The keys, said in the rail's own words for them, each key with its word,
 *  set as the rail sets its own lines: a narrow panel breaks only between
 *  them, and the break stands for the separator it replaces. */
const KEY_LINE = ["SPACE PAUSE", "←→ SCRUB", ", . STOPS", "T TOUR", "H NEXT RENDERING"];

/** The plate's ground as three channels, so the panel's ground can carry an
 *  alpha of its own. Parsed from `palette.ts:GROUND` the way the shots probe
 *  parses it, so the panel cannot drift from the plate. */
function groundChannels(hex: string): string {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ");
}

/** A rendering's name in capitals, and the same without its article, which
 *  the docked panel and the tour's own line use where room is short. */
function nameOf(id: ModeId): { full: string; article: string; short: string } {
  const full = MODE_TITLES[id].toUpperCase();
  const m = /^(THE )(.*)$/.exec(full);
  return m ? { full, article: m[1]!, short: m[2]! } : { full, article: "", short: full };
}

/** A press that does `fn`. A press from a pointer leaves no focus behind, so
 *  Space goes on meaning pause rather than pressing the last thing clicked. */
function onPress(el: HTMLButtonElement, fn: () => void): void {
  el.addEventListener("click", (e) => {
    fn();
    if (e.detail !== 0) el.blur();
  });
}

function part(tag: string, className: string, text = ""): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  el.textContent = text;
  return el;
}

export class Player {
  private readonly loop: number;
  private readonly play: HTMLButtonElement;
  private readonly clock: HTMLElement;
  private readonly season: HTMLElement;
  private readonly scrubEl: HTMLElement;
  private readonly fill: HTMLElement;
  private readonly handle: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly tipTime: HTMLElement;
  private readonly tipWhere: HTMLElement;
  /** The tour's own line: which rendering it is on now. */
  private readonly tourNow: HTMLElement;
  /** The six choices, the tour (null) first, then the renderings in the order
   *  the tour counts them. */
  private readonly choices: { id: ModeId | null; el: HTMLButtonElement }[] = [];
  /** The lines under the season: the act, and the stop inside the window. */
  private readonly titleLines: HTMLElement[] = [];
  /** The instant under a dragged pointer, while a drag is in progress: the
   *  clock, the fill and the title show it in place of the transport's
   *  position. */
  private dragLocal: number | null = null;
  private restTimer: number | undefined;
  private shownAt = "";
  private shownClock = "";
  private shownSecond = Number.NaN;
  private shownPaused: boolean | null = null;
  private shownChoice = "";
  private shownSeason = "";
  private readonly shownTitle: string[] = [];
  private shownTip = "";

  constructor(
    root: HTMLElement,
    private readonly schedule: Schedule,
    private readonly data: Loaded,
    private readonly transport: PlayerTransport,
  ) {
    this.loop = schedule.duration;
    root.style.setProperty("--player-ground", groundChannels(GROUND));
    document.body.dataset.dwell = String(SCRUB_DWELL_MS);

    // The heading is hidden from assistive technology because the group it
    // heads carries the same word as its name.
    const heading = root.querySelector<HTMLElement>("#player-heading")!;
    heading.textContent = HEADING;
    heading.setAttribute("aria-hidden", "true");
    root.querySelector<HTMLElement>("#player-keys")!.replaceChildren(keyLine(KEY_LINE));

    // The choices: TOUR, then the renderings by the names the piece gives
    // them, in the order the tour counts them; THE STACK is in no pass, so it
    // has no name here. A radio group: one tab stop, the arrows move between
    // the choices and choose as they go, and the one checked is the choice,
    // not whatever happens to be on screen. The rendering on screen carries
    // `data-showing`, which the stylesheet marks.
    const modes = root.querySelector<HTMLElement>("#player-modes")!;
    modes.setAttribute("aria-label", HEADING);
    const radio = (id: ModeId | null): HTMLButtonElement => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", "false");
      b.dataset.choice = id ?? "tour";
      b.tabIndex = -1;
      onPress(b, () => this.choose(id));
      modes.append(b);
      this.choices.push({ id, el: b });
      return b;
    };
    const tour = radio(null);
    this.tourNow = part("span", "player-now");
    tour.append(part("span", "player-name", TOUR), this.tourNow);
    for (const id of rotationModes()) {
      const n = nameOf(id);
      const name = part("span", "player-name");
      name.append(part("span", "player-the", n.article), n.short);
      radio(id).append(name);
    }
    modes.addEventListener("keydown", (e) => {
      // A chord is the browser's: with a modifier the arrows are its own
      // shortcuts, going back a page among them.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1
        : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
      if (dir === 0) return;
      e.preventDefault();
      // Nothing held: each choice may be a seek, and the player's keys answer
      // one press at a time.
      if (e.repeat) return;
      const n = this.choices.length;
      const at = Math.max(0, this.choices.findIndex((c) => c.el === document.activeElement));
      const to = this.choices[(at + dir + n) % n]!;
      this.choose(to.id);
      to.el.focus();
    });

    // The rail's glyphs and spoken names, so the panel says nothing new.
    const button = (id: string, glyph: string, name: string): HTMLButtonElement => {
      const b = root.querySelector<HTMLButtonElement>(id)!;
      b.textContent = glyph;
      b.title = name;
      b.setAttribute("aria-label", name);
      return b;
    };
    const prev = button("#player-prev", "◀◀", "previous stop");
    this.play = button("#player-play", "❚❚", "pause or resume");
    const next = button("#player-next", "▶▶", "next stop");
    prev.title = "previous stop (,)";
    next.title = "next stop (.)";
    this.play.title = "pause or resume (Space)";
    this.play.setAttribute("aria-keyshortcuts", "Space");
    onPress(prev, () => this.step(false));
    onPress(this.play, () => this.togglePause());
    onPress(next, () => this.step(true));

    // The scrub: one loop, with the window's stretch marked on it and the
    // first and last seasons at its ends, every label read from the record.
    const scrub = root.querySelector<HTMLElement>("#player-scrub")!;
    this.scrubEl = scrub;
    const track = part("div", "scrub-track");
    const seasons = data.seasons;
    const w = schedule.byYear.get(WINDOW_YEAR);
    if (w) {
      const band = part("div", "scrub-band");
      band.style.left = `${(w.start / this.loop) * 100}%`;
      band.style.width = `${(w.duration / this.loop) * 100}%`;
      track.append(band);
    }
    this.fill = part("div", "scrub-fill");
    this.handle = part("div", "scrub-handle");
    track.append(this.fill, this.handle);
    const ends = part("div", "scrub-ends");
    ends.append(
      part("span", "scrub-first", seasons[0]?.season ?? ""),
      part("span", "scrub-last", seasons[seasons.length - 1]?.season ?? ""),
    );
    this.tipTime = part("span", "");
    this.tipTime.id = "player-tip-time";
    this.tipWhere = part("span", "");
    this.tipWhere.id = "player-tip-where";
    this.tip = part("div", "scrub-tip");
    this.tip.append(this.tipTime, this.tipWhere);
    this.tip.hidden = true;
    scrub.replaceChildren(track, ends, this.tip);
    if (w) {
      const mark = part("div", "scrub-mark", data.byYear.get(WINDOW_YEAR)?.season ?? "");
      mark.style.left = `${((w.start + w.duration / 2) / this.loop) * 100}%`;
      scrub.prepend(mark);
    }
    scrub.setAttribute("aria-label", "position in the loop");
    scrub.setAttribute("aria-valuemin", "0");
    scrub.setAttribute("aria-valuemax", String(Math.round(this.loop)));
    scrub.addEventListener("keydown", (e) => {
      // A chord is the browser's here too; Shift alone is the coarse step.
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "ArrowRight" || e.key === "ArrowUp") this.nudge(true, e.shiftKey);
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown") this.nudge(false, e.shiftKey);
      else if (e.key === "Home") this.home();
      else if (e.key === "End") this.end();
      else return;
      e.preventDefault();
    });
    // The scrub's own pointer capture, so a drag belongs to it from press to
    // release however far the pointer drifts off its strip. The rendering on
    // screen is held at the press, before the clock moves.
    scrub.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      scrub.setPointerCapture(e.pointerId);
      this.hold();
      this.drag(this.localAt(e));
    });
    scrub.addEventListener("pointermove", (e) => {
      const local = this.localAt(e);
      if (scrub.hasPointerCapture(e.pointerId)) this.drag(local);
      else if (e.pointerType === "mouse") this.showTip(local);
    });
    scrub.addEventListener("pointerup", (e) => {
      if (!scrub.hasPointerCapture(e.pointerId)) return;
      const local = this.localAt(e);
      this.release(local);
      if (e.pointerType === "mouse") this.showTip(local);
      else this.hideTip();
      scrub.blur();
    });
    scrub.addEventListener("pointerleave", (e) => {
      if (!scrub.hasPointerCapture(e.pointerId)) this.hideTip();
    });
    // A capture lost without a release, as when the browser takes the
    // gesture: the drag ends where it was last committed.
    scrub.addEventListener("lostpointercapture", () => {
      if (this.dragLocal !== null) this.hideTip();
      this.endDrag();
    });

    this.clock = root.querySelector<HTMLElement>("#player-clock")!;
    this.season = root.querySelector<HTMLElement>("#player-season")!;
    const title = root.querySelector<HTMLElement>("#player-title")!;
    for (let i = 0; i < 2; i++) {
      const line = document.createElement("div");
      title.append(line);
      this.titleLines.push(line);
      this.shownTitle.push("");
    }

    // The panel's height, for the stylesheet: docked along the bottom edge,
    // the doors and the credit stand on top of it, however many rows its
    // names wrap to.
    new ResizeObserver(() => {
      const h = Math.ceil(root.getBoundingClientRect().height);
      document.body.style.setProperty("--player-height", `${h}px`);
    }).observe(root);
    root.hidden = false;
  }

  /** Pause or resume: the play button, Space and a click on the canvas.
   *  Holds nothing: the tour, if it is the choice, plays on. */
  togglePause(): void {
    this.transport.togglePause();
    this.syncPlay();
  }

  /**
   * A choice from the group: a rendering held for the whole loop, or the tour
   * with null. The clock stays at the same instant, except that a rendering
   * chosen on the prelude, which every rendering draws alike, moves to the
   * first season, so a press always changes the picture.
   */
  choose(id: ModeId | null): void {
    if (id !== null && stateAt(this.transport.position(), this.schedule).act === 0) {
      const first = this.schedule.segments[0];
      if (first) this.seekLocal(first.start);
    }
    this.transport.pin(id);
  }

  /** The rendering after the one on screen, in the tour's order, the last one
   *  followed by the first; it is held. */
  nextRendering(): void {
    const order = rotationModes();
    this.choose(order[(order.indexOf(this.onScreen()) + 1) % order.length]!);
  }

  /** Back to the tour, from the same instant. */
  tour(): void {
    this.choose(null);
  }

  /**
   * On to the next stop, or back to the one before. The stops are the ones
   * the rail's step buttons walk for the rendering on screen, the window's
   * own interior included, and the walk goes by index as the rail's does.
   */
  step(forward: boolean): void {
    const mode = this.hold();
    const starts = Navigator.starts(this.schedule, this.data, mode);
    this.seekLocal(stepFrom(starts, this.localNow(), forward ? 1 : -1, STOP_TOLERANCE_S));
  }

  /** Back or forward by the scrub's step, the coarse one with Shift. */
  nudge(forward: boolean, coarse: boolean): void {
    this.hold();
    const step = coarse ? SCRUB_COARSE_S : SCRUB_STEP_S;
    this.seekLocal(this.localNow() + (forward ? step : -step));
  }

  /** The start of the loop. */
  home(): void {
    this.hold();
    this.seekLocal(0);
  }

  /** The end of the loop. */
  end(): void {
    this.hold();
    this.seekLocal(this.loop);
  }

  /** Called every frame. */
  update(t: number): void {
    const local = this.dragLocal ?? wrapLoop(t, this.loop);
    const at = `${(local / this.loop) * 100}%`;
    if (at !== this.shownAt) {
      this.shownAt = at;
      this.fill.style.width = at;
      this.handle.style.left = at;
    }
    const clock = `${fmt(local)} / ${fmt(this.loop)}`;
    if (clock !== this.shownClock) {
      this.shownClock = clock;
      this.clock.textContent = clock;
    }
    const second = Math.floor(local);
    if (second !== this.shownSecond) {
      this.shownSecond = second;
      this.scrubEl.setAttribute("aria-valuenow", String(second));
      this.scrubEl.setAttribute("aria-valuetext", `${fmt(local)}, ${this.whereAt(local)}`);
    }
    // The choice is read here, with the frame it chooses, and not when it is
    // pressed. A drag has already held its rendering, so the rendering on
    // screen is the clock's own.
    const pinned = this.transport.pinned();
    const mode = modeAt(t, this.schedule, pinned);
    this.syncChoices(pinned, mode);
    const { season, lines } = this.titleAt(local, mode);
    if (season !== this.shownSeason) {
      this.shownSeason = season;
      this.season.textContent = season;
    }
    lines.forEach((line, i) => {
      if (line === this.shownTitle[i]) return;
      this.shownTitle[i] = line;
      this.titleLines[i]!.textContent = line;
    });
    this.syncPlay();
  }

  /** The rendering drawing the frame at the clock now. */
  private onScreen(): ModeId {
    return modeAt(this.transport.position(), this.schedule, this.transport.pinned());
  }

  /** Hold the rendering on screen, if the tour is the choice; the one held. */
  private hold(): ModeId {
    const mode = this.onScreen();
    if (this.transport.pinned() === null) this.transport.pin(mode);
    return mode;
  }

  /** The season at a loop instant, or the act's title over the prelude. */
  private whereAt(local: number): string {
    const st = stateAt(local, this.schedule);
    return st.year === null
      ? ACT_TITLES[st.act].toUpperCase()
      : this.data.byYear.get(st.year)?.season ?? String(st.year);
  }

  /**
   * The title for an instant: the season, or over the prelude the act's
   * title in its place; then the act, or the words the full work's context
   * label uses where there is no season; and inside the window, the stop of
   * the rendering on screen that the instant has reached.
   */
  private titleAt(local: number, mode: ModeId): { season: string; lines: string[] } {
    const st = stateAt(local, this.schedule);
    const season = this.whereAt(local);
    const act = st.year === null ? "NO COORDINATES" : ACT_TITLES[st.act].toUpperCase();
    let stop = "";
    if (st.year === WINDOW_YEAR) {
      for (const s of windowSubStops(mode, this.schedule, this.data)) {
        if (s.at <= local + STOP_TOLERANCE_S) stop = s.title;
      }
    }
    return { season, lines: [act, stop.toUpperCase()] };
  }

  /** Check the choice, make it the group's one tab stop, mark the rendering
   *  on screen, and say on the tour's own line which one that is. */
  private syncChoices(pinned: ModeId | null, mode: ModeId): void {
    const key = `${pinned ?? "tour"}|${mode}`;
    if (key === this.shownChoice) return;
    this.shownChoice = key;
    for (const { id, el } of this.choices) {
      const checked = id === pinned;
      el.setAttribute("aria-checked", String(checked));
      el.tabIndex = checked ? 0 : -1;
      if (id !== null && id === mode) el.dataset.showing = "true";
      else delete el.dataset.showing;
    }
    this.tourNow.textContent = pinned === null ? `· ${nameOf(mode).short}` : "";
  }

  /**
   * The one way the panel moves the clock: to `local` in the pass the clock
   * is in now. The lift lands on `local` and never a hair before it, and
   * holds it short of the loop's end, so no seek leaves its pass: the tour,
   * let go again, goes on from the same pass.
   */
  private seekLocal(local: number): void {
    const { pass } = passLocal(this.transport.position(), this.loop, ROTATION_PASSES);
    this.transport.seek(toPass(pass, local, this.loop, LOOP_END_GUARD_S));
  }

  private localNow(): number {
    return wrapLoop(this.transport.position(), this.loop);
  }

  private localAt(e: PointerEvent): number {
    const r = this.scrubEl.getBoundingClientRect();
    const p = r.width > 0 ? (e.clientX - r.left) / r.width : 0;
    return Math.min(1, Math.max(0, p)) * this.loop;
  }

  /** The time and the season under the pointer, over the scrub at that
   *  point and held inside its ends. */
  private showTip(local: number): void {
    const text = `${fmt(local)}|${this.whereAt(local)}`;
    if (text !== this.shownTip) {
      this.shownTip = text;
      this.tipTime.textContent = fmt(local);
      this.tipWhere.textContent = this.whereAt(local);
    }
    this.tip.hidden = false;
    const width = this.scrubEl.clientWidth;
    const half = this.tip.offsetWidth / 2;
    const x = (local / this.loop) * width;
    this.tip.style.left = `${Math.min(Math.max(x, half), Math.max(half, width - half))}px`;
  }

  private hideTip(): void {
    this.tip.hidden = true;
  }

  /** The rest a drag waits before it commits: the body's `dwell`, or the
   *  default where that is not a number of milliseconds. */
  private dwell(): number {
    const ms = Number(document.body.dataset.dwell);
    return ms >= 0 ? ms : SCRUB_DWELL_MS;
  }

  private drag(local: number): void {
    this.dragLocal = local;
    this.showTip(local);
    window.clearTimeout(this.restTimer);
    const dwell = this.dwell();
    if (dwell === 0) this.seekLocal(local);
    else if (Number.isFinite(dwell)) {
      this.restTimer = window.setTimeout(() => this.seekLocal(local), dwell);
    }
  }

  private release(local: number): void {
    this.endDrag();
    this.seekLocal(local);
  }

  private endDrag(): void {
    window.clearTimeout(this.restTimer);
    this.dragLocal = null;
  }

  private syncPlay(): void {
    const paused = this.transport.isPaused();
    if (paused === this.shownPaused) return;
    this.shownPaused = paused;
    this.play.textContent = paused ? "▶" : "❚❚";
    this.play.setAttribute("aria-pressed", String(paused));
  }
}
