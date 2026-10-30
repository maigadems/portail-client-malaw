/**
 * Outils partagés des tests d'intégration : réponses HTTP simulées et
 * navigation factice. Les mocks de modules natifs sont déclarés dans chaque
 * fichier de test (jest.mock doit y figurer pour être remonté).
 */

/** Réponse HTTP telle que la lit client.js (`ok`, `status`, `text()`). */
export function response(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => (body === undefined ? '' : JSON.stringify(body)),
  };
}

/**
 * Remplace `fetch` par un routeur : `routes` associe « MÉTHODE /chemin » à
 * une réponse ou une fonction (init) => réponse. Toute requête non prévue
 * échoue bruyamment, pour qu'un appel inattendu ne passe pas inaperçu.
 */
export function mockApi(routes) {
  global.fetch = jest.fn(async (url, init = {}) => {
    const path = url.replace(/^https?:\/\/[^/]+\/api/, '').split('?')[0];
    const key = `${init.method ?? 'GET'} ${path}`;
    const route = routes[key];
    if (!route) throw new Error(`Requête non prévue par le test : ${key}`);
    return typeof route === 'function' ? route(init) : route;
  });
  return global.fetch;
}

export function fakeNavigation() {
  return {
    navigate: jest.fn(),
    replace: jest.fn(),
    reset: jest.fn(),
    goBack: jest.fn(),
  };
}
