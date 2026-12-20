import { api } from './client';
import { tr } from '../i18n/tr';

/**
 * Litiges — réclamations ouvertes par le client sur une de ses commandes.
 *
 * Traitées par la console service client (file support côté backend :
 * OPEN → ASSIGNED → RESOLVED/REJECTED). L'app ne fait qu'ouvrir le litige et
 * suivre son état ; toute la résolution se passe côté agent.
 */

/**
 * Catégories exposées par le backend (enum DisputeCategory). L'ordre est
 * celui proposé à l'utilisateur, du motif le plus fréquent au plus rare.
 */
// Libellés en getters : traduits à la lecture, donc dans la langue courante.
export const DISPUTE_CATEGORIES = [
  { value: 'ORDER_NOT_RECEIVED', icon: '📦', get label() { return tr('Commande jamais reçue'); } },
  { value: 'ORDER_INCOMPLETE', icon: '🍽️', get label() { return tr('Commande incomplète'); } },
  { value: 'ORDER_LATE', icon: 'time-outline', get label() { return tr('Livraison très en retard'); } },
  { value: 'FOOD_QUALITY', icon: '👨‍🍳', get label() { return tr('Qualité de la nourriture'); } },
  { value: 'COURIER_BEHAVIOR', icon: '🛵', get label() { return tr('Comportement du livreur'); } },
  { value: 'PAYMENT_ISSUE', icon: '💳', get label() { return tr('Problème de paiement'); } },
  { value: 'OTHER', icon: '💬', get label() { return tr('Autre'); } },
];

/**
 * À qui s'adresse la réclamation. Le restaurant répond aux problèmes de
 * plats ; tout ce qui touche à la livraison (et au paiement) va directement
 * à l'équipe Malaw. Chaque cible ne propose que les motifs qui la concernent.
 */
export const DISPUTE_TARGETS = [
  {
    value: 'RESTAURANT',
    icon: 'restaurant-outline',
    get label() { return tr('Un plat'); },
    get hint() { return tr('Manquant, erroné, qualité — le restaurant vous répond'); },
  },
  {
    value: 'DELIVERY',
    icon: 'bicycle-outline',
    get label() { return tr('La livraison'); },
    get hint() { return tr('Retard, non reçue, livreur — Malaw vous répond'); },
  },
];

/** Ce que le client demande : un remboursement, ou autre chose. */
export const DISPUTE_REQUESTS = [
  {
    value: 'REFUND',
    icon: 'cash-outline',
    get label() { return tr('Un remboursement'); },
    get hint() { return tr('Soumis à l’examen de votre réclamation.'); },
  },
  {
    value: 'OTHER',
    icon: 'chatbubble-ellipses-outline',
    get label() { return tr('Autre chose'); },
    get hint() { return tr('Une remarque, un geste, une explication…'); },
  },
];

/**
 * Corps de POST /disputes/orders/:id à partir du parcours simplifié
 * (cible → demande → explication).
 *
 * Le serveur exige une catégorie : le parcours n'en demande plus, on envoie
 * `OTHER` et le sujet porte l'essentiel (« Remboursement · plat »). Les plats
 * cochés ouvrent l'explication, pour que le restaurant sache d'emblée de
 * quoi il s'agit.
 */
export function buildDisputePayload({ target, request, dishes = [], items = [], description, photoUrls = [] }) {
  const refund = request === 'REFUND';
  const what = target === 'RESTAURANT' ? 'plat' : 'livraison';
  const subject = `${refund ? 'Remboursement' : 'Réclamation'} · ${what}`;
  const text = String(description ?? '').trim();
  // Articles et quantités cochés (phase 2.4) ; sinon de simples noms de plats.
  const claimed = target === 'RESTAURANT'
    ? items.filter((i) => i?.orderItemId && i.quantity > 0)
    : [];
  const names = claimed.length
    ? claimed.map((i) => (i.quantity > 1 ? `${i.quantity}× ${i.name}` : i.name))
    : dishes;
  const body = target === 'RESTAURANT' && names.length
    ? `Plat${names.length > 1 ? 's' : ''} concerné${names.length > 1 ? 's' : ''} : ${names.join(', ')}\n\n${text}`
    : text;
  return {
    category: 'OTHER',
    subject,
    description: body.slice(0, 2000),
    target,
    refundRequested: refund,
    ...(claimed.length
      ? { items: claimed.map((i) => ({ orderItemId: i.orderItemId, quantity: i.quantity })) }
      : {}),
    ...(photoUrls.length ? { photoUrls } : {}),
  };
}

/**
 * Montant indicatif d'un remboursement d'articles : prix payé × quantité.
 * La décision finale revient à Malaw (part fautive, remises appliquées).
 */
export function estimateClaim(orderItems = [], claims = {}) {
  return orderItems.reduce((total, line) => {
    const qty = Math.min(claims[line.id] ?? 0, line.quantity ?? 0);
    return total + qty * (line.unitPrice ?? 0);
  }, 0);
}

/** Photos qu'une réclamation peut porter (même plafond que l'API). */
export const MAX_DISPUTE_PHOTOS = 3;

/** Libellés d'affichage des statuts renvoyés par le backend. */
export const DISPUTE_STATUS_LABELS = {
  get OPEN() { return tr('En attente de traitement'); },
  get ASSIGNED() { return tr('Pris en charge par un agent'); },
  get RESTAURANT_HANDLED() { return tr('Réponse du restaurant, vérifiée par Malaw'); },
  get RESOLVED() { return tr('Résolu'); },
  get REJECTED() { return tr('Rejeté'); },
};

/**
 * Ouvre un litige sur une commande.
 * Le backend refuse (400) s'il existe déjà un litige OPEN/ASSIGNED de ce
 * client sur cette commande, et (403) si l'appelant n'est pas partie prenante.
 */
export function createDispute(orderId, { category, subject, description, target, refundRequested, items, photoUrls }) {
  return api(`/disputes/orders/${encodeURIComponent(orderId)}`, {
    method: 'POST',
    body: {
      category,
      subject,
      description,
      ...(target ? { target } : {}),
      ...(refundRequested ? { refundRequested: true } : {}),
      ...(items?.length ? { items } : {}),
      ...(photoUrls?.length ? { photoUrls } : {}),
    },
  });
}

/** Litiges ouverts par l'utilisateur connecté, du plus récent au plus ancien. */
export async function listMyDisputes() {
  const data = await api('/disputes/mine');
  return data?.items ?? [];
}

/** Détail d'un litige (son auteur ou un agent support peut le lire). */
export function getDispute(id) {
  return api(`/disputes/${encodeURIComponent(id)}`);
}
