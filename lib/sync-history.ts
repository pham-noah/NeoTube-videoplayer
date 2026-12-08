import type { History } from '@/states/history'
import { same } from '@/lib/supabase/sync/merge'

/**
 * Watch history as one document, newest first, cut to what fits.
 *
 * A thousand entries is most of a megabyte of JSON, and this is written again
 * every time a position moves: the newest few hundred are what a person scrolls
 * back through and what the continue-watching shelf reads, so those are what
 * travel.
 */
export const HISTORY_SYNC_LIMIT = 200

export interface HistoryDocument {
  entries: History[]
}

const time = (row: History) => (Number.isFinite(row.updatedAt) ? Number(row.updatedAt) : 0)

/**
 * What a sync would carry, as a string that can be compared without building it
 * twice. Playback writes a position every second, so this is asked far more
 * often than the document itself is.
 */
export function getHistorySignature(entries: History[], limit = HISTORY_SYNC_LIMIT): string {
  return [...entries]
    .sort((a, b) => time(b) - time(a))
    .slice(0, limit)
    .map((row) => `${row.id}:${time(row)}:${row.current}`)
    .join('|')
}

export function getHistoryDocument(entries: History[], limit = HISTORY_SYNC_LIMIT): HistoryDocument {
  const newest = [...entries].sort((a, b) => time(b) - time(a)).slice(0, limit)
  return { entries: newest.map((row) => JSON.parse(JSON.stringify(row)) as History) }
}

/**
 * One entry per id, the more recently played copy winning. Position is part of
 * the entry, so the device that got further is the one whose progress travels --
 * which is what "resume where I left off" means across two devices.
 */
export function mergeHistoryDocument(
  base: HistoryDocument | undefined,
  local: HistoryDocument,
  remote: HistoryDocument,
  limit = HISTORY_SYNC_LIMIT,
): HistoryDocument {
  const byId = new Map<string, History>()
  for (const row of [...(base?.entries ?? []), ...remote.entries, ...local.entries]) {
    const id = String(row.id)
    const current = byId.get(id)
    if (!current) {
      byId.set(id, row)
      continue
    }
    // Equal stamps and different content: the remote copy is what the other
    // device last agreed with, and re-writing it here would only bounce.
    if (time(row) > time(current)) byId.set(id, row)
    else if (time(row) === time(current) && !same(row, current)) byId.set(id, row)
  }
  const entries = [...byId.values()].sort((a, b) => time(b) - time(a)).slice(0, limit)
  return { entries }
}
