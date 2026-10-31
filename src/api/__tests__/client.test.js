/**
 * Couche réseau : délai maximal, nouvelles tentatives, rafraîchissement du
 * jeton, stockage sécurisé, messages d'erreur. `fetch` est simulé ; aucun
 * serveur n'est contacté.
 */
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

const mockSecure = new Map();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (k) => (mockSecure.has(k) ? mockSecure.get(k) : null)),
  setItemAsync: jest.fn(async (k, v) => { mockSecure.set(k, v); }),
  deleteItemAsync: jest.fn(async (k) => { mockSecure.delete(k); }),
}));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const client = require('../client');
const { onSessionExpired, onSessionCleared } = require('../sessionEvents');
const { setErrorLanguage } = require('../errors');

/** Réponse HTTP simulée. */
function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  };
}

/** Échec réseau tel que le produit fetch (aucune réponse). */
const networkFailure = () => Promise.reject(new TypeError('Network request failed'));

beforeEach(async () => {
  global.fetch = jest.fn();
  mockSecure.clear();
  await AsyncStorage.clear();
  client.__resetTokenCacheForTests();
  setErrorLanguage('fr');
});

async function loggedIn(token = 'access-1', refreshToken = 'refresh-1') {
  await client.saveSession({ token, refreshToken, user: { id: 'u1' } });
}

describe('requêtes', () => {
  it('joint le jeton et renvoie le corps JSON', async () => {
    await loggedIn();
    fetch.mockResolvedValueOnce(response(200, { ok: true }));

    await expect(client.api('/orders')).resolves.toEqual({ ok: true });
    expect(fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer access-1');
  });

  it('abandonne une requête qui dépasse le délai, avec un message clair', async () => {
    fetch.mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')));
    }));

    const err = await client.apiPublic('/restaurants', { timeoutMs: 30, retry: false }).catch((e) => e);
    expect(err).toBeInstanceOf(client.ApiError);
    expect(err.kind).toBe('timeout');
    expect(err.isNetworkError).toBe(true);
    expect(err.message).toMatch(/trop de temps/);
  });

  it('rejoue un GET après une coupure réseau', async () => {
    fetch
      .mockImplementationOnce(networkFailure)
      .mockResolvedValueOnce(response(200, { items: [] }));

    await expect(client.apiPublic('/restaurants')).resolves.toEqual({ items: [] });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('ne rejoue JAMAIS une écriture (risque de double commande)', async () => {
    fetch.mockImplementation(networkFailure);

    const err = await client.apiPublic('/orders', { method: 'POST', body: {} }).catch((e) => e);
    expect(err.kind).toBe('network');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('traduit l’erreur par son code et garde le message serveur à part', async () => {
    fetch.mockResolvedValueOnce(
      response(400, { statusCode: 400, code: 'COUPON_EXPIRED', message: 'Coupon expired' }),
    );

    const err = await client.apiPublic('/coupons/validate', { method: 'POST' }).catch((e) => e);
    expect(err.status).toBe(400);
    expect(err.code).toBe('COUPON_EXPIRED');
    expect(err.message).toBe('Ce code promo a expiré.');
    expect(err.serverMessage).toBe('Coupon expired');
  });

  it('conserve les champs supplémentaires du corps (resourceId du rejeu)', async () => {
    fetch.mockResolvedValueOnce(
      response(409, { code: 'IDEMPOTENT_REPLAY', message: 'Idempotent replay', resourceId: 'ord_1' }),
    );

    const err = await client.apiPublic('/orders', { method: 'POST' }).catch((e) => e);
    expect(err.body.resourceId).toBe('ord_1');
  });
});

describe('rafraîchissement du jeton', () => {
  it('rafraîchit une seule fois puis rejoue la requête', async () => {
    await loggedIn();
    fetch
      .mockResolvedValueOnce(response(401, { code: 'UNAUTHORIZED', message: 'Unauthorized' }))
      .mockResolvedValueOnce(response(200, { token: 'access-2', refreshToken: 'refresh-2' }))
      .mockResolvedValueOnce(response(200, { id: 'o1' }));

    await expect(client.api('/orders/o1')).resolves.toEqual({ id: 'o1' });
    expect(fetch.mock.calls[1][0]).toMatch(/\/auth\/refresh$/);
    expect(fetch.mock.calls[2][1].headers.Authorization).toBe('Bearer access-2');
    expect(mockSecure.get('malaw.token')).toBe('access-2');
  });

  it('partage un seul refresh entre des 401 simultanés', async () => {
    await loggedIn();
    fetch.mockImplementation(async (url, init) => {
      if (url.endsWith('/auth/refresh')) return response(200, { token: 'access-2', refreshToken: 'refresh-2' });
      return init.headers.Authorization === 'Bearer access-2'
        ? response(200, { ok: url })
        : response(401, { code: 'UNAUTHORIZED' });
    });

    await Promise.all([client.api('/a'), client.api('/b'), client.api('/c')]);
    const refreshCalls = fetch.mock.calls.filter(([url]) => url.endsWith('/auth/refresh'));
    expect(refreshCalls).toHaveLength(1);
  });

  it('garde la session quand le refresh échoue faute de réseau', async () => {
    await loggedIn();
    const expired = jest.fn();
    const unsubscribe = onSessionExpired(expired);
    fetch.mockImplementation(async (url) => {
      if (url.endsWith('/auth/refresh')) throw new TypeError('Network request failed');
      return response(401, { code: 'UNAUTHORIZED' });
    });

    const err = await client.api('/orders', { method: 'POST' }).catch((e) => e);
    unsubscribe();

    expect(err.kind).toBe('network');
    expect(expired).not.toHaveBeenCalled();
    expect(mockSecure.get('malaw.refreshToken')).toBe('refresh-1');
  });

  it('ferme la session quand le serveur refuse le jeton de rafraîchissement', async () => {
    await loggedIn();
    const expired = jest.fn();
    const cleared = jest.fn();
    const offExpired = onSessionExpired(expired);
    const offCleared = onSessionCleared(cleared);
    await AsyncStorage.setItem('@malaw/cart', '{"items":[1]}');
    fetch.mockImplementation(async (url) =>
      url.endsWith('/auth/refresh')
        ? response(401, { code: 'REFRESH_TOKEN_INVALID' })
        : response(401, { code: 'UNAUTHORIZED' }),
    );

    const err = await client.api('/orders').catch((e) => e);
    offExpired();
    offCleared();

    expect(err.kind).toBe('session');
    expect(expired).toHaveBeenCalledTimes(1);
    expect(mockSecure.has('malaw.token')).toBe(false);
    // Expiration ≠ déconnexion : le client qui se reconnecte retrouve son
    // panier (il le perdait en plein tunnel de commande).
    expect(cleared).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('@malaw/cart')).toBe('{"items":[1]}');
  });

  it('vide le panier du compte précédent quand un autre compte se connecte', async () => {
    await client.saveSession({ token: 'a', refreshToken: 'r', user: { id: 'u1' } });
    await AsyncStorage.setItem('@malaw/cart', '{"items":[1]}');
    const cleared = jest.fn();
    const off = onSessionCleared(cleared);

    // Même compte qui se reconnecte : panier intact.
    await client.saveSession({ token: 'b', refreshToken: 'r2', user: { id: 'u1' } });
    expect(cleared).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem('@malaw/cart')).not.toBeNull();

    // Autre compte : le panier du précédent disparaît.
    await client.saveSession({ token: 'c', refreshToken: 'r3', user: { id: 'u2' } });
    off();
    expect(cleared).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem('@malaw/cart')).toBeNull();
  });

  it('ne rafraîchit pas sur un 401 métier (PIN incorrect)', async () => {
    await loggedIn();
    fetch.mockResolvedValueOnce(response(401, { code: 'PIN_INCORRECT', message: 'Code PIN incorrect.' }));

    const err = await client.api('/users/me/pin', { method: 'PATCH' }).catch((e) => e);
    expect(err.code).toBe('PIN_INCORRECT');
    expect(err.message).toBe('Code PIN incorrect.');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('stockage de la session', () => {
  it('range les jetons dans le stockage sécurisé, pas dans AsyncStorage', async () => {
    await loggedIn('a', 'r');
    expect(mockSecure.get('malaw.token')).toBe('a');
    expect(mockSecure.get('malaw.refreshToken')).toBe('r');
    expect(await AsyncStorage.getItem('@malaw/token')).toBeNull();
  });

  it('migre une session ouverte par une version antérieure', async () => {
    await AsyncStorage.setItem('@malaw/token', 'old-access');
    await AsyncStorage.setItem('@malaw/refreshToken', 'old-refresh');

    expect(await client.getToken()).toBe('old-access');
    expect(await client.getRefreshToken()).toBe('old-refresh');
    expect(mockSecure.get('malaw.token')).toBe('old-access');
    expect(await AsyncStorage.getItem('@malaw/token')).toBeNull();
  });
});
