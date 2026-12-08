import { formatPlaybackQuality, playbackQualities } from '../lib/playback-quality'
import { formatPlaybackRate, playbackRatesWith } from '../lib/playback-rate'
import { parseChapters } from '../lib/seek'
import { captionsAreOn, toggleCaptions } from './captions'
import { openDescriptionPanel } from './description'
import { exitFullscreen } from './player-gestures'
import { playerOptions } from './player-options'
import { seekTo } from './seek'
import { readVideoInfo } from './video-info'
import {
  applySavedBrightness,
  getCurrentBrightness,
  getVolumeIndex,
  getVolumeSteps,
  hasNativeBrightness,
  hasNativeVolume,
  resetBrightness,
  setBrightness,
} from './player-levels'
import { nouPolicy, nouStorage, parseJson } from './utils'

const btnId = '_nou_fs_btn'
const panelId = '_nou_fs_panel'
const scrimId = '_nou_fs_scrim'
const overlayId = '_nou_lock_overlay'
const unlockBtnClass = '_nou_lock_unlock'
const rowClass = '_nou_fs_row'
const chipClass = '_nou_fs_chip'
const sliderClass = '_nou_fs_slider'
const activeClass = 'active'
const revealClass = 'reveal'
const hiddenClass = 'hidden'
const revealMs = 3000
const sideKey = 'nou:fsControlsSide'
const rightClass = 'right'

const iconTune = /* HTML */ `
  <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
    <path
      d="M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z"
    ></path>
  </svg>
`

const iconLock = /* HTML */ `
  <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
    <path d="M17 9V7a5 5 0 0 0-10 0v2H5v12h14V9h-2zM9 7a3 3 0 0 1 6 0v2H9V7zm8 12H7v-8h10v8z"></path>
  </svg>
`

const iconLockOpen = /* HTML */ `
  <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
    <path d="M17 9H9V7a3 3 0 0 1 5.83-1l1.9-.62A5 5 0 0 0 7 7v2H5v12h14V9zm0 10H7v-8h10v8z"></path>
  </svg>
`

const iconSwap = /* HTML */ `
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path d="M6.99 11 3 15l3.99 4v-3H14v-2H6.99v-3zM21 9l-3.99-4v3H10v2h7.01v3L21 9z"></path>
  </svg>
`

const iconVolume = /* HTML */ `
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.06A4.5 4.5 0 0 0 16.5 12z"></path>
  </svg>
`

const iconBrightness = /* HTML */ `
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path
      d="M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zm0 8a3 3 0 1 1 0-6 3 3 0 0 1 0 6zM11 1h2v3h-2V1zm0 19h2v3h-2v-3zM1 11h3v2H1v-2zm19 0h3v2h-3v-2zM4.2 5.6l1.4-1.4 2.1 2.1-1.4 1.4-2.1-2.1zm12.1 12.1 1.4-1.4 2.1 2.1-1.4 1.4-2.1-2.1zM5.6 19.8l-1.4-1.4 2.1-2.1 1.4 1.4-2.1 2.1zM18.4 4.2l1.4 1.4-2.1 2.1-1.4-1.4 2.1-2.1z"
    ></path>
  </svg>
`

// Info and "leave fullscreen" rather than words on the panel's first row: the
// panel is 420 px wide at most, and these two glyphs are the ones YouTube's own
// player already teaches.
const iconDescription = /* HTML */ `
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path
      d="M11 7h2v2h-2V7zm0 4h2v6h-2v-6zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z"
    ></path>
  </svg>
`

const iconCaptions = /* HTML */ `
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path
      d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zM4 12h4v2H4v-2zm10 6H4v-2h10v2zm6 0h-4v-2h4v2zm0-4H10v-2h10v2z"
    ></path>
  </svg>
`

const iconExitFullscreen = /* HTML */ `
  <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
    <path
      d="M10.09 15.59 11.5 17l5-5-5-5-1.41 1.41L12.67 11H3v2h9.67zM19 3H5a2 2 0 0 0-2 2v4h2V5h14v14H5v-4H3v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2z"
    ></path>
  </svg>
`

let revealTimer: ReturnType<typeof setTimeout> | undefined

// Which edge the button, the panel and the unlock button hug. Kept in
// localStorage rather than in app settings: it is only ever changed from the
// panel itself, so it never needs to cross the bridge.
const getSide = () => (nouStorage.getItem(sideKey) === 'right' ? 'right' : 'left')

function applySide(element: HTMLElement | null) {
  element?.classList.toggle(rightClass, getSide() === 'right')
}

function toggleSide() {
  nouStorage.setItem(sideKey, getSide() === 'right' ? 'left' : 'right')
  for (const id of [btnId, panelId, overlayId]) {
    applySide(document.getElementById(id))
  }
}

const getFullscreenElement = () =>
  (document.fullscreenElement || (document as any).webkitFullscreenElement) as HTMLElement | null

const getPlayer = (): any => document.getElementById('movie_player')

// The very same content script runs in the Electron webview and in the browser
// extension, where window.isAndroid is false and the page is a plain YouTube
// player. Both get the panel too, minus the rows that need the native bridge.
const isWebPlayer = () => !window.isAndroid

// Only the main frame is given the token, so the device-level bridge calls
// below are unreachable from ad iframes.

const swallowedEvents = [
  'touchstart',
  'touchmove',
  'touchend',
  'touchcancel',
  'pointerdown',
  'pointermove',
  'pointerup',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'contextmenu',
  'wheel',
] as const

function revealUnlockButton(overlay: HTMLElement) {
  overlay.classList.add(revealClass)
  clearTimeout(revealTimer)
  revealTimer = setTimeout(() => overlay.classList.remove(revealClass), revealMs)
}

// The overlay and the panel scrim sit inside the player container, so events on
// them would otherwise still reach YouTube's own document-level and
// player-level handlers. Kill them before anything else sees them, letting only
// taps on our own controls through.
function blockEvent(event: Event) {
  const overlay = document.getElementById(overlayId)
  const panel = document.getElementById(panelId)
  if (!overlay && !panel) {
    return
  }
  const target = event.target
  if (target instanceof Element && target.closest(`#${panelId}, .${unlockBtnClass}`)) {
    return
  }
  event.stopImmediatePropagation()
  if (event.cancelable) {
    event.preventDefault()
  }
  if (event.type === 'touchend' || event.type === 'click') {
    if (panel) {
      closePanel()
    } else if (overlay) {
      revealUnlockButton(overlay)
    }
  }
}

// blockEvent lets everything aimed at our own controls through untouched, but
// the panel and the unlock button sit inside the player container, so those
// events would keep bubbling into YouTube's tap-to-toggle and double-tap-seek
// handlers. Cut them off at our own element: listeners inside it have already
// run by then, and stopPropagation leaves default behaviour (slider drags,
// button activation) alone.
function isolateEvents(element: HTMLElement) {
  for (const type of swallowedEvents) {
    element.addEventListener(type, (event) => event.stopPropagation())
  }
}

function setEventBlocking(blocked: boolean) {
  for (const type of swallowedEvents) {
    if (blocked) {
      document.addEventListener(type, blockEvent, { capture: true, passive: false })
    } else {
      document.removeEventListener(type, blockEvent, { capture: true })
    }
  }
}

export function unlockScreen() {
  clearTimeout(revealTimer)
  revealTimer = undefined
  document.getElementById(overlayId)?.remove()
  if (!document.getElementById(panelId)) {
    setEventBlocking(false)
  }
}

function lockScreen() {
  // Only the fullscreen element's subtree is rendered while fullscreen, so the
  // overlay has to live inside it.
  const host = getFullscreenElement()
  if (!host || document.getElementById(overlayId)) {
    return
  }

  const overlay = document.createElement('div')
  overlay.id = overlayId
  applySide(overlay)
  overlay.innerHTML = nouPolicy.createHTML(/* HTML */ `
    <button type="button" class="${unlockBtnClass}" aria-label="${panelStrings().unlock}">${iconLockOpen}</button>
  `)
  const unlockBtn = overlay.querySelector<HTMLButtonElement>(`.${unlockBtnClass}`)!
  unlockBtn.addEventListener('click', () => unlockScreen())
  isolateEvents(unlockBtn)

  host.append(overlay)
  setEventBlocking(true)
  revealUnlockButton(overlay)
}

// The web player has no media-stream bridge, but the media element does obey
// volume there, so drive the player's own 0..100 volume instead.
const hasPlayerVolume = () => typeof getPlayer()?.setVolume == 'function'

function getPlayerVolume() {
  const player = getPlayer()
  if (player?.isMuted?.()) {
    return 0
  }
  const volume = player?.getVolume?.()
  return typeof volume == 'number' && Number.isFinite(volume) ? Math.round(volume) : 100
}

function setPlayerVolume(value: number) {
  const player = getPlayer()
  player?.setVolume?.(value)
  if (value > 0 && player?.isMuted?.()) {
    player.unMute?.()
  }
}

const getVideoElement = () => {
  const video = document.querySelector('#movie_player video') || document.querySelector('video')
  return video instanceof HTMLVideoElement ? video : null
}

/*
 * A 4:3 upload, a vertical, anything shot wider than the phone: contain boxes it
 * and the rest of the screen is bars. Fill crops instead -- the same choice
 * YouTube's own player offers, two taps deep in a menu the fullscreen shell does
 * not draw. Only the video element is touched, so the captions stay their own
 * size and the gesture zones never see it.
 */
const fillKey = 'nou:fsFill'
const fillOn = () => nouStorage.getItem(fillKey) === 'fill'
// The element the scale was last written to, so the reset reaches the same one
// even after YouTube has swapped the video for a new playback session.
let fillTarget: HTMLVideoElement | null = null

function clearFill() {
  if (!fillTarget) {
    return
  }
  fillTarget.style.removeProperty('transform')
  fillTarget.style.removeProperty('transform-origin')
  fillTarget.style.removeProperty('object-fit')
  fillTarget = null
}

export function applyFill() {
  const video = getVideoElement()
  const host = getFullscreenElement() as HTMLElement | null
  if (!fillOn() || !video || !host) {
    clearFill()
    return
  }
  const rect = video.getBoundingClientRect()
  if (!rect.width || !rect.height || !host.clientWidth || !host.clientHeight) {
    return
  }
  // The element is normally sized to the letterboxed box, so the scale is what
  // actually fills the screen; object-fit covers the other shape of the same
  // problem, where the box already spans the window and the picture inside it is
  // still letterboxed.
  const scale = Math.max(host.clientWidth / rect.width, host.clientHeight / rect.height)
  video.style.transformOrigin = 'center center'
  video.style.objectFit = 'cover'
  video.style.transform = scale > 1.002 ? `scale(${scale.toFixed(4)})` : ''
  fillTarget = video
}

function setFill(on: boolean) {
  nouStorage.setItem(fillKey, on ? 'fill' : 'fit')
  if (on) {
    applyFill()
  } else {
    clearFill()
  }
}

// The player's own volume tops out at 100, so a slider that starts there has
// nowhere to go. Above 100 the extra gain comes from a Web Audio graph on the
// media element instead. YouTube keeps one <video> across navigations, but it
// does get replaced now and then, and createMediaElementSource throws on an
// element that already has a source, so the graph is rebuilt per element.
const maxBoost = 2
let audioContext: AudioContext | undefined
let gainNode: GainNode | undefined
let gainSource: HTMLVideoElement | undefined
let boost = 1

function getGainNode() {
  const video = getVideoElement()
  if (!video) {
    return undefined
  }
  if (gainNode && gainSource === video) {
    return gainNode
  }
  try {
    audioContext ||= new AudioContext()
    const source = audioContext.createMediaElementSource(video)
    gainNode = audioContext.createGain()
    source.connect(gainNode).connect(audioContext.destination)
    gainSource = video
  } catch {
    // Routing failed; stay on the plain 0..100 range rather than lose audio.
    return undefined
  }
  return gainNode
}

function setBoost(value: number) {
  boost = value
  // Only build the graph once boosting is actually asked for: while it is at 1
  // the untouched element sounds exactly the same and cannot break.
  if (value === 1 && !gainNode) {
    return
  }
  const gain = getGainNode()
  if (!gain) {
    return
  }
  gain.gain.value = value
  // A context created before any user gesture starts suspended.
  void audioContext?.resume?.()
}

// Whichever volume control this platform can actually offer, or nothing.
function getVolumeControl() {
  if (hasNativeVolume()) {
    const steps = getVolumeSteps()
    return steps ? { native: true, max: steps, value: getVolumeIndex() } : undefined
  }
  if (isWebPlayer() && hasPlayerVolume()) {
    const volume = getPlayerVolume()
    return {
      native: false,
      max: 100 * maxBoost,
      value: volume < 100 ? volume : Math.round(boost * 100),
    }
  }
  return undefined
}

// Web slider values run 0..200: the player's own volume up to 100, extra gain
// beyond it.
function setWebVolume(value: number) {
  setPlayerVolume(Math.min(value, 100))
  setBoost(value <= 100 ? 1 : value / 100)
}

const formatVolume = (value: number, max: number) => `${Math.round(hasNativeVolume() ? (value / max) * 100 : value)}%`

function getAvailableQualities() {
  const levels = getPlayer()?.getAvailableQualityLevels?.()
  const available = Array.isArray(levels) ? levels : []
  // Keep our own descending order and drop the ones this video does not offer.
  return playbackQualities.filter((q) => q.value === 'auto' || available.includes(q.value)).map((q) => q.value)
}

/*
 * What the player is actually playing, as opposed to the chip above it, which is
 * the level the user asked for. The two disagree for as long as a switch takes,
 * and they disagree for good on auto -- so the numbers come from the stream and
 * not from the setting.
 */
function playbackNote(): string {
  const video = getVideoElement()
  const player = getPlayer()
  const parts: string[] = []
  if (video && video.videoWidth && video.videoHeight) {
    parts.push(`${video.videoWidth}×${video.videoHeight}`)
  }
  let stats: any
  try {
    const raw = player?.getVideoStats?.()
    stats = typeof raw === 'string' ? parseJson(raw, null) : raw
  } catch {
    stats = null
  }
  const fps = Number(stats?.fps)
  if (Number.isFinite(fps) && fps > 0) {
    parts.push(`${Math.round(fps)} fps`)
  }
  const bitrate = Number(stats?.bitrate)
  if (Number.isFinite(bitrate) && bitrate > 0) {
    // The player reports bits per second.
    parts.push(`${(bitrate / 1e6).toFixed(bitrate < 1e7 ? 2 : 1)} Mbps`)
  }
  return parts.join(' · ')
}

// The player reports the level it actually picked, which is not the user's
// choice while on auto, so read the same saved setting player.ts applies.
function getCurrentQuality() {
  const settings = parseJson(nouStorage.getItem('nou:settings'), {}) as { playbackQuality?: string }
  return typeof settings.playbackQuality == 'string' ? settings.playbackQuality : 'auto'
}

// The track is drawn by us (see css.ts), so the filled portion has to be fed in
// as a percentage.
function paintSlider(input: HTMLInputElement | null) {
  if (!input) {
    return
  }
  const min = Number(input.min)
  const max = Number(input.max)
  const ratio = max > min ? (Number(input.value) - min) / (max - min) : 0
  input.style.setProperty('--_nou_fill', `${Math.round(ratio * 100)}%`)
}

/*
 * Chapter labels are the author's words scraped out of the description, so they
 * go through the policy as text rather than being spliced in as markup. The chip
 * carries the clock and, when there is one, the label; both are already trimmed by
 * parseChapters.
 */
const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => `&${{ '&': 'amp', '<': 'lt', '>': 'gt', '"': 'quot', "'": '#39' }[char]};`)

const chapterChips = (seconds: number, chapters: ReturnType<typeof parseChapters>) =>
  chapters
    .map((chapter) => {
      const label = chapter.label ? `${chapter.clock} ${chapter.label}` : chapter.clock
      return chip('chapter', String(chapter.seconds), escapeHtml(label), Math.abs(chapter.seconds - seconds) < 1)
    })
    .join('')

const chip = (group: string, value: string, label: string, active: boolean) => /* HTML */ `
  <button
    type="button"
    class="${chipClass}${active ? ` ${activeClass}` : ''}"
    data-group="${group}"
    data-value="${value}"
  >
    ${label}
  </button>
`

/*
 * Labels come from the app, like the gesture hints: one bundle, sixteen
 * languages, and the panel used to be the one part of the player that stayed
 * English because its strings were typed straight into the markup.
 */
function panelStrings() {
  const source = (window as Window & { NouTubeStrings?: Record<string, string> }).NouTubeStrings
  return {
    description: source?.description || 'Description',
    exitFullscreen: source?.exitFullscreen || 'Exit fullscreen',
    lock: source?.lock || 'Lock',
    unlock: source?.unlock || 'Unlock',
    speed: source?.speed || 'Speed',
    quality: source?.quality || 'Quality',
    switchSide: source?.switchSide || 'Switch side',
    controls: source?.controls || 'Player controls',
    captions: source?.captions || 'Captions',
    chapters: source?.chapters || 'Chapters',
    view: source?.view || 'View',
    fit: source?.fit || 'Fit',
    fill: source?.fill || 'Fill',
  }
}

/*
 * The panel is the only place where every control of the player is in the same
 * list, so it is also the only place someone can look when they cannot get out:
 * fullscreen replaces YouTube's chrome, and until now this panel offered speed,
 * quality, volume and brightness with no exit and no description.
 */
function renderPanelContent(panel: HTMLElement) {
  // The video element, not getPlaybackRate(): player.setPlaybackRate is
  // overridden to write the element directly for rates the player itself will
  // not take (anything above 2x), so only the element knows the real rate.
  const video = getVideoElement()
  const rate = video ? video.playbackRate : getPlayer()?.getPlaybackRate?.()
  const currentRate = typeof rate == 'number' && Number.isFinite(rate) ? rate : 1
  const currentQuality = getCurrentQuality()
  const brightness = getCurrentBrightness()
  const volume = getVolumeControl()
  const strings = panelStrings()
  // Read before the markup is built: the row draws the state it found, not the
  // state it hopes for.
  const captionsOn = captionsAreOn()
  // The description is where an author's chapter list actually lives, and the
  // card that shows it is one screen away; in fullscreen that meant closing the
  // panel to use a list of destinations the panel could carry itself.
  const chapters = playerOptions(window).chapters
    ? parseChapters(readVideoInfo(window, document)?.description ?? '', 10)
    : []
  const seconds = video && Number.isFinite(video.currentTime) ? video.currentTime : 0

  const speedChips = playbackRatesWith(currentRate)
    .map((r) => chip('rate', String(r), formatPlaybackRate(r), r === currentRate))
    .join('')
  const qualityChips = getAvailableQualities()
    .map((q) => chip('quality', q, formatPlaybackQuality(q), q === currentQuality))
    .join('')
  const note = playbackNote()

  panel.innerHTML = nouPolicy.createHTML(/* HTML */ `
    <div class="${rowClass}">
      <button type="button" id="_nou_fs_desc">
        ${iconDescription}
        <span>${strings.description}</span>
      </button>
      <button type="button" id="_nou_fs_exit" aria-label="${strings.exitFullscreen}" title="${strings.exitFullscreen}">
        ${iconExitFullscreen}
      </button>
    </div>
    <div class="${rowClass}">
      ${
        window.isAndroid
          ? /* HTML */ `
              <button type="button" id="_nou_fs_lock">
                ${iconLock}
                <span>${strings.lock}</span>
              </button>
            `
          : ''
      }
      <button type="button" id="_nou_fs_captions" aria-pressed="${captionsOn ? 'true' : 'false'}">
        ${iconCaptions}
        <span>${strings.captions}</span>
        <span class="_nou_fs_switch" aria-hidden="true"></span>
      </button>
      <button type="button" id="_nou_fs_side" aria-label="${strings.switchSide}" title="${strings.switchSide}">
        ${iconSwap}
      </button>
    </div>
    <div class="${rowClass}">
      <span class="_nou_fs_label">${strings.speed}</span>
      <div class="_nou_fs_chips">${speedChips}</div>
    </div>
    <div class="${rowClass}">
      <span class="_nou_fs_label">${strings.quality}</span>
      <div class="_nou_fs_chips">${qualityChips}</div>
    </div>
    ${
      note
        ? /* HTML */ `
            <div class="${rowClass}"><span class="_nou_fs_note">${note}</span></div>
          `
        : ''
    }
    <div class="${rowClass}">
      <span class="_nou_fs_label">${strings.view}</span>
      <div class="_nou_fs_chips">
        ${chip('view', 'fit', strings.fit, !fillOn())} ${chip('view', 'fill', strings.fill, fillOn())}
      </div>
    </div>
    ${
      chapters.length
        ? /* HTML */ `
            <div class="${rowClass}">
              <span class="_nou_fs_label">${strings.chapters}</span>
              <div class="_nou_fs_chips">${chapterChips(seconds, chapters)}</div>
            </div>
          `
        : ''
    }
    ${
      volume
        ? /* HTML */ `
            <div class="${rowClass}">
              ${iconVolume}
              <input
                class="${sliderClass}"
                id="_nou_fs_volume"
                type="range"
                min="0"
                max="${volume.max}"
                step="1"
                value="${volume.value}"
              />
              <span class="_nou_fs_value" id="_nou_fs_volume_value">${formatVolume(volume.value, volume.max)}</span>
            </div>
          `
        : ''
    }
    ${
      hasNativeBrightness()
        ? /* HTML */ `
            <div class="${rowClass}">
              ${iconBrightness}
              <input
                class="${sliderClass}"
                id="_nou_fs_brightness"
                type="range"
                min="1"
                max="100"
                step="1"
                value="${brightness}"
              />
            </div>
          `
        : ''
    }
  `)

  panel.querySelector<HTMLButtonElement>('#_nou_fs_desc')?.addEventListener('click', (event) => {
    // The card is built from the description data the page handed over, and on some
    // videos there is none to read. Closing the panel first turned that into a press
    // that did nothing at all -- the row itself vanished, so there was not even a
    // button left to press again. The panel stays unless the card is really there,
    // and a video with nothing to show greys the row it cannot answer.
    if (openDescriptionPanel()) {
      closePanel()
      return
    }
    const button = event.currentTarget as HTMLButtonElement
    button.disabled = true
    button.setAttribute('aria-disabled', 'true')
  })

  panel.querySelector<HTMLButtonElement>('#_nou_fs_exit')?.addEventListener('click', () => {
    closePanel()
    exitFullscreen(document)
  })

  const captionsButton = panel.querySelector<HTMLButtonElement>('#_nou_fs_captions')
  captionsButton?.addEventListener('click', () => {
    const next = toggleCaptions()
    if (next !== null) {
      captionsButton.setAttribute('aria-pressed', next ? 'true' : 'false')
      return
    }
    // null means the player would not say, and the usual reason is that the captions
    // module is still loading -- that load has just been asked for, but its track list
    // only exists once it lands. Ask once more after it has had a moment, rather than
    // leaving the press with nothing on screen to show for it. A retry is safe: every
    // null path is a path that did not click anything.
    window.setTimeout(() => {
      if (!captionsButton.isConnected) {
        return
      }
      const after = toggleCaptions()
      if (after !== null) {
        captionsButton.setAttribute('aria-pressed', after ? 'true' : 'false')
      }
    }, 300)
  })

  panel.querySelector<HTMLButtonElement>('#_nou_fs_lock')?.addEventListener('click', () => {
    closePanel()
    lockScreen()
  })

  panel.querySelector<HTMLButtonElement>('#_nou_fs_side')!.addEventListener('click', () => toggleSide())

  panel.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element)) {
      return
    }
    const button = target.closest<HTMLElement>(`.${chipClass}`)
    if (!button) {
      return
    }
    const { group, value } = button.dataset
    if (group === 'chapter') {
      // The panel covers the picture it is about to seek in, so a jump closes it
      // the way the description card does.
      if (seekTo(document, Number(value))) {
        closePanel()
      }
    } else if (group === 'rate') {
      getPlayer()?.setPlaybackRate?.(Number(value))
    } else if (group === 'view') {
      setFill(value === 'fill')
    } else if (group === 'quality') {
      const player = getPlayer()
      if (player?.setPlaybackQualityRange) {
        player.setPlaybackQualityRange(value, value)
      } else {
        player?.setPlaybackQuality?.(value)
      }
    } else {
      return
    }
    if (group === 'chapter') {
      return
    }
    for (const sibling of button.parentElement!.querySelectorAll(`.${chipClass}`)) {
      sibling.classList.toggle(activeClass, sibling === button)
    }
  })

  const volumeInput = panel.querySelector<HTMLInputElement>('#_nou_fs_volume')
  const volumeValue = panel.querySelector<HTMLElement>('#_nou_fs_volume_value')
  volumeInput?.addEventListener('input', () => {
    const value = Number(volumeInput.value)
    if (volume?.native) {
      window.NouTubeI?.setVolumeIndex?.(window.NouTubeToken || '', value)
    } else {
      setWebVolume(value)
    }
    paintSlider(volumeInput)
    if (volumeValue) {
      volumeValue.textContent = formatVolume(value, volume!.max)
    }
  })
  paintSlider(volumeInput)

  const brightnessInput = panel.querySelector<HTMLInputElement>('#_nou_fs_brightness')
  brightnessInput?.addEventListener('input', () => {
    // The same entry point the fullscreen swipe uses, so both remember the level
    // and both convert it the same way.
    setBrightness(Number(brightnessInput.value))
    paintSlider(brightnessInput)
  })
  paintSlider(brightnessInput)
}

function closePanel() {
  document.getElementById(panelId)?.remove()
  document.getElementById(scrimId)?.remove()
  if (!document.getElementById(overlayId)) {
    setEventBlocking(false)
  }
  syncButtonVisibility()
}

function openPanel() {
  const host = getFullscreenElement()
  if (!host || document.getElementById(panelId)) {
    return
  }

  // The graph is bound to one <video>; if YouTube swapped the element out, this
  // rebuilds it on the current one so the slider and what is heard still agree.
  if (boost > 1) {
    setBoost(boost)
  }

  const scrim = document.createElement('div')
  scrim.id = scrimId

  const panel = document.createElement('div')
  panel.id = panelId
  applySide(panel)
  renderPanelContent(panel)
  isolateEvents(panel)

  host.append(scrim, panel)
  setEventBlocking(true)
  syncButtonVisibility()
}

// On Android the button's visibility is pure CSS, keyed off the control
// overlay's fadein class. The web player instead flags hidden controls with
// ytp-autohide on #movie_player, and it hides them on an idle timer that our own
// event isolation stops from resetting, so the button would fade out from under
// a hovering pointer. Drive it from here instead, and never hide it while it is
// hovered.
function syncButtonVisibility() {
  if (!isWebPlayer()) {
    return
  }
  const btn = document.getElementById(btnId)
  if (!btn) {
    return
  }
  const hidden =
    !btn.matches(':hover') &&
    (Boolean(document.getElementById(panelId)) || Boolean(getPlayer()?.classList.contains('ytp-autohide')))
  btn.classList.toggle(hiddenClass, hidden)
}

function renderControlsButton() {
  // Sits next to the control overlay rather than inside it: YouTube's own
  // control layers hit-test above anything appended into .player-controls-content,
  // so a button in there is visible but never receives the tap.
  const host = getFullscreenElement()
  if (!host || host.querySelector(`:scope > #${btnId}`)) {
    return
  }

  const btn = document.createElement('button')
  btn.id = btnId
  btn.type = 'button'
  btn.setAttribute('aria-label', panelStrings().controls)
  btn.innerHTML = nouPolicy.createHTML(iconTune)
  applySide(btn)
  btn.onclick = () => openPanel()
  isolateEvents(btn)
  if (isWebPlayer()) {
    btn.addEventListener('mouseenter', () => syncButtonVisibility())
    btn.addEventListener('mouseleave', () => syncButtonVisibility())
  }
  host.append(btn)
  syncButtonVisibility()
}

export function installFullscreenControls() {
  // YouTube rebuilds the control overlay during the fullscreen transition and
  // on video changes, so re-add the button whenever the player subtree changes.
  // The class attribute is watched too, for the desktop autohide flag.
  const observer = new MutationObserver(() => {
    renderControlsButton()
    syncButtonVisibility()
    // YouTube swaps the <video> on some navigations and on resolution changes;
    // the scale was written to the old element, so it has to follow the new one.
    if (fillOn() && fillTarget !== getVideoElement()) {
      applyFill()
    }
  })

  const onFullscreenChange = () => {
    const host = getFullscreenElement()
    if (host) {
      renderControlsButton()
      applySavedBrightness()
      // The rotation that follows changes the box the video has to fill, so the
      // scale is measured again rather than carried over.
      applyFill()
      // Only the web player needs the autohide class; on Android the CSS handles it,
      // and passing attributeFilter alongside attributes:false is a TypeError.
      observer.observe(host, {
        childList: true,
        subtree: true,
        ...(isWebPlayer() ? { attributes: true, attributeFilter: ['class'] } : {}),
      })
    } else {
      observer.disconnect()
      closePanel()
      unlockScreen()
      // The video element outlives the fullscreen session; leaving the crop on
      // it would follow the user back into the watch page.
      clearFill()
      // The brightness override belongs to the fullscreen player, not to
      // browsing, so hand control back to Android on the way out.
      resetBrightness()
    }
  }

  document.addEventListener('fullscreenchange', onFullscreenChange)
  document.addEventListener('webkitfullscreenchange', onFullscreenChange)
  window.addEventListener('resize', () => {
    if (fillOn()) {
      applyFill()
    }
  })
}
