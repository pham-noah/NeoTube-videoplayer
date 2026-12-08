export type ProgressPayload = {
  url: string
  line: string
  done: boolean
  error?: boolean
  filePath?: string
  progress?: number
  eta?: number
  /* The id the download was started with, so a cancel can name the right one. */
  downloadId?: string
  /* The run was stopped on purpose: not an error, and nothing landed. */
  cancelled?: boolean
  /* What the finished file weighs, in bytes. Absent on the desktop path. */
  sizeBytes?: number
}

type ProgressListener = (payload: ProgressPayload) => void

const listeners = new Set<ProgressListener>()

export function onDownloadProgress(fn: ProgressListener) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function downloadProgress(payload: ProgressPayload) {
  listeners.forEach((listener) => listener(payload))
}
