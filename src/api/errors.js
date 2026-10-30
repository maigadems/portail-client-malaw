import { translations } from '../constants/translations';

/**
 * Message à montrer au client pour une erreur d'API.
 *
 * Le serveur renvoie `{ statusCode, code, message, ... }`. Son `message` est
 * fait pour les développeurs : souvent en anglais (« Coupon expired »),
 * parfois technique. On ne l'affiche donc jamais tel quel : on traduit le
 * `code` (identifiant stable, voir api backend/src/common/errors.ts), à
 * défaut le statut HTTP, à défaut un message générique.
 *
 * La langue suit celle de l'app : LanguageProvider appelle
 * `setErrorLanguage` à chaque changement. Ce module vit hors de React parce
 * que les erreurs naissent dans la couche réseau, pas dans un écran.
 */

let currentLang = 'fr';

export function setErrorLanguage(lang) {
  if (translations[lang]) currentLang = lang;
}

/**
 * Codes dont le message serveur, rédigé en français à l'intention du client,
 * dit plus que notre traduction (ex. « Vous avez une commande en cours… »).
 * On le reprend alors tel quel quand l'app est en français.
 */
const SERVER_WORDED_CODES = new Set(['ACCOUNT_DELETE_BLOCKED']);

/**
 * @param {{ status?: number, code?: string, kind?: 'network'|'timeout'|'session', body?: any }} error
 * @returns {string}
 */
export function messageFor({ status, code, kind, body } = {}) {
  const t = translations[currentLang]?.errors ?? translations.fr.errors;

  if (kind === 'network') return t.network;
  if (kind === 'timeout') return t.timeout;
  if (kind === 'session') return t.sessionExpired;

  if (code && SERVER_WORDED_CODES.has(code) && currentLang === 'fr' && typeof body?.message === 'string') {
    return body.message;
  }

  const byCode = code ? t.codes[code] : null;
  if (byCode) {
    return byCode.replace('{min}', formatAmount(body?.minOrder));
  }

  if (status >= 500) return t.status[500];
  return t.status[status] ?? t.generic;
}

function formatAmount(value) {
  if (typeof value !== 'number') return '—';
  // Espace insécable fine comme séparateur de milliers : « 2 500 ». Fait à
  // la main plutôt que par Intl, dont le support varie selon le moteur JS.
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}
