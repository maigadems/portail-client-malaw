jest.mock('../geo', () => ({
  hasLocationPermission: jest.fn(async () => true),
  getCurrentPosition: jest.fn(async () => ({ latitude: 14.7, longitude: -17.45 })),
}));
jest.mock('../client', () => ({
  API_URL: 'https://api.test/api',
  apiPublic: jest.fn(),
}));

const { apiPublic } = require('../client');
const { listNearbyDishes, neighborhoodOf } = require('../restaurants');

describe('listNearbyDishes', () => {
  it('fait UN seul appel et rattache chaque plat à son restaurant', async () => {
    apiPublic.mockResolvedValueOnce({
      restaurants: [{ id: 'r1', name: 'Chez Fatou', address: 'Médina, rue 11', distanceKm: 0.8 }],
      items: [
        { id: 'm1', restaurantId: 'r1', name: 'Yassa Poulet', price: 3000, category: 'Plats' },
        { id: 'm2', restaurantId: 'inconnu', name: 'Orphelin', price: 1000 },
      ],
    });

    const dishes = await listNearbyDishes({ restaurants: 12 });

    expect(apiPublic).toHaveBeenCalledTimes(1);
    expect(apiPublic.mock.calls[0][0]).toBe('/menu-items/nearby?restaurants=12&lat=14.7&lng=-17.45');
    expect(dishes).toHaveLength(1);
    expect(dishes[0]).toMatchObject({ id: 'm1', name: 'Yassa Poulet', restaurant: 'Chez Fatou' });
    expect(dishes[0].resto.distanceLabel).toBe('800 m');
  });
});

describe('neighborhoodOf', () => {
  it('lit l’adresse du restaurant, sans appel réseau', async () => {
    await expect(neighborhoodOf({ address: ' Médina, rue 11 ' })).resolves.toBe('Médina, rue 11');
    await expect(neighborhoodOf({ raw: { address: 'Yoff' } })).resolves.toBe('Yoff');
    await expect(neighborhoodOf({})).resolves.toBeNull();
  });
});
