# Viewing and presenting FADEAWAY

The piece has one canvas and one time value. Everything below is a way of choosing which
instant to look at, and in which rendering.

## Entry points

- A bare `/` opens the player, the public landing page: the full work's own canvas, playing on
  the tour from a few seconds into the first season, with a panel to choose the tour or hold one
  rendering, pause, scrub and step through the stops, a door to the overview and a door to the
  full work. A visitor who asks for reduced motion gets it paused. `?experience=player` opens the
  same. Beside it, `&t=` or `&year=` chooses where it opens on the tour; `&mode=<id>` opens with
  that rendering held, at `&t=` if one is given; and `&stop=<id>` opens at that stop with its
  rendering held (`window.crest`, which belongs to none, opens on the tour).
- `?experience=overview` plays the guided overview: a short tour that visits each rendering in
  turn, with a title and a `FULL WORK` link. Escape returns to the player.
- `?experience=full` plays the complete work without chrome: five passes of the loop, each moving
  between the renderings, so that every stretch is seen in every rendering. Add `&mode=<id>` to
  hold one rendering for the whole loop. A moving pointer shows the cursor briefly; Escape
  returns to the player.
- `?talk` opens the full work with the presenter rail, paused; add `&autoplay=1` to start it
  moving. `?nav` adds the rail to an autoplaying full view.
- `?display=near|room` selects legibility for viewer distance. Talk mode defaults to `room`.

## Direct addresses

`?t=<seconds>`, `?year=<YYYY>`, `?stop=<semantic-id>`, `?mode=<id>` and `?ops=<letters>` all
compose. `?stop=` is the durable form for citing a frame: the ids are stable across edits to the
schedule where a raw `t` is not. Examples: `hand.game`, `plate.shell`, `ledger.crest`,
`measure.terminal`, `window.crest`. **CITE THIS FRAME** in the rail copies
the current frame's address to the clipboard.

## The renderings

Five renderings take turns over the same record. With none pinned, a pass of the loop is a tour:
the seasons before 2015-16 go four at a time, 2015-16 whole and the seasons after it two at a
time, each stretch to a different rendering, and the picture dips to the bare court where the
rendering changes. Each pass moves every stretch on to the next rendering.

In the player the panel's first group is the choice: TOUR, or one of the five renderings held
for the whole loop. The one checked is the choice; a dot marks the rendering on screen, and on
the tour its own row names it too. Only a name changes the rendering: a rendering's name holds
it at the same instant (from the prelude, at the first season), and TOUR lets the tour go on
from the same instant. Scrubbing, stepping, the arrows and `home`/`end` on the tour first hold
the rendering on screen, so they move through time and never change how it is drawn. Pause
holds nothing. The scrub is one loop: 2015-16 is the marked stretch, the first and last seasons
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
| `t` | back to the tour, from the same instant |

On the tour, every key above that moves the clock first holds the rendering on screen.
| `escape` | from `?experience=full` or `?experience=overview`, back to the player |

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
