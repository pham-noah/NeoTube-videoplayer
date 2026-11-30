import { useColorScheme, View, Pressable } from 'react-native'
import { memo, useState } from 'react'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { updateUrl, ui$ } from '@/states/ui'
import { NouText } from '../NouText'
import { clsx, isWeb, isIos, nIf } from '@/lib/utils'
import { getThumbnail } from '@/lib/page'
import { History, history$, snapshotEntry } from '@/states/history'
import { NouMenu, type Item } from '../menu/NouMenu'
import { bookmarks$, newBookmark } from '@/states/bookmarks'
import { library$ } from '@/states/library'
import { useValue } from '@legendapp/state/react'
import { getBookmarkKey, normalizeUrl } from '@/lib/url'
import { t } from 'i18next'
import { MaterialButton } from '../button/IconButtons'
import { share } from '@/lib/share'
import { RetryImage } from '../image/RetryImage'
import { withoutResumeTime } from '@/lib/last-playing'
import { remainingSeconds, isUnfinished, resumeUrl, formatTime, hasStarted } from '@/lib/watch-progress'
import { whenOptions, whenShape, type WhenShape } from '@/lib/history-when'
import { useTwColor } from '@/lib/theme'
import { RowActionSheet } from '../row/RowActionSheet'
import { SwipeRow } from '../row/SwipeRow'
import { showUndoToast } from '@/states/undo-toast'

const blurhash =
  '|rF?hV%2WCj[ayj[a|j[az_NaeWBj@ayfRayfQfQM{M|azj[azf6fQfQfQIpWXofj[ayj[j[fQayWCoeoeaya}j[ayfQa{oLj?j[WVj[ayayj[fQoff7azayj[ayj[j[ayofayayayj[fQj[ayayj[ayfjj[j[ayjuayj['

// The saved position, not the url: the url comes from player.getVideoUrl(),
// which carries no t param of its own, and the one YouTube does write is
// suffixed ('123s'), so reading it back as a number never worked.
//
// How far in counts as unfinished is lib/watch-progress's rule, shared with the
// shelf on the home page and the "Watching" filter, so a video cannot be
// resumable in one place and finished in another.
function getHistoryUrl({ url, current, duration }: History) {
  return resumeUrl(url, { current, duration })
}

function formatDuration(seconds: number) {
  return formatTime(seconds)
}

// One formatter per shape, built once: a history list can be a hundred rows.
const whenFormatters = new Map<WhenShape, Intl.DateTimeFormat>()

function formatWhen(timestamp: number) {
  const shape = whenShape(timestamp)
  try {
    let formatter = whenFormatters.get(shape)
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(undefined, whenOptions(shape))
      whenFormatters.set(shape, formatter)
    }
    return formatter.format(timestamp)
  } catch {
    return ''
  }
}

// What the row can say about itself: how much is left, or that there is nothing
// left. A video opened and abandoned in the first seconds is neither.
function formatLeft({ current, duration }: History) {
  if (!duration) {
    return ''
  }
  if (isUnfinished({ current, duration })) {
    return t('feedGate.shelfMinutesLeft', {
      value: Math.max(1, Math.round(remainingSeconds({ current, duration }) / 60)),
    })
  }
  // The same floor the library's watched/unwatched chip uses: a video opened
  // and left in the first seconds is not finished, it is untouched.
  return hasStarted({ current, duration }) ? t('history.finished') : ''
}

export const HistoryItem: React.FC<{ bookmark: History }> = memo(({ bookmark }) => {
  const tw = useTwColor()
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const iconColor = isDark ? tw('zinc-300') : tw('slate-600')
  const historyUrl = getHistoryUrl(bookmark)
  // The saved url carries a resume time, which the library must not keep.
  const starUrl = normalizeUrl(withoutResumeTime(bookmark.url))
  const starred = useValue(library$.urls).has(getBookmarkKey(starUrl))
  const [actionsOpen, setActionsOpen] = useState(false)

  const onPress = () => {
    updateUrl(historyUrl)
    ui$.assign({ historyModalOpen: false })
  }

  // Removing one entry used to be the only destructive action in the app with
  // no way back: "clear all" had an undo, the single row did not.
  const remove = () => {
    const removed = snapshotEntry(bookmark)
    history$.removeHistory(bookmark)
    showUndoToast(t('history.removed'), () => {
      if (removed) {
        history$.restoreHistory([removed])
      }
    })
  }

  // Finishing is the same write playback makes when the video ends -- current
  // becomes duration -- so the row, the Watching filter and the home shelf all
  // agree without a second notion of "done". Undo puts the old position back.
  const finish = () => {
    // A number, read now: the field on the row is live, so holding it would put
    // the observable back instead of the position it was at.
    const wasAt = Number(bookmark.current) || 0
    history$.markFinished(bookmark)
    showUndoToast(t('history.markedFinished'), () => history$.setProgress(bookmark, wasAt))
  }

  const menuItems: Item[] = [
    {
      label: starred ? t('menus.unstar') : t('menus.star'),
      icon: <MaterialIcons name={starred ? 'star' : 'star-outline'} size={18} color={iconColor} />,
      systemImage: starred ? 'star.slash' : 'star',
      handler: () =>
        bookmarks$.toggleBookmark(
          newBookmark({
            url: starUrl,
            title: bookmark.title,
            json: { thumbnail: bookmark.thumbnail },
          }),
        ),
    },
    ...(isIos
      ? []
      : [
          {
            label: t('menus.download'),
            icon: <MaterialIcons name="download" size={18} color={iconColor} />,
            systemImage: 'arrow.down.circle',
            handler: () => {
              ui$.toolsModalUrl.set(starUrl)
              ui$.toolsModalOpen.set(true)
              ui$.assign({ historyModalOpen: false })
            },
          },
        ]),
    {
      label: t('menus.share'),
      icon: <MaterialIcons name="share" size={18} color={iconColor} />,
      systemImage: 'square.and.arrow.up',
      handler: () => share(historyUrl),
    },
    // The swipe is the fast path; this is the path you can find without knowing
    // swipes exist. Only an unfinished video can be finished.
    ...(isUnfinished(bookmark)
      ? [
          {
            label: t('history.markFinished'),
            icon: <MaterialIcons name="check" size={18} color={iconColor} />,
            systemImage: 'checkmark.circle',
            handler: finish,
          },
        ]
      : []),
    {
      label: t('menus.remove'),
      icon: <MaterialIcons name="delete-outline" size={18} color={iconColor} />,
      systemImage: 'trash',
      handler: remove,
    },
  ]

  const progress = bookmark.duration > 0 ? Math.min(100, Math.max(0, (bookmark.current / bookmark.duration) * 100)) : 0
  // Same rule as the shelf on the home page and the "Watching" filter.
  const watching = isUnfinished(bookmark)

  return (
    <SwipeRow
      label={t('menus.remove')}
      onSwipe={remove}
      start={
        watching
          ? // Teal, not the app's usual blue: a positive action should not look
            // like navigation. The palette has no teal, so the one inline hex
            // lives here rather than in theme.ts for a single caller.
            { label: t('history.finished'), icon: 'check', color: '#0d9488', onSwipe: finish }
          : undefined
      }
    >
      <View className="flex-row my-2 overflow-hidden px-2">
        <View className="flex-row items-center">
          <Pressable
            className={clsx('w-[120px]')}
            onPress={onPress}
            onLongPress={() => setActionsOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={bookmark.title}
            accessibilityHint={t('a11y.rowActions')}
          >
            <RetryImage
              source={bookmark.thumbnail || getThumbnail(bookmark.url)}
              contentFit="cover"
              placeholder={{ blurhash }}
              style={{ height: 67.5, borderRadius: 8 }}
            />
            {nIf(
              bookmark.duration > 0,
              <View className="absolute bottom-0 left-0 right-0 h-1 bg-gray-800 rounded-b-lg overflow-hidden">
                <View className="h-full bg-red-600" style={{ width: `${progress}%` }} />
              </View>,
            )}
            {/* The duration goes on the thumbnail, where YouTube puts it, rather
                than in the title line: a row is scanned by its picture first. */}
            {nIf(
              bookmark.duration > 0,
              <View className="absolute bottom-2 right-2 rounded bg-black/75 px-1">
                <NouText className="text-[11px] text-white">{formatDuration(bookmark.duration)}</NouText>
              </View>,
            )}
          </Pressable>
        </View>
        <Pressable
          className="flex-1 ml-3"
          onPress={onPress}
          onLongPress={() => setActionsOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={bookmark.title}
          accessibilityHint={t('a11y.rowActions')}
        >
          <NouText className="leading-6" numberOfLines={3} ellipsizeMode="tail">
            {bookmark.title}
          </NouText>
          {/* The half-watched rows say so where the eye already is, instead of
              leaving it to be worked out from a thin red line on the picture.
              Beside it: when this was watched (the section header only gives the
              day) and what is left, so the row answers both questions without
              opening anything. */}
          <View className="mt-1 flex-row flex-wrap items-center gap-x-2">
            {nIf(
              watching,
              <View className="rounded-full bg-accent-600 px-2 py-0.5">
                <NouText className="text-[10px] font-semibold uppercase tracking-[0.08em] text-white">
                  {t('history.watching')}
                </NouText>
              </View>,
            )}
            <NouText className="text-[11px] text-zinc-500 dark:text-zinc-400">
              {[formatWhen(bookmark.updatedAt), formatLeft(bookmark)].filter(Boolean).join(' · ')}
            </NouText>
          </View>
        </Pressable>
        <View>
          <NouMenu
            trigger={isWeb ? <MaterialButton name="more-vert" size={20} /> : isIos ? 'ellipsis' : 'filled.MoreVert'}
            items={menuItems}
          />
        </View>
      </View>
      <RowActionSheet
        open={actionsOpen}
        onClose={() => setActionsOpen(false)}
        title={bookmark.title}
        items={menuItems}
      />
    </SwipeRow>
  )
})

HistoryItem.displayName = 'HistoryItem'
