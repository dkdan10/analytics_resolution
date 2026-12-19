#!/usr/bin/env python3
"""The defect catalogue: one mutation, one gate that must catch it.

A gate you cannot break is not evidence. Every entry here reintroduces a defect
that once shipped green, or that a weaker form of the gate would have passed,
on a COPY of data/processed/, and names the exact check that has to go red. A
mutation caught only by some unrelated check is a FAILURE of the suite, not a
pass: that distinction is the whole point.

The catalogue is defined once and consumed twice:

  qa.py --mutations              runs the target groups IN-PROCESS against the
                                 copy. Fast enough to be part of every gate run.
  checks/break_gates.py          runs the WHOLE gate as a subprocess against a
                                 mutated repo root. Slower, end-to-end, and the
                                 stronger demonstration.

The real data/processed/ is never touched.

Usage: python3 pipeline/checks/mutations.py [--case NAME]
       (equivalently: python3 pipeline/qa.py --mutations)
"""

import argparse
import json
import re
import shutil
import struct
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from common import PROCESSED_DIR, REPO_ROOT, require_env  # noqa: E402


class Case:
    """A defect, the groups that must be run to see it, and the check that owns it.

    `catches` is matched as a SUBSTRING of the printed FAIL line, so a check
    whose name carries a measured detail in parentheses still matches.

    `scope` is which directory `mutate` is handed. Most defects live under
    data/processed/ and get `mutate(processed_dir)`. Some gates read outside it
    - the deploy allowlist under pipeline/, the figures in README.md and the
    site's palette source - and an unstated exception is how "add a gate, add
    its defect" decays, so those gates have defects here too: `scope="repo"`
    hands `mutate` a repo-shaped root holding data/processed/, README.md, the
    allowlist and the site source the gates read.
    """

    def __init__(self, name, groups, catches, mutate, why, scope="processed"):
        self.name = name
        self.groups = groups
        self.catches = catches
        self.mutate = mutate
        self.why = why
        self.scope = scope


# --- helpers -----------------------------------------------------------------


def _load(d, name):
    return json.loads((d / name).read_text())


def _save(d, name, obj):
    (d / name).write_text(json.dumps(obj))


def _zero(d, name):
    p = d / name
    p.write_bytes(b"\0" * p.stat().st_size)


def _randomise(d, name, seed):
    """Deterministic pseudo-random bytes of the same length.

    Not `random`: a mutation suite that behaves differently on two runs cannot
    be evidence of anything. A 64-bit LCG is plenty to destroy structure.
    """
    p = d / name
    n = p.stat().st_size
    out = bytearray(n)
    x = seed
    for i in range(n):
        x = (x * 6364136223846793005 + 1442695040888963407) & ((1 << 64) - 1)
        out[i] = (x >> 33) & 0xFF
    p.write_bytes(bytes(out))


def _truncate(d, name, record_bytes):
    p = d / name
    p.write_bytes(p.read_bytes()[:-record_bytes])


def _delete(name):
    def go(d):
        (d / name).unlink()
    return go


# --- the mutations -----------------------------------------------------------
# Many of these once passed an earlier, weaker form of the gate - a size or
# presence check where a decode was needed - and their docstrings or `why`
# lines say so.


def m_zero_measures(d):
    _zero(d, "window_measures.bin")


def m_zero_strokes(d):
    _zero(d, "paint_strokes.bin")


def m_zero_index(d):
    _zero(d, "paint_index.bin")


def m_zero_points(d):
    _zero(d, "points/season_2015.bin")


def m_random_measures(d):
    _randomise(d, "window_measures.bin", 20151027)


def m_random_strokes(d):
    _randomise(d, "paint_strokes.bin", 20160123)


def m_random_index(d):
    _randomise(d, "paint_index.bin", 632)


def m_random_points(d):
    _randomise(d, "points/season_2015.bin", 207893)


def m_truncate_measures(d):
    _truncate(d, "window_measures.bin", _load(d, "window.json")["measures_bin"]["bytes_per_record"])


def m_zero_quarrel(d):
    _zero(d, "quarrel.bin")


def m_truncate_quarrel(d):
    _truncate(d, "quarrel.bin", _load(d, "window.json")["quarrel_bin"]["bytes_per_record"])


def m_quarrel_shift(d):
    """Every feed endpoint dragged two feet along x. The filed endpoints stay
    put and the file stays structurally valid; only the measurement moved, so
    the recomputed residuals no longer reconcile with the summary. This is the
    defect the parity reconciliation owns."""
    qb = _load(d, "window.json")["quarrel_bin"]
    rec, size = qb["record"], struct.calcsize(qb["record"])
    p = d / "quarrel.bin"
    buf = bytearray(p.read_bytes())
    for i in range(len(buf) // size):
        fx, fy, bx, by, day = struct.unpack_from(rec, buf, i * size)
        struct.pack_into(rec, buf, i * size, fx, fy, min(32767, bx + 20), by, day)
    p.write_bytes(bytes(buf))


def m_quarrel_widen(d):
    """The identity defect: a sixth field appended to every record - a player
    byte, say - with the declaration updated to agree with itself. Everything
    that reads the declared layout stays green by construction; the PINNED
    layout in qa.py is what refuses it, which is the point."""
    wj = _load(d, "window.json")
    qb = wj["quarrel_bin"]
    size = struct.calcsize(qb["record"])
    p = d / "quarrel.bin"
    buf = p.read_bytes()
    out = bytearray()
    for i in range(len(buf) // size):
        out += buf[i * size:(i + 1) * size] + b"\x07"
    p.write_bytes(bytes(out))
    qb["record"] = qb["record"] + "B"
    qb["bytes_per_record"] = size + 1
    qb["bytes"] = len(out)
    _save(d, "window.json", wj)


def m_quarrel_off_plate(d):
    """One on-plate filed endpoint nudged just outside the plate box - still on
    the court's apron, so only the published off-plate count is now wrong."""
    qb = _load(d, "window.json")["quarrel_bin"]
    rec, size = qb["record"], struct.calcsize(qb["record"])
    p = d / "quarrel.bin"
    buf = bytearray(p.read_bytes())
    for i in range(len(buf) // size):
        fx, fy, bx, by, day = struct.unpack_from(rec, buf, i * size)
        if all(-250 <= v <= 250 for v in (fx, bx)) and all(-50 <= v <= 420 for v in (fy, by)):
            struct.pack_into(rec, buf, i * size, 255, fy, bx, by, day)
            break
    p.write_bytes(bytes(buf))


# --- the crowd -----------------------------------------------------------------

_CROWD_IDX = "<IHHBBB"
_CROWD_VTX = "<hhHH"


def _crowd_index(d):
    p = d / "crowd_index.bin"
    return p, bytearray(p.read_bytes()), struct.calcsize(_CROWD_IDX)


def m_crowd_widen(d):
    """A byte appended to every index record and the declaration updated to
    agree with itself: only the pinned layout refuses it."""
    cj = _load(d, "crowd.json")
    p, buf, size = _crowd_index(d)
    out = bytearray()
    for i in range(len(buf) // size):
        out += buf[i * size:(i + 1) * size] + b"\x07"
    p.write_bytes(bytes(out))
    cj["files"]["index"]["record"] = _CROWD_IDX + "B"
    cj["files"]["index"]["bytes_per_record"] = size + 1
    _save(d, "crowd.json", cj)


def m_crowd_names_a_game(d):
    cj = _load(d, "crowd.json")
    cj["game_id"] = "0021500001"
    _save(d, "crowd.json", cj)


def m_crowd_other_night(d):
    cj = _load(d, "crowd.json")
    cj["night"]["date"] = "2015-12-06"
    _save(d, "crowd.json", cj)


def m_crowd_truncate_index(d):
    _truncate(d, "crowd_index.bin", struct.calcsize(_CROWD_IDX))


def m_crowd_truncate_vertices(d):
    _truncate(d, "crowd_strokes.bin", struct.calcsize(_CROWD_VTX))


def m_crowd_gap(d):
    """The second stroke begins one vertex late: every record is well formed
    and the index no longer covers the vertex array."""
    p, buf, size = _crowd_index(d)
    rec = list(struct.unpack_from(_CROWD_IDX, buf, size))
    rec[0] += 1
    rec[1] -= 1
    struct.pack_into(_CROWD_IDX, buf, size, *rec)
    p.write_bytes(bytes(buf))


def m_crowd_count_off(d):
    cj = _load(d, "crowd.json")
    cj["canvases"] += 1
    _save(d, "crowd.json", cj)


def m_crowd_no_ball(d):
    """The first canvas's ball refiled as one more body."""
    p, buf, size = _crowd_index(d)
    for i in range(len(buf) // size):
        rec = list(struct.unpack_from(_CROWD_IDX, buf, i * size))
        if rec[2] == 0 and rec[3] == 1:
            rec[3] = 0
            struct.pack_into(_CROWD_IDX, buf, i * size, *rec)
    p.write_bytes(bytes(buf))


def _crowd_redate(d, canvas, day):
    p, buf, size = _crowd_index(d)
    for i in range(len(buf) // size):
        rec = list(struct.unpack_from(_CROWD_IDX, buf, i * size))
        if rec[2] == canvas:
            rec[5] = day
            struct.pack_into(_CROWD_IDX, buf, i * size, *rec)
    p.write_bytes(bytes(buf))


def m_crowd_season_out_of_order(d):
    """The season's first canvas moved to its last day."""
    _crowd_redate(d, 0, 88)


def m_crowd_night_strays(d):
    """The last canvas, one of the night's own, filed a day late."""
    cj = _load(d, "crowd.json")
    _crowd_redate(d, cj["canvases"] - 1, cj["night"]["day"] + 1)


def _crowd_vertex(d, at, **change):
    p = d / "crowd_strokes.bin"
    buf = bytearray(p.read_bytes())
    size = struct.calcsize(_CROWD_VTX)
    x, y, dt, arc = struct.unpack_from(_CROWD_VTX, buf, at * size)
    v = {"x": x, "y": y, "dt": dt, "arc": arc, **change}
    struct.pack_into(_CROWD_VTX, buf, at * size, v["x"], v["y"], v["dt"], v["arc"])
    p.write_bytes(bytes(buf))


def m_crowd_short_arc(d):
    """A span said to have covered no distance between two different places."""
    _crowd_vertex(d, 1, arc=0, x=250, y=400)


def m_crowd_impossible_speed(d):
    """A span said to have covered a mile in one frame."""
    _crowd_vertex(d, 1, arc=60000, dt=1)


def m_crowd_long_stroke(d):
    """One span given ten more seconds than its canvas holds."""
    size = struct.calcsize(_CROWD_VTX)
    x, y, dt, arc = struct.unpack_from(_CROWD_VTX, (d / "crowd_strokes.bin").read_bytes(), size)
    _crowd_vertex(d, 1, dt=dt + 250, arc=max(arc, 1))


def m_zero_crowd(d):
    _zero(d, "crowd_strokes.bin")


def m_zero_slate(d):
    _zero(d, "slate_strokes.bin")


def m_truncate_slate(d):
    _truncate(d, "slate_index.bin",
              _load(d, "slate.json")["files"]["slate_index"]["bytes_per_record"])


def m_slate_widen(d):
    """Identity returning to the night: a game byte, say, appended to every
    index record with the declaration updated to agree with itself. The
    quarrel-widen lesson applied to the slate - only the PINNED layout in
    qa.py refuses it."""
    sj = _load(d, "slate.json")
    ib = sj["files"]["slate_index"]
    size = struct.calcsize(ib["record"])
    p = d / "slate_index.bin"
    buf = p.read_bytes()
    out = bytearray()
    for i in range(len(buf) // size):
        out += buf[i * size:(i + 1) * size] + b"\x03"
    p.write_bytes(bytes(out))
    ib["record"] = ib["record"] + "B"
    ib["bytes_per_record"] = size + 1
    ib["bytes"] = len(out)
    _save(d, "slate.json", sj)


def m_slate_overrun(d):
    """One path's start pushed past the found span: every byte stays well
    formed and only the span arithmetic can notice the night has grown."""
    sj = _load(d, "slate.json")
    ib = sj["files"]["slate_index"]
    rec, size = ib["record"], struct.calcsize(ib["record"])
    p = d / "slate_index.bin"
    buf = bytearray(p.read_bytes())
    first, count, start, kind = struct.unpack_from(rec, buf, 0)
    struct.pack_into(rec, buf, 0, first, count,
                     start + sj["span"]["seconds"] * sj["span"]["hz"], kind)
    p.write_bytes(bytes(buf))


def m_zero_game(d):
    _zero(d, "game_strokes.bin")


def m_truncate_game(d):
    _truncate(d, "game_index.bin",
              _load(d, "game.json")["files"]["game_index"]["bytes_per_record"])


def m_game_widen(d):
    """Identity returning to the game: an extra byte appended to every index
    record with the declaration updated to agree with itself. Only the PINNED
    layout in qa.py refuses it."""
    gj = _load(d, "game.json")
    ib = gj["files"]["game_index"]
    size = struct.calcsize(ib["record"])
    p = d / "game_index.bin"
    buf = p.read_bytes()
    out = bytearray()
    for i in range(len(buf) // size):
        out += buf[i * size:(i + 1) * size] + b"\x07"
    p.write_bytes(bytes(out))
    ib["record"] = ib["record"] + "B"
    ib["bytes_per_record"] = size + 1
    ib["bytes"] = len(out)
    _save(d, "game.json", gj)


def m_game_overrun(d):
    """One path's start pushed past its own period's frame count: every byte
    stays well formed and only the period arithmetic can notice."""
    gj = _load(d, "game.json")
    rec = gj["files"]["game_index"]["record"]
    p = d / "game_index.bin"
    buf = bytearray(p.read_bytes())
    first, count, start, period, kind, body = struct.unpack_from(rec, buf, 0)
    frames = {q["period"]: q["frames"] for q in gj["periods"]}[period]
    struct.pack_into(rec, buf, 0, first, count, min(0xFFFF, frames + 1000),
                     period, kind, body)
    p.write_bytes(bytes(buf))


def m_game_dt_burst(d):
    """The split guard bypassed: one span's dt raised past the limit, another
    lowered by the same amount so the painted-frames total still reconciles."""
    gj = _load(d, "game.json")
    vrec = gj["files"]["game_strokes"]["record"]
    size = struct.calcsize(vrec)
    p = d / "game_strokes.bin"
    buf = bytearray(p.read_bytes())
    found = []
    for i in range(len(buf) // size):
        x, y, dt, arc = struct.unpack_from(vrec, buf, i * size)
        if dt > 0:
            found.append((i, x, y, dt, arc))
        if len(found) == 2:
            break
    (i0, x0, y0, dt0, a0), (i1, x1, y1, dt1, a1) = found
    # The burst must clear the guard's ceiling on its own; the second span
    # gives back what it can so the reconciliation drifts as little as the
    # bytes allow (a collateral failure is fine, a missed burst is not).
    bump = 300
    struct.pack_into(vrec, buf, i0 * size, x0, y0, dt0 + bump, a0)
    struct.pack_into(vrec, buf, i1 * size, x1, y1, max(0, dt1 - bump), a1)
    p.write_bytes(bytes(buf))


def m_game_slot_clash(d):
    """One period's slot claimed by a second body over the same frames: two
    index rows of one period forced onto one slot at one start."""
    gj = _load(d, "game.json")
    rec = gj["files"]["game_index"]["record"]
    size = struct.calcsize(rec)
    p = d / "game_index.bin"
    buf = bytearray(p.read_bytes())
    rows = [list(struct.unpack_from(rec, buf, i * size))
            for i in range(len(buf) // size)]
    a = next(i for i, r in enumerate(rows) if r[5] != 255)
    b = next(i for i, r in enumerate(rows)
             if i != a and r[5] != 255 and r[3] == rows[a][3]
             and r[5] != rows[a][5])
    rows[b][2] = rows[a][2]
    rows[b][5] = rows[a][5]
    struct.pack_into(rec, buf, b * size, *rows[b])
    p.write_bytes(bytes(buf))


def m_game_event_miscount(d):
    """The events block's declared shot count drifts from its own list."""
    gj = _load(d, "game.json")
    gj["events"]["n_shots"] += 1
    _save(d, "game.json", gj)


def m_game_possession_drift(d):
    """The possession clip slides off its own shot by seven frames."""
    gj = _load(d, "game.json")
    gj["possession"]["f0"] += 7
    gj["possession"]["f1"] += 7
    _save(d, "game.json", gj)


def m_game_selection_drift(d):
    """The chosen game is no longer its own argmax: a rival's count inflated
    past it with everything else left agreeing."""
    gj = _load(d, "game.json")
    counts = gj["selection"]["counts"]
    rival = next(k for k in sorted(counts) if k != gj["selection"]["chosen"])
    counts[rival] = gj["selection"]["corroborated"] + 5
    _save(d, "game.json", gj)


def m_game_outgrows_night(d):
    """One cell of the game's own grid inflated past its night's raster, with
    the grid total updated to agree with itself."""
    gj = _load(d, "game.json")
    gg = gj["game_grid"]
    k = sorted(gg["grid"])[0]
    gg["grid"][k] += 1_000_000
    gg["total"] += 1_000_000
    _save(d, "game.json", gj)


def m_zero_wash(d):
    _zero(d, "wash.bin")


def m_truncate_wash(d):
    """One raster shaved off the end, declaration untouched."""
    wj = _load(d, "window.json")
    ws = wj["wash"]
    p = d / "wash.bin"
    p.write_bytes(p.read_bytes()[:-(ws["rows"] * ws["cols"] * 4)])


def m_wash_day_extra(d):
    """A dead day quietly gains a raster, with every declaration updated to
    agree with itself - only the pinned day count refuses it."""
    wj = _load(d, "window.json")
    ws = wj["wash"]
    per = ws["rows"] * ws["cols"]
    have = set(ws["days"])
    dead = next(x for x in range(0, 89) if x not in have)
    at = sorted(have | {dead}).index(dead)
    p = d / "wash.bin"
    buf = p.read_bytes()
    raster = struct.pack("<I", 1) * per
    p.write_bytes(buf[:at * per * 4] + raster + buf[at * per * 4:])
    ws["days"].insert(at, dead)
    ws["days_played"] += 1
    ws["bytes"] += per * 4
    ws["positions_total"] += per
    _save(d, "window.json", wj)


def m_wash_thin(d):
    """The night's raster quietly emptied - the extreme thinning - with the
    declared total updated to agree; the game it contains now overflows it,
    which only the cross-artifact subset gate can notice (the wash's own sum
    check stays green by construction, and the emptiness check lives in a
    group this case deliberately does not run)."""
    wj = _load(d, "window.json")
    ws = wj["wash"]
    gj = _load(d, "game.json")
    per = ws["rows"] * ws["cols"]
    off = ws["days"].index(gj["day"]) * per * 4
    p = d / "wash.bin"
    buf = bytearray(p.read_bytes())
    removed = 0
    for c in range(per):
        v = int.from_bytes(buf[off + 4 * c:off + 4 * c + 4], "little")
        removed += v
        buf[off + 4 * c:off + 4 * c + 4] = (0).to_bytes(4, "little")
    p.write_bytes(bytes(buf))
    ws["positions_total"] -= removed
    _save(d, "window.json", wj)


def m_quarrel_scope(d):
    """The wall text drifts from the artifact it rides in: the scope line's
    population figure is quietly incremented."""
    wj = _load(d, "window.json")
    qb = wj["quarrel_bin"]
    qb["scope"] = qb["scope"].replace(f"{qb['records']:,}", f"{qb['records'] + 1:,}")
    _save(d, "window.json", wj)


def m_truncate_strokes(d):
    _truncate(d, "paint_strokes.bin",
              _load(d, "paint.json")["files"]["vertices"]["bytes_per_record"])


def m_truncate_index(d):
    _truncate(d, "paint_index.bin",
              _load(d, "paint.json")["files"]["index"]["bytes_per_record"])


def m_truncate_points(d):
    from aggregate import POINT_DTYPE  # noqa: PLC0415

    _truncate(d, "points/season_2015.bin", POINT_DTYPE.itemsize)


def m_zero_points_day(d):
    _zero(d, "points_by_day/season_2015.bin")


def m_points_day_one_shot(d):
    """One extra shot on one day at one coordinate.

    The re-clock (decided 2026-08-10) folds the window season onto its own
    measured days, and its acceptance identity is an exact per-coordinate
    reconciliation with the season's points. That reconciliation must catch a
    single displaced unit, or it is not exact.
    """
    from aggregate import DAY_POINT_DTYPE  # noqa: PLC0415

    p = d / "points_by_day" / "season_2015.bin"
    raw = bytearray(p.read_bytes())
    n_off = DAY_POINT_DTYPE.fields["n"][1]
    (n,) = struct.unpack_from("<I", raw, n_off)
    struct.pack_into("<I", raw, n_off, n + 1)
    p.write_bytes(bytes(raw))


def m_points_day_stray_day(d):
    """The last record's day pushed past the season's own end."""
    from aggregate import DAY_POINT_DTYPE  # noqa: PLC0415

    p = d / "points_by_day" / "season_2015.bin"
    raw = bytearray(p.read_bytes())
    o = len(raw) - DAY_POINT_DTYPE.itemsize + DAY_POINT_DTYPE.fields["day"][1]
    struct.pack_into("<H", raw, o, 400)
    p.write_bytes(bytes(raw))


def m_points_day_disorder(d):
    """Two same-day records swapped against the disclosed emphasis order."""
    from aggregate import DAY_POINT_DTYPE  # noqa: PLC0415

    p = d / "points_by_day" / "season_2015.bin"
    raw = bytearray(p.read_bytes())
    rec = DAY_POINT_DTYPE.itemsize
    day_off = DAY_POINT_DTYPE.fields["day"][1]
    n_off = DAY_POINT_DTYPE.fields["n"][1]
    i = 0
    while True:
        (d0,) = struct.unpack_from("<H", raw, i * rec + day_off)
        (d1,) = struct.unpack_from("<H", raw, (i + 1) * rec + day_off)
        (n0,) = struct.unpack_from("<I", raw, i * rec + n_off)
        (n1,) = struct.unpack_from("<I", raw, (i + 1) * rec + n_off)
        if d0 == d1 and n0 > n1:
            break
        i += 1
    a = bytes(raw[i * rec:(i + 1) * rec])
    b = bytes(raw[(i + 1) * rec:(i + 2) * rec])
    raw[i * rec:(i + 1) * rec] = b
    raw[(i + 1) * rec:(i + 2) * rec] = a
    p.write_bytes(bytes(raw))


def m_truncate_points_day(d):
    from aggregate import DAY_POINT_DTYPE  # noqa: PLC0415

    _truncate(d, "points_by_day/season_2015.bin", DAY_POINT_DTYPE.itemsize)


def _ledger_tight_day(d, ld):
    """A row of the ledger's calendar whose total is exactly the floor's that
    day: a day the halfcourt dropped nothing from, where one shot fewer is one
    too few."""
    import numpy as np  # noqa: PLC0415

    from aggregate import DAY_POINT_DTYPE  # noqa: PLC0415

    rec = np.frombuffer((d / "points_by_day" / "season_2015.bin").read_bytes(),
                        dtype=DAY_POINT_DTYPE)
    floor = np.bincount(rec["day"].astype(np.int64), weights=rec["n"].astype(np.float64))
    for i, day in enumerate(ld["days"]):
        if sum(ld["counts"][i]) == int(floor[day]):
            return i
    raise RuntimeError("no day of the window season is free of dropped shots")


def m_ledger_days_rename(d):
    """One shot on one day moved from the head description to the second.

    Every day still holds the shots it held, so only the per-phrase sum against
    the season's own tally can see it - and it must, or the table's counts are
    the artifact's word and nothing more.
    """
    ld = _load(d, "ledger_days.json")
    i = next(k for k, r in enumerate(ld["counts"]) if r[0] > 0)
    ld["counts"][i][0] -= 1
    ld["counts"][i][1] += 1
    _save(d, "ledger_days.json", ld)


def m_ledger_days_window_end(d):
    """The window declared a day longer than the corpus's own last date."""
    ld = _load(d, "ledger_days.json")
    ld["window_last_day"] += 1
    ld["window_days"] += 1
    _save(d, "ledger_days.json", ld)


def m_ledger_days_redated(d):
    """One shot moved to another day, its description kept.

    Every phrase still sums to the season's tally, so the first check is blind
    to it. The day it left now files fewer descriptions than the floor holds
    shots, which is the only place the move shows.
    """
    ld = _load(d, "ledger_days.json")
    i = _ledger_tight_day(d, ld)
    j = next(k for k, v in enumerate(ld["counts"][i]) if v > 0)
    other = i + 1 if i + 1 < len(ld["days"]) else i - 1
    ld["counts"][i][j] -= 1
    ld["counts"][other][j] += 1
    _save(d, "ledger_days.json", ld)


def m_ledger_days_sample_shift(d):
    """The sample's days rotated one place against the sample's shots.

    Every day in the list is still a day the season played and the list is
    still the sample's length: only the binding of each shot to a coordinate
    filed on its own day can tell that the days belong to other shots.
    """
    ld = _load(d, "ledger_days.json")
    ld["sample_day"] = ld["sample_day"][1:] + ld["sample_day"][:1]
    _save(d, "ledger_days.json", ld)


def m_ledger_days_unplaced_redated(d):
    """One unplaced shot counted a day late, the season's pile the same size.

    The days still sum to the sentinel's own count, so nothing that compares
    totals can see it: only each day held to the points filed on the pile's
    coordinate that day can.
    """
    ld = _load(d, "ledger_days.json")
    i = next(k for k, v in enumerate(ld["unplaced"][:-1]) if v > 0)
    ld["unplaced"][i] -= 1
    ld["unplaced"][i + 1] += 1
    _save(d, "ledger_days.json", ld)


def m_ledger_days_one_moved(d):
    """The one possession's row filed a foot and a half from where it is."""
    ld = _load(d, "ledger_days.json")
    ld["one"]["x"] += 15
    _save(d, "ledger_days.json", ld)


def m_approach_999(d):
    """Every approach sample set to 999 ft.

    The old check asked whether the curve was LONG ENOUGH, which 999 satisfies
    as readily as 4.72 does.
    """
    w = _load(d, "window.json")
    w["contest"]["approach_curve_ft"] = [999.0] * len(w["contest"]["approach_curve_ft"])
    _save(d, "window.json", w)


def m_bucket_bounds(d):
    """Every contest bound replaced with 99-100 ft.

    Nothing recomputed a record's category from its own distance, so the bounds
    were decorative.
    """
    w = _load(d, "window.json")
    for b in w["contest"]["buckets"]:
        b["lo_ft"], b["hi_ft"] = 99.0, 100.0
    _save(d, "window.json", w)


def m_bias_zero(d):
    """The recovery bias gap replaced with zero.

    Detection follows the ball back from the rim, so the recovered set CANNOT
    be unbiased; a zero here is the one value the artifact must not be able to
    claim quietly.
    """
    w = _load(d, "window.json")
    w["bias"]["fg_pct_gap"] = 0.0
    _save(d, "window.json", w)


def m_overlap_strokes(d):
    """Two strokes' `first` offsets swapped so their vertex ranges overlap."""
    p = _load(d, "paint.json")
    rec = p["files"]["index"]["record"]
    size = struct.calcsize(rec)
    raw = bytearray((d / "paint_index.bin").read_bytes())
    a = struct.unpack_from(rec, raw, 0)
    b = struct.unpack_from(rec, raw, size)
    struct.pack_into(rec, raw, 0, b[0], *a[1:])
    struct.pack_into(rec, raw, size, a[0], *b[1:])
    (d / "paint_index.bin").write_bytes(bytes(raw))


def m_hero_jump(d):
    """A hero track given a single 20 ft frame-to-frame jump.

    Two of the four heroes once shipped 40 ms teleports of 16 and 22 ft,
    because the shooter was re-selected every frame rather than bound at the
    release.
    """
    w = _load(d, "window.json")
    tr = w["contest"]["heroes"][0]["track"]
    mid = len(tr) // 2
    tr[mid] = [tr[mid][0] + 200, tr[mid][1], tr[mid][2], tr[mid][3]] + tr[mid][4:]
    _save(d, "window.json", w)


def m_season_share(d):
    """One season's mid_share moved by a thousandth.

    The spine is the project's ground truth and it is quoted to one decimal, so
    a change this small has to be visible.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            row["mid_share"] += 0.001
    _save(d, "seasons.json", s)


def m_filing_drop(d):
    """One category loses its place.

    the filing strikes a word for every category it names, so a missing place is
    a word with nowhere to go - and the renderer would simply not draw it, which
    on a floor of fifty-three ticks nobody would notice.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            row["classification_place"]["ZONE"].pop("Mid-Range")
    _save(d, "seasons.json", s)


def m_filing_zero(d):
    """Every place collapses to the origin.

    The shape a zero-fill takes here: distances to zero, bearings to zero. Every
    word in the filing would then be struck on top of the hoop, in a pile, which
    is exactly the composition the polar mean exists to avoid.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        for cats in row["classification_place"].values():
            for e in cats.values():
                if "dist_ft" in e:
                    e["dist_ft"] = 0.0
                    e["bearing_rad"] = 0.0
    _save(d, "seasons.json", s)


def m_filing_mirror(d):
    """The bearings are mirrored: every left category becomes a right one.

    THE defect the cross-field side check exists for. A sign error in the
    circular mean - or a season's places shuffled against their categories -
    puts LEFT CORNER 3 in the right corner, and nothing about the resulting
    picture looks wrong: it is still seven words at seven plausible places.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        for cats in row["classification_place"].values():
            for e in cats.values():
                if "bearing_rad" in e:
                    e["bearing_rad"] = -e["bearing_rad"]
    _save(d, "seasons.json", s)


def m_filing_count(d):
    """A place's `n` drifts from the tally it is supposed to be counting.

    The two keys are read by the same hand for the same word - `classification`
    sizes it and `classification_place` puts it somewhere - so a disagreement
    draws one category at another's size.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            row["classification_place"]["TYPE"]["3PT Field Goal"]["n"] += 1
    _save(d, "seasons.json", s)


def m_filing_backcourt(d):
    """The backcourt categories are dragged onto the plate.

    Their landing beyond the halfcourt is measured and is the filing's footer
    line. Pulled inside, the plate would silently claim to hold a region the
    record puts off it.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        for title, cat in (("ZONE", "Backcourt"), ("RANGE", "Back Court Shot"),
                           ("AREA", "Back Court(BC)")):
            e = row["classification_place"].get(title, {}).get(cat)
            if e and "dist_ft" in e:
                e["dist_ft"] = 20.0
    _save(d, "seasons.json", s)


def m_covering_90_split(d):
    """THE LEDGER's label budget stops being the filing's DESCRIPTION budget.

    Two hands reading one measurement is the whole reason `covering_90pct`
    generalises `words_covering_90pct` instead of sitting beside it. Split them
    and both hands still draw - at densities that no longer agree.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            row["vocabulary"]["covering_90pct"]["DESCRIPTION"] += 3
    _save(d, "seasons.json", s)


# --- the filing's place, taxonomy and schedule gates -------------------------
#
# "Add a gate, add its defect" holds for each of these eleven gates. Each
# mutation below is surgical on purpose - it corrupts exactly what its gate
# reads, so the RED proves the named check and not a neighbour - but surgical
# is style, not the rule: run_mutations counts a case caught when its named
# check fails, whatever else fails beside it.

def _season_row(s, year):
    """The one season row a surgical mutation edits."""
    for row in s["seasons"]:
        if row["year"] == year:
            return row
    raise KeyError(year)


def m_place_degenerate(d):
    """A concentration leaves [0, 1] - the resultant length claims more than one.

    Everything downstream sizes ticks and reads confidence off this number; a
    value above one is not a strange measurement, it is arithmetic that cannot
    have happened.
    """
    s = _load(d, "seasons.json")
    _season_row(s, 2015)["classification_place"]["ZONE"]["Mid-Range"][
        "bearing_concentration"] = 1.5
    _save(d, "seasons.json", s)


def m_place_band(d):
    """A distance band's own mean walks out of the band it names.

    '8-16 ft.' filing its mean at 20 ft is the record contradicting its own
    category name - kept inside the plate so only the band check can see it.
    """
    s = _load(d, "seasons.json")
    _season_row(s, 2015)["classification_place"]["RANGE"]["8-16 ft."]["dist_ft"] = 20.0
    _save(d, "seasons.json", s)


def m_place_centre(d):
    """The centre category swings off the centreline.

    Center(C)'s bearing moves enough that its projection onto the baseline
    leaves the tolerance, while staying inside [-pi, pi] so the degenerate
    check has nothing to say.
    """
    s = _load(d, "seasons.json")
    _season_row(s, 2015)["classification_place"]["AREA"]["Center(C)"]["bearing_rad"] = 1.0
    _save(d, "seasons.json", s)


def m_place_offplate(d):
    """An on-plate category is filed beyond the halfcourt.

    The mirror of filing-backcourt: Mid-Range at 45 ft would put a word the
    filing strikes on ground the plate does not hold.
    """
    s = _load(d, "seasons.json")
    _season_row(s, 2015)["classification_place"]["ZONE"]["Mid-Range"]["dist_ft"] = 45.0
    _save(d, "seasons.json", s)


def m_ninety_overflow(d):
    """A ninety-per-cent set claims more categories than its taxonomy has.

    ZONE holds seven categories; a covering count of nine is not a wide
    vocabulary, it is a count of something else.
    """
    s = _load(d, "seasons.json")
    _season_row(s, 2015)["vocabulary"]["covering_90pct"]["ZONE"] = 9
    _save(d, "seasons.json", s)


def m_taxonomy_title(d):
    """A taxonomy title drifts from the classification it names.

    The key renames while its column value survives, so the titles and the
    tallies stop being the same six words.
    """
    s = _load(d, "seasons.json")
    cols = s["taxonomy_columns"]
    cols["ZONE_AREA"] = cols.pop("AREA")
    _save(d, "seasons.json", s)


def m_taxonomy_column(d):
    """A taxonomy's database column drifts from the one the vocabulary counts.

    The titles still agree, but the column the filing cites is no longer the
    column the vocabulary was measured over.
    """
    s = _load(d, "seasons.json")
    s["taxonomy_columns"]["AREA"] = "SHOT_AREA"
    _save(d, "seasons.json", s)


def m_schedule_rule(d):
    """Two cycling seasons swap filings, against the rule the artifact states.

    The filed set stays complete and every list the other schedule checks read
    is untouched - only the re-derivation can see the swap.
    """
    s = _load(d, "seasons.json")
    _season_row(s, 1998)["active_taxonomy"] = "ZONE"
    _season_row(s, 1999)["active_taxonomy"] = "RESULT"
    _save(d, "seasons.json", s)


def m_schedule_missing(d):
    """A taxonomy vanishes from the filing schedule entirely.

    AREA is filed by exactly three seasons; refile all three by TYPE and the
    filing never shows one of the record's six readings across the whole loop.
    """
    s = _load(d, "seasons.json")
    for year in (2004, 2012, 2020):
        _season_row(s, year)["active_taxonomy"] = "TYPE"
    _save(d, "seasons.json", s)


def m_schedule_forced(d):
    """The one contemporaneous season stops filing by TYPE.

    1996-97 is the only season whose taxonomy disagrees with its own era, and
    filing it by anything else erases the one filing that discloses that.
    """
    s = _load(d, "seasons.json")
    _season_row(s, 1996)["active_taxonomy"] = "ZONE"
    _save(d, "seasons.json", s)


def m_schedule_description(d):
    """DESCRIPTION is filed in a season whose vocabulary did not move.

    2016-17 holds the same word count as 2015-16; filing it by DESCRIPTION
    claims a change of vocabulary the record does not contain.
    """
    s = _load(d, "seasons.json")
    _season_row(s, 2016)["active_taxonomy"] = "DESCRIPTION"
    _save(d, "seasons.json", s)


def m_pin_unfollow(d):
    """A pinned sample row is released back into the scatter.

    The exact double-count the pin-follow gate exists to close, reintroduced:
    a shot the pin already carries is drawn again as an ordinary mark, and
    labelled by THE LEDGER as if the record had placed it.
    """
    sj = _load(d, "samples/season_2015.json")
    sj["pin"][sj["pin"].index(1)] = 0
    _save(d, "samples/season_2015.json", sj)


def m_unplaced_drift(d):
    """A category quietly places a slice of the pile.

    `n_placed` grows without the pile shrinking, so the same shots are inside
    a category's mean position and under the pin at once.
    """
    s = _load(d, "seasons.json")
    _season_row(s, 2015)["classification_place"]["ZONE"]["Restricted Area"][
        "n_placed"] += 100
    _save(d, "seasons.json", s)


def m_sentinel_move(d):
    """A refusal is moved back onto the origin without its count changing.

    The exact shape of the defect the sentinel exists to catch, run backwards:
    an artifact claiming the record refused at (0,0) in a season where it
    refused half a foot away. Nothing about the numbers looks wrong.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            row["resolution"]["rim_sentinel"]["coord"] = [0, 0]
            row["resolution"]["rim_sentinel"]["at_origin"] = True
    _save(d, "seasons.json", s)


def m_sentinel_band(d):
    """A season's lead drops into the empty band the threshold sits in.

    The band is the whole evidence for the classification. A season landing
    inside it means the label has stopped being a reading of a hole in the data
    and become a judgement call, and the gate has to notice before anyone
    quotes it.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            row["resolution"]["rim_sentinel"]["lead_ratio"] = 9.0
            row["resolution"]["rim_sentinel"]["is_refusal"] = True
    _save(d, "seasons.json", s)


def m_sentinel_sighted(d):
    """A refusing season is relabelled as one that places every rim shot.

    "The uniformly-sighted era is four seasons, not ten" is now a claim the
    piece makes, so it needs a gate that can fail.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2016:
            row["resolution"]["rim_sentinel"]["is_refusal"] = False
            row["resolution"]["rim_sentinel"]["lead_ratio"] = 2.0
    _save(d, "seasons.json", s)


def m_regime_vs_sentinel(d):
    """A season filing a displaced refusal, labelled as one that sees.

    A CLOSED CONTRADICTION, PUT BACK. `resolution.regime` once said
    `uniformly_sighted` for all ten of 2010-11..2019-20 while `rim_sentinel` in
    the same dict said six of them pile several per cent of the season on a
    coordinate beside the rim - two keys of one artifact disagreeing about one
    fact, in the same green run, because only one of them was gated.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            row["resolution"]["regime"] = "uniformly_sighted"
    _save(d, "seasons.json", s)


def m_regime_refusing(d):
    """The same contradiction the other way round.

    A season whose busiest rim coordinate is an ordinary one, labelled as a
    refusal. Without this the reverse direction of the cross-field check could
    not be staged by anything.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2012:
            row["resolution"]["regime"] = "categorical_refusal"
    _save(d, "seasons.json", s)


def m_sentinel_kind(d):
    """The dunk convention relabelled as the tip-and-putback one.

    2014-15..2016-17 pile 96.5-98.8% dunks converting at .91; 2017-18 onward pile
    tip-ins and putbacks converting at .62. They are different acts by the
    record, and the label is derived from two measurements that ship beside it,
    so a label that stops agreeing with them has to be a red gate.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            row["resolution"]["rim_sentinel"]["kind"] = "tip_putback"
    _save(d, "seasons.json", s)


def m_sentinel_fg_band(d):
    """The empty band the two refusals are told apart by, filled in.

    The pile converts at either .552-.642 or .9085-.9124 across thirty seasons,
    with nothing between. The moment a season lands in that gap the labels have
    stopped being a reading of a hole in the data - same footing the lead-ratio
    band gate stands on.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            row["resolution"]["rim_sentinel"]["fg_pct"] = 0.78
            row["resolution"]["rim_sentinel"]["kind"] = "tip_putback"
    _save(d, "seasons.json", s)


def m_pile_vocabulary(d):
    """A name claiming more of its own season than the season holds.

    `share_of_type` is the measurement the whole composition finding rests on -
    that 97.7% of every shot the record calls a Dunk Shot in 2015-16 sits on one
    cell. A share above 1 is arithmetically impossible and would be read as a
    finding if nothing asked.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2015:
            comp = row["resolution"]["rim_sentinel"]["composition"]
            first = next(iter(comp))
            comp[first]["share_of_type"] = 1.4
    _save(d, "seasons.json", s)


def m_caption_population(d):
    """The pin's caption composed out of two different populations.

    A P0, PUT BACK. `refused_action_types` was derived at
    the exact origin while the pin stands on the sentinel, so in 2017-18 it named
    the ten Driving Layups still filed at (0,0) against the 3,649 Tip Layups
    piled six tenths of a foot away. THE LEDGER composes the pin's label from the
    first key of this dict, so the plate would have printed a hand-composed
    falsehood - the count from one population and the name from another.
    """
    s = _load(d, "seasons.json")
    for row in s["seasons"]:
        if row["year"] == 2017:
            row["resolution"]["refused_action_types"] = {
                "Driving Layup Shot": 10, "Cutting Dunk Shot": 9,
            }
    _save(d, "seasons.json", s)


def m_corroboration_stale(d):
    """The corroboration left describing a coordinate the record has moved off.

    window.py reads the sentinel out of seasons.json rather than holding its own
    copy, exactly so this cannot happen silently; this is what it looks like if
    it ever does, and it is the difference between evidence and a leftover.
    """
    w = _load(d, "window.json")
    w["sentinel_corroboration"]["coord"] = [0, 0]
    _save(d, "window.json", w)


def m_corroboration_verdict(d):
    """The numbers stay right and only the claim about them is wrong.

    The one shape of defect a read-back gate cannot see. `dispersed` is derived
    from `cells_per_shot`; here it is asserted against it. The piece is only
    allowed to say these shots were refused a place because this block says so,
    so the block has to be answerable to its own figures.
    """
    w = _load(d, "window.json")
    w["sentinel_corroboration"]["dispersed"] = False
    w["sentinel_corroboration"]["corroborated"] = False
    _save(d, "window.json", w)


def m_corroboration_scope(d):
    """The scope limit hidden, and nothing else touched.

    SportVU covers one of the six seasons that file a displaced pile, and less
    than half of that season's own pile. A corroboration reporting that it saw
    the whole thing would be claiming six times the evidence it has - and would
    look identical in every other field.
    """
    w = _load(d, "window.json")
    sc = w["sentinel_corroboration"]
    sc["sentinel"]["filed"] = sc["filed_season"]
    _save(d, "window.json", w)


def _reword_readme(d, pattern, repl):
    """Rewrite one passage of the README copy, wherever its lines happen to wrap.

    Refuses loudly when the passage is not there: a mutation that changes
    nothing would read as a gate that cannot fail.
    """
    p = d / "README.md"
    text, n = re.subn(pattern, repl, p.read_text(), count=1)
    if n != 1:
        raise AssertionError(f"README.md has no passage matching {pattern!r}")
    p.write_text(text)


def m_readme_figure(d):
    """A figure in README.md drifting from its own artifact.

    The README is the file the public repository opens on, so every figure it
    states is a claim held to the artifact that owns it; this is what one of
    them going stale looks like. RELATIVE: whatever game count the passage
    states, eight more.
    """
    _reword_readme(d, r"(all\s+)(\d+)(\s+games)",
                   lambda m: f"{m.group(1)}{int(m.group(2)) + 8}{m.group(3)}")


def m_readme_attempts(d):
    """The README's headline attempt count drifting from the season table.

    The lede states the corpus size; the claim aggregates it from seasons.json
    at check time, so a hand-edited total goes red here. RELATIVE: one fewer
    than whatever the lede states.
    """
    def less_one(m):
        return f"{int(m.group(1).replace(',', '')) - 1:,}{m.group(2)}"

    _reword_readme(d, r"(\d{1,3}(?:,\d{3}){2,})(\s+regular-season)", less_one)


def m_readme_drift_share(d):
    """A README percentage one point away from the season table.

    RELATIVE: whatever 1996-97's mid-range share the README states, one point
    less. A re-measured season moves the README and this case with it, rather
    than leaving a hard-coded string that no longer matches anything.
    """
    _reword_readme(d, r"(\d+\.\d)(%\s+of attempts)",
                   lambda m: f"{float(m.group(1)) - 1:.1f}{m.group(2)}")


def m_readme_dropped(d):
    """A gated figure dropped from the README rather than corrected.

    The words around a figure may change freely; the figure itself may not
    disappear, or the README stops saying what the artifact says.
    """
    _reword_readme(d, r"\d+\.\d+\s+ft\b", "few feet")


def m_palette_collide(d):
    """Two of the seven hues become the same colour.

    The failure the whole finding is about, taken to its limit: two of the
    league's categories drawn in one colour. Nothing in the site would complain
    and the plate would look like a palette of six.
    """
    p = _load(d, "palette.json")
    p["rgb"][4] = list(p["rgb"][5])
    _save(d, "palette.json", p)


def m_palette_stale(d):
    """The separation table is left describing a palette that has moved.

    A distance nudged by a tenth. This is what a hue edited without re-running
    pipeline/palette.py looks like from the gate's side, and it is why the gate
    RECOMPUTES rather than reading the number back.
    """
    p = _load(d, "palette.json")
    p["separation"]["normal"]["pairs"][0]["distance"] += 0.1
    _save(d, "palette.json", p)


def m_palette_verdict(d):
    """The artifact's verdict contradicts its own measurements.

    The dishonest-artifact case, and the one worth having: the numbers stay
    right and only the CLAIM about them is wrong. FLIPPED rather than set,
    so the defect is a lie whichever way the shipped palette actually
    measures - an absolute `True` became a no-op the day the palette
    cleared its target (2026-08-10, when palette_search.py's RUST_HELD
    constraints were applied).
    """
    p = _load(d, "palette.json")
    p["meets_target"] = not p["meets_target"]
    _save(d, "palette.json", p)


def m_palette_source_drift(d):
    """The site's hue is edited and the measurement is not re-run.

    Repo scope, because this defect lives in site/src/palette.ts rather than in
    data/processed/ - the two halves the gate exists to bind. The edit is
    RELATIVE (first ZONE_RGB entry, last channel nudged by one) rather than a
    hard-coded string swap: the old absolute replace silently became a no-op
    when the palette's hues changed (2026-08-10, when palette_search.py's
    RUST_HELD constraints were applied), and a mutation that mutates nothing
    is a defect the suite cannot see.
    """
    import re

    p = d / "site" / "src" / "palette.ts"
    src = p.read_text()
    m = re.search(r'"(\d+), (\d+), (\d+)"', src[src.index("ZONE_RGB"):])
    assert m, "no ZONE_RGB triple found to drift"
    r, g, b = (int(x) for x in m.groups())
    drifted = f'"{r}, {g}, {b - 1 if b > 0 else b + 1}"'
    start = src.index("ZONE_RGB") + m.start()
    p.write_text(src[:start] + drifted + src[start + len(m.group(0)):])


def m_zone_byte(d):
    """One zone byte flipped in a points/*.bin.

    Not any byte: the busiest cell that currently agrees with the geometry, and
    flipped to a region it is nowhere near - which is what distinguishes a
    corrupted label from the 340 boundary-convention coordinates that disagree
    legitimately.
    """
    import numpy as np  # noqa: PLC0415

    from aggregate import POINT_DTYPE  # noqa: PLC0415
    from qa import zone_at_np  # noqa: PLC0415

    p = d / "points/season_2015.bin"
    rec = np.frombuffer(p.read_bytes(), dtype=POINT_DTYPE).copy()
    geom = zone_at_np(rec["x"].astype(float), rec["y"].astype(float))
    ok = np.nonzero(geom == rec["zone"])[0]
    i = int(ok[np.argmax((rec["n_hires"].astype(np.int64) + rec["n_rest"])[ok])])
    rec["zone"][i] = 6 if rec["zone"][i] != 6 else 0   # Backcourt, or away from it
    p.write_bytes(rec.tobytes())


def m_unknown_file(d):
    """An unexpected file under data/processed/.

    A new artifact must be added deliberately - that is the hook the deploy
    allowlist hangs off.
    """
    (d / "leftover_scratch.json").write_text('{"note": "not in the required inventory"}\n')


def m_paint_residual(d):
    """Canvases eighty times past the corroboration threshold.

    The old gate compared paint.json's reported max against paint.json's
    reported max_allowed, so raising both left it green.
    """
    p = _load(d, "paint.json")
    p["anchor_residual_ft"].update({"max": 480.0, "max_allowed": 500.0,
                                    "median": 260.0, "p90": 400.0})
    _save(d, "paint.json", p)


def m_chord(d):
    """Sixty vertices drawing forty-foot chords against a tenth of arc.

    The stroke bytes were once never decoded at all, so nothing could see this.
    """
    p = _load(d, "paint.json")
    rec = p["files"]["vertices"]["record"]
    size = struct.calcsize(rec)
    path = d / "paint_strokes.bin"
    raw = bytearray(path.read_bytes())
    n = 0
    for i in range(1, len(raw) // size):
        x, y, dt, _arc = struct.unpack_from(rec, raw, i * size)
        if dt == 0:
            continue
        struct.pack_into(rec, raw, i * size, min(32000, x + 400), y, dt, 1)
        n += 1
        if n >= 60:
            break
    path.write_bytes(bytes(raw))


def m_measures_count(d):
    """The binary's declared record count moved away from the recovery figure."""
    w = _load(d, "window.json")
    w["measures_bin"]["records"] += 1
    _save(d, "window.json", w)


def m_clip(d):
    """The one-byte clip, put back: the caliper clipped to one byte of tenths.

    This once shipped: 30 records whose stored length was 25.5 ft while the
    two coordinates in the same row described up to 51.85 ft, and a renderer
    that read the clipped value as a distance. The endpoint cross-check is what
    has to see it.
    """
    w = _load(d, "window.json")
    mb = w["measures_bin"]
    rec, size = mb["record"], struct.calcsize(mb["record"])
    raw = bytearray((d / "window_measures.bin").read_bytes())
    for i in range(len(raw) // size):
        f = struct.unpack_from(rec, raw, i * size)
        if f[4] > 255:
            struct.pack_into(rec, raw, i * size, *f[:4], 255, *f[5:])
    (d / "window_measures.bin").write_bytes(bytes(raw))


def m_ceiling(d):
    """One caliper filed at the field's own ceiling.

    Under uint16 nothing on a floor can reach it, so a record sitting there is
    an encoding that has stopped being able to say what it measured. The
    endpoints are moved with it, so the row is internally consistent and only
    the ceiling check can object to it on its own terms.
    """
    w = _load(d, "window.json")
    mb = w["measures_bin"]
    rec, size = mb["record"], struct.calcsize(mb["record"])
    raw = bytearray((d / "window_measures.bin").read_bytes())
    f = struct.unpack_from(rec, raw, 0)
    struct.pack_into(rec, raw, 0, -32768, 0, 32767, 0, 0xFFFF, *f[5:])
    (d / "window_measures.bin").write_bytes(bytes(raw))


def m_caliper_p99(d):
    """The reference THE HAND scales every splotch against, moved off the data.

    Rule 3: a mark's material properties derive from a measurement. If p99 can
    drift from the distribution it summarises, the splotch radius has quietly
    stopped being a measurement of anything - which is the one-byte clip in a
    new costume.
    """
    w = _load(d, "window.json")
    w["contest"]["caliper_ft"]["p99"] = 25.5
    _save(d, "window.json", w)


def m_bias_disclosure(d):
    """The wall text drifting from the measurement it discloses.

    The disclosure is a templated string the piece draws verbatim. A coverage
    figure edited in the artifact - or left behind by a re-run - puts an
    unmeasured number on a public wall, which is the defect the template exists
    to prevent.
    """
    w = _load(d, "window.json")
    w["bias"]["disclosure"][0] = w["bias"]["disclosure"][0].replace("23.2%", "48.0%")
    _save(d, "window.json", w)


def m_trace_anchor(d):
    """A trace moved off the shot it claims to be anchored at."""
    t = _load(d, "traces.json")
    t["traces"][0]["anchor"] = [t["traces"][0]["anchor"][0] + 300,
                                t["traces"][0]["anchor"][1]]
    _save(d, "traces.json", t)


def m_occupancy_share(d):
    """An occupancy band's share detached from its own frame count."""
    w = _load(d, "window.json")
    w["occupancy"]["bands"][0]["share"] = 0.5
    w["occupancy"]["bands"][1]["share"] = \
        round(1.0 - sum(b["share"] for b in w["occupancy"]["bands"][2:]) - 0.5, 4)
    _save(d, "window.json", w)


def m_day_offset_drift(d):
    """A day offset detached from the date it is supposed to measure.

    `day_offsets` is the half a renderer paces on and `day_dates` is the half a
    reader can check, so the one that must not drift silently is the first. A
    stroke paced off this would land on the wrong day of the window with nothing
    on screen to say so.
    """
    p = _load(d, "paint.json")
    p["day_offsets"][40] = p["day_offsets"][40] + 3
    _save(d, "paint.json", p)


def m_day_past_calendar(d):
    """A stroke naming a day the calendar does not have.

    The gate this replaces asked `max(day) < 256` of a uint8 field, which is
    true of every byte that can be stored in it and could not fail. One stroke's
    `day` byte is pushed past the end of `day_dates`: a renderer pacing that
    stroke would look its day up in a calendar that stops short of it.
    """
    p = _load(d, "paint.json")
    rec = p["files"]["index"]["record"]
    size = struct.calcsize(rec)
    raw = bytearray((d / "paint_index.bin").read_bytes())
    s = struct.unpack_from(rec, raw, 0)
    struct.pack_into(rec, raw, 0, *s[:5], len(p["day_dates"]) + 1)
    (d / "paint_index.bin").write_bytes(bytes(raw))


def m_paint_stale_reader(d):
    """The two halves of the project disagreeing about a byte layout.

    Nothing type-checks a record width: site/src/data.ts once went on decoding
    6- and 8-byte paint records after the pipeline moved to 8 and 11, and
    `tsc --noEmit` and `npm run build` both stayed clean while THE HAND drew a
    starburst of garbage. This re-declares the paint records at those old widths
    against the current reader.

    It used to prove the REVERSE direction - a dated waiver outliving the
    mismatch it names - which is what it caught while data.ts was still on the
    old widths. With DECODER_WAIVERS empty that direction cannot be staged at
    all, so the case proves the forward one instead. Same one-line mutation,
    different check.
    """
    p = _load(d, "paint.json")
    p["files"]["vertices"]["bytes_per_record"] = 6
    p["files"]["index"]["bytes_per_record"] = 8
    _save(d, "paint.json", p)


def m_offset_few_votes(d):
    """A non-zero offset accepted on far too few votes.

    The original gate read `votes.games_under_min >= 0 and all(... for k, v in
    event_offsets if abs(k) == 12)`. The first term is a count and cannot be
    negative; the second filters the offset distribution to the search
    boundary, which decide_offset converts to zero before counting, so `all()`
    ran over nothing. Setting games_under_min to 631 left 97 checks passing.
    """
    w = _load(d, "window.json")
    rec = w["recovery"]
    rec["votes"]["all_games_under_min"] = 631
    rec["votes"]["under_min"] = 631
    if rec["accepted_offsets"]:
        rec["accepted_offsets"][0]["votes"] = 3
        rec["min_votes_accepted"] = 3
    _save(d, "window.json", w)


def m_offset_no_lift(d):
    """An accepted shift with no lift over the straight join."""
    w = _load(d, "window.json")
    a = w["recovery"]["accepted_offsets"]
    a[0]["at_zero"] = a[0]["votes"]
    _save(d, "window.json", w)


def m_offset_on_boundary(d):
    """Four hundred games whose argmax landed on the search boundary.

    The shipped gate read offsets_on_search_boundary, which is zero however
    narrow the search is. The number that reveals it was printed, never gated.
    """
    w = _load(d, "window.json")
    w["recovery"]["offsets_rejected_by_reason"]["argmax on the search boundary"] = 400
    _save(d, "window.json", w)


def m_heldout_one_game(d):
    """One testable game, agreeing essentially never.

    The old gate asked only that held_out_agreement was not None and
    held_out_games > 0.
    """
    w = _load(d, "window.json")
    rec = w["recovery"]
    rec["held_out_agreement"] = 0.0001
    rec["held_out_games"] = 1
    for k in rec["held_out_by_outcome"]:
        rec["held_out_by_outcome"][k] = {"games": 0, "agree": 0, "rate": 0.0}
    _save(d, "window.json", w)


def m_heldout_aggregate(d):
    """The headline agreement moved without the evidence moving."""
    w = _load(d, "window.json")
    w["recovery"]["held_out_agreement"] = 0.99
    _save(d, "window.json", w)


def m_offset_direct_search(d):
    """Games decided on the anchor-keyed vector, where zero cannot lose."""
    w = _load(d, "window.json")
    total = sum(w["recovery"]["searched"].values())
    w["recovery"]["searched"] = {"full": total - 445, "direct": 445}
    _save(d, "window.json", w)


def m_paint_coincident(d):
    """Two body slots of one canvas that are one detection reported twice.

    A merged track is perfectly continuous, so every continuity and alignment
    check - including the full-rate realignment in check_strokes - passes on it.
    """
    p = _load(d, "paint.json")
    srec = p["files"]["index"]["record"]
    vrec = p["files"]["vertices"]["record"]
    ssz, vsz = struct.calcsize(srec), struct.calcsize(vrec)
    iraw = (d / "paint_index.bin").read_bytes()
    vraw = bytearray((d / "paint_strokes.bin").read_bytes())
    strokes = [struct.unpack_from(srec, iraw, i * ssz) for i in range(len(iraw) // ssz)]

    first_of = {}
    for s in strokes:
        first_of.setdefault((s[2], s[4]), s)
    canvas0 = strokes[0][2]
    bodies = sorted(k[1] for k in first_of if k[0] == canvas0 and first_of[k][3] == 0)
    src, dst = first_of[(canvas0, bodies[0])], first_of[(canvas0, bodies[1])]
    n = min(src[1], dst[1])
    for k in range(n):
        vraw[(dst[0] + k) * vsz:(dst[0] + k + 1) * vsz] = \
            vraw[(src[0] + k) * vsz:(src[0] + k + 1) * vsz]
    (d / "paint_strokes.bin").write_bytes(bytes(vraw))


def m_paint_teams_shuffled(d):
    """The body slots no longer split into the two teams.

    The site draws slots 0-4 and 5-9 as the two sides. Every body slot is turned
    by two, which keeps eleven strokes and ten distinct slots per canvas - so
    every count and continuity check still passes - while putting two of each
    team among the other's five.
    """
    p = _load(d, "paint.json")
    rec = p["files"]["index"]["record"]
    size = struct.calcsize(rec)
    raw = bytearray((d / "paint_index.bin").read_bytes())
    for i in range(len(raw) // size):
        s = list(struct.unpack_from(rec, raw, i * size))
        if s[3] == 0:
            s[4] = (s[4] + 2) % 10
            struct.pack_into(rec, raw, i * size, *s)
    (d / "paint_index.bin").write_bytes(bytes(raw))


def m_paint_shipped_min(d):
    """A shipped canvas whose two closest bodies sat inside the rule.

    The byte gate works at the storage quantum, because simplification moves
    the drawn line; this is the rule at the precision it was measured at.
    """
    p = _load(d, "paint.json")
    p["coincidence_ft"]["shipped_min"] = 0.0
    _save(d, "paint.json", p)


def m_paint_terminus(d):
    """The paint stops three weeks short of the window's closure."""
    p = _load(d, "paint.json")
    p["date_last"] = "2016-01-03"
    _save(d, "paint.json", p)


def m_allowlist_extra(d):
    """A private artifact quietly added to the list the deploy reads.

    The defect in one line: publishing by editing a file instead of by deciding.
    """
    p = d / "pipeline" / "deploy_allowlist.json"
    a = json.loads(p.read_text())
    a["public"] = sorted(a["public"] + ["acquisition_manifest.json"])
    p.write_text(json.dumps(a, indent=2) + "\n")


def m_allowlist_drop(d):
    """An artifact the piece fetches, dropped from the list the deploy reads."""
    p = d / "pipeline" / "deploy_allowlist.json"
    a = json.loads(p.read_text())
    a["public"] = [f for f in a["public"] if f != "facts.json"]
    p.write_text(json.dumps(a, indent=2) + "\n")


CASES = [
    # --- whole artifacts deleted, which a presence-blind gate once passed -----
    Case("delete-window", ["inventory"], "every required artifact is present",
         _delete("window.json"),
         "the whole window stage deleted, which an earlier gate passed green"),
    Case("delete-measures", ["inventory"], "every required artifact is present",
         _delete("window_measures.bin"), "same, for the caliper binary"),
    Case("delete-paint", ["inventory"], "every required artifact is present",
         _delete("paint.json"), "same, for the paint"),
    Case("delete-strokes", ["inventory"], "every required artifact is present",
         _delete("paint_strokes.bin"), "same, for the stroke vertices"),
    Case("delete-index", ["inventory"], "every required artifact is present",
         _delete("paint_index.bin"), "same, for the stroke index"),
    Case("delete-traces", ["inventory"], "every required artifact is present",
         _delete("traces.json"), "same, for traces.json, which once appeared nowhere in the gate"),

    # --- zeroed, randomised, truncated ---------------------------------------
    Case("zero-measures", ["window"], "the published attempt counts are the ones in the file",
         m_zero_measures, "equal-length zeros, which satisfy a size check exactly"),
    Case("zero-strokes", ["paint"], "the painted seconds are the frames the file actually carries",
         m_zero_strokes, "equal-length zeros in stroke bytes an earlier gate never opened"),
    Case("zero-index", ["paint"], "the canvas ids are a dense range",
         m_zero_index, "equal-length zeros in an index once validated only by byte length"),
    Case("zero-points", ["shot_artifacts"], "samples/grids/points consistent with seasons.json",
         m_zero_points, "equal-length zeros; always caught, kept as a regression"),

    # --- the filing: places are load-bearing geometry -------------------------
    Case("filing-drop", ["filing"],
         "every category the tally counts has a place, and no place has no category",
         m_filing_drop, "a category with no place is a word the filing silently does not strike"),
    Case("filing-zero", ["filing"], "every zone's mean distance sits inside its own zone",
         m_filing_zero, "a zero-filled artifact strikes every word on the hoop"),
    Case("filing-mirror", ["filing"],
         "every category naming a side of the floor has its mean on that side",
         m_filing_mirror,
         "a sign error in the circular mean puts LEFT CORNER 3 in the right corner, "
         "and the picture still looks plausible"),
    Case("filing-count", ["filing"], "the filing and the tally count the same shots",
         m_filing_count, "the two keys one word is drawn from drift apart"),
    Case("filing-backcourt", ["filing"],
         "the three backcourt categories land beyond the plate in every season",
         m_filing_backcourt,
         "the plate would claim to hold ground the record puts beyond it"),
    Case("covering-90-split", ["filing"],
         "the ledger's label budget is the filing's DESCRIPTION budget",
         m_covering_90_split, "two hands stop reading one measurement"),

    # --- the filing's place, taxonomy and schedule gates ----------------------
    Case("place-degenerate", ["filing"],
         "no category carries a degenerate place",
         m_place_degenerate,
         "a concentration above one is arithmetic that cannot have happened"),
    Case("place-band", ["filing"],
         "every distance band's mean sits inside its own band",
         m_place_band, "'8-16 ft.' filing its mean at 20 ft, category against itself"),
    Case("place-centre", ["filing"],
         "every category naming the centre sits within",
         m_place_centre, "the centre category swung off the centreline"),
    Case("place-offplate", ["filing"],
         "every other category lands on the plate",
         m_place_offplate, "an on-plate word filed on ground the plate does not hold"),
    Case("ninety-overflow", ["filing"],
         "every taxonomy's ninety-per-cent set fits inside that taxonomy",
         m_ninety_overflow, "a covering count larger than the taxonomy it covers"),
    Case("taxonomy-title", ["filing"],
         "every taxonomy names the database column it is",
         m_taxonomy_title, "a title renamed out from under its own tallies"),
    Case("taxonomy-column", ["filing"],
         "those columns are the ones the vocabulary counts",
         m_taxonomy_column, "the filing citing a column the vocabulary never measured"),
    Case("schedule-rule", ["filing"],
         "the filing schedule is the rule it says it is",
         m_schedule_rule, "two cycling seasons swapped against the stated rule"),
    Case("schedule-missing", ["filing"],
         "the schedule shows all six taxonomies across the corpus",
         m_schedule_missing, "one of the record's six readings never filed at all"),
    Case("schedule-forced", ["filing"],
         "the one season the taxonomy disagrees with its own era files by TYPE",
         m_schedule_forced, "the one disclosing filing erased"),
    Case("schedule-description", ["filing"],
         "DESCRIPTION is filed in exactly the seasons the vocabulary moved",
         m_schedule_description,
         "a vocabulary change claimed for a season that held still"),

    # --- the pin is followed --------------------------------------------------
    Case("pin-unfollow", ["filing"],
         "every sample pin row is the sentinel's cell, and every cell row is pinned",
         m_pin_unfollow,
         "a pile shot released into the scatter is drawn twice - once by the "
         "pin, once as a mark"),
    Case("unplaced-drift", ["filing"],
         "every taxonomy's unplaced count is the pile the pin carries",
         m_unplaced_drift,
         "a category quietly places a slice of the pile the pin already carries"),

    # --- where the record's refusal actually is -------------------------------
    Case("sentinel-move", ["filing"],
         "origin_snapped is the refusal only when the refusal is at the origin",
         m_sentinel_move,
         "a refusal filed half a foot from the rim, claimed as one filed on it"),
    Case("sentinel-band", ["filing"],
         "no season's lead over the runner-up falls in the empty band",
         m_sentinel_band,
         "the separation the classification is read from stops existing"),
    Case("sentinel-sighted", ["filing"],
         "the seasons in which the record refuses no rim shot at all",
         m_sentinel_sighted, "a refusing season relabelled as a sighted one"),

    # --- the pile is not one thing, and the regime says so --------------------
    Case("regime-vs-sentinel", ["resolution"],
         "no season is labelled as placing every rim shot while its sentinel refuses",
         m_regime_vs_sentinel,
         "two keys of one artifact disagreeing about one fact, with only one gated"),
    Case("regime-refusing", ["resolution"],
         "no season is labelled as refusing while its sentinel places every rim shot",
         m_regime_refusing, "the same contradiction the other way round"),
    Case("sentinel-kind", ["filing"],
         "the sentinel's kind is what its own two measurements say",
         m_sentinel_kind, "a dunk convention relabelled as the tip-and-putback one"),
    Case("sentinel-fg-band", ["filing"],
         "no season's pile falls inside either empty band the kinds are read from",
         m_sentinel_fg_band, "the gap the two refusals are told apart by, filled in"),
    Case("pile-vocabulary", ["filing"],
         "the pile is described in the record's own vocabulary",
         m_pile_vocabulary, "a name claiming more of its own season than the season holds"),
    Case("caption-population", ["filing"],
         "what the plate calls the refusal is the head of the pile it draws",
         m_caption_population,
         "the pin's count from one population and its name from another"),

    # --- the second instrument on the record's own refusal --------------------
    Case("corroboration-stale", ["window"],
         "the corroborated coordinate is the one the record was measured to pile on",
         m_corroboration_stale, "evidence left describing a coordinate that has moved"),
    Case("corroboration-verdict", ["window"],
         "`dispersed` is what the feed's own spread says",
         m_corroboration_verdict, "the numbers stay right and only the claim is wrong"),
    Case("corroboration-scope", ["window"],
         "the corroboration says how little of the season it reaches",
         m_corroboration_scope, "one of six seasons reported as the whole finding"),

    Case("readme-attempts", ["readme"],
         "every gated README claim is what the artifact says",
         m_readme_attempts, "the README's headline attempt count drifting from the table",
         scope="repo"),
    Case("readme-figure", ["readme"],
         "every gated README claim is what the artifact says",
         m_readme_figure,
         "a figure drifting in the file the public repo opens on",
         scope="repo"),
    Case("readme-drift-share", ["readme"],
         "every gated README claim is what the artifact says",
         m_readme_drift_share, "a README percentage a point away from the season table",
         scope="repo"),
    Case("readme-dropped", ["readme"],
         "every gated README claim is what the artifact says",
         m_readme_dropped, "a gated figure dropped from the README instead of corrected",
         scope="repo"),

    # --- the palette: the claim, and the values it is about -------------------
    Case("palette-collide", ["palette"], "every condition clears the declared floor",
         m_palette_collide, "two of the league's categories drawn in one colour"),
    Case("palette-stale", ["palette"], "every filed separation is what the metric gives",
         m_palette_stale, "the table stops describing the palette it is a table of"),
    Case("palette-verdict", ["palette"],
         "the artifact's target verdict is its own list of failures",
         m_palette_verdict, "the numbers stay right and only the claim about them is wrong"),
    Case("palette-source-drift", ["palette"],
         "the measured palette is the palette the site draws",
         m_palette_source_drift, "a hue edited in the site without re-measuring",
         scope="repo"),
    Case("random-measures", ["window"], "every filed bucket is one of the published categories",
         m_random_measures, "structure destroyed, length preserved"),
    Case("random-strokes", ["paint"], "no stroke spans more frames than the possession it was cut from",
         m_random_strokes, "structure destroyed, length preserved"),
    Case("random-index", ["paint"], "the stroke index partitions the vertex array",
         m_random_index, "structure destroyed, length preserved"),
    Case("random-points", ["shot_artifacts"], "samples/grids/points consistent with seasons.json",
         m_random_points, "structure destroyed, length preserved"),
    Case("truncate-measures", ["window"], "measures.bin holds every measured shot",
         m_truncate_measures, "one record short of what the artifact declares"),
    Case("truncate-strokes", ["paint"], "the vertex array ends exactly where the last stroke does",
         m_truncate_strokes, "one vertex short: the index no longer partitions"),
    Case("truncate-index", ["paint"], "index covers every stroke",
         m_truncate_index, "one stroke short of the declared count"),
    Case("truncate-points", ["shot_artifacts"], "samples/grids/points consistent with seasons.json",
         m_truncate_points, "one cell short of the declared count"),

    # --- values that were never compared against anything --------------------
    Case("approach-999", ["window"], "every approach sample is a distance this floor can hold",
         m_approach_999, "a curve of the right length and no meaning"),
    Case("bucket-bounds", ["window"],
         "every record's category follows from its own distance and the published bounds",
         m_bucket_bounds, "decorative bounds: no record reclassified from its own distance"),
    Case("bias-zero", ["window"], "the gap is the difference between the two figures beside it",
         m_bias_zero, "the recovery bias declared absent, which an earlier gate allowed and it cannot be"),
    Case("overlap-strokes", ["paint"], "the stroke index partitions the vertex array",
         m_overlap_strokes, "two strokes sharing vertices, same file length"),
    Case("hero-jump", ["window"], "no hero's bound shooter makes a step no body could make",
         m_hero_jump, "a 20 ft step inside one 40 ms frame"),
    Case("season-share", ["spine"], "2015-16 mid-range share",
         m_season_share, "the ground truth moved by a thousandth"),
    Case("zone-byte", ["shot_artifacts"],
         "every points cell's league label is its own region or a boundary of it",
         m_zone_byte, "Rule 4: a colour that is no longer a measurement"),
    Case("zero-points-day", ["shot_artifacts"],
         "points_by_day reconciles with points/season_2015.bin per coordinate",
         m_zero_points_day, "the calendar zeroed while the season stands"),
    Case("points-day-one-shot", ["shot_artifacts"],
         "points_by_day reconciles with points/season_2015.bin per coordinate",
         m_points_day_one_shot,
         "the re-clock's acceptance identity: one unit off, red"),
    Case("points-day-stray-day", ["shot_artifacts"],
         "points_by_day carries the window's own calendar",
         m_points_day_stray_day, "a day the season never played"),
    Case("points-day-disorder", ["shot_artifacts"],
         "points_by_day is filed in its fold order, whole records",
         m_points_day_disorder, "the disclosed emphasis order silently broken"),
    Case("truncate-points-day", ["shot_artifacts"],
         "points_by_day is filed in its fold order, whole records",
         m_truncate_points_day, "a record lost off the season's tail"),
    Case("ledger-days-rename", ["ledger_days"],
         "the ledger's days sum to the season's own descriptions",
         m_ledger_days_rename, "one shot filed under another phrase, every day's total intact"),
    Case("ledger-days-window-end", ["ledger_days"],
         "the ledger's days are the window's own calendar",
         m_ledger_days_window_end, "a window one day longer than the corpus"),
    Case("ledger-days-redated", ["ledger_days"],
         "each day's descriptions stand on that day's points",
         m_ledger_days_redated, "one shot moved to another day, every phrase's sum intact"),
    Case("ledger-days-unplaced-redated", ["ledger_days"],
         "the unplaced pile's days are the points filed on its coordinate",
         m_ledger_days_unplaced_redated, "one unplaced shot counted a day late, the pile's total intact"),
    Case("ledger-days-sample-shift", ["ledger_days"],
         "every sample shot's day is a day the calendar files it on",
         m_ledger_days_sample_shift, "the right days attached to the wrong shots"),
    Case("ledger-days-one-moved", ["ledger_days"],
         "the one possession's row is the record's, where the game says it is",
         m_ledger_days_one_moved, "a row that is not the possession's, a foot and a half off"),
    Case("unknown-file", ["inventory"], "no unknown file has appeared under data/processed/",
         m_unknown_file, "an undeclared artifact - the hook the deploy allowlist hangs off"),

    # --- paint defects that once shipped, kept as regressions ----------------
    Case("paint-residual", ["paint"],
         "no canvas ships an anchor residual over the corroboration threshold",
         m_paint_residual, "a file checked against itself"),
    Case("chord", ["paint"], "no drawn segment exceeds the arc measured for it",
         m_chord, "chords no arc allows, in bytes nothing used to open"),

    # --- each figure is what the bytes beneath it say ------------------------
    Case("measures-count", ["window"], "measures.bin holds the record count it declares",
         m_measures_count, "the declared count and the file's contents parting company"),
    Case("clip", ["window"], "every caliper is the distance between its own endpoints",
         m_clip, "the one-byte caliper clip, put back"),
    Case("ceiling", ["window"], "no caliper is filed at the encoding's ceiling",
         m_ceiling, "a caliper the encoding could not say"),
    Case("caliper-p99", ["window"], "every published caliper percentile is the one in the file",
         m_caliper_p99, "the reference a mark's radius is measured against, detached"),
    Case("bias-disclosure", ["window"],
         "the disclosure the piece draws is composed of the figures beside it",
         m_bias_disclosure, "wall text drifting from its own measurement"),
    Case("trace-anchor", ["traces"], "every trace's release point is the residual it reports",
         m_trace_anchor, "a gesture drawn at a dot it does not belong to"),
    Case("occupancy-share", ["window"], "every band's share is its own count",
         m_occupancy_share, "a published share detached from the count beneath it"),
    Case("stale-reader", ["inventory"], "the site decodes the records the pipeline writes",
         m_paint_stale_reader, "a renderer reading a byte layout the pipeline stopped writing"),
    Case("day-offset-drift", ["paint"],
         "every day offset is its own date's distance from the first",
         m_day_offset_drift, "the calendar a hand paces on, detached from its own dates"),
    Case("day-past-calendar", ["paint"], "every stroke's day names a day the calendar has",
         m_day_past_calendar, "a day index past the end of the calendar it indexes"),

    # --- window and paint gates that once could not fail ---------------------
    # These were first shown to go red in break_gates.py. They live here so the
    # fast in-process suite covers them too, and break_gates runs the same list
    # end to end through a real subprocess.
    Case("offset-few-votes", ["window"], "no accepted shift falls below the minimum vote count",
         m_offset_few_votes, "an offset accepted on too few votes - the old gate was a tautology"),
    Case("offset-no-lift", ["window"],
         "every accepted shift clears the straight join by the declared factor",
         m_offset_no_lift, "an accepted shift with no lift over the straight join"),
    Case("offset-on-boundary", ["window"],
         "no game's argmax was refused for landing on the search boundary",
         m_offset_on_boundary,
         "boundary argmaxes, once hidden behind a count zero by construction"),
    Case("heldout-one-game", ["window"], "the held-out split is drawn from most of the corpus",
         m_heldout_one_game, "'the figure exists' passed with one game agreeing 0.0001"),
    Case("heldout-aggregate", ["window"], "the held-out aggregate is the split it summarises",
         m_heldout_aggregate, "the headline moved without the evidence moving"),
    Case("offset-direct-search", ["window"],
         "every game's offset was decided on the full release set",
         m_offset_direct_search, "445 games decided on a vector where zero could not lose"),
    Case("paint-coincident", ["paint"], "no canvas draws two bodies inside one coordinate quantum",
         m_paint_coincident, "Rule 7: one detection painted twice, perfectly continuous"),
    Case("paint-teams-shuffled", ["paint"],
         "no canvas files the shot's nearest defender among the shooter's own five",
         m_paint_teams_shuffled, "the players drawn on the wrong sides, every count intact"),
    Case("paint-shipped-min", ["paint"],
         "no shipped canvas holds two bodies closer than the rule allows",
         m_paint_shipped_min, "Rule 7 at the precision it was measured at"),
    Case("paint-terminus", ["paint"], "the paint reaches the window's opening and its closure",
         m_paint_terminus, "THE HAND stopping three weeks short of what it is about"),

    # --- gates that read outside data/processed/ ----------------------------
    Case("allowlist-extra", ["deploy"], "the allowlist the site reads is the table the gate holds",
         m_allowlist_extra, "publishing by editing a file instead of by deciding",
         scope="repo"),
    Case("allowlist-drop", ["deploy"], "the allowlist the site reads is the table the gate holds",
         m_allowlist_drop, "an artifact the piece fetches, silently unpublished",
         scope="repo"),

    # --- THE QUARREL, the first artifact added under the allowlist mechanism,
    # so its defects are also the mechanism's first test ------------------------
    Case("delete-quarrel", ["inventory"], "every required artifact is present",
         _delete("quarrel.bin"), "the two instruments' disagreement, deleted whole"),
    Case("zero-quarrel", ["window"],
         "the shipped bytes reproduce disagreement.median_ft within the storage quantum",
         m_zero_quarrel,
         "equal-length zeros: every segment collapses to the origin and the summary "
         "no longer describes the bytes"),
    Case("truncate-quarrel", ["window"], "quarrel.bin holds the record count it declares",
         m_truncate_quarrel, "one record shaved off the end"),
    Case("quarrel-shift", ["window"],
         "the shipped bytes reproduce disagreement.median_ft within the storage quantum",
         m_quarrel_shift,
         "every feed endpoint dragged two feet: the file stays well-formed and only "
         "the reconciliation with the full-precision summary can notice"),
    Case("quarrel-widen", ["window"], "the quarrel record is two endpoints and a day, nothing else",
         m_quarrel_widen,
         "identity returning as a sixth field, with the declaration updated to agree "
         "with itself - only the PINNED layout refuses it"),
    Case("quarrel-off-plate", ["window"],
         "records with an endpoint outside the plate box match the declared count",
         m_quarrel_off_plate, "the published off-plate count silently understating"),
    Case("quarrel-scope-drift", ["window"],
         "the quarrel's scope line quotes its own population and centre",
         m_quarrel_scope, "wall text drifting from the artifact it rides in"),

    # --- THE SLATE, the night's artifact --------------------------------------
    Case("crowd-widen", ["crowd"], "the crowd's records are the pinned ones",
         m_crowd_widen, "a byte of identity appended to every crowd index record"),
    Case("crowd-names-a-game", ["crowd"], "the crowd names no player, game, event or clock",
         m_crowd_names_a_game, "a game id written into the crowd's summary"),
    Case("crowd-other-night", ["crowd"],
         "the crowd's night and day zero are the slate's and the corpus's",
         m_crowd_other_night, "the crowd's night moved a day off the slate's"),
    Case("crowd-truncate-index", ["crowd"], "crowd_index.bin holds the stroke count it declares",
         m_crowd_truncate_index, "one stroke shaved off the end of the crowd"),
    Case("crowd-truncate-vertices", ["crowd"],
         "crowd_strokes.bin holds the vertex count it declares",
         m_crowd_truncate_vertices, "one vertex shaved off the end of the crowd"),
    Case("crowd-gap", ["crowd"], "the crowd's index partitions its vertex array",
         m_crowd_gap, "a stroke that begins one vertex late"),
    Case("crowd-count-off", ["crowd"], "the crowd's canvas counts are the bytes' own",
         m_crowd_count_off, "one more canvas declared than the bytes hold"),
    Case("crowd-no-ball", ["crowd"],
         "every canvas of the crowd has the ball, at least ten bodies and one day",
         m_crowd_no_ball, "a canvas whose ball was refiled as a body"),
    Case("crowd-season-out-of-order", ["crowd"],
         "the season's canvases are filed in the order of their days",
         m_crowd_season_out_of_order, "the first canvas dated after all the rest"),
    Case("crowd-night-strays", ["crowd"],
         "the canvases after the season's are all the night's, and the night's count is the bytes'",
         m_crowd_night_strays, "one of the night's canvases filed a day late"),
    Case("crowd-short-arc", ["crowd"],
         "no crowd chord outruns its own arc beyond the storage quantum",
         m_crowd_short_arc, "a span with no arc between two places"),
    Case("crowd-impossible-speed", ["crowd"], "no crowd span implies an impossible speed",
         m_crowd_impossible_speed, "a mile in one frame"),
    Case("crowd-long-stroke", ["crowd"],
         "no crowd stroke runs longer than the canvas it belongs to",
         m_crowd_long_stroke, "ten seconds added to a five-second canvas"),
    Case("zero-crowd", ["crowd"],
         "the shipped bytes reproduce the crowd's declared arc and painted frames",
         m_zero_crowd, "the crowd's vertices zeroed in place"),
    Case("delete-slate", ["inventory"], "every required artifact is present",
         _delete("slate_strokes.bin"), "the night's paths, deleted whole"),
    Case("zero-slate", ["slate"],
         "the shipped bytes reproduce the slate's own declared arc",
         m_zero_slate,
         "equal-length zeros: every path collapses to the origin and the summary "
         "no longer describes the bytes"),
    Case("truncate-slate", ["slate"], "slate_index.bin holds the path count it declares",
         m_truncate_slate, "one path shaved off the end"),
    Case("slate-widen", ["slate"],
         "the slate index record is a span offset and a folded path, nothing else",
         m_slate_widen,
         "identity returning as a fifth field, with the declaration updated to "
         "agree with itself - only the PINNED layout refuses it"),
    Case("slate-overrun", ["slate"], "every slate path fits inside the found span",
         m_slate_overrun, "one path pushed past the span the night declares"),

    # --- THE GAME and THE WASH, the four scales' artifacts --------------------
    Case("delete-game", ["inventory"], "every required artifact is present",
         _delete("game_strokes.bin"), "the game's strokes, deleted whole"),
    Case("zero-game", ["game"],
         "the shipped bytes reproduce the game's own declared arc",
         m_zero_game,
         "equal-length zeros: every path collapses to the origin and the summary "
         "no longer describes the bytes"),
    Case("truncate-game", ["game"], "game_index.bin holds the path count it declares",
         m_truncate_game, "one path shaved off the end"),
    Case("game-widen", ["game"],
         "the game index record is period timing, a kind and a slot, nothing else",
         m_game_widen,
         "identity returning as a seventh field, with the declaration updated to "
         "agree with itself - only the PINNED layout refuses it"),
    Case("game-overrun", ["game"], "every game path fits inside its own period",
         m_game_overrun, "one path pushed past its period's own frame count"),
    Case("game-dt-burst", ["game"], "no span outlives the split guard",
         m_game_dt_burst,
         "the split guard bypassed with the painted-frames total left agreeing"),
    Case("game-slot-clash", ["game"], "no period's slot is two bodies at once",
         m_game_slot_clash,
         "two bodies filed under one period's slot over the same frames"),
    Case("game-event-miscount", ["game"], "the events block counts its own lists",
         m_game_event_miscount, "a declared event count drifting from its list"),
    Case("game-possession-drift", ["game"],
         "the possession is a time-clip ending at its own shot",
         m_game_possession_drift,
         "the nested possession sliding off the release it claims to end at"),
    Case("game-selection-drift", ["game"],
         "the chosen game is the selection's own unique argmax",
         m_game_selection_drift,
         "the disclosed selection no longer selecting the shipped game"),
    Case("game-outgrows-night", ["game"], "the game's cells never exceed its night's",
         m_game_outgrows_night,
         "the nesting broken upward: the game claiming more of a cell than the "
         "night that contains it"),
    Case("delete-wash", ["inventory"], "every required artifact is present",
         _delete("wash.bin"), "the dried ground, deleted whole"),
    Case("zero-wash", ["window"], "the wash's positions are the sum of its own cells",
         m_zero_wash,
         "equal-length zeros: every raster empties and the declared total no "
         "longer describes the bytes"),
    Case("truncate-wash", ["window"], "wash.bin holds the raster count it declares",
         m_truncate_wash, "one game day shaved off the end"),
    Case("wash-day-extra", ["window"],
         "the wash's days are the corpus's own game days, once each, in order",
         m_wash_day_extra,
         "a dead day quietly gaining a raster with every declaration updated - "
         "only the pinned day count refuses it"),
    Case("wash-thin", ["game"], "the game's cells never exceed its night's",
         m_wash_thin,
         "the nesting broken downward: the night thinned under the game it "
         "contains, caught only by the cross-artifact subset gate"),
]

BY_NAME = {c.name: c for c in CASES}


def run_mutations(processed=PROCESSED_DIR, only=None, quiet=False):
    """Apply each mutation to a copy and require its own check to go red.

    Returns True when every case is caught by the check that owns it.
    """
    from qa import run_groups  # noqa: PLC0415

    cases = [BY_NAME[only]] if only else CASES
    print(f"\nMutations: {len(cases)} defects, each against the check that owns it")
    results = []
    with tempfile.TemporaryDirectory() as tmp:
        pristine = Path(tmp) / "pristine"
        shutil.copytree(processed, pristine)
        root = Path(tmp) / "work"

        # A repo-shaped root, not a bare processed directory: the `readme`,
        # `deploy` and `palette` groups read README.md,
        # pipeline/deploy_allowlist.json and the site's palette source, and a
        # gate that cannot be aimed at a copy cannot be mutation-tested at all.
        #
        # ADD A SITE FILE HERE WHEN A GATE STARTS READING ONE. The failure is
        # loud but confusing: the group fails on "…is readable" for every case in
        # its list, so every one of its mutations reports WRONG CHECK rather than
        # the check it actually owns.
        def stage():
            shutil.rmtree(root, ignore_errors=True)
            (root / "data").mkdir(parents=True)
            shutil.copytree(pristine, root / "data" / "processed")
            (root / "pipeline").mkdir(exist_ok=True)
            for rel in ("README.md", "pipeline/deploy_allowlist.json",
                        "site/src/palette.ts"):
                src = REPO_ROOT / rel
                if src.exists():
                    dst = root / rel
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(src, dst)

        for c in cases:
            stage()
            work = root / "data" / "processed"
            c.mutate(root if c.scope == "repo" else work)
            g = run_groups(c.groups, work, allow_raw=False, quiet=True, repo=root)
            named = any(c.catches in n for n in g.names())
            caught = bool(g.failures) and named
            results.append((c, caught, g))
            flag = "RED (good)" if caught else \
                   ("WRONG CHECK" if g.failures else "STILL GREEN")
            print(f"  {flag:<12} {c.name:<18} -> {c.catches!r}")
            if not caught and not quiet:
                print(f"       instead: {g.names()[:4] or 'nothing failed'}")

    bad = [c.name for c, ok, _ in results if not ok]
    print(f"  {len(results) - len(bad)}/{len(results)} defects are caught by their own "
          f"check")
    if bad:
        print(f"  MUTATIONS SURVIVED: {', '.join(bad)}")
    return not bad


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--case", choices=sorted(BY_NAME))
    ap.add_argument("--processed", default=str(PROCESSED_DIR))
    ap.add_argument("--list", action="store_true")
    args = ap.parse_args()
    require_env()
    if args.list:
        for c in CASES:
            print(f"{c.name:<18} [{','.join(c.groups)}] {c.why}")
            print(f"{'':<18} -> {c.catches}")
        return
    sys.exit(0 if run_mutations(Path(args.processed), only=args.case) else 1)


if __name__ == "__main__":
    main()
