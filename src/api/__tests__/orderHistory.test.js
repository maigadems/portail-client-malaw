import { groupOrdersByMonth, matchesOrderSearch, orderItemCount } from '../orderHistory';

const order = (id, createdAt, overrides = {}) => ({
  id,
  createdAt,
  status: 'DELIVERED',
  total: 1000,
  restaurant: { name: 'Chez Fatou' },
  items: [{ name: 'Thiéboudienne', quantity: 2 }],
  ...overrides,
});

describe('historique des commandes', () => {
  const now = new Date('2026-11-08T12:00:00');

  it('groupe par mois, du plus récent au plus ancien, sans compter les annulées dans le total', () => {
    const sections = groupOrdersByMonth([
      order('a', '2026-11-03T12:00:00', { total: 6500 }),
      order('b', '2026-11-01T12:00:00', { total: 4000, status: 'CANCELLED' }),
      order('c', '2026-10-31T12:00:00', { total: 12000 }),
      order('d', '2025-12-10T12:00:00', { total: 3000 }),
    ], 'fr-FR', now);
    expect(sections.map((s) => s.title)).toEqual(['Novembre', 'Octobre', 'Décembre 2025']);
    expect(sections[0]).toMatchObject({ count: 2, totalXof: 6500 });
    expect(sections[1]).toMatchObject({ count: 1, totalXof: 12000 });
  });

  it('cherche par restaurant, plat (sans accents) ou numéro', () => {
    const o = order('cmabc1234', '2026-11-03T12:00:00');
    expect(matchesOrderSearch(o, 'fatou')).toBe(true);
    expect(matchesOrderSearch(o, 'thieboudienne')).toBe(true);
    expect(matchesOrderSearch(o, '#1234')).toBe(true);
    expect(matchesOrderSearch(o, 'yassa')).toBe(false);
    expect(matchesOrderSearch(o, '  ')).toBe(true);
  });

  it('compte les articles, pas les lignes', () => {
    expect(orderItemCount({ items: [{ quantity: 2 }, { quantity: 1 }] })).toBe(3);
  });
});
