#!/usr/bin/env python3
"""THE LEDGER's calendar: the window season's shot descriptions, day by day.

THE LEDGER sets the record's own description of each shot (`ACTION_TYPE`) on
the floor and counts them in a table beside it. In 2015-16 that table counts
as the season was filed - one shot, one night, then day by day - so it needs
what `seasons.json:classification.DESCRIPTION` does not carry: the calendar.
This stage reads the same season dump `aggregate.py` reads and writes, for the
window season only:

  phrases, days, counts   one count per (day the record files, description),
                          over EVERY attempt of the season - the population
                          `classification.DESCRIPTION` counts, so the columns
                          of this table sum to that tally exactly;
  sample_day              the day each shot of `samples/season_<year>.json`
                          was filed on, in that file's order. The sample is
                          re-drawn here by `aggregate.py`'s own rule and seed
                          and refused unless it reproduces the shipped file
                          coordinate for coordinate, so a day cannot be
                          attached to the wrong shot;
  unplaced                per day, how many shots the record filed on the
                          one coordinate where it declines to place them
                          (`seasons.json:resolution.rim_sentinel.coord`), so
                          the caption that names that pile on the court counts
                          on the same calendar as the table; the days sum to
                          the sentinel's own `n`;
  one                     the shot record's own row for the one possession
                          `game.json` opens the window on: its description
                          and the coordinate it was filed at.

No player, no team and no clock ships. A day is the count of days since the
window's first date, the anchor `points_by_day` and `window.py` already share.

Run after aggregate.py and game.py:  python3 pipeline/ledger_days.py
"""

import datetime
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))

import numpy as np  # noqa: E402

from aggregate import SAMPLE_N, WINDOW_FALLBACK  # noqa: E402
from common import (  # noqa: E402
    HALF_X_MAX,
    HALF_Y_MAX,
    HALF_Y_MIN,
    MISNAMED_PREFIX,
    PROCESSED_DIR,
    SAMPLE_SEED,
    die,
    read_season_csv,
    require_env,
    season_label,
    write_json,
)

OUT = PROCESSED_DIR / "ledger_days.json"

# How far the record's filed coordinate may lie from the tracked release the
# game artifact ships and still be the same shot: that artifact's own stated
# residual for the shot, plus this much for the two coordinates each having
# been rounded to a tenth of a foot. In feet.
ROUNDING_SLACK_FT = 0.1


def _matchup(archive):
    """(visitor, home) from a corpus archive name, the misnamed ones included."""
    name = archive
    if name.startswith(MISNAMED_PREFIX):
        name = name[len(MISNAMED_PREFIX):]
    parts = name.split(".")
    # MM.DD.YYYY.VIS.at.HOME.7z
    if len(parts) != 7 or parts[4] != "at":
        die(f"cannot read a matchup out of the archive name {archive!r}")
    return parts[3], parts[5]


def find_one(df, day):
    """The shot record's row for the possession game.json opens the window on.

    The game artifact ships the tracked ball at the release, the period, the
    result and the residual between that point and the coordinate the record
    filed. The row is the one shot of that game and period with that result
    whose filed coordinate lies inside the residual; anything but exactly one
    such row is a failure, never a choice.
    """
    path = PROCESSED_DIR / "game.json"
    if not path.exists():
        die(f"{path} missing - run pipeline/game.py first")
    game = json.loads(path.read_text())
    shot = game["events"]["shots"][game["possession"]["shot"]]
    visitor, home = _matchup(game["archive"])
    date = game["date"].replace("-", "")
    reach = (shot["residual"] + ROUNDING_SLACK_FT) * 10
    near = np.hypot(df.LOC_X - shot["x"], df.LOC_Y - shot["y"]) <= reach
    rows = df[(df.GAME_DATE == date) & (df.HTM == home) & (df.VTM == visitor)
              & (df.PERIOD == shot["p"]) & (df.SHOT_MADE_FLAG == shot["made"]) & near]
    if len(rows) != 1:
        die(f"{len(rows)} rows of the shot record answer the one possession "
            f"({visitor} at {home}, {game['date']}, period {shot['p']}); expected exactly 1")
    row = rows.iloc[0]
    if int(day[rows.index[0]]) != game["day"]:
        die("the one possession's row is filed on a different day than game.json states")
    return {
        "day": int(game["day"]),
        "action": str(row.ACTION_TYPE),
        "x": int(row.LOC_X),
        "y": int(row.LOC_Y),
        "made": int(row.SHOT_MADE_FLAG),
        "period": int(row.PERIOD),
        "rule": (
            "the one row of the shot record for game.json's game, in its possession's "
            "period and with its result, filed within that shot's own stated residual "
            f"(plus {ROUNDING_SLACK_FT} ft for rounding) of the tracked release; the "
            "stage refuses any count of rows but one"
        ),
    }


def main():
    require_env()
    w0, w1 = WINDOW_FALLBACK
    year = int(w0[:4])
    day0 = datetime.datetime.strptime(w0, "%Y-%m-%d").date()
    window_last = (datetime.datetime.strptime(w1, "%Y-%m-%d").date() - day0).days

    df = read_season_csv(
        year,
        usecols=["GAME_DATE", "HTM", "VTM", "PERIOD", "ACTION_TYPE", "LOC_X", "LOC_Y",
                 "SHOT_MADE_FLAG"],
        dtype={"GAME_DATE": str, "HTM": str, "VTM": str, "LOC_X": np.int32, "LOC_Y": np.int32},
    )
    if df.ACTION_TYPE.isna().any():
        die(f"{season_label(year)}: a shot with no ACTION_TYPE; the table would not sum")

    uniq_dates, inverse = np.unique(df.GAME_DATE.to_numpy(), return_inverse=True)
    day_of = np.array(
        [(datetime.datetime.strptime(s, "%Y%m%d").date() - day0).days for s in uniq_dates],
        dtype=np.int64,
    )
    day = day_of[inverse]
    if int(day.min()) < 0:
        die(f"{season_label(year)}: a shot precedes the window anchor {w0}")

    # Most filed first, ties by name: a total order, so the file is the same
    # bytes on every run but for its stamp.
    tally = df.ACTION_TYPE.value_counts()
    phrases = sorted(tally.index, key=lambda p: (-int(tally[p]), p))
    column = {p: i for i, p in enumerate(phrases)}
    col = df.ACTION_TYPE.map(column).to_numpy(np.int64)

    days = sorted(int(d) for d in np.unique(day))
    row_of = {d: i for i, d in enumerate(days)}
    counts = np.zeros((len(days), len(phrases)), dtype=np.int64)
    np.add.at(counts, (np.array([row_of[int(d)] for d in day]), col), 1)
    if int(counts.sum()) != len(df) or [int(v) for v in counts.sum(axis=0)] != [
            int(tally[p]) for p in phrases]:
        die("the per-day table does not sum to the season's own tally")

    # The sample, re-drawn exactly as aggregate.py draws it, and held against
    # the file that shipped before a single day is attached to it.
    in_half = ((df.LOC_Y >= HALF_Y_MIN) & (df.LOC_Y <= HALF_Y_MAX)
               & (df.LOC_X.abs() <= HALF_X_MAX)).to_numpy()
    half = df[in_half]
    half_day = day[in_half]
    rng = np.random.default_rng(SAMPLE_SEED + year)
    take = min(SAMPLE_N, len(half))
    idx = np.sort(rng.choice(len(half), size=take, replace=False))
    drawn = half.iloc[idx]
    sample = json.loads((PROCESSED_DIR / "samples" / f"season_{year}.json").read_text())
    vocab = sample["action_vocab"]
    if (drawn.LOC_X.tolist() != sample["x"] or drawn.LOC_Y.tolist() != sample["y"]
            or drawn.ACTION_TYPE.tolist() != [vocab[a] for a in sample["action"]]):
        die("the sample re-drawn here is not samples/season_"
            f"{year}.json; aggregate.py's rule or seed has moved")

    # The pile the record declines to place, by day: the same coordinate the
    # season's own measurement names, and refused unless it is the same count.
    seasons = json.loads((PROCESSED_DIR / "seasons.json").read_text())["seasons"]
    sentinel = next(r for r in seasons if r["year"] == year)["resolution"]["rim_sentinel"]
    at_pile = ((df.LOC_X == sentinel["coord"][0]) & (df.LOC_Y == sentinel["coord"][1])).to_numpy()
    unplaced = np.zeros(len(days), dtype=np.int64)
    np.add.at(unplaced, np.array([row_of[int(d)] for d in day[at_pile]]), 1)
    if int(unplaced.sum()) != sentinel["n"]:
        die(f"{int(unplaced.sum())} shots are filed on the sentinel coordinate, "
            f"seasons.json counts {sentinel['n']}")

    out = {
        "generated_by": "pipeline/ledger_days.py",
        "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "year": year,
        "season": season_label(year),
        "day0": w0,
        "window_last_day": int(window_last),
        "window_days": int(window_last) + 1,
        "last_day": int(days[-1]),
        "population": (
            "every attempt the season's record holds, backcourt included: the rows "
            "seasons.json:classification.DESCRIPTION counts, so each phrase's column "
            "sums to its figure there"
        ),
        "phrases": [str(p) for p in phrases],
        "days": days,
        "counts": counts.tolist(),
        "unplaced": unplaced.tolist(),
        "sample_day": [int(d) for d in half_day[idx]],
        "one": find_one(df, day),
    }
    write_json(OUT, out, compact=True)
    night = out["one"]["day"]
    print(f"wrote {OUT.relative_to(PROCESSED_DIR.parent.parent)}: {len(phrases)} phrases over "
          f"{len(days)} days, {int(counts.sum()):,} shots; "
          f"{int(counts[row_of[night]].sum()):,} on day {night}; "
          f"the one shot is filed {out['one']['action']!r} at "
          f"({out['one']['x']}, {out['one']['y']})")


if __name__ == "__main__":
    main()
