import { onSessionCleared } from '../api/sessionEvents';

/**
 * Remplace toute la pile par l'app principale.
 *
 * `navigation.replace('Main')` ne remplaçait que l'écran courant : après une
 * connexion, la pile gardait l'onboarding ou l'inscription (le retour Android
 * depuis l'accueil y ramenait), et après un paiement elle gardait le tunnel
 * au panier vidé.
 */
export function goToMain(navigation, initialTab, extraParams) {
  const params = initialTab || extraParams ? { ...(initialTab ? { initialTab } : {}), ...extraParams } : undefined;
  navigation.reset({
    index: 0,
    routes: [{ name: 'Main', params }],
  });
}

// Écrans d'avant la connexion : jamais restaurés après une reconnexion.
const AUTH_SCREENS = new Set([
  'Splash', 'Onboarding1', 'Onboarding2', 'Onboarding3',
  'Connexion', 'Inscription', 'OTP', 'MotDePasseOublie',
]);

// Pile en cours au moment où la session a expiré.
let pendingRoutes = null;

// Déconnexion, ou connexion d'un autre compte : la pile du client précédent
// ne doit pas être rouverte.
onSessionCleared(() => { pendingRoutes = null; });

/** Appelé par la modale « session expirée » avant d'envoyer vers Connexion. */
export function rememberRoutesBeforeExpiry(rootState) {
  const routes = (rootState?.routes ?? [])
    .filter((r) => !AUTH_SCREENS.has(r.name))
    .map(({ name, params }) => ({ name, params }));
  pendingRoutes = routes.length ? routes : null;
}

/**
 * Fin de connexion : le client dont la session avait expiré revient sur
 * l'écran qu'il quittait (fiche restaurant, suivi…) ; sinon, l'accueil.
 */
export function finishLogin(navigation) {
  const routes = pendingRoutes;
  pendingRoutes = null;
  if (!routes) {
    goToMain(navigation);
    return;
  }
  const full = routes[0].name === 'Main' ? routes : [{ name: 'Main' }, ...routes];
  navigation.reset({ index: full.length - 1, routes: full });
}
