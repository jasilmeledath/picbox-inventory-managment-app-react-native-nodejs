import { Alert as NativeAlert, AlertButton, Platform } from 'react-native';

/**
 * Drop-in replacement for React Native's Alert that also works on the web.
 * react-native-web's Alert.alert does nothing, so confirmations (delete,
 * convert, logout...) would silently never happen in the browser.
 *
 * On the web: one action -> window.alert; a cancel + action -> window.confirm,
 * where OK runs the (last) non-cancel button.
 */
function alert(title: string, message?: string, buttons?: AlertButton[]) {
  if (Platform.OS !== 'web') {
    NativeAlert.alert(title, message, buttons);
    return;
  }

  const text = message ? `${title}\n\n${message}` : title;
  const list = buttons && buttons.length ? buttons : [{ text: 'OK' }];
  const cancel = list.find((b) => b.style === 'cancel');
  const actions = list.filter((b) => b !== cancel);

  if (actions.length === 0 || (actions.length === 1 && !cancel)) {
    window.alert(text);
    (actions[0] || cancel)?.onPress?.();
    return;
  }

  if (window.confirm(text)) actions[actions.length - 1].onPress?.();
  else cancel?.onPress?.();
}

export const Alert = { alert };
