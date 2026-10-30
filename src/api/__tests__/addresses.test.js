jest.mock('../client', () => ({ api: jest.fn() }));

const { api } = require('../client');
const { saveCurrentPosition, distanceMeters } = require('../addresses');

const home = { id: 'a-home', label: 'Ma position', line: 'Sicap', latitude: 14.7167, longitude: -17.4677 };

/** Routeur minimal pour les appels de addresses.js. */
function route(saved, created = { id: 'a-new', label: 'Ma position' }) {
  api.mockImplementation(async (path, { method = 'GET' } = {}) => {
    if (method === 'GET') return saved;
    if (method === 'POST') return created;
    if (method === 'DELETE') return undefined;
    throw new Error(`${method} ${path}`);
  });
}

beforeEach(() => api.mockReset());

describe('saveCurrentPosition', () => {
  it('réutilise « Ma position » quand le client est au même endroit', async () => {
    route([home]);
    const res = await saveCurrentPosition({ line: 'Sicap', latitude: 14.7169, longitude: -17.4677 });
    expect(res.id).toBe('a-home');
    expect(api).toHaveBeenCalledTimes(1); // lecture seule
  });

  it('crée une nouvelle adresse au point actuel quand le client a bougé', async () => {
    route([home]);
    // Plateau, à ~5 km : surtout pas l'ancien point.
    const res = await saveCurrentPosition({ line: 'Plateau', latitude: 14.6708, longitude: -17.4381 });

    expect(res.id).toBe('a-new');
    const post = api.mock.calls.find(([, o]) => o?.method === 'POST');
    expect(post[1].body).toMatchObject({ label: 'Ma position', latitude: 14.6708, longitude: -17.4381 });
    // L'ancienne « Ma position » quitte le carnet (archivée côté serveur).
    expect(api).toHaveBeenCalledWith('/users/me/addresses/a-home', { method: 'DELETE' });
  });
});

describe('distanceMeters', () => {
  it('mesure correctement une courte distance', () => {
    const d = distanceMeters({ latitude: 14.7167, longitude: -17.4677 }, { latitude: 14.7176, longitude: -17.4677 });
    expect(d).toBeGreaterThan(95);
    expect(d).toBeLessThan(105);
  });
});
