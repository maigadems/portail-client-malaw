# Malaw — app client (Portail Client)

Application mobile des clients de Malaw, livraison de repas à Dakar : parcourir les restaurants, commander, payer (Wave, Orange Money ou espèces), suivre le livreur en direct, noter la commande ou ouvrir une réclamation.

- Expo SDK 57, React Native 0.86, React 19, JavaScript.
- Backend : `../api backend` (NestJS). Contrat des routes utilisées : [API_CONTRACT.md](API_CONTRACT.md).
- Audit et état d'avancement : [AUDIT.md](AUDIT.md).

## Installation

Prérequis : Node 20 ou plus (testé avec 22), npm, et l'app Expo Go ou un build de développement sur le téléphone.

```bash
npm install
cp .env.example .env   # puis renseigner EXPO_PUBLIC_API_URL
```

## Variables d'environnement

| Variable | Rôle | Défaut |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | Adresse de l'API, `/api` compris. Sur téléphone physique, utiliser l'IP du poste sur le réseau local, pas `localhost`. | `https://api.malaw.app/api` |
| `GOOGLE_MAPS_API_KEY` | Cartes Android en build autonome (lue par `app.config.js`). Inutile dans Expo Go et sur iOS. | vide |

Les variables `EXPO_PUBLIC_*` sont intégrées au code de l'app : **aucun secret dedans**. Les clés Mapbox et Cloudinary restent côté serveur.

`.env` n'est pas versionné : il porte l'adresse locale propre à chaque poste.

## Lancer l'app

```bash
npm start          # Metro sur le port 8091, puis scanner le QR code
npm run android    # ouvre l'émulateur Android
npm run tunnel     # si le téléphone n'est pas sur le même réseau
```

Backend local : démarrer `../api backend` (Postgres et Redis via `docker compose up -d`), puis pointer `EXPO_PUBLIC_API_URL` vers `http://<IP-du-poste>:3000/api`.

Attention : sur ce poste, un VPN écoute sur `localhost:3000`. Utiliser l'IP du réseau local, pas `localhost`.

Les notifications push ne fonctionnent pas dans Expo Go sur Android. Il faut un build de développement (`eas build --profile development`).

## Qualité

```bash
npm run lint          # ESLint (config Expo) ; doit finir sans erreur
npm test              # Jest : couche réseau, règles métier, flux critiques
npm run check:bundle  # construit le bundle Android complet
```

`check:bundle` est la vérification qui compte avant de livrer : il compile tous les fichiers, alors que les tests n'exercent que ceux qu'ils importent.

Les tests d'intégration (`src/__tests__/`) rendent les vrais écrans et ne simulent que `fetch`. Ils couvrent la connexion, la liste des commandes, et la commande avec rejeu idempotent.

## Build

`eas.json` définit trois profils : `development` (client de dev), `preview` (APK interne) et `production` (AAB pour le Play Store). Avant le premier build :

```bash
npm install -g eas-cli
eas login
eas init                 # rattache l'app à un projet Expo (ajoute projectId)
eas build --profile preview --platform android
```

À chaque publication, incrémenter `android.versionCode` et `ios.buildNumber` dans `app.config.js`.

## Traduction (français / anglais)

L'app est entièrement disponible en anglais (Paramètres → Langue). Deux mécanismes coexistent :

- **`tr('Texte français')`** (`src/i18n/`) : le texte français sert de clé, l'anglais est dans `src/i18n/en.js`. C'est la façon la plus simple d'ajouter un texte. Dans un composant : `const tr = useTr();`. Hors React (`api/`, `utils/`) : `import { tr } from '../i18n/tr'`. Variables : `tr('Payer {amount} FCFA', { amount })`.
- **`t.section.cle`** (`src/constants/translations.js`) : les clés historiques, ainsi que les messages d'erreur traduits par code.

`npm test` échoue si un `tr('…')` n'a pas sa traduction anglaise ; le message liste les lignes à copier dans `en.js`. Règles à respecter :

- ne jamais passer par `tr` une **donnée** comparée ou enregistrée : nom de route, catégorie de plat, libellé d'adresse stocké en base ;
- une constante de module qui contient du texte doit être une fonction ou un getter, pour suivre la langue courante ;
- les dates passent par `dateLocale()`.

## Organisation

```
src/
  api/          couche réseau : client.js (fetch, jeton, refresh, délais, nouvelles tentatives),
                errors.js (messages d'erreur traduits), un module par domaine
  context/      Panier (CartContext), commande suivie (OrderContext), langue, thème
  screens/      un fichier par écran ; navigation dans navigation/AppNavigator.js
  components/   éléments partagés (TopBar, OfflineBanner, AppAlert, ErrorBoundary…)
  constants/    thème, traductions fr/en, moyens de paiement
  utils/        téléphone, permissions, partage
```

**Session.** Les jetons sont stockés dans le trousseau (iOS) ou le Keystore (Android) via `expo-secure-store`. Le profil utilisateur reste en AsyncStorage. La déconnexion efface aussi le panier et la commande suivie.
