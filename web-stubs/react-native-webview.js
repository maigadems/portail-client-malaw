/**
 * Remplaçant web de react-native-webview. Une page de paiement ne peut pas
 * toujours s'afficher dans un cadre : on signale l'échec tout de suite, et
 * l'écran de paiement propose alors « Ouvrir dans le navigateur ».
 */
import React from 'react';

export function WebView({ onError }) {
  React.useEffect(() => {
    onError?.({});
  }, [onError]);
  return null;
}
export default WebView;
