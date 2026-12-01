# NeoTube 0.3.8

Every update this app has offered since 0.3.0 has downloaded a file Android then
refused to install. That is the release.

## The updater was fetching the one file that cannot install

The update sheet took the first asset on the release whose name ended in `.apk`.
CI uploaded four debug-signed builds before the release-signed arm64 one, so that
first asset was `app-full-armeabi-v7a-release.apk`: the download completed, the
size check passed, and Android answered `INSTALL_FAILED_UPDATE_INCOMPATIBLE`,
because a debug-signed package can never replace a release-signed install. The
sheet showed that as a failure and the user read it as "you already have the
current version" — which is what the two reports on 0.3.5 → 0.3.6 and 0.3.6 →
0.3.7 were.

The evidence is in the counters: on 0.3.7 the release-signed
`NeoTube-0.3.7-arm64-v8a.apk` has **zero downloads**, while the debug assets were
being fetched. Nobody was ever offered the file that installs.

Selection is by name now. Only `NeoTube-*` assets are ours, arm64 first, and a
release carrying nothing but CI's builds yields no package at all rather than a
60 MB download that fails at the end. Three tests pin it, and restoring the old
first-match pick makes them fail.

The page is fixed from the other side too: CI no longer has a signing step or an
upload step (it only ever had the debug keystore), and the release is created as a
draft until the release-signed file has been read back. On 0.3.6 the page offered
only debug APKs for **21 minutes**, and on 0.3.7 for 6 — and 0.3.7 then kept three
of them there for two hours, which is what was actually tapped.

## The edge drags

Four defects in the brightness and volume gestures, all of them felt rather than
found in a test:

- An edge level engaged 14 px in and then measured from the touch start, so the
  value sat still and then snapped by exactly that distance. It engages at
  `TAP_MAX_MOVE_PX` now — the same distance that ends a tap — and subtracts the
  threshold from the travel.
- The badge was built with `ms: 0`, which leaves it to the entrance animation, and
  that animation ends at `opacity: 0` with `fill: forwards`. The number was being
  updated on an element nobody could see after 620 ms. A live badge now carries a
  class that cancels the animation.
- Brightness persisted to `localStorage` on every `touchmove` — a synchronous write
  on the finger's path — and posted a window relayout on every move even when the
  rounded value had not changed. Both moved to the release.
- The hold timer is disarmed past 14 px while a level locks at 12, so a slow
  brightness drag spent 380 ms inside that gap and turned into 2x speed underneath
  itself.

Two more came out of dragging to the ends of the scale. At the top, brightness
sent the bridge's `-1`, which means "give the window back to Android", so a drag to
100% snapped the screen to whatever the system had; handing back is what the reset
does, and the top of a drag is full. And the badge lived inside the "value
changed" guard, so a drag with nothing left to change drew *nothing* — the exact
shape of "changing the volume gives no feedback".

## The page's controls, under the thumb

YouTube raises its control bar on the first touch of the video and keeps it for
its autohide delay, so a scrub or an edge level was drawn under a bar of controls
nobody asked for, with its buttons under the finger that had already committed to
a drag. A class on `<html>` holds that layer down for the length of our gesture and
is handed back on release, on cancel and on teardown — never on a plain tap, which
is the page's.

A long press that is meant to be 2x speed also raised Chrome's own sheet and the
WebView's context menu over the picture. `contextmenu`, `selectstart` and
`dragstart` are refused inside the player area and left alone on the rest of the
page. A cancelled drag now keeps the level it reached and takes its badge down,
which it previously did neither of.

## Underneath

The gesture work shipped with a way to watch itself: `scripts/harness-gestures.ts`
bundles just the gesture module and its stylesheet with a stubbed bridge, and
`scripts/harness/` serves a real `/watch` page, so a browser dispatches trusted
touch events at the real handler. That is how the badge and the control-overlay
defects were seen rather than reasoned about. The `linkedom` video had no
`playbackRate`, so the hold bailed at its first guard and every hold test passed
for the wrong reason; it has the rate a playing video has now.

`bun scripts/check.mjs --all` runs 924 tests (16 skipped) across 112 files, then
typecheck, format, the bundle and both workspace typecheck programs: 7 of 7 green.
`--ci` lints the whole tree at 0 errors and 123 warnings. The injected script is
170,213 bytes. One gate-level fix was needed to get there: the gesture harness's
`harness.js` is a gitignored browser bundle and eslint was walking it — 94 of the
94 errors it reported came from that one generated file.

## Note on this build

Signed with the same release key as 0.1.0 through 0.3.7, so it installs over any
of them. This is the first release whose page carries exactly one file.

## About

NeoTube is a fork of [NouTube](https://github.com/nonbili/NouTube), and this
repository is the published copy.
