import { useSyncExternalStore } from 'react';

/**
 * Pont entre la barre de navigation du bas et l'écran principal (les quatre
 * onglets).
 *
 * La barre est montée UNE seule fois, à la racine de l'app, pour rester à
 * l'écran quand on passe d'une page à l'autre (onglet → restaurant → plat…) :
 * une barre propre à chaque page disparaissait avec elle pendant la
 * transition, puis réapparaissait. L'écran des onglets garde pourtant l'onglet
 * actif ; ce petit magasin le publie pour que la barre le mette en évidence,
 * et lui transmet les demandes de changement d'onglet.
 */
let activeTab = 'Accueil';
const listeners = new Set();
let requestHandler = null;

/** Publié par l'écran des onglets à chaque changement d'onglet. */
export function publishActiveTab(tab) {
  if (tab === activeTab) return;
  activeTab = tab;
  listeners.forEach((listener) => listener());
}

/** Onglet actuellement affiché par l'écran principal. */
export function useActiveTab() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => activeTab,
  );
}

/** L'écran des onglets s'y inscrit pour exécuter les demandes de la barre. */
export function registerTabRequestHandler(handler) {
  requestHandler = handler;
  return () => {
    if (requestHandler === handler) requestHandler = null;
  };
}

/**
 * Demande à l'écran principal d'afficher un onglet. Faux s'il n'est pas monté.
 * `options` : { focusSearch, searchSection } pour l'onglet Recherche — sans
 * réinitialiser la navigation, ce qui redessinait toute l'app d'un coup.
 */
export function requestTab(tab, options) {
  if (!requestHandler) return false;
  requestHandler(tab, options);
  return true;
}

// Position à l'écran (haut, en points) du faux champ de recherche de
// l'accueil au moment du tap : la page Recherche fait glisser sa vraie barre
// depuis cet endroit, pour que le champ semble simplement remonter.
let searchOrigin = null;

export function setSearchOrigin(y) {
  searchOrigin = typeof y === 'number' ? y : null;
}

/** Lue une seule fois : un retour ultérieur sur l'onglet ne rejoue rien. */
export function takeSearchOrigin() {
  const y = searchOrigin;
  searchOrigin = null;
  return y;
}
