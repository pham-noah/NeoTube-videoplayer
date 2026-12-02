import { Pressable, View } from 'react-native'
import { t } from 'i18next'
import { actionPositive, pressedCls } from '@/lib/colors'
import { NouText } from '../NouText'
import { RetryImage } from '../image/RetryImage'
import { getThumbnail } from '@/lib/page'
import { updateUrl, ui$ } from '@/states/ui'
import { history$, snapshotEntry, type History } from '@/states/history'
import { formatTime, progressPercent, remainingSeconds, resumeUrl } from '@/lib/watch-progress'
import { SwipeRow } from '../row/SwipeRow'
import { showUndoToast } from '@/states/undo-toast'
import { clsx } from '@/lib/utils'

/*
 * The history sheet opens on a list you have to search, even though the app
 * already knows the one video worth opening: the newest thing you stopped in
 * the middle of. It sits above the list, and it is the same rule the rows, the
 * Watching tab and the home shelf use -- if it is offered here, it is offered
 * there too.
 *
 * Tapping anywhere resumes; the "Resume" label is what says so to a thumb that
 * has not learned the card yet. The card is the first row of the sheet, so it
 * answers to the same two swipes the rows below it do: finish it, or drop it.
 */
export const ContinueCard = ({ bookmark }: { bookmark: History }) => {
  const resume = () => {
    updateUrl(resumeUrl(bookmark.url, bookmark))
    ui$.historyModalOpen.set(false)
  }

  const remove = () => {
    const removed = snapshotEntry(bookmark)
    history$.removeHistory(bookmark)
    showUndoToast(t('history.removed'), () => {
      if (removed) {
        history$.restoreHistory([removed])
      }
    })
  }

  const finish = () => {
    // A number, read now: the field on the row is live, so holding it would
    // put the observable back instead of the position it was at.
    const wasAt = Number(bookmark.current) || 0
    history$.markFinished(bookmark)
    showUndoToast(t('history.markedFinished'), () => history$.setProgress(bookmark, wasAt))
  }

  const progress = progressPercent(bookmark)
  const minutesLeft = Math.max(1, Math.round(remainingSeconds(bookmark) / 60))

  return (
    <SwipeRow
      label={t('menus.remove')}
      onSwipe={remove}
      start={{ label: t('history.finished'), icon: 'check', color: actionPositive, onSwipe: finish }}
    >
      <Pressable
        onPress={resume}
        accessibilityRole="button"
        accessibilityLabel={t('a11y.resumeVideo', { title: bookmark.title })}
        accessibilityHint={t('history.cardMeta', {
          position: formatTime(bookmark.current),
          total: formatTime(bookmark.duration),
          minutes: minutesLeft,
        })}
        className={clsx(
          // rounded-2xl, not the card token: this card is 260px wide inside a
          // horizontal shelf, and radius 24 would eat its corners.
          'mx-2 mb-1 rounded-2xl border border-accent-600/40 bg-accent-600/[0.07] p-2',
          pressedCls,
        )}
      >
        <View className="relative overflow-hidden rounded-xl">
          <RetryImage
            source={bookmark.thumbnail || getThumbnail(bookmark.url, 'card')}
            contentFit="cover"
            style={{ width: '100%', aspectRatio: 16 / 9 }}
          />
          {/* Where you are in it, drawn on the picture the way the row does it,
            so the card and the list below agree at a glance. */}
          <View className="absolute bottom-0 left-0 right-0 h-1 bg-black/60">
            <View className="h-full bg-red-600" style={{ width: `${progress}%` }} />
          </View>
          <View className="absolute bottom-2 right-2 rounded bg-black/75 px-1">
            <NouText className="text-caption tabular-nums text-white">{formatTime(bookmark.duration)}</NouText>
          </View>
        </View>
        <View className="mt-2 flex-row items-end">
          <View className="flex-1 pr-3">
            <NouText className="text-label font-semibold text-accent-600 dark:text-accent-300">
              {t('history.continueWatching')}
            </NouText>
            <NouText className="mt-0.5 leading-5" numberOfLines={2} ellipsizeMode="tail">
              {bookmark.title}
            </NouText>
            <NouText className="mt-0.5 text-caption text-zinc-500 dark:text-zinc-400">
              {t('history.cardMeta', {
                position: formatTime(bookmark.current),
                total: formatTime(bookmark.duration),
                minutes: minutesLeft,
              })}
            </NouText>
          </View>
          <View className="rounded-full bg-accent-600 px-3 py-1.5">
            <NouText className="text-label font-semibold text-white">{t('history.resume')}</NouText>
          </View>
        </View>
      </Pressable>
    </SwipeRow>
  )
}
