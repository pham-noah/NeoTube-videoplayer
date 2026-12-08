import { Pressable, ScrollView, View } from 'react-native'
import { useMemo, useState } from 'react'
import { useValue } from '@legendapp/state/react'
import { useTranslation } from 'react-i18next'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { NouText } from '../NouText'
import { RetryImage } from '../image/RetryImage'
import { getThumbnail } from '@/lib/page'
import { useTwColor } from '@/lib/theme'
import { useActivePageUrl } from '@/lib/hooks/useActivePageUrl'
import { history$ } from '@/states/history'
import { feedGate$ } from '@/states/feed-gate'
import { settings$ } from '@/states/settings'
import { updateUrl } from '@/states/ui'
import { feedGateReason } from '@/lib/feed-gate'
import { resumeUrl, unfinishedForHome } from '@/lib/watch-progress'

const SHELF_SIZE = 10

/*
 * The feed with nothing in it is the app's most useless screen: YouTube says it
 * has no recommendations, and the shell says why, and then there is nothing to
 * do but leave. But the app already stores a position for every video watched
 * in it -- so the empty page can show the one thing YouTube cannot: what this
 * person stopped halfway through, ready to pick back up.
 *
 * It sits under the notice rather than over the page, so it takes the dead
 * feed's place instead of covering anything live -- and above a feed that did
 * arrive, where it is the shortest route back to the video that was left.
 */
export function KeepWatchingShelf() {
  const { t } = useTranslation()
  const tw = useTwColor()
  const bookmarks = useValue(history$.bookmarks)
  const gate = useValue(feedGate$)
  const settings = useValue(settings$)
  const activePageUrl = useActivePageUrl()
  const [hidden, setHidden] = useState(false)

  const home = activePageUrl.includes('music.youtube.com') ? 'yt-music' : 'yt'
  const reason = feedGateReason(gate)
  // Only where the page is genuinely empty. The cookie sheet gets its answer
  // first; a page that still has videos does not need a shelf above them.
  const emptyFeed = reason === 'signed-out' || reason === 'history' || reason === 'empty'
  // A feed with videos gets the shelf too, if the setting is on: the reason to
  // open the app is usually the video left halfway through, and scrolling past
  // forty recommendations to find it is the work this removes. Still only above
  // a feed that arrived -- a consent sheet or a dismissed notice is not a feed.
  const liveFeed = settings.shelfOnFeed && reason === null && !gate.empty

  const items = useMemo(() => {
    if (!emptyFeed && !liveFeed) {
      return []
    }
    // Which home's entries belong here is filterHomeHistory's question, the one
    // the history sheet asks; see unfinishedForHome.
    return unfinishedForHome(bookmarks, home, SHELF_SIZE)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookmarks, bookmarks.length, emptyFeed, liveFeed, home])

  if (hidden || items.length === 0) {
    return null
  }

  return (
    <View className="border-b border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900">
      <View className="flex-row items-center justify-between px-4 pt-2">
        <View className="flex-row items-baseline gap-2">
          <NouText className="text-label font-semibold text-zinc-500 dark:text-zinc-400">
            {t('feedGate.shelfTitle')}
          </NouText>
          <NouText className="text-caption text-zinc-400 dark:text-zinc-500">{t('feedGate.shelfHint')}</NouText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('menus.close')}
          hitSlop={8}
          onPress={() => setHidden(true)}
        >
          <MaterialIcons name="close" size={16} color={tw('zinc-500')} />
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 10, gap: 10 }}
      >
        {items.map((entry) => {
          const total = Number(entry.duration) || 0
          const position = Number(entry.current) || 0
          const progress = total > 0 ? Math.min(100, Math.max(0, (position / total) * 100)) : 0
          const minutesLeft = total > 0 ? Math.max(1, Math.round((total - position) / 60)) : 0
          return (
            <Pressable
              key={entry.id}
              className="w-[124px]"
              accessibilityRole="button"
              accessibilityLabel={entry.title}
              onPress={() => updateUrl(resumeUrl(entry.url, entry))}
            >
              <View className="overflow-hidden rounded-lg">
                <RetryImage
                  source={entry.thumbnail || getThumbnail(entry.url)}
                  contentFit="cover"
                  style={{ height: 70, borderRadius: 8 }}
                />
                {total > 0 ? (
                  <View className="absolute bottom-0 left-0 right-0 h-1 overflow-hidden bg-gray-800">
                    <View className="h-full bg-red-600" style={{ width: `${progress}%` }} />
                  </View>
                ) : null}
              </View>
              <NouText className="mt-1 text-label leading-4" numberOfLines={2} ellipsizeMode="tail">
                {entry.title}
              </NouText>
              {minutesLeft > 0 ? (
                <NouText className="mt-0.5 text-caption text-zinc-500 dark:text-zinc-400">
                  {t('feedGate.shelfMinutesLeft', { value: minutesLeft })}
                </NouText>
              ) : null}
            </Pressable>
          )
        })}
      </ScrollView>
    </View>
  )
}
