import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet, BackHandler } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AccueilScreen from '../screens/AccueilScreen';
import RechercheScreen from '../screens/RechercheScreen';
import CommandesScreen from '../screens/HistoriqueScreen';
import ProfilScreen from '../screens/ProfilScreen';
import { publishActiveTab, registerTabRequestHandler } from './navTabStore';

export default function MainTabs({ navigation, route }) {
  const [activeTab, setActiveTab] = useState(route?.params?.initialTab ?? 'Accueil');
  // Ouverture de la recherche depuis la fausse barre de l'accueil : le clavier
  // s'ouvre. Retombe dès que l'on change d'onglet, pour ne pas le rouvrir
  // à chaque retour sur la recherche.
  const [focusSearch, setFocusSearch] = useState(!!route?.params?.focusSearch);
  // Section de « Découvrir » à ouvrir ('Plats' | 'Restaurants'), demandée par
  // les « Tout voir » de l'accueil ; abandonnée dès qu'on change d'onglet.
  const [searchSection, setSearchSection] = useState(route?.params?.searchSection ?? null);
  const [searchQuery, setSearchQuery] = useState('');

  // Un onglet choisi depuis une autre page (barre flottante des fiches) : les
  // paramètres changent sans remonter l'écran, on bascule donc ici.
  const tabNonce = route?.params?.tabNonce;
  const requestedTab = route?.params?.initialTab;
  useEffect(() => {
    if (!tabNonce) return;
    setActiveTab(requestedTab ?? 'Accueil');
    setFocusSearch(false);
    setSearchSection(null);
    setSearchQuery('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabNonce]);

  const handleTabPress = (tab) => {
    if (tab !== 'Recherche') setSearchQuery('');
    setFocusSearch(false);
    setSearchSection(null);
    setActiveTab(tab);
  };

  // La barre du bas vit à la racine de l'app (elle ne disparaît plus quand on
  // change de page) : elle lit l'onglet actif ici et lui demande d'en changer.
  useEffect(() => { publishActiveTab(activeTab); }, [activeTab]);
  useEffect(() => registerTabRequestHandler((tab, options) => {
    // Retaper l'onglet de la recherche rouvre sa page de base, vide.
    setSearchQuery('');
    handleTabPress(tab);
    // Demandes de l'accueil (faux champ, « Tout voir ») : changement
    // d'onglet sur place, sans réinitialiser toute la navigation.
    if (options?.focusSearch) setFocusSearch(true);
    if (options?.searchSection) setSearchSection(options.searchSection);
  }), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Retour Android : depuis un autre onglet, il ramène à l'accueil. Il
  // fermait l'app depuis n'importe quel onglet. Actif seulement quand les
  // onglets sont à l'écran, pas sous une fiche ouverte par-dessus.
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeTab === 'Accueil') return false;
      setSearchQuery('');
      setActiveTab('Accueil');
      return true;
    });
    return () => sub.remove();
  }, [activeTab]));

  const renderScreen = () => {
    switch (activeTab) {
      case 'Accueil': return <AccueilScreen navigation={navigation} />;
      case 'Recherche': return <RechercheScreen navigation={navigation} initialQuery={searchQuery} initialSection={searchSection} focusOnMount={focusSearch} />;
      case 'Commandes': return <CommandesScreen navigation={navigation} />;
      case 'Profil': return <ProfilScreen navigation={navigation} />;
      default: return <AccueilScreen navigation={navigation} />;
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.content}>
        {renderScreen()}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1 },
});
