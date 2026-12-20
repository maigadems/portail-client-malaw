import React, { useState, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SectionList,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  RefreshControl,
  TextInput,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import TopBar from '../components/TopBar';
import { useUnreadNotifications } from '../hooks/useUnreadNotifications';
import { useFocusEffect } from '@react-navigation/native';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang, useTr } from '../context/LanguageContext';
import { NAV_CLEARANCE } from '../components/BottomNavBar';
import { listMyOrders } from '../api/orders';
import { paidAmount } from '../api/paidAmount';
import { orderDisplayStatus, isOrderTrackable } from '../api/tracking';
import { imageSource } from '../api/restaurants';
import {
  groupOrdersByMonth,
  matchesOrderSearch,
  orderItemCount,
} from '../api/orderHistory';
import { paymentLabelFor } from '../constants/payments';
import { useCart } from '../context/CartContext';
import { dateLocale } from '../i18n/tr';

// Le serveur pagine par curseur. Tant que l'app ignorait `nextCursor`, tout
// client ayant dépassé la première page voyait son historique amputé sans
// aucun signe visible.
const PAGE_SIZE = 20;

const formatXof = (n) => `${(n ?? 0).toLocaleString('fr-FR')} FCFA`;
const formatShort = (n) => `${(n ?? 0).toLocaleString('fr-FR')} F`;

/**
 * Page « Historique » (onglet Commandes) : commandes groupées par mois, avec
 * recherche et filtres Toutes / Livrées / Annulées. « Recommander » a quitté
 * la liste pour la fiche détail (voir hooks/useReorder.js).
 */
export default function CommandesScreen({ navigation }) {
  const C = useColors();
  const S = useMemo(() => styles(C), [C]);
  const unreadNotifs = useUnreadNotifications();
  const { t } = useLang();
  const tr = useTr();
  const o = t.orders;
  const cart = useCart();

  const [activeFilter, setActiveFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [orders, setOrders] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  // Un seul appel réseau en vol : `onEndReached` se déclenche plusieurs fois
  // de suite pendant un même geste de défilement.
  const busy = useRef(false);

  const loadFirstPage = useCallback(async ({ refresh = false } = {}) => {
    if (busy.current) return;
    busy.current = true;
    if (refresh) setRefreshing(true);
    setError('');
    try {
      const { items, nextCursor } = await listMyOrders({ limit: PAGE_SIZE });
      setOrders(items);
      setCursor(nextCursor);
    } catch (e) {
      setError(e?.message ?? o.loadError);
    } finally {
      setLoading(false);
      setRefreshing(false);
      busy.current = false;
    }
  }, [o]);

  const loadMore = useCallback(async () => {
    if (busy.current || !cursor) return;
    busy.current = true;
    setLoadingMore(true);
    try {
      const { items, nextCursor } = await listMyOrders({ limit: PAGE_SIZE, cursor });
      // Dédoublonnage : une commande créée entre deux pages décale la
      // fenêtre du curseur et peut revenir une seconde fois.
      setOrders((prev) => {
        const seen = new Set(prev.map((x) => x.id));
        return [...prev, ...items.filter((x) => !seen.has(x.id))];
      });
      setCursor(nextCursor);
    } catch (e) {
      setError(e?.message ?? o.loadMoreError);
    } finally {
      setLoadingMore(false);
      busy.current = false;
    }
  }, [cursor, o]);

  // Recharge à chaque retour sur l'écran (après une nouvelle commande, un
  // changement de statut, etc.) plutôt qu'une seule fois au montage.
  useFocusEffect(useCallback(() => { loadFirstPage(); }, [loadFirstPage]));

  // « En cours » n'apparaît que s'il y a une commande active : la maquette
  // s'en tient à Toutes / Livrées / Annulées, mais une commande en cours doit
  // rester trouvable d'un geste.
  const hasPending = orders.some((x) => orderDisplayStatus(x) === 'pending');
  const filters = [
    { id: 'all', label: tr('Toutes') },
    ...(hasPending ? [{ id: 'pending', label: tr('En cours') }] : []),
    { id: 'delivered', label: tr('Livrées') },
    { id: 'cancelled', label: tr('Annulées') },
  ];
  const filter = filters.some((f) => f.id === activeFilter) ? activeFilter : 'all';

  const sections = useMemo(() => {
    const visible = orders.filter((x) => {
      const s = orderDisplayStatus(x);
      if (filter === 'cancelled' && s !== 'cancelled' && s !== 'expired') return false;
      if (filter === 'delivered' && s !== 'delivered') return false;
      if (filter === 'pending' && s !== 'pending') return false;
      return matchesOrderSearch(x, query);
    });
    return groupOrdersByMonth(visible, dateLocale());
  }, [orders, filter, query]);

  // « 24 commandes depuis juin » : mois de la plus ancienne commande chargée.
  // Tant que d'autres pages restent à charger, on ne prétend pas connaître
  // le total ni le point de départ.
  const oldest = orders.length ? orders[orders.length - 1] : null;
  let subtitle = '';
  if (orders.length && cursor) {
    subtitle = tr('{n}+ commandes', { n: orders.length });
  } else if (oldest?.createdAt) {
    const d = new Date(oldest.createdAt);
    const sameYear = d.getFullYear() === new Date().getFullYear();
    const since = d.toLocaleDateString(dateLocale(), sameYear ? { month: 'long' } : { month: 'long', year: 'numeric' });
    subtitle = orders.length === 1
      ? tr('1 commande depuis {month}', { month: since })
      : tr('{n} commandes depuis {month}', { n: orders.length, month: since });
  }

  const openOrder = (order) => {
    if (isOrderTrackable(order)) {
      // Le suivi n'a de sens que pour une commande encore active — on
      // repeuple lastOrder pour que SuiviScreen affiche cette commande-là.
      cart.setLastOrder(order);
      navigation.navigate('Suivi');
      return;
    }
    // Une commande terminée reste consultable : évaluation, signalement,
    // « Recommander ».
    navigation.navigate('DetailCommande', { orderId: order.id });
  };

  const STATUS = {
    delivered: { label: tr('Livrée'), bg: 'rgba(1,45,29,0.10)', fg: C.darkGreen },
    pending: { label: tr('En cours'), bg: 'rgba(202,138,4,0.16)', fg: C.gold },
    cancelled: { label: tr('Annulée'), bg: 'rgba(220,38,38,0.12)', fg: '#DC2626' },
    expired: { label: tr('Expirée'), bg: 'rgba(220,38,38,0.12)', fg: '#DC2626' },
  };

  const renderOrder = ({ item: order }) => {
    const displayStatus = orderDisplayStatus(order);
    const status = STATUS[displayStatus] ?? STATUS.pending;
    const voided = displayStatus === 'cancelled' || displayStatus === 'expired';
    const cover = imageSource(order.restaurant?.imageUrl);
    const count = orderItemCount(order);

    let date = '';
    if (order.createdAt) {
      const raw = new Date(order.createdAt).toLocaleDateString(dateLocale(), {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      });
      date = raw.charAt(0).toUpperCase() + raw.slice(1);
    }
    // Commande annulée et remboursée : dire où l'argent est revenu plutôt
    // que le nombre d'articles, qui n'intéresse plus personne.
    const detail = voided && order.paymentStatus === 'REFUNDED'
      ? tr('remboursée sur {method}', { method: paymentLabelFor(order.paymentMethod) })
      : count === 1 ? tr('1 article') : tr('{n} articles', { n: count });

    return (
      <TouchableOpacity
        style={[S.row, voided && S.rowVoided]}
        onPress={() => openOrder(order)}
        activeOpacity={0.7}
        accessibilityRole="button"
      >
        {cover ? (
          <Image source={cover} style={[S.thumb, voided && S.thumbVoided]} resizeMode="cover" />
        ) : (
          <View style={[S.thumb, S.thumbFallback, voided && S.thumbVoided]}>
            <Ionicons name="restaurant-outline" size={20} color={C.gold} />
          </View>
        )}
        <View style={S.rowText}>
          <Text style={S.rowName} numberOfLines={1}>{order.restaurant?.name ?? '—'}</Text>
          <Text style={S.rowSub} numberOfLines={1}>{[date, detail].filter(Boolean).join(' · ')}</Text>
        </View>
        <View style={S.rowRight}>
          <Text style={[S.rowPrice, voided && S.rowPriceVoided]}>{formatShort(paidAmount(order))}</Text>
          <View style={[S.badge, { backgroundColor: status.bg }]}>
            <Text style={[S.badgeText, { color: status.fg }]}>{status.label}</Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  const renderSectionHeader = ({ section }) => (
    <View style={S.sectionHeader}>
      <Text style={S.sectionTitle}>{section.title}</Text>
      <Text style={S.sectionMeta}>
        {section.count === 1 ? tr('1 commande') : tr('{n} commandes', { n: section.count })}
        {' · '}
        {formatXof(section.totalXof)}
      </Text>
    </View>
  );

  const header = (
    <View>
      {subtitle ? <Text style={S.subtext}>{subtitle}</Text> : null}

      <View style={S.search}>
        <Ionicons name="search" size={18} color={C.placeholder} />
        <TextInput
          style={S.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder={tr('Restaurant, plat, n° de commande')}
          placeholderTextColor={C.placeholder}
          returnKeyType="search"
          autoCorrect={false}
          accessibilityLabel={tr('Rechercher une commande')}
        />
        {query ? (
          <TouchableOpacity onPress={() => setQuery('')} accessibilityLabel={tr('Effacer')} hitSlop={10}>
            <Ionicons name="close-circle" size={18} color={C.placeholder} />
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={S.tabs} accessibilityRole="tablist">
        {filters.map((f) => {
          const on = filter === f.id;
          return (
            <TouchableOpacity
              key={f.id}
              style={[S.tab, on && S.tabOn]}
              onPress={() => setActiveFilter(f.id)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
            >
              <Text style={[S.tabText, on && S.tabTextOn]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  const empty = loading ? (
    <View style={S.stateWrap}>
      <ActivityIndicator color={C.darkGreen} />
    </View>
  ) : error ? (
    <View style={S.stateWrap}>
      <Text style={S.stateText}>{error}</Text>
      <TouchableOpacity style={S.retryBtn} onPress={() => loadFirstPage()}>
        <Text style={S.retryBtnText}>{o.retry}</Text>
      </TouchableOpacity>
    </View>
  ) : (
    <View style={S.stateWrap}>
      <Ionicons name="receipt-outline" size={40} color={C.placeholder} />
      <Text style={S.stateText}>
        {orders.length === 0 ? o.empty : tr('Aucune commande ne correspond.')}
      </Text>
    </View>
  );

  return (
    <View style={S.container}>
      <TopBar
        title={tr('Historique')}
        onBellPress={() => navigation.navigate('Notifications')}
        unreadCount={unreadNotifs}
        onCartPress={() => navigation.navigate('Panier')}
      />
      <SectionList
        sections={sections}
        keyExtractor={(item) => item.id}
        renderItem={renderOrder}
        renderSectionHeader={renderSectionHeader}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={S.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onEndReachedThreshold={0.4}
        onEndReached={loadMore}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => loadFirstPage({ refresh: true })} tintColor={C.darkGreen} />
        }
        ListFooterComponent={
          loadingMore ? (
            <View style={S.footerWrap}><ActivityIndicator color={C.darkGreen} /></View>
          ) : (error && orders.length > 0) ? (
            <View style={S.footerWrap}>
              <Text style={S.stateText}>{error}</Text>
              <TouchableOpacity style={S.retryBtn} onPress={loadMore}>
                <Text style={S.retryBtnText}>{o.retry}</Text>
              </TouchableOpacity>
            </View>
          ) : null
        }
      />
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  listContent: { paddingBottom: NAV_CLEARANCE },

  subtext: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.darkGray, paddingHorizontal: 22, paddingTop: 16 },

  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 20,
    marginTop: 18,
    paddingHorizontal: 14,
    height: 48,
    borderRadius: 14,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.lightGray,
  },
  searchInput: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.charcoal, paddingVertical: 0 },

  tabs: {
    flexDirection: 'row',
    gap: 22,
    marginTop: 16,
    marginHorizontal: 20,
    borderBottomWidth: 1,
    borderBottomColor: C.lightGray,
  },
  tab: { minHeight: 44, justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
  tabOn: { borderBottomColor: C.activeGold },
  tabText: { fontSize: 14, fontFamily: Fonts.manrope.medium, color: C.darkGray },
  tabTextOn: { fontFamily: Fonts.manrope.bold, color: C.charcoal },

  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 22,
    paddingBottom: 10,
  },
  sectionTitle: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  sectionMeta: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.darkGray },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 20,
    marginBottom: 10,
    padding: 12,
    borderRadius: 16,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.lightGray,
  },
  rowVoided: { backgroundColor: C.offWhite },
  thumb: { width: 52, height: 52, borderRadius: 12, backgroundColor: C.offWhite },
  thumbFallback: { backgroundColor: 'rgba(202,138,4,0.18)', justifyContent: 'center', alignItems: 'center' },
  thumbVoided: { opacity: 0.6 },
  rowText: { flex: 1, gap: 4 },
  rowName: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  rowSub: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  rowRight: { alignItems: 'flex-end', gap: 6 },
  rowPrice: { fontSize: 15, fontFamily: Fonts.manrope.extraBold, color: C.charcoal },
  rowPriceVoided: { color: C.placeholder, textDecorationLine: 'line-through' },
  badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 8 },
  badgeText: { fontSize: 11, fontFamily: Fonts.manrope.bold },

  stateWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60, gap: 12 },
  footerWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 24, gap: 12 },
  stateText: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.placeholder, textAlign: 'center', paddingHorizontal: 32 },
  retryBtn: { paddingHorizontal: 22, paddingVertical: 12, backgroundColor: C.darkGreen, borderRadius: 100 },
  retryBtnText: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.manrope.bold },
});
