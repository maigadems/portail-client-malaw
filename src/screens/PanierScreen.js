import React, { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, TextInput, ActivityIndicator,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang, useTr } from '../context/LanguageContext';
import TopBar from '../components/TopBar';
import { useCart } from '../context/CartContext';
import { getRestaurant, toMenuItemCard } from '../api/restaurants';
import { validateCoupon } from '../api/orders';
import { pickSides } from '../api/cartSuggestions';
import { Alert } from '../components/AppAlert';

// Boutons de 32 px, zone de tap élargie à 48 px.
const QTY_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };
const ICON_HIT_SLOP = { top: 10, bottom: 10, left: 10, right: 10 };

const fcfa = (n) => `${Math.round(n).toLocaleString('fr-FR')} F`;

export default function PanierScreen({ navigation }) {
  const tr = useTr();
  const C = useColors();
  const S = styles(C);
  const { t } = useLang();
  const c = t.cart;
  const insets = useSafeAreaInsets();
  const cart = useCart();
  const {
    restaurant, items, subtotal, deliveryFee, deliveryFeeExact, total, updateQty, itemCount,
  } = cart;

  // « Pour accompagner » : le menu du restaurant, sans ce qui est déjà au panier.
  const [menu, setMenu] = useState([]);
  useEffect(() => {
    let active = true;
    if (!restaurant?.id) return undefined;
    getRestaurant(restaurant.id)
      .then((d) => {
        if (!active || !d) return;
        setMenu((d.menu ?? []).map((m) => ({ ...toMenuItemCard(m), available: m.isAvailable !== false })));
      })
      .catch(() => {}); // suggestions facultatives : rien en cas d'échec
    return () => { active = false; };
  }, [restaurant?.id]);
  const sides = pickSides(menu, items);

  // Code promo : replié par défaut, comme sur la maquette.
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState('');

  const applyPromo = async () => {
    const code = promoCode.trim();
    if (!code || promoBusy) return;
    setPromoBusy(true);
    setPromoError('');
    try {
      cart.setCoupon(await validateCoupon(code, cart.couponBase));
      setPromoOpen(false);
      setPromoCode('');
    } catch (e) {
      setPromoError(e?.message ?? tr('Code promo invalide.'));
    } finally {
      setPromoBusy(false);
    }
  };

  const confirmClear = () => {
    Alert.alert(tr('Vider le panier'), tr('Tous les plats seront retirés du panier.'), [
      { text: tr('Annuler'), style: 'cancel' },
      { text: tr('Vider'), style: 'destructive', onPress: () => cart.clearCart() },
    ]);
  };

  const addSide = (dish) => {
    if (restaurant) cart.addItem(restaurant, dish);
  };

  if (!items.length) {
    return (
      <View style={S.container}>
        <TopBar title={c.title} showBack onBackPress={() => navigation.goBack()} />
        <View style={S.emptyWrap}>
          <Ionicons name="cart-outline" size={56} color={C.placeholder} />
          <Text style={S.emptyText}>{c.empty}</Text>
          <TouchableOpacity style={S.emptyBtn} onPress={() => navigation.goBack()}>
            <Text style={S.emptyBtnText}>{c.continueShopping}</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const subtitle = [
    restaurant?.name ? tr('Chez {name}', { name: restaurant.name }) : null,
    restaurant?.time ?? null,
  ].filter(Boolean).join(' · ');

  return (
    <View style={S.container}>
      <TopBar
        title={c.title}
        subtitle={subtitle || null}
        showBack
        onBackPress={() => navigation.goBack()}
        right={(
          <TouchableOpacity
            style={S.trashBtn}
            onPress={confirmClear}
            hitSlop={ICON_HIT_SLOP}
            accessibilityRole="button"
            accessibilityLabel={tr('Vider le panier')}
          >
            <Ionicons name="trash-outline" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 220, paddingTop: 16 }}>
        {/* Plats du panier : une seule carte, lignes séparées. */}
        <View style={S.itemsCard}>
          {items.map((item, i) => (
            <View key={item.id} style={[S.itemRow, i > 0 && S.itemRowBorder]}>
              {item.image ? (
                <Image source={item.image} style={S.itemImage} resizeMode="cover" />
              ) : (
                <View style={[S.itemImage, S.itemImagePlaceholder]}>
                  <Text style={S.itemEmoji}>{item.emoji ?? '🍽️'}</Text>
                </View>
              )}
              <View style={S.itemInfo}>
                <Text style={S.itemName} numberOfLines={2}>{item.name}</Text>
                {item.note ? <Text style={S.itemNote} numberOfLines={1}>{item.note}</Text> : null}
                <Text style={S.itemPrice}>{fcfa(item.price * item.qty)}</Text>
              </View>
              <View style={S.qtyPill}>
                <TouchableOpacity
                  style={S.qtyBtn}
                  onPress={() => updateQty(item.id, -1)}
                  hitSlop={QTY_HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel={item.qty <= 1 ? tr('Retirer {name} du panier', { name: item.name }) : tr('Diminuer la quantité')}
                >
                  <Ionicons name={item.qty <= 1 ? 'trash-outline' : 'remove'} size={16} color={C.darkGreen} />
                </TouchableOpacity>
                <Text style={S.qtyValue}>{item.qty}</Text>
                <TouchableOpacity
                  style={S.qtyBtn}
                  onPress={() => updateQty(item.id, 1)}
                  hitSlop={QTY_HIT_SLOP}
                  accessibilityRole="button"
                  accessibilityLabel={tr('Augmenter la quantité')}
                >
                  <Ionicons name="add" size={16} color={C.darkGreen} />
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>

        {restaurant?.id ? (
          <TouchableOpacity
            style={S.addMoreBtn}
            onPress={() => navigation.navigate('DetailRestaurant', { restaurant })}
            accessibilityRole="button"
          >
            <Ionicons name="add" size={18} color={C.darkGreen} />
            <Text style={S.addMoreText}>{tr('Ajouter d’autres plats')}</Text>
          </TouchableOpacity>
        ) : null}

        {sides.length > 0 ? (
          <View style={S.sidesBlock}>
            <Text style={S.sectionTitle}>{tr('Pour accompagner')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.sidesRow}>
              {sides.map((dish) => (
                <View key={dish.id} style={S.sideCard}>
                  {dish.image ? (
                    <Image source={dish.image} style={S.sideImage} resizeMode="cover" />
                  ) : (
                    <View style={[S.sideImage, S.itemImagePlaceholder]}>
                      <Text style={S.sideEmoji}>{dish.emoji ?? '🍽️'}</Text>
                    </View>
                  )}
                  <View style={S.sideInfo}>
                    <Text style={S.sideName} numberOfLines={2}>{dish.name}</Text>
                    <Text style={S.sidePrice}>{fcfa(dish.price)}</Text>
                  </View>
                  <TouchableOpacity
                    style={S.sideAdd}
                    onPress={() => addSide(dish)}
                    hitSlop={QTY_HIT_SLOP}
                    accessibilityRole="button"
                    accessibilityLabel={tr('Ajouter {name} au panier', { name: dish.name })}
                  >
                    <Ionicons name="add" size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {/* Code promo */}
        <View style={S.promoCard}>
          {cart.coupon ? (
            <View style={S.promoRow}>
              <Ionicons name="pricetag" size={16} color={C.gold} />
              <Text style={S.promoText}>
                {tr('Code {code} · −{amount}', { code: cart.coupon.code, amount: fcfa(cart.discount) })}
              </Text>
              <TouchableOpacity onPress={() => cart.setCoupon(null)} hitSlop={ICON_HIT_SLOP} accessibilityRole="button">
                <Text style={S.promoRemove}>{tr('Retirer')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              style={S.promoRow}
              onPress={() => { setPromoOpen((v) => !v); setPromoError(''); }}
              accessibilityRole="button"
            >
              <Ionicons name="pricetag-outline" size={16} color={C.gold} />
              <Text style={S.promoText}>{tr('J’ai un code promo')}</Text>
              <Ionicons name={promoOpen ? 'chevron-up' : 'chevron-forward'} size={16} color={C.darkGray} />
            </TouchableOpacity>
          )}
          {promoOpen && !cart.coupon ? (
            <View style={S.promoForm}>
              <TextInput
                style={S.promoInput}
                value={promoCode}
                onChangeText={setPromoCode}
                placeholder={tr('Saisissez votre code')}
                placeholderTextColor={C.placeholder}
                autoCapitalize="characters"
                autoCorrect={false}
                autoFocus
                onSubmitEditing={applyPromo}
                returnKeyType="done"
              />
              <TouchableOpacity
                style={[S.promoApply, (!promoCode.trim() || promoBusy) && { opacity: 0.6 }]}
                onPress={applyPromo}
                disabled={!promoCode.trim() || promoBusy}
                accessibilityRole="button"
              >
                {promoBusy
                  ? <ActivityIndicator color="#FFFFFF" size="small" />
                  : <Text style={S.promoApplyText}>{tr('Appliquer')}</Text>}
              </TouchableOpacity>
            </View>
          ) : null}
          {promoError ? <Text style={S.promoError}>{promoError}</Text> : null}
        </View>
      </ScrollView>

      {/* Récapitulatif et action principale, fixés en bas. */}
      <View style={[S.checkoutBar, { paddingBottom: insets.bottom + 12 }]}>
        <View style={S.summaryLine}>
          <Text style={S.summaryLabel}>
            {tr('Sous-total · {n} articles', { n: itemCount })}
          </Text>
          <Text style={S.summaryValue}>{fcfa(subtotal)}</Text>
        </View>
        {/* Ordre du devis serveur : nourriture, frais de service, livraison, remise. */}
        {cart.serviceFee > 0 ? (
          <View style={S.summaryLine}>
            <Text style={S.summaryLabel}>{tr('Frais de service')}</Text>
            <Text style={S.summaryValue}>{fcfa(cart.serviceFee)}</Text>
          </View>
        ) : null}
        <View style={S.summaryLine}>
          <Text style={S.summaryLabel}>{c.delivery}</Text>
          <Text style={S.summaryValue}>
            {/* « ≈ » tant que l'adresse n'est pas choisie : estimation. */}
            {deliveryFee > 0 ? `${deliveryFeeExact ? '' : '≈ '}${fcfa(deliveryFee)}` : c.free}
          </Text>
        </View>
        {cart.deliveryDiscount > 0 ? (
          <View style={S.summaryLine}>
            <Text style={S.summaryLabel}>{tr('Livraison offerte')}</Text>
            <Text style={[S.summaryValue, { color: C.darkGreen }]}>−{fcfa(cart.deliveryDiscount)}</Text>
          </View>
        ) : cart.freeDelivery?.missingXof > 0 && cart.freeDelivery.remainingThisMonth > 0 ? (
          <Text style={[S.summaryLabel, { color: C.darkGreen }]}>
            {tr('Plus que {amount} pour la livraison offerte', { amount: fcfa(cart.freeDelivery.missingXof) })}
          </Text>
        ) : null}
        {cart.orderPromotionDiscount > 0 ? (
          <View style={S.summaryLine}>
            <Text style={S.summaryLabel}>{tr('Promotion du restaurant')}</Text>
            <Text style={[S.summaryValue, { color: C.darkGreen }]}>−{fcfa(cart.orderPromotionDiscount)}</Text>
          </View>
        ) : null}
        {cart.tax > 0 ? (
          <View style={S.summaryLine}>
            <Text style={S.summaryLabel}>{tr('Taxe')}</Text>
            <Text style={S.summaryValue}>{fcfa(cart.tax)}</Text>
          </View>
        ) : null}
        {cart.discount > 0 ? (
          <View style={S.summaryLine}>
            <Text style={S.summaryLabel}>{tr('Code promo')}</Text>
            <Text style={[S.summaryValue, { color: C.darkGreen }]}>−{fcfa(cart.discount)}</Text>
          </View>
        ) : null}
        {cart.couponError && cart.coupon ? (
          <Text style={S.promoError}>
            {tr('Le code {code} ne s’applique pas : {reason}', {
              code: cart.coupon.code,
              reason: cart.couponError.message,
            })}
          </Text>
        ) : null}
        <TouchableOpacity
          style={S.checkoutBtn}
          // L'adresse se choisit depuis la page Commander (carte « Livrer à »).
          onPress={() => navigation.navigate('RecapCommande')}
          accessibilityRole="button"
        >
          <Text style={S.checkoutText}>{tr('Passer la commande')}</Text>
          <Text style={S.checkoutAmount}>{fcfa(total)}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  trashBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.14)', justifyContent: 'center', alignItems: 'center' },

  itemsCard: { marginHorizontal: 16, backgroundColor: C.white, borderRadius: 20, paddingHorizontal: 14, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  itemRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.mediumGray },
  itemImage: { width: 56, height: 56, borderRadius: 12 },
  itemImagePlaceholder: { backgroundColor: C.lightGray, justifyContent: 'center', alignItems: 'center' },
  itemEmoji: { fontSize: 26 },
  itemInfo: { flex: 1, gap: 2 },
  itemName: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  itemNote: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  itemPrice: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.darkGreen, marginTop: 2 },
  qtyPill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.mediumGray, borderRadius: 100, paddingHorizontal: 4, paddingVertical: 2 },
  qtyBtn: { width: 28, height: 28, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  qtyValue: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal, minWidth: 16, textAlign: 'center' },

  addMoreBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'center', gap: 6, minHeight: 48, marginTop: 6 },
  addMoreText: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.darkGreen },

  sidesBlock: { marginTop: 4, gap: 10 },
  sectionTitle: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen, paddingHorizontal: 16 },
  sidesRow: { paddingHorizontal: 16, gap: 10 },
  sideCard: { width: 168, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.white, borderRadius: 16, padding: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 6, elevation: 1 },
  sideImage: { width: 44, height: 44, borderRadius: 10 },
  sideEmoji: { fontSize: 20 },
  sideInfo: { flex: 1, gap: 2 },
  sideName: { fontSize: 12, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  sidePrice: { fontSize: 11, fontFamily: Fonts.manrope.semiBold, color: C.placeholder },
  sideAdd: { width: 28, height: 28, borderRadius: 14, backgroundColor: C.gold, justifyContent: 'center', alignItems: 'center' },

  promoCard: { marginHorizontal: 16, marginTop: 18, backgroundColor: C.white, borderRadius: 16, borderWidth: 1, borderColor: C.mediumGray, paddingHorizontal: 14, gap: 10 },
  promoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50 },
  promoText: { flex: 1, fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  promoRemove: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.gold },
  promoForm: { flexDirection: 'row', gap: 8, paddingBottom: 12 },
  promoInput: { flex: 1, height: 44, borderRadius: 12, borderWidth: 1.5, borderColor: C.mediumGray, paddingHorizontal: 12, fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  promoApply: { height: 44, paddingHorizontal: 16, borderRadius: 12, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center' },
  promoApplyText: { color: '#FFFFFF', fontSize: 13, fontFamily: Fonts.manrope.bold },
  promoError: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: '#B3261E', paddingBottom: 12 },

  checkoutBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 14, gap: 6, backgroundColor: C.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 10 },
  summaryLine: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  summaryLabel: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  summaryValue: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  checkoutBtn: { marginTop: 8, minHeight: 56, backgroundColor: '#1A3D2B', borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 22 },
  checkoutText: { fontSize: 16, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },
  checkoutAmount: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: '#FFFFFF' },

  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 16, paddingHorizontal: 32 },
  emptyText: { fontSize: 16, fontFamily: Fonts.manrope.semiBold, color: C.darkGray, textAlign: 'center' },
  emptyBtn: { height: 52, paddingHorizontal: 28, borderRadius: 100, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center', marginTop: 8 },
  emptyBtnText: { color: C.white, fontSize: 15, fontFamily: Fonts.manrope.bold },
});
