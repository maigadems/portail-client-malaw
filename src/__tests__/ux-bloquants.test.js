/**
 * Un test de parcours par bloquant de l'audit UX (UX_AUDIT.md §5) : chacun
 * reproduit le cas qui laissait le client sans issue, et vérifie qu'il est
 * résolu. Seul `fetch` est simulé ; les écrans sont les vrais.
 */
import React from 'react';
import { Alert as RNAlert } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

import { translations } from '../constants/translations';
import { response, mockApi, fakeNavigation } from './testUtils';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
const mockSecure = new Map();
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (k) => (mockSecure.has(k) ? mockSecure.get(k) : null)),
  setItemAsync: jest.fn(async (k, v) => { mockSecure.set(k, v); }),
  deleteItemAsync: jest.fn(async (k) => { mockSecure.delete(k); }),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-webview', () => ({ WebView: () => null }));
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const { useEffect } = jest.requireActual('react');
  return { ...actual, useFocusEffect: (cb) => useEffect(cb, [cb]) };
});
jest.mock('../api/realtime', () => ({ closeRealtime: jest.fn(), subscribeToOrder: jest.fn(() => () => {}) }));
jest.mock('../api/geo', () => ({
  hasLocationPermission: jest.fn(async () => false),
  getCurrentPosition: jest.fn(async () => null),
  reverseGeocode: jest.fn(async () => null),
}));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const client = require('../api/client');
const { CartProvider } = require('../context/CartContext');

const fr = translations.fr;

let alertSpy;
beforeEach(async () => {
  mockSecure.clear();
  await AsyncStorage.clear();
  client.__resetTokenCacheForTests();
  alertSpy = jest.spyOn(RNAlert, 'alert').mockImplementation(() => {});
});
afterEach(() => alertSpy.mockRestore());

const restaurant = { id: 'r1', name: 'Chez Fatou', deliveryFee: 500, isOpen: true };
const restaurantDetail = {
  ...restaurant,
  isVerified: true,
  menu: [{ id: 'm1', name: 'Yassa Poulet', price: 3000, category: 'Plats', isAvailable: true }],
};

describe('B1 — fiche restaurant : menu en erreur', () => {
  const DetailRestaurantScreen = require('../screens/DetailRestaurantScreen').default;

  it('explique l’échec, propose Réessayer, puis affiche les plats', async () => {
    let calls = 0;
    mockApi({
      'GET /restaurants/r1': () => {
        calls += 1;
        // Les 3 premiers essais (1 + 2 nouvelles tentatives) échouent.
        if (calls <= 3) throw new TypeError('Network request failed');
        return response(200, restaurantDetail);
      },
      'GET /restaurants/r1/hours': response(200, { items: [], isOpen: true }),
    });

    await render(
      <CartProvider>
        <DetailRestaurantScreen navigation={fakeNavigation()} route={{ params: { restaurant } }} />
      </CartProvider>,
    );

    expect(await screen.findByText(fr.errors.network)).toBeTruthy();
    await fireEvent.press(screen.getByText('Réessayer'));
    expect(await screen.findByText('Yassa Poulet')).toBeTruthy();
  });
});

describe('B4 — fiche restaurant : favori', () => {
  const DetailRestaurantScreen = require('../screens/DetailRestaurantScreen').default;

  it('enregistre réellement le favori auprès du serveur', async () => {
    await client.saveSession({ token: 'access-1', refreshToken: 'refresh-1' });
    const fetchMock = mockApi({
      'GET /restaurants/r1': response(200, restaurantDetail),
      'GET /restaurants/r1/hours': response(200, { items: [], isOpen: true }),
      'GET /users/me/favorites': response(200, { items: [] }),
      'POST /users/me/favorites/r1': response(201, { restaurantId: 'r1' }),
    });

    await render(
      <CartProvider>
        <DetailRestaurantScreen navigation={fakeNavigation()} route={{ params: { restaurant } }} />
      </CartProvider>,
    );
    await screen.findByText('Yassa Poulet');

    const [heart] = screen.getAllByLabelText('Ajouter aux favoris');
    await fireEvent.press(heart);

    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url, init]) => url.endsWith('/users/me/favorites/r1') && init.method === 'POST')).toBe(true),
    );
  });
});

describe('B2 — Paiement : retour Android en sortie de tunnel', () => {
  const PaiementScreen = require('../screens/PaiementScreen').default;

  it('propose « Payer plus tard » au lieu de revenir dans un tunnel au panier vide', async () => {
    await client.saveSession({ token: 'access-1', refreshToken: 'refresh-1' });
    mockApi({ 'GET /orders/ord_42': response(200, { id: 'ord_42', total: 6500, paymentStatus: 'PENDING' }) });
    let beforeRemove;
    const navigation = {
      ...fakeNavigation(),
      addListener: jest.fn((name, cb) => {
        if (name === 'beforeRemove') beforeRemove = cb;
        return () => {};
      }),
    };

    await render(
      <CartProvider>
        <PaiementScreen
          navigation={navigation}
          route={{ params: { orderId: 'ord_42', paymentUrl: 'https://pay.unitech.sn/stub?ref=x', fromCheckout: true } }}
        />
      </CartProvider>,
    );

    const event = { preventDefault: jest.fn(), data: {} };
    beforeRemove(event);
    expect(event.preventDefault).toHaveBeenCalled();

    // La boîte « Quitter le paiement ? » : « Quitter » mène aux commandes.
    const [title, , buttons] = alertSpy.mock.calls.at(-1);
    expect(title).toBe(fr.payment.abandonTitle);
    buttons[1].onPress();
    expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Main', params: { initialTab: 'Commandes' } }] });
  });
});

describe('B3 — vérification du numéro', () => {
  const OTPScreen = require('../screens/OTPScreen').default;

  it('accepte un code collé ou proposé par le clavier en une fois', async () => {
    const fetchMock = mockApi({
      'POST /auth/verify-otp': response(200, { token: 't', refreshToken: 'r', user: { id: 'u1' } }),
    });
    await render(
      <OTPScreen
        navigation={fakeNavigation()}
        route={{ params: { phone: '+221771234567', name: 'Awa', pin: '1234', mode: 'signup' } }}
      />,
    );

    const [firstCell] = screen.getAllByDisplayValue('');
    await fireEvent.changeText(firstCell, '123456');

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ otp: '123456' });
  });

  it('ne parle plus de SMS tant que l’envoi est simulé, et le code de test se pose d’un tap', async () => {
    const fetchMock = mockApi({
      'POST /auth/verify-otp': response(200, { token: 't', refreshToken: 'r', user: { id: 'u1' } }),
    });
    await render(
      <OTPScreen
        navigation={fakeNavigation()}
        route={{ params: { phone: '+221771234567', name: 'Awa', pin: '1234', mode: 'signup', devOtp: '654321' } }}
      />,
    );

    expect(screen.queryByText(/SMS/)).toBeNull();
    await fireEvent.press(screen.getByText(fr.auth.otpDevUse));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ otp: '654321' });
  });
});

describe('B6 — Recommander avec un panier en cours', () => {
  // « Recommander » vit désormais sur la fiche détail d'une commande livrée.
  const DetailCommandeScreen = require('../screens/DetailCommandeScreen').default;

  it('demande confirmation et garde le panier si le client refuse', async () => {
    await client.saveSession({ token: 'access-1', refreshToken: 'refresh-1' });
    const currentCart = {
      restaurant: { id: 'r9', name: 'Ancien resto' },
      items: [{ id: 'x1', name: 'Dibi', price: 2000, qty: 2 }],
      notes: '',
    };
    await AsyncStorage.setItem('@malaw/cart', JSON.stringify(currentCart));
    mockApi({
      'GET /orders/o1': response(200, {
        id: 'o1', status: 'DELIVERED', paymentMethod: 'WAVE', paymentStatus: 'PAID', total: 3500,
        itemsTotal: 3000, deliveryFee: 500, review: { id: 'rv1' },
        createdAt: '2026-10-20T12:00:00Z', restaurant: { id: 'r1', name: 'Chez Fatou' },
        items: [{ name: 'Yassa Poulet', quantity: 1, menuItemId: 'm1', unitPrice: 3000 }],
      }),
      'GET /orders/o1/history': response(200, []),
      'GET /restaurants/r1': response(200, restaurantDetail),
    });
    const navigation = fakeNavigation();

    await render(
      <CartProvider>
        <DetailCommandeScreen navigation={navigation} route={{ params: { orderId: 'o1' } }} />
      </CartProvider>,
    );
    await fireEvent.press(await screen.findByText('Recommander la même chose'));

    await waitFor(() => expect(alertSpy).toHaveBeenCalled());
    const [title, , buttons] = alertSpy.mock.calls.at(-1);
    expect(title).toBe('Remplacer votre panier ?');
    expect(navigation.navigate).not.toHaveBeenCalledWith('Panier');
    // « Garder mon panier » : rien n'est remplacé.
    expect(buttons[0].style).toBe('cancel');
    const saved = JSON.parse(await AsyncStorage.getItem('@malaw/cart'));
    expect(saved.items[0].name).toBe('Dibi');
  });
});
