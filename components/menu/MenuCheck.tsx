import { useColorScheme } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { useTwColor } from '@/lib/theme'

// The "this one is selected" mark in a picker menu. A check from the same icon
// set as every other glyph in the app, rather than a '✓' character that renders
// in whatever text font the platform falls back to and never quite lines up with
// the icons beside it.
export const MenuCheck = () => {
  const tw = useTwColor()
  const isDark = useColorScheme() !== 'light'
  return <MaterialIcons name="check" size={16} color={isDark ? tw('zinc-300') : tw('slate-600')} />
}
