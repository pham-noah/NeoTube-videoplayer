import { useEffect, useState } from 'react'
import { AccessibilityInfo } from 'react-native'

/*
 * A sheet sliding in is exactly the kind of movement the OS "remove animations"
 * setting exists to stop. Read it once at mount, then follow changes, so a sheet
 * opened after the setting was flipped is already still.
 *
 * Both calls are optional-chained and the promise is caught: AccessibilityInfo
 * is only half implemented on web, and a missing method must not break a sheet.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)

  useEffect(() => {
    let active = true
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((value) => {
        if (active) setReduced(value)
      })
      .catch(() => {})
    const subscription = AccessibilityInfo.addEventListener?.('reduceMotionChanged', (value) => {
      if (active) setReduced(value)
    })
    return () => {
      active = false
      subscription?.remove?.()
    }
  }, [])

  return reduced
}
