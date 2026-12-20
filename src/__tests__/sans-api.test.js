/**
 * L'app doit rester utilisable quand le serveur est injoignable : chaque zone
 * de données le signale et propose de recharger, et l'écran de connexion
 * n'enferme pas le client.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

import { translations } from '../constants/translations';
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

const UNAVAILABLE = 'Données indisponibles pour le moment.';
const offline = () => { throw new TypeError('Network request failed'); };
const fr = translations.fr;

describe('sans serveur', () => {
  it('Connexion : propose de continuer, et mène à l’accueil', async () => {
    const ConnexionScreen = require('../screens/ConnexionScreen').default;
    mockApi({ 'POST /auth/login': offline });
    const navigation = fakeNavigation();
    await render(<ConnexionScreen navigation={navigation} />);

    expect(screen.queryByText('Continuer sans connexion')).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText(fr.auth.phonePlaceholder), '771234567');
    await fireEvent.changeText(screen.getByPlaceholderText('••••'), '1234');
    await fireEvent.press(screen.getByText(fr.auth.login));

    await fireEvent.press(await screen.findByText('Continuer sans connexion'));
    expect(navigation.reset).toHaveBeenCalledWith({ index: 0, routes: [{ name: 'Main', params: undefined }] });
  });

  it('Connexion : un PIN refusé ne propose pas de contourner la connexion', async () => {
    const ConnexionScreen = require('../screens/ConnexionScreen').default;
    mockApi({ 'POST /auth/login': response(401, { code: 'INVALID_CREDENTIALS', message: 'Non' }) });
    await render(<ConnexionScreen navigation={fakeNavigation()} />);

    await fireEvent.changeText(screen.getByPlaceholderText(fr.auth.phonePlaceholder), '771234567');
    await fireEvent.changeText(screen.getByPlaceholderText('••••'), '0000');
    await fireEvent.press(screen.getByText(fr.auth.login));

    expect(await screen.findByText(fr.errors.codes.INVALID_CREDENTIALS)).toBeTruthy();
    expect(screen.queryByText('Continuer sans connexion')).toBeNull();
  });

  it('Profil : signale les préférences indisponibles, puis recharge', async () => {
    const ProfilScreen = require('../screens/ProfilScreen').default;
    let up = false;
    const when = (body) => () => { if (!up) offline(); return response(200, body); };
    mockApi({
      'GET /users/me/settings': when({ pushEnabled: true }),
      'GET /notifications/unread-count': when({ count: 0 }),
      'GET /users/me': when({ id: 'u1', name: 'Awa' }),
    });
    await render(<ProfilScreen navigation={fakeNavigation()} />);

    const retry = await screen.findByText('Réessayer', {}, { timeout: 8000 });

    up = true;
    await fireEvent.press(retry);
    await waitFor(() => expect(screen.queryByText('Réessayer')).toBeNull(), { timeout: 8000 });
  }, 20000);

  it('Mes adresses : signale l’échec sans annoncer « aucune adresse », puis recharge', async () => {
    const MesAdressesScreen = require('../screens/MesAdressesScreen').default;
    let up = false;
    mockApi({
      'GET /users/me/addresses': () => {
        if (!up) offline();
        return response(200, { items: [{ id: 'a1', label: 'Maison', line: 'Rue 10, Dakar' }] });
      },
    });
    await render(<MesAdressesScreen navigation={fakeNavigation()} />);

    await waitFor(() => expect(screen.getAllByText(UNAVAILABLE)).toHaveLength(1), { timeout: 8000 });
    expect(screen.queryByText(fr.profile.noAddresses)).toBeNull();

    up = true;
    await fireEvent.press(screen.getByText('Réessayer'));
    expect(await screen.findByText('Rue 10, Dakar', {}, { timeout: 8000 })).toBeTruthy();
  }, 20000);
});
