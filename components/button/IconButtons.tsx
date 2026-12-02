import { colors, pressedStrongCls } from '@/lib/colors'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons'
import { type ComponentProps, type ElementType } from 'react'
import { Pressable, useColorScheme } from 'react-native'
import { useTwColor } from '@/lib/theme'
import { hapticTick } from '@/lib/haptics'
import { clsx } from '@/lib/utils'

type IconButtonProps<T extends ElementType> = Omit<ComponentProps<T>, 'style' | 'onPress'> &
  Omit<ComponentProps<typeof Pressable>, 'children'>

/*
 * Every icon in the app goes through these two. They share one press
 * treatment -- a rounded wash behind the glyph -- because an icon that changes
 * nothing on touch reads as a dead button until the screen catches up, and the
 * wash shows the target while it does it. One tick for all of them: a control
 * that moved, not a thing that happened.
 */
const buttonCls = clsx('h-11 w-11 items-center justify-center rounded-full', pressedStrongCls)

const withTick = <T,>(handler: T) =>
  typeof handler === 'function'
    ? (...args: unknown[]) => {
        hapticTick()
        return (handler as (...a: unknown[]) => unknown)(...args)
      }
    : handler

export const MaterialButton = ({
  color,
  name,
  size = 24,
  style,
  onPress,
  ...props
}: IconButtonProps<typeof MaterialIcons>) => {
  const tw = useTwColor()
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'

  return (
    <Pressable
      className={buttonCls}
      style={(state) => (typeof style === 'function' ? style(state) : style)}
      onPress={withTick(onPress) as typeof onPress}
      {...props}
    >
      <MaterialIcons name={name} size={size} color={color ?? (isDark ? tw(colors.icon) : tw(colors.iconLightStrong))} />
    </Pressable>
  )
}

export const MaterialCommunityButton = ({
  color,
  name,
  size = 24,
  style,
  onPress,
  ...props
}: IconButtonProps<typeof MaterialCommunityIcons>) => {
  const tw = useTwColor()
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'

  return (
    <Pressable
      className={buttonCls}
      style={(state) => (typeof style === 'function' ? style(state) : style)}
      onPress={withTick(onPress) as typeof onPress}
      {...props}
    >
      <MaterialCommunityIcons
        name={name}
        size={size}
        color={color ?? (isDark ? tw(colors.icon) : tw(colors.iconLightStrong))}
      />
    </Pressable>
  )
}

/*
 * The filled circle behind a modal header's back / close / search glyph.
 *
 * Six headers built it by hand -- `h-11 w-11 rounded-full bg-zinc-200
 * dark:bg-zinc-900` -- and none of them pressed: the one control a user reaches
 * for when a sheet covers 80% of the screen answered with nothing. One of the
 * six had drifted to `h-10`. It stays a filled chrome rather than the bare
 * `MaterialButton` because it sits on a header bar, not inside a row of icons.
 */
const filledCls = clsx(
  'h-11 w-11 items-center justify-center rounded-full',
  // Translucent, like every other chrome surface: zinc-900 on the glass sheet
  // read as a hole punched in it, darker than the sheet it sits on.
  'bg-black/[0.06] dark:bg-white/[0.08]',
  pressedStrongCls,
)

export const FilledIconButton = ({
  name,
  color,
  size = 22,
  onPress,
  ...props
}: IconButtonProps<typeof MaterialIcons>) => {
  const tw = useTwColor()
  const isDark = useColorScheme() !== 'light'
  return (
    <Pressable className={filledCls} onPress={withTick(onPress) as typeof onPress} {...props}>
      <MaterialIcons name={name} size={size} color={color ?? (isDark ? 'white' : tw('gray-900'))} />
    </Pressable>
  )
}
