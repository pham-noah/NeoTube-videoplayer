import { View, Pressable, SectionList, useColorScheme } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { NouText } from '../NouText'
import { useMemo, useState } from 'react'
import { clsx, nIf } from '@/lib/utils'
import { useValue } from '@legendapp/state/react'
import { HistoryItem } from '../history/HistoryItem'
import { ContinueCard } from '../history/ContinueCard'
import { history$ } from '@/states/history'
import { ui$ } from '@/states/ui'
import { BaseModal } from './BaseModal'
import { filterHomeHistory } from '@/lib/history-filter'
import { NouButton } from '../button/NouButton'
import { t } from 'i18next'
import { useActivePageUrl } from '@/lib/hooks/useActivePageUrl'
import { showUndoToast } from '@/states/undo-toast'
import { SearchField } from '../row/SearchField'
import { EmptyState } from '../row/EmptyState'
import {
  filterHistorySections,
  groupHistoryByDay,
  HISTORY_FILTER_ALL,
  HISTORY_FILTER_WATCHING,
  resolveHistoryFilter,
  watchingSection,
  type HistoryFilter,
} from '@/lib/history-group'
import { historyFilter$ } from '@/states/history-filter'
import { unfinished } from '@/lib/watch-progress'

/*
 * Reaching "Earlier" meant scrolling past every entry of today, yesterday and
 * this week first. The groups the list is already cut into are the filter, so
 * each one is one tap away -- with its count, above the list, clear of the header
 * rows that scroll away.
 */
const HistoryTab = ({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) => {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      className={clsx(
        'rounded-full border px-3 py-1.5',
        selected
          ? 'border-accent-600 bg-accent-600'
          : 'border-black/[0.08] bg-black/[0.04] dark:border-white/10 dark:bg-white/[0.08]',
      )}
    >
      <NouText className={clsx('text-label font-medium', selected ? 'text-white' : 'text-zinc-600 dark:text-zinc-300')}>
        {label}
      </NouText>
    </Pressable>
  )
}

export const HistoryModal = () => {
  const historyModalOpen = useValue(ui$.historyModalOpen)
  const bookmarks = useValue(history$.bookmarks)
  const activePageUrl = useActivePageUrl()
  const home = activePageUrl.includes('music.youtube.com') ? 'yt-music' : 'yt'
  const [query, setQuery] = useState('')
  // Which group the sheet was left on. Kept per home and persisted, so closing
  // the sheet no longer throws away the filter -- and the remembered value is
  // only a hint: resolveHistoryFilter drops it if the group has emptied out.
  const chosen = useValue(historyFilter$[home]) ?? HISTORY_FILTER_ALL
  const setChosen = (next: HistoryFilter) => historyFilter$[home].set(next)

  // Which home's entries belong here, and which music entries were played: the
  // same rules the writer uses (lib/history-filter.ts, lib/history-record.ts).
  const searched = useMemo(
    () => filterHomeHistory(bookmarks, home, query),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookmarks, bookmarks.length, home, query],
  )

  const groups = useMemo(() => groupHistoryByDay(searched), [searched])
  // The same rule the rows and the home shelf use, so what is offered for
  // resuming here is what is offered there.
  const watching = useMemo(() => unfinished(searched), [searched])
  // A group can empty out under the tab showing it (its last entry is removed, or
  // the day rolls over); the list then shows everything rather than a blank sheet.
  const filter = resolveHistoryFilter(groups, chosen, watching.length)
  const sections = useMemo(
    () => (filter === HISTORY_FILTER_WATCHING ? [watchingSection(watching)] : filterHistorySections(groups, filter)),
    [filter, groups, watching],
  )

  const tabs = useMemo(
    () => [
      // Unfinished first: it is the only group that is not a day, and the one
      // worth reaching without scrolling.
      ...(watching.length > 0
        ? [
            {
              key: HISTORY_FILTER_WATCHING as HistoryFilter,
              label: t('history.watching'),
              count: watching.length,
            },
          ]
        : []),
      { key: HISTORY_FILTER_ALL as HistoryFilter, label: t('history.all'), count: searched.length },
      ...groups.map((group) => ({
        key: group.key as HistoryFilter,
        label: t(group.titleKey),
        count: group.data.length,
      })),
    ],
    [groups, searched.length, watching.length],
  )

  const close = () => {
    setQuery('')
    ui$.historyModalOpen.set(false)
  }

  // The card and the Watching tab would show the same video twice, and a search
  // is a question about the list, not about where you left off.
  const iconColor = useColorScheme() === 'light' ? '#1f2937' : '#f4f4f5'
  const resumeEntry = filter === HISTORY_FILTER_WATCHING || query.trim() ? null : watching[0]

  return nIf(
    historyModalOpen,
    <BaseModal onClose={close}>
      <View className="flex-row items-center gap-2 px-3 py-3">
        <Pressable
          onPress={close}
          // Same box as the feeds sheet's close: the sheet covers 80% of the page,
          // and the only other way out is the sliver of page beside it.
          className="h-11 w-11 items-center justify-center rounded-full bg-zinc-200 dark:bg-zinc-900"
        >
          <MaterialIcons name="close" color={iconColor} size={22} />
        </Pressable>
        <NouText className="flex-1 text-lg font-semibold">{t('modals.history')}</NouText>
        {nIf(
          searched.length,
          <NouButton
            variant="outline"
            size="1"
            onPress={() => {
              // Only what the list actually shows: the other home's history is
              // filtered out of view, and clearing it too would be a surprise.
              // Taken as plain rows, because that is what the undo restores.
              const cleared = filterHomeHistory(history$.bookmarks.get(), home, query)
              const clearedIds = new Set(cleared.map((x) => x.id))
              history$.bookmarks.set(history$.bookmarks.get().filter((x) => !clearedIds.has(x.id)))
              ui$.historyModalOpen.set(false)
              showUndoToast(t('history.cleared'), () => history$.restoreHistory(cleared))
            }}
          >
            {t('buttons.clear')}
          </NouButton>,
        )}
      </View>
      {nIf(!!resumeEntry, resumeEntry ? <ContinueCard bookmark={resumeEntry} /> : null)}
      {nIf(bookmarks.length > 0, <SearchField value={query} onChangeText={setQuery} className="mx-2" />)}
      {/* One group is no choice at all; two or more are worth a row. The chips
          wrap instead of scrolling sideways: "Today" and "Yesterday" used to be
          pushed off the right edge by the Watching chip's count, which read as
          the day labels vanishing whenever there was something to continue. */}
      {nIf(
        tabs.length > 2,
        <View className="mt-3 flex-row flex-wrap gap-2 px-2">
          {tabs.map((tab) => (
            <HistoryTab
              key={tab.key}
              label={`${tab.label} ${tab.count}`}
              selected={tab.key === filter}
              onPress={() => setChosen(tab.key)}
            />
          ))}
        </View>,
      )}
      <SectionList
        // A new filter opens at the top of its own list.
        key={filter}
        sections={sections}
        // A row written before ids existed would key as undefined, and two of
        // those are a duplicate-key warning and a list that reuses the wrong row.
        keyExtractor={(item) => item.id || item.url}
        renderItem={({ item }) => <HistoryItem bookmark={item} />}
        renderSectionHeader={({ section }) => (
          <View className="px-4 pb-1 pt-3">
            <NouText className="text-[11px] uppercase tracking-[0.14em] text-zinc-500 dark:text-zinc-400">
              {t(section.titleKey)}
            </NouText>
          </View>
        )}
        // Sticky headers on a translucent sheet read as a floating strip.
        stickySectionHeadersEnabled={false}
        initialNumToRender={15}
        maxToRenderPerBatch={10}
        windowSize={5}
        removeClippedSubviews={true}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          query.trim() ? (
            <EmptyState
              icon="search-off"
              title={t('empty.search', { query: query.trim() })}
              actionLabel={t('empty.clearSearch')}
              onAction={() => setQuery('')}
            />
          ) : (
            <EmptyState
              icon="history"
              title={t('empty.history')}
              hint={t('empty.historyHint')}
              actionLabel={t('empty.browse')}
              onAction={close}
            />
          )
        }
      />
    </BaseModal>,
  )
}
