# Audit UX — app client Malaw

> Phase 1 — 31 octobre 2026. Lecture seule : aucun fichier de l'app n'a été modifié (hormis ce rapport).
> **Limite de l'audit : rien n'a été exécuté.** À ta demande, l'app n'a pas été lancée, et le backend était de toute façon arrêté. Tous les constats sont **déduits de la lecture du code**, avec la ligne en preuve. Ceux qui dépendent du rendu réel (texte agrandi, petits écrans, durées ressenties) sont marqués « à vérifier sur appareil ».
> Profil retenu : particuliers à Dakar, smartphone Android d'entrée de gamme, réseau mobile instable, niveau technique faible à moyen, interface en français (anglais disponible).

---

## 0. État après la Phase 2 (31 octobre 2026)

> Une **seconde passe** (§10) a trouvé et corrigé 11 nouveaux points, dont un bloquant sur la fiche restaurant.

**Décisions** :
- pas de navigation sans compte ;
- envoi du code de vérification simulé, faute d'API SMS ou WhatsApp ;
- numéro de support 78 193 26 83 ;
- badges retirés ;
- moyen de paiement fusionné dans le Récapitulatif ;
- onboarding montré une seule fois.

**Vérifié** : `npm run lint` sans erreur, `npm test` 73 sur 73 (dont 7 tests de parcours pour les bloquants, dans `src/__tests__/ux-bloquants.test.js`), `npm run check:bundle` OK.

**Toujours pas exécuté** : rien n'a été lancé sur un appareil.

**Impact API** : aucun ; aucune route n'a été modifiée.

| # | Statut | Commit |
|---|---|---|
| B1 Menu sans état | **Résolu** : chargement, erreur avec Réessayer, menu vide | `355799c` |
| B2 Retour Android au paiement | **Résolu** : boîte « Payer plus tard » → Commandes | `355799c` |
| B3 Code de vérification | **Résolu** : plus de mention SMS ; code collé ou auto-rempli accepté ; code de test utilisable d'un tap | `355799c` |
| B4 Favori factice | **Résolu** | `355799c` |
| B5 Panier perdu à l'expiration | **Résolu** : seul un changement de compte ou la déconnexion vident le panier | `355799c` |
| B6 « Recommander » écrase le panier | **Résolu** : confirmation | `355799c` |
| M1 Tap sur une notification | **Résolu** : Suivi ou Détail ; affichage au premier plan | `a7a37b9` |
| M2 Accueil | **Partiel** : bandeau « Commande en cours » et frais sur les cartes faits ; **réorganisation de l'accueil (liste plus haute) reportée**, c'est une refonte qui demande ton accord | `a7a37b9` |
| M3 Navigation sans compte | **Refusé** (décision produit) | — |
| M4 Informations inventées | **Résolu** : badges retirés, promo honnête (« Utiliser » pose le code dans le panier, plus de « expire dans 2j »), délai réel, plus de note 4,5 inventée | `355799c`, `9117425` |
| M5 Zones tactiles | **Résolu** : boutons de quantité et flèches de retour ≥ 44 px (les boutons ronds de 40 px de l'accueil restent en l'état) | `9117425` |
| M6 Ajout au panier | **Résolu** : on reste sur la fiche, « Voir le panier (n) » apparaît, double tap bloqué | `9117425` |
| M7 Panier | **Résolu** : bouton fixe avec le total ; réduction recalculée | `9117425` |
| M8 Adresse | **Résolu** : indications pour le livreur ; erreur de chargement des adresses avec Réessayer | `a7a37b9` |
| M9 Déconnexion | **Résolu** : confirmation, sortie immédiate | `9117425` |
| M10 Accès enfouis | **Résolu** : Profil → Mes favoris, Mes réclamations, Aide et support | `a7a37b9` |
| M11 Paramètres | **Résolu** : vrai numéro, entrées factices retirées | `9117425` |
| M12 Tunnel | **Résolu** : Adresse → Récap (paiement intégré), un écran de moins | `a7a37b9` |
| M13 Suivi hors ligne | **Résolu** | `a7a37b9` |
| m1 Splash | **Résolu** : 1 s | `9117425` |
| m2 Onboarding | **Résolu** : une fois par installation | `9117425` |
| m3 Textes non traduits | **Résolu** (y compris la version factice des Paramètres) | `355799c`, `80ac2f4` |
| m4 Indicateur d'étapes | **Résolu** (2 étapes) | `a7a37b9` |
| m5 « Incontournables » vide | **Résolu** | `355799c` |
| m6 Texte système agrandi | **Reporté** : à vérifier sur appareil avant toute correction | — |
| m7 Double envoi d'une réclamation | **Résolu** | `a7a37b9` |
| m8 Retour à l'écran d'origine après « session expirée » | **Résolu** lors de la seconde passe (§10), même compte uniquement | `f565a9b` |

### Parcours à retester sur un vrai téléphone

Sur un Android d'entrée de gamme, en 3G si possible :

1. **Premier lancement** : Splash d'environ 1 s, onboarding, connexion. Fermer, rouvrir sans se connecter : l'onboarding ne revient pas.
2. **Inscription** : l'écran de vérification ne parle pas de SMS ; « Utiliser ce code » remplit les 6 cases et valide ; coller un code de 6 chiffres fonctionne aussi.
3. **Fiche restaurant en réseau coupé** (mode avion) : message d'erreur et « Réessayer » ; réseau rétabli, les plats apparaissent.
4. **Favori** depuis la fiche restaurant : quitter et revenir, le cœur est toujours rouge ; il figure dans Profil → Mes favoris.
5. **Commander 2 plats** : ajouter, rester sur la fiche, « Voir le panier (2) » ; changer une quantité après un code promo, la réduction suit.
6. **Bandeau promo** : « Utiliser » puis le panier : le code est pré-rempli et s'applique.
7. **Adresse** : « Ma position » avec indications (« portail bleu ») ; vérifier côté app livreur que l'indication figure dans l'adresse.
8. **Récap** : choisir Orange Money directement, « Payer », paiement simulé.
9. **Bouton retour Android sur l'écran Paiement** : la boîte « Quitter le paiement ? » apparaît ; « Quitter » mène aux Commandes, la commande est en attente de paiement.
10. **Accueil avec une commande en cours** : bandeau visible ; un tap ouvre le suivi et propose de payer si besoin.
11. **Notification push** (build de développement nécessaire) : un tap ouvre la commande.
12. **Recommander avec un panier non vide** : la confirmation apparaît ; « Garder mon panier » le conserve.
13. **Déconnexion** en mode avion : confirmation, puis sortie immédiate.
14. **Profil** : Mes réclamations, Aide et support (appel au 78 193 26 83).
15. **Texte système agrandi** (Paramètres Android → Taille de police au maximum) : noter les textes coupés (m6).

Ajoutés par la seconde passe (§10) :

16. **Retour Android après connexion** : se connecter, puis appuyer sur retour depuis l'accueil. L'app se ferme ; elle ne revient ni à l'onboarding ni au formulaire.
17. **Retour Android sur les onglets** : depuis Commandes ou Profil, retour mène à l'Accueil ; un second appui ferme l'app.
18. **Fiche restaurant, en haut de page** : « Partager » ouvre le partage sans toucher au cœur ; le cœur de la photo bascule le favori. Faire défiler : l'en-tête vert apparaît et ses boutons répondent.
19. **Paiement réussi** : le suivi s'ouvre directement ; retour mène à l'accueil, jamais au panier vide.
20. **Barre d'onglets** sur un téléphone à trois boutons de navigation : icônes et libellés entiers.
21. **Barre d'onglets du Suivi** : « Accueil » ouvre l'accueil, « Profil » le profil.
22. **Session expirée** (forcer en effaçant les jetons côté serveur) sur la fiche d'un restaurant : se reconnecter avec le même numéro ramène sur cette fiche ; avec un autre numéro, sur l'accueil.
23. **Panier** : « Ajouter d'autres plats » rouvre le menu du restaurant.

---

## 1. Synthèse

**Note globale : 5,5 / 10.**

Les fondations sont solides :
- erreurs réseau traduites en français, bandeau hors ligne ;
- suivi en direct, paiement vérifié côté serveur, protection contre la double commande ;
- états de chargement, d'erreur et de liste vide présents sur la plupart des listes.

Mais plusieurs écrans du parcours principal laissent le client sans issue, ou lui affichent des informations fausses.

**Les 5 problèmes qui pèsent le plus sur le client**

1. **Fiche restaurant sans menu ni explication en réseau faible.** Le chargement et l'erreur du menu ne sont jamais affichés, et il n'y a pas de bouton « Réessayer » (B1). C'est le cœur de l'app.
2. **Code de vérification introuvable à l'inscription.** L'app annonce un SMS alors que le code part par WhatsApp, et le remplissage automatique du code est cassé (B3).
3. **Retour Android depuis l'écran Paiement.** Le client revient dans un tunnel au panier vide, alors que sa commande existe déjà, impayée (B2).
4. **Pertes silencieuses.** « Recommander » écrase le panier en cours (B6), le favori de la fiche restaurant n'est jamais enregistré (B4), et l'expiration de session vide le panier (B5).
5. **Informations fausses affichées à tous.** « Halal », « Emballage éco » et « Livraison express » s'affichent sur chaque restaurant ; une promo « appliquée automatiquement » ne l'est pas ; le délai de 25-35 min est codé en dur (M4).

**Verdict : pas prêt.** Il devient **prêt avec réserves** une fois les 6 bloquants et les gains rapides traités, soit environ 1 à 2 jours de travail.

---

## 2. Carte de navigation

```
Points d'entrée
  ├─ Lancement ── Splash (2,5 s fixes) ─┬─ session présente ─► Main (onglets)
  │                                     └─ sinon ─► Onboarding1 → 2 → 3 ─► Connexion
  ├─ Lien malaw://restaurant/:id ─► DetailRestaurant
  ├─ Lien malaw://plat/:restaurantId/:itemId ─► DetailPlat
  └─ Tap sur une notification push ─► ✗ AUCUN traitement : l'app s'ouvre comme au lancement (M1)

Authentification
  Connexion ─┬─► Inscription ─► OTP ─► Main
             ├─► MotDePasseOublie ─► OTP (mode reset) ─► Main
             └─► Main
  (Inscription ─► CGU / Confidentialité ; aucun accès à l'app sans compte : M3)

Main = 4 onglets (BottomNavBar, MainTabs.js — pas de pile par onglet)
  Accueil ─┬─► DetailRestaurant ─┬─► DetailPlat ─► (auto, 0,7 s) Panier
           │                     └─► Panier
           ├─► Favoris ─► DetailRestaurant
           └─► Panier (icône)
  Recherche ─► DetailRestaurant / DetailPlat / Favoris / Panier
  Commandes ─┬─ commande en cours ─► Suivi ─┬─► Paiement (si impayée)
             │                              ├─► Litige ─► MesReclamations
             │                              └─► Evaluation (si livrée)
             └─ commande terminée ─► DetailCommande ─► Évaluation / Litige / MesReclamations / Paiement / Suivi
  Profil ─┬─► Notifications ─► Suivi / DetailCommande
          ├─► Parametres ─► ResetPassword (changer PIN) / CGU / Confidentialité / tél. support / e-mail bug
          ├─► ChoixPosition ─► EditionAdresse (nouvelle adresse) ; adresse ─► EditionAdresse
          └─► Déconnexion ─► Connexion

Tunnel de commande
  Panier ─► AdresseLivraison ─(ChoixPosition)─► SelectionPaiement ─► RecapCommande ═replace═► Paiement ═replace═► Main(Commandes)
```

**Impasses, boucles et accès difficiles**

| Type | Où | Preuve |
|---|---|---|
| Boucle / impasse | **Paiement → bouton retour Android** : retour sur SelectionPaiement avec un panier vidé, puis le Récap répond « commande incomplète » | `AppNavigator.js:136` (seul le geste iOS est bloqué), `RecapCommandeScreen.js:58` (`clearCart` avant `replace`) |
| Impasse silencieuse | DetailRestaurant dont le menu échoue : rien à faire, à part revenir | `DetailRestaurantScreen.js:53-54,78` (états jamais rendus, `setReloadKey` jamais appelé) |
| Accès enfoui | **MesReclamations** : seulement depuis le détail d'une commande ou après l'envoi d'un litige ; aucun lien depuis Profil | grep des `navigate('MesReclamations')` |
| Accès enfoui | **Notifications** : seulement depuis le bas du Profil, pas de cloche sur l'accueil | `ProfilScreen.js:335` |
| Accès enfoui | **Support** : Profil → Paramètres → bas de page | `ParametresScreen.js:281-289` |
| Écran orphelin | Aucun (les écrans morts ont été retirés lors de la Phase 2 technique) | — |
| Navigation onglets | Le bouton retour Android ne revient pas à l'onglet précédent : il quitte l'app depuis n'importe quel onglet | `MainTabs.js` (état local, aucun `BackHandler`) |

---

## 3. Tableau par écran

Gravité : **B** = bloquant, **M** = majeur, **m** = mineur. Dans « États » : C = chargement, E = erreur, V = vide, R = réessai.

| Écran | Objectif clair ? | Findabilité | États gérés | Problèmes | Gravité |
|---|---|---|---|---|---|
| Splash | Oui | — | — | 2,5 s d'attente fixes à chaque ouverture (m1) | m |
| Onboarding 1-3 | Oui | « Passer » visible | — | Rejoué à chaque déconnexion (m2) ; titres non traduits (m3) | m |
| Connexion | Oui | PIN oublié visible | C, E | — (bonne validation, clavier adapté) | — |
| Inscription | Oui | — | C, E | OTP envoyé avant de vérifier que le compte n'existe pas (déjà noté dans AUDIT.md) | m |
| OTP | Partiel | — | E | Annonce un **SMS**, le code arrive par **WhatsApp** ; auto-remplissage et collage cassés (B3) | **B** |
| Mot de passe oublié | Oui | — | C, E | Même problème SMS/WhatsApp (B3) | **B** |
| Accueil | Moyen | **Restaurants sous la ligne de flottaison** ; pas de commande en cours ; pas de frais sur les cartes | C, E, R, V | M2 ; boutons favori et filtre de 40 px (M5) ; textes non traduits (m3) | M |
| Recherche | Oui | Bonne | C, E, R, V | — | — |
| Fiche restaurant | Oui | Bouton « + » visible | **Aucun pour le menu** | B1 ; favori non enregistré (B4) ; badges et promo inventés (M4) ; boutons de 28 px (M5) ; « Incontournables » vide affiché (m5) | **B** |
| Fiche plat | Oui | Bonne | Lien seul | Redirection forcée vers le panier, double tap = ajout double (M6) ; boutons de 32 px | M |
| Panier | Oui | **Bouton « Passer au paiement » en bas du défilement** | V | Réduction figée après changement de quantité (M7) ; boutons de **24 px** ; délai en dur (M4) | M |
| Adresse de livraison | Oui | Adresses enregistrées sous la carte | C | Erreur de chargement des adresses muette ; pas de champ « repère pour le livreur » (M8) | M |
| ChoixPosition / EditionAdresse | Oui | Bonne | C, E | — ; la modification est refusée pendant une livraison, avec un message clair | — |
| Moyen de paiement | Oui | Bonne | — | Écran supprimable (2 choix seulement, résumé dupliqué : M12) | m |
| Récapitulatif | Oui | Bouton fixe | Bouton « Traitement… » | Indicateur à 3 étapes alors qu'il en reste une 4e (m4) | m |
| Paiement | Oui | Bonne | C, E | **Retour Android → tunnel vide** (B2) | **B** |
| Suivi | Oui | Bonne | C, V | Ouvert hors ligne sans commande connue : affiche « Aucune commande en cours » au lieu d'une erreur à réessayer (M13) | M |
| Commandes (historique) | Oui | Bonne | C, E, R, V, pagination | **« Recommander » écrase le panier en cours** (B6) | **B** |
| DetailCommande | Oui | Actions visibles | C, E, R | — | — |
| Évaluation | Oui | Bonne | C, E, R | — | — |
| Litige / MesReclamations | Oui | Accès enfoui (M10) | C, E, R, V | Double tap → 2e envoi refusé avec une erreur (m7) | m |
| Notifications | Oui | Accès enfoui (M10) | C, E, R, V | — | m |
| Favoris | Oui | Accès par l'icône cœur de l'accueil seulement | C, E, R, V | — | m |
| Profil | Oui | Pas de « Mes réclamations », « Aide », « Favoris » | C | **Déconnexion sans confirmation**, lente hors ligne (M9) | M |
| Paramètres | Moyen | — | C | Entrées factices (« bientôt », alertes) ; numéro de support probablement fictif ; pas de WhatsApp (M11) | M |
| CGU / Confidentialité | Oui | — | — | Contenu juridique à relire (déjà signalé) | m |
| Modale « session expirée » | Oui | — | — | Le panier est perdu (B5) ; après reconnexion, retour à l'accueil (m8) | **B** |

---

## 4. Tableau par parcours

| Parcours | Étapes (taps min.) | Blocages | Cas dégradés échoués | Gravité |
|---|---|---|---|---|
| Premier lancement | Splash 2,5 s → 3 écrans d'onboarding (ou « Passer ») → Connexion. **Aucun restaurant visible sans compte** | — | Rejoué à chaque déconnexion | M |
| Inscription | Connexion → Inscription (5 champs + CGU) → OTP (6 chiffres) → Accueil : ~10 taps + saisie | **Code introuvable (SMS annoncé, WhatsApp reçu)** ; auto-remplissage cassé | Réseau coupé : message clair ✓ | **B** |
| Connexion | 2 champs + 1 tap | — | Réseau coupé / PIN faux / 429 : messages français ✓ | — |
| PIN oublié | Numéro + 2 PIN → OTP → Accueil | Même souci SMS/WhatsApp | — | **B** |
| **Commander (tâche principale)** | Accueil (défiler) → restaurant → « + » (×n) → Voir le panier → (défiler) Passer au paiement → Adresse → Continuer → Moyen → Voir le récap → Payer → Simuler le paiement : **≈ 11 taps et 2 défilements**, 6 écrans | Menu vide en réseau faible (B1) ; retour Android depuis Paiement (B2) | Coupure pendant « Payer » : rejeu protégé ✓ ; double tap sur « Payer » protégé ✓ ; double tap « Ajouter » au panier ✗ ; changement de quantité après le code promo ✗ ; session expirée → panier perdu ✗ | **B** |
| Recommander | Commandes → Recommander → Panier | **Panier en cours écrasé** | — | **B** |
| Suivre une commande | Onglet Commandes → commande → Suivi (2 taps) ; **aucun accès depuis l'accueil ni depuis la notification** | — | Coupure pendant le suivi : suivi conservé ✓ ; ouverture hors ligne : « Aucune commande » ✗ | M |
| Paiement en attente | Suivi → Payer maintenant → Simuler (2 taps) | Retour Android (B2) | Échec simulé : message et nouvelle tentative ✓ | **B** |
| Annuler | Suivi → Annuler → confirmer (2 taps) | — | Refus du serveur traduit ✓ | — |
| Contacter le support / réclamer | Commande livrée : Commandes → commande → Signaler (3 taps). Support : Profil → Paramètres → défiler → Contacter (3 taps + défilement) | Numéro de support à confirmer | — | M |
| Modifier le profil | Profil → éditer → enregistrer | — | E-mail invalide détecté ✓ | — |
| Déconnexion → reconnexion | Profil → Déconnexion (1 tap, **sans confirmation**) → Onboarding rejoué → Connexion | — | Hors ligne : jusqu'à 30 s d'attente sans indicateur ✗ ; panier vidé ✗ | M |

Cas non vérifiables sans appareil : texte système agrandi (hauteurs fixes de 46 à 200 px un peu partout), petits écrans (5″), rotation (bloquée en portrait, donc sans risque).

---

## 5. Problèmes

### Bloquants

| # | Problème | Preuve | Impact client | Correction proposée | Effort |
|---|---|---|---|---|---|
| B1 | Menu du restaurant : ni chargement, ni erreur, ni réessai | `DetailRestaurantScreen.js:53-54` (`menuLoading`, `menuError` jamais rendus), `:78` (`setReloadKey` jamais appelé), `:375-415` | En 3G, le client voit une fiche **sans aucun plat** et ne comprend pas pourquoi. Il ne peut ni commander ni réessayer. | Afficher un indicateur pendant le chargement, puis le message d'erreur et un bouton « Réessayer » qui incrémente `reloadKey` ; afficher « Ce restaurant n'a pas encore de plats » si le menu est vide | S |
| B2 | Retour Android depuis Paiement | `AppNavigator.js:136` (`gestureEnabled:false`, sans effet sur Android), `RecapCommandeScreen.js:58,69-72` | Le client revient au choix du paiement avec un panier vide, sa commande existant déjà impayée. Il recommence ou abandonne. | Intercepter le retour (`beforeRemove` / `BackHandler`) et proposer la même boîte que « Payer plus tard » (→ Commandes) | S |
| B3 | Code de vérification : canal annoncé faux, auto-remplissage cassé | `translations.js:225-228` (« Vérification SMS », « Vérifiez votre SMS ») vs `api backend/src/sms/sms.service.ts:76` (WhatsApp par défaut) ; `OTPScreen.js:52-53` (rejet de toute saisie de plus d'un chiffre) et `:172` (`sms-otp` sur la 1re case) | Le client cherche le code dans ses SMS, ne le trouve pas, et abandonne l'inscription. Le code proposé par le clavier ou collé est ignoré. | Texte « code envoyé par WhatsApp (ou SMS) » ; dans `handleChange`, accepter une chaîne de 6 chiffres et la répartir dans les cases | S |
| B4 | Favori de la fiche restaurant jamais enregistré | `DetailRestaurantScreen.js:222,249` (`setLiked(!liked)`) ; `basculerFavori` (`:127`) défini mais jamais appelé | Le client met un restaurant en favori, le cœur devient rouge, puis le favori a disparu à la visite suivante. Il perd confiance. | Brancher les deux boutons sur `basculerFavori` | S |
| B5 | L'expiration de session vide le panier | `src/api/client.js` : `clearSession` → `ACCOUNT_SCOPED_KEYS` + `emitSessionCleared` (introduit lors de la Phase 2 technique) | Rare (jeton de 30 jours), mais le client qui se reconnecte perd tout son panier en plein tunnel. | Ne vider panier et commande suivie qu'à la **déconnexion volontaire** ou au changement de compte (comparer l'identifiant de l'utilisateur à la reconnexion), pas à l'expiration | S |
| B6 | « Recommander » écrase le panier en cours sans prévenir | `HistoriqueScreen.js:156` (`addItems` sans test de conflit) | Le client qui préparait une commande la perd en un tap. | Même confirmation que pour l'ajout d'un plat d'un autre restaurant (`t.cartConflict`) si le panier n'est pas vide | S |

### Majeurs

| # | Problème | Preuve | Impact client | Correction proposée | Effort |
|---|---|---|---|---|---|
| M1 | Tap sur une notification push sans effet ciblé ; notifications non affichées app ouverte | Aucun `addNotificationResponseReceivedListener` ni `setNotificationHandler` dans `src/` | « Votre commande est en route » ouvre l'accueil : le client doit chercher sa commande. | Écouteur de réponse → `Suivi` ou `DetailCommande` à partir de `data.orderId` (déjà envoyé par le serveur) ; `setNotificationHandler` pour afficher les notifications au premier plan | M |
| M2 | Accueil : restaurants sous la ligne de flottaison, aucune commande en cours visible | `AccueilScreen.js:216-245` (titre + blocs de 200/110 px + catégories avant la liste) ; aucune utilisation de `useActiveOrder` | Le client fait défiler avant de voir un seul restaurant ; le client qui attend sa commande ne la voit pas. | Bandeau « Commande en cours » cliquable en haut ; blocs-photos réduits ou repliés ; frais de livraison sur les cartes | M |
| M3 | Compte obligatoire avant de voir un restaurant | `SplashScreen.js:34` → Onboarding → Connexion ; aucun accès invité | Le visiteur doit créer un compte avant de savoir si un restaurant lui plaît : fort taux d'abandon. | Navigation invité (l'API restaurants est publique) ; demander la connexion au moment de « Passer au paiement » | M |
| M4 | Informations inventées affichées à tous | `DetailRestaurantScreen.js:315-318` (Halal, Emballage éco, Livraison express), `:329-337` (MALAW15 « appliqué automatiquement », « Expire dans 2j ») ; `translations.js:189` (25-35 minutes) ; `restaurants.js` `toMenuItemCard` (note 4,5 par défaut) | Le client se fie à une promesse fausse (halal, promo, délai), et la réalité le déçoit. Le cas « Halal » est sensible au Sénégal. | Retirer, ou n'afficher qu'à partir de données réelles ; la promo doit pré-remplir le code dans le panier, ou disparaître | S |
| M5 | Zones tactiles trop petites | `PanierScreen.js:351` (24 px), `DetailRestaurantScreen.js:536` (28 px), `DetailPlatScreen.js:313` (32 px), flèches `←` (~30 px, par ex. `AdresseLivraisonScreen.js:418`), `AccueilScreen.js:409` (40 px) | Erreurs de tap fréquentes sur petit écran (mauvaise quantité, retour raté). | Minimum 44 px, ou `hitSlop` | S |
| M6 | Ajout au panier : redirection forcée, double tap | `DetailPlatScreen.js:78-85` (`setTimeout(navigate('Panier'), 700)`, aucun verrou) | Pour commander deux plats, le client doit revenir deux fois en arrière ; un double tap ajoute deux fois le plat. | Rester sur la fiche avec un toast « Ajouté » et le bouton « Voir le panier » ; bouton désactivé pendant l'ajout | S |
| M7 | Panier : action principale cachée, réduction figée | `PanierScreen.js:168` (bouton dans le ScrollView) ; `:24-31` (`discountAmount` calculé une seule fois) | Le client ne trouve pas le bouton ; le total affiché ne correspond plus au total payé s'il change les quantités après le code. | Bouton fixe en bas ; revalider le code (ou l'effacer) à chaque changement de quantité | S |
| M8 | Adresse : pas de repère pour le livreur, erreur muette | `AdresseLivraisonScreen.js:192-210` (aucun champ de complément) ; `:159` (`.catch(() => {})`) | Le livreur appelle ou se perd (« portail bleu, 2e étage » manquant) ; hors ligne, les adresses enregistrées disparaissent sans message. | Champ facultatif « Indications pour le livreur » ; message et réessai si la liste échoue | M |
| M9 | Déconnexion sans confirmation et lente hors ligne | `ProfilScreen.js:98-108`, `ParametresScreen.js:162-167` (2 appels réseau attendus de 15 s chacun avant de quitter) | Un tap accidentel déconnecte et vide le panier ; hors ligne, l'écran semble figé jusqu'à 30 s. | Confirmation ; appels serveur lancés sans les attendre (la déconnexion locale est immédiate) | S |
| M10 | Réclamations, favoris, aide difficiles à trouver | `ProfilScreen.js:334-338` (seulement Notifications, Paramètres, Déconnexion) | « Où est ma réclamation ? » : le client ne trouve pas, et appelle. | Profil : « Mes réclamations », « Mes favoris », « Aide et support » | S |
| M11 | Paramètres : options factices, support douteux | `ParametresScreen.js:267,276,278,283,287` (2FA « bientôt », Cookies, Mes données, FAQ, Noter : des alertes seulement) ; `:285` `tel:+221338001234` | Des options qui ne font rien ; un numéro qui ne répond peut-être pas ; pas de WhatsApp, pourtant le canal attendu à Dakar. | Retirer les entrées factices ; vrai numéro ; lien WhatsApp (`wa.me`) | S |
| M12 | Tunnel trop long | 4 écrans entre panier et paiement ; résumé présent à la fois dans SelectionPaiement et le Récap | Plus d'étapes, donc plus d'abandons, en particulier en réseau lent. | Fusionner le choix du moyen de paiement dans le Récap (2 choix seulement) | M |
| M13 | Suivi hors ligne : « Aucune commande en cours » | `SuiviScreen.js:137-165` | Le client croit sa commande perdue. | Distinguer « pas de commande » et « impossible de charger », avec un bouton « Réessayer » | S |

### Mineurs

| # | Problème | Preuve | Correction | Effort |
|---|---|---|---|---|
| m1 | Splash : 2,5 s fixes à chaque ouverture | `SplashScreen.js:31-37` | Naviguer dès que la session est lue (≈ 0,5 s d'animation au plus) | S |
| m2 | Onboarding rejoué à chaque déconnexion | `SplashScreen.js:34` (aucun indicateur « déjà vu ») | Mémoriser l'onboarding vu ; aller ensuite directement à Connexion | S |
| m3 | Textes encore non traduits | `AccueilScreen.js:147,149,170` et `DetailRestaurantScreen.js:131,133,144` (« Favoris », « Se connecter », « Action impossible. ») ; `DetailRestaurantScreen.js:64,278-279,316-318,376` ; `SelectionPaiementScreen.js:68,73` ; `DetailPlatScreen.js:259` (« ✓ Ajouté ! ») ; `Onboarding1Screen.js:42-43` ; `AdresseLivraisonScreen.js:258` | Passer par `tr()` | S |
| m4 | Indicateur d'étapes à 3 étapes alors que le Paiement en est une 4e | `RecapCommandeScreen.js:141` | À traiter avec M12 | S |
| m5 | Section « Incontournables » vide affichée | `DetailRestaurantScreen.js:350-372` | Masquer la section quand aucun plat n'est populaire | S |
| m6 | Texte système agrandi : hauteurs fixes | `AccueilScreen.js:384-385`, boutons de 46 à 52 px un peu partout | À vérifier sur appareil ; `minHeight` plutôt que `height` | M |
| m7 | Litige : un double tap envoie deux fois | `LitigeScreen.js:65` (`loading` mis à jour au rendu suivant) | Verrou synchrone (`useRef`), comme dans le Récap | S |
| m8 | Après « session expirée », retour à l'accueil et non à l'écran en cours | `SessionExpiredModal.js:29` | Revenir à l'écran d'origine après la connexion | M |

---

## 6. Gains rapides (moins d'une heure chacun, fort impact)

1. **B4** : brancher les cœurs de la fiche restaurant sur `basculerFavori` (2 lignes).
2. **B1** : afficher chargement, erreur et réessai du menu.
3. **B2** : intercepter le retour Android sur Paiement.
4. **B3** : texte « WhatsApp ou SMS », et accepter un code de 6 chiffres collé ou proposé par le clavier.
5. **B6** : confirmation avant « Recommander » quand le panier n'est pas vide.
6. **M4** : retirer les badges Halal / Éco / Express, la promo factice et le délai en dur.
7. **M6** : ne plus rediriger vers le panier, et bloquer le double tap.
8. **M9** : confirmation de déconnexion, et déconnexion locale immédiate.
9. **M5** : `hitSlop` sur les boutons de quantité et de retour.
10. **m1** : réduire l'attente du Splash.

---

## 7. Simplifications recommandées

- **Accès direct à la tâche la plus fréquente** :
  - bandeau « Commande en cours » sur l'accueil (M2) ;
  - tap sur une notification menant au suivi (M1).
- **Laisser explorer sans compte** (M3) ; ne demander la connexion qu'au paiement.
- **Accueil** : liste des restaurants plus haut, blocs-photos réduits, frais de livraison et note visibles sur chaque carte.
- **Tunnel** : 3 écrans au lieu de 4 en fusionnant le choix du moyen de paiement dans le Récap (M12). Le choix « Wave » par défaut est déjà présélectionné.
- **Ajout au panier sans quitter le restaurant** (M6) : un compteur sur le bouton « Voir le panier » suffit.
- **Profil comme carrefour** : Mes commandes, Mes réclamations, Mes favoris, Aide (WhatsApp), Paramètres.
- **Paramètres** : retirer les cinq entrées factices.

---

## 8. Proposition de tests de parcours (non ajoutés, en attente de validation)

Ils s'appuient sur l'outillage déjà en place (Jest + Testing Library, `fetch` simulé, voir `src/__tests__/`). Il n'y a ni Detox ni Maestro dans le projet.

```js
// src/__tests__/parcours-commande.test.js — squelette
describe('Parcours commande', () => {
  it('fiche restaurant : menu en erreur → message → Réessayer → plats affichés', async () => {
    // GET /restaurants/r1 échoue puis réussit ; vérifier le message puis la liste
  });
  it('Paiement : retour Android → boîte « Payer plus tard », jamais le tunnel vide', async () => {
    // simuler l'événement beforeRemove ; vérifier navigation.replace('Main', …)
  });
  it('Recommander avec un panier en cours → confirmation avant remplacement', async () => {
    // panier non vide + tap « Recommander » → Alert de conflit, panier intact si « Annuler »
  });
});
```

Un 4e test couvrirait l'OTP : coller « 123456 » doit remplir les 6 cases et déclencher la vérification.

**Impact API** : aucun changement d'API n'est nécessaire pour les corrections proposées. La navigation invitée (M3) s'appuie sur des routes déjà publiques. Le tap sur une notification (M1) utilise `data.orderId`, déjà envoyé par le serveur.

---

## 9. Questions ouvertes

1. **Navigation sans compte (M3)** : veux-tu qu'un visiteur puisse parcourir restaurants et menus avant de s'inscrire ?
2. **Code de vérification (B3)** : en production, le code part-il bien par **WhatsApp** (`TWILIO_CHANNEL=whatsapp`, repli SMS) ? Faut-il l'annoncer ainsi ?
3. **Support (M11)** : quel est le vrai numéro (`+221 33 800 12 34` semble fictif) ? Un numéro WhatsApp support existe-t-il ?
4. **Badges et promo (M4)** : « Halal », « Emballage éco » et « Livraison express » correspondent-ils à une information que les restaurants pourront renseigner (on les afficherait alors depuis la donnée), ou faut-il les retirer ? La promo MALAW15 doit-elle rester mise en avant, en pré-remplissant le code dans le panier ?
5. **Tunnel (M12)** : OK pour fusionner « Moyen de paiement » dans le Récapitulatif ?
6. **Onboarding (m2)** : à montrer une seule fois par installation ?

---

## 10. Seconde passe (31 octobre 2026, après la Phase 2)

**Méthode** : relecture de la navigation et des écrans du parcours principal dans leur état actuel (après `7354063`), toujours **sans exécution** : rien n'a été lancé sur un appareil. Les constats viennent du code ; la géométrie des boutons est calculée à partir des styles.

**Vérifié** : `npm run lint` sans erreur (86 avertissements, autant qu'avant), `npm test` 78 sur 78 (dont 5 nouveaux tests de parcours dans `src/__tests__/ux-passe2.test.js`), `npm run check:bundle` OK.

**Impact API** : aucun.

### Constats et corrections

| # | Gravité | Problème (preuve avant correction) | Impact client | Statut |
|---|---|---|---|---|
| P1 | **Bloquant** | Fiche restaurant : l'en-tête compact (`DetailRestaurantScreen.js`, `Animated.View` en `zIndex: 100`, opacité 0 en haut de page) recouvre les boutons de la photo et capte leurs appuis. Son cœur se trouve exactement sur « Partager », son titre sur le cœur de la photo | « Partager » met le restaurant en favori (ou l'en retire) ; le cœur de la photo ne répond pas. B4 n'était donc corrigé qu'en apparence | **Résolu** `f788fef` : `pointerEvents` et accessibilité désactivés tant qu'il est invisible |
| P2 | Majeur | Connexion et OTP : `navigation.replace('Main')` laisse la pile `[Onboarding1, 2, 3, Main]` ou `[Connexion, Inscription, Main]` | Le retour Android depuis l'accueil ramène à l'onboarding ou au formulaire d'inscription rempli | **Résolu** `f565a9b` : la pile entière est remplacée |
| P3 | Majeur | Paiement réussi : `replace('Main')` laisse `[Main, Panier, Adresse, Main]` | Retour depuis la liste des commandes : un tunnel au panier vide (même défaut que B2, côté succès) ; le client doit ensuite chercher sa commande | **Résolu** `f565a9b` : la pile devient `[Main, Suivi]` |
| P4 | Majeur | `MainTabs.js` : aucun `BackHandler` | Le retour Android ferme l'app depuis n'importe quel onglet | **Résolu** `f565a9b` : retour à l'Accueil, puis fermeture |
| P5 | Majeur | `BottomNavBar.js` : `height: 91` qui inclut la marge du bas. Avec les 3 boutons de navigation Android (environ 48 px), il reste environ 35 px pour 59 px de contenu | Icônes et libellés des onglets rognés sur beaucoup d'Android d'entrée de gamme (à confirmer sur appareil) | **Résolu** `f565a9b` |
| P6 | Majeur | `SuiviScreen.js` : la barre d'onglets du Suivi envoie chaque onglet vers Commandes | « Accueil » ou « Profil » ouvrent Commandes | **Résolu** `f565a9b` |
| P7 | Majeur | `TopBar.js` : retour de 16 × 16 px, panier de 24 × 24 px (barre partagée par Panier, Commandes, Suivi…) | Le retour est manqué une fois sur deux au pouce | **Résolu** `f788fef` (zones de 44 px et 48 px, sans changer le dessin) |
| P8 | Mineur | Boutons sans nom pour le lecteur d'écran : retour et partage des fiches, cœurs et filtres de l'accueil | TalkBack annonce seulement « bouton » | **Résolu** `f788fef` |
| P9 | Mineur | Récap : « Livraison estimée dans {time} » affiche la durée de **préparation** | Le client attend son repas trop tôt | **Résolu** `f788fef` : « Préparation estimée : … » |
| P10 | Mineur | Panier : ligne « Frais de service : 0 FCFA » ; aucun chemin vers le menu depuis le panier | Inquiétude sur un frais caché ; pour ajouter un plat, il faut repasser par l'accueil | **Résolu** `f788fef` |
| P11 | Mineur | Commandes : « 20 commandes passées » alors que d'autres pages existent ; boutons « Recommander », « Détails » et filtres de 32 à 40 px | Compte faux ; taps manqués | **Résolu** `f788fef` |
| m8 | Mineur | Reconnexion après expiration : retour à l'accueil | Le client perd l'écran où il était | **Résolu** `f565a9b` : seulement si c'est le même compte, et jamais vers un écran de connexion |

### Décisions prises sans toi (modifiables)

- **Après un paiement réussi, le Suivi s'ouvre**, et non plus la liste des commandes : c'est la question que le client se pose (« où en est ma commande ? »), et l'écran Suivi sert aussi de reçu.
- **Retour Android sur un onglet → Accueil**, comme dans la plupart des apps Android ; depuis l'accueil, l'app se ferme.
- **Reprise après expiration** : seulement pour le même compte. Un autre numéro ouvre l'accueil, car la pile du compte précédent pourrait montrer sa commande.
- **Bouton retour de l'en-tête du Suivi** : il mène toujours aux Commandes, même quand le Suivi a été ouvert depuis le bandeau de l'accueil (le retour Android, lui, revient à l'accueil). C'est cohérent avec le reste de l'app, donc gardé.

### Reste à trancher par toi

1. **Bandeau MALAW15 sur chaque fiche restaurant.** Il annonce « -15 % sur votre 1ère commande ». Or le code en base est « utilisable une fois par client », sans condition de première commande, et le bandeau reste affiché à un client qui l'a déjà utilisé. Trois options :
   - le garder, avec le texte « -15 % sur une commande » ;
   - ne l'afficher qu'aux clients sans commande, ce qui demande au serveur de dire si le code est encore utilisable (**Impact API** : `GET /coupons/MALAW15/eligibility` ou un champ sur le profil) ;
   - le retirer.
2. **m6, texte système agrandi** : toujours à observer sur un vrai téléphone (parcours 15) avant de corriger.

### Non traité (hors du périmètre UX ou refonte)

- Les onglets sont démontés à chaque changement : chaque retour sur un onglet recharge sa liste et perd la position de défilement. Les garder montés serait une refonte de `MainTabs`, à décider ensemble si les tests sur appareil montrent une gêne en 3G.