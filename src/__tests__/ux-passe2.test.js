/**
 * Seconde passe de l'audit UX (UX_AUDIT.md §10) : un test par défaut de
 * navigation corrigé. Seul `fetch` est simulé, sauf pour les onglets, dont
 * les écrans sont remplacés par leur seul nom.
 */
import React from 'react';
import { Alert as RNAlert, BackHandler } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

import { response, mockApi, fakeNavigation } from './testUtils';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const { useEffect } = jest.requireActual('react');
  return { ...actual, useFocusEffect: (cb) => useEffect(cb, [cb]) };
});
jest.mock('../screens/AccueilScreen', () => () => require('react').createElement(require('react-native').Text, null, 'écran Accueil'));
jest.mock('../screens/RechercheScreen', () => () => require('react').createElement(require('react-native').Text, null, 'écran Recherche'));
jest.mock('../screens/HistoriqueScreen', () => () => require('react').createElement(require('react-native').Text, null, 'écran Commandes'));
jest.mock('../screens/ProfilScreen', () => () => require('react').createElement(require('react-native').Text, null, 'écran Profil'));

const { CartProvider } = require('../context/CartContext');

let alertSpy;
beforeEach(() => {
  alertSpy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => {});
});
afterEach(() => alertSpy.mockRestore());

describe('onglets : retour Android', () => {
  const MainTabs = require('../navigation/MainTabs').default;

  it('ramène à l’accueil depuis un autre onglet, et laisse quitter l’app depuis l’accueil', async () => {
    let onBack;
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_e, handler) => {
      onBack = handler;
      return { remove: jest.fn() };
    });

    await render(<MainTabs navigation={fakeNavigation()} route={{ params: { initialTab: 'Commandes' } }} />);
    expect(screen.getByText('écran Commandes')).toBeTruthy();

    let handled;
    await act(async () => { handled = onBack(); });
    expect(handled).toBe(true);
    expect(screen.getByText('écran Accueil')).toBeTruthy();

    // Depuis l'accueil, le retour n'est pas intercepté : Android ferme l'app.
    expect(onBack()).toBe(false);
    spy.mockRestore();
  });
});

describe('fiche restaurant : en-tête compact', () => {
  const DetailRestaurantScreen = require('../screens/DetailRestaurantScreen').default;
  const restaurant = { id: 'r1', name: 'Chez Fatou', deliveryFee: 500, isOpen: true };

  it('ne capte pas les appuis tant qu’il est invisible, puis répond une fois la page défilée', async () => {
    mockApi({
      'GET /restaurants/r1': response(200, {
        ...restaurant,
        menu: [{ id: 'm1', name: 'Yassa Poulet', price: 3000, category: 'Plats', isAvailable: true }],
      }),
      'GET /restaurants/r1/hours': response(200, { items: [], isOpen: true }),
    });
    await render(
      <CartProvider>
        <DetailRestaurantScreen navigation={fakeNavigation()} route={{ params: { restaurant } }} />
      </CartProvider>,
    );
    await screen.findByText('Yassa Poulet');

    const header = screen.getByTestId('sticky-header', { includeHiddenElements: true });
    // En haut de page, il recouvrait « Partager » et le cœur de la photo.
    expect(header.props.pointerEvents).toBe('none');
    // Un seul cœur exposé : celui de la photo.
    expect(screen.getAllByLabelText('Ajouter aux favoris')).toHaveLength(1);
    expect(screen.getByLabelText('Partager')).toBeTruthy();

    await fireEvent.scroll(screen.getByTestId('restaurant-scroll'), {
      nativeEvent: { contentOffset: { y: 400 }, contentSize: { height: 2000, width: 400 }, layoutMeasurement: { height: 800, width: 400 } },
    });
    expect(screen.getByTestId('sticky-header').props.pointerEvents).toBe('auto');
  });
});

describe('reconnexion après expiration de la session', () => {
  const { rememberRoutesBeforeExpiry, finishLogin } = require('../navigation/goToMain');
  const { emitSessionCleared } = require('../api/sessionEvents');

  const stateAtExpiry = {
    index: 2,
    routes: [
      { key: 'Main-1', name: 'Main' },
      { key: 'DR-1', name: 'DetailRestaurant', params: { id: 'r1' } },
      { key: 'Panier-1', name: 'Panier' },
    ],
  };

  it('ramène le client sur l’écran qu’il quittait', () => {
    rememberRoutesBeforeExpiry(stateAtExpiry);
    const navigation = fakeNavigation();
    finishLogin(navigation);
    expect(navigation.reset).toHaveBeenCalledWith({
      index: 2,
      routes: [{ name: 'Main', params: undefined }, { name: 'DetailRestaurant', params: { id: 'r1' } }, { name: 'Panier', params: undefined }],
    });
  });

  it('ouvre l’accueil si un autre compte se connecte entre-temps', () => {
    rememberRoutesBeforeExpiry(stateAtExpiry);
    emitSessionCleared();
    const navigation = fakeNavigation();
    finishLogin(navigation);
    expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Main', params: undefined }] });
  });

  it('ne rouvre jamais un écran de connexion', () => {
    rememberRoutesBeforeExpiry({ index: 1, routes: [{ name: 'Onboarding3' }, { name: 'Connexion' }] });
    const navigation = fakeNavigation();
    finishLogin(navigation);
    expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Main', params: undefined }] });
  });
});
