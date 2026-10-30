# Audit — Portail Client Malaw (app mobile)

> Phase 0 + Phase 1 — 30 octobre 2026. Lecture seule : aucun fichier modifié hormis celui-ci.
> Périmètre : `portail-client/` (app) et `api backend/` (NestJS), pour les routes que l'app consomme.
> Méthode : lecture du code. Rien n'a été exécuté pendant cet audit (ni build, ni backend, ni appareil).
> Chaque constat porte donc la mention **lu** (vérifié dans le code) ou **à confirmer** (déduit, à reproduire).

**Contexte retenu (les champs du gabarit n'étaient pas remplis, je les ai déduits du code) :**
- Produit : Malaw, livraison de repas à Dakar. Le client parcourt les restaurants, commande, paie (Wave, Orange Money ou espèces), suit le livreur, puis note sa commande ou ouvre une réclamation.
- Stack mobile : Expo SDK 57, React Native 0.86, React 19, **JavaScript non typé**, React Navigation 6.
- Stack API : NestJS + Prisma + PostgreSQL + Redis, Socket.IO (`/realtime`), Swagger sur `/docs`, dans `../api backend`.
- UI en français, devise FCFA, code et commentaires en français.

---

## 0. État après la Phase 2 (30 octobre 2026)

**Vérifié :**
- app : `npm run lint` sans erreur ; `npm test` 60 sur 60 (unitaires et intégration) ; `npm run check:bundle` construit le bundle Android (3,3 Mo) ;
- backend : `tsc` propre ; `jest` 100 sur 100 (au départ, 81 passaient et `orders.state-machine.spec` échouait déjà).

**Non vérifié :**
- le backend **n'a pas été démarré**, car Postgres et Docker étaient arrêtés sur le poste. Je n'ai ajouté ni module ni provider, mais un démarrage réel reste à faire ;
- aucun test sur appareil (voir §9) ;
- aucun commit : aucun des deux dossiers n'était sous git au moment du travail.

| # | Constat | État | Où |
|---|---|---|---|
| C1 | `resourceId` perdu sur le 409 idempotent | **Résolu** : le filtre conserve les champs supplémentaires et ajoute `code` ; testé de bout en bout (`commande.test.js`) | `api backend/src/common/filters/http-exception.filter.ts`, `RecapCommandeScreen` |
| C2 | Limites de débit communes derrière le proxy | **Résolu dans le code, à confirmer en production** : `TRUST_PROXY=1` dans `.do/app.yaml`, nouvelle limite par numéro de téléphone | `common/throttling.ts`, `main.ts`, `auth.controller.ts` |
| C3 | Déconnexion sur coupure pendant le refresh | **Résolu** : seul un refus du serveur (400/401/403) ferme la session | `src/api/client.js` |
| I1 | Suivi perdu sur coupure réseau | **Résolu** | `OrderContext.js` |
| I2 | Annulation impossible pour le client | **Résolu** : bouton dans Suivi. Serveur : client bloqué en IN_TRANSIT (le code l'autorisait jusque-là) | `SuiviScreen`, `orders.service.ts` |
| I3 | Paiement en attente non reprenable | **Résolu** : encart « Payer maintenant » dans Suivi | `SuiviScreen`, `tracking.js` |
| I4 | « Payer » sur commande annulée ; `payment-url` sans garde | **Résolu** : 409 `ORDER_NOT_PAYABLE` côté serveur, règle `needsOnlinePayment` côté app | `orders.service.ts`, `DetailCommandeScreen` |
| I5 | Messages serveur bruts, en anglais ou techniques | **Résolu pour l'app client** : codes stables sur les routes qu'elle utilise, traduction par code. Les routes livreur, restaurant et admin n'ont encore que les codes génériques | `common/errors.ts`, `src/api/errors.js` |
| I6 | Socket figé sur un jeton expiré | **Résolu** : jeton relu à chaque connexion, reprise après refus | `src/api/realtime.js` |
| I7 | Pas de délai maximal | **Résolu** : 15 s, 60 s pour l'envoi d'image, 2 nouvelles tentatives sur les GET | `client.js` |
| I8 | Jetons en clair | **Résolu** : `expo-secure-store`, migration silencieuse des sessions existantes | `client.js` |
| I9 | Recherche en N+1 et géocodage par restaurant | **Résolu** : `GET /menu-items/nearby` (1 appel au lieu de 13) ; adresse du restaurant au lieu du géocodage | `RechercheScreen`, `restaurants.js` |
| I10 | Boutons Google et Apple factices | **Retirés** | Connexion, Inscription |
| M1, M2 | Écrans morts, doublons | **Retirés** : AttenteCuisine, ConfirmationCommande, ErreurReseau, CommandesScreen, GoogleLogo. Copies dans le scratchpad de la session (`portail-client-fichiers-retires`) | — |
| M3 | Commentaires périmés | **Corrigés** ; dépendance `netinfo`, jamais branchée, retirée | — |
| M4 | `.env` non ignoré | **Résolu** ; `.env.example` créé | — |
| M6 | i18n incomplète | **Restant** : textes en dur dans `RecapCommandeScreen`, `api/disputes.js`, `constants/payments.js`, `EmptyState.js`, `restaurants.js` (horaires) | — |
| M7 | État d'un compte qui survit à la déconnexion | **Résolu** : panier, commande suivie et jeton push effacés | `client.js`, contextes |
| M8 | Onglets démontés, retour Android | **Restant** | `MainTabs.js` |
| M9 | `console.warn` en production | **Résolu** (`__DEV__`) | — |
| M10 | Validation du téléphone | **Résolu** (`utils/phone.js`, 9 chiffres commençant par 7) | — |
| M11 | Carte statique sans refresh | **Restant** (mineur) | — |
| Accessibilité | Boutons faits d'une icône | **Partiel** : libellés sur les 18 boutons retour et sur TopBar (retour, menu, panier). Cœurs favoris et étoiles restent à faire | — |

### Ce que l'implémentation a révélé (non vu à l'audit)

- **« Ma position » envoyait le livreur à l'ancien point.** `ensureAddress` réutilisait toute adresse déjà nommée « Ma position », quelles que soient ses coordonnées. **Corrigé** : réutilisation seulement à moins de 50 m, sinon nouvelle adresse et retrait de l'ancienne (`saveCurrentPosition`). Mon audit qualifiait à tort `ensureAddress` de code mort.
- **Modifier une adresse réécrit l'historique.** `PUT /users/me/addresses/:id` modifie la ligne en place. Les commandes passées, **y compris une commande en cours de livraison**, changent donc de destination. **Non corrigé** : à trancher (voir questions).
- **Le restaurateur voit une commande en ligne avant son paiement.** Aucun filtre sur `paymentStatus` côté restaurant. **Non corrigé** : décision produit.
- **Paiement reçu sur une commande annulée.** Le webhook UnitechPay l'ignorait sans trace. Il **journalise désormais une erreur** ; le remboursement reste manuel. Le webhook Stripe (CARD, non proposé dans l'app) marquerait une commande annulée comme PAID.
- **D9 était déjà fait** : Paramètres envoie la langue au serveur.
- **D5 n'a pas nécessité de changement d'API** : `Restaurant.address` existe déjà et est renvoyée par la liste.

### Décisions du 30 octobre (après validation)

| Décision | Mise en œuvre |
|---|---|
| Commits sur les dépôts existants | 6 commits de rattrapage puis 1 commit par chantier, sur `main`, sans push |
| Paiement d'une commande annulée → circuit admin | `PaymentOutcomeService` ouvre une demande de remboursement `REQUESTED` (console admin → Remboursements → « À examiner »), notifie l'équipe support. Même circuit qu'une annulation de commande payée. |
| La commande doit être payée | Espèces retirées (app et serveur) ; le restaurant ne voit, n'est notifié et n'accepte (409 `ORDER_NOT_PAID`) qu'une commande payée ; paiement **simulé** (`POST /payments/simulate/:orderId`) tant qu'UnitechPay est en mode stub, refusé dès qu'un vrai prestataire est configuré |
| Adresse non modifiable pendant une livraison | 409 `ADDRESS_IN_USE` tant qu'une commande en cours l'utilise. Une fois la commande livrée, la modification est permise et réécrit l'adresse des commandes passées (choix assumé). |
| Garder l'anglais, au moindre coût | `tr('Texte français')` + dictionnaire unique `src/i18n/en.js` ; test garde-fou ; plus aucun texte en dur non traduit |
| EAS | Reporté |

**Restent à relire par un humain :**
- les CGU et la politique de confidentialité (traduction de travail ; affirmations sur les « mots de passe », la « gestion des cookies » et les délais de remboursement) ;
- le bandeau promo codé en dur sur chaque fiche restaurant (« MALAW15 · Expire dans 2j »).

### Questions toujours ouvertes

1. Git : faut-il initialiser le dépôt et commiter l'existant ? (La session de l'app livreur a annoncé un commit de `api backend`.)
2. Commande payée en ligne puis annulée sur un paiement tardif : remboursement automatique ou alerte admin ?
3. Le restaurateur doit-il voir une commande Wave ou Orange Money avant qu'elle soit payée ?
4. Modification d'une adresse liée à des commandes : copier-puis-archiver (recommandé), ou interdire la modification pendant une livraison ?
5. Langue : garder l'anglais (et finir M6), ou passer en français seul pour le lancement ?
6. Compte EAS : nécessaire pour `eas init` et un premier build `preview`.

---

## 9. Points à tester sur un appareil réel

À faire sur Android d'entrée de gamme, en 3G si possible, avec le backend déployé ou local (IP du poste) :

1. **Mise à jour depuis l'ancienne version** : installer la version précédente, se connecter, mettre à jour. La session doit survivre (migration vers SecureStore), sans reconnexion.
2. **Connexion** : numéro avec espaces ou `+221` accepté ; numéro à 8 chiffres refusé ; PIN faux, message « Numéro ou code PIN incorrect. ».
3. **Inscription** : les liens CGU et Confidentialité s'ouvrent ; OTP reçu par SMS ou WhatsApp en production (pas de `devOtp` affiché).
4. **Recherche** : la section Plats se remplit en un seul chargement ; filtres cuisine et « Ouverts » ; l'adresse s'affiche sous chaque restaurant.
5. **Commande Wave** : couper le réseau juste après « Payer », le rétablir, réappuyer. Une seule commande créée, arrivée sur la page de paiement.
6. **« Ma position »** : commander depuis un lieu A, puis depuis un lieu B à plus de 50 m. La 2ᵉ commande doit porter le point B (à vérifier côté livreur).
7. **Paiement en attente** : quitter la page Wave sans payer. Dans Suivi, l'encart « Paiement en attente » apparaît et « Payer maintenant » rouvre la page.
8. **Annulation** : annuler en PENDING, puis vérifier que le bouton disparaît une fois la commande IN_TRANSIT.
9. **Suivi long** : laisser une commande en cours plus de 30 min avec l'app ouverte. La position du livreur continue d'arriver en direct (pas de sauts d'une minute).
10. **Coupure réseau pendant le suivi** : mode avion 1 min, puis retour. Le suivi reste affiché et reprend ; aucune invite « session expirée ».
11. **Session réellement expirée** : révoquer les jetons côté serveur (logout ailleurs, ou attendre). L'invite de reconnexion s'affiche une fois.
12. **Déconnexion puis autre compte** sur le même téléphone : panier vide, aucune commande suivie de l'ancien compte.
13. **Messages d'erreur** : code promo expiré, restaurant fermé, PIN actuel faux. Tous en français, aucun texte anglais.
14. **TalkBack** activé : les boutons retour et le panier sont annoncés par leur nom.

---

## 1. Résumé de l'architecture

L'app est un projet Expo « managed » dont le point d'entrée est `App.js`. Les providers s'empilent dans cet ordre : SafeArea → Langue → Thème → Panier → Commande active → ErrorBoundary.
La navigation est une pile unique (`src/navigation/AppNavigator.js`) qui contient un pseudo-onglet `Main` (`MainTabs.js`). Ce pseudo-onglet bascule entre 4 écrans avec un `switch` ; ce n'est pas un vrai navigateur d'onglets.
Il n'y a pas de bibliothèque d'état : deux contextes métier (`CartContext`, `OrderContext`) et un hook `useUser` qui relit la session.
La couche réseau `src/api/client.js` est un wrapper `fetch`. Il ajoute le JWT, rafraîchit le token sur un 401 en un seul vol (*single-flight*) et produit une `ApiError` qui porte le statut HTTP. Les modules métier (`src/api/*.js`) s'appuient tous sur ce wrapper.
Le temps réel passe par Socket.IO (`src/api/realtime.js`), avec un sondage HTTP toutes les 15 s en secours (`OrderContext`).
Le stockage local utilise AsyncStorage : session (token, refresh, user), panier, commande active, langue, jeton push.
Le thème vient de `src/constants/theme.js` et de `ThemeContext` (clair/sombre). Les traductions fr/en sont dans `src/constants/translations.js`.
Il n'y a ni TypeScript, ni linter, ni test, ni README, ni `.env.example`, ni `eas.json`, et le dépôt n'est pas sous git.

```
 Écrans (src/screens)  ──►  Contextes (Cart, Order, Lang, Theme) + hook useUser
        │                              │
        ▼                              ▼
 Modules API (src/api/*.js) ──► client.js (fetch + JWT + refresh + ApiError)
        │                              │
        │                              ├──► REST  https://api.malaw.app/api  (EXPO_PUBLIC_API_URL)
        └──► realtime.js ──────────────┴──► Socket.IO  <origin>/realtime
 Stockage : AsyncStorage (session en clair, panier, commande active, préférences)
```

---

## 2. Inventaire des écrans

Légende des statuts :
- **OK** : branché sur l'API, avec des états de chargement et d'erreur.
- **Partiel** : fonctionne, mais il manque des états ou des cas.
- **Mort** : écran enregistré dans la navigation mais inaccessible.
- **Statique** : texte seul, sans appel API.

Le passage de septembre a été validé de bout en bout via l'API (script e2e, 40/40). Les écrans qui n'ont pas été relus ligne à ligne pour cet audit sont marqués « (survol) ».

| Écran | Statut | Source | Problèmes relevés |
|---|---|---|---|
| Splash | OK | AsyncStorage | Route vers `Main` dès qu'un `user` est stocké, sans vérifier que le refresh token est encore valide (l'invite « session expirée » arrive au premier appel). |
| Onboarding 1-3 | Statique | — | — |
| Connexion | Partiel | `POST /auth/login` | Boutons **Google / Apple sans action** (`ConnexionScreen.js:155-162`). Téléphone accepté dès 8 chiffres, sans plafond (un numéro sénégalais en compte 9). Message serveur affiché brut. |
| Inscription | Partiel | `POST /auth/send-otp` | Mêmes boutons sociaux morts (`InscriptionScreen.js:219-226`). L'OTP est envoyé **avant** de vérifier que le compte n'existe pas : l'utilisateur ne découvre le conflit qu'après avoir saisi le code (`/auth/account-exists` existe mais n'est pas utilisé). |
| OTP | OK | `verify-otp`, `PUT /users/me`, `POST /uploads/image` | Affiche `devOtp` si le serveur le renvoie : le serveur ne le fait que si `OTP_DEV_RETURN_IN_RESPONSE=true`, **valeur par défaut de `.env.example`**. |
| Mot de passe oublié | OK | `send-otp` → OTP mode `reset` | Même validation du téléphone que Connexion. |
| ResetPassword (changer PIN) | OK | `PATCH /users/me/pin` | Le nom de l'écran est trompeur : il sert à *changer* le PIN, pas à le réinitialiser. |
| Accueil | OK (survol) | `GET /restaurants?lat&lng`, favoris, `/geo/reverse` | Géocode **chaque restaurant** côté app pour afficher son quartier (voir 3 et 6). Des `console.warn` restent en production. |
| Recherche | Partiel | `/restaurants`, `/categories`, `GET /restaurants/:id` × N | Recherche de plats en **N+1** : la fiche complète de chaque restaurant proche est chargée, plus un géocodage par restaurant, à chaque changement de filtre (`RechercheScreen.js:161-181`). Très lourd en 3G. |
| DetailRestaurant | OK (survol) | `/restaurants/:id`, `/hours`, favoris | — |
| DetailPlat | OK (survol) | `/restaurants/:id` | Navigation vers Panier après un `setTimeout(700)`. |
| Panier | OK (survol) | `POST /coupons/validate` | Messages de coupon en anglais (« Coupon expired »…). |
| AdresseLivraison | Partiel | `/users/me/addresses`, geo, static-map | Importe `listAddresses`/`ensureAddress` depuis `api/orders.js` : c'est un **doublon** de `api/addresses.js`, et la logique `isTemplate` est morte depuis le retrait des adresses modèles. |
| ChoixPosition / EditionAdresse | OK (survol) | `/geo/search`, `/geo/reverse`, CRUD adresses | — |
| SelectionPaiement | OK | constantes | — |
| RecapCommande | **Bug** | `POST /orders` (Idempotency-Key) | La récupération après un 409 est **inopérante** (voir C1). Textes en dur, non traduits. |
| Paiement | OK | `GET /orders/:id`, `/payment-url`, WebView | Bien conçu (le statut est vérifié côté serveur). Seul point : il n'est **pas joignable** pour une commande en cours restée impayée (voir I3). |
| AttenteCuisine | **Mort** | `getOrder`, `cancelOrder` | Aucun écran n'y navigue. C'est **le seul endroit où le client peut annuler** sa commande (voir I2). |
| ConfirmationCommande | **Mort** | `lastOrder` | Seul AttenteCuisine (mort) y mène. |
| Suivi | OK (survol) | `OrderContext`, `/geo/route`, static-map, WS | Ne propose ni paiement, ni annulation. Le code de livraison s'affiche correctement. |
| Historique (= onglet Commandes) | OK | `GET /orders` (curseur) | Une commande « en cours » ouvre Suivi et non le détail, donc l'accès au paiement est impossible (voir I3). |
| DetailCommande | **Bug** | `/orders/:id`, `/history` | Le bouton « Payer » apparaît pour toute commande `paymentStatus=PENDING`, **y compris annulée, expirée ou payée en espèces** (`DetailCommandeScreen.js:130`). |
| Evaluation | OK | `POST /orders/:id/review` | Le 409 est géré. |
| Litige | OK | `POST /disputes/orders/:id` | Validation de 10 caractères minimum, alignée sur le DTO. |
| MesReclamations | OK | `/disputes/mine`, `/disputes/:id` | Libellés en dur dans `api/disputes.js`. |
| Notifications | OK (survol) | `/notifications*` | — |
| Favoris | OK (survol) | `/users/me/favorites` | — |
| Profil | OK (survol) | `/auth/me`, settings, upload, unread-count | — |
| Paramètres | OK (survol) | settings, logout, `DELETE /users/me`, push | Deux options annoncent « bientôt disponible » (biométrie, double authentification). |
| ErreurReseau | **Mort** | — | Aucun écran n'y navigue. `OfflineBanner` a pris le relais. |
| CGU / Confidentialité | Statique | — | Contenu juridique à faire valider. |

---

## 3. Contrat API (routes utilisées par l'app)

Toutes ces routes existent côté backend (contrôleurs relus). Les écarts portent sur le comportement, pas sur l'existence des routes.

| Endpoint | Utilisé par | Auth | Écart constaté |
|---|---|---|---|
| `POST /auth/send-otp` | Inscription, PIN oublié, OTP | publique (limite 3/min/IP) | Les erreurs OTP sont en anglais (« Invalid OTP », « OTP expired — request a new one »). |
| `POST /auth/verify-otp` | OTP | publique (10/min) | Le message d'un 401 est remplacé côté app ; les autres sont affichés bruts. |
| `POST /auth/login` | Connexion | publique (**5/min/IP**) | Voir C2 : limite par IP, derrière un proxy. |
| `POST /auth/refresh` | client.js | publique | **Échec réseau traité comme une expiration de session** (voir C3). |
| `POST /auth/logout`, `GET /auth/me` | Profil, Paramètres, useUser | JWT | — |
| `PUT /users/me`, `PATCH /users/me/pin`, `DELETE /users/me` | OTP, Profil, ResetPassword, Paramètres | JWT | — |
| `GET/PUT /users/me/settings` | Profil, Paramètres | JWT | `preferredLanguage` côté serveur et langue locale (`@malaw_language`) ne sont pas synchronisées. |
| `GET/POST/PUT/DELETE /users/me/addresses` | Adresse, EditionAdresse, Profil | JWT | Deux implémentations côté app (`orders.js` et `addresses.js`). |
| `GET/POST/DELETE /users/me/favorites` | Accueil, DetailRestaurant, Favoris | JWT | 409 « Already in favorites » toléré. OK. |
| `GET /restaurants`, `/restaurants/:id`, `/:id/hours` | Accueil, Recherche, Détails | publique | Aucun champ « quartier » : l'app le géocode elle-même. Aucune recherche de **plats** côté serveur (`q` ne cherche que dans les restaurants). |
| `GET /categories` | Recherche | publique | — |
| `POST /coupons/validate` | Panier | JWT | Messages en anglais. |
| `POST /orders` | RecapCommande | JWT + `Idempotency-Key` | **Le 409 de rejeu perd `resourceId`** dans le filtre d'exceptions (voir C1). |
| `GET /orders`, `/orders/:id`, `/:id/history` | Historique, Suivi, Détail, OrderContext | JWT | — |
| `GET /orders/:id/payment-url` | Paiement | JWT | Renvoie l'URL **quel que soit le statut** de la commande, même annulée (voir I4). |
| `PATCH /orders/:id/cancel` | AttenteCuisine (mort) | JWT | La route existe mais n'est atteignable depuis aucun écran. |
| `POST /orders/:id/review` | Evaluation | JWT | Le commentaire de `reviews.js` affirme que `GET /orders/:id` n'expose pas l'avis : c'est faux, `review: { id }` est bien inclus (commentaire périmé). |
| `POST /disputes/orders/:id`, `GET /disputes/mine`, `/disputes/:id` | Litige, MesReclamations | JWT | Messages d'erreur en anglais. |
| `GET/PATCH/DELETE /notifications*`, `register-device`, `devices/:token` | Notifications, Profil, Paramètres | JWT | — |
| `POST /uploads/image` | OTP, Profil | JWT | data-URL base64 dans du JSON (corps limité à 15 Mo). Acceptable. |
| `GET /geo/search`, `/geo/reverse`, `/geo/route`, `/geo/static-map`, `/geo/config` | Accueil, Recherche, Adresse, ChoixPosition, Suivi | JWT (limite 40-60/min) | Il existe aussi des versions **publiques** `/geo/public/*` que l'app n'utilise pas. Le géocodage d'un restaurant par carte consomme ce quota. |
| `GET /health/live` | OfflineBanner | publique | — |
| WS `/realtime` : `subscribe_order`, `order:<id>:status`, `delivery:<id>:location` | OrderContext | JWT au handshake | Le token est figé dans `auth` : une reconnexion après 30 min (durée de vie de l'access token) est refusée, et seul le sondage prend alors le relais (voir I6). |

**Format d'erreur serveur** (`HttpExceptionFilter`) : `{ statusCode, error, message, path, timestamp }`. Tout autre champ est supprimé, ce qui explique C1.
**Documentation** : Swagger existe (`/docs`, protégé par `SWAGGER_KEY`). Il n'y a ni `API_CONTRACT.md` ni OpenAPI exporté dans le dépôt.

---

## 4. Incohérences et bugs

### Critique

- **C1 — La récupération d'une commande après rejeu idempotent ne marche jamais.** (lu)
  - `RecapCommandeScreen.js:109` lit `e.body.resourceId` sur un 409.
  - L'intercepteur le fournit bien (`api backend/src/common/idempotency.interceptor.ts:62-66`), mais `HttpExceptionFilter` (`api backend/src/common/filters/http-exception.filter.ts:35-37, 66-72`) ne garde que `message` et `error`.
  - Conséquence : quand la réponse de `POST /orders` se perd (cas fréquent en 3G) et que le client réessaie, la commande existe côté serveur mais l'app affiche « Idempotent replay — original request already processed ». Le client ne passe jamais par la page de paiement et croit que sa commande a échoué.
  - Le test e2e de septembre vérifiait le statut 409, pas sa récupération.

- **C2 — Les limites de débit sont comptées par IP sans `trust proxy`.** (lu ; impact **à confirmer** sur l'infra déployée)
  - `main.ts` ne règle pas `app.set('trust proxy', …)` et `ThrottlerGuard` est global (`app.module.ts:65, 89`).
  - Derrière le load balancer de DigitalOcean App Platform, `req.ip` est l'IP du proxy. Les quotas deviennent alors **communs à tous les utilisateurs** : 5 connexions par minute pour toute la plateforme, 3 envois d'OTP par minute, 100 requêtes par minute au total.
  - Même avec `trust proxy`, le CGNAT des opérateurs sénégalais fait partager une même IP à de nombreux clients.

- **C3 — Une coupure réseau pendant le refresh déconnecte l'utilisateur.** (lu)
  - `client.js:131-141` : n'importe quelle erreur de `refreshSession()`, y compris un statut 0 (réseau) ou un 429 ou 5xx, efface la session et ouvre l'invite « session expirée ».
  - Avec un access token de 30 min et un réseau instable, c'est une déconnexion intempestive presque garantie, parfois en pleine livraison.

### Important

- **I1 — Une coupure réseau fait perdre le suivi de la commande en cours.** (lu)
  - `OrderContext.js:62` : `getOrder(...).catch(() => null)` traite une coupure réseau comme une commande terminée. Le code retire alors la clé locale, met `order` à `null` (lignes 68-70), et le sondage s'arrête car il dépend de `order?.id`.
  - Le suivi ne revient qu'au prochain retour de l'app au premier plan.

- **I2 — Le client ne peut pas annuler sa commande.** (lu)
  - `cancelOrder` n'est appelé que depuis `AttenteCuisineScreen`, que rien n'ouvre.
  - Le backend accepte pourtant l'annulation tant que la commande n'est pas `IN_TRANSIT`.

- **I3 — Impossible de reprendre un paiement en ligne resté en attente sur une commande active.** (lu)
  - Historique ouvre Suivi pour une commande en cours (`HistoriqueScreen.js:104-109`), et Suivi n'offre aucune action de paiement.
  - Le bouton « Payer » n'existe que dans DetailCommande, qui ne s'ouvre que pour les commandes terminées.

- **I4 — Le bouton « Payer » s'affiche sur des commandes annulées, expirées ou payées en espèces.** (lu)
  - `DetailCommandeScreen.js:130` ne teste que `paymentStatus === 'PENDING'`.
  - Côté API, `GET /orders/:id/payment-url` (`orders.service.ts:717-725`) renvoie l'URL sans contrôler le statut. Un client peut donc **payer une commande annulée**.

- **I5 — Les messages serveur sont affichés bruts, souvent en anglais ou techniques.** (lu)
  - On compte environ 50 occurrences de `e.message` affichées telles quelles dans 25 écrans.
  - Côté serveur, beaucoup de messages sont en anglais : « Restaurant is currently closed », « Coupon expired », « Order cannot be cancelled at this stage », « ThrottlerException: Too Many Requests », validations class-validator du type « pin must be 4 to 6 digits ».
  - Pire, le filtre renvoie `exception.message` pour les erreurs Prisma inconnues et les `Error` génériques en 500 (`http-exception.filter.ts:50-56`), ce qui **expose des détails internes**.

- **I6 — Le socket temps réel n'est pas rafraîchi avec le token.** (lu ; effet **à confirmer** sur appareil)
  - `realtime.js:31-39` fige `auth: { token }`. Après expiration (30 min), chaque reconnexion automatique est refusée par `handleConnection`.
  - Le suivi retombe alors sur le sondage toutes les 15 s, sans que rien ne le signale.

- **I7 — Aucun timeout sur les requêtes HTTP.** (lu)
  - `client.js:80` n'a ni `AbortController` ni délai maximal.
  - Sur une connexion qui « pend », le spinner tourne indéfiniment. `OfflineBanner` a son propre timeout, mais pas les appels métier.

- **I8 — La session est stockée en clair dans AsyncStorage.** (lu)
  - Le token et le refresh token (valable 30 jours) se lisent sur un appareil rooté ou dans une sauvegarde.

- **I9 — Recherche de plats en N+1, plus géocodage par restaurant.** (lu) Voir la ligne Recherche du §2. Cela coûte des données mobiles, de la batterie et du quota Mapbox, et peut atteindre la limite `/geo/reverse` de 40/min.

- **I10 — Boutons Google et Apple factices** sur Connexion et Inscription. (lu)

### Mineur

- **M1** — Écrans morts : `AttenteCuisine`, `ConfirmationCommande`, `ErreurReseau`. Doublon : `CommandesScreen.js` réexporte `HistoriqueScreen`.
- **M2** — Doublons d'API : `listAddresses` est défini dans `orders.js:39` et dans `addresses.js:35`. `ensureAddress`/`dedupeByLabel` sont morts.
- **M3** — Commentaires périmés :
  - `OfflineBanner.js:11-20` dit que netinfo n'est pas installé, alors qu'il est dans `package.json` et inutilisé (dépendance morte).
  - `app.config.js:26` mentionne `navigation/linking.js`, qui n'existe pas (le linking est dans `AppNavigator.js`).
  - Le commentaire de `reviews.js` (voir §3) est faux.
  - `AGENTS.md` renvoie à la doc du SDK 56, alors que l'app est en SDK 57.
- **M4** — `.env` n'est pas ignoré par `.gitignore` (seul `.env*.local` l'est). Il contient aujourd'hui une IP locale (`192.168.1.14`) et serait commité.
- **M5** — Données inventées dans le mapping :
  - `toMenuItemCard` met `rating: 4.5` par défaut (`restaurants.js:143`) ;
  - `EMOJI_BY_NAME` est codé en dur sur les noms du seed ;
  - `deliveryFee ?? 0` par défaut.
- **M6** — i18n incomplète : textes en dur dans `RecapCommandeScreen`, `AttenteCuisineScreen`, `api/disputes.js`, `constants/payments.js`, `EmptyState.js`, `restaurants.js` (« Fermé · Ouvre demain… ») ; dates formatées en `fr-FR` quelle que soit la langue.
- **M7** — À la déconnexion, `clearSession` n'efface ni le panier (`@malaw/cart`) ni `@malaw/activeOrderId`, et l'état mémoire d'`OrderContext` n'est pas remis à zéro. Un second compte sur le même téléphone hérite du panier du premier.
- **M8** — `MainTabs` démonte l'onglet à chaque changement (le défilement et l'état sont perdus) et ne gère pas le bouton retour Android entre onglets.
- **M9** — `console.warn` en production (Accueil, ChoixPosition, AppAlert).
- **M10** — Validation du téléphone trop permissive (8 chiffres minimum, aucun maximum, aucun contrôle du préfixe 7x).
- **M11** — `staticMapUri` passe le JWT dans les en-têtes d'`<Image>` : il n'y a pas de refresh si le token a expiré (l'image tombe dans `onError`). Les routes `/geo/public/static-map` existent.

---

## 5. Ce qui manque pour la production

- **Sécurité**
  - Stockage sécurisé de la session (`expo-secure-store`).
  - `OTP_DEV_RETURN_IN_RESPONSE=false` et `SMS_PROVIDER` réel en production.
  - Filtre d'erreurs qui n'expose plus de détails internes.
  - Limites de débit fiables derrière un proxy (C2).
  - Les boutons sociaux sont à retirer ou à implémenter.
- **Réseau faible**
  - Timeout et nouvelle tentative avec attente croissante pour les GET idempotents.
  - Distinguer « hors ligne » et « session expirée » (C3).
  - Garder la dernière donnée connue au lieu de vider l'écran (I1).
  - Cache léger des listes (restaurants, historique) pour un affichage immédiat.
- **Messages utilisateur** : une table unique de correspondance statut et code d'erreur vers un message français (côté app), et des codes d'erreur stables côté API (I5).
- **États d'écran** : chargement, erreur et réessai sont présents dans la plupart des écrans. Il reste à les uniformiser et à vérifier les listes vides de Notifications, Favoris et Réclamations sur appareil.
- **Parcours métier manquants** : annulation par le client (I2) et reprise de paiement depuis le suivi (I3).
- **Accessibilité** : je n'ai trouvé aucun `accessibilityLabel` sur les boutons faits d'une icône ou d'un emoji (←, ♥, étoiles…). Les cibles tactiles et les contrastes ne sont pas audités.
- **Qualité**
  - Aucun linter, aucun test, aucune CI pour l'app.
  - Aucun `.env.example`, aucun `README`, aucun `eas.json` (pas de build magasin possible en l'état).
  - Le dépôt n'est pas sous git.
- **Observabilité** : aucun rapport de crash (Sentry ou équivalent). `ErrorBoundary` attrape les erreurs mais ne remonte rien.

---

## 6. Décisions API à trancher

| # | Écart | Recommandation | Raison et impact |
|---|---|---|---|
| D1 | `resourceId` perdu sur le 409 (C1) | **Modifier l'API** : le filtre conserve les champs supplémentaires des `HttpException` objet (`resourceId`, `scope`, plus tard `code`). | Correction d'une ligne, rétrocompatible. Elle profite aussi aux autres clients web. L'app n'a rien à changer. |
| D2 | Limites de débit derrière un proxy (C2) | **Modifier l'API** : `trust proxy` réglé sur le nombre de sauts du LB. Pour login et OTP, compter **par numéro de téléphone** en plus de l'IP. | Sans cela, une poignée de clients bloque toute la plateforme. Impact sur tous les portails : à valider sur l'environnement déployé. |
| D3 | Messages anglais ou techniques (I5) | **Les deux** : l'API ajoute un `code` stable (`COUPON_EXPIRED`, `RESTAURANT_CLOSED`…) et cesse de renvoyer les messages Prisma et 500 ; l'app traduit le `code`, puis le statut, puis un message générique. | Garder `message` assure la compatibilité avec les portails web. Les traduire tous côté serveur figerait la langue. |
| D4 | `payment-url` sur commande non payable (I4) | **Modifier l'API** : 409 si la commande est `CANCELLED`, archivée, en `CASH` ou déjà `PAID`. **Et l'app** : afficher « Payer » seulement si la commande est en ligne, `PENDING` et active. | La défense doit être côté serveur : le bouton n'est qu'un confort. À vérifier aussi : que fait le webhook s'il reçoit un paiement pour une commande annulée ? |
| D5 | Quartier des restaurants géocodé par l'app (I9) | **Modifier l'API** : champ `neighborhood` calculé à l'enregistrement du restaurant, ou mis en cache serveur, et exposé dans `GET /restaurants`. | Supprime N appels Mapbox par affichage. Il faut une migration Prisma et le remplir pour l'existant. |
| D6 | Recherche de plats en N+1 (I9) | **Modifier l'API** : `GET /menu-items/search?q&lat&lng&cuisine` (ou `q` étendu aux plats dans `/restaurants`, avec les plats correspondants). | Un seul appel au lieu de N+1. C'est le point le plus coûteux en 3G. Option moins chère : limiter côté app le nombre de restaurants chargés. |
| D7 | Socket et expiration du token (I6) | **Adapter l'app** : `auth` passé en fonction (`auth: cb => getToken().then(t => cb({ token: t }))`), plus une reconnexion après refresh. | Aucun changement serveur. |
| D8 | Annulation par le client (I2) | **Adapter l'app** : bouton dans Suivi (et DetailCommande) tant que le statut le permet. L'API est prête. | Il faut confirmer le remboursement automatique d'une commande déjà payée en ligne (`orders.service.ts:574` semble le gérer). |
| D9 | Langue serveur et langue locale | **Adapter l'app** : synchroniser `preferredLanguage` au changement de langue. | Utile pour les SMS et les push envoyés dans la bonne langue. |

---

## 7. Plan d'exécution proposé

Chaque étape est petite et vérifiable. L'ordre suit la gravité, puis les dépendances. Les étapes 1 à 3 touchent le backend, qui est partagé avec les autres portails.

| # | Étape | Fichiers principaux | Critère de validation |
|---|---|---|---|
| 0 | **Socle du dépôt** : `.env.example`, `.env` dans `.gitignore`, `README.md`, ESLint (config Expo), Jest (`jest-expo`), script `lint`/`test` | `portail-client/*` | `npm run lint` et `npm test` passent ; `npx expo export --platform android` passe. |
| 1 | **API — filtre d'erreurs** : conserver les champs supplémentaires, ajouter `code`, masquer Prisma et 500 (D1, D3 côté serveur) | `http-exception.filter.ts` + test | Test unitaire du filtre ; rejeu de `POST /orders` avec la même clé, le corps contient `resourceId`. |
| 2 | **API — limites de débit** : `trust proxy` + limite par téléphone sur login et OTP (D2) | `main.ts`, `auth.controller.ts` | Test e2e : deux IP différentes ne partagent pas le quota ; 6 essais sur un même numéro donnent un 429. |
| 3 | **API — `payment-url` gardée** (D4) | `orders.service.ts` + test | 409 sur une commande annulée ou CASH ; 200 sur une commande en ligne active. |
| 4 | **Couche réseau** : timeout, nouvelle tentative pour les GET, refresh qui distingue réseau et 401 (C3, I7), erreurs traduites en français (`errorMessage(e)`) | `src/api/client.js`, nouveau `src/api/errors.js` | Tests unitaires : timeout, refresh *single-flight*, coupure réseau pendant le refresh sans déconnexion, correspondance des codes. |
| 5 | **Session sécurisée** : `expo-secure-store` pour token et refresh, migration silencieuse depuis AsyncStorage ; purge du panier et de la commande active à la déconnexion (I8, M7) | `client.js`, `CartContext`, `OrderContext` | Test unitaire de la migration ; sur appareil, une session existante survit à la mise à jour. |
| 6 | **Commande — récupération et suivi** : RecapCommande exploite `resourceId` (C1) ; OrderContext garde la commande quand le réseau est coupé (I1) ; socket avec token dynamique (D7) | `RecapCommandeScreen`, `OrderContext`, `realtime.js` | Test d'intégration simulé : le 409 mène à la page Paiement ; une coupure réseau garde `order`. |
| 7 | **Parcours manquants** : annulation depuis Suivi et Détail (I2) ; « Payer » dans Suivi pour une commande en ligne impayée ; condition corrigée dans Détail (I3, I4) | `SuiviScreen`, `DetailCommandeScreen` | Scénario manuel complet en Wave (simulé) et en espèces ; tests sur la logique `canPay`/`canCancel` extraite dans `tracking.js`. |
| 8 | **Performance réseau** : quartier fourni par l'API (D5), recherche de plats côté serveur (D6) | API + `RechercheScreen`, `AccueilScreen`, `restaurants.js` | Recherche : 1 appel au lieu de N+1 ; aucun `/geo/reverse` sur l'Accueil. |
| 9 | **Nettoyage** : écrans morts, doublons d'adresses, boutons sociaux, commentaires périmés, `console.warn`, netinfo (soit branché dans OfflineBanner, soit retiré), validation du téléphone (M1-M5, M9, M10) | divers | Bundle Android OK ; lint sans avertissement. |
| 10 | **Messages, i18n et accessibilité** : textes en dur vers les traductions, `accessibilityLabel` sur les boutons-icônes, synchronisation de la langue (M6, D9) | écrans, `translations.js` | Parité des clés fr/en vérifiée par un test ; contrôle au lecteur d'écran (TalkBack) sur 3 écrans clés. |
| 11 | **Livrables** : `API_CONTRACT.md`, `AUDIT.md` mis à jour, `eas.json` (profils dev, preview, production), liste des tests sur appareil réel | docs | Relecture ; build `preview` EAS réussi (si tu as un compte EAS). |

Les étapes 1 à 3 peuvent passer avant toute modification de l'app : elles sont indépendantes et corrigent les risques les plus graves.

---

## 8. Questions ouvertes

1. **Git** : le dépôt n'est pas sous git, alors que ta règle 5 demande un commit par étape. En septembre, tu avais préféré que je ne m'occupe pas des commits. Veux-tu que je fasse `git init` (avec un premier commit de l'existant), ou que je travaille par étapes sans commit ?
2. **Backend partagé** : les étapes 1 à 3 et 8 modifient l'API utilisée aussi par l'app livreur et les portails restaurant et admin. Je peux les faire dans ce chantier ?
3. **Infra** : l'API de production est-elle bien derrière le load balancer de DigitalOcean App Platform ? Combien de sauts de proxy (pour régler `trust proxy`) ?
4. **Google / Apple** : on retire les boutons, ou il existe un projet de connexion sociale ? (Le backend n'a rien pour ça.)
5. **Annulation** : jusqu'à quel statut le client peut-il annuler lui-même ? Le backend accepte jusqu'à `READY_FOR_PICKUP`. Ça te convient côté restaurateurs ?
6. **Webhook de paiement** : si un paiement arrive pour une commande déjà annulée, le comportement attendu est-il un remboursement automatique ou une alerte admin ? (Je ne l'ai pas encore vérifié dans `payments.controller.ts`.)
7. **Langue** : l'anglais doit-il rester proposé, ou passe-t-on en français seul pour le lancement ? (Ça change l'effort de l'étape 10.)
8. **EAS** : as-tu un compte Expo/EAS et les identifiants des magasins, pour que je prépare `eas.json` et un build de test ?
9. **Tests** : OK pour ajouter `jest-expo` et `@testing-library/react-native` en devDependencies ? Ce sont les seules nouvelles dépendances de test que je proposerais. Côté app, j'ajouterais aussi `expo-secure-store` (étape 5).
