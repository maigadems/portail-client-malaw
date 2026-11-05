import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useTr } from '../context/LanguageContext';

/**
 * À la place de données qui n'ont pas pu être chargées (serveur injoignable,
 * par exemple) : le dit, et propose de recharger. Une zone laissée vide se
 * lit comme « vous n'avez rien », ce qui est faux.
 */
export default function DataUnavailable({ onRetry, message }) {
  const C = useColors();
  const tr = useTr();
  const S = styles(C);
  return (
    <View style={S.box} accessibilityRole="alert">
      <Ionicons name="cloud-offline-outline" size={28} color={C.placeholder} />
      <Text style={S.text}>{message ?? tr('Données indisponibles pour le moment.')}</Text>
      <TouchableOpacity style={S.btn} onPress={onRetry} accessibilityRole="button">
        <Text style={S.btnText}>{tr('Réessayer')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  box: { alignItems: 'center', gap: 10, paddingVertical: 20, paddingHorizontal: 16 },
  text: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.placeholder, textAlign: 'center', lineHeight: 21 },
  btn: { minHeight: 44, paddingHorizontal: 22, borderRadius: 100, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center' },
  btnText: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.manrope.bold },
});
