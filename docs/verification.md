# How FADEAWAY is verified

## The rules the code enforces

1. **Honesty.** Every displayed or quoted number comes from a script output and is regenerable.
   The few typed by hand, the README's figures, are gated claims: each figure is checked against
   the artifact it came from, whatever the words around it say.
2. **Acceptance.** The pipeline must reproduce a fixed acceptance table (`TABLE_1_6` in
   `pipeline/qa.py`) exactly. If the numbers differ, the pipeline is wrong.
3. **Grain is a measurement, not a mood.** A material property of a mark that cannot be measured
   is an authored constant; those declared in `site/src/scalars.ts` are listed in
   [material-scalars.md](material-scalars.md).
4. **Colour is measured, never chosen.** Hue exposes the NBA's own zone partition and never adds a
   classification of ours; `pipeline/palette.py` measures the seven hues the site draws.
5. **Determinism.** A frame depends only on `(mode, t)` and the loaded data. Caches are rebuilt,
   never accumulated, and the purity probe compares the same instant reached by different seek
   paths.
6. **Data rights.** Bulk NBA data is never committed; derived data is.
7. **Every stroke stays one traceable record.** No particle systems, no synthesised motion. A
   stroke's tip travels the stored chord between two recorded vertices, so every position drawn
   lies on the record's own polyline. The one possession and the one game of 2015-16 are laid in
   their recorded time. The night and the season lay each possession faster or slower than it
   was played, so that hundreds and then thousands fit their stretch of the loop
   (`site/src/modes/crowd.ts`), but along the same vertices in the same order.

## The gate

A bare `python pipeline/qa.py`, run from the Python 3.9 environment in the README's Quick
start, is the full shipping gate: every check group plus the fault
catalogue. It needs the raw dumps that `pipeline/acquire.py` mirrors, which are gitignored, so a
public clone runs `--no-raw`, prints `QA GREEN (REDUCED ...)` and names what it did not check.

Two jobs. First, regenerated aggregates must reproduce the acceptance table exactly. Second,
every artifact the piece ships must be present and semantically whole: every binary is decoded,
every headline figure is recomputed from an independent path, and every figure the README
states is held to the artifact it came from.

Each defect in `pipeline/checks/mutations.py` is reintroduced on a copy of the artifacts and
documents and must be caught by the named check that owns it; a catch by an unrelated check is a
failure of the suite, and a mutation nothing catches is reported as STILL GREEN.

The league's seven-region map of the floor exists in Python and in TypeScript, and both are held
to one committed fixture (`npm run gate`). The same command holds the address table: which entry
each query string opens. Each binary format declares its byte layout once, and the Python writer
and the TypeScript decoder are checked against it in both directions.
`site/scripts/check-numbers.mjs` fails the build on a printed string carrying a digit that is
neither read from an artifact nor allowlisted with a reason, and `npm run disclose` regenerates
the scalar disclosure from the register.

```bash
python3 pipeline/qa.py                       # the full gate (raw dumps present)
python3 pipeline/qa.py --no-raw              # a public clone
python3 pipeline/qa.py --only window,paint   # one or more check groups
python3 pipeline/checks/mutations.py --list  # every seeded defect and the check that owns it
python3 pipeline/checks/break_gates.py       # the same catalogue through real subprocesses (needs raw dumps)
python3 pipeline/checks/fixtures.py          # the window stage's offset, touch and shooter rules on synthetic inputs (run in CI)
python3 pipeline/checks/check_heroes.py      # the four hero calipers in window.json, checked as geometry (run in CI)
python3 pipeline/checks/capture_grid.py      # the lines the record files shots on, per season and axis: printed, not gated
cd site && npm test && npm run build         # the source checks, then the gated build
cd site && npm run motion -- --assert        # no rendering stands frozen for over 3 s anywhere in the loop (needs `npm run dev` running)
```

## Running the pipeline from the raw archives

```bash
python3 pipeline/acquire.py         # 30 season dumps -> data/shots/ + sha256 manifest
python3 pipeline/aggregate.py       # shares, samples, density grids, resolution regimes
python3 pipeline/qa.py              # acceptance gate: must reproduce the acceptance table exactly
python3 pipeline/sportvu_probe.py   # verifies the 2015-16 tracking corpus is still there
python3 pipeline/bloom.py           # the curated ball traces, anchored at their own shot dots
python3 pipeline/window.py --probe-gate   # must reproduce the committed corpus fixture first
python3 pipeline/window.py          # every tracking game -> the caliper, occupancy, the inventory
python3 pipeline/window.py --reduce       # fold the per-game artifacts into what the piece reads
python3 pipeline/paint.py           # THE HAND: the strokes, from one possession per game
python3 pipeline/paint.py --reduce
python3 pipeline/slate.py           # THE SLATE: one night's games, folded
python3 pipeline/game.py            # THE GAME: one full game, all ten bodies and the ball
python3 pipeline/crowd.py           # the night and the season: possessions from every tracked game, no identity
python3 pipeline/crowd.py --reduce  # fold the per-game canvases into what the piece reads
python3 pipeline/ledger_days.py     # THE LEDGER's calendar: 2015-16's shot descriptions by day (after aggregate.py and game.py)
python3 pipeline/facts.py           # the residue no dump supplies: cited history + derived schedule
python3 pipeline/palette.py         # measures THE FIELD's seven hues; the gate FAILS if it never ran
```

`acquire.py` mirrors tens of megabytes and unlocks the full gate; the tracking corpus is several
gigabytes and unlocks the window, paint, slate, game and crowd stages. `bloom.py` and `window.py` need
one of `py7zr`, `p7zip` or `bsdtar` to read the archives. `window.py` writes one artifact per
game, so a run resumes where it stopped; leave `--jobs` alone, the stage is bound by memory. The
pins in `.python-version` and `requirements.txt` are the interpreter and libraries every
published number was produced with.

## Probing the piece

Four diagnostics sit behind `?probe=`: `purity`, `perf`, `continuity` and `shots`. None is
reachable from the exhibit path and none is wired into the build. They drive an installed Google
Chrome through Playwright against `npm run dev`; verdicts land in the gitignored `docs/probe/`.

```bash
cd site && npm run probe:purity           # the same instant reached five ways, compared by hash
cd site && npm run probe:purity -- --t 7.9,8.0167,8.5,11.4,16.0167 --mode plate,field,ledger,measure  # the instants that reach the prelude's building ahead: run when that path changes
cd site && npm run probe:purity -- --against <name> --expect-unchanged plate,field,ledger,measure,hand,stack  # a change meant to move no pixel: fails on a hash that differs from the named run's
cd site && npm run probe:perf -- --assert-presentation
cd site && npm run probe:perf -- --mode plate --t <seconds> --frames <n> --warmup 0 --pace 13 --surface laptop --assert-built-ahead  # a paced walk across a season change: fails if a layer was baked whole or an order sorted on a frame of it
cd site && npm run probe:continuity       # consecutive frames of the moving passages, compared
cd site && npm run check:continuity       # that probe's measures, each shown failing
cd site && npm run shots -- --list hands  # exact frames, for looking at
cd site && npm run playback -- --out <name> --t <seconds> --seconds <n>  # the full work's own playback: frame intervals, requests, loading state
cd site && npm run smoke                  # every public address loaded at the laptop's size and a phone's: fails on a page error, a fault screen or an empty canvas
cd site && npm run check:landing          # the player at ?experience=player: what it draws with, where its controls sit, what a pick and a seek cost; --film, --pairs, --sweep and --delay <ms> add captures and timings under docs/shots/landing/
```

Read a purity verdict on the **RENDERER** arm against the run's own measured noise floor:
Canvas2D rasterisation is not bit-stable under memory pressure, and `aboveNoise` keeps a hard
floor of its own. `--out` is a NAME, not a path. `npm run shots` is not a gate and must not
become one.

## Deploying, and what is public

`cd site && npm run deploy:pages` builds and publishes `dist/` to `gh-pages`, and refuses unless
the checkout is a clean `master` that the remote also holds and a bare gate run is green. CI
verifies and never publishes. The site serves exactly one list: the `public` column of
`REQUIRED_ARTIFACTS` in `pipeline/qa.py`, written to `pipeline/deploy_allowlist.json`, copied by
`sync-data.mjs` and graded on the real `dist/` by `check-public-data.mjs`. The repository carries
all of `data/processed/`, served or not, so the pipeline stays reproducible; no raw data is
tracked. Published by decision: `points/*.bin` whole, `traces.json` with player names, game ids,
matchups and dates, and anonymised paint scenes and crowd possessions with no player, game,
event or clock.
