import { useRef, useState } from 'react';
import { useCart } from '../context/CartContext';
import { useLang, useTr } from '../context/LanguageContext';
import { getRestaurant, toRestaurantCard, toMenuItemCard } from '../api/restaurants';
import { Alert } from '../components/AppAlert';

/**
 * « Recommander » : reconstitue réellement le panier depuis une commande
 * passée.
 *
 * La carte du restaurant a pu bouger entre-temps : on repart du menu
 * courant (le serveur n'y renvoie que les plats disponibles) et on annonce
 * au client ce qui a changé plutôt que de le laisser découvrir un total
 * différent au paiement.
 *
 * Vivait dans la liste des commandes ; la liste refaite n'a plus de bouton
 * par ligne, l'action est sur la fiche détail.
 */
export function useReorder(navigation) {
  const cart = useCart();
  const { t } = useLang();
  const tr = useTr();
  const o = t.orders;
  // `addItems` lit l'état du panier depuis la fermeture de son rendu : on
  // relit le contexte au moment d'appliquer.
  const cartRef = useRef(cart);
  cartRef.current = cart;
  const [reorderingId, setReorderingId] = useState(null);

  const reorder = async (order) => {
    const restaurantId = order?.restaurant?.id ?? order?.restaurantId;
    if (!restaurantId || reorderingId) return;
    setReorderingId(order.id);
    try {
      const fresh = await getRestaurant(restaurantId);
      const menu = fresh?.menu ?? [];
      const card = toRestaurantCard(fresh);

      const unavailable = [];
      const repriced = [];
      const toAdd = [];
      for (const line of order.items ?? []) {
        const dish = menu.find((m) => m.id === line.menuItemId);
        if (!dish) {
          unavailable.push(line.name);
          continue;
        }
        if (dish.price !== line.unitPrice) {
          repriced.push(`${dish.name} : ${line.unitPrice.toLocaleString()} → ${dish.price.toLocaleString()} FCFA`);
        }
        toAdd.push({ item: toMenuItemCard(dish), qty: line.quantity });
      }

      if (toAdd.length === 0) {
        Alert.alert(o.reorder, o.reorderNothingLeft);
        return;
      }

      const apply = () => {
        // Ajout groupé : poser les articles un par un ne conserverait que le
        // dernier, chaque appel repartant de l'état du rendu courant.
        cartRef.current.addItems(card, toAdd);

        const changes = [];
        if (unavailable.length) changes.push(o.reorderUnavailable.replace('{items}', unavailable.join(', ')));
        if (repriced.length) changes.push(o.reorderRepriced.replace('{items}', repriced.join(' ; ')));

        if (changes.length) {
          Alert.alert(o.reorder, changes.join('\n'), [
            { text: o.reorderViewCart, onPress: () => navigation.navigate('Panier') },
          ]);
        } else {
          navigation.navigate('Panier');
        }
      };

      // Un panier en cours n'est jamais écrasé sans accord.
      const current = cartRef.current;
      if (current.items.length > 0) {
        Alert.alert(
          tr('Remplacer votre panier ?'),
          tr('Votre panier actuel ({restaurant}) sera remplacé par cette commande.', {
            restaurant: current.restaurant?.name ?? '',
          }),
          [
            { text: tr('Garder mon panier'), style: 'cancel' },
            { text: tr('Remplacer'), style: 'destructive', onPress: apply },
          ],
        );
      } else {
        apply();
      }
    } catch (e) {
      Alert.alert(o.reorder, e?.message ?? o.reorderError);
    } finally {
      setReorderingId(null);
    }
  };

  return { reorder, reorderingId };
}
