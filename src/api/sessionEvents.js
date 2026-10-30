/**
 * Petit event bus pour signaler l'expiration de session depuis la couche API
 * (client.js, qui n'a pas accès à la navigation) vers l'UI (SessionExpiredModal,
 * monté une fois à la racine de l'app), qui affiche une invite claire "Session
 * expirée, reconnectez-vous" au lieu de laisser chaque écran échouer avec un
 * message brut "Unauthorized".
 *
 * `sessionCleared` est émis à chaque effacement de session (déconnexion,
 * expiration, suppression du compte) : les contextes qui gardent un état
 * propre au compte (panier, commande suivie) s'y abonnent pour se vider.
 */
const expiredListeners = new Set();
const clearedListeners = new Set();

export function onSessionExpired(listener) {
  expiredListeners.add(listener);
  return () => expiredListeners.delete(listener);
}

export function emitSessionExpired() {
  for (const listener of expiredListeners) listener();
}

export function onSessionCleared(listener) {
  clearedListeners.add(listener);
  return () => clearedListeners.delete(listener);
}

export function emitSessionCleared() {
  for (const listener of clearedListeners) listener();
}
