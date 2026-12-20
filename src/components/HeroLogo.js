import React from 'react';
import { View, StyleSheet } from 'react-native';
import MalawLogo from './MalawLogo';

/**
 * Logo Malaw sur pastille blanche, pour les en-têtes verts faits main
 * (profil, commande livrée ou annulée). Même rendu que dans TopBar : la
 * marque reste visible en haut de chaque page.
 */
export default function HeroLogo({ size = 40 }) {
  return (
    <View style={[styles.bubble, { width: size, height: size, borderRadius: size / 2 }]}>
      <MalawLogo size={Math.round(size * 0.8)} />
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: { backgroundColor: '#FFFFFF', justifyContent: 'center', alignItems: 'center' },
});
