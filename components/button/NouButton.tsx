import { clsx, nIf } from '@/lib/utils'
import { NouText } from '../NouText'
import { ActivityIndicator, Pressable, useColorScheme } from 'react-native'
import { useTwColor } from '@/lib/theme'
import { onAccent } from '@/lib/colors'
import { hapticTick } from '@/lib/haptics'

/*
 * The app's only filled button.
 *
 * It used to be `bg-accent-600`, which is the accent's default hue -- so it
 * looked right and was wrong: once the accent moves, every hand-written indigo
 * stays indigo. The accent classes below are the reason this is a primitive,
 * and the screens that built their own button (user styles, the download circle
 * in Tools) now use this one.
 *
 * Press feedback is opacity plus a 1.5% squeeze: a filled button that does not
 * move on touch reads as a dead control for as long as the action takes to
 * land. `hapticTick`, not `hapticPress` -- a control that moved, not an event
 * that happened.
 */
export const NouButton = ({
  className,
  textClassName,
  variant = 'solid',
  size = '2',
  loading = false,
  children,
  onPress,
  disabled,
}: React.PropsWithChildren<{
  className?: string
  textClassName?: string
  variant?: 'solid' | 'soft' | 'outline'
  size?: '1' | '2' | 'icon'
  loading?: boolean
  disabled?: boolean
  onPress: () => void
}>) => {
  const tw = useTwColor()
  const dark = useColorScheme() !== 'light'
  const isDisabled = Boolean(disabled || loading)
  const spinnerColor =
    variant === 'solid' ? onAccent : variant === 'soft' ? tw('indigo-600') : dark ? tw('zinc-300') : tw('slate-600')

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      className={clsx(
        'flex-row gap-2 items-center justify-center rounded-full',
        size === '1' && 'py-1 px-3',
        size === '2' && 'py-2 px-6',
        size === 'icon' && 'h-11 w-11',
        variant === 'solid' && !isDisabled && 'bg-accent-600 dark:bg-accent-500',
        variant === 'soft' && !isDisabled && 'bg-accent-600/10 dark:bg-zinc-800',
        variant === 'outline' && !isDisabled && 'border border-zinc-300 dark:border-zinc-700 bg-transparent',
        variant === 'solid' && isDisabled && 'bg-zinc-300 dark:bg-zinc-700',
        variant === 'soft' && isDisabled && 'bg-zinc-200 dark:bg-zinc-800/80',
        variant === 'outline' && isDisabled && 'border border-zinc-200 dark:border-zinc-800 bg-transparent',
        className,
      )}
      disabled={isDisabled}
      android_ripple={{ color: dark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.10)', borderless: false }}
      style={({ pressed }) => ({
        opacity: pressed ? 0.82 : 1,
        transform: [{ scale: pressed ? 0.985 : 1 }],
      })}
      onPress={() => {
        if (isDisabled) {
          return
        }
        hapticTick()
        onPress()
      }}
    >
      {nIf(loading, <ActivityIndicator color={spinnerColor} />)}
      {size === 'icon' ? (
        // An icon button draws its own glyph: the children are the icon node,
        // not a label, so they must not be wrapped in NouText.
        children
      ) : (
        <NouText
          className={clsx(
            'text-center',
            variant === 'solid' && !isDisabled && 'text-white',
            variant === 'soft' && !isDisabled && 'text-accent-700 dark:text-accent-200',
            variant === 'outline' && !isDisabled && 'text-zinc-700 dark:text-zinc-200',
            isDisabled && 'text-zinc-500 dark:text-zinc-400',
            textClassName,
          )}
          style={variant === 'solid' && !isDisabled ? { color: onAccent } : undefined}
        >
          {children}
        </NouText>
      )}
    </Pressable>
  )
}
