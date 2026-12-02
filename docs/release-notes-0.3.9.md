# NeoTube 0.3.9

Nothing new to do in this one. There is less to explain, and a hand that answers.

## One accent, where there were four

The accent was written two ways in the same tree — `accent-*` in class strings,
`indigo-*` in anything that asked for a colour in code — and teal and sky were
still sitting in screens nobody had opened since the palette changed. The
tools sheet's download row was the last of it: a sky-100 track, a sky-500 fill, a
sky spinner and sky monospace progress text, all of it the only blue-green left in
the app. Seventeen files of literal indigo became `accent-*`; sky became the
accent; the two names that remain are the two names the colour needs (CSS
variables on one side, the resolver on the other) and that is now written down in
`lib/theme.ts` rather than rediscovered.

## One progress bar, where there were four

A header hairline, the update row, the update sheet and the tools download each
drew a track and a fill of their own, at four widths and in three colours. They
are `ProgressBar` now, which also animates and honours reduced motion.

## One pressed state, where there were five

Every tappable had picked its own alpha — 0.04, 0.05, 0.06, 0.08, each with a
different dark value — so two rows side by side answered a touch differently. And
the five list rows that matter most answered nothing at all: the bookmark row, the
history row, the folder row, and the continue card, the largest tappable in the
app, sat completely still through the whole press.

Two tokens now, and the distinction is size, not taste: the light wash on a 69 px
row, the stronger one on a 44 px target, where a light wash is invisible. The
build ships exactly two `:active` rules, confirmed in the running page's stylesheet
rather than assumed from the source.

## Six header circles, one component

The back and close circle in every modal header was built by hand, six times. None
of them pressed. One had drifted 4 px shorter than the other five. `FilledIconButton`
replaces all six, ticks once instead of twice (the settings header had its own tick
on top of the shared one), and is translucent — `zinc-900` on the glass sheet read
as a hole punched in it, not a control.

The only way out of a full-screen embedded video was a `NouText` with padding
inside a `TouchableOpacity`: text pretending to be a button. It is a button.

## The settings migration, finished

Half the settings rows were the shared primitive and half were private copies, so
the same control sat at two heights with two label sizes. The private `ToggleRow`
is deleted and its four call sites are on the primitive, which lost the assumption
that every row must carry a page icon. Android's own `Switch` is gone from these
screens — the app's switch was already there and already themed, and two switches
in one settings tree is how a UI starts to look assembled instead of designed.

While there: the switch's thumb had collapsed to `42x0` on one platform, and size
literals (`text-[15px]`, `[13px]`, `[11px]`, `[10px]`, `rounded-t-[24px]`) across
nine files became the body/label/caption and card tokens that already existed.

## The motion is one file

The switch, the sheet and the toast each carried their own duration and curve.
`lib/motion.ts` holds four durations (90 / 140 / 190 / 260 ms) and two curves, and
they read from it. Toast entry animates once and never on exit, because Undo can
dismiss it faster than an exit animation can finish.

## Note on this build

Signed with the same release key as 0.1.0 through 0.3.8, so it installs over any of
them. Nothing here changes the update path that 0.3.8 fixed.

## About

NeoTube is a fork of [NouTube](https://github.com/nonbili/NouTube), and this
repository is the published copy.
