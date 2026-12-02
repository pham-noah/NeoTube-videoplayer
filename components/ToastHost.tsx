import { useValue } from '@legendapp/state/react'
import { useEffect, useState } from 'react'
import { Animated, AppState, Pressable, View, useColorScheme } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { t } from 'i18next'
import { NouText } from './NouText'
import { getToastColors } from '@/lib/toast-theme'
import { dismissToast, toasts$ } from '@/states/toast'
import { pruneExpiredUndoToasts, runUndoAction, undoToasts$ } from '@/states/undo-toast'
import { hapticTick } from '@/lib/haptics'
import { openModalCount$ } from '@/states/ui'
import { useReducedMotion } from '@/lib/hooks/useReducedMotion'
import { EASE, MS } from '@/lib/motion'

/*
 * A chip that arrives instead of appearing. Both kinds of toast used to pop into
 * place between frames, which on a screen the user is reading reads as a glitch
 * rather than a message -- the same reason the sheets slide. It only animates
 * the way in: the queue can dismiss a chip the moment the user taps Undo, and an
 * exit animation there would delay the thing they asked for.
 *
 * The className sits on the child, not on the Animated.View: NativeWind drops
 * className there.
 */
const Entering = ({ children }: React.PropsWithChildren) => {
  const reduce = useReducedMotion()
  const [enter] = useState(() => new Animated.Value(reduce ? 1 : 0))
  useEffect(() => {
    if (reduce) {
      enter.setValue(1)
      return
    }
    Animated.timing(enter, {
      toValue: 1,
      duration: MS.quick,
      easing: EASE.out,
      useNativeDriver: true,
    }).start()
  }, [enter, reduce])
  return (
    <Animated.View
      style={{
        opacity: enter,
        transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
      }}
    >
      {children}
    </Animated.View>
  )
}

/*
 * One host for both kinds of message. They used to be two components mounted in
 * the same corner, each absolute at the bottom of the screen, so an undo toast
 * and a plain toast arriving together drew on top of each other.
 */
export const ToastHost = () => {
  const toasts = useValue(toasts$)
  const undoToasts = useValue(undoToasts$)
  // A sheet paints its own copy of these above itself; drawing them here too
  // left a second, unreachable chip peeking out under the sheet.
  const sheetOpen = useValue(openModalCount$) > 0
  const insets = useSafeAreaInsets()
  const colorScheme = useColorScheme()
  const toastColors = getToastColors(colorScheme !== 'light')

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        pruneExpiredUndoToasts()
      }
    })
    return () => subscription.remove()
  }, [])

  if (!toasts.length && (!undoToasts.length || sheetOpen)) {
    return null
  }

  return (
    <View
      pointerEvents="box-none"
      className="absolute inset-0 z-[1000] items-center justify-end px-4"
      // Gesture navigation reports a bottom inset of 0 and still draws its pill
      // over the last 40-odd dp, so the toast needs a floor of its own.
      style={{ paddingBottom: Math.max(insets.bottom, 44) }}
    >
      <View pointerEvents="box-none" className="w-full max-w-[420px] gap-2">
        {(sheetOpen ? [] : undoToasts).map((toast) => (
          <Entering key={toast.id}>
            <View
              accessibilityLiveRegion="polite"
              className="flex-row items-center rounded-xl px-4 py-3 shadow-xl"
              style={{ backgroundColor: toastColors.background }}
            >
              <NouText
                pointerEvents="none"
                className="min-w-0 flex-1"
                style={{ color: toastColors.text }}
                numberOfLines={2}
              >
                {toast.message}
              </NouText>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('buttons.undo')}
                onPress={() => {
                  hapticTick()
                  runUndoAction(toast.id)
                }}
                hitSlop={8}
                className="ml-4 px-2 py-1"
              >
                <NouText className="font-semibold" style={{ color: toastColors.accent }}>
                  {t('buttons.undo')}
                </NouText>
              </Pressable>
            </View>
          </Entering>
        ))}
        {toasts.map((toast) => (
          <Entering key={toast.id}>
            <Pressable
              accessibilityLiveRegion="polite"
              accessibilityRole={toast.onPress ? 'button' : undefined}
              onPress={() => {
                dismissToast(toast.id)
                toast.onPress?.()
              }}
              className="rounded-xl px-4 py-3 shadow-xl"
              style={{ backgroundColor: toastColors.background }}
            >
              <NouText style={{ color: toastColors.text }} numberOfLines={3}>
                {toast.message}
              </NouText>
            </Pressable>
          </Entering>
        ))}
      </View>
    </View>
  )
}
