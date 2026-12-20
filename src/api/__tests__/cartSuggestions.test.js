import { pickSides } from '../cartSuggestions';

describe('Pour accompagner', () => {
  const menu = [
    { id: 'thieb', name: 'Thiéboudienne', cat: 'Plats', price: 3500 },
    { id: 'bissap', name: 'Bissap', cat: 'Boissons', price: 1000 },
    { id: 'pastels', name: 'Pastels', cat: 'Entrées', price: 1500 },
    { id: 'yassa', name: 'Yassa', cat: 'Plats', price: 3000 },
    { id: 'thiakry', name: 'Thiakry', cat: 'Desserts', price: 1000, available: false },
  ];

  it('écarte le panier et l’indisponible, met boissons et entrées en premier', () => {
    const ids = pickSides(menu, [{ id: 'thieb', qty: 1 }]).map((d) => d.id);
    expect(ids).toEqual(['bissap', 'pastels', 'yassa']);
  });

  it('respecte la limite', () => {
    expect(pickSides(menu, [], 2)).toHaveLength(2);
  });
});
