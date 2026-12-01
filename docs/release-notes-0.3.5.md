# NeoTube 0.3.5

0.3.4 made fullscreen rotate once instead of twice. It was still slow, because
the rotation was never the whole cost: every direction change resizes the
WebView, and a watch page that has to lay itself out again for a new viewport
spends a few hundred milliseconds doing it. That lay-out happened on both edges
of the gesture — on the way in it ran before the player had covered the page, so
it was something you watched happen to the page you were leaving.

The page now keeps the size it had at the moment the player went fullscreen. The
WebView is pinned before the shell asks Android to rotate and stays pinned until
the session ends, so the window turns, the video view turns with it, and the page
underneath never sees a new viewport. Leaving fullscreen unpins it at the size it
is already at, which costs it no lay-out at all — the page comes back exactly as
it was left, at the same scroll position, with the same player.

That makes the exit order matter. The page is portrait-sized while the window is
still landscape, so uncovering it the instant the video is torn down would show a
portrait page inside a landscape window for the length of the rotation. Instead
the video's last frame stays up, the container is removed when the window reports
itself upright again, and an 800 ms cap covers the cases where it never does —
a fold, or a multi-window drag. The bars, the brightness and the focus are
restored in that same step. A fullscreen that arrives while that hold is running
finishes the previous one first, so two containers cannot stack.

## What else moved

- Both edges of the transition now report what they cost on `logcat` under the
  `NouTubeView` tag: the time from the tap to the player being shown, the page
  size it was pinned at, and how long the exit hold waited. Reading a slow
  transition off a device took guessing at screenshots twice; it should not take
  a third.

## Note on this build

Signed with the same release key as 0.2.0 through 0.3.4, so it installs over any
of them.

## Checksums

    sha256  b92f766615f2b61020fb737c551154df46836ae8756cfe807d1c3b5f12c81a9b
    size    65,222,273 bytes
    arch    arm64-v8a
    build   dev.neotube.app, versionCode 9504
    minSdk  24

## About

NeoTube is a fork of [NouTube](https://github.com/nonbili/NouTube), and this
repository is the published copy.
