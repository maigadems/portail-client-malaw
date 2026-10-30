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

/** Libellés d'affichage des statuts renvoyés par le backend. */
export const DISPUTE_STATUS_LABELS = {
  get OPEN() { return tr('En attente de traitement'); },
  get ASSIGNED() { return tr('Pris en charge par un agent'); },
  get RESOLVED() { return tr('Résolu'); },
  get REJECTED() { return tr('Rejeté'); },
};

/**
 * Ouvre un litige sur une commande.
 * Le backend refuse (400) s'il existe déjà un litige OPEN/ASSIGNED de ce
 * client sur cette commande, et (403) si l'appelant n'est pas partie prenante.
 */
export function createDispute(orderId, { category, subject, description }) {
  return api(`/disputes/orders/${encodeURIComponent(orderId)}`, {
    method: 'POST',
    body: { category, subject, description },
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
