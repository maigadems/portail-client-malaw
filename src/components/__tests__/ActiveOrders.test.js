import { describeActiveOrder, MAX_VISIBLE_ORDERS } from '../ActiveOrders';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));

// `tr` de test : renvoie le texte français avec ses paramètres substitués.
const tr = (text, params = {}) => text.replace(/\{(\w+)\}/g, (_, k) => String(params[k]));

const NOW = Date.parse('2026-11-06T12:00:00Z');
const base = { paymentMethod: 'WAVE', paymentStatus: 'PAID' };

describe('describeActiveOrder', () => {
  it('annonce le délai quand le serveur fournit une estimation à venir', () => {
    const order = { ...base, status: 'IN_TRANSIT', delivery: { courierId: 'c1' }, estimatedDeliveryAt: '2026-11-06T12:12:00Z' };
    const d = describeActiveOrder(order, tr, NOW);
    expect(d.tag).toBe('EN ROUTE');
    expect(d.title).toBe('Votre livreur arrive dans 12 min');
    expect(d.progress).toBe(4);
  });

  it("n'invente pas de délai sans estimation exploitable", () => {
    const order = { ...base, status: 'IN_TRANSIT', delivery: { courierId: 'c1' }, estimatedDeliveryAt: '2026-11-06T11:00:00Z' };
    expect(describeActiveOrder(order, tr, NOW).title).toBe('Votre livreur est en route');
    expect(describeActiveOrder({ ...order, estimatedDeliveryAt: null }, tr, NOW).title).toBe('Votre livreur est en route');
  });

  it('suit les étapes de la commande', () => {
    expect(describeActiveOrder({ ...base, status: 'ACCEPTED' }, tr, NOW).tag).toBe('REÇUE');
    expect(describeActiveOrder({ ...base, status: 'PREPARING' }, tr, NOW).tag).toBe('EN PRÉPARATION');
    expect(describeActiveOrder({ ...base, status: 'READY_FOR_PICKUP' }, tr, NOW).tag).toBe('RECHERCHE LIVREUR');
  });

  it('signale un paiement en ligne en attente', () => {
    const d = describeActiveOrder({ status: 'PENDING', paymentMethod: 'WAVE', paymentStatus: 'PENDING' }, tr, NOW);
    expect(d.tag).toBe('PAIEMENT EN ATTENTE');
    expect(d.progress).toBe(0);
  });

  it('limite l’accueil à deux commandes', () => {
    expect(MAX_VISIBLE_ORDERS).toBe(2);
  });
});
