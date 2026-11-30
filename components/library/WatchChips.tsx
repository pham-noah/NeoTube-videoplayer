import { Pressable, View } from 'react-native'
import { t } from 'i18next'
import { NouText } from '../NouText'
import { clsx } from '@/lib/utils'
import type { WatchFilter, WatchState } from '@/lib/library-watch'

/*
 * Three questions about a saved library: everything, what I have not opened,
 * what I stopped halfway. The numbers are on the chips so the list is never
 * filtered into an unexplained emptiness, and a chip with nothing behind it is
 * only shown when it is the one you are standing on -- so "In progress 0"
 * cannot sit there as a dead end.
 */
export const WatchChips = ({
  value,
  onChange,
  counts,
}: {
  value: WatchFilter
  onChange: (value: WatchFilter) => void
  counts: Record<WatchState, number>
}) => {
  const options: { key: WatchFilter; count: number; label: string }[] = [
    { key: 'all', count: counts.unwatched + counts.watching + counts.watched, label: t('library.all') },
    { key: 'unwatched', count: counts.unwatched, label: t('library.notWatched') },
    { key: 'watching', count: counts.watching, label: t('library.inProgress') },
  ]

  return (
    <View className="mb-2 flex-row gap-2 px-2">
      {options
        .filter((option) => option.count > 0 || option.key === value)
        .map((option) => {
          const active = option.key === value
          return (
            <Pressable
              key={option.key}
              onPress={() => onChange(option.key)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              className={clsx(
                'rounded-full border px-3 py-1',
                active ? 'border-accent-600 bg-accent-600' : 'border-black/[0.08] dark:border-white/10',
              )}
            >
              <NouText className={clsx('text-xs', active ? 'text-white' : 'text-zinc-500 dark:text-zinc-400')}>
                {option.label} {option.count}
              </NouText>
            </Pressable>
          )
        })}
    </View>
  )
}
