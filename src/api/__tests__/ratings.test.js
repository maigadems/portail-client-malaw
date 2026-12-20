import { toRestaurantCard, toMenuItemCard, MIN_DISPLAYED_RATING } from '../restaurants';
import { notificationFamily } from '../notifications';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

const resto = (rating) => ({ id: 'r1', name: 'Chez Fatou', rating });

describe('note affichée sur la carte restaurant', () => {
  it('masque la note sans avis ou à 3 et moins', () => {
    expect(MIN_DISPLAYED_RATING).toBe(3);
    expect(toRestaurantCard(resto(0)).rating).toBeNull();
    expect(toRestaurantCard(resto(undefined)).rating).toBeNull();
    expect(toRestaurantCard(resto(2.4)).rating).toBeNull();
    expect(toRestaurantCard(resto(3)).rating).toBeNull();
  });

  it('affiche la moyenne réelle au-dessus de 3', () => {
    expect(toRestaurantCard(resto(3.04)).rating).toBe('3.0');
    expect(toRestaurantCard(resto(4.5)).rating).toBe('4.5');
  });

  it("n'invente pas de note de plat", () => {
    expect(toMenuItemCard({ id: 'm1', name: 'Thiéb', price: 1500 }).rating).toBeNull();
  });
});

describe('délai de livraison estimé', () => {
  const { estimateDeliveryMinutes, formatDeliveryEta } = require('../restaurants');

  it('ne compte que le trajet, arrondi à 5 min', () => {
    // En moto (30 km/h) : 3 km → 4,05 km de route ≈ 8 min → 10.
    expect(estimateDeliveryMinutes(3)).toBe(10);
    // 6 km → 8,1 km de route ≈ 16 min → 15.
    expect(estimateDeliveryMinutes(6)).toBe(15);
    // 10 km → 13,5 km de route ≈ 27 min → 25.
    expect(estimateDeliveryMinutes(10)).toBe(25);
    // Jamais moins de 5 min, même collé au restaurant.
    expect(estimateDeliveryMinutes(0.1)).toBe(5);
  });

  it('dépend de la distance, pas de la préparation', () => {
    expect(estimateDeliveryMinutes(8)).toBeGreaterThan(estimateDeliveryMinutes(1));
    const a = toRestaurantCard({ id: 'r1', name: 'X', prepTimeMin: 10, distanceKm: 3 });
    const b = toRestaurantCard({ id: 'r1', name: 'X', prepTimeMin: 45, distanceKm: 3 });
    expect(a.etaMin).toBe(b.etaMin);
  });

  it('affiche une fourchette sur la carte', () => {
    expect(formatDeliveryEta(10)).toBe('10–15 min');
    const card = toRestaurantCard({ id: 'r1', name: 'X', prepTimeMin: 20, distanceKm: 3 });
    expect(card.eta).toBe('10–15 min');
    // Le temps de préparation reste disponible pour la fiche, le récap et le
    // filtre de l'accueil (en minutes, 20 par défaut).
    expect(card.time).toBe('20 min');
    expect(card.prepMin).toBe(20);
    expect(toRestaurantCard({ id: 'r2', name: 'Y', prepTimeMin: 35 }).prepMin).toBe(35);
    expect(toRestaurantCard({ id: 'r3', name: 'Z' }).prepMin).toBe(20);
  });
});

describe('localisation courte du restaurant', () => {
  const { shortAddress } = require('../restaurants');

  it('garde les deux premiers segments, sans la ville', () => {
    expect(shortAddress('Rue de Kaolack, Point E, Dakar')).toBe('Rue de Kaolack, Point E');
    expect(shortAddress('Avenue Georges Pompidou, Plateau, Dakar')).toBe('Avenue Georges Pompidou, Plateau');
  });

  it('garde un segment unique ou une adresse à deux segments tels quels', () => {
    expect(shortAddress('Médina')).toBe('Médina');
    expect(shortAddress('Médina, Dakar')).toBe('Médina, Dakar');
  });

  it('renvoie null sans adresse', () => {
    expect(shortAddress(null)).toBeNull();
    expect(shortAddress('  ')).toBeNull();
  });
});

describe('ordre des plats dans la Recherche', () => {
  const { mixDishes, isPriorityDish } = require('../restaurants');
  const dish = (id, resto, cat, postiches, cuisine = 'Libanais') => ({
    id, name: id, cat, postiches, restaurant: resto, resto: { id: resto, cuisine },
  });

  it('reconnaît les plats de repas, pas les boissons ni les desserts', () => {
    expect(isPriorityDish(dish('a', 'r1', 'Plats', ['Thieb']))).toBe(true);
    expect(isPriorityDish(dish('b', 'r1', 'Fast-food', ['Burgers']))).toBe(true);
    expect(isPriorityDish(dish('c', 'r1', 'Plats', ['Sandwich']))).toBe(true);
    expect(isPriorityDish(dish('d', 'r1', 'Desserts', ['Desserts']))).toBe(false);
    // Un restaurant sénégalais ne rend pas son bissap prioritaire.
    expect(isPriorityDish(dish('e', 'r2', 'Boissons', ['Boissons'], 'Cuisine sénégalaise'))).toBe(false);
    // …mais ses autres plats le sont.
    expect(isPriorityDish(dish('f', 'r2', null, ['Poisson'], 'Cuisine sénégalaise'))).toBe(true);
  });

  it('met les plats de repas avant le reste, restaurants proches d’abord', () => {
    const list = [
      // r1 (le plus proche) : surtout des desserts.
      dish('r1-dessert-1', 'r1', 'Desserts', ['Desserts']),
      dish('r1-dessert-2', 'r1', 'Desserts', ['Desserts']),
      dish('r1-burger', 'r1', 'Fast-food', ['Burgers']),
      // r2 : thieb.
      dish('r2-thieb-1', 'r2', 'Plats', ['Thieb']),
      dish('r2-thieb-2', 'r2', 'Plats', ['Thieb']),
      dish('r2-boisson', 'r2', 'Boissons', ['Boissons']),
    ];
    const ids = mixDishes(list).map((d) => d.id);
    // Repas d'abord, un par restaurant à tour de rôle (r1 avant r2).
    expect(ids.slice(0, 3)).toEqual(['r1-burger', 'r2-thieb-1', 'r2-thieb-2']);
    // Puis le reste, mélangé entre restaurants plutôt que groupé.
    expect(ids.slice(3)).toEqual(['r1-dessert-1', 'r2-boisson', 'r1-dessert-2']);
  });

  it('alterne les catégories au sein d’un restaurant', () => {
    const list = [
      dish('t1', 'r1', 'Plats', ['Thieb']),
      dish('t2', 'r1', 'Plats', ['Thieb']),
      dish('b1', 'r1', 'Fast-food', ['Burgers']),
    ];
    expect(mixDishes(list).map((d) => d.id)).toEqual(['t1', 'b1', 't2']);
  });

  it('ne perd ni ne duplique aucun plat', () => {
    const list = Array.from({ length: 9 }, (_, i) => dish(`d${i}`, `r${i % 3}`, 'Plats', ['Thieb']));
    expect(mixDishes(list).map((d) => d.id).sort()).toEqual(list.map((d) => d.id).sort());
  });
});

describe('incontournables d’un restaurant', () => {
  const { incontournables, spreadByCategory } = require('../restaurants');
  const dish = (id, cat, postiches, popular = false) => ({ id, cat, postiches, popular });
  const keyOf = (d) => d.postiches[0];

  it('y met toujours thieb, burgers, sandwichs et fast-food', () => {
    const menu = [
      dish('t', 'Plats', ['Thieb']),
      dish('b', 'Fast-food', ['Burgers']),
      dish('s', 'Fast-food', ['Sandwich']),
      dish('f', 'Fast-food', ['Grillades']),
      dish('p', 'Plats', ['Poisson'], true), // populaire : y figure aussi
      dish('d', 'Desserts', ['Desserts']), // ni populaire ni repas : absent
      dish('x', 'Plats', ['Poisson']), // ni l'un ni l'autre : absent
    ];
    const ids = incontournables(menu).map((d) => d.id).sort();
    expect(ids).toEqual(['b', 'f', 'p', 's', 't']);
  });

  it('ne met jamais deux plats de même catégorie à la suite', () => {
    const menu = [
      dish('t1', 'Plats', ['Thieb']), dish('t2', 'Plats', ['Thieb']), dish('t3', 'Plats', ['Thieb']),
      dish('b1', 'Fast-food', ['Burgers']), dish('b2', 'Fast-food', ['Burgers']),
      dish('s1', 'Fast-food', ['Sandwich']),
    ];
    const out = incontournables(menu);
    for (let i = 1; i < out.length; i += 1) {
      expect(out[i].postiches[0]).not.toBe(out[i - 1].postiches[0]);
    }
    expect(out).toHaveLength(6);
  });

  it('range sans rien perdre quand une catégorie domine', () => {
    const items = [dish('a1', null, ['A']), dish('a2', null, ['A']), dish('a3', null, ['A']), dish('b1', null, ['B'])];
    const out = spreadByCategory(items, keyOf);
    expect(out.map((d) => d.id).sort()).toEqual(['a1', 'a2', 'a3', 'b1']);
  });
});

describe('invitation à évaluer', () => {
  it('se range avec les notifications de commande', () => {
    expect(notificationFamily('review_request')).toBe('commandes');
    expect(notificationFamily('announcement')).toBe('infos');
  });
});
