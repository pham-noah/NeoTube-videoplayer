import { MAIN_CHANNEL } from '../desktop/src/main/ipc/constants'
import type { MainInterface } from './main-interface'

export type FormatOption = {
  formatId: string
  label: string
  description: string
  advanced?: boolean
  // Video-independent descriptor of what the option is, used to match a pinned format
  // against the options of the next video. Absent on the curated options, which have
  // stable format ids of their own.
  kind?: 'video' | 'audio'
  height?: number
  fps?: number
  codec?: string
}

type Asyncify<T> = {
  [K in keyof T]: T[K] extends (...args: infer Args) => infer Result
    ? (...args: Args) => Promise<Awaited<Result>>
    : never
}

export type MainClient = Asyncify<MainInterface>

/*
 * The desktop shell puts `window.electron` on the page; the browser build and the
 * phone do not, so a call without it threw on `window.electron.ipcRenderer` and took
 * the first screen down with it. What the shell is asked for -- window frame,
 * taskbar, tray -- has no meaning without one, so the answer is "nothing" rather
 * than an error nobody catches.
 */
function ipcRenderer(): { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> } | undefined {
  if (typeof window === 'undefined') {
    return undefined
  }
  return (
    window as unknown as {
      electron?: { ipcRenderer?: { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> } }
    }
  ).electron?.ipcRenderer
}

export const mainClient = new Proxy({} as MainClient, {
  get(_target, name) {
    return async (...args: any[]) => {
      const ipc = ipcRenderer()
      if (!ipc) {
        return undefined as any
      }
      return ipc.invoke(MAIN_CHANNEL, name, ...args)
    }
  },
})
