# Contrat d'API — app Portail Client

État au 30 octobre 2026. Ce document liste **uniquement les routes que l'app client utilise**, telles qu'elle les appelle. La référence complète du backend reste Swagger (`/docs?key=<SWAGGER_KEY>`).

- **Base** : `EXPO_PUBLIC_API_URL` (défaut `https://api.malaw.app/api`).
- **Authentification** : en-tête `Authorization: Bearer <token>` (jeton d'accès de 30 min). Le jeton de rafraîchissement dure 30 jours, avec rotation à chaque usage.
- **Corps** : JSON partout, y compris l'envoi d'image (data-URL base64).
- **Délais côté app** : 15 s par requête (60 s pour l'envoi d'image). Un `GET` est rejoué 2 fois sur coupure réseau ou sur 502/503/504 ; une écriture ne l'est jamais.

## Format d'erreur

Toute erreur a cette forme :

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "code": "COUPON_EXPIRED",
  "message": "Coupon expired",
  "path": "/api/coupons/validate",
  "timestamp": "2026-10-30T12:00:00.000Z"
}
```

- `code` est **stable** : c'est lui que l'app traduit (`src/api/errors.js`, traductions `errors.codes`). `message` s'adresse aux développeurs ; l'app ne l'affiche pas, sauf pour `ACCOUNT_DELETE_BLOCKED`, dont le message est rédigé en français pour le client.
- Quand le serveur n'a pas posé de code précis, il met un code générique selon le statut : `BAD_REQUEST`, `VALIDATION_FAILED` (erreurs de validation), `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `TOO_MANY_REQUESTS`, `INTERNAL_ERROR`, `DB_REQUEST_FAILED`.
- Une erreur peut porter des champs supplémentaires, par exemple `resourceId` (rejeu idempotent), `minOrder` (code promo) ou `reason` (suppression de compte).
- Les erreurs internes (Prisma non prévue, exception non HTTP) ne renvoient jamais leur message d'origine.
- Codes métier : voir `api backend/src/common/errors.ts`.

**Limites de débit.** Elles sont comptées par IP réelle (`TRUST_PROXY`) **et** par numéro de téléphone pour toute requête dont le corps porte `phone`. Au-delà : `429 TOO_MANY_REQUESTS`.

| Route | Par IP / min | Par numéro / min |
|---|---|---|
| `POST /auth/login` | 20 | 5 |
| `POST /auth/send-otp` | 10 | 3 (plus 5 par heure en base) |
| `POST /auth/verify-otp` | 10 | 5 |
| autres routes | 100 | 5 si `phone` dans le corps |

## Authentification et compte

| Méthode et route | Auth | Corps | Réponse | Erreurs (`code`) |
|---|---|---|---|---|
| `POST /auth/send-otp` | — | `{ phone }` | `{ success, devOtp? }` (`devOtp` seulement si `OTP_DEV_RETURN_IN_RESPONSE=true`) | `OTP_RATE_LIMITED` |
| `POST /auth/verify-otp` | — | `{ phone, otp, mode: 'signup'\|'reset', name?, pin? }` | `{ token, refreshToken, user }` | `OTP_INVALID`, `OTP_EXPIRED`, `OTP_NOT_PENDING`, `OTP_TOO_MANY_ATTEMPTS`, `ACCOUNT_EXISTS`, `ACCOUNT_NOT_FOUND` |
| `POST /auth/login` | — | `{ phone, pin, role: 'CUSTOMER' }` | `{ token, refreshToken, user }` | `INVALID_CREDENTIALS` |
| `POST /auth/refresh` | — | `{ refreshToken }` | `{ token, refreshToken, user }` | `REFRESH_TOKEN_INVALID` |
| `POST /auth/logout` | JWT | — | 204 | — |
| `GET /auth/me` | JWT | — | `user` | — |
| `PUT /users/me` | JWT | `{ name?, email?, avatarUrl? }` (URL issue de `/uploads/image`) | `user` | `VALIDATION_FAILED` |
| `PATCH /users/me/pin` | JWT | `{ currentPin, newPin }` | — | `PIN_INCORRECT`, `PIN_UNCHANGED`, `PIN_NOT_SET` |
| `DELETE /users/me` | JWT | `{ pin, reason? }` | — | `PIN_INCORRECT`, `ACCOUNT_DELETE_BLOCKED` (+ `reason`) |
| `GET` / `PUT /users/me/settings` | JWT | `{ preferredLanguage, pushEnabled, … }` | `settings` | — |
| `POST /uploads/image` | JWT | `{ file: dataUrl, kind: 'avatar' }` | `{ url, publicId, thumbUrl }` | `PAYLOAD_TOO_LARGE` |

**Côté app, rafraîchissement du jeton :**
- sur un `401` sans code, ou avec le code `UNAUTHORIZED`, l'app rafraîchit le jeton une seule fois (en un seul vol pour les requêtes simultanées), puis rejoue la requête ;
- un `401` métier (`PIN_INCORRECT`, `OTP_INVALID`…) ne déclenche aucun rafraîchissement ;
- la session n'est effacée que si le serveur **refuse** le jeton de rafraîchissement (400, 401 ou 403), jamais sur une coupure réseau.

## Adresses et favoris

| Méthode et route | Corps / requête | Réponse |
|---|---|---|
| `GET /users/me/addresses` | — | `Address[]` (actives seulement) |
| `POST /users/me/addresses` | `{ label?, line, city?, latitude, longitude, isDefault? }` | `Address` |
| `PUT /users/me/addresses/:id` | champs partiels | `Address` (erreur `ADDRESS_NOT_FOUND`) |
| `DELETE /users/me/addresses/:id` | — | 204 (adresse archivée si une commande la référence) |
| `GET /users/me/favorites` | — | `{ items: Restaurant[] }` |
| `POST` / `DELETE /users/me/favorites/:restaurantId` | — | 201 / 204 (`ALREADY_FAVORITE` traité comme un succès) |

« Ma position » (`saveCurrentPosition`) : l'app réutilise l'adresse existante seulement à moins de 50 m. Sinon, elle crée une nouvelle adresse et supprime l'ancienne.

## Catalogue (public)

| Méthode et route | Requête | Réponse |
|---|---|---|
| `GET /restaurants` | `lat?, lng?, q?, cuisine?, openOnly?, radiusKm?, limit?` | `{ items: Restaurant[] (avec distanceKm, isOpen, address), count, origin }` |
| `GET /restaurants/:id` | — | `Restaurant & { menu: MenuItem[] }` |
| `GET /restaurants/:id/hours` | — | `{ items: [{ dayOfWeek, opensAt, closesAt }], isOpen, manualClosed, withinHours }` |
| `GET /categories` | — | `{ items: string[] }` |
| **`GET /menu-items/nearby`** (nouveau) | `lat?, lng?, cuisine?, openOnly?, restaurants? (1–30, défaut 12)` | `{ restaurants: Restaurant[], items: MenuItem[] }` : plats disponibles, triés par proximité de leur restaurant |

L'app affiche `Restaurant.address` comme localisation. Elle ne géocode plus chaque restaurant.

## Commandes et paiement

| Méthode et route | Corps / requête | Réponse | Erreurs (`code`) |
|---|---|---|---|
| `POST /coupons/validate` | `{ code, itemsTotal }` | `{ coupon, discountAmount }` | `COUPON_NOT_FOUND`, `COUPON_EXPIRED`, `COUPON_NOT_ACTIVE_YET`, `COUPON_LIMIT_REACHED`, `COUPON_ALREADY_USED`, `COUPON_MIN_ORDER` (+ `minOrder`) |
| `POST /orders` + en-tête **`Idempotency-Key`** | `{ restaurantId, deliveryAddressId, paymentMethod: 'WAVE'\|'ORANGE_MONEY'\|'CASH', items: [{ menuItemId, quantity }], couponCode?, notes? }` | `Order` (avec `paymentUrl` en paiement en ligne) | `RESTAURANT_CLOSED`, `RESTAURANT_NOT_FOUND`, `ADDRESS_NOT_FOUND`, `MENU_ITEMS_UNAVAILABLE`, `IDEMPOTENCY_KEY_REQUIRED`, **`IDEMPOTENT_REPLAY` (409, + `resourceId`)** |
| `GET /orders` | `limit?, cursor?, status?` | `{ items: Order[], nextCursor }` | — |
| `GET /orders/:id` | — | `Order` (`deliveryCode` pour le client à partir de READY_FOR_PICKUP, `review: { id }` si notée, note du livreur) | `ORDER_NOT_FOUND` |
| `GET /orders/:id/history` | — | `OrderEvent[]` | — |
| `GET /orders/:id/payment-url` | — | `{ orderId, paymentMethod, paymentStatus, paymentUrl }` (`paymentUrl: null` si déjà réglée) | **`ORDER_NOT_PAYABLE` (409)** : espèces, annulée, livrée ou expirée |
| `PATCH /orders/:id/cancel` | `{ reason? }` | `Order` | **`ORDER_NOT_CANCELLABLE`** : le client peut annuler jusqu'à READY_FOR_PICKUP, pas en IN_TRANSIT |
| `POST /orders/:id/review` | `{ restaurantRating, restaurantComment?, courierRating?, courierComment? }` | `Review` | `ORDER_NOT_DELIVERED`, `ALREADY_REVIEWED` |

**Idempotence.** L'app crée une clé par intention de commande et la garde tant que le panier ne change pas. Sur un `409 IDEMPOTENT_REPLAY`, elle relit `GET /orders/{resourceId}` et poursuit vers le paiement.

**Paiement en ligne.** Seul `paymentStatus`, lu sur `GET /orders/:id` et alimenté par le webhook du prestataire, fait foi. L'URL de retour de la page de paiement ne prouve rien.

## Après-vente et notifications

| Méthode et route | Corps / requête | Réponse | Erreurs |
|---|---|---|---|
| `POST /disputes/orders/:orderId` | `{ category, subject (3–160), description (10–2000) }` | `Dispute` | `DISPUTE_ALREADY_OPEN` (+ `disputeId`), `NOT_ORDER_PARTY` |
| `GET /disputes/mine` | — | `{ items: Dispute[] }` | — |
| `GET /disputes/:id` | — | `Dispute` | — |
| `GET /notifications` | `limit?, unreadOnly?` | `Notification[]` | — |
| `GET /notifications/unread-count` | — | `{ count }` | — |
| `PATCH /notifications/:id/read`, `PATCH /notifications/read-all`, `DELETE /notifications/:id` | — | — | — |
| `POST /notifications/register-device` | `{ fcmToken, platform: 'ANDROID'\|'IOS'\|'WEB' }` | — | — |
| `DELETE /notifications/devices/:token` | — | — | — |

## Géographie (JWT)

`GET /geo/config`, `/geo/search?q&latitude&longitude`, `/geo/reverse?latitude&longitude`, `/geo/route?fromLatitude&fromLongitude&toLatitude&toLongitude`, `/geo/static-map?…` (image ; 204 sans jeton Mapbox). Le jeton Mapbox ne quitte jamais le serveur.

## Temps réel (Socket.IO)

- Espace de noms `<origine>/realtime`, transports `websocket` puis `polling`.
- Authentification : `auth: { token }`, relue par l'app **à chaque connexion**. Un jeton refusé coupe la connexion (`io server disconnect`) ; l'app rafraîchit alors le jeton via HTTP et rouvre la connexion (3 tentatives au plus).
- Émis par l'app : `subscribe_order` / `unsubscribe_order` `{ orderId }`.
- Reçus : `order:<id>:status` (sans contenu : l'app relit `GET /orders/:id`) et `delivery:<id>:location` `{ latitude, longitude, accuracy?, timestamp? }`.
- En secours, l'app interroge `GET /orders/:id` toutes les 15 s tant qu'une commande est en cours. Une coupure réseau n'interrompt plus le suivi.

## Changements d'API apportés par ce chantier

Tous rétrocompatibles : les champs existants sont conservés.

1. Champ `code` et champs supplémentaires dans toutes les erreurs ; messages internes masqués.
2. `GET /orders/:id/payment-url` : 409 si la commande ne peut plus être payée.
3. `PATCH /orders/:id/cancel` : le client ne peut plus annuler une commande `IN_TRANSIT` (le support le peut toujours).
4. Nouvelle route `GET /menu-items/nearby`.
5. Limites de débit : IP réelle (`TRUST_PROXY`) et limite par numéro de téléphone.
6. Webhook UnitechPay : erreur journalisée quand un paiement arrive sur une commande annulée (remboursement à faire à la main, à automatiser).
