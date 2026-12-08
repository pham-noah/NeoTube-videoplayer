package expo.modules.noutubeview

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.ServiceConnection
import android.content.pm.ActivityInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock
import android.media.AudioManager
import android.provider.Settings
import android.util.AttributeSet
import android.util.Log
import android.view.Menu
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.OrientationEventListener
import android.view.View
import android.view.ViewGroup
import android.view.Window
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JsResult
import android.webkit.PermissionRequest
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.core.app.MultiWindowModeChangedInfo
import androidx.core.app.OnMultiWindowModeChangedProvider
import androidx.core.util.Consumer
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.UserAgentMetadata
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewFeature
import androidx.window.layout.WindowInfoTracker
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.ByteArrayInputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

// Tracking rather than advertising, so these stay blocked either way.
val BLOCK_HOSTS = arrayOf(
  "www.googletagmanager.com"
)

// Only blocked while ad blocking is on; with it off the ads YouTube serves are
// left alone (see NouAdBlock).
val AD_BLOCK_HOSTS = arrayOf(
  "googleads.g.doubleclick.net"
)

val VIEW_HOSTS = arrayOf(
  "youtube.com",
  "youtu.be"
)

// How the page reports a fullscreen entry, see FULLSCREEN_MODE_JS.
internal const val FULLSCREEN_PORTRAIT_VIDEO = 0
internal const val FULLSCREEN_LANDSCAPE_EXPLICIT = 1
internal const val FULLSCREEN_LANDSCAPE_GESTURE = 2

// How long a tap's reported mode stays usable. The page reports it on the click
// itself (setFullscreenIntent); anything older belongs to a navigation or to a
// request that never entered fullscreen.
internal const val FULLSCREEN_INTENT_TTL_MS = 2000L

// The mode a reported tap still means, or null when the report is too old or
// says nothing this side acts on. Kept pure so the window is testable without a
// WebView (see FullscreenIntentTest).
internal fun resolveFullscreenIntent(mode: Int?, reportedAt: Long, now: Long): Int? {
  if (mode != FULLSCREEN_PORTRAIT_VIDEO && mode != FULLSCREEN_LANDSCAPE_EXPLICIT) return null
  if (now - reportedAt > FULLSCREEN_INTENT_TTL_MS) return null
  return mode
}

// Only an explicit fullscreen request rotates the device. Portrait videos keep
// the user orientation because forcing them back to portrait on rotation fights
// the web player's orientation-driven fullscreen handling and makes it enter and
// exit fullscreen repeatedly; YouTube's own gestures keep it because the user
// never asked to leave portrait. Half-open folds and multi-window mode also
// keep it: a landscape request can letterbox the app inside a portrait display.
//
// Note this deliberately does NOT fall back to baseOrientation(): that now
// carries the hard portrait lock, and using it here would force portrait during
// a gesture fullscreen -- the repeated enter/exit the paragraph above is about.
// The lock governs the app outside fullscreen; fullscreen keeps the user
// orientation.
internal fun fullscreenOrientationFor(mode: Int, preserveOrientation: Boolean = false): Int =
  if (mode == FULLSCREEN_LANDSCAPE_EXPLICIT && !preserveOrientation) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
  else ActivityInfo.SCREEN_ORIENTATION_USER

// The orientation the app sits in whenever it is not in an explicit landscape
// fullscreen: always portrait. Landscape only ever comes from an explicit
// fullscreen request (see fullscreenOrientationFor above).
internal fun baseOrientation(): Int =
  if (nouController.portraitLocked) ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
  else ActivityInfo.SCREEN_ORIENTATION_USER

// window.NouTubeFsIntent is stamped by the content script when the user taps the
// player's fullscreen button; it is consumed here so it never leaks into the
// next entry. YouTube Music has no gesture that enters fullscreen, so every
// entry there is explicit.
private val FULLSCREEN_MODE_JS =
  "(() => {" +
    "const video = document.querySelector('#movie_player video') || document.querySelector('video');" +
    "if (video && video.videoHeight > video.videoWidth) return $FULLSCREEN_PORTRAIT_VIDEO;" +
    "const intent = window.NouTubeFsIntent;" +
    "window.NouTubeFsIntent = 0;" +
    "if (location.host === 'music.youtube.com') return $FULLSCREEN_LANDSCAPE_EXPLICIT;" +
    "const explicit = typeof intent === 'number' && Date.now() - intent < 2000;" +
    "return explicit ? $FULLSCREEN_LANDSCAPE_EXPLICIT : $FULLSCREEN_LANDSCAPE_GESTURE;" +
  "})()"

// In fullscreen the WebView drives the page from a view of its own, which
// NouWebView's faked window visibility does not cover: leaving the app from
// the fullscreen player hid the page, and the video paused and could not be
// resumed from the media notification (#377). Holding that view in here keeps
// the page visible the same way.
private class FullscreenContainer(context: Context) : FrameLayout(context) {
  override fun dispatchWindowVisibilityChanged(visibility: Int) {
    super.dispatchWindowVisibilityChanged(VISIBLE)
  }
}

class NouWebView @JvmOverloads constructor(context: Context, attrs: AttributeSet? = null, defStyleAttr: Int = 0) :
  WebView(context, attrs, defStyleAttr) {

  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(VISIBLE)
  }

  // Leaving fullscreen hands the page back to this view, and the WebView reads
  // the real window visibility while doing so: a fullscreen exit in the
  // background would hide the page after all.
  fun keepPageVisible() {
    onWindowVisibilityChanged(windowVisibility)
  }

  private var pinnedWidth = 0
  private var pinnedHeight = 0

  // The rotation is the app's, but the reflow it causes would be the page's: a
  // watch page re-lays itself out for a new viewport in a few hundred
  // milliseconds, twice per fullscreen cycle. Pinned, the WebView keeps the
  // size it had when the player went fullscreen, so neither edge resizes it and
  // the page comes back exactly as it was left.
  fun pinSize(width: Int = measuredWidth, height: Int = measuredHeight) {
    if (width <= 0 || height <= 0 || pinnedWidth == width && pinnedHeight == height) {
      return
    }
    pinnedWidth = width
    pinnedHeight = height
    requestLayout()
  }

  fun clearPinnedSize() {
    if (pinnedWidth == 0 && pinnedHeight == 0) {
      return
    }
    pinnedWidth = 0
    pinnedHeight = 0
    requestLayout()
  }

  /**
   * A slot that is neither on screen nor playing does not need to hold its
   * renderer at important priority with the waiver off (see init below). That
   * combination is what keeps a warm YouTube Music page -- thousands of nodes --
   * resident and scheduled while the user is somewhere else.
   */
  fun setBackgroundPriority(backgrounded: Boolean) {
    if (android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) {
      return
    }
    // BOUND plus the waiver is the lowest the API offers: the renderer is
    // scheduled last and may be reclaimed outright while nobody is looking.
    setRendererPriorityPolicy(
      if (backgrounded) RENDERER_PRIORITY_BOUND else RENDERER_PRIORITY_IMPORTANT,
      backgrounded,
    )
  }

  override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
    if (pinnedWidth > 0 && pinnedHeight > 0) {
      setMeasuredDimension(pinnedWidth, pinnedHeight)
      return
    }
    super.onMeasure(widthMeasureSpec, heightMeasureSpec)
  }

  init {
    settings.run {
      javaScriptEnabled = true
      domStorageEnabled = true
      mediaPlaybackRequiresUserGesture = false
      supportZoom()
      builtInZoomControls = true
      displayZoomControls = false
    }
    CookieManager.getInstance().setAcceptCookie(true)

    // The default policy waives the renderer priority when the WebView is not
    // visible, leaving the renderer at cached importance in the background
    // where the system may kill it for using CPU while playing audio (#309).
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
      setRendererPriorityPolicy(RENDERER_PRIORITY_IMPORTANT, false)
    }

    // https://stackoverflow.com/a/64564676
    setFocusable(true)
    setFocusableInTouchMode(true)
  }

  // The WebView's own client hints, before setUserAgent rewrote them.
  private var defaultUserAgentMetadata: UserAgentMetadata? = null

  // The user agent string passes for Chrome, but the client hints (Sec-CH-UA and
  // navigator.userAgentData) would still announce "Android WebView" at the
  // WebView's own version and give it away. Report the Chrome the string names,
  // at its version, with the platform and form factor it claims. Any other
  // string -- a custom one that is not Chrome -- gets the WebView's own hints
  // back rather than a Chrome identity it does not claim.
  fun setUserAgent(ua: String) {
    settings.setUserAgentString(ua)
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.USER_AGENT_METADATA)) {
      return
    }
    val default = defaultUserAgentMetadata
      ?: WebSettingsCompat.getUserAgentMetadata(settings).also { defaultUserAgentMetadata = it }
    val chromeVersion = Regex("""Chrome/(\d+)""").find(ua)?.groupValues?.get(1)
    if (chromeVersion == null || Regex("""Edg/|OPR/|SamsungBrowser/""").containsMatchIn(ua)) {
      WebSettingsCompat.setUserAgentMetadata(settings, default)
      return
    }
    val fullVersion = "$chromeVersion.0.0.0"
    val brands = default.brandVersionList.map { brand ->
      val builder = UserAgentMetadata.BrandVersion.Builder(brand)
      when (brand.brand) {
        "Android WebView" -> builder.setBrand("Google Chrome").setMajorVersion(chromeVersion).setFullVersion(fullVersion)
        "Chromium" -> builder.setMajorVersion(chromeVersion).setFullVersion(fullVersion)
        else -> {}
      }
      builder.build()
    }
    val builder = UserAgentMetadata.Builder(default)
      .setBrandVersionList(brands)
      .setFullVersion(fullVersion)
      .setMobile(ua.contains(" Mobile "))
    if (!ua.contains("Android")) {
      // The desktop site asks as Chrome on Linux: no Android version or model.
      builder.setPlatform(if (ua.contains("Macintosh")) "macOS" else if (ua.contains("Windows")) "Windows" else "Linux")
        .setPlatformVersion("")
        .setModel("")
    }
    WebSettingsCompat.setUserAgentMetadata(settings, builder.build())
  }

  suspend fun eval(script: String): String? = suspendCancellableCoroutine { cont ->
    evaluateJavascript(script) { result ->
      if (result == "null") {
        cont.resume(null, null)
      } else {
        cont.resume(result.removeSurrounding("\""), null)
      }
    }
  }
}

class NouOrientationListener(context: Context, private val view: NouTubeView) : OrientationEventListener(context) {
  override fun onOrientationChanged(orientation: Int) {
    view.onOrientationChanged(orientation)
  }
}

class NouTubeView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onLoad by EventDispatcher()
  internal val onMessage by EventDispatcher()

  private var scriptOnStart = ""
  private var userScriptsOnStart: List<String> = emptyList()
  // Belongs to the one load it was handed with (see loadUrl), run ahead of
  // scriptOnStart. React props reach this view on their own schedule, so a
  // load that needs the page set up a certain way cannot rely on them. Kept
  // for that url until it finishes cleanly, so the automatic retries of a
  // failed load (see onReceivedError) start the same way.
  private var loadScript = ""
  private var loadScriptUrl: String? = null

  private fun clearLoadScript() {
    loadScript = ""
    loadScriptUrl = null
  }

  // addJavascriptInterface hands NouTubeI to every frame, ad iframes included,
  // and gives no way to tell them apart. This token is only ever evaluated into
  // the main frame (see onPageStarted), so cross-origin frames cannot read it
  // and the device-level setters below stay out of their reach.
  private val bridgeToken = UUID.randomUUID().toString()

  internal fun isBridgeTokenValid(token: String?) = token == bridgeToken

  private val pendingEvals = ConcurrentHashMap<String, CancellableContinuation<String?>>()

  // Called back from the page (NouJsInterface.resolveEval) once an awaited expression settles.
  internal fun resolveEval(id: String, value: String?, error: String?) {
    val cont = pendingEvals.remove(id) ?: return
    if (error != null) {
      cont.resumeWithException(Exception(error))
    } else {
      cont.resume(value, null)
    }
  }

  // evaluateJavascript hands back the JSON of whatever the expression evaluated to at once, and
  // a promise serializes to {} — so an async expression gets a callback of its own instead and
  // the coroutine waits for the page to call back through the bridge. `script` has to be an
  // expression; the result is JSON, matching NouWebView.eval.
  suspend fun evalAwait(script: String): String? {
    val id = UUID.randomUUID().toString()
    val result = withTimeoutOrNull(EVAL_TIMEOUT_MS) {
      suspendCancellableCoroutine { cont: CancellableContinuation<String?> ->
        pendingEvals[id] = cont
        cont.invokeOnCancellation { pendingEvals.remove(id) }
        // The token travels in the evaluated script, which only ever reaches the main frame, so
        // a cross-origin frame cannot answer a pending eval of ours.
        val wrapped = """
          (function () {
            var settle = function (value, error) {
              window.NouTubeI.resolveEval(
                "$bridgeToken",
                "$id",
                value === undefined || value === null ? null : JSON.stringify(value),
                error
              )
            }
            try {
              Promise.resolve((function () { return ($script) })()).then(
                function (value) { settle(value, null) },
                function (error) { settle(null, String((error && error.message) || error)) }
              )
            } catch (error) {
              settle(null, String((error && error.message) || error))
            }
          })()
        """.trimIndent()
        webView.post { webView.evaluateJavascript(wrapped, null) }
      }
    }
    return result?.removeSurrounding("\"")
  }
  private var isWindowInBackground = false
  private var pageUrl = ""
  private val retryHandler = Handler(Looper.getMainLooper())
  private val windowTrackingHandler = Handler(Looper.getMainLooper())
  private var windowTrackingRetryDelay = 100L
  private var loadRetryCount = 0
  private var loadRetryUrl: String? = null
  private var hasLoadError = false
  private var loadErrorShown = false
  private var customView: View? = null
  // The mode the tap asked for, reported before the page enters fullscreen (see
  // setFullscreenIntent). Taken by onShowCustomView.
  private var pendingFullscreenMode: Int? = null
  private var pendingFullscreenAt = 0L
  // The black cover and the guard that undo a pre-rotation which never turned
  // into a fullscreen (see beginFullscreenPreRotate).
  private var preRotateCover: View? = null
  private var preRotateGuard: Runnable? = null
  // The exit leg's mirror of the pair above (see beginFullscreenExitPreRotate):
  // nothing to cover, but the same need to hand the window back if the exit the
  // tap asked for never happened.
  private var exitPreRotateGuard: Runnable? = null
  // Leaving fullscreen waits for the window to be portrait again before it
  // uncovers the page (see onHideCustomView). A second fullscreen inside that
  // window has to finish the first one first, or two containers stack.
  private var pendingFullscreenExit: (() -> Unit)? = null
  private val fullscreenOrientation = FullscreenOrientationState { orientation ->
    currentActivity?.let { applyFullscreenOrientation(it, orientation) }
  }
  private var windowLayoutJob: Job? = null
  private var trackedActivity: Activity? = null
  private val multiWindowListener = Consumer<MultiWindowModeChangedInfo> { info ->
    fullscreenOrientation.onMultiWindowModeChanged(info.isInMultiWindowMode)
  }
  private val windowTrackingRetry = Runnable { startWindowTracking() }
  private var pullToRefreshEnabled = true
  private var cutoutLeft = 0
  private var cutoutRight = 0
  private lateinit var orientationListener: NouOrientationListener
  private val swipeRefreshLayout = SwipeRefreshLayout(context).apply {
    layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
    isEnabled = true
    setOnRefreshListener {
      webView.reload()
    }
  }

  // Scroll deltas are summed across the frame and sent once, when it is drawn.
  // Touch delivery can hand a view several move events per frame during a fling;
  // each one used to cost its own JSON.stringify and bridge message, and the
  // header only ever needs to answer the frame. dy is a delta, so summing is
  // exact; y is a position, so the latest one wins.
  private var scrollDy = 0f
  private var scrollY = 0
  private var scrollFramePosted = false
  private val emitScroll =
    Runnable {
      scrollFramePosted = false
      val dy = scrollDy
      scrollDy = 0f
      if (NouScroll.enabled) {
        emit("scroll", mapOf("dy" to dy, "y" to scrollY))
      }
    }

  private val gestureListener =
    object : GestureDetector.SimpleOnGestureListener() {
      override fun onScroll(e1: MotionEvent?, e2: MotionEvent, distanceX: Float, distanceY: Float): Boolean {
        // Off unless a header that reacts to scrolling is on -- see NouScroll. A
        // scroll frame here costs a JSON.stringify plus a bridge message, and the
        // JS handler returns immediately when nothing consumes it.
        if (!NouScroll.enabled) {
          return false
        }
        var dy = distanceY
        if (e1 != null) {
          dy = (e2.y - e1.y) / context.resources.displayMetrics.density
        }
        scrollDy += dy
        scrollY = webView.scrollY
        if (!scrollFramePosted) {
          scrollFramePosted = true
          postOnAnimation(emitScroll)
        }
        return false
      }
    }

  private val gestureDetector = GestureDetector(context, gestureListener)

  private var service: NouService? = null
  private var serviceConnection: ServiceConnection? = null

  companion object {

    // A flaky mobile connection resets the odd request; the stock WebView error page
    // strands the user there, so retry the main frame a few times before giving up (#339).
    private val LOAD_RETRY_DELAYS_MS = longArrayOf(1_000L, 2_000L, 4_000L)

    private val RETRYABLE_LOAD_ERRORS = setOf(
      WebViewClient.ERROR_CONNECT,
      WebViewClient.ERROR_HOST_LOOKUP,
      WebViewClient.ERROR_IO,
      WebViewClient.ERROR_TIMEOUT,
      // ERR_CONNECTION_RESET and friends do not map to a code of their own on
      // every WebView version, so a transient reset can land here too.
      WebViewClient.ERROR_UNKNOWN,
    )

    // A page that never settles its promise would otherwise keep the continuation — and the
    // caller — waiting forever.
    private const val EVAL_TIMEOUT_MS = 15_000L

    // Fullscreen timing is invisible from the outside and was guessed at twice; each edge
    // reports what it cost so a slow transition can be read off logcat instead.
    private const val TAG = "NouTubeView"
    // A fullscreen opens within a frame or two of the tap; anything later than
    // this is a tap that never became one (see beginFullscreenPreRotate).
    private const val PRE_ROTATE_GUARD_MS = 700L
    // The exit is the slower leg: the page has a teardown of its own to run
    // before it hands the container back, so this cap has to outlast that, or it
    // fires mid-exit and puts the landscape lock back on a window that is on its
    // way to portrait (see beginFullscreenExitPreRotate).
    private const val EXIT_PRE_ROTATE_GUARD_MS = 1500L

    // The service is a singleton and the view has no destroy hook, so the
    // live binding is tracked per process: a remount replaces it instead of
    // stacking one more connection onto the service. It is bound through the
    // application context, so unbinding still works after the activity that
    // set it up has been recreated.
    private var activeServiceConnection: ServiceConnection? = null

    // requestPermissions is fire-and-forget from a view (there is no result
    // callback to observe here), so ask at most once per process: a remount
    // must not re-raise the system dialog after the user denied it.

    // Which view the media notification and the system media controls follow.
    // The split watch view keeps two views alive and JS says which of them
    // holds the video (claimMediaSession); without this the later of the two
    // service bindings would take it simply by connecting last, and the
    // notification would end up driving a WebView with nothing in it.
    private var mediaSessionOwner: NouTubeView? = null

    // Point the service's media session at whichever view owns it. Runs both
    // when the owner changes and when a binding lands, because either can come
    // first: JS claims on mount, usually before the asynchronous bind, while
    // the binding itself belongs to whichever view was constructed last. Doing
    // it in one place is what stops the two from deadlocking each other -- a
    // claim that arrives first used to leave the session unbuilt for good.
    private fun syncMediaSession() {
      val owner = mediaSessionOwner ?: return
      val service = owner.service ?: nouController.service ?: return
      val activity = owner.currentActivity ?: return
      owner.service = service
      nouController.service = service
      service.initialize(owner.webView, activity)
    }
  }

  internal val currentActivity: Activity?
    get() = appContext.activityProvider?.currentActivity

  fun setTextZoom(zoom: Int) {
    webView.settings.textZoom = zoom
  }

  internal val webView: NouWebView =
    NouWebView(context).apply {
      layoutParams = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
      setOnTouchListener { _, event ->
        gestureDetector.onTouchEvent(event)
        false
      }
      webViewClient =        object : WebViewClient() {
          override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
            if (pageUrl != url) {
              pageUrl = url
              updateSwipeRefreshEnabled()
              onLoad(
                mapOf(
                  "url" to pageUrl
                )
              )
            }
          }

          override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            // A navigation of its own supersedes any retry we still have queued.
            retryHandler.removeCallbacksAndMessages(null)
            hasLoadError = false
            // The retry budget belongs to the url that failed: a load of anything
            // else starts over, while our own retry of that url keeps counting.
            if (url != loadRetryUrl) {
              loadRetryCount = 0
              loadRetryUrl = null
            }
            // A load script is only for the url it was handed with: anything
            // else -- a redirect, a page of the site's own -- is not its load.
            if (url != loadScriptUrl) {
              clearLoadScript()
            }
            // NouTubeBackground must survive navigations (the queue advances in
            // the background), so seed every new document with the current value.
            // The fullscreen flag goes with it: a page that reloads while the
            // player is fullscreen is still in that session.
            evaluateJavascript(
              "window.NouTubeToken = '$bridgeToken';window.NouTubeBackground = $isWindowInBackground;window.NouTubeFullscreenActive = ${customView != null};$loadScript$scriptOnStart",
              null
            )
            // Each user script is its own compilation unit: a syntax error in
            // one must not take the others, or the content bundle, down with it.
            userScriptsOnStart.forEach { evaluateJavascript(it, null) }
          }

          override fun onPageFinished(view: WebView, url: String) {
            swipeRefreshLayout.isRefreshing = false
            if (!hasLoadError) {
              clearLoadScript()
              loadRetryCount = 0
              loadRetryUrl = null
              if (loadErrorShown) {
                loadErrorShown = false
                emit("load-error-cleared", mapOf<String, Any>())
              }
            }
            // insets are usually dispatched once, long before this document exists
            applyCutoutInsets()
          }

          // Without this the WebView swaps in its own "Webpage not available" page, which
          // has no way back — and pull to refresh is off on /watch and /shorts (#339).
          override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (!request.isForMainFrame) {
              return
            }
            hasLoadError = true
            val url = request.url.toString()
            // loadUrl can only re-issue a GET: replaying a form post as a bodyless GET
            // would hit a login or subscribe endpoint with the wrong request entirely.
            val isSafeMethod = request.method.equals("GET", ignoreCase = true)
            if (isSafeMethod && error.errorCode in RETRYABLE_LOAD_ERRORS && loadRetryCount < LOAD_RETRY_DELAYS_MS.size) {
              val delay = LOAD_RETRY_DELAYS_MS[loadRetryCount]
              loadRetryCount++
              loadRetryUrl = url
              retryHandler.postDelayed({ webView.loadUrl(url) }, delay)
              return
            }
            loadRetryCount = 0
            loadRetryUrl = null
            loadErrorShown = true
            emit(
              "load-error",
              mapOf(
                "url" to url,
                "code" to error.errorCode,
                "description" to error.description?.toString().orEmpty(),
                // The retry button may only re-request this url when it was a GET.
                "canReload" to isSafeMethod,
              ),
            )
          }

          override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val host = request.url.host
            if (host in BLOCK_HOSTS || (NouAdBlock.enabled && host in AD_BLOCK_HOSTS)) {
              return WebResourceResponse("text/plain", "utf-8", ByteArrayInputStream(ByteArray(0)))
            }
            return null
          }

          override fun shouldOverrideUrlLoading(view: WebView, url: String): Boolean {
            val uri = Uri.parse(url)
            if (uri.scheme == "vnd.youtube.music") {
              emit("yt-music-desktop", mapOf<String, Any>())
              return true
            }
            if (uri.host in VIEW_HOSTS ||
              (uri.host?.startsWith("accounts.google.") == true) ||
              (uri.host?.startsWith("gds.google.") == true) ||
              (uri.host?.endsWith(".youtube.com") == true)
            ) {
              return false
            } else {
              try {
                view.getContext().startActivity(
                  Intent(Intent.ACTION_VIEW, uri)
                )
              } catch (e: ActivityNotFoundException) {
                Toast.makeText(
                  view.getContext(),
                  "No app found to open this link",
                  Toast.LENGTH_SHORT
                ).show()
              }
              return true
            }
          }
        }

      webChromeClient = object : WebChromeClient() {
        override fun getDefaultVideoPoster(): Bitmap {
          return Bitmap.createBitmap(intArrayOf(Color.BLACK), 1, 1, Bitmap.Config.ARGB_8888)
        }

        override fun onPermissionRequest(request: PermissionRequest) {
          val activity = currentActivity
          if (activity == null) {
            request.deny()
            return
          }

          val resources = request.resources
          val permissionsToRequest = mutableListOf<String>()

          if (resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
            permissionsToRequest.add(android.Manifest.permission.RECORD_AUDIO)
          }
          if (resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) {
            permissionsToRequest.add(android.Manifest.permission.CAMERA)
          }

          if (permissionsToRequest.isEmpty()) {
            request.grant(resources)
            return
          }

          activity.requestPermissions(permissionsToRequest.toTypedArray(), 101)
          request.grant(resources)
        }

        override fun onJsBeforeUnload(view: WebView, url: String, message: String, result: JsResult): Boolean {
          result.confirm()
          return true
        }

        override fun onShowCustomView(view: View, cllback: CustomViewCallback) {
          pendingFullscreenExit?.invoke()
          customView = view
          view.setKeepScreenOn(true)
          val activity = currentActivity
          if (activity == null) {
            return
          }
          val window = activity.window
          // Pinned first: the rotation below must not resize the page, or it
          // lays out a watch page at the landscape size and again at the
          // portrait one when the session ends.
          webView.pinSize()
          val tapAt = pendingFullscreenAt
          val tapMode = takeFullscreenIntent()
          if (tapMode != null) {
            Log.d(
              TAG,
              "fullscreen: page pinned at ${webView.measuredWidth}x${webView.measuredHeight}, " +
                "player shown ${SystemClock.uptimeMillis() - tapAt}ms after the tap",
            )
            nouController.fullscreenActive = true
            fullscreenOrientation.onMultiWindowModeChanged(activity.isInMultiWindowMode)
            fullscreenOrientation.enter(tapMode)
          }
          val container = FullscreenContainer(activity)
          container.addView(
            view,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
          )
          (window.decorView as FrameLayout).addView(
            container,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
          )
          finishPreRotate()
          publishFullscreenActive(true)
          webView.evaluateJavascript(FULLSCREEN_MODE_JS) { result ->
            if (customView !== view) {
              return@evaluateJavascript
            }
            startWindowTracking()
            nouController.fullscreenActive = true
            fullscreenOrientation.onMultiWindowModeChanged(activity.isInMultiWindowMode)
            val mode = result?.toIntOrNull() ?: FULLSCREEN_LANDSCAPE_GESTURE
            // The eval runs later than the tap and can only be staler than it:
            // never demote an explicit tap back to a gesture.
            if (!(tapMode == FULLSCREEN_LANDSCAPE_EXPLICIT && mode == FULLSCREEN_LANDSCAPE_GESTURE)) {
              fullscreenOrientation.enter(mode)
            }
          }

          // https://stackoverflow.com/a/64828067
          val controller = WindowCompat.getInsetsController(window, window.decorView)
          controller.hide(WindowInsetsCompat.Type.systemBars())
          controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE

        }

        override fun onHideCustomView() {
          val hideAt = SystemClock.uptimeMillis()
          finishPreRotate()
          val activity = currentActivity
          // Rotate back while the player still covers the window: the page
          // relayouts behind the video's last frame, instead of after the
          // container is gone and a portrait page is already on screen.
          activity?.requestedOrientation = nouOrientationPolicy.orientationFor(baseOrientation())
          fullscreenOrientation.exit()
          nouController.fullscreenActive = false
          nouOrientationPolicy.exitFullscreen(this@NouTubeView)
          if (::orientationListener.isInitialized) orientationListener.disable()
          pendingFullscreenMode = null
          val fullscreenView = customView
          fullscreenView?.setKeepScreenOn(false)
          customView = null
          publishFullscreenActive(false)
          val container = fullscreenView?.parent as? ViewGroup
          if (activity == null || container == null) {
            webView.clearPinnedSize()
            this@apply.keepPageVisible()
            return
          }
          val window = activity.window
          val finish = {
            pendingFullscreenExit = null
            (container.parent as? ViewGroup)?.removeView(container)
            // The viewport the page is handed back is the one it was pinned at
            // (see pinSize), so leaving fullscreen costs it no layout at all.
            webView.clearPinnedSize()
            this@apply.keepPageVisible()
            // The brightness override belongs to the fullscreen player only.
            window.attributes = window.attributes.apply {
              screenBrightness = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
            }
            val controller = WindowCompat.getInsetsController(window, window.decorView)
            controller.show(WindowInsetsCompat.Type.systemBars())
            controller.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_DEFAULT
            // removing the fullscreen view clears InputMethodManager's served view;
            // requestFocus alone is a no-op (the WebView never lost view focus), so
            // force a focus transition or the keyboard never shows again
            this@apply.clearFocus()
            this@apply.requestFocus()
            Log.d(
              TAG,
              "fullscreen: page unpinned ${SystemClock.uptimeMillis() - hideAt}ms after leaving, " +
                "window ${window.decorView.width}x${window.decorView.height}",
            )
          }
          val decorView = window.decorView
          // The page is still the size it had before fullscreen, so revealing it
          // mid-rotation puts a portrait page inside a landscape window and the
          // user sees the strip it is not using. The player's last frame holds
          // the window until the turn is over.
          if (decorView.width <= decorView.height) {
            finish()
            return
          }
          var finished = false
          val onTurned = object : Runnable {
            override fun run() {
              if (finished) {
                return
              }
              finished = true
              finish()
            }
          }
          // Another fullscreen arriving during the hold finishes this one first
          // (onShowCustomView calls it), so the container cannot be left behind.
          pendingFullscreenExit = { onTurned.run() }
          val portraitListener = object : View.OnLayoutChangeListener {
            override fun onLayoutChange(
              v: View,
              left: Int,
              top: Int,
              right: Int,
              bottom: Int,
              oldLeft: Int,
              oldTop: Int,
              oldRight: Int,
              oldBottom: Int,
            ) {
              if (right > left && bottom > top && right - left <= bottom - top) {
                decorView.removeOnLayoutChangeListener(this)
                onTurned.run()
              }
            }
          }
          decorView.addOnLayoutChangeListener(portraitListener)
          // A window that cannot turn -- half-opened on a fold, or in
          // multi-window -- never reports portrait: the frame must not stay up
          // forever.
          decorView.postDelayed({
            decorView.removeOnLayoutChangeListener(portraitListener)
            if (!finished) {
              Log.d(TAG, "fullscreen: exit hold hit the 800ms cap, window never reported portrait")
            }
            onTurned.run()
          }, 800L)
        }
      }
    }

  init {
    swipeRefreshLayout.addView(webView)
    addView(swipeRefreshLayout)

    initService()

    // No registerForContextMenu: a long press on a row is answered by the app's
    // own sheet (content/video-context.ts), and the system menu that came up
    // under it offered the same actions a second time, in the system's colors
    // and with no haptic or dismissal of its own.

    webView.addJavascriptInterface(NouJsInterface(context, this), "NouTubeI")

    // some websites have `padding-bottom: env(safe-area-inset-bottom)`, this set it to 0
    ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
      val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
      val density = resources.displayMetrics.density
      val left = (cutout.left / density).toInt()
      val right = (cutout.right / density).toInt()
      if (left != cutoutLeft || right != cutoutRight) {
        cutoutLeft = left
        cutoutRight = right
        applyCutoutInsets()
      }
      WindowInsetsCompat.CONSUMED
    }
  }

  // NouWebView fakes its own window visibility so the page never pauses, which
  // also blinds the page to being backgrounded. This container sees the real
  // value; hand it to the page so the background playback guard only fights
  // YouTube's background pauses, never a user's own pause (see
  // content/background-guard.ts).
  override fun onWindowVisibilityChanged(visibility: Int) {
    super.onWindowVisibilityChanged(visibility)
    // The dispatched value is not the window state alone: ViewGroup also feeds
    // this from dispatchAttachedToWindow with combineVisibility(window,
    // ancestor visibility), so attaching under a GONE ancestor (an inactive
    // react-native-screens screen) would look exactly like backgrounding, and
    // the guard would then resume playback the user paused on purpose.
    // windowVisibility is the raw window state.
    val inBackground = windowVisibility != View.VISIBLE
    if (inBackground == isWindowInBackground) {
      return
    }
    isWindowInBackground = inBackground
    webView.evaluateJavascript("window.NouTubeBackground = $isWindowInBackground", null)
    if (!inBackground) {
      NouPictureInPicture.onWindowVisible()
    }
  }

  // Consuming the insets above also zeroes env(safe-area-inset-*) in the page,
  // but fullscreen overlays still have to dodge the display cutout: fullscreen
  // draws under it (targetSdk 35+ defaults to LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS)
  // and in landscape the camera lands on a side edge, right where the lock
  // button sits. Publish it as a CSS variable instead.
  private fun applyCutoutInsets() {
    webView.evaluateJavascript(
      "document.documentElement && (" +
        "document.documentElement.style.setProperty('--_nou_cutout_left', '${cutoutLeft}px')," +
        "document.documentElement.style.setProperty('--_nou_cutout_right', '${cutoutRight}px'))",
      null
    )
  }

  fun setPullToRefreshEnabled(enabled: Boolean) {
    pullToRefreshEnabled = enabled
    updateSwipeRefreshEnabled()
  }

  /**
   * Hands the slot's renderer policy over to NouWebView.setBackgroundPriority --
   * see there for why a slot nobody is looking at may be reclaimed.
   */
  fun setBackgrounded(value: Boolean) {
    webView.setBackgroundPriority(value)
  }

  private fun updateSwipeRefreshEnabled() {
    // accidental pulls are too easy while scrubbing the player on /watch and /shorts
    val path = Uri.parse(pageUrl).path ?: ""
    val enabled = pullToRefreshEnabled && !path.startsWith("/watch") && !path.startsWith("/shorts")
    swipeRefreshLayout.isEnabled = enabled
    if (!enabled) {
      swipeRefreshLayout.isRefreshing = false
    }
  }

  fun initService() {
    val activity = currentActivity
    if (activity == null) {
      return
    }

    // A remount runs this again; drop the previous binding instead of stacking
    // one more onto the service.
    val bindContext = activity.applicationContext
    activeServiceConnection?.let { previous ->
      activeServiceConnection = null
      try {
        bindContext.unbindService(previous)
      } catch (e: IllegalArgumentException) {
        // Not bound anymore.
      }
    }

    val connection = object : ServiceConnection {
      override fun onServiceConnected(name: ComponentName, binder: IBinder) {
        val nouBinder = binder as NouService.NouBinder
        service = nouBinder.getService()
        nouController.service = service
        // Binding is asynchronous, so this can land after JS has already handed
        // the media session to the other view. Take ownership only when nobody
        // else holds it, but hand the session over either way: a newer view's
        // initService drops the previous view's connection, so the view holding
        // the live binding is regularly not the owner, and bailing out here left
        // the session unbuilt for the whole process -- no media notification at
        // all whenever the split view was on.
        if (mediaSessionOwner == null) {
          mediaSessionOwner = this@NouTubeView
        }
        syncMediaSession()
        nouController.applyPendingSleepTimer()
      }

      override fun onServiceDisconnected(name: ComponentName) {
      }
    }
    val intent = Intent(activity, NouService::class.java)
    // Start the service in addition to binding it. A bound-only service loses
    // its foreground state more easily; a started one keeps it until exit(),
    // and if the system stops the service anyway, the binding recreates it and
    // ensureForeground re-promotes it on the next playing progress tick.
    try {
      activity.startService(intent)
    } catch (e: Exception) {
      // Background start restrictions: binding below still works.
    }
    bindContext.bindService(intent, connection, Context.BIND_AUTO_CREATE)
    serviceConnection = connection
    activeServiceConnection = connection

    orientationListener = NouOrientationListener(activity, this)
  }

  // Any load clears what an earlier one was handed, whether or not it got as far
  // as starting.
  fun loadUrl(url: String, startScript: String?) {
    loadScript = startScript.orEmpty()
    loadScriptUrl = if (startScript.isNullOrEmpty()) null else url
    webView.loadUrl(url)
  }

  fun setScriptOnStart(script: String) {
    scriptOnStart = script
  }

  fun setUserScriptsOnStart(scripts: List<String>) {
    userScriptsOnStart = scripts
  }

  fun clearData() {
    val cookieManager = CookieManager.getInstance()
    if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.LOLLIPOP) {
      cookieManager.removeAllCookies(null)
    } else {
      cookieManager.removeAllCookie()
    }
    cookieManager.flush()

    webView.clearCache(true)
    webView.clearHistory()
    webView.clearFormData()
    webView.reload()
  }

  fun emit(type: String, data: Any) {
    val payload = mapOf("type" to type, "data" to data)
    onMessage(mapOf("payload" to payload))
  }

  fun notify(title: String, author: String, seconds: Long, thumbnail: String) {
    service?.notify(title, author, seconds, thumbnail)
  }

  fun notifyProgress(playing: Boolean, pos: Long) {
    service?.notifyProgress(playing, pos)
    currentActivity?.runOnUiThread {
      webView.keepScreenOn = playing
      customView?.keepScreenOn = playing
    }
  }

  private val audioManager: AudioManager
    get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  // Picture-in-Picture is armed from the page: it hands over the video it is
  // playing so the activity callbacks have it ready (see NouPictureInPicture).
  fun setPictureInPictureVideo(width: Int, height: Int) {
    post { NouPictureInPicture.setVideo(this, width, height) }
  }

  private fun applyFullscreenOrientation(activity: Activity, orientation: Int) {
    nouOrientationPolicy.fullscreen(this) { fullscreenOrientation.reapply() }
    activity.requestedOrientation = nouOrientationPolicy.orientationFor(orientation)
    // initService can run before Expo has an activity. Fullscreen orientation
    // still works then; only the optional sensor listener is unavailable.
    if (!::orientationListener.isInitialized) return
    if (!nouOrientationPolicy.forceLandscape &&
      orientation == ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE &&
      Settings.System.getInt(activity.contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1
    ) {
      orientationListener.enable()
    } else {
      orientationListener.disable()
    }
  }

  private fun startWindowTracking() {
    if (!isAttachedToWindow) return
    windowTrackingHandler.removeCallbacks(windowTrackingRetry)
    val activity = currentActivity
    if (activity == null) {
      // Attaching can precede Expo publishing the activity. Back off to a
      // five-second interval and cancel the retry when detached or destroyed.
      // Page-load retries use a separate handler so navigation cannot stop this.
      windowTrackingHandler.postDelayed(windowTrackingRetry, windowTrackingRetryDelay)
      windowTrackingRetryDelay = (windowTrackingRetryDelay * 2).coerceAtMost(5000L)
      return
    }
    if (trackedActivity === activity) return
    stopWindowTracking()
    trackedActivity = activity
    nouOrientationPolicy.reapplyForced { activity.requestedOrientation = it }
    fullscreenOrientation.onMultiWindowModeChanged(activity.isInMultiWindowMode)
    (activity as? OnMultiWindowModeChangedProvider)?.addOnMultiWindowModeChangedListener(multiWindowListener)
    windowLayoutJob = CoroutineScope(Dispatchers.Main.immediate).launch {
      WindowInfoTracker.getOrCreate(activity).windowLayoutInfo(activity).collect { info ->
        fullscreenOrientation.onWindowLayoutChanged(info)
      }
    }
  }

  private fun stopWindowTracking() {
    windowTrackingHandler.removeCallbacks(windowTrackingRetry)
    windowTrackingRetryDelay = 100L
    windowLayoutJob?.cancel()
    windowLayoutJob = null
    (trackedActivity as? OnMultiWindowModeChangedProvider)?.removeOnMultiWindowModeChangedListener(multiWindowListener)
    trackedActivity = null
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    startWindowTracking()
  }

  override fun onDetachedFromWindow() {
    super.onDetachedFromWindow()
    stopWindowTracking()
    NouPictureInPicture.onViewDetached(this)
  }

  // A pause is only auto-resumable when it cannot be an audio interruption:
  // no ongoing call/ring/VoIP and no other app playing on the music stream.
  fun canAutoResume(): Boolean =
    try {
      audioManager.mode == AudioManager.MODE_NORMAL && !audioManager.isMusicActive
    } catch (e: Exception) {
      false
    }

  fun getVolumeSteps(): Int =
    try {
      audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    } catch (e: Exception) {
      0
    }

  fun getVolumeIndex(): Int =
    try {
      audioManager.getStreamVolume(AudioManager.STREAM_MUSIC)
    } catch (e: Exception) {
      0
    }

  fun setVolumeIndex(index: Int) {
    try {
      val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
      audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, index.coerceIn(0, max), 0)
    } catch (e: Exception) {
      // Do Not Disturb can reject volume changes; nothing to recover here.
    }
  }

  // The window override once set, otherwise the system brightness the window is
  // currently inheriting.
  fun getBrightness(): Float {
    val override = currentActivity?.window?.attributes?.screenBrightness ?: -1f
    if (override >= 0) {
      return override
    }
    return try {
      Settings.System.getInt(context.contentResolver, Settings.System.SCREEN_BRIGHTNESS) / 255f
    } catch (e: Exception) {
      -1f
    }
  }

  fun setBrightness(value: Float) {
    val clamped = if (value < 0) WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE else value.coerceIn(0.01f, 1f)
    currentActivity?.runOnUiThread {
      val window = currentActivity?.window ?: return@runOnUiThread
      window.attributes = window.attributes.apply { screenBrightness = clamped }
    }
  }

  // The content script hands over the mode when the user taps the player's
  // fullscreen button, before the page's own transition starts. Reading it from
  // FULLSCREEN_MODE_JS instead (inside the eval callback) meant the rotation was
  // requested only once the renderer had finished that transition: the video sat
  // in a portrait-shaped fullscreen until the rotation began, and the page laid
  // out twice, once in portrait and once in landscape.
  fun setFullscreenIntent(mode: Int) {
    pendingFullscreenMode = mode
    pendingFullscreenAt = SystemClock.uptimeMillis()
    beginFullscreenPreRotate(mode)
  }

  // The same button, tapped while a session is up, is the way out. No mode: the
  // direction is the container, not the video's shape (the page reports both
  // legs through it, see content/player.ts).
  fun setFullscreenExitIntent() {
    if (customView == null) {
      return
    }
    beginFullscreenExitPreRotate()
  }

  /* The rotation used to be asked for when the container arrived, ~40 ms after
   * the tap: the page had finished its own transition by then, and the turn came
   * after it, so the user watched a portrait-shaped fullscreen become landscape.
   * Asking here lets the two overlap, and the cover is what hides the window
   * while it turns.
   *
   * The rotation is the part that has to be undone if the fullscreen never opens
   * -- a tap the page swallowed, a player that refused -- so the guard below puts
   * the window back the way it was after a beat. */
  private fun beginFullscreenPreRotate(mode: Int) {
    val activity = currentActivity ?: return
    // A portrait video keeps the user's own orientation, so there is nothing to
    // overlap; and a window sharing the screen must not be turned at all.
    if (mode == 0 || customView != null || activity.isInMultiWindowMode) {
      return
    }
    // Pinned first, for the same reason onShowCustomView pins: the turn must not
    // resize the page, or it lays out once for the new size and again when the
    // session ends.
    webView.pinSize()
    showPreRotateCover(activity.window)
    fullscreenOrientation.onMultiWindowModeChanged(false)
    fullscreenOrientation.enter(mode)
    preRotateGuard?.let { (activity.window.decorView as FrameLayout).removeCallbacks(it) }
    val guard = Runnable {
      if (customView == null) {
        // Nothing opened. Hand the window back rather than leave the app stranded
        // in landscape with no player on screen.
        fullscreenOrientation.exit()
        activity.requestedOrientation = nouOrientationPolicy.orientationFor(baseOrientation())
        webView.clearPinnedSize()
        hidePreRotateCover()
      }
    }
    preRotateGuard = guard
    (activity.window.decorView as FrameLayout).postDelayed(guard, PRE_ROTATE_GUARD_MS)
  }

  /* The exit leg had the entry's shape and none of its fix: the window was only
   * turned inside onHideCustomView, which runs after YouTube has finished tearing
   * its own fullscreen UI down, so the page's teardown and the rotation ran one
   * after the other. Measured from the tap, the page came back 624 ms later and
   * the turn had not started until the page had handed the view over. Asking at
   * the tap runs the two together, the same way the entry leg does.
   *
   * Nothing is covered here, deliberately. The video's own last frame is still on
   * screen and still playing, and a black cover over it would black out the thing
   * the user is watching; that frame rides out the turn exactly as it does inside
   * onHideCustomView.
   *
   * The guard mirrors the entry one: a tap YouTube swallowed, or a page that
   * re-entered instead of leaving, gets the session's landscape lock back rather
   * than leaving a landscape player inside a portrait window. */
  private fun beginFullscreenExitPreRotate() {
    val activity = currentActivity ?: return
    // A window sharing the screen is never turned (see fullscreenOrientationFor).
    if (customView == null || activity.isInMultiWindowMode) {
      return
    }
    val decorView = activity.window.decorView as? FrameLayout ?: return
    // Already portrait -- a fold, or a sensor that released the lock -- so there
    // is nothing left to overlap.
    if (decorView.width <= decorView.height) {
      return
    }
    activity.requestedOrientation = nouOrientationPolicy.orientationFor(baseOrientation())
    exitPreRotateGuard?.let { decorView.removeCallbacks(it) }
    val guard = Runnable {
      exitPreRotateGuard = null
      if (customView != null) {
        // Still in fullscreen: the exit never came, so put the session's own
        // orientation back instead of leaving the player in a portrait window.
        Log.d(TAG, "fullscreen: exit tap did not leave within ${EXIT_PRE_ROTATE_GUARD_MS}ms, landscape kept")
        fullscreenOrientation.reapply()
      }
    }
    exitPreRotateGuard = guard
    decorView.postDelayed(guard, EXIT_PRE_ROTATE_GUARD_MS)
  }

  private fun showPreRotateCover(window: Window) {
    hidePreRotateCover()
    val decor = window.decorView as? FrameLayout ?: return
    val cover = View(decor.context).apply {
      setBackgroundColor(Color.BLACK)
      // The tap that started this is still travelling; a second one landing on
      // the turning window should do nothing at all.
      isClickable = true
    }
    decor.addView(
      cover,
      FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
    )
    preRotateCover = cover
  }

  private fun hidePreRotateCover() {
    val cover = preRotateCover ?: return
    (cover.parent as? ViewGroup)?.removeView(cover)
    preRotateCover = null
  }

  // Called when the container is attached: the player is on screen now, so the
  // cover and its guard have done their job.
  private fun finishPreRotate() {
    val activity = currentActivity
    if (activity != null) {
      val decorView = activity.window.decorView as FrameLayout
      preRotateGuard?.let { decorView.removeCallbacks(it) }
      // Both edges call this, so the exit guard retires here as well: on the way
      // out onHideCustomView has overtaken it, on the way in it belongs to a
      // session that is already over.
      exitPreRotateGuard?.let { decorView.removeCallbacks(it) }
    }
    preRotateGuard = null
    exitPreRotateGuard = null
    hidePreRotateCover()
  }

  private fun takeFullscreenIntent(): Int? {
    val mode = pendingFullscreenMode ?: return null
    pendingFullscreenMode = null
    // A stamp that outlived a navigation, or a request that never opened the
    // player, is not this entry's intent.
    return resolveFullscreenIntent(mode, pendingFullscreenAt, SystemClock.uptimeMillis())
  }

  // The page's own orientation handler runs during the forced rotation, before
  // YouTube has finished entering fullscreen, and reacted to a rotation it had
  // caused by toggling the player (see content/player.ts). It needs the shell's
  // answer, which is the only one that is already true at that point.
  private fun publishFullscreenActive(active: Boolean) {
    webView.evaluateJavascript("window.NouTubeFullscreenActive = $active", null)
  }

  fun onOrientationChanged(orientation: Int) {
    val activity = currentActivity
    if (!nouOrientationPolicy.forceLandscape &&
      activity?.getRequestedOrientation() == ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE &&
      (orientation in 70..110 || orientation in 250..290)
    ) {
      activity?.setRequestedOrientation(baseOrientation())
    }
  }

  fun exit() {
    service?.exit()
  }

  // The split watch view keeps two views alive against one service, so the one
  // holding the video has to say so: initialize() replaces the media session
  // and the noisy-audio receiver, pointing the notification and the system
  // media controls at this WebView (see lib/split-view.ts).
  fun claimMediaSession() {
    mediaSessionOwner = this
    // The binding may not have landed yet, in which case this does nothing now
    // and onServiceConnected runs the handover for this view when it does.
    syncMediaSession()
  }

  // Bound through the application context, so nothing releases the binding on
  // its own: without this the service — and the activity and WebView it holds
  // — outlives the view, even after exit() called stopSelf(). Driven by
  // OnViewDestroys in NouTubeViewModule.
  fun destroyService() {
    stopWindowTracking()
    fullscreenOrientation.exit()
    nouOrientationPolicy.exitFullscreen(this)
    if (::orientationListener.isInitialized) orientationListener.disable()
    retryHandler.removeCallbacksAndMessages(null)
    if (mediaSessionOwner === this) {
      mediaSessionOwner = null
    }
    // React has dropped the view, but the webview would go on playing behind
    // it: emptying it is the only thing left that stops the audio.
    try {
      webView.loadUrl("about:blank")
      webView.onPause()
    } catch (e: Exception) {
      // The webview is already gone.
    }
    val connection = serviceConnection ?: return
    serviceConnection = null
    // A newer view may already own the live binding; only ever drop our own.
    if (activeServiceConnection === connection) {
      activeServiceConnection = null
    }
    try {
      context.applicationContext.unbindService(connection)
    } catch (e: IllegalArgumentException) {
      // Not bound anymore.
    }
    service = null
  }
}
