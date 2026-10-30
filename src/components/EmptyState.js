import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Colors, Fonts } from '../constants/theme';
import { useTr } from '../context/LanguageContext';

// Fonction : les textes suivent la langue courante.
const presets = (tr) => ({
  cart: { icon: 'cart-outline', title: tr('Votre panier est vide'), subtitle: tr('Ajoutez des plats depuis nos restaurants partenaires pour commencer.'), cta: tr('Explorer les restaurants') },
  orders: { emoji: '📦', title: tr('Aucune commande'), subtitle: tr("Vous n'avez pas encore passé de commande. Votre prochaine aventure culinaire vous attend !"), cta: tr('Commander maintenant') },
  search: { emoji: '🔍', title: tr('Aucun résultat'), subtitle: tr("Essayez avec d'autres mots-clés ou explorez nos catégories."), cta: tr('Effacer la recherche') },
  favorites: { emoji: '❤️', title: tr('Aucun favori'), subtitle: tr('Enregistrez vos restaurants préférés pour les retrouver facilement.'), cta: tr('Découvrir des restaurants') },
  notifications: { emoji: '🔔', title: tr('Aucune notification'), subtitle: tr('Vous êtes à jour ! Les mises à jour de vos commandes apparaîtront ici.'), cta: null },
  address: { emoji: '📍', title: tr('Aucune adresse'), subtitle: tr('Ajoutez une adresse de livraison pour recevoir vos commandes.'), cta: tr('Ajouter une adresse') },
});

export default function EmptyState({ type = 'orders', onCta, customEmoji, customTitle, customSubtitle, customCta }) {
  const tr = useTr();
  const all = presets(tr);
  const preset = all[type] || all.orders;
  const icon = preset.icon;
  const emoji = customEmoji || preset.emoji;
  const title = customTitle || preset.title;
  const subtitle = customSubtitle || preset.subtitle;
  const cta = customCta || preset.cta;

  return (
    <View style={styles.container}>
      <View style={styles.iconWrapper}>
        <View style={styles.iconBg}>
          {icon ? <Ionicons name={icon} size={44} color={Colors.darkGreen} /> : <Text style={styles.emoji}>{emoji}</Text>}
        </View>
        <View style={styles.iconDecorLeft} />
        <View style={styles.iconDecorRight} />
      </View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
      {cta && onCta && (
        <TouchableOpacity style={styles.ctaBtn} onPress={onCta}>
          <Text style={styles.ctaBtnText}>{cta}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 40, gap: 16 },
  iconWrapper: { position: 'relative', width: 120, height: 120, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  iconBg: { width: 100, height: 100, borderRadius: 50, backgroundColor: Colors.darkGreen + '10', justifyContent: 'center', alignItems: 'center' },
  emoji: { fontSize: 48 },
  iconDecorLeft: { position: 'absolute', top: 8, left: 8, width: 16, height: 16, borderRadius: 8, backgroundColor: Colors.gold, opacity: 0.4 },
  iconDecorRight: { position: 'absolute', bottom: 8, right: 8, width: 12, height: 12, borderRadius: 6, backgroundColor: Colors.darkGreen, opacity: 0.25 },
  title: { fontSize: 20, fontFamily: Fonts.epilogue.bold, color: Colors.darkGreen, textAlign: 'center' },
  subtitle: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: Colors.darkGray, textAlign: 'center', lineHeight: 22 },
  ctaBtn: { marginTop: 8, height: 52, paddingHorizontal: 28, backgroundColor: Colors.darkGreen, borderRadius: 100, justifyContent: 'center', alignItems: 'center' },
  ctaBtnText: { color: Colors.white, fontSize: 15, fontFamily: Fonts.manrope.bold },
});
