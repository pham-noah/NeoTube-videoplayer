# NeoTube 0.3.2

Opening a sheet could crash. The reduce-transparency read sat behind `||`, so the
moment that OS setting was switched on while the app was open, one hook stopped
being called and React threw "rendered fewer hooks than expected" — on the way to
a plainer sheet, with no way back to the app. Both reads happen on every render
now.

The rest of this release is work the app was doing and nobody could see. A
download progress line lands several times a second, and each one re-rendered the
whole downloads sheet — the format picker, the path fields, every other row — and
then, because the line's text and its percentage were written as two separate
updates, re-rendered each row a second time with half of the new line. The sheet
now watches only which rows exist and each row watches its own entry, and a line
is one write. The same shape was in the header toolbar, which read the whole
downloads record for three facts; it selects those three now, and the bar's
percentage is rounded, because a tenth of a percent of a hairline is not worth a
redraw.

In the lists, `memo` was never matching: rows were handed a fresh closure per row
per render (`() => do(it)`), so every row redrew on any change. The library rows,
the folder rows and the feeds sheet's rows take the data they act on and one
handler now. Alongside that, the feeds sheet derived its whole view — saved
channels, feed rows, the folder tree, the filter list — inline in the component
body, so each keystroke in its filter box walked the library again; it is derived
only when an input moves, and the page-type of a saved url is remembered instead
of re-parsed (`new URL()` per row per keystroke). On a 2000-url library the
sheet's build went from 2.24 ms to 1.30 ms, and the manage-channels list, the one
long list in the app still mounting every row up front, windows like the others.

What the app knows is now visible where you decide something:

- Library: sort by what you have not seen, and filter to All / Not watched / In
  progress.
- History: a row says when you watched it and how much is left, the sheet opens
  on the video you actually stopped in, and it is grouped by calendar day with
  today's Watching row at the head.
- Resume follows one rule everywhere. The row, the library filter and the shelf
  used to derive "unfinished" with different margins and disagreed at the
  boundary; there is one predicate now, and the last tab resumes at the same
  second as everything else.
- Feeds: each channel shows how many of its videos you have not opened, with
  Mark all read over the list; the sheet names the channel that posted a row and
  no longer loses your filter when a channel is unstarred mid-session.
- The swipe hint waits until a video is actually open rather than being decided
  at script load on the feed, and still shows at most twice.
- YouTube's own feed rows carry what the app knows: a tick and a grey row for
  something you finished, a red bar for something in progress. The mark is on the
  row, not on the picture inside the thumbnail link, which on the live mobile page
  is painted by a sibling preview layer and so changed nothing on screen.

## Note on this build

Signed with the same release key as 0.2.0, 0.3.0 and 0.3.1, so it installs over any
of them.

## Checksums

    sha256  6b12b94af267ac6eaf93a0b44d0641b12ced0b5b74321173b507e50a1409a6b6
    size    65,290,385 bytes
    arch    arm64-v8a
    build   dev.neotube.app, versionCode 9204

## About

NeoTube is a fork of [NouTube](https://github.com/nonbili/NouTube), and this
repository is the published copy.
