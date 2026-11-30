export const BLOCKLIST_SCHEMA_VERSION = 1

export type BlocklistKind = 'channel' | 'keyword'

export interface BlocklistEntry {
  id: string
  value: string
  enabled: boolean
  createdAt: number
}

export interface BlocklistSnapshot {
  schemaVersion: number
  channels: BlocklistEntry[]
  keywords: BlocklistEntry[]
}

const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'

const createId = (size = 8) => {
  let value = ''
  for (let index = 0; index < size; index += 1) {
    value += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return value
}

export const createDefaultBlocklistSnapshot = (): BlocklistSnapshot => ({
  schemaVersion: BLOCKLIST_SCHEMA_VERSION,
  channels: [],
  keywords: [],
})

// A channel page url carries the tab the user was looking at: @handle/videos,
// /channel/UC.../streams, and so on. The channel is the segment before it.
const youtubeUrl = /^https?:\/\/(www\.|m\.)?youtube\.com\//i

export const normalizeBlocklistValue = (value: string) => {
  const trimmed = value.trim()
  const pastedUrl = youtubeUrl.test(trimmed)
  const normalized = trimmed
    .replace(youtubeUrl, '')
    .replace(/^\/+/, '')
    .replace(/^(c|channel|user)\//i, '')
    .replace(/^\/+/, '')
    .replace(/^@+/, '')
    .replace(/\s+/g, ' ')
    // Lowercasing for matching must not depend on the device language: a
    // Turkish keyboard lowercases I to ı, and a blocklist that stops matching
    // because the phone is set to Turkish is a blocklist that silently fails.
    .toLowerCase()

  // Only a pasted url is cut down to its first segment. A keyword is free
  // text, and "AC/DC" is a keyword.
  return pastedUrl ? (normalized.split(/[/?#]/)[0] ?? normalized) : normalized
}

// Channel entries are identities, so only the segment before the first slash
// counts -- both for the entry, which may carry a tab from a pasted url, and
// for the text scraped out of a card.
const channelKey = (value: string) => value.split(/[/?#]/)[0] ?? value

export const blocklistChannelMatches = (text: string | undefined, entries: BlocklistEntry[]) => {
  if (!text) {
    return false
  }

  const normalized = normalizeBlocklistValue(text)
  if (!normalized) {
    return false
  }

  const key = channelKey(normalized)
  return getEnabledBlocklistValues(entries).some((value) => channelKey(value) === key)
}

export const blocklistChannelsMatch = (texts: Array<string | undefined>, entries: BlocklistEntry[]) => {
  return texts.some((text) => blocklistChannelMatches(text, entries))
}


export const createBlocklistEntry = (value: string, existing?: Partial<BlocklistEntry>): BlocklistEntry | null => {
  const normalized = normalizeBlocklistValue(value)
  if (!normalized) {
    return null
  }

  return {
    id: typeof existing?.id === 'string' && existing.id ? existing.id : createId(),
    value: normalized,
    enabled: typeof existing?.enabled === 'boolean' ? existing.enabled : true,
    createdAt: typeof existing?.createdAt === 'number' ? existing.createdAt : Date.now(),
  }
}

const normalizeEntries = (entries: Array<Partial<BlocklistEntry> | string> | undefined) => {
  const seen = new Set<string>()
  const normalized: BlocklistEntry[] = []

  for (const item of entries || []) {
    const entry = typeof item === 'string' ? createBlocklistEntry(item) : createBlocklistEntry(item.value || '', item)
    if (!entry || seen.has(entry.value)) {
      continue
    }
    seen.add(entry.value)
    normalized.push(entry)
  }

  return normalized
}

export const normalizeBlocklist = (data?: Partial<BlocklistSnapshot>): BlocklistSnapshot => ({
  schemaVersion: BLOCKLIST_SCHEMA_VERSION,
  channels: normalizeEntries(data?.channels as Array<Partial<BlocklistEntry> | string> | undefined),
  keywords: normalizeEntries(data?.keywords as Array<Partial<BlocklistEntry> | string> | undefined),
})

export const addBlocklistEntry = (
  entries: BlocklistEntry[],
  value: string,
): { entries: BlocklistEntry[]; id: string } => {
  const entry = createBlocklistEntry(value)
  if (!entry) {
    return { entries, id: '' }
  }

  const existing = entries.find((item) => item.value === entry.value)
  if (existing) {
    return { entries, id: existing.id }
  }

  return { entries: entries.concat(entry), id: entry.id }
}

export const getEnabledBlocklistValues = (entries: BlocklistEntry[]) =>
  entries.filter((entry) => entry.enabled).map((entry) => entry.value)

export const blocklistTextMatches = (text: string | undefined, entries: BlocklistEntry[]) => {
  if (!text) {
    return false
  }

  const normalized = normalizeBlocklistValue(text)
  if (!normalized) {
    return false
  }

  return getEnabledBlocklistValues(entries).some((value) => normalized.includes(value))
}

export const blocklistTextsMatch = (texts: Array<string | undefined>, entries: BlocklistEntry[]) => {
  return texts.some((text) => blocklistTextMatches(text, entries))
}
