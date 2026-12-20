import React, { useMemo } from 'react';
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
import { cancellationInfo } from '../api/cancellation';
import { paidAmount } from '../api/paidAmount';
import { orderNumber } from '../api/receipt';
import { paymentLabelFor } from '../constants/payments';
import { SUPPORT_TEL_URL } from '../constants/support';
import { useReorder } from '../hooks/useReorder';
import { dateLocale } from '../i18n/tr';
import HeroLogo from './HeroLogo';

const short = (n) => `${(n ?? 0).toLocaleString('fr-FR')} F`;
const full = (n) => `${(n ?? 0).toLocaleString('fr-FR')} FCFA`;

/**
 * Page d'une commande annulée ou expirée, construite sur le modèle de la
 * commande livrée : en-tête, ce qui s'est passé, ce que devient l'argent,
 * récapitulatif, aide, et « Recommander la même chose ».
 *
 * Le client y cherche deux réponses : pourquoi, et suis-je remboursé ?
 * Elles passent donc avant le détail des plats.
 */
export default function CancelledOrderView({ order, navigation, onBack }) {
  const C = useColors();
  const S = useMemo(() => styles(C), [C]);
  const tr = useTr();
  const { t } = useLang();
  const insets = useSafeAreaInsets();
  const { reorder, reorderingId } = useReorder(navigation);

  const info = cancellationInfo(order);
  const method = paymentLabelFor(order.paymentMethod);

  // ---------- En-tête ----------
  const when = order.cancelledAt ?? order.archivedAt ?? order.updatedAt ?? null;
  let headline = info.expired ? tr('Expirée') : tr('Annulée');
  if (when) {
    const d = new Date(when);
    const day = d.toLocaleDateString(dateLocale(), { weekday: 'short', day: 'numeric', month: 'short' });
    const hour = d.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });
    headline = info.expired
      ? tr('Expirée {day} à {hour}', { day, hour })
      : tr('Annulée {day} à {hour}', { day, hour });
  }
  const BY_LABEL = {
    CUSTOMER: tr('par vous'),
    RESTAURANT: tr('par le restaurant'),
    MALAW: tr('par Malaw'),
    PAYMENT: tr('paiement non abouti'),
  };
  const byLabel = info.by ? BY_LABEL[info.by] : null;

  // ---------- Ce qui s'est passé ----------
  let whatTitle;
  let whatText;
  if (info.expired) {
    whatTitle = tr('Aucun livreur disponible');
    whatText = tr('Votre commande n’a pas pu être prise en charge à temps.');
  } else if (info.by === 'CUSTOMER') {
    whatTitle = tr('Vous avez annulé cette commande');
    whatText = null;
  } else if (info.by === 'RESTAURANT') {
    whatTitle = tr('{restaurant} n’a pas pu préparer votre commande', {
      restaurant: order.restaurant?.name ?? tr('Le restaurant'),
    });
    whatText = null;
  } else if (info.by === 'PAYMENT') {
    whatTitle = tr('Le paiement n’a pas abouti');
    whatText = tr('La commande n’a pas été transmise au restaurant.');
  } else {
    whatTitle = tr('Malaw a annulé cette commande');
    whatText = null;
  }

  // ---------- L'argent ----------
  const MONEY = {
    refunded: {
      icon: 'checkmark-circle',
      color: C.darkGreen,
      title: tr('Remboursé'),
      text: tr('{amount} reversés sur {method}.', { amount: full(info.money.amountXof), method }),
    },
    pending: {
      icon: 'time-outline',
      color: C.activeGold,
      title: tr('Remboursement en cours'),
      text: tr('{amount} vont être reversés sur {method}.', { amount: full(info.money.amountXof), method }),
    },
    awaiting: {
      icon: 'time-outline',
      color: C.activeGold,
      title: tr('Remboursement à venir'),
      text: tr('Vous avez payé {amount} : le service client vous les reverse sur {method}.', {
        amount: full(info.money.amountXof),
        method,
      }),
    },
    rejected: {
      icon: 'alert-circle',
      color: '#B42318',
      title: tr('Remboursement non abouti'),
      text: tr('Contactez le support : nous allons régler cela avec vous.'),
    },
    not_charged: {
      icon: 'shield-checkmark-outline',
      color: C.darkGreen,
      title: tr('Aucun débit'),
      text: tr('Vous n’avez rien payé pour cette commande.'),
    },
    cash: {
      icon: 'cash-outline',
      color: C.darkGreen,
      title: tr('Rien à rembourser'),
      text: tr('Paiement en espèces à la livraison : vous n’avez rien réglé.'),
    },
  };
  const money = MONEY[info.money.state];
  const moneyDate = info.money.at
    ? new Date(info.money.at).toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short' })
    : null;

  const items = order.items ?? [];
  const busyReorder = reorderingId === order.id;

  return (
    <View style={S.container}>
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
          <View style={S.heroMark}>
            <Ionicons name={info.expired ? 'hourglass-outline' : 'close'} size={28} color="#B42318" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={S.heroTitle}>{info.expired ? tr('Commande expirée') : tr('Commande annulée')}</Text>
            <Text style={S.heroSub}>{[headline, byLabel].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[S.content, { paddingBottom: 110 + insets.bottom }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Ce qui s'est passé */}
        <View style={S.card}>
          <Text style={S.cardLabel}>{tr('Ce qui s’est passé')}</Text>
          <Text style={S.whatTitle}>{whatTitle}</Text>
          {whatText ? <Text style={S.muted}>{whatText}</Text> : null}
          {info.reason ? (
            <View style={S.reasonBox}>
              <Ionicons name="chatbox-ellipses-outline" size={16} color={C.darkGray} />
              <Text style={S.reasonText}>« {info.reason} »</Text>
            </View>
          ) : null}
        </View>

        {/* L'argent */}
        <View style={[S.card, S.moneyCard, { borderColor: money.color }]}>
          <View style={S.moneyHead}>
            <Ionicons name={money.icon} size={22} color={money.color} />
            <Text style={[S.moneyTitle, { color: money.color }]}>{money.title}</Text>
            {moneyDate ? <Text style={S.moneyDate}>{moneyDate}</Text> : null}
          </View>
          <Text style={S.moneyText}>{money.text}</Text>
        </View>

        {/* Récapitulatif */}
        <View style={S.card}>
          <Text style={S.cardLabel}>{tr('Votre commande chez {restaurant}', { restaurant: order.restaurant?.name ?? '—' })}</Text>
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
            <Text style={S.totalLabel}>{tr('Montant de la commande')}</Text>
            <Text style={S.totalStruck}>{full(paidAmount(order))}</Text>
          </View>
        </View>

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

  // Même en-tête que la commande livrée, en plus sourd : le vert de la
  // marque reste, la pastille dit l'issue.
  hero: {
    backgroundColor: '#2A3A31',
    paddingHorizontal: 20,
    paddingBottom: 22,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    overflow: 'hidden',
  },
  heroDeco: {
    position: 'absolute',
    right: -50,
    top: -40,
    width: 190,
    height: 190,
    borderRadius: 95,
    borderWidth: 18,
    borderColor: 'rgba(255,255,255,0.05)',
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
  heroMark: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: '#F6D9D5',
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
  cardLabel: {
    fontSize: 12,
    fontFamily: Fonts.manrope.bold,
    color: C.darkGray,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  whatTitle: { fontSize: 17, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  muted: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.darkGray, lineHeight: 19 },
  reasonBox: {
    flexDirection: 'row',
    gap: 8,
    padding: 12,
    borderRadius: 12,
    backgroundColor: C.offWhite,
  },
  reasonText: { flex: 1, fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal, lineHeight: 19 },

  moneyCard: { borderWidth: 1.5 },
  moneyHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  moneyTitle: { flex: 1, fontSize: 16, fontFamily: Fonts.manrope.extraBold },
  moneyDate: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.placeholder },
  moneyText: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.charcoal, lineHeight: 20 },

  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  lineName: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.charcoal },
  linePrice: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  divider: { height: 1, backgroundColor: C.lightGray, marginVertical: 2 },
  totalLabel: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  totalStruck: {
    fontSize: 18,
    fontFamily: Fonts.epilogue.bold,
    color: C.placeholder,
    textDecorationLine: 'line-through',
  },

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
