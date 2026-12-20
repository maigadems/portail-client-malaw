import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang } from '../context/LanguageContext';
import TopBar from '../components/TopBar';
import { NAV_CLEARANCE } from '../components/BottomNavBar';
import DataUnavailable from '../components/DataUnavailable';
import { listAddresses, addressDisplayLabel } from '../api/addresses';

/**
 * Adresses enregistrées du client : liste complète, chacune modifiable
 * (lieu sur la carte, type Maison/Bureau/École ou nom personnalisé), et
 * ajout d'une nouvelle adresse en commençant par le lieu sur la carte.
 */
export default function MesAdressesScreen({ navigation }) {
  const C = useColors();
  const S = styles(C);
  const { t } = useLang();
  const p = t.profile;

  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  // Échec sans donnée connue : on le dit, au lieu d'annoncer « aucune adresse ».
  const [failed, setFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Rechargée à chaque affichage : au retour de l'éditeur, la liste reflète
  // l'ajout, la modification ou la suppression.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      listAddresses()
        .then((items) => { if (active) { setAddresses(items); setFailed(false); } })
        .catch(() => { if (active) setFailed(true); })
        .finally(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }, [reloadKey]),
  );

  const retry = () => { setLoading(true); setReloadKey((k) => k + 1); };

  return (
    <View style={S.container}>
      <TopBar showLocation={false} title={p.addresses} showBack onBackPress={() => navigation.goBack()} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={S.content}>
        {loading ? (
          <ActivityIndicator color={C.darkGreen} style={{ marginVertical: 24 }} />
        ) : failed && addresses.length === 0 ? (
          <DataUnavailable onRetry={retry} />
        ) : addresses.length === 0 ? (
          <Text style={S.empty}>{p.noAddresses}</Text>
        ) : (
          addresses.map((addr) => (
            <TouchableOpacity
              key={addr.id}
              style={S.row}
              activeOpacity={0.8}
              onPress={() => navigation.navigate('EditionAdresse', { address: addr })}
            >
              <View style={S.icon}>
                <Ionicons name="location" size={22} color={C.darkGreen} />
              </View>
              <View style={S.text}>
                <Text style={S.type}>{addressDisplayLabel(addr.label)}</Text>
                <Text style={S.value} numberOfLines={2}>{addr.line}</Text>
              </View>
              <View style={S.arrow}>
                <Ionicons name="arrow-forward" size={18} color={C.white} />
              </View>
            </TouchableOpacity>
          ))
        )}

        {/* Nouvelle adresse : on commence par le lieu sur la carte, le type
            vient ensuite. */}
        <TouchableOpacity style={S.addBtn} activeOpacity={0.85} onPress={() => navigation.navigate('ChoixPosition')}>
          <Ionicons name="add" size={22} color={C.white} />
          <Text style={S.addText}>{p.addAddress}</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: NAV_CLEARANCE, gap: 12 },
  empty: {
    fontSize: 14,
    fontFamily: Fonts.manrope.regular,
    color: C.placeholder,
    lineHeight: 21,
    textAlign: 'center',
    paddingVertical: 24,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 16,
    backgroundColor: C.white,
    borderRadius: 28,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  icon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: `${C.gold}22`,
    justifyContent: 'center',
    alignItems: 'center',
  },
  text: { flex: 1, gap: 2 },
  type: { fontSize: 17, fontFamily: Fonts.epilogue.bold, color: C.charcoal },
  value: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  arrow: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.gold,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.darkGreen,
    marginTop: 8,
  },
  addText: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.white },
});
