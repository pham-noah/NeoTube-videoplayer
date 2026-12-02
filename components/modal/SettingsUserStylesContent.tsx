import { useState } from 'react'
import { Platform, Pressable, ScrollView, TextInput, View, useColorScheme } from 'react-native'
import MaterialIcons from '@react-native-vector-icons/material-icons'
import { getDocumentAsync } from 'expo-document-picker'
import { useValue } from '@legendapp/state/react'
import { t } from 'i18next'
import { confirmAsync } from '@/lib/confirm'
import { BaseFullScreenModal } from './BaseFullScreenModal'
import { NouText } from '../NouText'
import { clsx, isWeb, nIf } from '@/lib/utils'
import {
  buildUserScriptExecutionSource,
  parseUserscriptMetadata,
  stripUserscriptMetadata,
  type CustomUserScript,
  type CustomUserStyle,
  type UserScriptRunAt,
} from '@/lib/user-styles'
import { useKeyboardHeight } from '@/lib/hooks/useKeyboardHeight'
import { userStyles$ } from '@/states/user-styles'
import { ui$ } from '@/states/ui'
import { showToast } from '@/lib/toast'
import { NouButton } from '../button/NouButton'
import { MaterialButton } from '../button/IconButtons'
import { useTwColor } from '@/lib/theme'
import { dividerCls, onAccent, statusColor, surfaceCls } from '@/lib/colors'
import { SettingsToggleRow } from './settings/primitives'
import { GlassSwitch } from '../glass/GlassSwitch'

// One label style for every subheader in this tab: the caption step of the type
// scale, never a 700-weight 11px with 0.2em tracking, which read as a different
// typeface from the labels on the pages next to it.
const subheaderCls = 'mb-3 text-label font-semibold text-zinc-600 dark:text-zinc-400'
const rowCls = 'px-gutter py-rowY'
const rowBorderCls = dividerCls
const textInputCls =
  'rounded-field border border-zinc-300 dark:border-zinc-800 bg-black/[0.04] dark:bg-white/[0.06] px-4 py-4 text-body text-zinc-900 dark:text-white'
// The full screen editors trade the labelled, roomy fields of the sidebar for a
// single compact name row, so the code area keeps the rest of the screen.
const nameInputCls =
  'rounded-field border border-zinc-300 dark:border-zinc-800 bg-black/[0.04] dark:bg-white/[0.06] px-4 py-3 text-body text-zinc-900 dark:text-white'
const editorLabelCls = subheaderCls

const runAtOf = (early: boolean): UserScriptRunAt => (early ? 'document-start' : 'document-end')

type DraftState = {
  id: string | null
  name: string
  enabled: boolean
  css: string
}

const createDraft = (style?: CustomUserStyle | null): DraftState => {
  if (!style) {
    return {
      id: null,
      name: '',
      enabled: true,
      css: '',
    }
  }

  return {
    id: style.id,
    name: style.name,
    enabled: style.enabled,
    css: style.css,
  }
}

async function readPickedCss() {
  const result = await getDocumentAsync({
    type: ['text/css', 'text/plain'],
    copyToCacheDirectory: true,
    multiple: false,
  })
  if (result.canceled || !result.assets?.[0]) {
    return ''
  }

  const response = await fetch(result.assets[0].uri)
  return response.text()
}

type ScriptDraftState = {
  id: string | null
  name: string
  enabled: boolean
  pinToHeader: boolean
  runAt: UserScriptRunAt
  js: string
}

const createScriptDraft = (script?: CustomUserScript | null): ScriptDraftState => {
  if (!script) {
    return {
      id: null,
      name: '',
      enabled: true,
      pinToHeader: false,
      runAt: 'document-end',
      js: '',
    }
  }

  return {
    id: script.id,
    name: script.name,
    enabled: script.enabled,
    pinToHeader: script.pinToHeader,
    runAt: script.runAt,
    js: script.js,
  }
}

async function readPickedScript() {
  const result = await getDocumentAsync({
    type: ['text/javascript', 'application/javascript', 'text/plain'],
    copyToCacheDirectory: true,
    multiple: false,
  })
  if (result.canceled || !result.assets?.[0]) {
    return ''
  }

  const response = await fetch(result.assets[0].uri)
  return response.text()
}

export const SettingsUserStylesContent = () => {
  const tw = useTwColor()
  const isDark = useColorScheme() !== 'light'
  const customStyles = useValue(userStyles$.customStyles)
  const customScripts = useValue(userStyles$.customScripts).filter((script): script is CustomUserScript =>
    Boolean(script),
  )
  const [draft, setDraft] = useState<DraftState | null>(null)
  const [scriptDraft, setScriptDraft] = useState<ScriptDraftState | null>(null)
  // While the code editor has focus the name and toggles are just chrome in the
  // way, so they fold away and the editor rises to sit right under the header.
  const [codeFocused, setCodeFocused] = useState(false)
  const keyboardHeight = useKeyboardHeight()
  const codeExpanded = codeFocused && keyboardHeight > 0
  const hasStyles = customStyles.length > 0
  const hasScripts = customScripts.length > 0

  const closeDraft = () => {
    setCodeFocused(false)
    setDraft(null)
  }
  const closeScriptDraft = () => {
    setCodeFocused(false)
    setScriptDraft(null)
  }

  const onImportScript = async () => {
    try {
      const source = await readPickedScript()
      if (!source) {
        return
      }
      const metadata = parseUserscriptMetadata(source)
      const js = stripUserscriptMetadata(source) || source
      setScriptDraft((value) =>
        value ? { ...value, name: value.name || metadata.name, runAt: metadata.runAt, js } : value,
      )
    } catch (error) {
      console.warn('[SettingsUserStylesContent] failed to import script', error)
      showToast(t('settings.userStyles.scripts.importFailed'))
    }
  }

  const onRunScript = () => {
    if (!scriptDraft?.js.trim()) {
      showToast(t('settings.userStyles.scripts.validation.js'))
      return
    }

    const webview = ui$.webview.get()
    if (!webview) {
      showToast(t('settings.userStyles.scripts.noActiveTab'))
      return
    }

    const wrapped = buildUserScriptExecutionSource(scriptDraft)
    Promise.resolve(webview.executeJavaScript(wrapped))
      .then(() => showToast(t('settings.userStyles.scripts.runComplete')))
      .catch(() => showToast(t('settings.userStyles.scripts.runFailed')))
  }

  const onSaveScript = () => {
    if (!scriptDraft) {
      return
    }

    if (!scriptDraft.js.trim()) {
      showToast(t('settings.userStyles.scripts.validation.js'))
      return
    }

    const input = {
      name: scriptDraft.name.trim(),
      enabled: scriptDraft.enabled,
      pinToHeader: scriptDraft.pinToHeader,
      runAt: scriptDraft.runAt,
      js: scriptDraft.js,
    }

    if (scriptDraft.id) {
      userStyles$.updateCustomScript(scriptDraft.id, input)
    } else {
      userStyles$.addCustomScript(input)
    }

    closeScriptDraft()
  }

  const onImportCss = async () => {
    try {
      const css = await readPickedCss()
      if (!css) {
        return
      }
      setDraft((value) => (value ? { ...value, css } : value))
    } catch (error) {
      console.warn('[SettingsUserStylesContent] failed to import css', error)
      showToast(t('settings.userStyles.importFailed'))
    }
  }

  const onSave = () => {
    if (!draft) {
      return
    }

    if (!draft.css.trim()) {
      showToast(t('settings.userStyles.validation.css'))
      return
    }

    const input = {
      name: draft.name.trim(),
      enabled: draft.enabled,
      css: draft.css,
    }

    if (draft.id) {
      userStyles$.updateCustomStyle(draft.id, input)
    } else {
      userStyles$.addCustomStyle(input)
    }

    closeDraft()
  }

  return (
    <View className="pb-4">
      {isWeb && (draft || scriptDraft) ? null : (
        <>
          <View>
            <View className="mb-3 flex-row items-center justify-between">
              <NouText className={subheaderCls}>{t('settings.userStyles.custom.label')}</NouText>
              <NouButton variant="soft" size="1" onPress={() => setDraft(createDraft())}>
                <MaterialIcons name="add" color={tw('indigo-500')} size={18} />
                <NouText className="text-xs font-semibold text-accent-600 dark:text-accent-300">
                  {t('settings.userStyles.add')}
                </NouText>
              </NouButton>
            </View>
            <View className={surfaceCls}>
              {!hasStyles ? (
                <View className="items-center justify-center px-6 py-10">
                  <View className="h-12 w-12 items-center justify-center rounded-2xl bg-zinc-200 dark:bg-zinc-950">
                    <MaterialIcons name="brush" color={tw('zinc-700')} size={24} />
                  </View>
                  <NouText className="mt-4 text-center text-sm leading-6 text-zinc-600 dark:text-zinc-500">
                    {t('settings.userStyles.custom.empty')}
                  </NouText>
                </View>
              ) : null}
              {customStyles.map((style, index) => (
                <Pressable
                  key={style.id}
                  onPress={() => setDraft(createDraft(style))}
                  className={clsx(
                    rowCls,
                    'flex-row items-center justify-between active:bg-zinc-200/50 dark:active:bg-zinc-800/50',
                    index !== customStyles.length - 1 && rowBorderCls,
                  )}
                >
                  <View className="flex-1 pr-4">
                    <NouText
                      className={clsx('font-medium', !style.enabled && 'text-zinc-500 dark:text-zinc-400')}
                      numberOfLines={1}
                    >
                      {style.name}
                    </NouText>
                  </View>
                  <View {...(isWeb ? { onClick: (e: { stopPropagation: () => void }) => e.stopPropagation() } : {})}>
                    <Pressable
                      onPress={() => userStyles$.toggleCustomStyle(style.id)}
                      accessibilityRole="switch"
                      accessibilityState={{ checked: style.enabled }}
                      accessibilityLabel={style.name}
                    >
                      <GlassSwitch value={style.enabled} />
                    </Pressable>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>

          <View className="mt-10">
            <View className="mb-3 flex-row items-center justify-between">
              <NouText className={subheaderCls}>{t('settings.userStyles.scripts.label')}</NouText>
              <NouButton variant="soft" size="1" onPress={() => setScriptDraft(createScriptDraft())}>
                <MaterialIcons name="add" color={tw('indigo-500')} size={18} />
                <NouText className="text-xs font-semibold text-accent-600 dark:text-accent-300">
                  {t('settings.userStyles.scripts.add')}
                </NouText>
              </NouButton>
            </View>
            <View className={surfaceCls}>
              {!hasScripts ? (
                <View className="items-center justify-center px-6 py-10">
                  <View className="h-12 w-12 items-center justify-center rounded-2xl bg-zinc-200 dark:bg-zinc-950">
                    <MaterialIcons name="code" color={tw('zinc-700')} size={24} />
                  </View>
                  <NouText className="mt-4 text-center text-sm leading-6 text-zinc-600 dark:text-zinc-500">
                    {t('settings.userStyles.scripts.empty')}
                  </NouText>
                </View>
              ) : null}
              {customScripts.map((script, index) => (
                <Pressable
                  key={script.id}
                  onPress={() => setScriptDraft(createScriptDraft(script))}
                  className={clsx(
                    rowCls,
                    'flex-row items-center justify-between active:bg-zinc-200/50 dark:active:bg-zinc-800/50',
                    index !== customScripts.length - 1 && rowBorderCls,
                  )}
                >
                  <View className="flex-1 pr-4">
                    <NouText
                      className={clsx('font-medium', !script.enabled && 'text-zinc-500 dark:text-zinc-400')}
                      numberOfLines={1}
                    >
                      {script.name}
                    </NouText>
                    {nIf(
                      script.runAt === 'document-start',
                      <NouText className="mt-0.5 text-xs text-zinc-600 dark:text-zinc-500">
                        {t('settings.userStyles.scripts.runAtStartBadge')}
                      </NouText>,
                    )}
                  </View>
                  {nIf(
                    script.pinToHeader,
                    <MaterialIcons
                      name="push-pin"
                      color={script.enabled ? tw('indigo-400') : tw('zinc-500')}
                      size={18}
                      style={{ marginRight: 12 }}
                    />,
                  )}
                  <View {...(isWeb ? { onClick: (e: { stopPropagation: () => void }) => e.stopPropagation() } : {})}>
                    <Pressable
                      onPress={() => userStyles$.toggleCustomScript(script.id)}
                      accessibilityRole="switch"
                      accessibilityState={{ checked: script.enabled }}
                      accessibilityLabel={script.name}
                    >
                      <GlassSwitch value={script.enabled} />
                    </Pressable>
                  </View>
                </Pressable>
              ))}
            </View>
          </View>
        </>
      )}

      {draft ? (
        isWeb ? (
          <View className="pb-4">
            <View>
              <View className="flex-row items-center gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-accent-600/10">
                  <MaterialIcons name="auto-fix-high" color={tw('indigo-400')} size={20} />
                </View>
                <NouText className="text-xl font-bold tracking-tight">
                  {draft.id ? t('settings.userStyles.editTitle') : t('settings.userStyles.addTitle')}
                </NouText>
              </View>

              <View className="mt-8">
                <NouText className="mb-2 px-1 text-label font-semibold text-zinc-600 dark:text-zinc-400">
                  {t('settings.userStyles.nameLabel')}
                </NouText>
                <TextInput
                  className={textInputCls}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={(name) => setDraft((value) => (value ? { ...value, name } : value))}
                  placeholder={t('settings.userStyles.namePlaceholder')}
                  placeholderTextColor={tw('zinc-500')}
                  value={draft.name}
                />
              </View>

              <View className="mt-6">
                <NouText className="mb-2 px-1 text-label font-semibold text-zinc-600 dark:text-zinc-400">CSS</NouText>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  className="rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <TextInput
                    className="min-h-[300px] p-4 text-xs text-zinc-900 dark:text-white"
                    autoCapitalize="none"
                    autoCorrect={false}
                    multiline
                    onChangeText={(css) => setDraft((value) => (value ? { ...value, css } : value))}
                    placeholder={`body {\n  font-size: 18px;\n}`}
                    placeholderTextColor={tw('zinc-500')}
                    style={{
                      textAlignVertical: 'top',
                      fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
                      minWidth: 800,
                    }}
                    value={draft.css}
                  />
                </ScrollView>
              </View>

              <View className="mt-10 flex-row items-center justify-between gap-4">
                <View className="flex-row items-center gap-2">
                  <NouButton variant="outline" size="1" onPress={closeDraft}>
                    {t('buttons.cancel')}
                  </NouButton>
                  <MaterialButton name="folder-open" size={20} onPress={onImportCss} />
                  {draft.id ? (
                    <MaterialButton
                      name="delete-outline"
                      size={20}
                      color={statusColor('danger', isDark)}
                      onPress={() => {
                        void confirmAsync(t('menus.remove'), t('settings.userStyles.deleteConfirm'), {
                          ok: t('buttons.remove'),
                        }).then((confirmed) => {
                          if (!confirmed) return
                          userStyles$.deleteCustomStyle(draft.id!)
                          closeDraft()
                        })
                      }}
                    />
                  ) : null}
                </View>
                <NouButton onPress={onSave}>{t('buttons.save')}</NouButton>
              </View>
            </View>
          </View>
        ) : (
          <BaseFullScreenModal
            title={draft.id ? t('settings.userStyles.editTitle') : t('settings.userStyles.addTitle')}
            icon="auto-fix-high"
            onClose={closeDraft}
            actions={
              <>
                <MaterialButton name="folder-open" size={20} onPress={onImportCss} />
                {draft.id ? (
                  <MaterialButton
                    name="delete-outline"
                    size={20}
                    color={statusColor('danger', isDark)}
                    onPress={() => {
                      void confirmAsync(t('menus.remove'), t('settings.userStyles.deleteConfirm'), {
                        ok: t('buttons.remove'),
                      }).then((confirmed) => {
                        if (!confirmed) return
                        userStyles$.deleteCustomStyle(draft.id!)
                        closeDraft()
                      })
                    }}
                  />
                ) : null}
                <NouButton size="1" onPress={onSave}>
                  {t('buttons.save')}
                </NouButton>
              </>
            }
          >
            <View className="flex-1 px-4 pb-4 pt-4">
              {nIf(
                !codeExpanded,
                <TextInput
                  className={nameInputCls}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={(name) => setDraft((value) => (value ? { ...value, name } : value))}
                  placeholder={t('settings.userStyles.namePlaceholder')}
                  placeholderTextColor={tw('zinc-500')}
                  value={draft.name}
                />,
              )}

              <NouText className={clsx(editorLabelCls, codeExpanded && 'mt-0')}>CSS</NouText>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="flex-1 rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                contentContainerStyle={{ flexGrow: 1 }}
                keyboardShouldPersistTaps="handled"
              >
                <TextInput
                  className="flex-1 p-4 text-xs text-zinc-900 dark:text-white"
                  autoCapitalize="none"
                  autoCorrect={false}
                  multiline
                  onFocus={() => setCodeFocused(true)}
                  onBlur={() => setCodeFocused(false)}
                  onChangeText={(css) => setDraft((value) => (value ? { ...value, css } : value))}
                  placeholder={`body {\n  font-size: 18px;\n}`}
                  placeholderTextColor={tw('zinc-500')}
                  style={{
                    textAlignVertical: 'top',
                    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
                    minWidth: 800,
                  }}
                  value={draft.css}
                />
              </ScrollView>
            </View>
          </BaseFullScreenModal>
        )
      ) : null}

      {scriptDraft ? (
        isWeb ? (
          <View className="pb-4">
            <View>
              <View className="flex-row items-center gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-xl bg-accent-600/10">
                  <MaterialIcons name="code" color={tw('indigo-400')} size={20} />
                </View>
                <NouText className="text-xl font-bold tracking-tight">
                  {scriptDraft.id
                    ? t('settings.userStyles.scripts.editTitle')
                    : t('settings.userStyles.scripts.addTitle')}
                </NouText>
              </View>

              <View className="mt-8">
                <NouText className="mb-2 px-1 text-label font-semibold text-zinc-600 dark:text-zinc-400">
                  {t('settings.userStyles.nameLabel')}
                </NouText>
                <TextInput
                  className={textInputCls}
                  autoCapitalize="none"
                  autoCorrect={false}
                  onChangeText={(name) => setScriptDraft((value) => (value ? { ...value, name } : value))}
                  placeholder={t('settings.userStyles.scripts.namePlaceholder')}
                  placeholderTextColor={tw('zinc-500')}
                  value={scriptDraft.name}
                />
              </View>

              <View className={clsx(surfaceCls, 'mt-6 overflow-hidden')}>
                <SettingsToggleRow
                  label={t('settings.userStyles.scripts.pinToHeader')}
                  description={t('settings.userStyles.scripts.pinToHeaderHint')}
                  value={scriptDraft.pinToHeader}
                  onPress={() =>
                    setScriptDraft((value) => (value ? { ...value, pinToHeader: !value.pinToHeader } : value))
                  }
                />
                <SettingsToggleRow
                  label={t('settings.userStyles.scripts.runAtStart')}
                  // The desktop webview only gets the content script on dom-ready, so
                  // there is no earlier slot to offer yet.
                  description={t('settings.userStyles.scripts.runAtStartDesktopHint')}
                  value={scriptDraft.runAt === 'document-start'}
                  onPress={() =>
                    setScriptDraft((value) =>
                      value ? { ...value, runAt: runAtOf(value.runAt !== 'document-start') } : value,
                    )
                  }
                  disabled
                  isLast
                />
              </View>

              <View className="mt-6">
                <View className="mb-2 flex-row items-center justify-between px-1">
                  <NouText className="text-label font-semibold text-zinc-600 dark:text-zinc-400">JavaScript</NouText>
                  <NouButton size="1" onPress={onRunScript}>
                    <MaterialIcons name="play-arrow" color={onAccent} size={16} />
                    <NouText className="text-xs font-semibold" style={{ color: onAccent }}>
                      {t('settings.userStyles.scripts.run')}
                    </NouText>
                  </NouButton>
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  className="rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                >
                  <TextInput
                    className="p-4 text-xs text-zinc-900 dark:text-white"
                    autoCapitalize="none"
                    autoCorrect={false}
                    multiline
                    scrollEnabled
                    onChangeText={(js) => setScriptDraft((value) => (value ? { ...value, js } : value))}
                    placeholder={`document.title = 'noutube'`}
                    placeholderTextColor={tw('zinc-500')}
                    style={{
                      height: 300,
                      textAlignVertical: 'top',
                      fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
                      minWidth: 800,
                    }}
                    value={scriptDraft.js}
                  />
                </ScrollView>
              </View>

              <View className="mt-10 flex-row items-center justify-between gap-4">
                <View className="flex-row items-center gap-2">
                  <NouButton variant="outline" size="1" onPress={closeScriptDraft}>
                    {t('buttons.cancel')}
                  </NouButton>
                  <MaterialButton name="folder-open" size={20} onPress={onImportScript} />
                  {scriptDraft.id ? (
                    <MaterialButton
                      name="delete-outline"
                      size={20}
                      color={statusColor('danger', isDark)}
                      onPress={() => {
                        void confirmAsync(t('menus.remove'), t('settings.userStyles.scripts.deleteConfirm'), {
                          ok: t('buttons.remove'),
                        }).then((confirmed) => {
                          if (!confirmed) return
                          userStyles$.deleteCustomScript(scriptDraft.id!)
                          closeScriptDraft()
                        })
                      }}
                    />
                  ) : null}
                </View>
                <NouButton onPress={onSaveScript}>{t('buttons.save')}</NouButton>
              </View>
            </View>
          </View>
        ) : (
          <BaseFullScreenModal
            title={
              scriptDraft.id ? t('settings.userStyles.scripts.editTitle') : t('settings.userStyles.scripts.addTitle')
            }
            icon="code"
            onClose={closeScriptDraft}
            actions={
              <>
                <MaterialButton name="folder-open" size={20} onPress={onImportScript} />
                {scriptDraft.id ? (
                  <MaterialButton
                    name="delete-outline"
                    size={20}
                    color={statusColor('danger', isDark)}
                    onPress={() => {
                      void confirmAsync(t('menus.remove'), t('settings.userStyles.scripts.deleteConfirm'), {
                        ok: t('buttons.remove'),
                      }).then((confirmed) => {
                        if (!confirmed) return
                        userStyles$.deleteCustomScript(scriptDraft.id!)
                        closeScriptDraft()
                      })
                    }}
                  />
                ) : null}
                <NouButton size="1" onPress={onSaveScript}>
                  {t('buttons.save')}
                </NouButton>
              </>
            }
          >
            <View className="flex-1 px-4 pb-4 pt-4">
              {nIf(
                !codeExpanded,
                <>
                  <TextInput
                    className={nameInputCls}
                    autoCapitalize="none"
                    autoCorrect={false}
                    onChangeText={(name) => setScriptDraft((value) => (value ? { ...value, name } : value))}
                    placeholder={t('settings.userStyles.scripts.namePlaceholder')}
                    placeholderTextColor={tw('zinc-500')}
                    value={scriptDraft.name}
                  />

                  <View className={clsx(surfaceCls, 'mt-3 overflow-hidden')}>
                    <SettingsToggleRow
                      label={t('settings.userStyles.scripts.pinToHeader')}
                      description={t('settings.userStyles.scripts.pinToHeaderHint')}
                      value={scriptDraft.pinToHeader}
                      onPress={() =>
                        setScriptDraft((value) => (value ? { ...value, pinToHeader: !value.pinToHeader } : value))
                      }
                    />
                    <SettingsToggleRow
                      label={t('settings.userStyles.scripts.runAtStart')}
                      description={t('settings.userStyles.scripts.runAtStartHint')}
                      value={scriptDraft.runAt === 'document-start'}
                      onPress={() =>
                        setScriptDraft((value) =>
                          value ? { ...value, runAt: runAtOf(value.runAt !== 'document-start') } : value,
                        )
                      }
                      isLast
                    />
                  </View>
                </>,
              )}

              <View className={clsx('mb-2 flex-row items-center justify-between px-1', !codeExpanded && 'mt-4')}>
                <NouText className="text-label font-semibold text-zinc-600 dark:text-zinc-400">JavaScript</NouText>
                <Pressable
                  onPress={onRunScript}
                  className="h-8 flex-row items-center gap-1.5 rounded-lg bg-accent-600 px-3 active:bg-accent-700"
                >
                  <MaterialIcons name="play-arrow" color="white" size={16} />
                  <NouText className="text-xs font-semibold" style={{ color: 'white' }}>
                    {t('settings.userStyles.scripts.run')}
                  </NouText>
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                className="flex-1 rounded-2xl border border-zinc-300 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                contentContainerStyle={{ flexGrow: 1 }}
                keyboardShouldPersistTaps="handled"
              >
                <TextInput
                  className="flex-1 p-4 text-xs text-zinc-900 dark:text-white"
                  autoCapitalize="none"
                  autoCorrect={false}
                  multiline
                  scrollEnabled
                  onFocus={() => setCodeFocused(true)}
                  onBlur={() => setCodeFocused(false)}
                  onChangeText={(js) => setScriptDraft((value) => (value ? { ...value, js } : value))}
                  placeholder={`document.title = 'noutube'`}
                  placeholderTextColor={tw('zinc-500')}
                  style={{
                    textAlignVertical: 'top',
                    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
                    minWidth: 800,
                  }}
                  value={scriptDraft.js}
                />
              </ScrollView>
            </View>
          </BaseFullScreenModal>
        )
      ) : null}
    </View>
  )
}
