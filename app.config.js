/**
 * Configuration Expo.
 *
 * Remplace app.json pour pouvoir injecter la clé Google Maps depuis
 * l'environnement : sur Android, react-native-maps s'appuie sur Google Maps,
 * qui exige sa propre clé (gratuite, distincte de Mapbox). iOS utilise Apple
 * Plans et n'en demande aucune.
 *
 * Sans GOOGLE_MAPS_API_KEY, tout fonctionne dans Expo Go et sur iOS ; seul un
 * build Android autonome afficherait une carte grise.
 */
const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_MAPS_API_KEY ?? '';

export default {
  expo: {
    // `name` est ce qui s'affiche sous l'icône sur le téléphone : ce doit
    // être le nom du produit, pas celui du dossier de code.
    name: 'Malaw',
    slug: 'malaw-client',
    version: '1.0.0',
    // Numéros de build, exigés par les magasins d'applications. À incrémenter
    // à chaque publication, indépendamment de `version`.
    runtimeVersion: { policy: 'appVersion' },
    orientation: 'portrait',
    // Permet d'ouvrir directement une fiche restaurant/plat depuis un lien
    // partagé (malaw://restaurant/:id, malaw://plat/:restaurantId/:itemId) —
    // voir `linking` dans navigation/AppNavigator.js.
    scheme: 'malaw',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    ios: {
      supportsTablet: true,
      // Apple Plans : aucune clé requise pour react-native-maps sur iOS.
      bundleIdentifier: 'com.malaw.client',
      buildNumber: '1',
    },
    android: {
      package: 'com.malaw.client',
      versionCode: 1,
      adaptiveIcon: {
        backgroundColor: '#0B3B2E',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
      config: {
        googleMaps: { apiKey: GOOGLE_MAPS_API_KEY },
      },
    },
    web: {
      // Export statique d'une seule page (SPA) : le serveur renvoie index.html
      // pour toute URL.
      bundler: 'metro',
      output: 'single',
      favicon: './assets/favicon.png',
    },
    plugins: [
      'expo-font',
      // Reçu PDF de la commande livrée : partagé via la feuille de partage.
      'expo-sharing',
      [
        'expo-splash-screen',
        {
          // Sans ces réglages, l'app démarre sur un écran blanc avant même
          // son propre écran d'accueil — et en blanc y compris pour un
          // utilisateur en thème sombre.
          image: './assets/splash-icon.png',
          backgroundColor: '#0B3B2E',
          imageWidth: 180,
          resizeMode: 'contain',
        },
      ],
      // Requis depuis le SDK 57 : expo-status-bar embarque désormais un
      // plugin de config natif.
      'expo-status-bar',
      // Jetons de session dans le trousseau (iOS) / Keystore (Android).
      'expo-secure-store',
      [
        'expo-image-picker',
        {
          photosPermission:
            'Malaw accède à vos photos pour votre photo de profil et pour joindre une photo à une réclamation.',
          cameraPermission:
            'Malaw utilise l’appareil photo pour joindre une photo du problème à une réclamation.',
        },
      ],
      [
        'expo-location',
        {
          // Texte affiché par l'invite système d'iOS et d'Android dans un
          // build autonome. En développement, Expo Go impose le sien
          // (« Experience needs permission ») : c'est pourquoi l'app explique
          // toujours elle-même AVANT d'ouvrir l'invite (utils/askLocation).
          locationWhenInUsePermission:
            'Malaw utilise votre position pour afficher les restaurants proches de vous et livrer à la bonne adresse. Aucun suivi en arrière-plan.',
        },
      ],
    ],
  },
};
