# NeoTube — notes for agents

A fork of [NouTube](https://github.com/nonbili/NouTube) (AGPL-3.0): `m.youtube.com` and
`music.youtube.com` in a WebView, with ad blocking, SponsorBlock, a library, RSS feeds and
downloads added on top. Expo SDK 58 / React Native 0.88 / NativeWind.

Three shells share `content/` and `lib/`: the Android app at the repository root, `desktop/`
(Electron) and `extension/` (WXT, Chrome + Firefox). Each has its own tsconfig and its own
typecheck program.

## Gates

```bash
bun run check        # 23 s   tests, typecheck, format, lint the files you touched, build the bundle
bun run check:all    # 39 s   the same, plus the extension and desktop programs
bun run check --ci   # 27 s   what CI runs: whole-tree lint, nothing written
```

What each one is for, and the ways they mislead:

- **`bun test`** — 837 tests in 107 files. Fast enough to run whole; there is no reason to
  pick a subset. It **strips types instead of checking them**, so a stale call site passes.
- **`bun run typecheck`** — `tsc --noEmit -p tsconfig.typecheck.json`, which covers the app,
  `content/`, `lib/`, `states/`, `scripts/` and `test/`. It does **not** cover `desktop/` or
  `extension/`; `--all` does, and CI runs them as separate jobs.
- **`bun run bundle`** (or the bundle step inside `check`) — `content/` is injected into the
  page, so an edit there does nothing until it is bundled. `assets/scripts/` is **gitignored
  build output**: a fresh clone has no bundle at all.
- **`bunx eslint <files>`** — name the files you touched. A touched file should leave this at
  zero problems; `bun run lint` is the whole tree (43 warnings / 0 errors as of now).
- **`bunx prettier --check .`** — a gate, whole tree, 7 s. `.prettierrc` (120 columns, no
  semicolons, single quotes) is the contract, and the tree was formatted against it once, so a
  failure here means _you_ left something unformatted rather than the tree having drifted:
  `bun run format <file>`.
- **There is no component renderer.** A fix in a `useEffect`, a timer or a webview binding
  cannot be unit-tested here: verify with the suite, typecheck and, if it is UI, the web
  preview below — and say plainly that a phone was not involved.

## The web preview

```bash
bun scripts/preview.mjs            # expo web on :8099, waits for it (17 s cold, 0.6 s warm)
bun scripts/preview.mjs --seed     # print a fixture library for the app's IndexedDB
bun scripts/preview.mjs --seed --cdp http://127.0.0.1:9222   # ...and write it into that browser
bun scripts/preview.mjs --stop     # free the port
```

The webview is an iframe and stays blank without the native bridge, but the toolbar, the sheets
and every row are real: that is how a UI change gets looked at without a phone. The fixtures are
the interfaces in `states/`, written under each store's own `itemID` (`history`, `bookmarks`,
`folders`, `feeds`). A wrong shape writes cleanly and then kills a screen that never saw the
seed — history rows under `bookmarks` leave `json.deleted` undefined and the header throws on
`allStarred.has(...)`. Verified against the sheet's own numbers: 300 history rows print Watching
10 / Today 5 / Yesterday 8 / This week 40 / Earlier 247 / All 300, and 120 library rows answer
"All 120 / Not watched 120".

## Finding code

This tree is indexed by CodeGraph. A lookup starts with one call, not with grep:

```
mcp__codegraph__codegraph_explore(query="<symbols or the question>",
                                  projectPath="F:/App Projects/NeoTube/neotube")
```

It returns the symbols, their verbatim source and the blast radius — who calls them, whether tests
cover them — which is the same information `rg` plus a dozen `read_file`/`sed` calls rebuilds by
hand. The block on grepping here is mechanical, not advisory: `rg`, `git grep`, `findstr`,
`search_files` and plain reads of a source file (`sed -n`, `cat`) are refused until an explore has
run for this repo, and the lift lasts 20 minutes. `CODEGRAPH-BYPASS` in the command overrides it
when the shell really is the right tool, which leaves a visible trace instead of a silent shortcut.

What that discipline buys, measured: reading `content/fullscreen-controls.ts` in fragments
suggested the panel opens on `fullscreenchange`, and that wrong model cost three live-page rounds.
One explore names `renderControlsButton` → `openPanel` and the answer is `#_nou_fs_btn`'s click.

## Where things are

| Path                                          | What                                                                                     |
| --------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `content/`                                    | injected into the page; entry `content/main.ts`; no React, no imports from `components/` |
| `components/`, `app/`                         | RN UI                                                                                    |
| `lib/`                                        | pure helpers, each with a `bun:test` neighbour — put decisions here, not in components   |
| `states/`                                     | legend-state observables, persisted to MMKV (native) / IndexedDB (web)                   |
| `modules/nou-tube-view/`                      | the native WebView module, Kotlin + 6 JVM tests                                          |
| `scripts/build-release.mjs`                   | **the release build** (see below)                                                        |
| `scripts/preview.mjs`                         | the web preview and its fixture library                                                  |
| `metadata/en-US/changelogs/<versionCode>.txt` | the release note the CI build uploads                                                    |
| `android/`                                    | gitignored `expo prebuild` output — never the source of truth                            |

## Two traps that cost real time

1. **The release build is `bun scripts/build-release.mjs`, not `build-neotube.bat`.** The `.bat`
   builds the stale gitignored `android/` tree and stamps upstream's app id, which installs as a
   second app. `RELEASING.md` still describes the `.bat` in places; where the doc and the script
   disagree, the script wins.
2. **The APK's versionCode is not `package.json`'s.** It ships as `versionCode * 100 + 4`, and that
   number also names the changelog file. Read it from `aapt dump badging <apk>`, never derive it.

## `gh` here

This clone is a fork with an `upstream` remote, and a bare `gh` command can answer the _parent_
repository instead (`nonbili/NouTube`, whose v0.7.x releases look nothing like this project's
0.3.x). `gh repo set-default pham-noah/NeoTube` pins it per clone. The published APKs live on a
third repository, `pham-noah/NeoTube-videoplayer` — every release, tag and asset is there, and
`gh release … -R pham-noah/NeoTube-videoplayer` addresses it.

## Building on Windows

- The tree cannot be built where it lives: `android/app/.cxx` puts ninja's object paths over
  Windows' 260-character limit, so the release script mirrors it to `C:/nt` and stages CMake at
  `C:/b`.
- **A `subst N:` drive does not buy a shorter path.** Measured, not assumed: Java's
  `File.getCanonicalPath()` resolves the substituted drive back to `F:\App Projects\…`, and Gradle
  canonicalizes the project directory before it hands paths to CMake. The mirror is the only thing
  that shortens the path, because it is a different directory.
- **A Gradle daemon keeps the directory it was started in**, and expo's autolinking inherits it.
  Switching between the real tree and the mirror reuses that daemon and every codegen task dies
  with _"this and base files have different roots"_. `build-release.mjs` now stops the daemons and
  clears the stamped directories itself; a manual `gradlew` run still needs `gradle --stop` first,
  then `android/build`, `android/app/build`, `android/app/.cxx` and every
  `node_modules/*/android/build` deleted.
- The emulator (`neotube_35`) is x86_64 and every artefact in `release/` is arm64-v8a, so nothing
  shipped installs there. An emulator build needs `-PreactNativeArchitectures=x86_64` and a
  keystore-free tree.

## The home page is YouTube's own page

"The app shows the wrong thing" is usually the page's state, not a component's. A session with no
account and no cookies gets no feed, and rejecting the cookie sheet leaves the feed with nothing
to recommend from. Decide "empty" from content anchors (`a[href*="/watch"]`, `.../playlist`,
`.../browse/`), never from a list of renderer names. Fullscreen, likewise, is a whole-activity
rotation driven by the page's own presentation mode.

## Changing behaviour

- **Put the decision in `lib/`, with a test beside it.** The component reads one boolean. It is
  the only part of this tree that can be verified without a phone.
- When two surfaces ask the same question — is this video unfinished? — export **one** predicate.
  The row, the filter and the shelf drift the moment each derives its own margin.
- A row handed to a component is a legend-state observable, and so is every field on it. Compare
  ids as `String(...)`, read positions as `Number(...)` at call time, and snapshot a plain row for
  anything an undo will replay.
- A locale key added to `locales/en.json` renders (`fallbackLng: 'en'`) without the other 15
  files, so the miss is invisible. Add it everywhere, and to the list in `lib/i18n.test.ts`.
- **A stale stat cache can make `git status` list hundreds of files whose content is
  identical.** After `.gitattributes` pinned `eol=lf` over an old CRLF checkout it said 310.
  Proof rather than guesswork: `git hash-object <file>` and `git rev-parse HEAD:<file>` agree.
  `git update-index --refresh` does not clear it; `git add --renormalize .` does, and stages
  nothing.

## Committing

One concern per commit, in the repo's voice (`feed:`, `history:`, `ui:`, `fix(update):`, `ci:`,
`check:`), and prove the push landed with `git ls-remote origin refs/heads/main` — a quiet
`git push` exiting 0 is not evidence. Releases, tags and version bumps are not a side effect of a
code change: those happen when they are asked for, through `Keeper`/`scripts/build-release.mjs`.
