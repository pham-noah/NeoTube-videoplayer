import { useEffect, useState } from 'react'
import { Animated, View, useColorScheme } from 'react-native'
import { useValue } from '@legendapp/state/react'
import { settings$ } from '@/states/settings'
import { clsx } from '@/lib/utils'
import { EASE, MS } from '@/lib/motion'

/*
 * One switch for both platforms. RN's native Switch draws the platform control
 * -- blue track on Android, iOS green -- so the app's own accent never showed up
 * on the one control that turns its features on, and the two platforms looked
 * like two apps. This is the same material as the rest of the chrome.
 *
 * Presentational on purpose: the row that holds it is the touch target and
 * carries role="switch", so a tap anywhere on the row toggles it and the thumb
 * can never disagree with the row's state. No press handler here, therefore no
 * double toggle when the row is pressed.
 */
export const GlassSwitch: React.FC<{ value: boolean }> = ({ value }) => {
  const dark = useColorScheme() !== 'light'
  const reduce = useValue(settings$.reduceEffects)
  const [progress] = useState(() => new Animated.Value(value ? 1 : 0))

  useEffect(() => {
    if (reduce) {
      progress.setValue(value ? 1 : 0)
      return
    }
    Animated.timing(progress, {
      toValue: value ? 1 : 0,
      duration: MS.quick,
      easing: EASE.standard,
      useNativeDriver: true,
    }).start()
  }, [value, reduce, progress])

  // 46x28 track with a 24px thumb: 1px border + 1px padding is the 2px inset, so
  // 28 - 24 - 4 = 0 spare height and the thumb travels 46 - 24 - 4 = 18px. The p-px
  // matters: at p-0.5 the content box was 22px, the 24px thumb did not fit, and on
  // web flex shrank it to nothing, so the switch rendered as a bare pill there.
  const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [0, 18] })

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className={clsx(
        'h-7 w-[46px] justify-center rounded-full border p-px',
        value
          ? 'border-accent-700/40 bg-accent-600'
          : dark
            ? 'border-white/10 bg-zinc-700'
            : 'border-black/10 bg-zinc-300',
      )}
    >
      {/* The transform lives on a bare Animated.View and the thumb on a plain
          View inside it: NativeWind drops className on Animated.View, so the
          thumb drew 0px tall on web while the native platform (which does not
          need the class) looked right. */}
      <Animated.View style={{ transform: [{ translateX }], flexShrink: 0 }}>
        <View
          className={clsx(
            'h-6 w-6 rounded-full',
            // The thumb is white in both schemes: on the accent fill it reads as
            // the "on" side, and on a dark track it is the only light object.
            'bg-white',
          )}
        />
      </Animated.View>
    </View>
  )
}
