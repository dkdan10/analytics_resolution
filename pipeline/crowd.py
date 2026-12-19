#!/usr/bin/env python3
"""Stage 5b - the crowd: many possessions, so the season looks like a season.

The paint (pipeline/paint.py) ships one possession per game, 249 in all, each
held to the standard a single drawn scene needs. That is enough to play one
possession and far too little to show how much the cameras recorded: one whole
game holds more paths than those 249 possessions do.

This stage ships the same thing in bulk. A canvas is still ten bodies and the
ball over the five seconds before one shot the window stage corroborated, cut
and simplified exactly as the paint cuts and simplifies, and it still carries
no identity. What changes is how many are taken:

  SEASON   up to PER_GAME canvases from every game of the window
  NIGHT    up to PER_NIGHT_GAME canvases from every game of one night, the
           night the slate and the game already come from

so the piece can go from one possession, to one night, to the season, with
each step holding visibly more than the last.

Two canvases of one game never share a moment: a span that overlaps one
already taken is passed over, so no movement is drawn twice.

Writes data/processed/crowd_strokes.bin, crowd_index.bin and crowd.json, and
the private join data/window/crowd_provenance.json.

Usage: python3 pipeline/crowd.py [--jobs N] [--force] [--reduce]
"""

import argparse
import datetime
import json
import struct
import sys
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, as_completed
from datetime import date as _date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import (  # noqa: E402
    HZ,
    PROCESSED_DIR,
    PROVENANCE,
    read_7z_bytes,
    require_env,
    write_json,
)
from paint import (  # noqa: E402
    ARC_TENTHS_MAX,
    BALL_SLOT,
    COINCIDENCE_FRAMES,
    COINCIDENCE_FT,
    MIN_RUN_FRAMES,
    SIMPLIFY_FT,
    STROKE_BYTES,
    STROKE_REC,
    STROKE_SECONDS,
    VERTEX_BYTES,
    VERTEX_REC,
    closest_sustained,
    runs_of,
    source_digest,
    stroke_from,
)
from window import (  # noqa: E402
    FRAME_GAP_FACTOR,
    GAMES_DIR,
    HALFCOURT_X_TENTHS,
    HALFCOURT_Y_TENTHS,
    MAX_ANCHOR_RESIDUAL_FT,
    SPORTVU_DIR,
    WINDOW_DIR,
    corpus_entries,
    event_frames,
    find_release,
    to_shot_frame,
    usable_archives,
)

CROWD_DIR = WINDOW_DIR / "crowd"
PROVENANCE_PATH = WINDOW_DIR / "crowd_provenance.json"

# --- authored ----------------------------------------------------------------
# How many canvases a game gives. The season number is chosen for the page's
# weight: the artifact's size is close to linear in it. The night number is
# high enough that most games of the night give every complete canvas they
# have.
PER_GAME = 4
PER_NIGHT_GAME = 40

SELECTION = (
    "the game's corroborated shots in ascending anchor residual, ties by ascending tracking "
    "event id; each that yields a complete canvas is taken, up to the game's allowance, "
    "passing over any whose five seconds overlap a canvas already taken from that game. "
    "Complete is the paint's own rule (paint.json:definitions.selection). The allowance is "
    "`per_game` for every game and `per_night_game` for the games of `night.date`"
)


def canvases_of(archive_name, window_path, allowance):
    """Up to `allowance` complete, non-overlapping canvases of one game."""
    wg = json.loads(Path(window_path).read_text())
    corroborated = wg.get("corroborated") or []
    if not corroborated:
        return []
    gap_max_ms = wg.get("gap_max_ms") or FRAME_GAP_FACTOR * (1000 // HZ)

    game = json.loads(read_7z_bytes(SPORTVU_DIR / archive_name))
    by_event = {}
    for ev in game["events"]:
        try:
            by_event[int(ev["eventId"])] = ev
        except (KeyError, ValueError, TypeError):
            continue

    want = int(STROKE_SECONDS * HZ)
    taken = []          # (period, first ms, last ms) of every span already taken
    out = []
    ordered = sorted(corroborated, key=lambda c: (c["residual"], c["event_id"]))
    for rank, c in enumerate(ordered):
        if len(out) >= allowance:
            break
        if c["residual"] > MAX_ANCHOR_RESIDUAL_FT:
            continue
        ev = by_event.get(c["event_id"])
        if ev is None:
            continue
        efr = event_frames(ev)
        found = find_release(efr)
        if not found:
            continue
        release_i, _arrive_i, hoop_x = found
        if release_i != c["release_frame"] or hoop_x != c["hoop_x"]:
            continue
        lo = release_i - want
        if lo < 0:
            continue
        seg = efr[lo:release_i + 1]
        span = (seg[0][0], seg[0][1], seg[-1][1])
        if any(p == span[0] and a <= span[2] and span[1] <= b for p, a, b in taken):
            continue

        breaks = {
            m for m in range(1, len(seg))
            if seg[m][0] != seg[m - 1][0] or seg[m][1] - seg[m - 1][1] > gap_max_ms
        }
        paths = {}
        ball = []
        ok = True
        for fm in seg:
            if fm[3] is None:
                ok = False
                break
            ball.append(to_shot_frame(fm[3][2], fm[3][3], hoop_x))
            for r in fm[4]:
                paths.setdefault(r[1], []).append(to_shot_frame(r[2], r[3], hoop_x))
        if not ok:
            continue
        full = [p for p in paths.values() if len(p) == len(seg)]
        if len(full) < 10:
            continue
        bodies = list(full[:10])
        closest = closest_sustained(bodies, COINCIDENCE_FRAMES)
        if closest is not None and closest <= COINCIDENCE_FT:
            continue

        strokes = []
        for slot, p in enumerate(bodies + [ball]):
            kind = 1 if slot == 10 else 0
            body = BALL_SLOT if kind else slot
            for i0, i1 in runs_of(p, breaks):
                if i1 - i0 + 1 < MIN_RUN_FRAMES:
                    continue
                s = stroke_from(p[i0:i1 + 1], SIMPLIFY_FT * 10)
                if not s:
                    continue
                strokes.append({"kind": kind, "body": body, "v": s[0]})
        if len({s["body"] for s in strokes}) < 8:
            continue
        if not any(s["kind"] == 1 for s in strokes):
            continue

        taken.append(span)
        out.append({
            "event_id": c["event_id"],
            "anchor_event_id": c["anchor_event_id"],
            "residual": c["residual"],
            "release_frame": release_i,
            "period": span[0],
            "span_ms": [span[1], span[2]],
            "selection_rank": rank,
            "strokes": strokes,
        })
    return out


def _run_one(spec):
    name, date, window_path, out_path, allowance, digest = spec
    try:
        cs = canvases_of(name, window_path, allowance)
        write_json(Path(out_path), {
            "archive": name, "date": date, "allowance": allowance,
            "source_digest": digest, "canvases": cs,
        }, compact=True)
        return name, len(cs), None
    except Exception as e:  # noqa: BLE001 - one bad archive costs one game
        return name, 0, f"{type(e).__name__}: {e}"


def night_date():
    """The one night, read from the slate so the three artifacts cannot name
    different nights."""
    return json.loads((PROCESSED_DIR / "slate.json").read_text())["date"]


def games():
    archives = usable_archives(corpus_entries())
    night = night_date()
    out = []
    for a in archives:
        wp = GAMES_DIR / f"{Path(a['name']).stem}.json"
        if wp.exists():
            out.append((a["name"], a["date"], wp,
                        PER_NIGHT_GAME if a["date"] == night else PER_GAME))
    return out, night


def reduce_all():
    picked, night = games()
    day0 = min(d for _n, d, _w, _a in picked)
    last = max(d for _n, d, _w, _a in picked)
    offset = lambda d: (_date.fromisoformat(d) - _date.fromisoformat(day0)).days  # noqa: E731

    season, extra = [], []      # (day, archive, canvas)
    games_with = 0
    for name, d, wp, allowance in sorted(picked, key=lambda r: (r[1], r[0])):
        p = CROWD_DIR / f"{Path(name).stem}.json"
        if not p.exists():
            sys.exit(f"no crowd intermediate for {name} - run pipeline/crowd.py first")
        rec = json.loads(p.read_text())
        if rec["source_digest"] != source_digest(wp) or rec["allowance"] != allowance:
            sys.exit(f"{name} was derived from a superseded run - re-run with --force")
        if rec["canvases"]:
            games_with += 1
        for k, c in enumerate(rec["canvases"]):
            (season if k < PER_GAME else extra).append((offset(d), name, c))

    verts = bytearray()
    index = bytearray()
    manifest = []
    n_vertices = n_strokes = outside = frames = arc_total = 0
    days = set()
    per_canvas = Counter()
    for canvas, (day, name, c) in enumerate(season + extra):
        days.add(day)
        manifest.append({
            "canvas": canvas, "archive": name, "day": day,
            "tracking_event_id": c["event_id"], "anchor_event_id": c["anchor_event_id"],
            "residual_ft": c["residual"], "release_frame": c["release_frame"],
            "period": c["period"], "span_ms": c["span_ms"],
        })
        for s in c["strokes"]:
            first = n_vertices
            for x, y, dt, arc in s["v"]:
                if abs(x) > HALFCOURT_X_TENTHS or not (-50 <= y <= HALFCOURT_Y_TENTHS):
                    outside += 1
                if arc >= ARC_TENTHS_MAX:
                    sys.exit(f"arc {arc} clips the storage field in {name}")
                verts += struct.pack(
                    VERTEX_REC,
                    max(-32768, min(32767, int(round(x)))),
                    max(-32768, min(32767, int(round(y)))),
                    dt, arc,
                )
                n_vertices += 1
                frames += dt
                arc_total += arc
            index += struct.pack(STROKE_REC, first, n_vertices - first, canvas,
                                 s["kind"], s["body"], day)
            n_strokes += 1
            per_canvas[canvas] += 1

    (PROCESSED_DIR / "crowd_strokes.bin").write_bytes(bytes(verts))
    (PROCESSED_DIR / "crowd_index.bin").write_bytes(bytes(index))
    night_day = offset(night)
    out = {
        "generated_by": "pipeline/crowd.py",
        "generated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
        "provenance": PROVENANCE,
        "definitions": {
            "selection": SELECTION,
            "per_game": PER_GAME,
            "per_night_game": PER_NIGHT_GAME,
            "order": ("canvases 0 to season_canvases - 1 are the season, day ascending; the "
                      "rest are the night's further canvases, all on night.day. The night as "
                      "drawn is those plus the season's canvases of that day"),
            "day": "calendar days since day0, the clock window_measures.bin:day counts on",
            "treatment": "cut, floored and simplified exactly as the paint (paint.json)",
            "identity": ("none: nothing names a body, a game, an event or a clock. A stroke "
                         "carries a canvas number, a body slot and a day"),
        },
        "day0": day0,
        "date_last": last,
        "night": {"date": night, "day": night_day},
        "games": len(picked),
        "games_with_a_canvas": games_with,
        "canvases": len(season) + len(extra),
        "season_canvases": len(season),
        "night_extra_canvases": len(extra),
        "night_canvases": len(extra) + sum(1 for d, _n, _c in season if d == night_day),
        "days_covered": len(days),
        "strokes": n_strokes,
        "vertices": n_vertices,
        "painted_frames": frames,
        "arc_tenths_total": arc_total,
        "seconds_painted": round(frames / HZ, 1),
        "stroke_seconds": STROKE_SECONDS,
        "simplify_ft": SIMPLIFY_FT,
        "min_run_frames": MIN_RUN_FRAMES,
        "vertices_outside_plate": outside,
        "strokes_per_canvas": {"min": min(per_canvas.values()), "max": max(per_canvas.values())},
        "anchor_residual_ft": {
            "max": max(m["residual_ft"] for m in manifest),
            "max_allowed": MAX_ANCHOR_RESIDUAL_FT,
        },
        "files": {
            "vertices": {"path": "crowd_strokes.bin", "record": VERTEX_REC,
                         "bytes_per_record": VERTEX_BYTES, "records": n_vertices,
                         "bytes": len(verts),
                         "fields": "x, y (tenths, hoop at origin); dt frames; arc tenths"},
            "index": {"path": "crowd_index.bin", "record": STROKE_REC,
                      "bytes_per_record": STROKE_BYTES, "records": n_strokes,
                      "bytes": len(index),
                      "fields": "first vertex, count, canvas, kind, body slot, day"},
        },
    }
    write_json(PROCESSED_DIR / "crowd.json", out)
    write_json(PROVENANCE_PATH, {
        "generated_by": "pipeline/crowd.py",
        "_private": "the join behind every crowd canvas; never published",
        "canvases": manifest,
    })
    print(f"crowd: {out['canvases']} canvases ({out['season_canvases']} season, "
          f"{out['night_canvases']} on {night}), {n_strokes:,} strokes, "
          f"{n_vertices:,} vertices, {len(verts) + len(index):,} bytes")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--jobs", type=int, default=3,
                    help="parallel games; this stage is memory-bound, like the paint")
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--reduce", action="store_true",
                    help="only fold the per-game intermediates into the artifacts")
    args = ap.parse_args()
    require_env()

    if not args.reduce:
        CROWD_DIR.mkdir(parents=True, exist_ok=True)
        picked, _night = games()
        specs = []
        for name, d, wp, allowance in picked:
            out = CROWD_DIR / f"{Path(name).stem}.json"
            digest = source_digest(wp)
            if out.exists() and not args.force:
                have = json.loads(out.read_text())
                if have.get("source_digest") == digest and have.get("allowance") == allowance:
                    continue
            specs.append((name, d, str(wp), str(out), allowance, digest))
        print(f"crowd: {len(specs)} of {len(picked)} games to read")
        done = 0
        errors = []
        with ProcessPoolExecutor(max_workers=args.jobs) as pool:
            for fut in as_completed([pool.submit(_run_one, s) for s in specs]):
                name, n, err = fut.result()
                done += 1
                if err:
                    errors.append((name, err))
                if done % 50 == 0 or done == len(specs):
                    print(f"  {done}/{len(specs)}", flush=True)
        for name, err in errors:
            print(f"  FAILED {name}: {err}")
        if errors:
            sys.exit(f"{len(errors)} games failed")
    reduce_all()


if __name__ == "__main__":
    main()
