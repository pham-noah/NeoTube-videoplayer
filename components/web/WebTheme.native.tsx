import { ReactNode } from 'react'

// Nothing to wrap: the phone draws its menus natively. Kept so the app can share
// one root with the browser build.
export const WebTheme: React.FC<{ children: ReactNode }> = ({ children }) => <>{children}</>
