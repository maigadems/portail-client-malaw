import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { favoriteDishIds, toggleFavoriteDish, hasSession } from '../api/favorites';
import { Alert } from '../components/AppAlert';
import { useTr } from '../context/LanguageContext';

/**
 * Plats favoris du client : l'ensemble des identifiants (pour colorer les
 * cœurs) et la bascule d'un plat.
 *
 * Rechargé à chaque retour sur l'écran : un cœur a pu changer ailleurs. Sans
 * session, on ne demande rien (un 401 ouvrirait à tort l'invite de
 * reconnexion) et la bascule invite à se connecter. La bascule est optimiste
 * — le cœur réagit à l'instant — et revient en arrière si le serveur refuse.
 */
export function useFavoriteDishes(navigation) {
  const tr = useTr();
  const [ids, setIds] = useState(new Set());
  const [pending, setPending] = useState([]);

  const refresh = useCallback(async () => {
    try {
      if (!(await hasSession())) { setIds(new Set()); return; }
      setIds(await favoriteDishIds());
    } catch {
      // Les favoris ne conditionnent pas l'affichage : cœurs vides en cas d'échec.
    }
  }, []);

  useFocusEffect(useCallback(() => { void refresh(); }, [refresh]));

  const toggle = useCallback(async (dish) => {
    const id = dish.id;
    if (pending.includes(id)) return;
    if (!(await hasSession())) {
      Alert.alert(
        tr('Favoris'),
        tr('Connectez-vous pour enregistrer vos plats préférés.'),
        [
          { text: tr('Plus tard'), style: 'cancel' },
          { text: tr('Se connecter'), onPress: () => navigation.navigate('Connexion') },
        ],
      );
      return;
    }
    const was = ids.has(id);
    setPending((p) => [...p, id]);
    setIds((prev) => {
      const next = new Set(prev);
      if (was) next.delete(id); else next.add(id);
      return next;
    });
    try {
      await toggleFavoriteDish(id, was);
    } catch (e) {
      setIds((prev) => {
        const next = new Set(prev);
        if (was) next.add(id); else next.delete(id);
        return next;
      });
      Alert.alert(tr('Favoris'), e?.message ?? tr('Action impossible.'), [{ text: 'OK' }]);
    } finally {
      setPending((p) => p.filter((x) => x !== id));
    }
  }, [ids, pending, navigation, tr]);

  return { ids, pending, toggle, refresh };
}
