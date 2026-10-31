/**
 * Paiement simulé (prestataire pas encore branché) : la commande doit être
 * réellement payée côté serveur avant de quitter l'écran — il n'existe plus
 * de sortie « continuer sans payer ».
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

import { translations } from '../constants/translations';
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
jest.mock('react-native-webview', () => ({ WebView: () => null }));
const mockCart = { lastOrder: { id: 'ord_42', total: 6500 }, setLastOrder: jest.fn() };
jest.mock('../context/CartContext', () => ({ useCart: () => mockCart }));

const PaiementScreen = require('../screens/PaiementScreen').default;
const pay = translations.fr.payment;
const STUB_URL = 'https://pay.unitech.sn/stub?ref=unitech_stub_1';

const order = (paymentStatus, status = 'PENDING') => ({
  id: 'ord_42',
  status,
  paymentMethod: 'WAVE',
  paymentStatus,
  total: 6500,
});

it('simule le paiement, attend la confirmation du serveur, puis ouvre le suivi', async () => {
  const fetchMock = mockApi({
    'POST /payments/simulate/ord_42': response(200, { id: 'ord_42', paymentStatus: 'PAID' }),
    'GET /orders/ord_42': response(200, order('PAID')),
  });
  const navigation = fakeNavigation();
  await render(
    <PaiementScreen navigation={navigation} route={{ params: { orderId: 'ord_42', paymentUrl: STUB_URL } }} />,
  );

  // Pas de sortie sans paiement, ni de page factice à ouvrir.
  expect(screen.queryByText(pay.openPage)).toBeNull();
  expect(screen.getByText(pay.simTitle)).toBeTruthy();

  await fireEvent.press(screen.getByText(/Simuler le paiement de 6.500 FCFA/));

  await waitFor(() =>
    expect(navigation.reset).toHaveBeenCalledWith({ index: 1, routes: [{ name: 'Main' }, { name: 'Suivi' }] }),
  );
  const simulateCall = fetchMock.mock.calls.find(([url]) => url.includes('/payments/simulate/'));
  expect(JSON.parse(simulateCall[1].body)).toEqual({ outcome: 'PAID' });
});

it('affiche le refus et reste sur l’écran quand le paiement simulé échoue', async () => {
  mockApi({
    'POST /payments/simulate/ord_42': response(200, { id: 'ord_42', paymentStatus: 'FAILED' }),
    'GET /orders/ord_42': response(200, order('FAILED', 'CANCELLED')),
  });
  const navigation = fakeNavigation();
  await render(
    <PaiementScreen navigation={navigation} route={{ params: { orderId: 'ord_42', paymentUrl: STUB_URL } }} />,
  );

  await fireEvent.press(screen.getByText(pay.simFail));

  expect(await screen.findByText(pay.refusedTitle)).toBeTruthy();
  expect(navigation.reset).not.toHaveBeenCalled();
});
