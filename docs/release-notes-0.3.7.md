# NeoTube 0.3.7

0.3.6 gave the watch page controls of its own. Taking the touch from a page
turns out to be a standing argument, not a single decision, and every fix in
this release is one edge of it: a place where the player took a finger it had no
use for, or let one through that it needed.

Four of them had the same cause — the page's own recognisers were still being
fed the same finger. The second tap of a double tap was claimed at its release,
but YouTube's press-for-double-speed arms on the start and only lets go on the
release it is waiting for, so the page stayed at 2x after a burst of skip taps.
The moves of a locked gesture were claimed from the touch family alone, and
YouTube's gesture layer is built on pointers — one finger arrives as both, so
stopping only the touch left a swipe down free to open the desktop site. A
gesture that had already picked its job was re-tested against the page half way
through, which is what ended a drag part of the way across the screen when
YouTube swapped the player or the fullscreen element under the moving finger;
it is not re-tested now, and the seek lands on the clip the drag started on.

The other side of the same argument is what the player should not take. A
pointer start now has to land on the player, the same test the touch handler
makes: the second tap of a double tap 40 px below the video, on the seek bar or
in the comment box vanished with the skip tap before it, because the pointer
side only looked at timing and distance. Only the two vertical swipes the player
acts on are claimed as pointers — up to leave while not fullscreen, down to
leave fullscreen — because a finger dragged down the video on the watch page is
how that page scrolls towards the comments, and claiming it took away something
the touch handler deliberately left alone. A drag whose element leaves the
document mid-drag still lands: if the clip the finger started on is gone, the
replacement is the same clip, and the badge has already shown the second the
drag was aiming at.

## The click after the lift

A brightness or volume drag, and a swipe out of the player, still hand the page
a click where the thumb came off the glass. On the player that lands as
play/pause or a control tap nobody asked for, so both now arm the same short
suppression the scrub release already used — 400 ms, the same window the level
release and the fullscreen transitions share.

That suppression had no test, which is how the hole got there: the gesture
finished, the level moved, and whether the lift's click reached the player was
anybody's guess. There are two now, and they hold both halves — a brightness
drag cancels the click that follows it, and a plain tap leaves its click alone.
The first was checked against the code with the suppression removed, where it
fails. `linkedom` runs no capture pass, so the click is judged by the
cancellation the handler records rather than by which listener it reaches first;
in a browser the document-capture registration is what stops the player from
ever seeing it.

## A shorter panel

The fullscreen panel was tall enough to cover the video it was drawn over. Lock
and captions share a row now, the rows are 38 px rather than 44, and each chip
group is a single strip that scrolls sideways with a fade at the edge instead of
a block that wraps — twelve playback rates as a grid is taller than everything
else in the panel together. On the web player, where a mouse cannot swipe a
strip, the chips still wrap.

Description and captions no longer swallow a press either. The description row
closed the panel before trying to build the card, so a video with nothing to
read left the press with no card and no button; the card is opened first, and a
video with nothing to show greys the row. Captions ask again once the lazily
loaded module has had a moment — a `null` answer means nothing was clicked, so
asking twice cannot undo the first press.

## Underneath

The fullscreen panel had no test at all, because its module graph reads `window`
and `document` while it loads. The new file lends the globals before the import
and hands them back afterwards, since bun runs every test file in one process
and three other suites assert behaviour _outside_ a browser. It pins the two
presses that were broken: a description with nothing to read leaves the row
greyed and the panel open, one that can be read opens the card inside the
fullscreen element and only then closes the panel, and a captions press leaves
the switch alone when the player had nothing to give.

`bun scripts/check.mjs --all` runs 887 tests (16 skipped) across 111 files, then
typecheck, format, the bundle and both workspace typecheck programs: 7 of 7
green. Whole-tree lint is 0 errors and 123 warnings. The injected script is
167,187 bytes, and CI still has not needed a Kotlin build.

## Note on this build

Signed with the same release key as 0.1.0 through 0.3.6, so it installs over any
of them.

## Checksums

    sha256  41d2d737abf2ad80cd37e416eae3ff48349ae3c58eee3ef8864d2d04c51d497a
    size    65,237,469 bytes
    arch    arm64-v8a
    build   dev.neotube.app, versionCode 9704
    minSdk  24

The three other ABIs in this release are CI builds and are debug-signed: they
are for inspection only and will not install over an existing app.

## About

NeoTube is a fork of [NouTube](https://github.com/nonbili/NouTube), and this
repository is the published copy.
