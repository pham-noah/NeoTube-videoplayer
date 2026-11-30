# NeoTube 0.3.3

Switching homes used to be a restart. Both homes are live pages now: the one
behind is loaded before you flip, its connection is reserved while you are still
browsing, so what is left of the wait is the other site's own start-up, and the
flip itself is a crossfade between two pages that are already there. A page that
is still arriving dims under a spinner instead of leaving the old one on screen,
and a second flip on top of the first no longer kills the scrim of the first.

The flip has to carry state in both directions, and it was only carrying it one.
Settings changes — the blocklist, user styles, captions, watch marks — were
pushed to the browsing view on screen and to the player, never to the slot
waiting behind it, so flipping back to that slot showed the state from whenever
it last loaded: a blocked channel came back unblocked, a video watched to the end
was offered again as unwatched. The mute rule had the matching gap on the flip
itself. `syncBrowseMute` talks to whichever slot is bound, and rebinding the
webview for the slot coming forward never re-ran it — with a video open,
switching homes left the revealed page playing its own audio under it. Binding is
one step that carries the rule with it now, and the media session's claim follows
the active slot instead of the page that just went off screen.

History learned two things. Swipe right marks a video watched (swipe left still
removes), and the undo puts the old position back; finishing writes to the end
through the field playback already writes, so the row, the Watching filter and
the home shelf cannot disagree. Today and Yesterday were only ever invisible — the
chips scrolled sideways and the Watching chip pushed the day labels past the right
edge, so the filter looked lost whenever there was something to continue. The row
wraps now, and the sheet opens on the tab you left it on, separately for YouTube
and YouTube Music. Music history lists only the tracks you actually heard, and
replaying one no longer drops it out of the list.

The rest is the app disagreeing with itself:

- A channel url pasted into the blocklist blocks that channel, tabs and all, and
  matching no longer depends on the phone's language.
- The dead-feed shelf tested the url for `youtube.com`, which `music.youtube.com`
  satisfies, so the video home offered music tracks; it asks the same question the
  history sheet asks now.
- The history row called anything with a position "Finished", including a video
  opened and left in the first seconds, which the library files as unwatched.
  Both read `hasStarted`.
- Swipe up anywhere over the player for fullscreen, and swipe down to leave it,
  including a fullscreen the phone itself started — that presentation leaves
  `document.fullscreenElement` null, which is how every phone does it.
- A music home full of shelves, a channel grid or a playlist is no longer
  reported as an empty page, and now needs to stay empty for two samples first.
- Sheets slide and fade in instead of snapping on screen.

## Note on this build

Signed with the same release key as 0.2.0, 0.3.0, 0.3.1 and 0.3.2, so it installs
over any of them.

## Checksums

    sha256  f5865d82210413bd35f2ebdde988d4205e516fb774b6e45bc469b15b0797a5ba
    size    65,222,929 bytes
    arch    arm64-v8a
    build   dev.neotube.app, versionCode 9304
    minSdk  24

## About

NeoTube is a fork of [NouTube](https://github.com/nonbili/NouTube), and this
repository is the published copy.
