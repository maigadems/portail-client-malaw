import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import MalawLogo from './MalawLogo';
import { tr } from '../i18n/tr';

// Retour (16 px) et panier (24 px) : zones de tap élargies à 44 px et plus,
// sans changer le dessin de la barre.
const BACK_HIT_SLOP = { top: 14, bottom: 14, left: 14, right: 14 };
const ICON_HIT_SLOP = { top: 12, bottom: 12, left: 12, right: 12 };

export default function TopBar({ showLocation = false, location = 'Dakar, Sénégal', onLocationPress, onCartPress, onBellPress, unreadCount = 0, onMenuPress, title, subtitle = null, showBack = false, onBackPress, backDisabled = false, right = null }) {
  const insets = useSafeAreaInsets();
  const C = useColors();
  const { t } = useLang();
  // Nombre d'articles du panier : affiché sur l'icône du panier s'il y en a.
  const cartCount = useCart()?.itemCount ?? 0;

  return (
    <View style={[styles(C).container, { paddingTop: insets.top }]}>
      {/* Rosace discrète, comme les en-têtes des pages commande et profil. */}
      <View style={styles(C).deco} pointerEvents="none" />
      <View style={styles(C).inner}>
        <View style={styles(C).left}>
          {showBack ? (
            <TouchableOpacity
              onPress={onBackPress}
              disabled={backDisabled}
              style={[styles(C).backBtn, backDisabled && { opacity: 0.4 }]}
              hitSlop={BACK_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={t.nav.backLabel}
            >
              <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
            </TouchableOpacity>
          ) : null}
          <View style={styles(C).logoBgWhite}>
            <MalawLogo size={32} />
          </View>
          {showLocation ? (
            // Cliquable seulement si l'écran fournit une action (par exemple
            // activer la localisation) — sinon le bloc reste inerte comme
            // avant, sans retour visuel trompeur.
            <TouchableOpacity
              style={styles(C).locationContainer}
              onPress={onLocationPress}
              disabled={!onLocationPress}
              activeOpacity={0.7}
              accessibilityRole={onLocationPress ? 'button' : undefined}
            >
              <Text style={styles(C).locationLabel}>{t.nav.deliveredTo}</Text>
              <View style={styles(C).locationRow}>
                <Text style={styles(C).locationText} numberOfLines={1}>{location}</Text>
                <View style={styles(C).chevron} />
              </View>
            </TouchableOpacity>
          ) : null}
          {/* Titre aligné après le logo : centré, il chevauchait le bouton
              retour et le logo sur les petits écrans. */}
          {!showLocation && title ? (
            subtitle ? (
              <View style={styles(C).titleBlock}>
                <Text style={styles(C).title} numberOfLines={1}>{title}</Text>
                <Text style={styles(C).subtitle} numberOfLines={1}>{subtitle}</Text>
              </View>
            ) : (
              <Text style={styles(C).title} numberOfLines={1}>{title}</Text>
            )
          ) : null}
        </View>

        <View style={styles(C).right}>
          {right}
          {onMenuPress ? (
            <TouchableOpacity
              onPress={onMenuPress}
              style={styles(C).iconBtn}
              hitSlop={ICON_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={t.nav.menuLabel}
            >
              <View style={styles(C).menuIcon}>
                <View style={styles(C).menuLine} />
                <View style={styles(C).menuLine} />
                <View style={styles(C).menuLine} />
              </View>
            </TouchableOpacity>
          ) : null}
          {onBellPress ? (
            <TouchableOpacity
              onPress={onBellPress}
              style={styles(C).iconBtn}
              hitSlop={ICON_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={unreadCount > 0
                ? `${tr('Notifications')} (${unreadCount})`
                : tr('Notifications')}
            >
              <Ionicons name="notifications-outline" size={22} color={C.emerald} />
              {unreadCount > 0 ? (
                <View style={styles(C).badge}>
                  <Text style={styles(C).badgeText}>{unreadCount > 9 ? '9+' : String(unreadCount)}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          ) : null}
          {onCartPress ? (
            <TouchableOpacity
              onPress={onCartPress}
              style={styles(C).iconBtn}
              hitSlop={ICON_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={cartCount > 0 ? `${t.nav.cart} (${cartCount})` : t.nav.cart}
            >
              <Ionicons name="cart-outline" size={22} color={C.emerald} />
              {cartCount > 0 ? (
                <View style={styles(C).cartBadge}>
                  <Text style={styles(C).cartBadgeText}>{cartCount > 99 ? '99+' : String(cartCount)}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          ) : null}
        </View>
      </View>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  // Même vert et mêmes coins arrondis que les en-têtes des pages commande
  // (livrée, annulée) et du profil.
  container: {
    backgroundColor: '#1A3D2B',
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    overflow: 'hidden',
    zIndex: 1,
  },
  deco: {
    position: 'absolute',
    right: -60,
    top: -70,
    width: 170,
    height: 170,
    borderRadius: 85,
    borderWidth: 16,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  logoBgWhite: {
    width: 40,
    height: 40,
    borderRadius: 20,
    // Blanc fixe : en thème sombre, C.white est sombre et le logo s'y perdait.
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  inner: { height: 68, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', position: 'relative' },
  left: { flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 },
  right: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  locationContainer: { marginLeft: 4, flexShrink: 1 },
  locationLabel: { color: C.activeGold, fontSize: 10, fontFamily: Fonts.manrope.bold, lineHeight: 12 },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  locationText: { color: C.emerald, fontSize: 14, fontFamily: Fonts.manrope.semiBold, lineHeight: 20, maxWidth: 170 },
  chevron: { width: 6, height: 4, borderLeftWidth: 3, borderRightWidth: 3, borderTopWidth: 4, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: C.emerald },
  title: {
    flexShrink: 1,
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: Fonts.epilogue.bold,
  },
  titleBlock: { flexShrink: 1 },
  subtitle: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 12,
    fontFamily: Fonts.manrope.semiBold,
    marginTop: 1,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  iconBtn: { width: 24, height: 24, justifyContent: 'center', alignItems: 'center' },
  badge: { position: 'absolute', top: -6, right: -8, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, backgroundColor: '#DC2626', justifyContent: 'center', alignItems: 'center' },
  badgeText: { color: '#FFFFFF', fontSize: 9, fontFamily: Fonts.manrope.bold, lineHeight: 12 },
  // Pastille dorée : se distingue de la rouge de la cloche, lisible sur la barre verte.
  cartBadge: { position: 'absolute', top: -6, right: -9, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 4, backgroundColor: C.lightGold, justifyContent: 'center', alignItems: 'center' },
  cartBadgeText: { color: '#012D1D', fontSize: 9, fontFamily: Fonts.manrope.bold, lineHeight: 12 },
  menuIcon: { gap: 4 },
  menuLine: { width: 18, height: 2, backgroundColor: C.emerald, borderRadius: 1 },
});
