import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useCart } from '../context/CartContext';
import { useTr } from '../context/LanguageContext';
import { listMyOrders } from '../api/orders';
import { hasSession } from '../api/favorites';
import { isOrderTrackable, needsOnlinePayment, resolveTrackingStep } from '../api/tracking';
import { goToMain } from '../navigation/goToMain';

/** Au-delà de ce nombre, le reste se consulte dans l'onglet Commandes. */
export const MAX_VISIBLE_ORDERS = 2;
const REFRESH_MS = 15000;
const FETCH_LIMIT = 20;

// Segments de la barre de progression : reçue · préparation · recherche
// livreur · en route.
const PROGRESS_STEPS = ['received', 'preparing', 'finding_courier', 'delivering'];

/**
 * Libellés d'une commande en cours. Le délai « dans N min » n'est annoncé que
 * si le serveur fournit une estimation encore à venir : jamais un chiffre
 * inventé.
 */
export function describeActiveOrder(order, tr, now = Date.now()) {
  if (needsOnlinePayment(order)) {
    return {
      tag: tr('PAIEMENT EN ATTENTE'),
      title: tr('Touchez pour régler votre commande'),
      progress: 0,
    };
  }
  const { currentStepId } = resolveTrackingStep(order);
  const progress = Math.max(0, PROGRESS_STEPS.indexOf(currentStepId)) + 1;
  switch (currentStepId) {
    case 'preparing':
      return { tag: tr('EN PRÉPARATION'), title: tr('Votre commande est en préparation'), progress };
    case 'finding_courier':
      return { tag: tr('RECHERCHE LIVREUR'), title: tr('Nous cherchons un livreur'), progress };
    case 'delivering': {
      const at = order?.estimatedDeliveryAt ? new Date(order.estimatedDeliveryAt).getTime() : NaN;
      const minutes = Math.round((at - now) / 60000);
      return {
        tag: tr('EN ROUTE'),
        title: minutes > 0
          ? tr('Votre livreur arrive dans {n} min', { n: minutes })
          : tr('Votre livreur est en route'),
        progress,
      };
    }
    default:
      return { tag: tr('REÇUE'), title: tr('Le restaurant a reçu votre commande'), progress };
  }
}

/**
 * Suivi des commandes en cours, en tête d'accueil. Rien ne s'affiche tant
 * qu'aucune commande n'est en cours ; au plus deux cartes, et « Voir tout »
 * seulement s'il y en a davantage.
 */
export default function ActiveOrders({ navigation }) {
  const C = useColors();
  const S = styles(C);
  const tr = useTr();
  const { setLastOrder } = useCart();
  const [orders, setOrders] = useState([]);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const refresh = useCallback(async () => {
    try {
      if (!(await hasSession())) {
        if (alive.current) setOrders([]);
        return;
      }
      const { items } = await listMyOrders({ limit: FETCH_LIMIT });
      if (!alive.current) return;
      setOrders(
        items
          .filter(isOrderTrackable)
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
      );
    } catch {
      // Coupure réseau : on garde l'affichage précédent.
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void refresh();
      const timer = setInterval(() => { void refresh(); }, REFRESH_MS);
      return () => clearInterval(timer);
    }, [refresh]),
  );

  if (orders.length === 0) return null;

  const open = (order) => {
    setLastOrder(order);
    navigation.navigate('Suivi');
  };

  return (
    <View style={S.wrap}>
      {orders.slice(0, MAX_VISIBLE_ORDERS).map((order) => {
        const { tag, title, progress } = describeActiveOrder(order, tr);
        return (
          <TouchableOpacity
            key={order.id}
            style={S.card}
            onPress={() => open(order)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`${tag} ${order.restaurant?.name ?? ''} ${title}`}
          >
            <View style={S.iconCircle}>
              <MaterialCommunityIcons name="motorbike" size={22} color={C.activeGold} />
            </View>
            <View style={S.body}>
              <View style={S.topRow}>
                <Text style={S.tag} numberOfLines={1}>{tag}</Text>
                <Text style={S.resto} numberOfLines={1}>{order.restaurant?.name ?? ''}</Text>
              </View>
              <Text style={S.title} numberOfLines={1}>{title}</Text>
              <View style={S.bars}>
                {PROGRESS_STEPS.map((step, i) => (
                  <View key={step} style={[S.bar, i < progress && S.barOn]} />
                ))}
              </View>
            </View>
            <Text style={S.chevron}>›</Text>
          </TouchableOpacity>
        );
      })}

      {orders.length > MAX_VISIBLE_ORDERS ? (
        <TouchableOpacity
          style={S.seeAll}
          onPress={() => goToMain(navigation, 'Commandes')}
          accessibilityRole="button"
        >
          <Text style={S.seeAllText}>{tr('Voir tout ({n})', { n: orders.length })}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  wrap: { marginHorizontal: 24, marginTop: 16, gap: 10 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 14, borderRadius: 20, backgroundColor: C.darkGreen },
  iconCircle: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.12)' },
  body: { flex: 1, gap: 4 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  tag: { flexShrink: 1, fontSize: 11, letterSpacing: 0.5, fontFamily: Fonts.manrope.bold, color: C.activeGold },
  resto: { flexShrink: 1, fontSize: 12, fontFamily: Fonts.manrope.regular, color: 'rgba(255,255,255,0.85)' },
  title: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },
  bars: { flexDirection: 'row', gap: 4, marginTop: 4 },
  bar: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)' },
  barOn: { backgroundColor: C.activeGold },
  chevron: { fontSize: 24, color: '#FFFFFF' },
  seeAll: { alignSelf: 'flex-end', paddingVertical: 6, paddingHorizontal: 4, minHeight: 32, justifyContent: 'center' },
  seeAllText: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.darkGreen },
});
