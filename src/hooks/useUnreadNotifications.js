import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { unreadCount } from '../api/notifications';
import { hasSession } from '../api/favorites';

/** Rafraîchissement du badge tant que l'écran est affiché. */
const REFRESH_MS = 30000;

/**
 * Nombre de notifications non lues, pour le badge de la cloche.
 *
 * Relu à chaque retour sur l'écran puis toutes les 30 s tant qu'il reste
 * affiché : une commande avance en arrière-plan et le client doit voir la
 * pastille apparaître sans quitter l'écran. Sans session (visiteur) on ne
 * demande rien — un 401 ouvrirait à tort l'invite de reconnexion. Un échec
 * réseau laisse simplement le dernier compte affiché.
 */
export function useUnreadNotifications() {
  const [count, setCount] = useState(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const refresh = useCallback(async () => {
    try {
      if (!(await hasSession())) {
        if (alive.current) setCount(0);
        return;
      }
      const n = await unreadCount();
      if (alive.current) setCount(n);
    } catch {
      // Dernier compte conservé.
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      const timer = setInterval(() => { void refresh(); }, REFRESH_MS);
      return () => clearInterval(timer);
    }, [refresh]),
  );

  return count;
}
