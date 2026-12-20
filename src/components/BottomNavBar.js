import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang } from '../context/LanguageContext';

/**
 * Espace à réserver au bas d'un écran d'onglet : la barre flottante recouvre
 * le contenu, sans cette marge le dernier élément resterait caché dessous.
 */
export const NAV_CLEARANCE = 100;

/** Même marge que sur les côtés : la pastille suit alors le galbe des coins de l'écran. */
const EDGE_MARGIN = 8;

// Couleurs des éléments sur le fond vert de la barre.
const ICON_ACTIVE = '#FFFFFF';
const ICON_INACTIVE = 'rgba(255,255,255,0.65)';

/**
 * Marge basse de la barre. Elle reste égale à celle des côtés pour épouser les
 * coins arrondis de l'écran, sauf quand le système réserve un vrai bandeau en
 * bas (boutons de navigation Android, indicateur d'accueil iOS) : la barre ne
 * doit pas passer dessous.
 */
function bottomMargin(inset) {
  if (Platform.OS === 'ios') return Math.max(inset - 14, EDGE_MARGIN);
  return inset >= 40 ? inset : EDGE_MARGIN;
}

/**
 * Hauteur à réserver en bas d'un écran qui n'est pas un onglet : la barre y est
 * posée sous le contenu plutôt que par-dessus, pour ne rien recouvrir (boutons
 * d'action, panier flottant…).
 */
export function navBarSpace(inset) {
  return NAV_CLEARANCE - EDGE_MARGIN + bottomMargin(inset);
}

const tabs = [
  { key: 'Accueil',   labelKey: 'home',    icon: 'home-outline',    iconActive: 'home' },
  { key: 'Recherche', labelKey: 'search',  icon: 'search-outline',  iconActive: 'search' },
  { key: 'Commandes', labelKey: 'orders',  icon: 'receipt-outline', iconActive: 'receipt' },
  { key: 'Profil',    labelKey: 'profile', icon: 'person-outline',  iconActive: 'person' },
];

export default function BottomNavBar({ activeTab, onTabPress }) {
  const insets = useSafeAreaInsets();
  const C = useColors();
  const S = styles(C);
  const { t } = useLang();

  return (
    <View style={[S.outer, { paddingBottom: bottomMargin(insets.bottom) }]} pointerEvents="box-none">
    <View style={S.container} accessibilityRole="tablist">
      {tabs.map(({ key, labelKey, icon, iconActive }) => {
        const isActive = activeTab === key;
        return (
          <TouchableOpacity
            key={key}
            onPress={() => onTabPress(key)}
            style={S.tab}
            activeOpacity={0.7}
            accessibilityRole="tab"
            accessibilityState={{ selected: isActive }}
          >
            <View style={[S.iconWrap, isActive && S.iconWrapActive]}>
              <Ionicons name={isActive ? iconActive : icon} size={22} color={isActive ? ICON_ACTIVE : ICON_INACTIVE} />
            </View>
            <Text style={[S.label, isActive && S.activeLabel]}>{t.nav[labelKey]}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  // Barre flottante : posée par-dessus le contenu, sans aucun fond autour de
  // la pastille. `pointerEvents="box-none"` laisse passer les touches dans les
  // marges, le contenu reste défilable tout autour.
  outer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: EDGE_MARGIN },
  container: {
    flexDirection: 'row',
    // Fond vert de l'app, éléments clairs dessus.
    backgroundColor: C.darkGreen,
    // Rayon supérieur à la demi-hauteur : la barre est une pastille complète,
    // dont les extrémités sont concentriques avec les coins de l'écran.
    borderRadius: 44,
    paddingTop: 6,
    paddingHorizontal: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
    // Pas de hauteur fixe : la marge du bas du téléphone est portée par
    // `outer`, pour que l'icône et le libellé ne soient jamais rognés.
  },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, paddingTop: 4, paddingBottom: 8 },
  iconWrap: { width: 48, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  iconWrapActive: { backgroundColor: 'rgba(255,255,255,0.18)' },
  label: { fontSize: 11, fontFamily: Fonts.manrope.semiBold, color: ICON_INACTIVE },
  activeLabel: { color: ICON_ACTIVE, fontFamily: Fonts.manrope.bold },
});
