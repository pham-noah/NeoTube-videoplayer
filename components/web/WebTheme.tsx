import { Theme } from '@radix-ui/themes'
import '@radix-ui/themes/styles.css'
import { ReactNode } from 'react'
import { useColorScheme } from 'react-native'

/*
 * The browser build draws its menus with Radix, which needs a <Theme> above it
 * before anything using a ContextMenu or DropdownMenu can render. Without one,
 * `bun run web` died at boot with "useThemeContext must be used within a Theme"
 * and no screen could be looked at at all.
 *
 * `display: contents` keeps the wrapper out of the layout: it exists to carry the
 * theme's CSS variables, not to be a box.
 */
export const WebTheme: React.FC<{ children: ReactNode }> = ({ children }) => {
  const scheme = useColorScheme()

  return (
    <Theme appearance={scheme === 'light' ? 'light' : 'dark'} radius="large" style={{ display: 'contents' }}>
      {children}
    </Theme>
  )
}
