import React, { useEffect } from 'react';
import { View, Text, StyleSheet, Animated } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import MalawLogo from '../components/MalawLogo';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getStoredUser } from '../api/client';
import { useTr } from '../context/LanguageContext';

/** Posé par le premier écran d'onboarding ; jamais effacé à la déconnexion. */
export const ONBOARDING_SEEN_KEY = '@malaw/onboardingSeen';

export default function SplashScreen({ navigation }) {
  const tr = useTr();
  const C = useColors();
  const S = styles(C);
  const insets = useSafeAreaInsets();
  const logoScale = new Animated.Value(0.8);
  const logoOpacity = new Animated.Value(0);
  const textOpacity = new Animated.Value(0);

  useEffect(() => {
    Animated.sequence([
      Animated.parallel([
        Animated.timing(logoOpacity, { toValue: 1, duration: 600, useNativeDriver: true }),
        Animated.spring(logoScale, { toValue: 1, friction: 6, useNativeDriver: true }),
      ]),
      Animated.timing(textOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
    ]).start();

    // Une session existe déjà sur l'appareil (connexion précédente) : on
    // saute directement à l'app plutôt que de rejouer Onboarding/Connexion
    // à chaque relance — sans ça, l'utilisateur devait se reconnecter après
    // chaque reload alors que sa session locale restait valide.
    //
    // L'onboarding ne se montre qu'une fois par installation : il était
    // rejoué à chaque déconnexion. Et l'attente est réduite au temps de
    // l'animation du logo (≈ 1 s) : 2,5 s fixes à chaque ouverture, en plus
    // de l'écran de démarrage natif, c'était long sur un téléphone lent.
    let active = true;
    const timer = setTimeout(async () => {
      const [user, seen] = await Promise.all([
        getStoredUser().catch(() => null),
        AsyncStorage.getItem(ONBOARDING_SEEN_KEY).catch(() => null),
      ]);
      if (!active) return;
      navigation.replace(user ? 'Main' : seen ? 'Connexion' : 'Onboarding1');
    }, 1000);
    return () => { active = false; clearTimeout(timer); };
  }, []);

  return (
    <View style={[S.container, { paddingBottom: insets.bottom }]}>
      {/* Decorative corner element top-left */}
      <View style={S.cornerDecor} />

      {/* Central brand cluster */}
      <View style={S.centerCluster}>
        <Animated.View style={[S.logoWrapper, { opacity: logoOpacity, transform: [{ scale: logoScale }] }]}>
          <View style={S.glowEffect} />
          <View style={S.logoBgWhite}>
            <MalawLogo size={96} />
          </View>
        </Animated.View>

        <Animated.View style={[S.brandName, { opacity: logoOpacity }]}>
          <Text style={S.brandText}>Malaw</Text>
        </Animated.View>
      </View>

      {/* Footer */}
      <Animated.View style={[S.footer, { opacity: textOpacity, paddingBottom: insets.bottom + 24 }]}>
        <Text style={S.tagline}>{tr('la gastronomie Dakaroise plus proche de vous')}</Text>
      </Animated.View>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cornerDecor: {
    position: 'absolute',
    top: -32,
    left: -32,
    width: 128,
    height: 128,
    backgroundColor: C.gold,
    opacity: 0.15,
    borderRadius: 32,
    transform: [{ rotate: '45deg' }],
  },
  centerCluster: {
    alignItems: 'center',
    gap: 24,
  },
  logoWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 128,
    height: 128,
  },
  glowEffect: {
    position: 'absolute',
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: C.gold,
    opacity: 0.15,
  },
  logoBgWhite: {
    width: 128,
    height: 128,
    borderRadius: 64,
    backgroundColor: C.white,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: C.darkGreen,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
  },
  logoCircle: {
    width: 128,
    height: 128,
    borderRadius: 64,
    backgroundColor: C.gold,
    justifyContent: 'center',
    alignItems: 'center',
  },
  logoLetter: {
    fontSize: 56,
    color: C.darkGreen,
    fontFamily: Fonts.epilogue.black,
  },
  brandName: {
    alignItems: 'center',
  },
  brandText: {
    fontSize: 48,
    color: '#FBF9F5',
    fontFamily: Fonts.epilogue.black,
    letterSpacing: -1,
  },
  footer: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 16,
    paddingHorizontal: 24,
  },
  tagline: {
    color: C.gold,
    fontSize: 14,
    fontFamily: Fonts.manrope.regular,
    textAlign: 'center',
  },
});
