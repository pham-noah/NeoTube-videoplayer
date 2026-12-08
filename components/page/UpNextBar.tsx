import { Pressable, View } from 'react-native'
import { useState } from 'react'
import { useValue } from '@legendapp/state/react'
import { useTranslation } from 'react-i18next'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { NouText } from '../NouText'
import { RetryImage } from '../image/RetryImage'
import { getThumbnail, getVideoId } from '@/lib/page'
import { useTwColor } from '@/lib/theme'
import { cancelUpNext, getNextQueueUrl } from '@/lib/queue'
import { pressedCls } from '@/lib/colors'
import { queue$ } from '@/states/queue'
import { ui$ } from '@/states/ui'

/*
 * The queue has been able to play on by itself for a while, and nothing on a
 * watch page ever said so: a video ended, another one started, and the only way
 * to find out why was to open the queue sheet afterwards.
 *
 * This is the one line that answers "what happens next": the next entry's title,
 * where it sits in the run, and the sheet itself on a tap. The close button is
 * not "hide this strip" -- it cancels the automatic advance from this video, so
 * the strip and the behaviour cannot disagree.
 */
export function UpNextBar({ pageUrl }: { pageUrl: string }) {
  const { t } = useTranslation()
  const tw = useTwColor()
  const bookmarks = useValue(queue$.bookmarks)
  const [dismissedFor, setDismissedFor] = useState('')

  const videoId = getVideoId(pageUrl)
  // Reading the queue store directly: `bookmarks` above is what subscribes this
  // component to queue changes, and getNextQueueUrl reads the same store, so the
  // two cannot disagree.
  const nextUrl = getNextQueueUrl(pageUrl, { resumeUnrelated: true })
  const next = nextUrl ? bookmarks.find((entry) => entry.url === nextUrl) : undefined
  const index = next ? bookmarks.findIndex((entry) => entry.url === next.url) : -1

  if (!videoId || !next || index < 0 || dismissedFor === videoId) {
    return null
  }

  return (
    <View
      className="absolute bottom-3 left-3 right-3 flex-row items-center gap-3 rounded-xl border border-zinc-200 bg-white/95 p-2 pl-2 dark:border-zinc-700 dark:bg-zinc-900/95"
      style={{
        shadowColor: '#000',
        shadowOpacity: 0.22,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 6,
      }}
    >
      <Pressable
        className={`flex-1 flex-row items-center gap-3 rounded-lg ${pressedCls}`}
        accessibilityRole="button"
        accessibilityLabel={t('queue.upNextPosition', { index: index + 1, total: bookmarks.length })}
        onPress={() => ui$.queueModalOpen.set(true)}
      >
        <View className="overflow-hidden rounded-md">
          <RetryImage
            source={next.thumbnail || getThumbnail(next.url)}
            contentFit="cover"
            style={{ width: 56, height: 32 }}
          />
        </View>
        <View className="flex-1">
          <NouText className="text-caption text-zinc-500 dark:text-zinc-400">
            {t('queue.upNextPosition', { index: index + 1, total: bookmarks.length })}
          </NouText>
          <NouText className="text-label leading-4" numberOfLines={1} ellipsizeMode="tail">
            {next.title}
          </NouText>
        </View>
      </Pressable>
      <Pressable
        className={`h-9 w-9 items-center justify-center rounded-full ${pressedCls}`}
        accessibilityRole="button"
        accessibilityLabel={t('queue.upNextCancel')}
        onPress={() => {
          cancelUpNext(pageUrl)
          setDismissedFor(videoId)
        }}
      >
        <MaterialIcons name="close" size={18} color={tw('zinc-500')} />
      </Pressable>
    </View>
  )
}
