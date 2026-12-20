import { orderDisplayStatus } from './tracking';
import { paidAmount } from './paidAmount';

/**
 * Outils de la page « Historique » : regroupement des commandes par mois et
 * recherche locale (restaurant, plat, numéro de commande).
 */

/** Nombre d'articles (quantités cumulées), pas de lignes. */
export function orderItemCount(order) {
  return (order?.items ?? []).reduce((n, i) => n + (i.quantity ?? 0), 0);
}

/** Une commande annulée ou expirée n'a rien coûté : elle ne compte pas dans le total du mois. */
export function countsInSpending(order) {
  const s = orderDisplayStatus(order);
  return s !== 'cancelled' && s !== 'expired';
}

/** Numéro court affiché au client : 4 derniers caractères de l'identifiant. */
export function orderShortNumber(order) {
  return (order?.id ?? '').slice(-4).toUpperCase();
}

const normalize = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

/** Recherche « Restaurant, plat, n° de commande », sans tenir compte des accents. */
export function matchesOrderSearch(order, query) {
  const q = normalize(query).replace(/^#/, '');
  if (!q) return true;
  if (normalize(order?.restaurant?.name).includes(q)) return true;
  if ((order?.items ?? []).some((i) => normalize(i.name).includes(q))) return true;
  return normalize(order?.id).includes(q);
}

/**
 * Sections mensuelles, de la plus récente à la plus ancienne. L'ordre des
 * commandes reçu du serveur (plus récentes d'abord) est conservé.
 */
export function groupOrdersByMonth(orders, locale = 'fr-FR', now = new Date()) {
  const sections = [];
  const byKey = new Map();
  for (const order of orders ?? []) {
    const d = order?.createdAt ? new Date(order.createdAt) : null;
    const key = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : 'unknown';
    let section = byKey.get(key);
    if (!section) {
      let title = '—';
      if (d) {
        const opts = d.getFullYear() === now.getFullYear()
          ? { month: 'long' }
          : { month: 'long', year: 'numeric' };
        const raw = d.toLocaleDateString(locale, opts);
        title = raw.charAt(0).toUpperCase() + raw.slice(1);
      }
      section = { key, title, data: [], count: 0, totalXof: 0 };
      byKey.set(key, section);
      sections.push(section);
    }
    section.data.push(order);
    section.count += 1;
    if (countsInSpending(order)) section.totalXof += paidAmount(order);
  }
  return sections;
}
