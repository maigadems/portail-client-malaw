import { api } from './client';
import { tr } from '../i18n/tr';

/**
 * Adresses de livraison enregistrées.
 *
 * CRUD complet côté serveur : GET/POST /users/me/addresses,
 * PUT/DELETE /users/me/addresses/:id. Chaque adresse porte des coordonnées
 * précises — c'est ce que le livreur suit, pas le texte libre.
 *
 * Le `label` sert de type : « Maison » et « Bureau » sont les deux repères
 * habituels, tout autre libellé est une adresse personnalisée.
 */

// `id` est la valeur enregistrée en base (toujours en français) ; `label`,
// en getter, est l'affichage dans la langue courante.
export const ADDRESS_TYPES = [
  { id: 'Maison', get label() { return tr('Maison'); }, icon: '🏠' },
  { id: 'Bureau', get label() { return tr('Bureau'); }, icon: '🏢' },
  { id: 'École', get label() { return tr('École'); }, icon: '🎓' },
  { id: 'custom', get label() { return tr('Autre'); }, icon: '📍' },
];

/**
 * Libellé d'une adresse enregistrée, pour l'affichage : les types de base
 * et les libellés posés par l'app (« Ma position », « Livraison
 * ponctuelle ») sont traduits ; un nom choisi par le client reste tel quel.
 */
export function addressDisplayLabel(label) {
  const base = ADDRESS_TYPES.find((t) => t.id === label && t.id !== 'custom');
  if (base) return base.label;
  if (label === CURRENT_POSITION_LABEL) return tr('Ma position');
  if (label === 'Livraison ponctuelle') return tr('Livraison ponctuelle');
  return label;
}

/** Icône d'une adresse d'après son label. */
export function addressIcon(label) {
  const t = ADDRESS_TYPES.find((x) => x.id === label);
  return t ? t.icon : '📍';
}

/**
 * Un label est-il un type de base (Maison, Bureau, École) ou un nom
 * personnalisé ? L'éditeur s'en sert pour pré-sélectionner le bon type.
 */
export function addressTypeOf(label) {
  return ADDRESS_TYPES.some((t) => t.id === label && t.id !== 'custom') ? label : 'custom';
}

export async function listAddresses() {
  const data = await api('/users/me/addresses');
  const items = Array.isArray(data) ? data : (data?.items ?? []);
  return items.map((a) => ({ ...a, icon: addressIcon(a.label) }));
}

/**
 * Crée une adresse. `label` est le nom affiché (Maison, Bureau, ou libre),
 * `line` l'adresse lisible, et les coordonnées le point exact de livraison.
 */
export function createAddress({ label, line, latitude, longitude, isDefault }) {
  return api('/users/me/addresses', {
    method: 'POST',
    body: {
      label,
      line,
      city: 'Dakar',
      latitude,
      longitude,
      ...(isDefault != null ? { isDefault } : {}),
    },
  });
}

export function updateAddress(id, { label, line, latitude, longitude, isDefault }) {
  return api(`/users/me/addresses/${encodeURIComponent(id)}`, {
    method: 'PUT',
    body: {
      ...(label != null ? { label } : {}),
      ...(line != null ? { line } : {}),
      ...(latitude != null ? { latitude } : {}),
      ...(longitude != null ? { longitude } : {}),
      ...(isDefault != null ? { isDefault } : {}),
    },
  });
}

export function deleteAddress(id) {
  return api(`/users/me/addresses/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export const CURRENT_POSITION_LABEL = 'Ma position';
/** En deçà, deux relevés GPS désignent le même point de livraison. */
const SAME_PLACE_METERS = 50;

/** Distance en mètres entre deux points (haversine). */
export function distanceMeters(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Enregistre la position GPS actuelle comme adresse de livraison.
 *
 * L'ancienne logique réutilisait toute adresse déjà nommée « Ma position »,
 * quelles que soient ses coordonnées : un client qui avait commandé une fois
 * depuis chez lui puis commandait depuis son bureau envoyait le livreur…
 * chez lui. On ne réutilise donc l'adresse existante que si c'est le même
 * point ; sinon on en crée une nouvelle et on retire l'ancienne du carnet
 * (le serveur l'archive si des commandes la référencent : l'historique
 * garde la bonne adresse).
 */
export async function saveCurrentPosition({ line, latitude, longitude }) {
  const existing = (await listAddresses()).filter((a) => a.label === CURRENT_POSITION_LABEL);
  const same = existing.find(
    (a) => a.latitude != null && distanceMeters(a, { latitude, longitude }) <= SAME_PLACE_METERS,
  );
  if (same) return same;

  const created = await createAddress({ label: CURRENT_POSITION_LABEL, line, latitude, longitude });
  // Nettoyage au mieux : un échec ici ne doit pas empêcher la commande.
  await Promise.all(existing.map((a) => deleteAddress(a.id).catch(() => {})));
  return { ...created, icon: addressIcon(created.label) };
}
