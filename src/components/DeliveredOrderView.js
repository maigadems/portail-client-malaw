import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang, useTr } from '../context/LanguageContext';
import { isFreshlyDelivered, deliveryDurationMin, ENJOY_WINDOW_MS } from '../api/tracking';
import { submitReview } from '../api/reviews';
import { shareReceipt, orderNumber } from '../api/receipt';
import { paidAmount } from '../api/paidAmount';
import { paymentLabelFor } from '../constants/payments';
import { SUPPORT_TEL_URL } from '../constants/support';
import { useReorder } from '../hooks/useReorder';
import { Alert } from './AppAlert';
import HeroLogo from './HeroLogo';
import { dateLocale, tr } from '../i18n/tr';

const short = (n) => `${(n ?? 0).toLocaleString('fr-FR')} F`;
const full = (n) => `${(n ?? 0).toLocaleString('fr-FR')} FCFA`;

// Étiquettes rapides : celles du restaurant partent dans son commentaire,
// celles du livreur dans le sien (le serveur n'a pas de champ « tags »).
const RESTAURANT_TAGS = [
  { id: 'hot', get label() { return tr('Bien chaud'); } },
  { id: 'generous', get label() { return tr('Copieux'); } },
];
const COURIER_TAGS = [
  { id: 'kind', get label() { return tr('Livreur aimable'); } },
  { id: 'onTime', get label() { return tr('À l’heure'); } },
];

/**
 * Page d'une commande livrée : « Bon appétit ! » pendant 20 minutes après
 * la livraison, notation rapide, reçu (PDF), signalement, support et
 * « Recommander la même chose ».
 *
 * Utilisée par le suivi (une fois la commande remise) et par la fiche
 * d'une commande livrée ouverte depuis l'historique.
 */
export default function DeliveredOrderView({ order, navigation, onBack, onReviewed }) {
  const C = useColors();
  const S = useMemo(() => styles(C), [C]);
  const tr = useTr();
  const { t } = useLang();
  const insets = useSafeAreaInsets();
  const { reorder, reorderingId } = useReorder(navigation);

  // Bascule « Bon appétit ! » → « Commande livrée » sans attendre un autre
  // rendu : un minuteur jusqu'à la fin de la fenêtre de 20 minutes.
  const [now, setNow] = useState(() => Date.now());
  const fresh = isFreshlyDelivered(order, now);
  useEffect(() => {
    if (!fresh) return undefined;
    const left = new Date(order.deliveredAt).getTime() + ENJOY_WINDOW_MS - Date.now();
    const timer = setTimeout(() => setNow(Date.now()), Math.max(1000, left + 500));
    return () => clearTimeout(timer);
  }, [fresh, order.deliveredAt]);

  const [stars, setStars] = useState(0);
  const [tags, setTags] = useState([]);
  const [sending, setSending] = useState(false);
  const [reviewed, setReviewed] = useState(!!order.review);
  const [downloading, setDownloading] = useState(false);

  const hasCourier = !!order.delivery?.courierId;
  const tagChoices = hasCourier ? [...RESTAURANT_TAGS, ...COURIER_TAGS] : RESTAURANT_TAGS;
  const toggleTag = (tag) =>
    setTags((prev) => (prev.includes(tag) ? prev.filter((x) => x !== tag) : [...prev, tag]));

  const sendReview = async () => {
    if (!stars || sending) return;
    // Les commentaires partent en français, langue de lecture du restaurant
    // et du support, quelle que soit la langue de l'app.
    const frLabel = { hot: 'Bien chaud', generous: 'Copieux', kind: 'Livreur aimable', onTime: 'À l’heure' };
    const restoTags = RESTAURANT_TAGS.filter((x) => tags.includes(x.id)).map((x) => frLabel[x.id]);
    const courierTags = COURIER_TAGS.filter((x) => tags.includes(x.id)).map((x) => frLabel[x.id]);
    setSending(true);
    try {
      await submitReview(order.id, {
        restaurantRating: stars,
        restaurantComment: restoTags.join(', ') || undefined,
        // Le livreur n'est noté que si le client a dit quelque chose de lui.
        ...(courierTags.length ? { courierRating: stars, courierComment: courierTags.join(', ') } : {}),
      });
      setReviewed(true);
      onReviewed?.();
    } catch (e) {
      // Déjà évalué depuis un autre appareil : c'est un succès.
      if (e?.status === 409) {
        setReviewed(true);
      } else {
        Alert.alert(tr('Avis non envoyé'), e?.message ?? tr('Réessayez dans un instant.'));
      }
    } finally {
      setSending(false);
    }
  };

  const downloadReceipt = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      await shareReceipt(order);
    } catch (e) {
      Alert.alert(tr('Reçu indisponible'), e?.message ?? tr('Réessayez dans un instant.'));
    } finally {
      setDownloading(false);
    }
  };

  const deliveredAt = order.deliveredAt ? new Date(order.deliveredAt) : null;
  let deliveredLine = tr('Commande livrée');
  if (deliveredAt) {
    const day = deliveredAt.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
    const hour = deliveredAt.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
    const duration = deliveryDurationMin(order);
    deliveredLine = tr('Livrée {day} à {hour}', { day, hour })
      + (duration ? ` · ${tr('en {n} min', { n: duration })}` : '');
  }

  const items = order.items ?? [];
  const busyReorder = reorderingId === order.id;

  return (
    <View style={S.container}>
      {/* ---------- En-tête ---------- */}
      <View style={[S.hero, { paddingTop: insets.top + 12 }]}>
        <View style={S.heroDeco} pointerEvents="none" />
        <View style={S.heroTop}>
          <TouchableOpacity
            style={S.heroBack}
            onPress={onBack}
            accessibilityRole="button"
            accessibilityLabel={t.nav.backLabel}
          >
            <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
          </TouchableOpacity>
          <HeroLogo />
          <Text style={S.heroRef} numberOfLines={1}>{tr('Commande N° {n}', { n: orderNumber(order) })}</Text>
        </View>
        <View style={S.heroBody}>
          <View style={S.heroCheck}>
            <Ionicons name="checkmark" size={30} color={C.darkGreen} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={S.heroTitle}>{fresh ? tr('Bon appétit !') : tr('Commande livrée')}</Text>
            <Text style={S.heroSub}>{deliveredLine}</Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[S.content, { paddingBottom: 110 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        {/* ---------- Notation rapide ---------- */}
        {reviewed ? (
          <View style={[S.card, S.thanksCard]}>
            <Ionicons name="heart" size={20} color={C.activeGold} />
            <Text style={S.thanksText}>{tr('Merci pour votre avis !')}</Text>
          </View>
        ) : (
          <View style={[S.card, S.rateCard]}>
            <Text style={S.rateTitle}>
              {tr('Notez {restaurant}', { restaurant: order.restaurant?.name ?? tr('le restaurant') })}
            </Text>
            <View style={S.starsRow}>
              {[1, 2, 3, 4, 5].map((n) => (
                <TouchableOpacity
                  key={n}
                  onPress={() => setStars(n)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={tr('{n} étoiles', { n })}
                  accessibilityState={{ selected: stars >= n }}
                >
                  <Ionicons name="star" size={30} color={stars >= n ? C.activeGold : C.lightGray} />
                </TouchableOpacity>
              ))}
            </View>
            <View style={S.tags}>
              {tagChoices.map((tag) => {
                const on = tags.includes(tag.id);
                return (
                  <TouchableOpacity
                    key={tag.id}
                    style={[S.tag, on && S.tagOn]}
                    onPress={() => toggleTag(tag.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                  >
                    <Text style={[S.tagText, on && S.tagTextOn]}>{tag.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            {stars > 0 ? (
              <TouchableOpacity style={S.sendBtn} onPress={sendReview} disabled={sending} accessibilityRole="button">
                {sending
                  ? <ActivityIndicator color="#FFFFFF" />
                  : <Text style={S.sendBtnText}>{tr('Envoyer mon avis')}</Text>}
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity onPress={() => navigation.navigate('Evaluation', { orderId: order.id })}>
              <Text style={S.detailLink}>{tr('Noter chaque plat et le livreur')}</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* ---------- Reçu ---------- */}
        <View style={S.card}>
          <View style={S.receiptHead}>
            <Text style={S.receiptLabel}>{tr('Reçu')}</Text>
            <TouchableOpacity onPress={downloadReceipt} disabled={downloading} accessibilityRole="button">
              {downloading
                ? <ActivityIndicator size="small" color={C.darkGreen} />
                : <Text style={S.receiptLink}>{tr('Télécharger PDF')}</Text>}
            </TouchableOpacity>
          </View>
          {items.map((line, i) => (
            <View key={line.id ?? i} style={S.line}>
              <Text style={S.lineName}>{line.quantity}× {line.name}</Text>
              <Text style={S.linePrice}>
                {short(line.subtotal ?? (line.unitPrice ?? 0) * (line.quantity ?? 0))}
              </Text>
            </View>
          ))}
          <View style={S.divider} />
          <View style={S.line}>
            <Text style={S.mutedLabel}>{tr('Sous-total')}</Text>
            <Text style={S.mutedLabel}>{short(order.itemsTotal)}</Text>
          </View>
          {order.serviceFeeXof > 0 ? (
            <View style={S.line}>
              <Text style={S.mutedLabel}>{tr('Frais de service')}</Text>
              <Text style={S.mutedLabel}>{short(order.serviceFeeXof)}</Text>
            </View>
          ) : null}
          <View style={S.line}>
            <Text style={S.mutedLabel}>{tr('Livraison')}</Text>
            <Text style={S.mutedLabel}>{short(order.deliveryFee)}</Text>
          </View>
          {order.deliveryDiscountXof > 0 ? (
            <View style={S.line}>
              <Text style={S.mutedLabel}>{tr('Livraison offerte')}</Text>
              <Text style={[S.mutedLabel, { color: C.gold }]}>−{short(order.deliveryDiscountXof)}</Text>
            </View>
          ) : null}
          {order.restaurantPromoClientXof > 0 ? (
            <View style={S.line}>
              <Text style={S.mutedLabel}>{tr('Promotion du restaurant')}</Text>
              <Text style={[S.mutedLabel, { color: C.gold }]}>−{short(order.restaurantPromoClientXof)}</Text>
            </View>
          ) : null}
          {order.taxXof > 0 ? (
            <View style={S.line}>
              <Text style={S.mutedLabel}>{tr('Taxe')}</Text>
              <Text style={S.mutedLabel}>{short(order.taxXof)}</Text>
            </View>
          ) : null}
          {order.discountAmount > 0 ? (
            <View style={S.line}>
              <Text style={S.mutedLabel}>{tr('Réduction')}</Text>
              <Text style={[S.mutedLabel, { color: C.gold }]}>−{short(order.discountAmount)}</Text>
            </View>
          ) : null}
          {order.tipXof > 0 ? (
            <View style={S.line}>
              <Text style={S.mutedLabel}>{tr('Pourboire pour le livreur')}</Text>
              <Text style={S.mutedLabel}>{short(order.tipXof)}</Text>
            </View>
          ) : null}
          <View style={[S.line, S.totalLine]}>
            <Text style={S.totalLabel}>
              {tr('Total payé · {method}', { method: paymentLabelFor(order.paymentMethod) })}
            </Text>
            <Text style={S.totalValue}>{full(paidAmount(order))}</Text>
          </View>
        </View>

        {/* ---------- Aide ---------- */}
        <View style={S.helpRow}>
          <TouchableOpacity
            style={S.helpBtn}
            onPress={() => navigation.navigate('Litige', { order })}
            accessibilityRole="button"
          >
            <Ionicons name="alert-circle-outline" size={16} color={C.charcoal} />
            <Text style={S.helpText} numberOfLines={1}>{tr('Signaler un problème')}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={S.helpBtn}
            onPress={() => Linking.openURL(SUPPORT_TEL_URL).catch(() => {})}
            accessibilityRole="button"
          >
            <Ionicons name="call-outline" size={16} color={C.charcoal} />
            <Text style={S.helpText} numberOfLines={1}>{tr('Contacter le support')}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* ---------- Recommander ---------- */}
      <View style={[S.footer, { paddingBottom: insets.bottom + 14 }]}>
        <TouchableOpacity
          style={[S.reorderBtn, busyReorder && { opacity: 0.7 }]}
          onPress={() => reorder(order)}
          disabled={busyReorder}
          accessibilityRole="button"
        >
          {busyReorder ? (
            <ActivityIndicator color={C.darkGreen} />
          ) : (
            <>
              <Ionicons name="repeat" size={20} color={C.darkGreen} />
              <Text style={S.reorderText}>{tr('Recommander la même chose')}</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },

  hero: {
    backgroundColor: '#1A3D2B',
    paddingHorizontal: 20,
    paddingBottom: 22,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    overflow: 'hidden',
  },
  // Rosace discrète en haut à droite, comme sur la maquette.
  heroDeco: {
    position: 'absolute',
    right: -50,
    top: -40,
    width: 190,
    height: 190,
    borderRadius: 95,
    borderWidth: 18,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  heroTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroBack: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroRef: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.bold, color: 'rgba(255,255,255,0.9)' },
  heroBody: { flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 18 },
  heroCheck: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#C8963E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroTitle: { fontSize: 26, fontFamily: Fonts.epilogue.bold, color: '#FFFFFF' },
  heroSub: { fontSize: 13, fontFamily: Fonts.manrope.medium, color: 'rgba(255,255,255,0.8)', marginTop: 2 },

  content: { padding: 16, gap: 14 },
  card: {
    backgroundColor: C.white,
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: C.lightGray,
    gap: 10,
  },

  rateCard: { borderColor: 'rgba(200,150,62,0.45)', gap: 12 },
  rateTitle: { fontSize: 17, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  starsRow: { flexDirection: 'row', gap: 10 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
    justifyContent: 'center',
  },
  tagOn: { backgroundColor: '#1A3D2B', borderColor: '#1A3D2B' },
  tagText: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  tagTextOn: { color: '#FFFFFF' },
  sendBtn: {
    height: 44,
    borderRadius: 12,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendBtnText: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },
  detailLink: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.gold, textDecorationLine: 'underline' },
  thanksCard: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  thanksText: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.darkGreen },

  receiptHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  receiptLabel: {
    fontSize: 12,
    fontFamily: Fonts.manrope.bold,
    color: C.darkGray,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  receiptLink: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.charcoal, textDecorationLine: 'underline' },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineName: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.charcoal },
  linePrice: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  divider: { height: 1, backgroundColor: C.lightGray, marginVertical: 2 },
  mutedLabel: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  totalLine: { alignItems: 'baseline', marginTop: 4 },
  totalLabel: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  totalValue: { fontSize: 22, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },

  helpRow: { flexDirection: 'row', gap: 10 },
  helpBtn: {
    flex: 1,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.lightGray,
  },
  helpText: { fontSize: 12, fontFamily: Fonts.manrope.bold, color: C.charcoal, flexShrink: 1 },

  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: C.cream,
  },
  reorderBtn: {
    height: 54,
    borderRadius: 16,
    backgroundColor: '#C8963E',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  reorderText: { fontSize: 16, fontFamily: Fonts.manrope.bold, color: C.darkGreen },
});
