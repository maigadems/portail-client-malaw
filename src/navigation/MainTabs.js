import React, { useCallback, useState } from 'react';
import { View, StyleSheet, BackHandler } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import AccueilScreen from '../screens/AccueilScreen';
import RechercheScreen from '../screens/RechercheScreen';
import CommandesScreen from '../screens/HistoriqueScreen';
import ProfilScreen from '../screens/ProfilScreen';
import BottomNavBar from '../components/BottomNavBar';

export default function MainTabs({ navigation, route }) {
  const [activeTab, setActiveTab] = useState(route?.params?.initialTab ?? 'Accueil');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCategory, setSearchCategory] = useState(null);

  const handleTabPress = (tab) => {
    if (tab !== 'Recherche') { setSearchQuery(''); setSearchCategory(null); }
    setActiveTab(tab);
  };

  // Retour Android : depuis un autre onglet, il ramène à l'accueil. Il
  // fermait l'app depuis n'importe quel onglet. Actif seulement quand les
  // onglets sont à l'écran, pas sous une fiche ouverte par-dessus.
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeTab === 'Accueil') return false;
      setSearchQuery('');
      setSearchCategory(null);
      setActiveTab('Accueil');
      return true;
    });
    return () => sub.remove();
  }, [activeTab]));

  const renderScreen = () => {
    switch (activeTab) {
      case 'Accueil': return <AccueilScreen navigation={navigation} />;
      case 'Recherche': return <RechercheScreen navigation={navigation} initialQuery={searchQuery} initialCategory={searchCategory} />;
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
      <BottomNavBar activeTab={activeTab} onTabPress={handleTabPress} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flex: 1 },
});
