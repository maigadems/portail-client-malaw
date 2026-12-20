import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { setStatusBarStyle } from 'expo-status-bar';
import { useTheme, useColors } from '../context/ThemeContext';
import BottomNavBar, { navBarSpace } from '../components/BottomNavBar';
import { useKeyboard } from '../hooks/useKeyboard';
import { useActiveTab, requestTab } from './navTabStore';
import { createNativeStackNavigator } from '@react-navigation/native-stack';

// Auth flow
import SplashScreen from '../screens/SplashScreen';
import Onboarding1Screen from '../screens/Onboarding1Screen';
import Onboarding2Screen from '../screens/Onboarding2Screen';
import Onboarding3Screen from '../screens/Onboarding3Screen';
import InscriptionScreen from '../screens/InscriptionScreen';
import ConnexionScreen from '../screens/ConnexionScreen';
import OTPScreen from '../screens/OTPScreen';
import MotDePasseOublieScreen from '../screens/MotDePasseOublieScreen';
import ResetPasswordScreen from '../screens/ResetPasswordScreen';

// Main tabs
import MainTabs from './MainTabs';

// Restaurant & menu flow
import DetailRestaurantScreen from '../screens/DetailRestaurantScreen';
import DetailPlatScreen from '../screens/DetailPlatScreen';

// Order flow
import PanierScreen from '../screens/PanierScreen';
import AdresseLivraisonScreen from '../screens/AdresseLivraisonScreen';
import EditionAdresseScreen from '../screens/EditionAdresseScreen';
import MesAdressesScreen from '../screens/MesAdressesScreen';
import InfosPersonnellesScreen from '../screens/InfosPersonnellesScreen';
import ChoixPositionScreen from '../screens/ChoixPositionScreen';
import RecapCommandeScreen from '../screens/RecapCommandeScreen';

// Tracking & post-delivery
import SuiviScreen from '../screens/SuiviScreen';
import EvaluationScreen from '../screens/EvaluationScreen';
import LitigeScreen from '../screens/LitigeScreen';
import MesReclamationsScreen from '../screens/MesReclamationsScreen';

// Paiement — page du prestataire (Wave / Orange Money) ouverte dans l'app
import PaiementScreen from '../screens/PaiementScreen';

// History
import HistoriqueScreen from '../screens/HistoriqueScreen';
import DetailCommandeScreen from '../screens/DetailCommandeScreen';

// Notifications & favoris
import NotificationsScreen from '../screens/NotificationsScreen';
import FavorisScreen from '../screens/FavorisScreen';

// Settings & misc
import ParametresScreen from '../screens/ParametresScreen';
import CGUScreen from '../screens/CGUScreen';
import ConfidentialiteScreen from '../screens/ConfidentialiteScreen';

const Stack = createNativeStackNavigator();

// Exposée pour SessionExpiredModal (monté hors de la pile de navigation, à
// la racine de l'app) : permet de rediriger vers Connexion sans avoir besoin
// d'un prop `navigation` local à un écran.
export const navigationRef = createNavigationContainerRef();

/**
 * Deep linking — malaw://restaurant/:id et malaw://plat/:restaurantId/:itemId
 * (voir utils/shareLink.js pour la génération de ces liens côté partage).
 *
 * Un lien n'apporte qu'un ou deux id bruts en route.params — DetailRestaurant
 * et DetailPlat savent tous les deux résoudre ces id seuls en données
 * complètes via l'API (voir leurs `route.params.id` / `restaurantId`
 * +`itemId`) : un plat n'a pas d'endpoint dédié, seule la fiche complète de
 * son restaurant permet de le retrouver.
 */
const linking = {
  prefixes: ['malaw://'],
  config: {
    screens: {
      DetailRestaurant: 'restaurant/:id',
      DetailPlat: 'plat/:restaurantId/:itemId',
    },
  },
};

/**
 * Écrans dont le haut est SOMBRE (barre verte, bandeau vert, photo en plein
 * cadre) : l'heure, le réseau et la batterie y passent en blanc. Partout
 * ailleurs le haut est clair (fond crème) : ils restent noirs. Le thème sombre
 * est sombre partout, donc toujours blanc.
 */
const DARK_TOP_ROUTES = new Set([
  'Splash', 'Main', 'Panier', 'Favoris', 'Suivi', 'DetailRestaurant', 'DetailPlat',
]);

/**
 * Écrans SANS barre de navigation du bas :
 *  - avant la connexion (démarrage, présentation, connexion, inscription…) ;
 *  - les fiches restaurant et plat, où le bas est occupé par le panier et
 *    le bouton d'ajout ;
 *  - les pages de commande : plat à ajouter, panier, adresse, récapitulatif,
 *    paiement, suivi (qui a la sienne), détail, évaluation et litige — leurs
 *    boutons d'action occupent le bas de l'écran.
 */
const NO_NAV_ROUTES = new Set([
  'Splash', 'Onboarding1', 'Onboarding2', 'Onboarding3',
  'Inscription', 'Connexion', 'OTP', 'MotDePasseOublie', 'ResetPassword',
  'DetailRestaurant', 'DetailPlat',
  // Pages légales : accessibles avant la connexion (depuis l'inscription), où
  // la barre du bas ouvrirait l'app sans compte. Pages de lecture : retour seul.
  'CGU', 'Confidentialite',
  'Panier', 'AdresseLivraison', 'ChoixPosition', 'EditionAdresse',
  'RecapCommande', 'Paiement', 'Suivi', 'DetailCommande', 'Evaluation', 'Litige',
]);

// Pages où la barre FLOTTE par-dessus le contenu, comme sur les onglets : la
// page prévoit elle-même l'espace qu'elle lui laisse (voir navBarSpace). Sur
// les autres, la page s'arrête au-dessus de la barre.
const OVERLAY_NAV_ROUTES = new Set(['Main']);

// Onglet à mettre en évidence selon la page ; aucun pour les autres.
const TAB_FOR_ROUTE = { Historique: 'Commandes', Parametres: 'Profil' };

export default function AppNavigator() {
  const { isDark } = useTheme();
  const C = useColors();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboard();
  const [routeName, setRouteName] = useState(null);
  // Onglet affiché par l'écran principal, pour le mettre en évidence dessus.
  const mainTab = useActiveTab();

  // Barre d'état et barre de navigation : d'après l'écran affiché.
  const syncStatusBar = useCallback(() => {
    const name = navigationRef.getCurrentRoute()?.name;
    setRouteName(name ?? null);
    setStatusBarStyle(isDark || DARK_TOP_ROUTES.has(name) ? 'light' : 'dark');
  }, [isDark]);

  // Barre flottante du bas sur toutes les pages sauf celles listées plus haut.
  // Masquée clavier ouvert, pour ne pas se poser dessus.
  const showNav = routeName != null && !NO_NAV_ROUTES.has(routeName) && !keyboard.visible;
  const overlayNav = showNav && OVERLAY_NAV_ROUTES.has(routeName);
  const navSpace = showNav && !overlayNav ? navBarSpace(insets.bottom) : 0;

  // Changement de thème sans changement d'écran.
  useEffect(() => {
    if (navigationRef.isReady()) syncStatusBar();
  }, [syncStatusBar]);

  return (
    <View style={{ flex: 1, backgroundColor: C.cream }}>
    {/* L'écran s'arrête au-dessus de la barre (pas dessous) : ses boutons du
        bas restent libres. Il n'a donc plus de zone de sécurité basse à
        gérer, la barre s'en charge. */}
    <View style={{ flex: 1, paddingBottom: navSpace }}>
    <SafeAreaInsetsContext.Provider value={showNav && !overlayNav ? { ...insets, bottom: 0 } : insets}>
    <NavigationContainer ref={navigationRef} linking={linking} onReady={syncStatusBar} onStateChange={syncStatusBar}>
      <Stack.Navigator screenOptions={{ headerShown: false, animation: 'slide_from_right' }} initialRouteName="Splash">

        {/* Onboarding */}
        <Stack.Screen name="Splash" component={SplashScreen} />
        <Stack.Screen name="Onboarding1" component={Onboarding1Screen} />
        <Stack.Screen name="Onboarding2" component={Onboarding2Screen} />
        <Stack.Screen name="Onboarding3" component={Onboarding3Screen} />

        {/* Auth */}
        <Stack.Screen name="Inscription" component={InscriptionScreen} />
        <Stack.Screen name="Connexion" component={ConnexionScreen} />
        <Stack.Screen name="OTP" component={OTPScreen} />
        <Stack.Screen name="MotDePasseOublie" component={MotDePasseOublieScreen} />
        <Stack.Screen name="ResetPassword" component={ResetPasswordScreen} />

        {/* Main app with bottom tabs */}
        <Stack.Screen name="Main" component={MainTabs} />

        {/* Restaurant flow */}
        <Stack.Screen name="DetailRestaurant" component={DetailRestaurantScreen} options={{ animation: 'slide_from_bottom' }} />
        <Stack.Screen name="DetailPlat" component={DetailPlatScreen} options={{ animation: 'slide_from_bottom' }} />

        {/* Order flow */}
        <Stack.Screen name="Panier" component={PanierScreen} />
        <Stack.Screen name="AdresseLivraison" component={AdresseLivraisonScreen} />
        {/* Enregistrement d'une adresse en deux temps : on choisit d'abord le
            lieu sur une carte plein écran, puis son type et son nom. */}
        <Stack.Screen name="ChoixPosition" component={ChoixPositionScreen} />
        <Stack.Screen name="MesAdresses" component={MesAdressesScreen} />
        <Stack.Screen name="InfosPersonnelles" component={InfosPersonnellesScreen} />
        <Stack.Screen name="EditionAdresse" component={EditionAdresseScreen} />
        {/* Le choix du moyen de paiement se fait sur le récapitulatif. */}
        <Stack.Screen name="RecapCommande" component={RecapCommandeScreen} />
        {/* Après la commande : toujours l'écran Paiement (toute commande est
            payée avant d'aller au restaurant). L'annulation se fait depuis
            le Suivi. */}

        {/* Tracking */}
        <Stack.Screen name="Suivi" component={SuiviScreen} />

        {/* Post-delivery — Evaluation attend { orderId } (ouvert depuis Suivi
            une fois la commande DELIVERED) ; l'écran recharge la commande
            lui-même pour afficher le vrai restaurant et le vrai livreur. */}
        <Stack.Screen name="Evaluation" component={EvaluationScreen} />
        <Stack.Screen name="Litige" component={LitigeScreen} />
        {/* Suivi des réclamations : sans cet écran, le client ne savait
            jamais si son litige avait été traité. */}
        <Stack.Screen name="MesReclamations" component={MesReclamationsScreen} />

        {/* Paiement — attend { orderId, paymentUrl }. Ouvre la page du
            prestataire dans l'app, puis vérifie le statut auprès du serveur :
            c'est le webhook du prestataire qui fait foi, pas la page. */}
        <Stack.Screen
          name="Paiement"
          component={PaiementScreen}
          options={{ gestureEnabled: false }}
        />

        {/* History */}
        <Stack.Screen name="Historique" component={HistoriqueScreen} />
        {/* Détail d'une commande passée — attend { orderId }. C'est lui qui
            redonne accès à l'évaluation et au litige après livraison. */}
        <Stack.Screen name="DetailCommande" component={DetailCommandeScreen} />

        {/* Notifications & favoris */}
        <Stack.Screen name="Notifications" component={NotificationsScreen} />
        <Stack.Screen name="Favoris" component={FavorisScreen} />

        {/* Settings */}
        <Stack.Screen name="Parametres" component={ParametresScreen} />

        {/* Pas d'écran d'erreur réseau dédié : OfflineBanner couvre tous
            les écrans, et chacun affiche ses propres erreurs avec réessai. */}

        {/* Legal */}
        <Stack.Screen name="CGU" component={CGUScreen} />
        <Stack.Screen name="Confidentialite" component={ConfidentialiteScreen} />
      </Stack.Navigator>
    </NavigationContainer>
    </SafeAreaInsetsContext.Provider>
    </View>

    {showNav ? (
      <BottomNavBar
        activeTab={routeName === 'Main' ? mainTab : (TAB_FOR_ROUTE[routeName] ?? null)}
        // Un onglet ramène à l'application principale, sur l'onglet choisi,
        // avec le même mouvement que le bouton retour (la pile revient sur
        // Main au lieu d'empiler une nouvelle page). 	abNonce fait réagir
        // les onglets même si l'onglet demandé est déjà celui des paramètres.
        // Explorer rouvre la page de base de la recherche.
        onTabPress={(tab) => {
          // Sur l'écran principal : on change d'onglet sur place.
          if (routeName === 'Main' && requestTab(tab)) return;
          navigationRef.navigate('Main', { initialTab: tab, tabNonce: Date.now() });
        }}
      />
    ) : null}
    </View>
  );
}
