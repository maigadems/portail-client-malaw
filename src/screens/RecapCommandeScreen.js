import React, { useEffect, useMemo, useRef, useState } from 'react';
import TopBar from '../components/TopBar';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, TextInput } from 'react-native';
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
import { staticMapUri } from '../api/staticMap';

/** Montants de pourboire proposés (FCFA). */
const TIP_CHOICES = [0, 200, 500, 1000];

export default function RecapCommandeScreen({ navigation }) {
  const C = useColors();
  const S = styles(C);
  const insets = useSafeAreaInsets();
  const tr = useTr();
  const cart = useCart();
  const { trackOrder } = useActiveOrder();
  const { restaurant, items, address, subtotal, deliveryFee, deliveryDistanceKm, total } = cart;
  const payment = paymentById(cart.payment?.id);

  // Le moyen se choisit maintenant sur cet écran : Wave est présélectionné
  // (comme l'était l'écran dédié) pour que « Payer » soit utilisable d'emblée.
  const setPayment = cart.setPayment;
  useEffect(() => {
    if (!cart.payment) setPayment({ id: payment.id, api: payment.api, label: payment.label });
  }, [cart.payment, payment, setPayment]);
  const [loading, setLoading] = useState(false);

  // Carte de l'adresse de livraison (image authentifiée, donc asynchrone).
  const [mapSource, setMapSource] = useState(null);
  const lat = address?.latitude;
  const lng = address?.longitude;
  useEffect(() => {
    let active = true;
    if (lat == null || lng == null) return undefined;
    staticMapUri({ latitude: lat, longitude: lng, width: 640, height: 260, zoom: 15 })
      .then((src) => { if (active) setMapSource(src); })
      .catch(() => {});
    return () => { active = false; };
  }, [lat, lng]);

  // Empreinte du panier : tant qu'elle ne bouge pas, les tentatives portent
  // sur la même intention de commande et doivent réutiliser la même clé.
  const cartSignature = useMemo(
    () =>
      JSON.stringify({
        r: restaurant?.id ?? null,
        a: address?.id ?? null,
        p: cart.payment?.api ?? null,
        n: cart.notes ?? '',
        t: cart.tip ?? 0,
        i: items.map((i) => [i.id, i.qty, i.note ?? '']),
      }),
    [restaurant?.id, address?.id, cart.payment?.api, cart.notes, cart.tip, items],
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
      // puis initie le paiement chez le prestataire.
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
      // Le total a bougé depuis le devis (taux, promotion, distance) : rien
      // n'est débité. On redemande le devis ; le client voit le nouveau
      // montant sur le bouton avant de confirmer à nouveau.
      if (e?.code === 'PRICE_CHANGED') cart.refreshQuote();
      Alert.alert(tr('Commande'), e.message);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  const openAddress = () => navigation.navigate('AdresseLivraison');
  const itemCount = items.reduce((n, i) => n + i.qty, 0);
  // Montant débité : total de la commande + pourboire (hors total).
  const tip = cart.tip ?? 0;
  const amount = (total + tip).toLocaleString('fr-FR');
  // Adresse choisie mais devis du serveur pas encore reçu (ou échoué).
  const quoting = !!address && cart.quotedTotal == null;

  return (
    <View style={S.container}>
      <TopBar title={tr('Commander')} showBack onBackPress={() => navigation.goBack()} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 260, paddingTop: 16, gap: 10, paddingHorizontal: 16 }}>

        {/* Livrer à — un appui sur la carte (ou « Modifier ») ouvre le choix
            de l'adresse : position actuelle, adresses enregistrées ou point
            placé sur la carte. */}
        <Text style={S.sectionTitle}>{tr('Livrer à')}</Text>
        <View style={S.card}>
          <TouchableOpacity
            style={S.mapBox}
            onPress={openAddress}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={tr('Modifier l’adresse de livraison')}
          >
            {mapSource ? (
              <Image source={mapSource} style={S.mapImage} resizeMode="cover" />
            ) : (
              <View style={S.mapFallback}>
                <Ionicons name="map-outline" size={28} color={C.darkGreen} />
              </View>
            )}
            <View style={S.pinHalo} pointerEvents="none">
              <Ionicons name="location" size={26} color="#1A3D2B" />
            </View>
          </TouchableOpacity>
          <TouchableOpacity style={S.addrRow} onPress={openAddress} activeOpacity={0.8} accessibilityRole="button">
            <View style={S.addrText}>
              {address ? (
                <>
                  <Text style={S.addrLine} numberOfLines={2}>{address.line}</Text>
                  <Text style={S.addrType} numberOfLines={1}>
                    {address.detail ? address.detail : addressDisplayLabel(address.label)}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={S.addrLine}>{tr('Choisir l’adresse de livraison')}</Text>
                  <Text style={S.addrType}>{tr('Ma position, une adresse enregistrée ou un point sur la carte')}</Text>
                </>
              )}
            </View>
            <Text style={S.modifyLink}>{address ? tr('Modifier') : tr('Choisir')}</Text>
          </TouchableOpacity>
          <View style={S.noteRow}>
            <Ionicons name="chatbubble-outline" size={16} color={C.placeholder} />
            <TextInput
              style={S.noteInput}
              value={cart.notes ?? ''}
              onChangeText={(v) => cart.setNotes?.(v)}
              placeholder={tr('Note au livreur (ex : appelez en arrivant)')}
              placeholderTextColor={C.placeholder}
              maxLength={200}
            />
          </View>
        </View>

        {/* Moyen de paiement — choisi ici même. */}
        <Text style={[S.sectionTitle, { marginTop: 8 }]}>{tr('Paiement')}</Text>
        <View style={[S.card, S.paymentCard]}>
          {PAYMENT_METHODS.map((m, i) => {
            const active = payment.id === m.id;
            return (
              <TouchableOpacity
                key={m.id}
                style={[S.paymentRow, i > 0 && S.paymentRowBorder]}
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
                  <Text style={[S.paymentName, active && { color: C.darkGreen }]}>{m.label}</Text>
                  <Text style={S.paymentSub}>{m.desc}</Text>
                </View>
                {active ? <Ionicons name="checkmark" size={20} color={C.darkGreen} /> : null}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Pourboire : versé en entier au livreur, en plus du total. */}
        <Text style={[S.sectionTitle, { marginTop: 8 }]}>{tr('Pourboire pour le livreur')}</Text>
        <View style={[S.card, S.tipCard]}>
          <Text style={S.paymentSub}>{tr('Facultatif. Il revient en entier à votre livreur.')}</Text>
          <View style={S.tipRow}>
            {TIP_CHOICES.map((value) => {
              const active = tip === value;
              return (
                <TouchableOpacity
                  key={value}
                  style={[S.tipChip, active && S.tipChipActive]}
                  onPress={() => cart.setTip?.(value)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                >
                  <Text style={[S.tipChipText, active && S.tipChipTextActive]}>
                    {value === 0 ? tr('Aucun') : `${value.toLocaleString('fr-FR')} F`}
                  </Text>
                </TouchableOpacity>
              );
            })}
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

      {/* Récapitulatif + paiement, fixés en bas */}
      <View style={[S.payBar, { paddingBottom: insets.bottom + 10 }]}>
        <View style={S.priceLine}>
          <Text style={S.priceLabel} numberOfLines={1}>
            {tr('{restaurant} · {n} articles', { restaurant: restaurant?.name ?? '', n: itemCount })}
          </Text>
          <Text style={S.priceValue}>{subtotal.toLocaleString('fr-FR')} F</Text>
        </View>
        {/* Lignes du devis serveur, dans l'ordre du cahier Finance :
            nourriture + frais de service + livraison + taxe − remise. */}
        {cart.serviceFee > 0 ? (
          <View style={S.priceLine}>
            <Text style={S.priceLabel}>{tr('Frais de service')}</Text>
            <Text style={S.priceValue}>{cart.serviceFee.toLocaleString('fr-FR')} F</Text>
          </View>
        ) : null}
        <View style={S.priceLine}>
          <Text style={S.priceLabel}>
            {deliveryDistanceKm != null
              ? tr('Livraison · {km} km', { km: deliveryDistanceKm.toFixed(1).replace('.', ',') })
              : tr('Livraison')}
          </Text>
          <Text style={S.priceValue}>
            {deliveryFee > 0 ? `${deliveryFee.toLocaleString('fr-FR')} F` : tr('Gratuite')}
          </Text>
        </View>
        {cart.deliveryDiscount > 0 ? (
          <View style={S.priceLine}>
            <Text style={S.priceLabel}>{tr('Livraison offerte')}</Text>
            <Text style={[S.priceValue, { color: C.darkGreen }]}>−{cart.deliveryDiscount.toLocaleString('fr-FR')} F</Text>
          </View>
        ) : cart.freeDelivery?.missingXof > 0 && cart.freeDelivery.remainingThisMonth > 0 ? (
          <Text style={[S.priceLabel, { color: C.darkGreen }]}>
            {tr('Plus que {amount} pour la livraison offerte', {
              amount: `${cart.freeDelivery.missingXof.toLocaleString('fr-FR')} F`,
            })}
          </Text>
        ) : null}
        {cart.orderPromotionDiscount > 0 ? (
          <View style={S.priceLine}>
            <Text style={S.priceLabel}>{tr('Promotion du restaurant')}</Text>
            <Text style={[S.priceValue, { color: C.darkGreen }]}>−{cart.orderPromotionDiscount.toLocaleString('fr-FR')} F</Text>
          </View>
        ) : null}
        {cart.tax > 0 ? (
          <View style={S.priceLine}>
            <Text style={S.priceLabel}>{tr('Taxe')}</Text>
            <Text style={S.priceValue}>{cart.tax.toLocaleString('fr-FR')} F</Text>
          </View>
        ) : null}
        {cart.discount > 0 ? (
          <View style={S.priceLine}>
            <Text style={S.priceLabel}>{tr('Code promo {code}', { code: cart.coupon?.code ?? '' })}</Text>
            <Text style={[S.priceValue, { color: C.darkGreen }]}>−{cart.discount.toLocaleString('fr-FR')} F</Text>
          </View>
        ) : null}
        {cart.pricingNotice ? <Text style={S.priceLabel}>{cart.pricingNotice}</Text> : null}
        <View style={[S.priceLine, { marginTop: 2 }]}>
          <Text style={S.priceTotalLabel}>{tr('Total')}</Text>
          <Text style={S.priceTotalValue}>{total.toLocaleString('fr-FR')} FCFA</Text>
        </View>
        {tip > 0 ? (
          <View style={S.priceLine}>
            <Text style={S.priceLabel}>{tr('Pourboire pour le livreur')}</Text>
            <Text style={S.priceValue}>+{tip.toLocaleString('fr-FR')} F</Text>
          </View>
        ) : null}
        {address ? (
          // Le bouton attend le devis du serveur : le montant affiché est
          // alors exactement celui qui sera débité.
          <TouchableOpacity
            style={[S.payBtn, (loading || quoting) && S.payBtnLoading]}
            onPress={quoting ? cart.refreshQuote : handlePay}
            disabled={loading}
            accessibilityRole="button"
          >
            {loading || quoting ? null : <Ionicons name="lock-closed" size={16} color="#FFFFFF" />}
            <Text style={S.payBtnText}>
              {loading
                ? tr('Traitement en cours...')
                : quoting
                  ? tr('Calcul du total… (toucher pour réessayer)')
                  : tr('Payer {amount} FCFA avec {method}', { amount, method: payment.label })}
            </Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={S.payBtn} onPress={openAddress} accessibilityRole="button">
            <Ionicons name="location" size={16} color="#FFFFFF" />
            <Text style={S.payBtnText}>{tr('Choisir l’adresse de livraison')}</Text>
          </TouchableOpacity>
        )}
        <Text style={S.payHint}>
          {tr('Vous validerez le paiement dans l’app {method}.', { method: payment.label })}
        </Text>
      </View>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  sectionTitle: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen, marginTop: 2 },
  card: { backgroundColor: C.white, borderRadius: 20, overflow: 'hidden', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },

  mapBox: { height: 120, backgroundColor: '#E8EFE6', justifyContent: 'center', alignItems: 'center' },
  mapImage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, width: '100%', height: '100%' },
  mapFallback: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'center', alignItems: 'center', opacity: 0.35 },
  pinHalo: { width: 52, height: 52, borderRadius: 26, backgroundColor: 'rgba(26,61,43,0.16)', justifyContent: 'center', alignItems: 'center' },
  addrRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14 },
  addrText: { flex: 1, gap: 3 },
  addrLine: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  addrType: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  modifyLink: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.darkGreen },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.mediumGray },
  noteInput: { flex: 1, minHeight: 48, fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.charcoal },

  paymentCard: { paddingHorizontal: 16 },
  paymentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 8 },
  paymentRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.mediumGray },
  paymentIcon: { width: 36, height: 36, borderRadius: 10, overflow: 'hidden', justifyContent: 'center', alignItems: 'center' },
  paymentEmoji: { fontSize: 22 },
  paymentLogo: { width: 36, height: 36 },
  paymentInfo: { flex: 1, gap: 2 },
  paymentName: { fontSize: 15, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  paymentSub: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },

  tipCard: { paddingHorizontal: 16, paddingVertical: 14, gap: 10 },
  tipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tipChip: { minHeight: 40, paddingHorizontal: 16, borderRadius: 100, borderWidth: 1, borderColor: C.mediumGray, justifyContent: 'center', alignItems: 'center' },
  tipChipActive: { backgroundColor: C.darkGreen, borderColor: C.darkGreen },
  tipChipText: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  tipChipTextActive: { color: '#FFFFFF' },

  legalNote: { fontSize: 11, fontFamily: Fonts.manrope.regular, color: C.placeholder, textAlign: 'center', lineHeight: 18, paddingHorizontal: 8, marginTop: 8 },
  legalLink: { color: C.gold, fontFamily: Fonts.manrope.semiBold },

  payBar: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: C.white, paddingHorizontal: 20, paddingTop: 14, gap: 6, borderTopLeftRadius: 24, borderTopRightRadius: 24, shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 10 },
  priceLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  priceLabel: { flexShrink: 1, fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  priceValue: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  priceTotalLabel: { fontSize: 16, fontFamily: Fonts.epilogue.bold, color: C.charcoal },
  priceTotalValue: { fontSize: 16, fontFamily: Fonts.epilogue.bold, color: C.charcoal },
  payBtn: { marginTop: 8, height: 56, backgroundColor: '#1A3D2B', borderRadius: 100, flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16 },
  payBtnLoading: { backgroundColor: C.mediumGreen },
  payBtnText: { color: '#FFFFFF', fontSize: 16, fontFamily: Fonts.manrope.bold },
  payHint: { fontSize: 11, fontFamily: Fonts.manrope.regular, color: C.placeholder, textAlign: 'center' },
});

