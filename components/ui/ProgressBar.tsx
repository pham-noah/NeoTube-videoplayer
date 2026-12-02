import { Animated, View } from 'react-native'
import { useEffect, useState } from 'react'
import { clsx } from '@/lib/utils'
import { useReducedMotion } from '@/lib/hooks/useReducedMotion'
import { EASE, MS } from '@/lib/motion'

/*
 * The app's only progress bar.
 *
 * There were three: the update row, the update sheet (in teal, the one colour
 * that is not an accent under any theme) and the download hairline under the
 * header. All three set `width: N%` straight from a stream of fractions, so a
 * download that reported every 100 KB drew a bar that jumped in visible steps
 * and a stalled transfer froze it mid-jump with nothing to say it had stopped.
 *
 * `value` is 0..1; null means "no measurable fraction" and draws the track
 * empty rather than inventing progress.
 */
export const ProgressBar = ({
  value,
  minVisible = 0,
  className,
  fillClassName,
}: {
  value: number | null
  // A transfer that has started at 0% still needs to show that it exists.
  minVisible?: number
  className?: string
  fillClassName?: string
}) => {
  const reduce = useReducedMotion()
  const target = Math.max(minVisible, Math.min(1, value ?? 0))
  const [width] = useState(() => new Animated.Value(target))

  useEffect(() => {
    if (reduce) {
      width.setValue(target)
      return
    }
    Animated.timing(width, {
      toValue: target,
      duration: MS.settle,
      easing: EASE.out,
      // Width is a layout value, so the native driver cannot carry it.
      useNativeDriver: false,
    }).start()
  }, [target, reduce, width])

  return (
    <View
      className={clsx('w-full overflow-hidden rounded-chip bg-zinc-200 dark:bg-zinc-800', className)}
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(target * 100) }}
    >
      {/* The width lives on a bare Animated.View and the fill on a plain View
          inside it: NativeWind drops className on Animated.View, so the fill
          would lose its height and colour and the bar would draw empty. */}
      <Animated.View
        style={{
          width: width.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
        }}
      >
        <View className={clsx('h-full w-full rounded-chip bg-accent-600', fillClassName)} />
      </Animated.View>
    </View>
  )
}
