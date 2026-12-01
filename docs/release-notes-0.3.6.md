# NeoTube 0.3.6

The watch page is where the app is actually used and it was the one screen we
had barely touched: YouTube's player behind our header. It now has controls of
our own, and every one of them has a switch.

A drag across the picture scrubs. The offset it is seeking to is drawn over the
video instead of being read out after the fact, and that badge is a single node
updated in place — a drag fires a move every frame, and rebuilding the element
each time is visible under the finger. Two edge swipes work inside fullscreen,
where there is no page left to scroll: the left edge for brightness, the right
for volume. Both go through the same level module the fullscreen panel's
sliders use, so the two can no longer disagree about what "half way" means.
Rapid taps on one side of the picture stack into one continuous seek measured
from where the run started, not from the last tap, and the page's own skip is
swallowed for 400 ms afterwards so both cannot fire. Holding the video plays it
at 2x until the finger lifts, then puts back the rate it had.

None of that is discoverable, so there are hint cards: two showings per install,
one lesson each, and never a third. A card only names gestures that are switched
on, so it cannot teach a movement the player will refuse to perform, and a card
with nothing left to say does not spend one of the two showings. The fullscreen
panel gained a chapter row, read from the description the author wrote, and the
player's own menu gained seek, speed, captions and that chapter list — which
also fixes the description being unreachable on the watch page: it is drawn as a
36x18 show-more chip and had a third of a thumb to be tapped on.

Then the switches. Settings → NeoTube → Preferences has a **Watch page** section:
a master switch, double tap, drag to seek, edge swipes, hold for 2x, the swipe to
and from fullscreen, the hint cards, and the chapter row. Each is read at the
moment you touch the video, not when the page loads, because the shell pushes
settings into a webview that rarely reloads — a switch flipped mid-video takes
effect on the video you are watching. Everything defaults to on: an install that
never opens Settings behaves exactly as it did before these switches existed, and
the master returning hands the touch back to YouTube's own controls instead of
leaving a dead zone. The cards can be replayed from that section too, since the
count that spends them lives inside each watch page and no single place could
reset it for all of them.

## Cheaper lists

- The saved-URL set is computed once per change and shared, instead of being
  rebuilt by every mounted library row — 194 ms of pure JS per mount pass of
  130 rows became 0.6 ms at 1000 saved videos.
- Rows ask YouTube for `mqdefault` thumbnails: they draw 112–124 dp wide, so
  this is half the bytes and a third of the decoded bitmap to scroll past.
- The injected script ships minified, 232 KB to 142 KB.

## Underneath

The tree has a format gate now, and one `bun run check` that runs every gate it
has. `bun scripts/preview.mjs` boots the web preview and can seed it with a
fixture library, which is how lists of 300 rows got exercised without a phone.
The typecheck program covers the tests and build scripts too, and CI stopped
charging every push for a Kotlin build.
