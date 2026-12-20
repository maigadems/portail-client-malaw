import { api } from './client';

/**
 * Commandes.
 *
 * Tout passe par l'API authentifiée : POST /orders (avec Idempotency-Key),
 * GET /orders/:id, PATCH /orders/:id/cancel.
 *
 * L'ancien mode « simulation », qui fabriquait des commandes en local, a été
 * retiré : il produisait des commandes qu'aucun livreur ne pouvait voir.
 */

// Les adresses vivent dans api/addresses.js : une seconde implémentation ici
// réutilisait toute adresse de même libellé, coordonnées comprises.

// ---------- Commandes ----------

/**
 * Crée la commande. `cart` = état du CartContext.
 *
 * `idempotencyKey` DOIT être stable pour une même intention de commande et
 * réutilisée à l'identique en cas de nouvelle tentative : c'est ce qui
 * empêche de facturer deux fois quand la requête aboutit mais que la réponse
 * se perd. Une clé régénérée à chaque appel ne protège de rien. L'appelant
 * la crée une fois (voir `newIdempotencyKey`) et ne la renouvelle qu'après
 * un succès ou un changement de panier.
 */
export async function createOrder(cart, idempotencyKey) {
  const notes = buildNotes(cart);
  const base = cartPayload(cart);
  // Total annoncé au client : le serveur refuse (409 PRICE_CHANGED) s'il ne
  // retrouve pas le même montant, plutôt que de débiter autre chose. Sans
  // devis à jour (hors ligne au moment du récap), on le redemande ici.
  const expectedTotal =
    typeof cart.quotedTotal === 'number' ? cart.quotedTotal : (await quoteOrder(base)).total;
  const payload = {
    ...base,
    paymentMethod: cart.payment.api,
    ...(notes ? { notes } : {}),
    // Pourboire du livreur : hors total (expectedTotal), débité en plus.
    ...(cart.tip > 0 ? { tipXof: cart.tip } : {}),
    expectedTotal,
  };

  return api('/orders', {
    method: 'POST',
    body: payload,
    ...(idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : {}),
  });
}

/** Panier tel que le serveur le chiffre (POST /orders/quote et POST /orders). */
export function cartPayload(cart) {
  return {
    restaurantId: cart.restaurant.id,
    deliveryAddressId: cart.address.id,
    items: cart.items.map((i) => ({ menuItemId: i.id, quantity: i.qty })),
    // Le serveur revalide le code et recalcule la remise : l'app n'impose rien.
    ...(cart.coupon?.code ? { couponCode: cart.coupon.code } : {}),
  };
}

/**
 * Devis du serveur pour un panier : exactement ce que POST /orders facturera.
 *
 * @returns {Promise<{
 *   pricingVersion: number,
 *   lines: { menuItemId: string, name: string, quantity: number, unitPrice: number, subtotal: number }[],
 *   itemsTotal: number, serviceFee: number, serviceFeePct: number|null,
 *   deliveryFee: number, distanceKm: number, distanceSource: 'route'|'estimate',
 *   tax: number, discountAmount: number, couponCode: string|null,
 *   couponError: { code: string, message: string, minOrder?: number }|null,
 *   pricingNotice: string|null, total: number,
 *   tip?: number, amountToPay?: number, sameZone?: boolean,
 * }>}
 */
export function quoteOrder(payload) {
  return api('/orders/quote', { method: 'POST', body: payload });
}

/**
 * Vérifie un code promo sur le sous-total des plats (aperçu, rien n'est
 * consommé). Renvoie `{ code, discountAmount, itemsTotal }`.
 */
export async function validateCoupon(code, itemsTotal) {
  const res = await api('/coupons/validate', {
    method: 'POST',
    body: { code: String(code).trim(), itemsTotal },
  });
  return { code: res.code, discountAmount: res.discountAmount ?? 0, itemsTotal };
}

/** Clé d'idempotence, à créer une fois par intention de commande. */
export function newIdempotencyKey() {
  return `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Frais de livraison d'un restaurant vers une adresse du client : ce que
 * POST /orders facturera. Calculé par le serveur d'après la distance ROUTIÈRE
 * restaurant → adresse (itinéraire, estimée si le service de cartes est
 * indisponible) : 1 000 FCFA jusqu'à 6 km, +500 FCFA par tranche de 4 km
 * entamée.
 *
 * @returns {Promise<{ distanceKm: number, distanceSource: 'route'|'estimate', deliveryFee: number }>}
 */
export function getDeliveryQuote(restaurantId, deliveryAddressId) {
  const qs = new URLSearchParams({ restaurantId, deliveryAddressId });
  return api(`/orders/delivery-quote?${qs}`);
}

export function getOrder(id) {
  return api(`/orders/${encodeURIComponent(id)}`);
}

/** Frise des changements de statut d'une commande. */
export function getOrderHistory(id) {
  return api(`/orders/${encodeURIComponent(id)}/history`);
}

/**
 * Adresse de paiement renvoyée par le prestataire (Wave / Orange Money).
 * Permet de reprendre un paiement laissé en attente.
 */
export function getPaymentUrl(id) {
  return api(`/orders/${encodeURIComponent(id)}/payment-url`);
}

/**
 * Paiement simulé — remplace la page du prestataire tant que l'API de
 * paiement (UnitechPay) n'est pas branchée. Le serveur applique l'issue
 * exactement comme un vrai webhook ; il refuse (403
 * PAYMENT_SIMULATION_DISABLED) dès qu'un vrai prestataire est configuré.
 *
 * @param {'PAID'|'FAILED'} outcome
 */
export function simulatePayment(id, outcome = 'PAID') {
  return api(`/payments/simulate/${encodeURIComponent(id)}`, {
    method: 'POST',
    body: { outcome },
  });
}

/**
 * Annule sa propre commande. Le backend l'autorise tant qu'elle n'est pas
 * partie en livraison (PENDING/ACCEPTED/PREPARING/READY_FOR_PICKUP) ; passée
 * en IN_TRANSIT il faut passer par le service client.
 */
export function cancelOrder(id, reason) {
  return api(`/orders/${encodeURIComponent(id)}/cancel`, {
    method: 'PATCH',
    body: reason ? { reason } : {},
  });
}

/**
 * Historique des commandes, paginé par curseur.
 * Renvoie `{ items, nextCursor }` — `nextCursor` vaut null sur la dernière page.
 */
export async function listMyOrders({ limit, cursor, status } = {}) {
  const qs = new URLSearchParams();
  if (limit) qs.set('limit', String(limit));
  if (cursor) qs.set('cursor', cursor);
  if (status) qs.set('status', status);
  const data = await api(`/orders${qs.toString() ? `?${qs}` : ''}`);
  if (Array.isArray(data)) return { items: data, nextCursor: null };
  return { items: data?.items ?? [], nextCursor: data?.nextCursor ?? null };
}

// Les précisions saisies sur chaque plat n'ont pas de champ dédié côté
// backend : elles voyagent dans `notes` pour être lisibles par le restaurant.
function buildNotes(cart) {
  const lines = cart.items.filter((i) => i.note).map((i) => `${i.name}: ${i.note}`);
  if (cart.notes) lines.push(cart.notes);
  return lines.join(' | ') || null;
}
