import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { addressDisplayLabel } from '../api/addresses';
import { useColors } from '../context/ThemeContext';
import { useCart } from '../context/CartContext';
import { useTr } from '../context/LanguageContext';
import { useActiveOrder } from '../context/OrderContext';
import { createOrder, getOrder, newIdempotencyKey } from '../api/orders';
import { PAYMENT_METHODS, paymentById, isOnlinePayment } from '../constants/payments';
import { Alert } from '../components/AppAlert';
import { goToMain } from '../navigation/goToMain';

// Flèche de retour en texte (~30 px) : zone de tap élargie au-delà de 44 px.
const BACK_HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

export default function RecapCommandeScreen({ navigation }) {
  const C = useColors();
  const S = styles(C);
  const insets = useSafeAreaInsets();
  const tr = useTr();
  const cart = useCart();
  const { trackOrder } = useActiveOrder();
  const { restaurant, items, address, coupon, subtotal, deliveryFee, discount, total } = cart;
  const payment = paymentById(cart.payment?.id);

  // Le moyen se choisit maintenant sur cet écran : Wave est présélectionné
  // (comme l'était l'écran dédié) pour que « Payer » soit utilisable d'emblée.
  const setPayment = cart.setPayment;
  useEffect(() => {
    if (!cart.payment) setPayment({ id: payment.id, api: payment.api, label: payment.label });
  }, [cart.payment, payment, setPayment]);
  const [loading, setLoading] = useState(false);

  // Empreinte du panier : tant qu'elle ne bouge pas, les tentatives portent
  // sur la même intention de commande et doivent réutiliser la même clé.
  const cartSignature = useMemo(
    () =>
      JSON.stringify({
        r: restaurant?.id ?? null,
        a: address?.id ?? null,
        p: cart.payment?.api ?? null,
        c: coupon?.code ?? null,
        n: cart.notes ?? '',
        i: items.map((i) => [i.id, i.qty, i.note ?? '']),
      }),
    [restaurant?.id, address?.id, cart.payment?.api, coupon?.code, cart.notes, items],
  );

  // Clé d'idempotence stable. Régénérée uniquement quand le panier change ou
  // après un succès : au Sénégal la réponse se perd souvent alors que la
  // requête a abouti, et une clé neuve à chaque appui facturerait une
  // seconde commande.
  const idemRef = useRef({ key: newIdempotencyKey(), signature: cartSignature });
  if (idemRef.current.signature !== cartSignature) {
    idemRef.current = { key: newIdempotencyKey(), signature: cartSignature };
  }

  // Garde synchrone : `loading` n'est visible qu'au rendu suivant, deux
  // appuis rapprochés passeraient tous les deux.
  const submitting = useRef(false);

  /**
   * Poursuit une fois la commande connue du serveur. Un moyen en ligne n'est
   * pas réglé par la seule création : il faut ouvrir la page du prestataire.
   */
  const proceed = (order) => {
    cart.setLastOrder(order);
    cart.clearCart();
    void trackOrder(order);

    const needsPayment =
      isOnlinePayment(order.paymentMethod) &&
      order.paymentStatus !== 'PAID' &&
      order.paymentStatus !== 'AUTHORIZED';

    if (needsPayment) {
      // `paymentUrl` peut manquer (réponse tronquée, reprise après 409) :
      // l'écran Paiement sait la redemander via GET /orders/:id/payment-url.
      navigation.replace('Paiement', {
        orderId: order.id,
        paymentUrl: order.paymentUrl ?? null,
        // Le retour arrière y est intercepté : la pile en dessous est un
        // tunnel au panier déjà vidé.
        fromCheckout: true,
      });
      return;
    }
    goToMain(navigation, 'Commandes');
  };

  const handlePay = async () => {
    if (submitting.current) return;
    if (!items.length || !restaurant || !address || !cart.payment) {
      Alert.alert(tr('Commande'), tr('Votre commande est incomplète (panier, adresse ou paiement manquant).'));
      return;
    }
    submitting.current = true;
    setLoading(true);
    try {
      // POST /orders : le backend valide le panier, recalcule les totaux,
      // applique le coupon puis initie le paiement chez le prestataire.
      const order = await createOrder(cart, idemRef.current.key);

      // Échec à l'initiation : le backend a annulé la commande. Une nouvelle
      // tentative doit créer une vraie nouvelle commande, donc clé neuve —
      // sinon le rejeu retomberait indéfiniment sur la commande annulée.
      if (order?.paymentStatus === 'FAILED') {
        idemRef.current = { key: newIdempotencyKey(), signature: cartSignature };
        Alert.alert(
          tr('Paiement'),
          tr("Le paiement n'a pas pu être lancé et la commande a été annulée. Vous pouvez réessayer."),
        );
        return;
      }

      idemRef.current = { key: newIdempotencyKey(), signature: cartSignature };
      proceed(order);
    } catch (e) {
      // 409 = rejeu idempotent : la commande existe déjà côté serveur, seule
      // la réponse s'était perdue. On la récupère au lieu d'afficher une
      // erreur qui pousserait le client à commander une deuxième fois.
      const existingId = e?.status === 409 ? e?.body?.resourceId : null;
      if (existingId) {
        try {
          proceed(await getOrder(existingId));
          return;
        } catch (e2) {
          Alert.alert(tr('Commande'), e2.message);
          return;
        }
      }
      Alert.alert(tr('Commande'), e.message);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  return (
    <View style={[S.container, { paddingTop: insets.top }]}>
      {/* Header */}
      <View style={S.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={tr('Retour')} hitSlop={BACK_HIT_SLOP} onPress={() => navigation.goBack()}>
          <Text style={S.backIcon}>←</Text>
        </TouchableOpacity>
        <Text style={S.headerTitle}>{tr('Récapitulatif')}</Text>
        <View style={{ width: 32 }} />
      </View>

      {/* Step indicator */}
      <View style={S.stepBar}>
        {[tr('Adresse'), tr('Paiement')].map((s, i) => (
          <View key={s} style={S.stepItem}>
            <View style={[S.stepCircle, S.stepCircleDone]}>
              <Text style={S.stepNum}>{i < 1 ? '✓' : '2'}</Text>
            </View>
            <Text style={[S.stepLabel, i === 1 && S.stepLabelActive]}>{s}</Text>
            {i < 1 && <View style={[S.stepLine, S.stepLineDone]} />}
          </View>
        ))}
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 140, gap: 16, paddingHorizontal: 20 }}>

        {/* Restaurant info */}
        <View style={S.restaurantCard}>
          {restaurant?.image ? (
            <Image source={restaurant.image} style={S.restaurantPhoto} resizeMode="cover" />
          ) : (
            <View style={S.restaurantEmojiBg}><Text style={S.restaurantEmoji}>🍽️</Text></View>
          )}
          <View style={S.restaurantInfo}>
            <Text style={S.restaurantName}>{restaurant?.name}</Text>
            <View style={S.restaurantMetaRow}>
              {restaurant?.rating ? <Text style={S.restaurantMeta}>⭐ {restaurant.rating} ·</Text> : null}
              <Ionicons name="time-outline" size={12} color={C.placeholder} style={{ marginHorizontal: 3 }} />
              <Text style={S.restaurantMeta}>{restaurant?.time}</Text>
            </View>
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('Panier')} hitSlop={BACK_HIT_SLOP} accessibilityRole="button">
            <Text style={S.modifyLink}>{tr('Modifier')}</Text>
          </TouchableOpacity>
        </View>

        {/* Items */}
        <View style={S.card}>
          <Text style={S.cardTitle}>{tr('Articles commandés')}</Text>
          {items.map((item, i) => (
            <View key={item.id}>
              <View style={S.itemRow}>
                {item.image ? (
                  <Image source={item.image} style={S.itemPhoto} resizeMode="cover" />
                ) : (
                  <View style={S.itemImageBg}><Text style={S.itemEmoji}>{item.emoji ?? '🍽️'}</Text></View>
                )}
                <View style={S.itemInfo}>
                  <Text style={S.itemName}>{item.qty}× {item.name}</Text>
                  <Text style={S.itemDesc}>{item.note || item.desc}</Text>
                </View>
                <Text style={S.itemPrice}>{(item.price * item.qty).toLocaleString()}</Text>
              </View>
              {i < items.length - 1 && <View style={S.divider} />}
            </View>
          ))}
        </View>

        {/* Delivery address */}
        <View style={S.card}>
          <View style={S.cardHeaderRow}>
            <Text style={S.cardTitle}>{tr('Livraison')}</Text>
            <TouchableOpacity onPress={() => navigation.navigate('AdresseLivraison')} hitSlop={BACK_HIT_SLOP} accessibilityRole="button">
              <Text style={S.modifyLink}>{tr('Modifier')}</Text>
            </TouchableOpacity>
          </View>
          <View style={S.addrRow}>
            <Text style={S.addrIcon}>📍</Text>
            <View style={S.addrText}>
              <Text style={S.addrType}>{addressDisplayLabel(address?.label)}</Text>
              <Text style={S.addrAddress}>{address?.line}</Text>
              {/* Pas de délai de repli inventé : sans donnée du restaurant,
                  la ligne disparaît. */}
              {restaurant?.time ? (
                // C'est la durée de préparation déclarée par le restaurant (le
                // panier et la fiche l'appellent ainsi), pas un délai de livraison.
                <Text style={S.addrEta}>⏱ {tr('Préparation estimée : {time}', { time: restaurant.time })}</Text>
              ) : null}
            </View>
          </View>
        </View>

        {/* Moyen de paiement — choisi ici même. Il avait son propre écran,
            pour deux choix seulement, avec un second résumé de commande :
            une étape de plus à franchir, en réseau lent, avant de payer. */}
        <View style={S.card}>
          <Text style={S.cardTitle}>{tr('Paiement')}</Text>
          {PAYMENT_METHODS.map((m) => {
            const active = payment.id === m.id;
            return (
              <TouchableOpacity
                key={m.id}
                style={[S.paymentRow, S.paymentOption, active && S.paymentOptionActive]}
                onPress={() => cart.setPayment({ id: m.id, api: m.api, label: m.label })}
                accessibilityRole="radio"
                accessibilityState={{ selected: active }}
              >
                <View style={S.paymentIcon}>
                  {m.logo
                    ? <Image source={m.logo} style={S.paymentLogo} resizeMode="contain" />
                    : <Text style={S.paymentEmoji}>{m.emoji}</Text>}
                </View>
                <View style={S.paymentInfo}>
                  <Text style={S.paymentName}>{m.label}</Text>
                  <Text style={S.paymentSub}>{m.desc}</Text>
                </View>
                <View style={[S.radioOuter, active && S.radioOuterActive]}>
                  {active && <View style={S.radioInner} />}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Promo — uniquement si un code a réellement été appliqué au panier */}
        {coupon && (
          <View style={S.promoApplied}>
            <Text style={S.promoAppliedIcon}>🏷️</Text>
            <View style={S.promoAppliedText}>
              <Text style={S.promoAppliedLabel}>{tr('Code {code} appliqué', { code: coupon.code })}</Text>
            </View>
            <Text style={S.promoAppliedSaving}>-{discount.toLocaleString()} FCFA</Text>
          </View>
        )}

        {/* Price breakdown */}
        <View style={S.priceCard}>
          <Text style={S.cardTitle}>{tr('Détail du prix')}</Text>
          {[
            { label: tr('Sous-total'), value: `${subtotal.toLocaleString()} FCFA` },
            { label: tr('Frais de livraison'), value: deliveryFee > 0 ? `${deliveryFee.toLocaleString()} FCFA` : tr('Gratuite'), color: deliveryFee > 0 ? undefined : C.darkGreen },
            ...(coupon ? [{ label: tr('Réduction ({code})', { code: coupon.code }), value: `-${discount.toLocaleString()} FCFA`, color: '#16A34A' }] : []),
            { label: tr('Service'), value: tr('Gratuit'), color: C.darkGreen },
          ].map((line, i) => (
            <View key={i} style={S.priceLine}>
              <Text style={S.priceLabel}>{line.label}</Text>
              <Text style={[S.priceValue, line.color && { color: line.color }]}>{line.value}</Text>
            </View>
          ))}
          <View style={S.priceDivider} />
          <View style={S.priceLine}>
            <Text style={S.priceTotalLabel}>{tr('Total à payer')}</Text>
            <Text style={S.priceTotalValue}>{total.toLocaleString()} FCFA</Text>
          </View>
        </View>

        {/* Legal note */}
        <Text style={S.legalNote}>
          {tr('En passant cette commande, vous acceptez nos ')}
          <Text style={S.legalLink} onPress={() => navigation.navigate('CGU')}>{tr('Conditions Générales')}</Text>
          {tr(' et notre ')}
          <Text style={S.legalLink} onPress={() => navigation.navigate('CGU')}>{tr('Politique de remboursement')}</Text>.
        </Text>
      </ScrollView>

      {/* Pay CTA */}
      <View style={[S.payBar, { paddingBottom: insets.bottom + 12 }]}>
        <View style={S.payBarTop}>
          <Text style={S.payBarLabel}>
            {tr('Total à payer via {method}', { method: payment.label })}
          </Text>
          <Text style={S.payBarAmount}>{total.toLocaleString()} FCFA</Text>
        </View>
        <TouchableOpacity style={[S.payBtn, loading && S.payBtnLoading]} onPress={handlePay} disabled={loading}>
          <Text style={S.payBtnText}>
            {loading
              ? `⏳ ${tr('Traitement en cours...')}`
              : `💳 ${tr('Payer {amount} FCFA', { amount: total.toLocaleString() })}`}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16 },
  backIcon: { fontSize: 22, color: C.darkGreen, padding: 4 },
  headerTitle: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  stepBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 16, gap: 0 },
  stepItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepCircle: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.mediumGray, justifyContent: 'center', alignItems: 'center' },
  stepCircleDone: { backgroundColor: C.darkGreen },
  stepNum: { fontSize: 12, fontFamily: Fonts.manrope.bold, color: C.white },
  stepLabel: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.placeholder },
  stepLabelActive: { color: C.darkGreen },
  stepLine: { width: 32, height: 2, backgroundColor: C.mediumGray, marginHorizontal: 4 },
  stepLineDone: { backgroundColor: C.darkGreen },
  restaurantCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.white, borderRadius: 16, padding: 16, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  restaurantEmojiBg: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.lightGray, justifyContent: 'center', alignItems: 'center' },
  restaurantPhoto: { width: 48, height: 48, borderRadius: 24 },
  restaurantEmoji: { fontSize: 26 },
  restaurantInfo: { flex: 1, gap: 4 },
  restaurantName: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  restaurantMetaRow: { flexDirection: 'row', alignItems: 'center' },
  restaurantMeta: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  modifyLink: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.gold },
  card: { backgroundColor: C.white, borderRadius: 20, padding: 20, gap: 14, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 15, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  itemRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  itemImageBg: { width: 48, height: 48, borderRadius: 12, backgroundColor: C.offWhite, justifyContent: 'center', alignItems: 'center' },
  itemPhoto: { width: 48, height: 48, borderRadius: 12 },
  itemEmoji: { fontSize: 26 },
  itemInfo: { flex: 1, gap: 3 },
  itemName: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  itemDesc: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  itemPrice: { fontSize: 14, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  divider: { height: 1, backgroundColor: C.offWhite, marginVertical: 4 },
  addrRow: { flexDirection: 'row', gap: 12 },
  addrIcon: { fontSize: 20, marginTop: 2 },
  addrText: { flex: 1, gap: 3 },
  addrType: { fontSize: 12, fontFamily: Fonts.manrope.bold, color: C.darkGreen, textTransform: 'uppercase' },
  addrAddress: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.charcoal },
  addrEta: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.gold },
  paymentRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  paymentOption: { marginTop: 10, padding: 12, minHeight: 56, borderRadius: 14, borderWidth: 1.5, borderColor: C.lightGray },
  paymentOptionActive: { borderColor: C.darkGreen, backgroundColor: C.offWhite },
  radioOuter: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: C.mediumGray, justifyContent: 'center', alignItems: 'center' },
  radioOuterActive: { borderColor: C.darkGreen },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.darkGreen },
  paymentIcon: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  paymentEmoji: { fontSize: 24 },
  paymentLogo: { width: 44, height: 44 },
  paymentInfo: { flex: 1, gap: 2 },
  paymentName: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  paymentSub: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  paymentSecure: { backgroundColor: C.darkGreen + '12', borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  paymentSecureText: { fontSize: 11, fontFamily: Fonts.manrope.semiBold, color: C.darkGreen },
  promoApplied: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#F0FDF4', borderRadius: 16, padding: 14, borderWidth: 1, borderColor: '#BBF7D0' },
  promoAppliedIcon: { fontSize: 22 },
  promoAppliedText: { flex: 1, gap: 2 },
  promoAppliedLabel: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: '#166534' },
  promoAppliedSub: { fontSize: 11, fontFamily: Fonts.manrope.regular, color: '#16A34A' },
  promoAppliedSaving: { fontSize: 15, fontFamily: Fonts.epilogue.bold, color: '#16A34A' },
  priceCard: { backgroundColor: C.white, borderRadius: 20, padding: 20, gap: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  priceLine: { flexDirection: 'row', justifyContent: 'space-between' },
  priceLabel: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  priceValue: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  priceDivider: { height: 1, backgroundColor: C.offWhite },
  priceTotalLabel: { fontSize: 16, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  priceTotalValue: { fontSize: 16, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  legalNote: { fontSize: 11, fontFamily: Fonts.manrope.regular, color: C.placeholder, textAlign: 'center', lineHeight: 18, paddingHorizontal: 8 },
  legalLink: { color: C.gold, fontFamily: Fonts.manrope.semiBold },
  payBar: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: C.white, paddingHorizontal: 20, paddingTop: 12, gap: 10, shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 10 },
  payBarTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  payBarLabel: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  payBarAmount: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  payBtn: { height: 60, backgroundColor: C.darkGreen, borderRadius: 100, justifyContent: 'center', alignItems: 'center' },
  payBtnLoading: { backgroundColor: C.mediumGreen },
  payBtnText: { color: C.white, fontSize: 17, fontFamily: Fonts.manrope.bold },
});
