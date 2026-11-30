import { Pressable, View } from 'react-native'
import { useTranslation } from 'react-i18next'
import { useValue } from '@legendapp/state/react'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { NouText } from '../NouText'
import { NouButton } from '../button/NouButton'
import { NouLink } from '../link/NouLink'
import { useTwColor } from '@/lib/theme'
import { dismissFeedGate, feedGate$ } from '@/states/feed-gate'
import { feedGateReason } from '@/lib/feed-gate'
import { SIGN_IN_FAQ_URL } from '@/lib/help'
import { ui$ } from '@/states/ui'

const HISTORY_URL = 'https://www.youtube.com/feed/history'

/*
 * The feed's dead ends, said out loud.
 *
 * Dismissing YouTube's cookie sheet without personalisation leaves a home page
 * with no recommendations at all -- the same blank screen a failed load gives.
 * Signed out is a different dead end wearing the same face: YouTube's own card
 * says history is off, so repeating that card sent people to a settings page for
 * an account the page was not signed into. Each case now says the one thing that
 * is actually true of it, and offers the step that fixes it.
 */
export function FeedGateNotice({ onConsent }: { onConsent: (choice: 'accept' | 'reject') => void }) {
  const { t } = useTranslation()
  const tw = useTwColor()
  const gate = useValue(feedGate$)

  const reason = feedGateReason(gate)
  if (!reason) {
    return null
  }

  const consent = reason === 'consent'
  const icon = { consent: 'cookie', 'signed-out': 'login', history: 'history', empty: 'info-outline' }[reason]
  const title = {
    consent: t('feedGate.consentTitle'),
    'signed-out': t('feedGate.signedOutTitle'),
    history: t('feedGate.emptyTitle'),
    empty: t('feedGate.blankTitle'),
  }[reason]
  const body = {
    consent: t('feedGate.consentBody'),
    'signed-out': t('feedGate.signedOutBody'),
    history: t('feedGate.emptyBody'),
    empty: t('feedGate.blankBody'),
  }[reason]

  return (
    <View className="gap-2 border-b border-zinc-200 bg-zinc-100 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900">
      <View className="flex-row items-start gap-3">
        <MaterialIcons name={icon as any} size={18} color={tw('zinc-500')} />
        <View className="flex-1">
          <NouText className="text-sm font-medium">{title}</NouText>
          <NouText className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">{body}</NouText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('menus.close')}
          hitSlop={8}
          onPress={dismissFeedGate}
        >
          <MaterialIcons name="close" size={18} color={tw('zinc-500')} />
        </Pressable>
      </View>
      {consent ? (
        <View className="flex-row items-center gap-2">
          <NouButton size="1" variant="outline" onPress={() => onConsent('reject')}>
            {t('feedGate.reject')}
          </NouButton>
          <NouButton size="1" onPress={() => onConsent('accept')}>
            {t('feedGate.accept')}
          </NouButton>
        </View>
      ) : null}
      {reason === 'signed-out' ? (
        <View className="flex-row items-center gap-4">
          <NouButton size="1" onPress={() => ui$.cookieModalOpen.set(true)}>
            {t('settings.injectCookieAction')}
          </NouButton>
          <NouLink href={SIGN_IN_FAQ_URL} className="text-sm text-blue-600 underline dark:text-blue-400">
            {t('settings.cookieFaq')}
          </NouLink>
        </View>
      ) : null}
      {reason === 'history' ? (
        <View className="flex-row items-center gap-4">
          <NouLink href={HISTORY_URL} className="text-sm text-blue-600 underline dark:text-blue-400">
            {t('feedGate.openHistory')}
          </NouLink>
        </View>
      ) : null}
    </View>
  )
}
