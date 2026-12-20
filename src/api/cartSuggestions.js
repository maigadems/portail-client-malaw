/**
 * « Pour accompagner » : plats du même restaurant à proposer sous le panier.
 *
 * Les accompagnements, boissons et desserts passent devant ; les plats déjà
 * dans le panier et ceux indisponibles sont écartés.
 */
const SIDE_HINTS = ['accompagnement', 'boisson', 'dessert', 'entrée', 'entree', 'snack', 'extra'];

function isSide(dish) {
  const text = [dish.cat, ...(dish.postiches ?? [])].join(' ').toLowerCase();
  return SIDE_HINTS.some((h) => text.includes(h));
}

/**
 * @param {Array} menu plats au format `toMenuItemCard`, avec `available` facultatif
 * @param {Array} cartItems articles du panier
 * @param {number} limit nombre maximal de suggestions
 */
export function pickSides(menu, cartItems, limit = 8) {
  const inCart = new Set((cartItems ?? []).map((i) => i.id));
  const candidates = (menu ?? []).filter((d) => d?.id && !inCart.has(d.id) && d.available !== false);
  const sides = candidates.filter(isSide);
  const others = candidates
    .filter((d) => !isSide(d))
    .sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
  return [...sides, ...others].slice(0, limit);
}
