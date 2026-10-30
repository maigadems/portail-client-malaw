/**
 * Moyens de paiement proposés dans l'app, alignés sur l'enum PaymentMethod
 * du backend (WAVE / ORANGE_MONEY / ORANGE_MAXIT / CARD / CASH).
 * Free Money a été retiré : le PSP (UnitechPay) ne le supporte pas.
 *
 * Toute commande est payée en ligne avant d'être transmise au restaurant :
 * les espèces ne sont plus proposées, et le serveur les refuse
 * (PAYMENT_METHOD_NOT_ALLOWED). Tant que l'API du prestataire n'est pas
 * branchée, le paiement est simulé (écran Paiement).
 *
 * `online: true` signifie que le backend initie une transaction chez le
 * prestataire et renvoie un `paymentUrl` : l'app DOIT alors passer par
 * l'écran Paiement, sinon la commande reste impayée.
 */
import { tr } from '../i18n/tr';
export const PAYMENT_METHODS = [
  {
    id: 'wave',
    api: 'WAVE',
    label: 'Wave',
    desc: 'Mobile Money',
    logo: require('../../assets/images/logo circulaire wave.png'),
    get badge() { return tr('Recommandé'); },
    online: true,
  },
  {
    id: 'orange',
    api: 'ORANGE_MONEY',
    label: 'Orange Money',
    desc: 'Mobile Money',
    logo: require('../../assets/images/logo circulaire OM.png'),
    badge: null,
    online: true,
  },
];

/**
 * Libellé d'un moyen de paiement, y compris CASH : des commandes en espèces
 * passées avant sa suppression figurent encore dans l'historique.
 */
const LEGACY_LABELS = { get CASH() { return tr('Espèces'); } };

export function paymentLabelFor(apiValue) {
  return PAYMENT_METHODS.find((m) => m.api === apiValue)?.label ?? LEGACY_LABELS[apiValue] ?? apiValue ?? '—';
}

export function paymentById(id) {
  return PAYMENT_METHODS.find((m) => m.id === id) ?? PAYMENT_METHODS[0];
}

/**
 * Un moyen en ligne impose le passage par la page du prestataire. On
 * interroge la table plutôt que le seul identifiant : le panier peut porter
 * un choix enregistré par une version antérieure de l'app. CASH (anciennes
 * commandes) n'est pas un moyen en ligne.
 */
export function isOnlinePayment(apiOrId) {
  if (apiOrId === 'CASH' || apiOrId === 'cash') return false;
  const m = PAYMENT_METHODS.find((x) => x.api === apiOrId || x.id === apiOrId);
  return m ? m.online : true;
}
