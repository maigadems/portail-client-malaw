import React, { useEffect, useState } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Animated, Easing, AccessibilityInfo,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { POSTICHES } from '../constants/postiches';

// Photo de chaque spécialité (assets/categories, recadrées en carré). Les
// `require` sont statiques : Metro doit les connaître à la compilation.
// Une spécialité sans photo garde sa tuile à pictogramme.
const POSTICHE_PHOTOS = {
  Dibi: require('../../assets/categories/dibi.jpg'),
  Sandwich: require('../../assets/categories/sandwich.jpg'),
  Thieb: require('../../assets/categories/thieb.jpg'),
  Grillades: require('../../assets/categories/grillades.jpg'),
  Libanais: require('../../assets/categories/libanais.jpg'),
  PIZZA: require('../../assets/categories/pizza.webp'),
  Poisson: require('../../assets/categories/poisson.jpg'),
  Viande: require('../../assets/categories/viande.jpg'),
  'Fruit de mer': require('../../assets/categories/fruit-de-mer.jpg'),
  Burgers: require('../../assets/categories/burgers.jpg'),
  Desserts: require('../../assets/categories/desserts.jpg'),
  Boissons: require('../../assets/categories/boissons.jpg'),
};

// Repli : un pictogramme et une teinte pastel par spécialité sans photo.
// Une spécialité ajoutée plus tard retombe sur le pictogramme générique.
const TILE_COLORS = ['#FCEBD2', '#FFE0D6', '#DDE8DF', '#F5E0EE', '#DCE6F8'];
// Taille de la photo, épaisseur de la bordure et largeur du reflet.
const PHOTO_SIZE = 64;
const RING_THICKNESS = 3;
const SHINE_WIDTH = 28;

const POSTICHE_ICONS = {
  Dibi: 'fire',
  Sandwich: 'baguette',
  Thieb: 'bowl-mix',
  Grillades: 'grill',
  Libanais: 'food-variant',
  PIZZA: 'pizza',
  Poisson: 'fish',
  Viande: 'food-steak',
  'Fruit de mer': 'fish',
  Burgers: 'hamburger',
  Desserts: 'cake',
  Boissons: 'cup',
};

/**
 * Liste horizontale des catégories (spécialités) en tuiles photo. Toucher une
 * tuile la sélectionne ; la toucher à nouveau retire le filtre.
 *
 * @param active   spécialité sélectionnée, ou null
 * @param onSelect appelé avec la nouvelle sélection (la spécialité, ou null)
 * @param only     si fourni, seules ces catégories s'affichent (ex. celles qui
 *                 contiennent un plat) ; null/absent = toutes
 */
export default function CategoryTiles({ active, onSelect, only = null, style }) {
  const C = useColors();
  const S = styles(C);

  // Un seul reflet partagé par toutes les tuiles : une passe sur la bordure,
  // une pause, puis on recommence. Coupé quand l'utilisateur a demandé de
  // réduire les animations.
  const [sweep] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let loop;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled || reduce) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(sweep, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.delay(1500),
        ]),
      );
      loop.start();
    });
    return () => { cancelled = true; loop?.stop(); };
  }, [sweep]);
  const shineX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-SHINE_WIDTH, PHOTO_SIZE + SHINE_WIDTH] });

  const visible = only ? POSTICHES.filter((p) => only.includes(p)) : POSTICHES;
  if (visible.length === 0) return null;

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[S.scroll, style]}
      contentContainerStyle={S.content}
      keyboardShouldPersistTaps="handled"
    >
      {visible.map((p, i) => {
        const isActive = active === p;
        return (
          <TouchableOpacity
            key={p}
            style={S.tile}
            onPress={() => onSelect(isActive ? null : p)}
            accessibilityRole="button"
            accessibilityState={{ selected: isActive }}
          >
            {POSTICHE_PHOTOS[p] ? (
              // Bordure verte épaisse et étincelante : un anneau plein dans le vert
              // de l'app, un reflet clair qui le balaie ; la photo est dedans.
              <View style={[S.ring, isActive && S.ringActive]}>
                <Animated.View pointerEvents="none" style={[S.shine, { transform: [{ translateX: shineX }] }]}>
                  <LinearGradient
                    style={StyleSheet.absoluteFill}
                    colors={['rgba(255,255,255,0)', 'rgba(209,250,229,0.95)', 'rgba(255,255,255,0)']}
                    start={{ x: 0, y: 0.5 }}
                    end={{ x: 1, y: 0.5 }}
                  />
                </Animated.View>
                <View style={S.photoFrame}>
                  <Image source={POSTICHE_PHOTOS[p]} style={S.photo} resizeMode="cover" accessibilityIgnoresInvertColors />
                </View>
              </View>
            ) : (
              <View style={[S.icon, { backgroundColor: TILE_COLORS[i % TILE_COLORS.length] }, isActive && S.iconActive]}>
                <MaterialCommunityIcons name={POSTICHE_ICONS[p] ?? 'food'} size={26} color={isActive ? '#FFFFFF' : '#2B3A2F'} />
              </View>
            )}
            <Text style={[S.label, isActive && S.labelActive]} numberOfLines={1}>{p}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

const styles = (C) => StyleSheet.create({
  scroll: { flexGrow: 0 },
  content: { paddingHorizontal: 24, gap: 12 },
  tile: { width: 68, alignItems: 'center', gap: 6 },
  // Anneau de 64 px : fond vert plein, la photo y est posée avec RING_THICKNESS
  // px de marge. L'anneau actif prend le vert vif des favoris et une lueur.
  ring: { width: PHOTO_SIZE, height: PHOTO_SIZE, borderRadius: 22, padding: RING_THICKNESS, overflow: 'hidden', backgroundColor: C.darkGreen },
  ringActive: { backgroundColor: C.favorite },
  shine: { position: 'absolute', top: 0, bottom: 0, left: 0, width: SHINE_WIDTH },
  photoFrame: { flex: 1, borderRadius: 22 - RING_THICKNESS, overflow: 'hidden' },
  photo: { width: '100%', height: '100%' },
  icon: { width: 64, height: 64, borderRadius: 20, justifyContent: 'center', alignItems: 'center' },
  iconActive: { backgroundColor: C.darkGreen },
  label: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  labelActive: { fontFamily: Fonts.manrope.bold, color: C.darkGreen },
});
