import { getEnabledUserStyleCss } from '../lib/user-styles'
import { getCaptionCss } from './captions'
import { noutubeSettingsEvent, noutubeUserStylesEvent } from './noutube'

const injectedStyleId = '_nou_injected_css'

const css = (strings: string[] | ArrayLike<string>, ...values: any[]) => String.raw({ raw: strings }, ...values)

const cssContentMobile = css`
  /*
   * Text zoom (webView textZoom) scales fonts but not the fixed pixel heights
   * YouTube hardcodes on its text containers, so zoomed titles/headlines get
   * clipped. Drop those height clamps so the boxes grow with the text;
   * -webkit-line-clamp still truncates long titles to the intended line count.
   *
   * The player is excluded: its own class list carries title-related flags
   * (ytp-hide-fullscreen-title), and forcing height:auto on #movie_player
   * collapses it to 0, clipping the video away.
   */
  :is([class*='headline' i], [class*='title' i], [class*='subhead' i], [class*='channel-name' i]):not(
    #movie_player,
    #movie_player *
  ) {
    height: auto !important;
    max-height: none !important;
  }

  /*
   * YouTube's control scrim fades to fully transparent at the bottom, but the
   * progress bar sits ~80% down, so the track (white at 35% alpha) disappears
   * over a bright frame. Darken the bottom and outline the bar to keep it and
   * the SponsorBlock segments readable.
   */
  #player-control-overlay .player-controls-background::after {
    content: '';
    position: absolute;
    inset: 0;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.7), rgba(0, 0, 0, 0) 35%);
    pointer-events: none;
  }

  #player-control-overlay .ytPlayerProgressBarHost {
    filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.6));
  }

  /*
   * YouTube Music mobile: when minimized to the bottom player bar,
   * YouTube Music's collapse selector typo leaves ytmusic-app-layout fixed and
   * leaves full player page backgrounds and overlays active over browsing content.
   */
  ytmusic-app-layout[player-ui-state='PLAYER_BAR_ONLY'] {
    position: static !important;
    animation: none !important;
    transform: none !important;
  }

  ytmusic-player-page[player-ui-state='PLAYER_BAR_ONLY'] {
    visibility: hidden !important;
    background: transparent !important;
    pointer-events: none !important;
  }

  ytmusic-player-page[player-ui-state='PLAYER_BAR_ONLY'] ytmusic-player {
    visibility: visible !important;
    pointer-events: auto !important;
  }

  /*
   * YouTube Music mobile fullscreen sizes the player to 56.25vw (16:9 of the
   * width), which overflows the screen vertically on phones wider than 16:9.
   */
  ytmusic-player[player-ui-state='FULLSCREEN'][is-mweb-modernization-enabled][video-mode] {
    height: min(56.25vw, 100vh) !important;
  }

  #_nou_fullscreen_title {
    display: none;
  }

  #player-container-id:fullscreen #_nou_fullscreen_title {
    display: block;
    position: absolute;
    top: 14px;
    left: 24px;
    right: 192px;
    z-index: 2;
    overflow: hidden;
    color: white;
    font-size: 18px;
    font-weight: 500;
    line-height: 24px;
    text-overflow: ellipsis;
    white-space: nowrap;
    pointer-events: none;
  }

  /*
   * Newer YouTube ships its own fullscreen title inside
   * player-fullscreen-top-controls, but keeps the whole host visibility:hidden
   * until the "More videos" panel opens. Unhide just the title (not the close
   * button next to it) and drop ours, otherwise both stack in the same corner.
   * Scoped to .fadein because the controls hide by flipping visibility, and a
   * title forced visible would stay burned over the video.
   */
  #player-container-id:fullscreen
    #player-control-overlay.fadein
    .ytwPlayerFullscreenTopControlsFullscreenControlsVideoTitle {
    visibility: visible;
    /*
     * The title box spans the full width, under the top-right control cluster.
     * YouTube gets away with that because the whole host is hidden; once we
     * make the title visible it starts hit-testing and swallows taps on the
     * captions and settings buttons, so it has to stay inert like ours.
     */
    pointer-events: none;
    /*
     * Its flex parent only reserves room for the close button (40px) next to
     * the host's 12px padding, so the title still runs under the controls.
     * Back both out of the 192px inset ours uses to land on the same edge.
     */
    margin-right: 140px;
  }

  #player-container-id:fullscreen #player-control-overlay:has(player-fullscreen-top-controls) #_nou_fullscreen_title {
    display: none;
  }

  /*
   * Fullscreen controls button: only in fullscreen, and only while the controls
   * are showing, so it never burns over the video. Left edge keeps it clear of
   * the centered play/seek buttons and the top-right control cluster. Hidden
   * once the panel or the lock overlay takes over.
   *
   * --_nou_cutout_left is published by the native view (NouTubeView.kt): the
   * fullscreen window draws under the display cutout, and in landscape the
   * camera sits on a side edge at the same height as the button.
   */
  #_nou_fs_btn {
    display: none;
  }

  #player-container-id:fullscreen:has(#player-control-overlay.fadein):not(:has(#_nou_lock_overlay, #_nou_fs_panel))
    > #_nou_fs_btn {
    display: flex;
    position: fixed;
    top: 50%;
    left: calc(16px + var(--_nou_cutout_left, 0px));
    z-index: 2147483646;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    padding: 0;
    transform: translateY(-50%);
    border: none;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.5);
    color: white;
  }

  /* Same chain as above so it outweighs the left-edge rule. */
  #player-container-id:fullscreen:has(#player-control-overlay.fadein):not(:has(#_nou_lock_overlay, #_nou_fs_panel))
    > #_nou_fs_btn.right {
    left: auto;
    right: calc(16px + var(--_nou_cutout_right, 0px));
  }

  #_nou_lock_overlay {
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
  }

  #_nou_lock_overlay ._nou_lock_unlock {
    position: absolute;
    top: 50%;
    left: calc(16px + var(--_nou_cutout_left, 0px));
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    padding: 0;
    transform: translateY(-50%);
    border: none;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.6);
    color: white;
    opacity: 0;
    transition: opacity 0.2s;
    pointer-events: none;
  }

  #_nou_lock_overlay.right ._nou_lock_unlock {
    left: auto;
    right: calc(16px + var(--_nou_cutout_right, 0px));
  }

  #_nou_lock_overlay.reveal ._nou_lock_unlock {
    opacity: 1;
    pointer-events: auto;
  }
`

const cssAndroidDesktopWatch = css`
  /* #444: YouTube's desktop watch column can enforce a 427px minimum on a
   * phone, centering the oversized column and clipping its left edge. */
  @media (max-width: 460px) {
    ytd-watch-flexy[is-single-column] #primary.ytd-watch-flexy {
      box-sizing: border-box;
      min-width: 0 !important;
      max-width: calc(100% - var(--ytd-watch-flexy-horizontal-page-margin, 16px)) !important;
    }

    ytd-watch-flexy[is-single-column] ytd-watch-metadata #description {
      min-width: 0 !important;
    }

    ytd-app #masthead-container,
    ytd-app #masthead {
      max-width: 100vw !important;
    }
  }
`

// Shared by the Android and desktop fullscreen control panels.
const cssFullscreenPanel = css`
  /*
   * The scrim only exists to give taps outside the panel something to land on;
   * the panel's own event blocking still runs, this just keeps the hit area from
   * falling through to YouTube's own layers visually.
   */
  #_nou_fs_scrim {
    position: fixed;
    inset: 0;
    z-index: 2147483646;
  }

  #_nou_fs_panel {
    position: fixed;
    top: 50%;
    left: calc(16px + var(--_nou_cutout_left, 0px));
    z-index: 2147483647;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: min(420px, calc(100vw - 32px - var(--_nou_cutout_left, 0px) - var(--_nou_cutout_right, 0px)));
    max-height: 80vh;
    overflow-y: auto;
    padding: 10px 12px;
    transform: translateY(-50%);
    border-radius: 12px;
    background: rgba(0, 0, 0, 0.82);
    color: white;
    font-size: 13px;
    touch-action: pan-x pan-y;
    -webkit-user-select: none;
    user-select: none;
  }

  #_nou_fs_panel.right {
    left: auto;
    right: calc(16px + var(--_nou_cutout_right, 0px));
  }

  #_nou_fs_panel ._nou_fs_row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  #_nou_fs_panel ._nou_fs_label {
    flex: none;
    width: 46px;
    font-size: 12px;
    color: rgba(255, 255, 255, 0.7);
  }

  /* One scrolling strip per group, never a block of wrapped rows: twelve rates
   * laid out as a grid is taller than everything else in the panel together. The
   * fade on the right edge is the only hint that there is more to scroll to. */
  #_nou_fs_panel ._nou_fs_chips {
    display: flex;
    flex-wrap: nowrap;
    gap: 5px;
    min-width: 0;
    overflow-x: auto;
    scrollbar-width: none;
    -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 18px), transparent);
    mask-image: linear-gradient(to right, #000 calc(100% - 18px), transparent);
  }

  #_nou_fs_panel ._nou_fs_chips::-webkit-scrollbar {
    display: none;
  }

  #_nou_fs_panel ._nou_fs_chip {
    flex: none;
    padding: 4px 9px;
    border: none;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.12);
    color: white;
    font-size: 12px;
    line-height: 1.2;
  }

  #_nou_fs_panel ._nou_fs_chip.active {
    background: #4f46e5;
  }

  #_nou_fs_panel ._nou_fs_value {
    flex: none;
    width: 40px;
    color: rgba(255, 255, 255, 0.7);
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  #_nou_fs_panel #_nou_fs_desc {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 6px 9px;
    border: none;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.12);
    color: white;
    font-size: 13px;
  }

  /* A row that cannot answer says so by going quiet, rather than by swallowing the
     press and leaving the panel exactly as it was. */
  #_nou_fs_panel #_nou_fs_desc:disabled {
    opacity: 0.45;
  }

  #_nou_fs_panel #_nou_fs_exit {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    padding: 0;
    border: none;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.12);
    color: white;
  }

  #_nou_fs_panel #_nou_fs_lock {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 6px;
    min-height: 38px;
    padding: 6px 9px;
    border: none;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.12);
    color: white;
    font-size: 13px;
  }

  #_nou_fs_panel #_nou_fs_side {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 34px;
    height: 34px;
    padding: 0;
    border: none;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.12);
    color: white;
  }

  /*
   * The WebView's native range widget centres its thumb on its own track
   * metrics, which do not match the 4px track we want, so draw both parts
   * ourselves. --_nou_fill is written by the panel on every input so the filled
   * portion still tracks the value without accent-color.
   */
  #_nou_fs_panel ._nou_fs_slider {
    flex: 1;
    height: 16px;
    margin: 0;
    padding: 0;
    border: none;
    outline: none;
    box-shadow: none;
    background: transparent;
    -webkit-appearance: none;
    appearance: none;
  }

  #_nou_fs_panel ._nou_fs_slider::-webkit-slider-runnable-track {
    height: 4px;
    border-radius: 2px;
    background: linear-gradient(to right, #4f46e5 var(--_nou_fill, 0%), rgba(255, 255, 255, 0.3) var(--_nou_fill, 0%));
  }

  #_nou_fs_panel ._nou_fs_slider::-webkit-slider-thumb {
    width: 14px;
    height: 14px;
    margin-top: -5px;
    border: none;
    border-radius: 50%;
    background: white;
    -webkit-appearance: none;
    appearance: none;
  }
`

/*
 * The description, in the two places it can be reached: the collapsed line on a
 * watch page, and the reader that both that line and the fullscreen panel open.
 *
 * The whole way into a phone description is the word "more" at the end of the
 * grey metadata line: 36×18 CSS px, well under the 44 px a thumb can hit. The
 * ::after grows the target to 56×44 without moving a glyph or changing the line
 * height, so the layout YouTube measured stays exactly as it was.
 */
const cssDescription = css`
  .ytVideoSubtitleViewModelShowMore {
    position: relative;
    /* Above the neighbouring grey text spans, which would otherwise take the taps
       that land on the enlarged area. */
    z-index: 1;
  }

  .ytVideoSubtitleViewModelShowMore::after {
    content: '';
    position: absolute;
    inset: -13px -10px;
  }

  #_nou_desc_scrim {
    position: fixed;
    inset: 0;
    z-index: 2147483646;
    background: rgba(0, 0, 0, 0.55);
  }

  /*
   * Deliberately not themed: this card is opened over video as often as over a
   * page, and a translucent dark surface reads on both. It also matches the
   * fullscreen panel it is one tap from.
   */
  #_nou_desc_panel {
    position: fixed;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    z-index: 2147483647;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    width: min(560px, calc(100vw - 32px));
    max-height: min(78vh, 620px);
    border-radius: 16px;
    background: rgba(24, 24, 27, 0.97);
    color: #f4f4f5;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    font:
      500 13px/1.5 system-ui,
      -apple-system,
      'Segoe UI',
      Roboto,
      sans-serif;
    overflow: hidden;
  }

  ._nou_desc_head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 4px 4px 4px 18px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }

  ._nou_desc_heading {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: #a1a1aa;
  }

  ._nou_desc_close {
    width: 44px;
    height: 44px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: #f4f4f5;
    font-size: 22px;
    line-height: 1;
    cursor: pointer;
  }

  ._nou_desc_close:active {
    background: rgba(255, 255, 255, 0.08);
  }

  ._nou_desc_body {
    flex: 1 1 auto;
    min-height: 0;
    padding: 14px 18px 6px;
    overflow-y: auto;
    overscroll-behavior: contain;
    -webkit-overflow-scrolling: touch;
    user-select: text;
    -webkit-user-select: text;
  }

  ._nou_desc_title {
    margin: 0 0 4px;
    font-size: 15px;
    font-weight: 600;
    line-height: 1.35;
  }

  ._nou_desc_meta {
    margin: 0 0 12px;
    font-size: 12px;
    color: #a1a1aa;
  }

  ._nou_desc_text {
    margin: 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  ._nou_desc_foot {
    display: flex;
    flex: none;
    justify-content: flex-end;
    padding: 8px 18px 14px;
  }

  ._nou_desc_button {
    min-height: 44px;
    padding: 0 18px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 999px;
    background: transparent;
    color: #f4f4f5;
    font: inherit;
    cursor: pointer;
  }

  ._nou_desc_button:active {
    background: rgba(255, 255, 255, 0.08);
  }

  /* Chapter chips: the times people write into a description, made pressable. */
  ._nou_desc_chapters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin: 12px 0 4px;
  }

  ._nou_desc_chapters button {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    min-height: 34px;
    padding: 0 12px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    color: #f4f4f5;
    font: inherit;
    font-size: 12px;
    cursor: pointer;
  }

  ._nou_desc_chapters button:active {
    background: rgba(255, 255, 255, 0.16);
  }

  ._nou_desc_chapters button > span {
    flex: none;
    color: #a1a1aa;
    font-size: 11px;
    font-variant-numeric: tabular-nums;
  }

  ._nou_desc_chapters button > b {
    overflow: hidden;
    font-weight: 500;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Captions button: the panel is the only control list in fullscreen, so the
     switch is drawn rather than labelled. It shares its row with lock and side. */
  #_nou_fs_panel #_nou_fs_captions {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 38px;
    padding: 6px 9px;
    border: none;
    border-radius: 10px;
    background: rgba(255, 255, 255, 0.12);
    color: white;
    font-size: 13px;
  }

  #_nou_fs_panel #_nou_fs_captions ._nou_fs_switch {
    position: relative;
    flex: none;
    width: 34px;
    height: 20px;
    margin-left: auto;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.26);
    transition: background 0.15s;
  }

  #_nou_fs_panel #_nou_fs_captions ._nou_fs_switch::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: white;
    transition: transform 0.15s;
  }

  #_nou_fs_panel #_nou_fs_captions[aria-pressed='true'] ._nou_fs_switch {
    background: white;
  }

  #_nou_fs_panel #_nou_fs_captions[aria-pressed='true'] ._nou_fs_switch::after {
    transform: translateX(14px);
    background: #18181b;
  }

  /* The answer to a seek or a held rate, drawn where the thumb landed and gone
     in about half a second. */
  #_nou_player_badge {
    position: fixed;
    top: 50%;
    left: 50%;
    z-index: 2147483645;
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 132px;
    height: 132px;
    margin: -66px 0 0 -66px;
    border-radius: 50%;
    background: radial-gradient(closest-side, rgba(0, 0, 0, 0.6), rgba(0, 0, 0, 0.3) 72%, transparent);
    color: #fff;
    text-align: center;
    pointer-events: none;
    animation: _nou_badge 620ms ease-out forwards;
  }

  #_nou_player_badge b {
    display: block;
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.01em;
    line-height: 1.25;
  }

  #_nou_player_badge span {
    display: block;
    font-size: 11px;
    font-weight: 500;
    color: rgba(255, 255, 255, 0.76);
    font-variant-numeric: tabular-nums;
  }

  #_nou_player_badge._nou_badge_pill {
    top: 14px;
    /* The same inset the fullscreen button uses: in landscape the notch, the punch
     * hole and the rounded corner are all on this edge, and the pill was being
     * drawn under them. */
    left: calc(14px + var(--_nou_cutout_left, 0px));
    display: flex;
    align-items: center;
    gap: 6px;
    width: auto;
    height: auto;
    margin: 0;
    padding: 6px 12px;
    border-radius: 999px;
    background: rgba(0, 0, 0, 0.62);
  }

  #_nou_player_badge._nou_badge_pill b {
    font-size: 14px;
  }

  /*
   * A long press is answered by this app, not by the platform: the WebView raises
   * its own context menu and starts a text selection on the video, which lands on
   * top of the picture exactly while the rate is held. Nothing over a player needs
   * a selection, a callout or a menu, and CSS cannot switch the callout off from
   * inside a page that the shell owns, so both ends are done.
   */
  #movie_player,
  #movie_player video,
  #player-container-id {
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
  }

  /*
   * A badge a drag keeps up for the whole gesture must not run the entrance
   * animation: that animation ends at opacity 0 with forwards fill, so a badge
   * built on the first move and kept until the finger lifts is invisible for all
   * but its first 620 ms. That is what "changing the volume gives no feedback"
   * was -- the number was updating on an element nobody could see.
   */
  #_nou_player_badge._nou_badge_live {
    animation: none;
    opacity: 1;
    transform: none;
  }

  /*
   * While one of our drags owns the finger, the page's own control layer is held
   * down. YouTube raises it on the first touch of the video and keeps it up for
   * its autohide delay, so a scrub or an edge level was being drawn underneath a
   * bar of controls that were never asked for -- and its buttons were still
   * under the thumb that had already committed to a drag. Handed back on release.
   * Our own fullscreen button is not inside these, so it is untouched.
   */
  html._nou_gesture_owns_finger #player-control-overlay,
  html._nou_gesture_owns_finger .player-controls-content,
  html._nou_gesture_owns_finger .ytp-chrome-bottom,
  html._nou_gesture_owns_finger .ytp-gradient-bottom,
  html._nou_gesture_owns_finger .ytp-gradient-top {
    opacity: 0 !important;
    pointer-events: none !important;
    transition: none !important;
  }

  @keyframes _nou_badge {
    0% {
      opacity: 0;
      transform: scale(0.88);
    }

    22% {
      opacity: 1;
      transform: scale(1);
    }

    100% {
      opacity: 0;
      transform: scale(1.04);
    }
  }
`

const cssContentDesktop = css`
  /*
   * Fullscreen controls button, web player. The Android rule keys off
   * #player-container-id and the mobile control overlay, neither of which the
   * desktop site has; here the button is a direct child of whatever element
   * YouTube put into fullscreen, and fullscreen-controls.ts toggles .hidden to
   * follow the player's own autohide.
   */
  #_nou_fs_btn {
    display: none;
  }

  :fullscreen > #_nou_fs_btn {
    position: fixed;
    top: 50%;
    left: 16px;
    z-index: 2147483646;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    padding: 0;
    transform: translateY(-50%);
    border: none;
    border-radius: 50%;
    background: rgba(0, 0, 0, 0.5);
    color: white;
    cursor: pointer;
    opacity: 1;
    transition: opacity 0.2s;
  }

  :fullscreen > #_nou_fs_btn:hover {
    background: rgba(0, 0, 0, 0.75);
  }

  :fullscreen > #_nou_fs_btn.right {
    left: auto;
    right: 16px;
  }

  /* Faded rather than display:none so it can still be hovered back into view. */
  :fullscreen > #_nou_fs_btn.hidden {
    opacity: 0;
  }

  /*
   * A mouse cannot swipe a chip strip, and shift+wheel is not something to make
   * the only way to reach the last few chips, so wrap them instead of scrolling
   * on desktop.
   */
  #_nou_fs_panel ._nou_fs_chips {
    flex-wrap: wrap;
    overflow-x: visible;
    -webkit-mask-image: none;
    mask-image: none;
  }

  /* Once the chips wrap, the label belongs beside the first row of them, not
     centred against the whole block. 22px is a chip's height: 12px of text at a
     1.2 line box plus its 4px padding. */
  #_nou_fs_panel ._nou_fs_row:has(._nou_fs_chips) {
    align-items: flex-start;
  }

  #_nou_fs_panel ._nou_fs_row:has(._nou_fs_chips) ._nou_fs_label {
    line-height: 22px;
  }

  #_nou_fs_panel ._nou_fs_chip,
  #_nou_fs_panel #_nou_fs_side {
    cursor: pointer;
  }

  #_nou_fs_panel ._nou_fs_chip:hover:not(.active) {
    background: rgba(255, 255, 255, 0.24);
  }

  #_nou_fs_panel #_nou_fs_side:hover {
    background: rgba(255, 255, 255, 0.24);
  }
`

// Only injected while ad blocking is on; with it off the ads YouTube serves are
// left visible (see getCoreCss).
const cssContentAds = css`
  ytd-page-top-ad-layout-renderer,
  ytd-in-feed-ad-layout-renderer,
  ad-slot-renderer,
  yt-mealbar-promo-renderer,
  ytm-promoted-sparkles-web-renderer,
  .ytd-player-legacy-desktop-watch-ads-renderer {
    display: none !important;
  }

  /* Ads are normally dropped from the feed data, but if one still renders, hide
   * its grid cell too, otherwise the hidden ad leaves a blank tile behind. */
  ytd-rich-item-renderer:has(ytd-ad-slot-renderer),
  ytd-rich-item-renderer:has(ytd-in-feed-ad-layout-renderer),
  ytd-rich-section-renderer:has(ytd-ad-slot-renderer),
  ytd-rich-section-renderer:has(ytd-statement-banner-renderer),
  ytd-item-section-renderer:has(ytd-ad-slot-renderer),
  ytm-rich-item-renderer:has(ad-slot-renderer),
  ytm-item-section-renderer:has(ad-slot-renderer),
  ytd-rich-item-renderer:has(ad-slot-renderer),
  ytd-rich-item-renderer:has(.ytwFeedAdMetadataViewModelHostMetadata) {
    display: none !important;
  }
`

const cssContent = css`
  a.app-install-link,
  a.yt-spec-button-shape-next {
    display: none !important;
  }

  #_nou_livechat {
    width: 100%;
    height: 50vh;
    position: fixed;
    bottom: 0;
    display: flex;
    flex-direction: column;
    border-top: 1px solid #e5e5e5;
    background: white;
    z-index: 10;
  }
  #_nou_livechat.right {
    width: 36vw;
    height: 100%;
    top: 0;
    bottom: 0;
    right: 0;
    border-top: none;
    border-left: 1px solid #e5e5e5;
  }

  #_nou_livechat > button {
    position: absolute;
    top: 1.25rem;
    left: 50%;
    transform: translateX(-50%);
  }

  #_nou_livechat_loading {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
  }

  #_nou_livechat iframe {
    position: relative;
    flex: 1;
    border: none;
  }

  ._nou_replay_panel {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    color: #0f0f0f;
    font-size: 14px;
  }
  ._nou_replay_panel header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-shrink: 0;
    min-height: 56px;
    box-sizing: border-box;
    padding: 6px 12px 6px 16px;
    border-bottom: 1px solid #e5e5e5;
    font-size: 16px;
    font-weight: 600;
  }
  ._nou_replay_panel header ._nou_livechat_close {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: none;
    border-radius: 50%;
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  ._nou_replay_panel header ._nou_livechat_close:is(:hover, :active) {
    background: #f2f2f2;
  }
  ._nou_replay_panel header ._nou_livechat_close:focus-visible {
    outline: 2px solid #606060;
    outline-offset: -4px;
  }
  ._nou_replay_panel header ._nou_livechat_close svg {
    width: 20px;
    height: 20px;
  }
  ._nou_replay_panel p {
    padding: 0.5rem 1rem;
  }
  ._nou_replay_messages {
    flex: 1;
    overflow-y: auto;
    min-height: 0;
    padding: 0.5rem 1rem;
  }
  ._nou_replay_message {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 6px 0;
    overflow-wrap: anywhere;
  }
  ._nou_replay_message small,
  ._nou_replay_message strong {
    color: #606060;
    margin-right: 6px;
  }
  ._nou_replay_avatar {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    flex-shrink: 0;
  }
  ._nou_replay_emoji {
    width: 20px;
    height: 20px;
    vertical-align: middle;
  }
  ._nou_replay_sticker {
    display: block;
    width: 64px;
    height: 64px;
    object-fit: contain;
    margin-top: 4px;
  }
  ._nou_replay_retry {
    align-self: flex-start;
    margin: 0 1rem 0.5rem;
    padding: 0.5rem 1rem;
  }

  #_nou_livechat_btn {
    padding: 0.75rem 1rem;
    background: #e1002d;
    color: white;
    position: fixed;
    bottom: 1rem;
    right: 1rem;
    border-radius: 18px;
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 16px;
  }

  .quick-actions-wrapper.enable-rtl-mirroring {
    display: none !important;
  }

  #_nou_audio_btn {
    display: flex;
    align-items: center;
    background: #34d399;
    padding: 0 4px;
    color: #44403c;
    border-radius: 4px;
    margin-left: 8px;
  }
  #_nou_audio_picker {
    position: absolute;
    top: 1rem;
    left: 1rem;
  }
  #_nou_audio_picker select {
    border: none;
    background: #a7f3d0;
    color: #44403c;
    padding: 2px;
  }

  ._nou_sb_segments {
    position: absolute;
    top: 0;
    left: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 1;
  }
  ._nou_sb_segment {
    position: absolute;
    top: 0;
    height: 100%;
    opacity: 0.85;
  }
`

export const getCoreCss = () => {
  // The Android app is the only shell with the mobile control overlay; the
  // Electron webview and the browser extension both render the plain web
  // player, so they share the same fullscreen button and panel rules.
  const isApp = Boolean(window.NouTubeI)
  const isAndroid = window.isAndroid && !window.NouTubeIOS
  const blockAds = window.NouTube?.getSettings?.()?.blockAds !== false
  return (
    (blockAds ? cssContentAds : '') +
    cssContent +
    (isApp ? cssContentMobile : cssContentDesktop) +
    (isAndroid ? cssAndroidDesktopWatch : '') +
    cssFullscreenPanel +
    cssDescription
  )
}

export const getInjectedCss = (userStyles?: any) => {
  return [getCoreCss(), getCaptionCss(), getEnabledUserStyleCss(document.location.host, userStyles)]
    .filter(Boolean)
    .join('\n\n')
}

export function injectCSS() {
  const style = document.querySelector<HTMLStyleElement>(`#${injectedStyleId}`) || document.createElement('style')

  // Assigning textContent is the expensive half: the engine re-parses every rule
  // and marks the whole document's computed style dirty. The sheet is ~18 KB and
  // was rewritten unconditionally, including the three writes per page load that
  // carry identical text. Only assign when the text actually changed.
  let lastCss = ''

  const update = () => {
    const userStyles = window.NouTube?.getUserStyles?.()
    const next = getInjectedCss(userStyles)
    if (next === lastCss) {
      return
    }
    lastCss = next
    style.textContent = next
  }

  style.id = injectedStyleId
  style.type = 'text/css'
  update()
  ;(document.head || document.documentElement).appendChild(style)
  window.addEventListener(noutubeSettingsEvent, update)
  window.addEventListener(noutubeUserStylesEvent, update)
}

export function hideShorts() {
  const style = document.createElement('style')
  style.id = 'noutube-shorts'
  style.type = 'text/css'
  style.textContent = `
ytm-reel-shelf-renderer,
ytd-reel-shelf-renderer,
.ytGridShelfViewModelHost,
grid-shelf-view-model,
ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts]),
ytm-shorts-lockup-view-model,
yt-lockup-view-model:has(a[href^='/shorts']),
ytd-video-renderer:has(a[href^='/shorts']),
ytm-video-with-context-renderer:has(a[href^='/shorts']) {
  display: none !important;
}
`
  document.head.appendChild(style)
}

export function showShorts() {
  document.querySelector('style#noutube-shorts')?.remove()
}
