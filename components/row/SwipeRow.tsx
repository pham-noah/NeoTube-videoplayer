import { Animated, PanResponder, Pressable, View } from 'react-native'
import { type ComponentProps, type ReactNode, useMemo, useRef, useState } from 'react'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { NouText } from '../NouText'
import { hapticPress } from '@/lib/haptics'

const ACTION_WIDTH = 88
const TRIGGER_DISTANCE = 56

export interface SwipeAction {
  label: string
  icon: ComponentProps<typeof MaterialIcons>['name']
  color: string
  onSwipe: () => void
}

/*
 * Swipe a row to run one action. Both directions are available: swipe left for
 * the trailing action (remove, for every list in the app) and swipe right for a
 * leading one (finish, on history rows).
 *
 * The action runs on release, not on a tap afterwards: the undo toast is
 * already the confirmation, and a row that stays open needs a close affordance
 * the lists do not have.
 *
 * PanResponder rather than a gesture-handler Swipeable: this needs to work in
 * the web build too, and a horizontal drag that only claims the responder once
 * it is clearly horizontal leaves the FlatList's vertical scroll alone.
 */
export const SwipeRow: React.FC<{
  children: ReactNode
  label: string
  onSwipe?: () => void
  /** The opposite direction: swipe right. Omitted rows only swipe left. */
  start?: SwipeAction
  enabled?: boolean
}> = ({ children, label, onSwipe, start, enabled = true }) => {
  // A state cell, not a ref: the animated value is created once but read during
  // every render, and reading a ref during render is what the refs rule forbids.
  const [translateX] = useState(() => new Animated.Value(0))
  const [side, setSide] = useState<'start' | 'end' | null>(null)
  const fired = useRef(false)

  const canStart = enabled && Boolean(start?.onSwipe)
  const canEnd = enabled && Boolean(onSwipe)

  // These callbacks run inside the gesture loop, never during render, so the
  // refs rule's heuristic does not apply here.
  const responder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) => {
          if (Math.abs(gesture.dx) < 14) return false
          if (Math.abs(gesture.dx) <= Math.abs(gesture.dy) * 1.6) return false
          return gesture.dx < 0 ? canEnd : canStart
        },
        onPanResponderGrant: () => setSide(null),
        onPanResponderMove: (_, gesture) => {
          const next = Math.max(-ACTION_WIDTH, Math.min(ACTION_WIDTH, gesture.dx))
          translateX.setValue(next)
          setSide(next < 0 ? 'end' : next > 0 ? 'start' : null)
          if (Math.abs(next) >= TRIGGER_DISTANCE && !fired.current) {
            fired.current = true
            hapticPress()
          } else if (Math.abs(next) < TRIGGER_DISTANCE) {
            fired.current = false
          }
        },
        onPanResponderRelease: () => {
          const shouldRun = fired.current
          const direction = side
          fired.current = false
          setSide(null)
          Animated.timing(translateX, { toValue: 0, duration: 140, useNativeDriver: true }).start()
          if (!shouldRun) return
          if (direction === 'end') onSwipe?.()
          if (direction === 'start') start?.onSwipe()
        },
        onPanResponderTerminate: () => {
          fired.current = false
          setSide(null)
          Animated.timing(translateX, { toValue: 0, duration: 140, useNativeDriver: true }).start()
        },
      }),
    [canEnd, canStart, onSwipe, side, start, translateX],
  )

  if (!canStart && !canEnd) {
    return <View>{children}</View>
  }

  return (
    <View className="overflow-hidden">
      {/* The plates exist only while a drag is in flight: row surfaces are
          translucent, so a permanently-mounted plate showed through at rest. */}
      {side === 'end' && canEnd ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          onPress={() => onSwipe?.()}
          className="absolute inset-y-0 right-0 w-[88px] items-center justify-center bg-red-600"
        >
          <MaterialIcons name="delete-outline" size={22} color="#fff" />
          <NouText className="mt-0.5 text-caption font-medium text-white" numberOfLines={1}>
            {label}
          </NouText>
        </Pressable>
      ) : null}
      {side === 'start' && start ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={start.label}
          onPress={start.onSwipe}
          className="absolute inset-y-0 left-0 w-[88px] items-center justify-center"
          style={{ backgroundColor: start.color }}
        >
          <MaterialIcons name={start.icon} size={22} color="#fff" />
          <NouText className="mt-0.5 text-caption font-medium text-white" numberOfLines={1}>
            {start.label}
          </NouText>
        </Pressable>
      ) : null}
      <Animated.View
        className="bg-white dark:bg-zinc-900"
        style={{ transform: [{ translateX }] }}
        {...responder.panHandlers}
      >
        {children}
      </Animated.View>
    </View>
  )
}
