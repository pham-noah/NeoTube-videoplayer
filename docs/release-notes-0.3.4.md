# NeoTube 0.3.4

Fullscreen was the app rotating the whole phone, twice, on both edges of the
gesture. Entering it asked the page which mode it wanted and only then asked
Android to rotate, so the page had already laid itself out in portrait and had
to lay out again in landscape; leaving it tore the video view down first and
restored portrait behind an empty screen. The tap that is about to go fullscreen
now reports the mode it is going to need, which lets the shell rotate before the
video view is attached: one layout at the final size instead of two. Leaving
restores the orientation before the view is removed, so the page relayouts
behind the video's last frame instead of after a portrait page is already on
screen. A fullscreen the phone itself started is recognised as fullscreen too —
the page and the shell now answer that question with one predicate each instead
of three slightly different ones, and the shell publishes its own state before
the page transitions, so a second tap on the button during rotation can no
longer fire a second request.

Holding a video used to answer with two menus. One was the system context menu
the WebView raised, drawn in the system's colours with the system's icons; the
other was the app's own sheet, underneath it, offering three of the same four
actions without any icons at all. The system menu is gone. The sheet keeps
Download, Add to queue, Star and Share — now each with the icon the menu used to
draw — and gains Copy link, which was the one thing the system menu was still
the only source of. The browser's own press answer, and the text selection it
starts, are suppressed on a feed row so the sheet is the only thing that
appears.

## What else moved

- The long-press sheet's Copy link confirms itself with a toast, and the string
  is translated in all sixteen languages the app ships.
- `isYouTubeVideoUrl` and the code that only the system menu used are gone.

## Note on this build

Signed with the same release key as 0.2.0 through 0.3.3, so it installs over any
of them.

## Checksums

    sha256  6bcb46ae9c9c4825b0f041a9d9f41d11907215bf138ed15b9fe365e7655fc56b
    size    65,220,145 bytes
    arch    arm64-v8a
    build   dev.neotube.app, versionCode 9404
    minSdk  24

## About

NeoTube is a fork of [NouTube](https://github.com/nonbili/NouTube), and this
repository is the published copy.
