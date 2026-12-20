/**
 * Tests d'intégration des flux critiques : de l'écran réel jusqu'à la
 * requête HTTP (seul `fetch` est simulé). Ils vérifient ce que le client
 * voit et ce que l'app envoie au serveur.
 */
import React from 'react';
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
// L'écran est rendu hors d'un navigateur : le focus équivaut au montage.
jest.mock('@react-navigation/native', () => {
  const actual = jest.requireActual('@react-navigation/native');
  const { useEffect } = jest.requireActual('react');
  return { ...actual, useFocusEffect: (cb) => useEffect(cb, [cb]) };
});
jest.mock('../api/realtime', () => ({ closeRealtime: jest.fn(), subscribeToOrder: jest.fn(() => () => {}) }));

const AsyncStorage = require('@react-native-async-storage/async-storage');
const client = require('../api/client');

const fr = translations.fr;

beforeEach(async () => {
  mockSecure.clear();
  await AsyncStorage.clear();
  client.__resetTokenCacheForTests();
});

describe('Connexion', () => {
  const ConnexionScreen = require('../screens/ConnexionScreen').default;

  async function fillAndSubmit(phone, pin) {
    await fireEvent.changeText(screen.getByPlaceholderText(fr.auth.phonePlaceholder), phone);
    await fireEvent.changeText(screen.getByPlaceholderText('••••'), pin);
    await fireEvent.press(screen.getByText(fr.auth.login));
  }

  it('ouvre la session et entre dans l’app', async () => {
    const fetchMock = mockApi({
      'POST /auth/login': response(200, {
        token: 'access-1',
        refreshToken: 'refresh-1',
        user: { id: 'u1', phone: '+221771234567', name: 'Awa' },
      }),
    });
    const navigation = fakeNavigation();
    await render(<ConnexionScreen navigation={navigation} />);

    await fillAndSubmit('77 123 45 67', '1234');

    // Toute la pile est remplacée : le retour depuis l'accueil ne ramène pas à la connexion.
    await waitFor(() => expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Main', params: undefined }] }), { timeout: 8000 });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      phone: '+221771234567',
      pin: '1234',
      role: 'CUSTOMER',
    });
    // Jetons au trousseau, profil en AsyncStorage.
    expect(mockSecure.get('malaw.token')).toBe('access-1');
    expect(JSON.parse(await AsyncStorage.getItem('@malaw/user')).name).toBe('Awa');
  });

  it('affiche un message français sur identifiants refusés', async () => {
    mockApi({
      'POST /auth/login': response(401, {
        statusCode: 401,
        code: 'INVALID_CREDENTIALS',
        message: 'Numéro ou code PIN incorrect',
      }),
    });
    const navigation = fakeNavigation();
    await render(<ConnexionScreen navigation={navigation} />);

    await fillAndSubmit('771234567', '0000');

    expect(await screen.findByText(fr.errors.codes.INVALID_CREDENTIALS)).toBeTruthy();
    expect(navigation.reset).not.toHaveBeenCalled();
  });

  it('dit clairement quand le serveur est injoignable', async () => {
    global.fetch = jest.fn(() => Promise.reject(new TypeError('Network request failed')));
    await render(<ConnexionScreen navigation={fakeNavigation()} />);

    await fillAndSubmit('771234567', '1234');

    expect(await screen.findByText(fr.errors.network)).toBeTruthy();
  });

  it('refuse un numéro trop court sans appeler le serveur', async () => {
    global.fetch = jest.fn();
    await render(<ConnexionScreen navigation={fakeNavigation()} />);

    await fillAndSubmit('7712', '1234');

    expect(await screen.findByText(fr.auth.invalidPhone)).toBeTruthy();
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

describe('Mes commandes (consultation principale)', () => {
  const CommandesScreen = require('../screens/HistoriqueScreen').default;
  const { CartProvider } = require('../context/CartContext');

  const renderOrders = async (navigation = fakeNavigation()) => {
    await render(
      <CartProvider>
        <CommandesScreen navigation={navigation} />
      </CartProvider>,
    );
    return navigation;
  };

  beforeEach(async () => {
    await client.saveSession({ token: 'access-1', refreshToken: 'refresh-1' });
  });

  const delivered = {
    id: 'o-delivered',
    status: 'DELIVERED',
    paymentMethod: 'CASH',
    paymentStatus: 'PAID',
    total: 7500,
    createdAt: '2026-10-20T12:00:00Z',
    restaurant: { id: 'r1', name: 'Chez Fatou' },
    items: [{ name: 'Thiéboudiène', quantity: 2, menuItemId: 'm1' }],
  };

  it('liste les commandes du serveur et ouvre le détail d’une commande livrée', async () => {
    mockApi({ 'GET /orders': response(200, { items: [delivered], nextCursor: null }) });
    const navigation = await renderOrders();

    // La ligne entière ouvre la commande (plus de bouton « Détails »).
    await fireEvent.press(await screen.findByText('Chez Fatou'));
    expect(navigation.navigate).toHaveBeenCalledWith('DetailCommande', { orderId: 'o-delivered' });
  });

  it('ouvre le suivi pour une commande en cours', async () => {
    mockApi({
      'GET /orders': response(200, {
        items: [{ ...delivered, id: 'o-live', status: 'PREPARING', paymentStatus: 'PENDING' }],
        nextCursor: null,
      }),
    });
    const navigation = await renderOrders();

    await fireEvent.press(await screen.findByText('Chez Fatou'));
    expect(navigation.navigate).toHaveBeenCalledWith('Suivi');
  });

  it('affiche l’état vide', async () => {
    mockApi({ 'GET /orders': response(200, { items: [], nextCursor: null }) });
    await renderOrders();

    expect(await screen.findByText(fr.orders.empty)).toBeTruthy();
  });

  it('affiche une erreur compréhensible et permet de réessayer', async () => {
    let calls = 0;
    global.fetch = jest.fn(async (url) => {
      // Badge de la cloche : hors du scénario testé, il ne doit pas compter.
      if (String(url).includes('/notifications/unread-count')) return response(200, { count: 0 });
      calls += 1;
      // Les 3 premiers essais (1 + 2 nouvelles tentatives) échouent.
      if (calls <= 3) throw new TypeError('Network request failed');
      return response(200, { items: [delivered], nextCursor: null });
    });
    await renderOrders();

    expect(await screen.findByText(fr.errors.network, {}, { timeout: 5000 })).toBeTruthy();
    await fireEvent.press(screen.getByText(fr.orders.retry));
    expect(await screen.findByText('Chez Fatou')).toBeTruthy();
  });
});
