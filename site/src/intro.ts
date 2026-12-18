/** The landing's own words: what the page is, which season is on screen and
 *  what the current rendering draws. Text only; it reads the loop time and
 *  writes three lines, and touches the page only when a line changes.
 */

import type { Loaded } from "./data";
import { MODE_TITLES, modeAt, type ModeId } from "./modes";
import { ACT_TITLES, stateAt, type Schedule } from "./timeline";

/** One plain line on what each rendering draws. */
export const MODE_NOTES: Record<ModeId, string> = {
  plate: "Every shot as a point of light, where it was taken. Brighter means more shots.",
  field: "The same shots, coloured by the NBA's own court zones.",
  ledger: "The phrases the record uses for each shot, written where those shots fell.",
  census: "The NBA's court zones, each named where its shots fell and sized by its share.",
  measure: "How close the nearest defender was: a statistic only the tracking cameras could make.",
  hand: "Each shot as a drop of paint. Where player tracking exists, the movement is painted too.",
  stack: "One shot, taken apart into everything the record says about it.",
};

export class Intro {
  private shown = "";
  private readonly season: HTMLElement;
  private readonly act: HTMLElement;
  private readonly mode: HTMLElement;
  private readonly first: string;

  constructor(
    root: HTMLElement,
    private readonly data: Loaded,
    private readonly schedule: Schedule,
  ) {
    const seasons = data.seasons;
    this.first = seasons[0]!.season;
    const last = seasons[seasons.length - 1]!.season;
    const shots = seasons.reduce((sum, s) => sum + s.attempts, 0);
    root.querySelector<HTMLElement>("#intro-line")!.textContent =
      `${shots.toLocaleString()} NBA shots over ${seasons.length} seasons, `
      + `${this.first} to ${last}, drawn on one half court. `
      + "The court never moves; the game does.";
    this.season = root.querySelector<HTMLElement>("#intro-season")!;
    this.act = root.querySelector<HTMLElement>("#intro-act")!;
    this.mode = root.querySelector<HTMLElement>("#intro-mode")!;
    root.hidden = false;
  }

  update(t: number, modeOverride: ModeId | null): void {
    const st = stateAt(t, this.schedule);
    const mode = modeAt(t, this.schedule, modeOverride);
    const key = `${st.year}|${st.act}|${mode}`;
    if (key === this.shown) return;
    this.shown = key;
    this.season.textContent = st.year === null
      ? `BEFORE ${this.first}`
      : this.data.byYear.get(st.year)?.season ?? String(st.year);
    this.act.textContent = st.year === null
      ? "SHOTS WERE COUNTED, NOT LOCATED"
      : ACT_TITLES[st.act].toUpperCase();
    this.mode.textContent = "";
    const name = document.createElement("b");
    name.textContent = MODE_TITLES[mode].toUpperCase();
    this.mode.append(name, MODE_NOTES[mode]);
  }
}
