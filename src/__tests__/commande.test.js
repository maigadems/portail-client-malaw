/**
 * Flux critique de commande : la réponse de POST /orders se perd (cas
 * fréquent en 3G), le client réappuie. Le serveur répond 409 avec
 * l'identifiant de la commande déjà créée : l'app doit la retrouver et
 * mener au paiement, jamais afficher une erreur qui pousserait à
 * commander une seconde fois.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

import { response, mockApi, fakeNavigation } from './testUtils';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (k) => (k === 'malaw.token' ? 'access-1' : null)),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);

// Panier prêt à commander : restaurant, plat, adresse et Wave choisis.
const mockCart = {
  restaurant: { id: 'r1', name: 'Chez Fatou', deliveryFee: 500, image: null },
  items: [{ id: 'm1', name: 'Yassa Poulet', price: 3000, qty: 2 }],
  address: { id: 'a1', label: 'Maison', line: 'Sicap Liberté 6' },
  payment: { id: 'wave', api: 'WAVE', label: 'Wave' },
  notes: '',
  subtotal: 6000,
  deliveryFee: 500,
  total: 6500,
  // Devis du serveur reçu : c'est ce total que POST /orders doit retrouver.
  quotedTotal: 6500,
  serviceFee: 0,
  tax: 0,
  discount: 0,
  refreshQuote: jest.fn(),
  setLastOrder: jest.fn(),
  clearCart: jest.fn(),
};
jest.mock('../context/CartContext', () => ({ useCart: () => mockCart }));
const mockTrackOrder = jest.fn();
jest.mock('../context/OrderContext', () => ({ useActiveOrder: () => ({ trackOrder: mockTrackOrder }) }));

const RecapCommandeScreen = require('../screens/RecapCommandeScreen').default;

const createdOrder = {
  id: 'ord_42',
  status: 'PENDING',
  paymentMethod: 'WAVE',
  paymentStatus: 'PENDING',
  paymentUrl: 'https://pay.example/ord_42',
  total: 6500,
};

beforeEach(() => jest.clearAllMocks());

it('retrouve la commande déjà créée sur un rejeu idempotent et mène au paiement', async () => {
  const fetchMock = mockApi({
    'POST /orders': response(409, {
      statusCode: 409,
      code: 'IDEMPOTENT_REPLAY',
      message: 'Idempotent replay — original request already processed',
      resourceId: 'ord_42',
    }),
    'GET /orders/ord_42': response(200, createdOrder),
  });
  const navigation = fakeNavigation();
  await render(<RecapCommandeScreen navigation={navigation} />);

  await fireEvent.press(screen.getByText(/Payer .* FCFA/));

  await waitFor(() =>
    expect(navigation.replace).toHaveBeenCalledWith('Paiement', {
      orderId: 'ord_42',
      paymentUrl: 'https://pay.example/ord_42',
      fromCheckout: true,
    }), { timeout: 8000 });
  expect(mockTrackOrder).toHaveBeenCalledWith(createdOrder);
  // La requête portait bien une clé d'idempotence.
  expect(fetchMock.mock.calls[0][1].headers['Idempotency-Key']).toMatch(/^idem-/);
  // Et le total annoncé au client, que le serveur doit retrouver.
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ expectedTotal: 6500 });
});

it('total refusé (PRICE_CHANGED) : redemande le devis, rien n’est débité', async () => {
  mockApi({
    'POST /orders': response(409, {
      statusCode: 409,
      code: 'PRICE_CHANGED',
      message: 'Le montant a changé',
      total: 7100,
    }),
  });
  const navigation = fakeNavigation();
  await render(<RecapCommandeScreen navigation={navigation} />);

  await fireEvent.press(screen.getByText(/Payer .* FCFA/));

  await waitFor(() => expect(mockCart.refreshQuote).toHaveBeenCalled(), { timeout: 8000 });
  expect(navigation.replace).not.toHaveBeenCalled();
});

it('débite le pourboire en plus du total, sans le compter dans le total annoncé', async () => {
  const fetchMock = mockApi({ 'POST /orders': response(201, createdOrder) });
  mockCart.tip = 500;
  mockCart.setTip = jest.fn();
  try {
    const navigation = fakeNavigation();
    await render(<RecapCommandeScreen navigation={navigation} />);

    // Le bouton annonce ce qui sera débité : 6 500 + 500 de pourboire.
    await fireEvent.press(screen.getByText(/Payer 7.000 FCFA/));

    await waitFor(() => expect(fetchMock).toHaveBeenCalled(), { timeout: 8000 });
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ expectedTotal: 6500, tipXof: 500 });
  } finally {
    delete mockCart.tip;
    delete mockCart.setTip;
  }
});
it('réutilise la même clé d’idempotence quand le client réessaie après une coupure', async () => {
  const keys = [];
  mockApi({
    'POST /orders': (init) => {
      keys.push(init.headers['Idempotency-Key']);
      if (keys.length === 1) throw new TypeError('Network request failed');
      return response(201, createdOrder);
    },
  });
  const navigation = fakeNavigation();
  await render(<RecapCommandeScreen navigation={navigation} />);

  const payButton = screen.getByText(/Payer .* FCFA/);
  await fireEvent.press(payButton);
  await waitFor(() => expect(keys).toHaveLength(1), { timeout: 8000 });
  // L'écran ignore volontairement tout appui tant que la première tentative
  // n'est pas close (garde anti double commande) : on attend que le bouton
  // redevienne « Payer » avant de réessayer, comme le ferait le client.
  await waitFor(() => expect(screen.queryByText(/Traitement en cours/)).toBeNull());
  await fireEvent.press(screen.getByText(/Payer .* FCFA/));

  await waitFor(() => expect(navigation.replace).toHaveBeenCalledWith('Paiement', expect.anything()), { timeout: 8000 });
  expect(keys[1]).toBe(keys[0]);
});
