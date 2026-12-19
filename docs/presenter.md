# Viewing and presenting FADEAWAY

The piece has one canvas and one time value. Everything below is a way of choosing which
instant to look at, and in which rendering.

## Entry points

- A bare `/` opens the player, the public landing page: the full work's own canvas, playing
  the field from a few seconds into the first season, with a panel to choose the rendering,
  pause, scrub and step through the stops, a door to the overview and a door to the full work.
  A visitor who asks for reduced motion gets it paused. `?experience=player` opens the same.
  Beside it, `&t=` or `&year=` chooses where it opens; `&mode=<id>` opens with that rendering
  held, at `&t=` if one is given; and `&stop=<id>` opens at that stop in its rendering
  (`window.crest`, which belongs to none, opens in the field).
- `?experience=overview` plays the guided overview: one fast pass along the loop that changes
  rendering as it goes. The plate draws the first season arriving, the field runs the seasons
  up to 2014-15 as a time-lapse, 2015-16 goes from one possession (the measure) to a night (the
  plate) to the season (the hand, then the ledger's words), and the field runs the seasons
  since. The title block names the season and the rendering, and a `FULL WORK` link leaves it.
  `&t=` opens it that many of its own seconds in. `BACK TO THE START` (or Escape) returns to
  the player.
- `?experience=full` plays the complete work without chrome: five passes of the loop, each in
  one rendering from the first season to the last. Add `&mode=<id>` to hold one rendering for
  every pass. A moving pointer shows the cursor briefly; Escape
  returns to the player.
- `?talk` opens the full work with the presenter rail, paused; add `&autoplay=1` to start it
  moving. `?nav` adds the rail to an autoplaying full view.
- `?display=near|room` selects legibility for viewer distance. Every entry defaults to `room`.

## Direct addresses

`?t=<seconds>`, `?year=<YYYY>`, `?stop=<semantic-id>`, `?mode=<id>` and `?ops=<letters>` all
compose. `?stop=` is the durable form for citing a frame: the ids are stable across edits to the
schedule where a raw `t` is not. Examples: `hand.game`, `plate.shell`, `ledger.crest`,
`measure.terminal`, `window.crest`. **CITE THIS FRAME** in the rail copies
the current frame's address to the clipboard.

## The renderings

Five renderings draw the same record. The full work gives each of them one whole pass of the
loop, in the order below.

In the player the panel's first group is the choice of rendering, and one of the five is always
held. Only choosing a rendering changes it, at the same instant (from the prelude, at the first
season): by its name, by `h` for the next one, or by the arrow keys while the names have
keyboard focus. Scrubbing, stepping, the arrows elsewhere and `home`/`end` move through time
and never change how it is drawn. The scrub is one loop: 2015-16 is the marked stretch, the first and last seasons
are at its ends, and the time and season under the pointer show while it hovers or drags.

- **the plate**: the evidence, every filed coordinate as a mark;
- **the field**: the same record in the league's own zone colours;
- **the ledger**: the record's vocabulary, each season's action types written where those shots
  fell, with a table beside the court giving each phrase's count, share and average distance;
  in 2015-16 the table counts day by day while the court's words crowd past reading;
- **the measure**: one published statistic, closest-defender distance, made in front of you for
  the days it can be made;
- **the hand**: paint, whose strokes are real player trajectories from the tracking window.

A sixth, **the stack**, is presenter-only (`?mode=stack` needs `?talk` or a visible `?nav`). It
composites the others' material one named interpretive operation at a time, and with everything
applied the plate becomes illegible, which is the point. Its eight operations take one letter
each (`l` `c` `i` `b` `d` `n` `e` `j`, and `a` for ALL RENDERINGS), and the same letters form
the URL token, so a configured frame such as `?talk&mode=stack&ops=lcij&stop=window.crest`
reopens exactly.

## Keys

In the player:

| key | action |
|---|---|
| `space` | pause or resume (so does a click on the canvas); while one of the panel's controls, a door or the credit's link has keyboard focus, the key is that control's |
| `←` `→` | back or forward by the scrub's step; with `shift`, by its coarse step |
| `,` `.` | previous / next stop of the rendering on screen |
| `home` `end` | the start / end of the loop |
| `h` | hold the next rendering at the same instant; from the prelude, at the first season |

In `?experience=full` and `?experience=overview`, `escape` goes back to the player.

With `?talk` or `?nav`:

| key | action |
|---|---|
| `space` | pause |
| `f` | fermata: hold the current frame |
| `0` | the start |
| `1` to `5` | the acts |
| `6` to `9` | the four shared beats inside the tracking window |
| `w` | the window |
| `x` | the cut |
| `,` `.` | previous / next scored stop |
| `h` | cycle the rendering |

## Looking at exact frames

`cd site && npm run shots -- --list hands` renders exact frames to disk through an installed
Chrome, for looking at. It is not a gate and must not become one. The other diagnostics behind
`?probe=` are described in [verification.md](verification.md).
