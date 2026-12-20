import { apiPublic, API_URL } from './client';
import { getCurrentPosition, hasLocationPermission } from './geo';
import { tr } from '../i18n/tr';

/**
 * Restaurants & menus — endpoints publics :
 *   GET /restaurants          → { items: [...] }
 *   GET /restaurants/:id      → restaurant + menu[]
 *
 * Les imageUrl en base sont soit absolues, soit de la forme "/images/<fichier>"
 * (servies par l'API). On affiche toujours la photo du serveur : l'app
 * n'embarque plus de copies des visuels de démonstration, qui masquaient la
 * vraie photo choisie par le restaurateur.
 */

const ORIGIN = API_URL.replace(/\/api$/, '');

/** Moyenne strictement supérieure à ce seuil pour qu'une note s'affiche. */
export const MIN_DISPLAYED_RATING = 3;

export function imageSource(imageUrl) {
  if (!imageUrl) return null;
  if (/^https?:/.test(imageUrl)) return { uri: imageUrl };
  return { uri: `${ORIGIN}${imageUrl.startsWith('/') ? '' : '/'}${imageUrl}` };
}

// Catégories saisies côté restaurateur : Plats, Fast-food, Boissons,
// Desserts. Grillades et Entrées sont héritées d'anciens plats — conservées
// tant qu'ils existent en base.
const EMOJI_BY_CATEGORY = {
  Plats: '🍛',
  'Fast-food': '🍔',
  Boissons: '🧃',
  Desserts: '🍮',
  Grillades: '🐟',
  'Entrées': '🍤',
};

export function dishEmoji(item) {
  return EMOJI_BY_CATEGORY[item.category] ?? '🍽️';
}

// Estimation du délai de livraison affiché sur les cartes.
// Les livreurs roulent à MOTO : elle se faufile dans la circulation de Dakar
// et coupe par les petites rues, bien plus vite qu'une voiture. Facteur de
// détour : même valeur que le serveur (common/delivery-fee.ts) — la route est
// plus longue que la ligne droite. Vitesse moyenne d'une moto en ville : une
// hypothèse, pas une mesure.
const ROAD_DETOUR_FACTOR = 1.35;
const MOTO_AVERAGE_SPEED_KMH = 30;
const ETA_SPREAD_MIN = 5;
// Trajet supposé quand la distance est inconnue.
const DEFAULT_TRIP_MIN = 10;

/**
 * Minutes de LIVRAISON estimées : le trajet du livreur du restaurant jusqu'au
 * client, une fois la commande prise en charge. La préparation n'en fait pas
 * partie. D'après la distance (le serveur la calcule depuis la position du
 * client, ou le centre de Dakar à défaut). Arrondi à 5 min : une précision à
 * la minute serait fausse.
 */
export function estimateDeliveryMinutes(distanceKm) {
  const trip = distanceKm == null
    ? DEFAULT_TRIP_MIN
    : ((distanceKm * ROAD_DETOUR_FACTOR) / MOTO_AVERAGE_SPEED_KMH) * 60;
  return Math.max(5, Math.round(trip / 5) * 5);
}

/**
 * Localisation courte d'un restaurant pour sa carte : les deux premiers
 * segments de l'adresse (« Rue de Kaolack, Point E »), sans la ville qui
 * termine presque toujours l'adresse. Null si aucune adresse n'est connue.
 */
export function shortAddress(address) {
  const parts = String(address ?? '').split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return null;
  // « …, Dakar » : la ville n'apprend rien à un client de Dakar.
  const withoutCity = parts.length > 2 && /^dakar$/i.test(parts[parts.length - 1]) ? parts.slice(0, -1) : parts;
  return withoutCity.slice(0, 2).join(', ');
}

/** 10 → « 10–15 min » : une fourchette, pas une promesse. */
export function formatDeliveryEta(minutes) {
  return `${minutes}–${minutes + ETA_SPREAD_MIN} min`;
}

/** Restaurant API → forme attendue par les cartes Accueil / Recherche. */
export function toRestaurantCard(r) {
  const etaMin = estimateDeliveryMinutes(r.distanceKm ?? null);
  return {
    id: r.id,
    name: r.name,
    cuisine: r.cuisine ?? '',
    // Moyenne des avis clients, recalculée par le serveur (0 = aucun avis).
    // Elle n'est montrée qu'au-dessus de MIN_DISPLAYED_RATING : un restaurant
    // sans avis, ou moyennement noté, n'affiche aucune note.
    rating: Number(r.rating) > MIN_DISPLAYED_RATING ? Number(r.rating).toFixed(1) : null,
    // Temps de PRÉPARATION déclaré par le restaurateur (fiche, panier, récap).
    prepMin: r.prepTimeMin ?? 20,
    time: `${r.prepTimeMin ?? 20} min`,
    // Délai de LIVRAISON estimé (trajet seul, après prise en charge) : badge des cartes.
    etaMin,
    eta: formatDeliveryEta(etaMin),
    image: imageSource(r.imageUrl),
    deliveryFee: r.deliveryFee ?? 0,
    postiches: r.postiches ?? [],
    description: r.description ?? '',
    // Distance calculée par le serveur depuis la position transmise. Null
    // quand la position est inconnue (permission refusée) : l'UI masque
    // alors l'information au lieu d'afficher une distance depuis un point
    // de repli qui ne veut rien dire.
    distanceKm: r.distanceKm ?? null,
    distanceLabel: formatDistance(r.distanceKm),
    latitude: r.latitude ?? null,
    longitude: r.longitude ?? null,
    address: r.address ?? null,
    // État d'ouverture, lu directement sur la liste : le client doit voir
    // qu'un restaurant est fermé AVANT d'ouvrir sa fiche. `isOpen` est déjà
    // recalculé côté serveur à partir des horaires et de la fermeture
    // manuelle — on ne refait aucun calcul ici.
    isOpen: r.isOpen !== false,
    raw: r,
  };
}

/** 0.4 → « 400 m » ; 2.35 → « 2,4 km ». Null si la distance est inconnue. */
export function formatDistance(km) {
  if (km == null) return null;
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1).replace('.', ',')} km`;
}

/**
 * Localisation lisible du restaurant.
 *
 * C'est l'adresse saisie par le restaurateur (`Restaurant.address`), déjà
 * présente dans la liste. Elle était auparavant recalculée par géocodage
 * inverse, une requête par restaurant à chaque affichage : coûteux en
 * données mobiles et en quota Mapbox, pour un résultat souvent moins précis.
 * Reste asynchrone pour ne pas changer les écrans appelants.
 */
export async function neighborhoodOf(restaurant) {
  const address = restaurant?.address ?? restaurant?.raw?.address ?? null;
  return address?.trim() || null;
}

/** MenuItem API → forme attendue par DetailRestaurant / DetailPlat. */
export function toMenuItemCard(m) {
  return {
    id: m.id,
    cat: m.category ?? 'Plats',
    // Catégories du plat (plusieurs possibles) — filtre de la Recherche.
    postiches: m.postiches ?? [],
    name: m.name,
    desc: m.description ?? '',
    price: m.price,
    time: `${m.prepTimeMin ?? 20} min`,
    // Pas de note inventée : null tant que le serveur n'en fournit pas.
    rating: m.rating ?? null,
    emoji: dishEmoji(m),
    image: imageSource(m.imageUrl),
    popular: !!m.isPopular,
  };
}

// ---------- Ordre des plats dans la Recherche ----------

// Catégories « de repas » mises en avant en premier : thieb, burgers,
// sandwichs, fast-food, plats, cuisine sénégalaise.
const PRIORITY_POSTICHES = ['Thieb', 'Burgers', 'Sandwich'];
const PRIORITY_CATEGORIES = ['Plats', 'Fast-food'];
const LIGHT_POSTICHES = ['Desserts', 'Boissons'];
const LIGHT_CATEGORIES = ['Desserts', 'Boissons'];

/** Boisson ou dessert : jamais mis en avant, même chez un restaurant sénégalais. */
function isDrinkOrDessert(dish) {
  if (LIGHT_CATEGORIES.includes(dish.cat)) return true;
  const tags = dish.postiches ?? [];
  return tags.length > 0 && tags.every((p) => LIGHT_POSTICHES.includes(p));
}

/** Plat « de repas » : à montrer avant les autres. */
export function isPriorityDish(dish) {
  if (isDrinkOrDessert(dish)) return false;
  return (
    (dish.postiches ?? []).some((p) => PRIORITY_POSTICHES.includes(p))
    || PRIORITY_CATEGORIES.includes(dish.cat)
    || /s[ée]n[ée]gal/i.test(dish.resto?.cuisine ?? '')
  );
}

/** Une carte de chaque groupe à tour de rôle : [a1,a2],[b1] → a1,b1,a2. */
function interleave(groups) {
  const out = [];
  for (let i = 0; groups.some((g) => i < g.length); i += 1) {
    for (const g of groups) if (i < g.length) out.push(g[i]);
  }
  return out;
}

/** Regroupe en conservant l'ordre d'apparition des clés. */
function groupBy(items, keyOf) {
  const map = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return [...map.values()];
}

/**
 * Mélange des plats d'une liste : un plat de chaque restaurant à tour de rôle
 * (le plus proche d'abord), et, dans un restaurant, les catégories alternent
 * — pour ne pas enchaîner dix desserts d'un même établissement.
 */
function mixOne(dishes) {
  const perRestaurant = groupBy(dishes, (d) => d.resto?.id ?? d.restaurant)
    .map((list) => interleave(groupBy(list, (d) => d.postiches?.[0] ?? d.cat ?? '')));
  return interleave(perRestaurant);
}

/**
 * Ordre des plats de la Recherche : d'abord les plats de repas (thieb,
 * burgers, sandwichs, fast-food, plats, cuisine sénégalaise), mélangés entre
 * les restaurants les plus proches en premier ; ensuite tout le reste,
 * mélangé de la même façon. Déterministe : la liste ne saute pas d'un rendu
 * à l'autre. `dishes` arrive déjà trié par proximité du restaurant.
 */
export function mixDishes(dishes) {
  return [...mixOne(dishes.filter(isPriorityDish)), ...mixOne(dishes.filter((d) => !isPriorityDish(d)))];
}

// ---------- « Incontournables » d'un restaurant ----------

/** Catégorie d'un plat pour décider de qui se suit : thieb, burgers, sandwich, fast-food… */
function incontournableKey(dish) {
  const tags = dish.postiches ?? [];
  for (const p of PRIORITY_POSTICHES) if (tags.includes(p)) return p;
  if (dish.cat === 'Fast-food') return 'Fast-food';
  return tags[0] ?? dish.cat ?? '';
}

/** Un thieb, un burger, un sandwich ou un fast-food : toujours « incontournable ». */
function isMealStaple(dish) {
  if (isDrinkOrDessert(dish)) return false;
  return (dish.postiches ?? []).some((p) => PRIORITY_POSTICHES.includes(p)) || dish.cat === 'Fast-food';
}

/**
 * Range les éléments pour que deux éléments de même catégorie ne se suivent
 * pas : on pioche toujours dans la catégorie la plus fournie qui diffère de la
 * précédente. Quand une catégorie domine tellement que c'est impossible, ses
 * éléments restants se retrouvent à la fin plutôt que d'être perdus.
 */
export function spreadByCategory(items, keyOf) {
  const buckets = groupBy(items, keyOf).map((list) => ({ key: keyOf(list[0]), list: [...list] }));
  const out = [];
  let last = null;
  while (buckets.some((b) => b.list.length > 0)) {
    const open = buckets.filter((b) => b.list.length > 0);
    const candidates = open.filter((b) => b.key !== last);
    const pool = candidates.length > 0 ? candidates : open;
    const pick = pool.reduce((best, b) => (b.list.length > best.list.length ? b : best), pool[0]);
    out.push(pick.list.shift());
    last = pick.key;
  }
  return out;
}

/**
 * Plats mis en avant sur la fiche d'un restaurant : les thieb, burgers,
 * sandwichs et fast-food y figurent TOUJOURS, avec les plats que le
 * restaurateur a marqués populaires. Jamais deux de la même catégorie à la
 * suite.
 */
export function incontournables(menuItems) {
  const picked = menuItems.filter((d) => d.popular || isMealStaple(d));
  return spreadByCategory(picked, incontournableKey);
}

export async function listRestaurants(params = {}) {
  const qs = new URLSearchParams(params).toString();
  const data = await apiPublic(`/restaurants${qs ? `?${qs}` : ''}`);
  return data?.items ?? [];
}

/**
 * Restaurants triés par proximité réelle du client.
 *
 * Le serveur calcule `distanceKm` et trie par distance dès qu'on lui passe
 * `lat`/`lng`. Sans position — permission refusée, GPS coupé — il retombe
 * sur le centre de Dakar : la liste reste correcte, simplement pas
 * personnalisée. On ne demande jamais la permission ici : c'est fait à
 * l'onboarding, et forcer une invite depuis un écran de liste serait
 * intrusif.
 */
export async function listRestaurantsNearby(params = {}) {
  let position = null;
  try {
    if (await hasLocationPermission()) position = await getCurrentPosition();
  } catch {
    position = null;
  }

  const items = await listRestaurants({
    ...params,
    ...(position ? { lat: position.latitude, lng: position.longitude } : {}),
  });

  return { items, position };
}

/**
 * Plats disponibles des restaurants les plus proches, en un seul appel :
 *   GET /menu-items/nearby → { restaurants: [...], items: [menuItem…] }
 * Remplace la liste + une fiche complète par restaurant (13 requêtes).
 * Chaque plat est rendu avec la carte de son restaurant.
 */
export async function listNearbyDishes(params = {}) {
  let position = null;
  try {
    if (await hasLocationPermission()) position = await getCurrentPosition();
  } catch {
    position = null;
  }
  const qs = new URLSearchParams({
    ...params,
    ...(position ? { lat: position.latitude, lng: position.longitude } : {}),
  }).toString();
  const data = await apiPublic(`/menu-items/nearby${qs ? `?${qs}` : ''}`);

  const restaurants = new Map((data?.restaurants ?? []).map((r) => [r.id, toRestaurantCard(r)]));
  return (data?.items ?? [])
    .filter((m) => restaurants.has(m.restaurantId))
    .map((m) => {
      const resto = restaurants.get(m.restaurantId);
      return { ...toMenuItemCard(m), restaurant: resto.name, resto };
    });
}

/**
 * Fiche d'un restaurant. Avec la position du client, le serveur estime les
 * frais d'après la distance restaurant → client ; sans elle, il annonce le
 * forfait de base.
 */
export async function getRestaurant(id) {
  let position = null;
  try {
    if (await hasLocationPermission()) position = await getCurrentPosition();
  } catch {
    position = null;
  }
  const qs = position
    ? `?${new URLSearchParams({ lat: String(position.latitude), lng: String(position.longitude) })}`
    : '';
  return apiPublic(`/restaurants/${encodeURIComponent(id)}${qs}`);
}

/**
 * Grille horaire d'un restaurant.
 * → { items: [{ dayOfWeek, opensAt, closesAt }], isOpen, manualClosed, withinHours }
 * Les heures sont en minutes depuis minuit, heure de Dakar (UTC+0).
 */
/**
 * Plats les plus commandés du restaurant (30 derniers jours, commandes
 * livrées), au format des cartes de plat, avec `orderedQuantity`.
 */
export async function getTopDishes(id) {
  const data = await apiPublic(`/restaurants/${encodeURIComponent(id)}/top-dishes`);
  return (data?.items ?? []).map((m) => ({
    ...toMenuItemCard(m),
    orderedQuantity: m.orderedQuantity ?? 0,
  }));
}

export function getRestaurantHours(id) {
  return apiPublic(`/restaurants/${encodeURIComponent(id)}/hours`);
}

// Fonction et non constante : les jours suivent la langue courante.
const dayLabels = () => [tr('Dimanche'), tr('Lundi'), tr('Mardi'), tr('Mercredi'), tr('Jeudi'), tr('Vendredi'), tr('Samedi')];

/** 1380 → "23h00", 630 → "10h30" */
export function formatMinutes(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

/**
 * Phrase d'état affichée sur la fiche : « Ouvert · Ferme à 23h », « Fermé ·
 * Ouvre à 10h », ou « Fermé aujourd'hui ». Dakar étant à UTC+0 toute l'année,
 * on lit les composantes UTC — comme le backend.
 */
export function describeOpening(hours, now = new Date()) {
  if (!hours) return null;
  if (hours.manualClosed) return { open: false, text: tr('Fermé actuellement') };

  const slots = hours.items ?? [];
  if (slots.length === 0) {
    // Aucun horaire déclaré : on s'en tient au drapeau isOpen du restaurant.
    return { open: !!hours.isOpen, text: hours.isOpen ? tr('Ouvert') : tr('Fermé') };
  }

  const day = now.getUTCDay();
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes();
  const today = slots.filter((s) => s.dayOfWeek === day).sort((a, b) => a.opensAt - b.opensAt);

  const current = today.find((s) => minutes >= s.opensAt && minutes < s.closesAt);
  if (current) return { open: true, text: tr('Ouvert · Ferme à {time}', { time: formatMinutes(current.closesAt) }) };

  const next = today.find((s) => s.opensAt > minutes);
  if (next) return { open: false, text: tr('Fermé · Ouvre à {time}', { time: formatMinutes(next.opensAt) }) };

  // Rien d'autre aujourd'hui : on cherche le prochain jour ouvré.
  for (let i = 1; i <= 7; i++) {
    const d = (day + i) % 7;
    const first = slots
      .filter((s) => s.dayOfWeek === d)
      .sort((a, b) => a.opensAt - b.opensAt)[0];
    if (first) {
      const time = formatMinutes(first.opensAt);
      return {
        open: false,
        text: i === 1
          ? tr('Fermé · Ouvre demain à {time}', { time })
          : tr('Fermé · Ouvre {day} à {time}', { day: dayLabels()[d], time }),
      };
    }
  }
  return { open: false, text: tr('Fermé') };
}

/** Grille lisible pour un affichage semaine (une ligne par jour). */
export function weeklyHours(hours) {
  const slots = hours?.items ?? [];
  return dayLabels().map((label, dayOfWeek) => {
    const day = slots
      .filter((s) => s.dayOfWeek === dayOfWeek)
      .sort((a, b) => a.opensAt - b.opensAt)
      .map((s) => `${formatMinutes(s.opensAt)} – ${formatMinutes(s.closesAt)}`);
    return { dayOfWeek, label, ranges: day, closed: day.length === 0 };
  });
}
