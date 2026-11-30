import { useEffect, useState } from 'react'
import { ActivityIndicator, Animated, Easing, StyleSheet, useColorScheme, View } from 'react-native'
import { useValue } from '@legendapp/state/react'
import { ui$ } from '@/states/ui'
import { useReducedMotion } from '@/lib/hooks/useReducedMotion'

/*
 * A navigation the app started keeps the old page on screen until the new one
 * commits. On m.youtube.com that is a blink; between the two homes it is the
 * longest wait in the app, because music.youtube.com boots a much heavier shell
 * (measured: ~1.8 s to DOMContentLoaded versus ~0.45 s for the mobile home).
 * Without a cue the tap reads as ignored and the wait as a freeze.
 *
 * The scrim waits 160 ms before fading in, so an ordinary page change never
 * flashes a spinner, and never draws a progress arc it cannot back up: the
 * native view only tells us when a document has been committed, not how far
 * along it is. It clears itself if the load never reports back.
 */
export function PageSwitchOverlay() {
  const switching = useValue(ui$.switchingPage)
  const showing = useValue(ui$.url)
  const reduceMotion = useReducedMotion()
  const scheme = useColorScheme()
  const [fade] = useState(() => new Animated.Value(0))

  useEffect(() => {
    if (!switching) {
      fade.setValue(0)
      return
    }
    const timer = setTimeout(() => {
      if (reduceMotion) {
        fade.setValue(1)
        return
      }
      Animated.timing(fade, {
        toValue: 1,
        duration: 160,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start()
    }, 160)
    // A load that errors or is killed reports nothing; do not strand the scrim.
    // The deadline belongs to the switch that armed it. A second switch inside
    // these fifteen seconds changes the address, which re-runs this effect and
    // re-arms the timer; without the address check the stale timer would clear
    // the scrim while that second page is still loading, and the tap would read
    // as ignored again -- the freeze this layer exists to cover.
    const armedFor = showing
    const bail = setTimeout(() => {
      if (ui$.url.peek() === armedFor) {
        ui$.switchingPage.set(false)
      }
    }, 15000)
    return () => {
      clearTimeout(timer)
      clearTimeout(bail)
    }
  }, [switching, showing, fade, reduceMotion])

  // Kept mounted at opacity zero rather than gated behind a state flag: the
  // fade is the only thing that decides visibility, so nothing has to be reset
  // when the flag drops and the layer is already there for the fade-in.
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { opacity: fade, zIndex: 1 }]}
      className="items-center justify-center bg-white/70 dark:bg-black/60"
      importantForAccessibility="no-hide-descendants"
    >
      <View className="rounded-full bg-white p-3 shadow-lg dark:bg-zinc-900">
        <ActivityIndicator size="small" color={scheme === 'dark' ? '#e4e4e4' : '#18181b'} />
      </View>
    </Animated.View>
  )
}
