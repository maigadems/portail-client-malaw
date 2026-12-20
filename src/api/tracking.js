import { isOnlinePayment } from '../constants/payments';

/**
 * Traduit le statut backend d'une commande en étapes d'affichage pour
 * SuiviScreen. Reflète fidèlement le cycle de vie serveur :
 *
 *   OrderStatus : PENDING → ACCEPTED → PREPARING → READY_FOR_PICKUP → IN_TRANSIT → DELIVERED
 *   Delivery    : n'existe (avec courierId) qu'une fois qu'un livreur a
 *                 accepté via POST /deliveries/:id/assign.
 *
 * Donc entre READY_FOR_PICKUP et l'assignation d'un livreur, il N'Y A PAS
 * de coursier — l'étape "recherche de livreur" reflète cet état réel au
 * lieu d'afficher un coursier fictif "en route".
 */

export const TRACKING_STEP_IDS = [
  'received',
  'preparing',
  'finding_courier',
  'delivering',
  'delivered',
];

/**
 * @param {{ status: string, delivery?: { courierId?: string|null, status?: string } | null }} order
 * @returns {{ currentStepId: string, courierAssigned: boolean }}
 */
export function resolveTrackingStep(order) {
  const hasCourier = !!order?.delivery?.courierId;

  switch (order?.status) {
    case 'PENDING':
    case 'ACCEPTED':
      return { currentStepId: 'received', courierAssigned: false };
    case 'PREPARING':
      return { currentStepId: 'preparing', courierAssigned: false };
    case 'READY_FOR_PICKUP':
      // Le plat est prêt mais tant qu'aucun livreur n'a accepté la course,
      // on est en recherche — jamais "en route".
      return { currentStepId: hasCourier ? 'delivering' : 'finding_courier', courierAssigned: hasCourier };
    case 'IN_TRANSIT':
      return { currentStepId: 'delivering', courierAssigned: hasCourier };
    case 'DELIVERED':
      return { currentStepId: 'delivered', courierAssigned: hasCourier };
    case 'CANCELLED':
      // Pas d'étape pertinente sur une commande annulée — traité à part par
      // l'écran (isOrderTrackable renvoie false, le stepper n'est pas rendu).
      return { currentStepId: null, courierAssigned: false };
    default:
      return { currentStepId: 'received', courierAssigned: false };
  }
}

/**
 * Frise horizontale de l'écran de suivi : quatre étapes lisibles d'un coup
 * d'œil (Confirmée, En cuisine, En route, Livrée).
 *
 * `index` est l'étape en cours. Une commande PENDING est sur « Confirmée »
 * sans l'avoir franchie (le restaurant n'a pas encore accepté) ; une
 * commande prête passe sur « En route » — la cuisine a fini, le libellé de
 * statut précise si un livreur a été trouvé.
 */
export const TRACKING_STAGES = ['confirmed', 'kitchen', 'on_the_way', 'delivered'];

export function trackingStageIndex(order) {
  switch (order?.status) {
    case 'PENDING':
      return 0;
    case 'ACCEPTED':
    case 'PREPARING':
      return 1;
    case 'READY_FOR_PICKUP':
    case 'IN_TRANSIT':
      return 2;
    case 'DELIVERED':
      return 4; // toutes les étapes franchies
    default:
      return 0;
  }
}

/**
 * Qui le client doit pouvoir joindre : le restaurant tant que la commande
 * est entre ses mains, le livreur dès qu'il a accepté la course.
 */
export function trackingContact(order) {
  return order?.delivery?.courierId ? 'courier' : 'restaurant';
}

/**
 * Minutes restantes avant l'arrivée chez le client, ou null si on ne sait
 * pas encore l'estimer.
 *
 * - `mainRoute`    : trajet restaurant → client (durée en minutes).
 * - `courierRoute` : trajet du livreur vers sa prochaine étape — le
 *                    restaurant tant qu'il n'a pas récupéré la commande,
 *                    le client ensuite.
 *
 * Avant la remise au livreur, on ajoute le temps de cuisine restant promis
 * par le restaurant (`estimatedReadyAt`), ou son temps moyen tant qu'il
 * n'a pas accepté.
 */
export function etaMinutes(order, { mainRoute, courierRoute, now = Date.now() } = {}) {
  if (!order) return null;
  const main = mainRoute?.durationMin ?? null;
  const toNext = courierRoute?.durationMin ?? null;
  const hasCourier = !!order.delivery?.courierId;

  switch (order.status) {
    case 'IN_TRANSIT':
      return toNext ?? main;
    case 'READY_FOR_PICKUP':
      if (main == null) return null;
      return hasCourier && toNext != null ? toNext + main : main;
    case 'PENDING':
    case 'ACCEPTED':
    case 'PREPARING': {
      if (main == null) return null;
      const readyAt = order.estimatedReadyAt ? new Date(order.estimatedReadyAt).getTime() : null;
      const kitchen = readyAt != null
        ? Math.max(0, Math.ceil((readyAt - now) / 60_000))
        : (order.restaurant?.prepTimeMin ?? 0);
      return kitchen + main;
    }
    default:
      return null;
  }
}

/** Attente estimée affichée avant l'acceptation et pendant la recherche d'un livreur. */
export const WAIT_ESTIMATE_MIN = 10;

const toMs = (value) => {
  const ms = value ? new Date(value).getTime() : NaN;
  return Number.isNaN(ms) ? null : ms;
};

/**
 * Ce que l'en-tête du suivi doit annoncer, étape par étape :
 *
 * 1. Commande pas encore acceptée → ATTENTE estimée (10 min à partir de la
 *    commande) : on attend la réponse du restaurant.
 * 2. Acceptée, en cuisine → PRÉPARATION estimée (fin de cuisine promise par
 *    le restaurant à l'acceptation).
 * 3. Prête, aucun livreur encore → ATTENTE estimée (10 min à partir de la
 *    fin de préparation) : on cherche un livreur.
 * 4. Un livreur a accepté → ARRIVÉE estimée.
 *
 * @returns {{ kind: 'wait', phase: 'restaurant'|'courier', until: number, minutes: number }
 *          | { kind: 'prep', readyAt: number|null, minutes: number|null }
 *          | { kind: 'arrival', minutes: number|null }}
 */
export function trackingHeadline(order, { mainRoute, courierRoute, now = Date.now() } = {}) {
  if (order?.delivery?.courierId) {
    return { kind: 'arrival', minutes: etaMinutes(order, { mainRoute, courierRoute, now }) };
  }
  const wait = (phase, from) => {
    const until = (from ?? now) + WAIT_ESTIMATE_MIN * 60_000;
    return { kind: 'wait', phase, until, minutes: Math.max(0, Math.ceil((until - now) / 60_000)) };
  };
  if (order?.status === 'PENDING') return wait('restaurant', toMs(order.createdAt));
  if (order?.status === 'READY_FOR_PICKUP') {
    // La course naît quand la commande devient prête : c'est le début de la
    // recherche. À défaut, l'heure de fin de cuisine promise.
    return wait('courier', toMs(order.delivery?.createdAt) ?? toMs(order.estimatedReadyAt));
  }
  const readyAt = toMs(order?.estimatedReadyAt);
  const minutes = readyAt == null ? null : Math.max(0, Math.ceil((readyAt - now) / 60_000));
  return { kind: 'prep', readyAt, minutes };
}

/** Durée pendant laquelle une commande livrée affiche « Bon appétit ! ». */
export const ENJOY_WINDOW_MS = 20 * 60_000;

/**
 * Commande livrée il y a moins de 20 minutes : l'en-tête souhaite « Bon
 * appétit ! ». Passé ce délai, il devient un simple « Commande livrée ».
 * Sans horodatage de livraison, on ne souhaite rien.
 */
export function isFreshlyDelivered(order, now = Date.now()) {
  if (order?.status !== 'DELIVERED' || !order.deliveredAt) return false;
  const elapsed = now - new Date(order.deliveredAt).getTime();
  return elapsed >= 0 && elapsed < ENJOY_WINDOW_MS;
}

/** Minutes entre la commande et sa livraison (« en 24 min »), ou null. */
export function deliveryDurationMin(order) {
  if (!order?.deliveredAt || !order?.createdAt) return null;
  const ms = new Date(order.deliveredAt).getTime() - new Date(order.createdAt).getTime();
  return ms > 0 ? Math.max(1, Math.round(ms / 60_000)) : null;
}

/**
 * Regroupe le statut serveur en catégories d'affichage pour l'historique :
 * 'pending' | 'delivered' | 'cancelled' | 'expired'.
 * - 'expired' : commande archivée (aucun livreur ne l'a prise après 24h). Elle
 *   reste visible pour le client mais n'est plus suivable en direct.
 * - 'delivered' : uniquement status === DELIVERED.
 */
export function orderDisplayStatus(order) {
  // Une commande archivée non livrée est "expirée" (a précédence sur pending).
  if (order?.archivedAt && order?.status !== 'DELIVERED' && order?.status !== 'CANCELLED') {
    return 'expired';
  }
  switch (order?.status) {
    case 'DELIVERED':
      return 'delivered';
    case 'CANCELLED':
      return 'cancelled';
    default:
      return 'pending';
  }
}

/** Une commande est suivable en direct seulement si elle est encore active
 *  (ni livrée, ni annulée, ni expirée/archivée). */
export function isOrderTrackable(order) {
  return orderDisplayStatus(order) === 'pending';
}

/**
 * Statuts où le client annule lui-même : tant que la préparation n'a pas
 * commencé (remboursement intégral). Une fois en cuisine, il passe par le
 * support (cahier Finance, phase 2.4). Miroir de `customerCanCancel` côté
 * serveur (orders.service.ts) — le serveur reste juge, ceci ne sert qu'à
 * n'afficher le bouton que lorsqu'il a une chance d'aboutir.
 */
const CUSTOMER_CANCELLABLE = ['PENDING', 'ACCEPTED'];

export function canCustomerCancel(order) {
  return !!order && !order.archivedAt && CUSTOMER_CANCELLABLE.includes(order.status);
}

/**
 * La commande attend-elle un règlement en ligne que le client peut encore
 * faire ? Faux pour les espèces, les commandes réglées, annulées, livrées
 * ou expirées : leur proposer « Payer » ferait encaisser un repas qui ne
 * partira pas (le serveur le refuse désormais, en 409 ORDER_NOT_PAYABLE).
 */
export function needsOnlinePayment(order) {
  if (!order || order.archivedAt) return false;
  if (order.status === 'CANCELLED' || order.status === 'DELIVERED') return false;
  return isOnlinePayment(order.paymentMethod) && order.paymentStatus === 'PENDING';
}
