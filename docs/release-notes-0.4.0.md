# NeoTube 0.4.0

The window turns with the tap now, and the app stopped paying for frames that
changed nothing.

## The turn starts at the tap

Fullscreen used to ask for the rotation when the video's container arrived — about
40 ms after the tap, once YouTube had finished its own transition — so what the
user saw was a portrait-shaped fullscreen become a landscape one, one after the
other. The ask now happens at the tap, with the WebView pinned first so the turn
cannot re-lay the page out from under itself, behind a black cover. A 700 ms guard
takes the cover off and hands the window back if no container arrives, which is
what a tap the page swallowed looks like.

Leaving had no early ask at all: `onHideCustomView` only runs after YouTube has
torn its own fullscreen UI down, so the page's teardown and the window's rotation
ran one after the other — 624 ms from the tap to the page coming back. The same
button now reports the exit as it is pressed, and so does the swipe. That turn
takes no cover, because the video's last frame is still on screen and still
playing; a 1500 ms guard reapplies the session's orientation if the page never
leaves.

Both intents had been posted to the WebView's Java bridge thread, where
`requestLayout()` on an attached view and `addView()` on the decor view are not
legal. The exception was reported as a failed JS call and swallowed: the log
printed the tap time, and the window still only turned when the container
arrived.

## Fit or fill, and what is actually playing

A chip in the fullscreen panel switches the picture between the page's own
`contain` and a cover crop, so a 4:3 upload can use the whole screen instead of
leaving two bars. It is measured again on entry, on resize and when YouTube swaps
the `<video>` element, and cleared on the way out so the watch page gets its
element back. The gesture zones do not move; the video element is the only thing
that changes.

The panel's resolution line used to say only what had been asked for — "auto" on
auto, and a level that disagreed with the stream after a switch. It reads the
video element and the player's own stats now, so it names what is decoding.

## YouTube Music is one site, not a second shell

The music site had its own queue, its own first paint three times slower than the
video site's, and its own branch in the home switch, the desktop layout and the
gesture handler. It is off by default, and the switch at the top of Settings →
distraction-free brings it back.

Off is not dropped. A music link is rewritten onto the video site, once per side:
`navigationUrl()` in the app, so history, bookmarks, shares and the split view
agree; and a capture-phase click handler in the page, because a music link in a
description never reaches the app at all. `/watch` and `/playlist` keep their ids;
`/explore`, `/library`, `/search` and `/browse` land on the video home, because
there is no such page over there. A device that had music as its home normalises
back to the video site while the switch is off.

When it is on, the music site's fullscreen picture keeps its gestures: hold for
2×, double-tap seek, drag to scrub, swipe to leave. Outside fullscreen it stays
blocked — the queue, the transport bar and the artwork are the page's.

## Frames that changed nothing

- During a fullscreen entry the mutation observer delivered a batch in the middle
  of both repaints — YouTube's layout switch and the shell's rotation — and every
  consumer scanned a half-changed document on the frames the transition was
  trying to hit. The batch is dropped from the tap until two frames after
  `fullscreenchange`, or 900 ms if fullscreen never opens.
- Scroll deltas are summed across a frame and sent once when it is drawn. Touch
  delivery hands the view several move events per frame during a fling, and each
  one used to cost its own `JSON.stringify` and bridge message for a header that
  only ever answers the frame.
- A browse slot that is not on screen reports itself backgrounded, and the native
  view drops it to `RENDERER_PRIORITY_BOUND`. A warm page in the hidden slot no
  longer holds its renderer at foreground priority.
- `setMuted` follows the player's own events instead of observing the whole
  document, so scrolling a feed costs no media sweep.
- The prelude and each view's start script are built once per real change instead
  of once per render — the component re-renders on history, on the header hiding
  and on ~30 other observables, and each one rebuilt a ~200 KB string only for the
  native view to compare it.
- Ad cards are marked with an attribute as they arrive. The nine `:has()` rules
  they replace made the style engine treat every card as invalidated on every
  feed mutation.
- History persists with a second of debounce; opening a video used to write the
  whole 1000-row store several times in a row.
- The content bundle is read at module evaluation and the shell paints the theme
  background and a spinner while it is read.

## Ten more languages

Japanese comes back: it shipped as an empty object for its whole history, which is
why the picker stopped offering it, and upstream has since filled it in. The 67
strings this fork adds on top of upstream now exist in Arabic, Greek, Estonian,
Hungarian, Japanese, Korean, Latvian, Dutch and Swedish, so a language is still
only offered when it can say everything the app says.

## Smaller things

- A swipe up that YouTube itself reads as "go fullscreen" is no longer toggled
  back off by the fork's own click.
- Invisible text in the cookie and sleep-timer dialogs: the input had the sheet's
  background and no text colour of its own.
- Blocking a channel covers community posts and polls.
- Like and dislike stay visible when the Ask button is hidden.
- Opus downloads carry their metadata and cover art.
- On the desktop shell, the playback agent is Chromium's own again, which is what
  makes YouTube serve captions at all.

## Note on this build

Signed with the same release key as 0.1.0 through 0.3.9, so it installs over any of
them. The APK is arm64-v8a, versionCode 10004.

## About

NeoTube is a fork of [NouTube](https://github.com/nonbili/NouTube), and this
repository is the published copy.
