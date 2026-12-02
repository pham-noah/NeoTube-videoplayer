import { Pressable, TextInput, View, useColorScheme } from 'react-native'
import { useState } from 'react'
import { useValue } from '@legendapp/state/react'
import MaterialIcons, { type MaterialIconsIconName } from '@react-native-vector-icons/material-icons'
import { t } from 'i18next'
import { blocklist$ } from '@/states/blocklist'
import type { BlocklistEntry, BlocklistKind } from '@/lib/blocklist'
import { clsx, nIf } from '@/lib/utils'
import { NouText } from '../NouText'
import { NouButton } from '../button/NouButton'
import { useTwColor } from '@/lib/theme'
import { dividerCls, surfaceCls } from '@/lib/colors'
import { GlassSwitch } from '../glass/GlassSwitch'
import { SettingsSection, iconWrapCls } from './settings/primitives'
import { MaterialButton } from '@/components/button/IconButtons'

const BlocklistRow: React.FC<{
  entry: BlocklistEntry
  kind: BlocklistKind
  isLast: boolean
}> = ({ entry, kind, isLast }) => {
  const tw = useTwColor()
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const toggle = () => {
    if (kind === 'channel') {
      blocklist$.toggleChannel(entry.id)
    } else {
      blocklist$.toggleKeyword(entry.id)
    }
  }
  const remove = () => {
    if (kind === 'channel') {
      blocklist$.deleteChannel(entry.id)
    } else {
      blocklist$.deleteKeyword(entry.id)
    }
  }

  return (
    <View className={clsx('flex-row items-center gap-3 px-gutter py-rowY', !isLast && dividerCls)}>
      <Pressable onPress={toggle} className="flex-1">
        <NouText
          className={clsx('font-medium', !entry.enabled && 'text-zinc-500 dark:text-zinc-500')}
          numberOfLines={1}
        >
          {entry.value}
        </NouText>
      </Pressable>
      {/* Same switch as every other settings row: the accent the user picked,
          not a platform blue, and the row is the only state the thumb mirrors. */}
      <Pressable
        onPress={toggle}
        accessibilityRole="switch"
        accessibilityState={{ checked: entry.enabled }}
        accessibilityLabel={entry.value}
      >
        <GlassSwitch value={entry.enabled} />
      </Pressable>
      <MaterialButton
        name="delete-outline"
        size={20}
        color={isDark ? tw('zinc-300') : tw('slate-600')}
        onPress={remove}
      />
    </View>
  )
}

const BlocklistSection: React.FC<{
  label: string
  placeholder: string
  empty: string
  note: string
  icon: MaterialIconsIconName
  kind: BlocklistKind
  entries: BlocklistEntry[]
}> = ({ label, placeholder, empty, note, icon, kind, entries }) => {
  const tw = useTwColor()
  const [value, setValue] = useState('')
  const colorScheme = useColorScheme()
  const isDark = colorScheme !== 'light'
  const add = () => {
    const id = kind === 'channel' ? blocklist$.addChannel(value) : blocklist$.addKeyword(value)
    if (id) {
      setValue('')
    }
  }

  return (
    <SettingsSection label={label}>
      <View className={surfaceCls}>
        <View className={clsx('flex-row items-center gap-3 px-gutter py-rowY', dividerCls)}>
          <View className={iconWrapCls}>
            <MaterialIcons name={icon} color={isDark ? tw('zinc-300') : tw('slate-600')} size={18} />
          </View>
          <TextInput
            value={value}
            onChangeText={setValue}
            onSubmitEditing={add}
            placeholder={placeholder}
            placeholderTextColor={isDark ? tw('zinc-500') : tw('slate-500')}
            className="min-h-11 flex-1 rounded-field border border-zinc-300 bg-zinc-50 px-3 text-body text-zinc-950 dark:border-zinc-800 dark:bg-zinc-950 dark:text-zinc-100"
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
          />
          <NouButton size="1" variant="outline" onPress={add} disabled={!value.trim()}>
            {t('settings.blocklist.add')}
          </NouButton>
        </View>

        <View className={clsx('flex-row gap-3 px-gutter py-rowY', entries.length > 0 && dividerCls)}>
          <MaterialIcons name="info-outline" color={isDark ? tw('zinc-400') : tw('slate-500')} size={18} />
          <NouText className="flex-1 text-label text-zinc-600 dark:text-zinc-400">{note}</NouText>
        </View>

        {nIf(
          entries.length === 0,
          <View className="px-4 py-5">
            <NouText className="text-label text-zinc-600 dark:text-zinc-400">{empty}</NouText>
          </View>,
        )}

        {entries.map((entry, index) => (
          <BlocklistRow key={entry.id} entry={entry} kind={kind} isLast={index === entries.length - 1} />
        ))}
      </View>
    </SettingsSection>
  )
}

export const SettingsBlocklistContent = () => {
  const blocklist = useValue(blocklist$)

  return (
    <View className="gap-6">
      <BlocklistSection
        label={t('settings.blocklist.channels')}
        placeholder={t('settings.blocklist.channelPlaceholder')}
        empty={t('settings.blocklist.emptyChannels')}
        note={t('settings.blocklist.channelsNote')}
        icon="account-circle"
        kind="channel"
        entries={blocklist.channels}
      />
      <BlocklistSection
        label={t('settings.blocklist.keywords')}
        placeholder={t('settings.blocklist.keywordPlaceholder')}
        empty={t('settings.blocklist.emptyKeywords')}
        note={t('settings.blocklist.keywordsNote')}
        icon="filter-alt"
        kind="keyword"
        entries={blocklist.keywords}
      />
    </View>
  )
}
