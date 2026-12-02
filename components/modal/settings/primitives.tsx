import { ActivityIndicator, Pressable, View, useColorScheme } from 'react-native'
import { clsx, nIf } from '@/lib/utils'
import { NouText } from '../../NouText'
import MaterialIcons, { type MaterialIconsIconName } from '@react-native-vector-icons/material-icons'
import { useTwColor } from '@/lib/theme'
import { dividerCls, pressedCls, text } from '@/lib/colors'
import { GlassSwitch } from '../../glass/GlassSwitch'
import { NouLink } from '../../link/NouLink'

// Group header: sentence case, 13/18 at 600, no tracking. Uppercase tracked
// caps at 11px is the tell of a generated settings page -- the header shouts the
// same word the row below says quietly. 0.18em was letterspaced noise; 0.08em
// was quieter noise. dark:text-zinc-400 clears 4.5:1 on a card, zinc-500 did not.
export const sectionLabelCls = 'mb-2 px-1 text-label font-semibold text-zinc-600 dark:text-zinc-400'
// 36px chip at radius 12. At 40px/radius 16 it carried the same visual weight as
// the row title next to it, and zinc-950 on a black sheet drew a black square on
// black.
export const iconWrapCls = 'h-9 w-9 items-center justify-center rounded-chip bg-black/[0.04] dark:bg-white/[0.06]'

// The row is the touch target (56dp minimum) and, for toggles, it is also the
// switch: role and state live here so assistive tech announces the row once as
// "label, switch, on" instead of a row plus a nested control that could toggle
// twice. Dividers are the 1px hairline token, not border-b-2.
const rowCls = (isLast: boolean, disabled = false) =>
  clsx(
    clsx('flex-row items-center gap-3 px-gutter py-rowY min-h-14', pressedCls),
    !isLast && dividerCls,
    disabled && 'opacity-70',
  )

// Icon and chevron tones repeat on all three row kinds. One hook, so the palette
// has one place to change instead of three near-identical ternaries.
const useRowTone = () => {
  const tw = useTwColor()
  const scheme = useColorScheme()
  const dark = scheme !== 'light'
  return {
    isDark: dark,
    icon: dark ? tw('zinc-300') : tw('slate-600'),
    chevron: dark ? tw('zinc-500') : tw('zinc-600'),
  }
}

export const SettingsSection: React.FC<React.PropsWithChildren<{ label?: string }>> = ({ label, children }) => {
  return (
    <View>
      {label ? <NouText className={sectionLabelCls}>{label}</NouText> : null}
      {children}
    </View>
  )
}

export const SettingsToggleRow: React.FC<{
  label: string
  description?: string
  // Optional: a switch under a text field in an editor form has no page icon to
  // show, and used to copy this whole component to leave the slot empty.
  icon?: MaterialIconsIconName
  value: boolean
  onPress: () => void
  isLast?: boolean
  disabled?: boolean
}> = ({ label, description, icon, value, onPress, isLast = false, disabled = false }) => {
  const tone = useRowTone()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled }}
      accessibilityLabel={label}
      accessibilityHint={description}
      className={rowCls(isLast, disabled)}
    >
      {icon ? (
        <View className={iconWrapCls}>
          <MaterialIcons name={icon} color={tone.icon} size={18} />
        </View>
      ) : null}
      <View className="flex-1">
        <NouText className="text-headline font-semibold">{label}</NouText>
        {nIf(!!description, <NouText className={clsx('mt-1 text-label', text.secondary)}>{description}</NouText>)}
      </View>
      <GlassSwitch value={value} />
    </Pressable>
  )
}

export const SettingsActionRow: React.FC<{
  label: string
  description?: string
  // The value side of a nav row ("System", "v0.3.8", "Free"). Shown as the
  // string the call site passes, never uppercased: it is a value, not a label.
  meta?: string
  icon: MaterialIconsIconName
  onPress: () => void
  isLast?: boolean
  loading?: boolean
  disabled?: boolean
}> = ({ label, description, meta, icon, onPress, isLast = false, loading = false, disabled = false }) => {
  const tone = useRowTone()
  const isDisabled = disabled || loading
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={description}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      className={rowCls(isLast, isDisabled)}
    >
      <View className={iconWrapCls}>
        <MaterialIcons name={icon} color={tone.icon} size={18} />
      </View>
      <View className="flex-1">
        <View className="flex-row items-center gap-2">
          <NouText className="flex-1 text-headline font-semibold">{label}</NouText>
          {meta ? <NouText className={clsx('text-label', text.tertiary)}>{meta}</NouText> : null}
        </View>
        {description ? <NouText className={clsx('mt-1 text-label', text.secondary)}>{description}</NouText> : null}
      </View>
      {loading ? (
        <ActivityIndicator color={tone.icon} />
      ) : (
        <MaterialIcons name="chevron-right" color={tone.chevron} size={20} />
      )}
    </Pressable>
  )
}

// A row that leaves the app. Same geometry as SettingsActionRow so a card of
// links and a card of pages line up; the differences are the outer element and
// that the leading icon defaults to open-in-new.
export const SettingsLinkRow: React.FC<{
  label: string
  description?: string
  href: string
  icon?: MaterialIconsIconName
  isLast?: boolean
}> = ({ label, description, href, icon = 'open-in-new', isLast = false }) => {
  const tone = useRowTone()
  return (
    <NouLink href={href}>
      <View className={rowCls(isLast)}>
        <View className={iconWrapCls}>
          <MaterialIcons name={icon} color={tone.icon} size={18} />
        </View>
        <View className="flex-1">
          <NouText className="text-headline font-semibold">{label}</NouText>
          {description ? <NouText className={clsx('mt-1 text-label', text.secondary)}>{description}</NouText> : null}
        </View>
        <MaterialIcons name="chevron-right" color={tone.chevron} size={20} />
      </View>
    </NouLink>
  )
}
