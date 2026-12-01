package expo.modules.noutubeview

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class FullscreenIntentTest {
  @Test
  fun keepsTheModeTheTapReported() {
    assertEquals(FULLSCREEN_LANDSCAPE_EXPLICIT, resolveFullscreenIntent(FULLSCREEN_LANDSCAPE_EXPLICIT, 1_000L, 1_200L))
    assertEquals(FULLSCREEN_PORTRAIT_VIDEO, resolveFullscreenIntent(FULLSCREEN_PORTRAIT_VIDEO, 1_000L, 1_200L))
  }

  @Test
  fun dropsAReportOlderThanTheEntry() {
    // A tap that never opened the player, or a page that navigated in between.
    assertNull(resolveFullscreenIntent(FULLSCREEN_LANDSCAPE_EXPLICIT, 1_000L, 1_000L + FULLSCREEN_INTENT_TTL_MS + 1))
  }

  @Test
  fun keepsAReportAtTheEdgeOfTheWindow() {
    assertEquals(
      FULLSCREEN_LANDSCAPE_EXPLICIT,
      resolveFullscreenIntent(FULLSCREEN_LANDSCAPE_EXPLICIT, 1_000L, 1_000L + FULLSCREEN_INTENT_TTL_MS)
    )
  }

  @Test
  fun ignoresModesThisSideNeverApplies() {
    // Gesture entries come from FULLSCREEN_MODE_JS, never from a tap.
    assertNull(resolveFullscreenIntent(FULLSCREEN_LANDSCAPE_GESTURE, 1_000L, 1_000L))
    assertNull(resolveFullscreenIntent(7, 1_000L, 1_000L))
    assertNull(resolveFullscreenIntent(null, 1_000L, 1_000L))
  }
}
