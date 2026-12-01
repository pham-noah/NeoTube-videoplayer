import { Alert } from 'react-native'
import { t } from 'i18next'
import { isWeb } from './utils'

/*
 * `Alert` is react-native-web's `class Alert { static alert() {} }` -- a no-op.
 * A dialog asked for through Alert therefore did nothing at all on the desktop
 * renderer, the web build and the extension: the delete button in the user-style
 * editor was the same as a disabled one, with no feedback either way. Everything
 * that needs a yes or no goes through here, and the labels come from the locale
 * like every other button in the app.
 */
type ConfirmLabels = { cancel?: string; ok?: string }

export const confirmAsync = (title: string, message: string, labels: ConfirmLabels = {}) =>
  new Promise<boolean>((resolve) => {
    const ok = labels.ok ?? t('buttons.confirm')
    const cancel = labels.cancel ?? t('buttons.cancel')

    if (isWeb) {
      resolve(window.confirm(`${title}\n\n${message}`))
      return
    }

    Alert.alert(title, message, [
      { text: cancel, style: 'cancel', onPress: () => resolve(false) },
      { text: ok, onPress: () => resolve(true) },
    ])
  })

export const showConfirm = (title: string, message: string, onOk: () => void, labels: ConfirmLabels = {}) => {
  void confirmAsync(title, message, labels).then((confirmed) => {
    if (confirmed) onOk()
  })
}
