import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

import { navigationRef } from '../navigation/AppNavigator';
import { useCart } from '../context/CartContext';
import { getOrder } from '../api/orders';
import { getToken } from '../api/client';
import { isOrderTrackable } from '../api/tracking';

/**
 * Notifications push : affichage au premier plan et ouverture de la bonne
 * commande au tap.
 *
 * Sans ce composant, toucher « Votre commande est en route » ouvrait l'app
 * sur l'accueil, et le client devait chercher sa commande ; une notification
 * reçue app ouverte ne s'affichait pas du tout.
 *
 * Le serveur joint `orderId` aux données de chaque notification de commande
 * (NotificationsService). Une commande en cours ouvre le Suivi, une commande
 * terminée son détail — comme depuis le fil des notifications.
 */
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      // Sur Android, sans son la bannière ne s'affiche pas.
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

/** Attend que la navigation soit prête et que le Splash ait laissé place à l'app. */
function whenAppReady(callback) {
  const ready = () =>
    navigationRef.isReady() && navigationRef.getCurrentRoute()?.name && navigationRef.getCurrentRoute().name !== 'Splash';
  if (ready()) {
    callback();
    return () => {};
  }
  const timer = setInterval(() => {
    if (ready()) {
      clearInterval(timer);
      callback();
    }
  }, 300);
  // Filet : on abandonne au bout de 15 s plutôt que de sonder indéfiniment.
  const giveUp = setTimeout(() => clearInterval(timer), 15000);
  return () => { clearInterval(timer); clearTimeout(giveUp); };
}

export default function NotificationRouter() {
  // Pas de notifications push sur le web : le hook n'y existe pas.
  // Platform.OS est constant pour toute la vie de l'app, l'ordre des hooks ne change donc jamais.
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const response = Platform.OS === 'web' ? null : Notifications.useLastNotificationResponse();
  const { setLastOrder } = useCart();
  const handled = useRef(null);

  useEffect(() => {
    if (Platform.OS === 'web' || !response) return undefined;
    const id = response.notification?.request?.identifier;
    if (!id || handled.current === id) return undefined;
    handled.current = id;

    const data = response.notification?.request?.content?.data;
    const orderId = data?.orderId;
    if (!orderId) return undefined;

    return whenAppReady(async () => {
      // Sans session, rien à ouvrir : l'écran de connexion reste affiché.
      if (!(await getToken())) return;
      // Invitation à évaluer : direct sur l'écran d'évaluation.
      if (data?.action === 'review') {
        navigationRef.navigate('Evaluation', { orderId });
        return;
      }
      try {
        const order = await getOrder(orderId);
        if (isOrderTrackable(order)) {
          setLastOrder(order);
          navigationRef.navigate('Suivi');
        } else {
          navigationRef.navigate('DetailCommande', { orderId, order });
        }
      } catch {
        // Hors ligne : le détail sait se recharger lui-même avec un réessai.
        navigationRef.navigate('DetailCommande', { orderId });
      }
    });
  }, [response, setLastOrder]);

  return null;
}
