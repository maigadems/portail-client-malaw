import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * État du clavier : affiché ou non, et sa hauteur.
 *
 * iOS annonce le clavier avant son animation (`Will`), Android seulement une
 * fois affiché (`Did`) — chacun avec l'événement qui arrive le plus tôt.
 */
export function useKeyboard() {
  const [state, setState] = useState({ visible: false, height: 0 });

  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      setState({ visible: true, height: e?.endCoordinates?.height ?? 0 });
    });
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      setState({ visible: false, height: 0 });
    });
    return () => { show.remove(); hide.remove(); };
  }, []);

  return state;
}
