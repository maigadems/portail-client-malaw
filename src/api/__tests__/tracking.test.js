import { canCustomerCancel, needsOnlinePayment, isOrderTrackable } from '../tracking';

const order = (overrides = {}) => ({
  id: 'o1',
  status: 'PENDING',
  paymentMethod: 'WAVE',
  paymentStatus: 'PENDING',
  archivedAt: null,
  ...overrides,
});

describe('canCustomerCancel', () => {
  it.each(['PENDING', 'ACCEPTED', 'PREPARING', 'READY_FOR_PICKUP'])('autorise %s', (status) => {
    expect(canCustomerCancel(order({ status }))).toBe(true);
  });

  it.each(['IN_TRANSIT', 'DELIVERED', 'CANCELLED'])('refuse %s', (status) => {
    expect(canCustomerCancel(order({ status }))).toBe(false);
  });

  it('refuse une commande expirée', () => {
    expect(canCustomerCancel(order({ archivedAt: '2026-10-01T00:00:00Z' }))).toBe(false);
  });
});

describe('needsOnlinePayment', () => {
  it('propose le paiement d’une commande Wave/OM active et impayée', () => {
    expect(needsOnlinePayment(order())).toBe(true);
    expect(needsOnlinePayment(order({ paymentMethod: 'ORANGE_MONEY', status: 'PREPARING' }))).toBe(true);
  });

  it('ne le propose ni en espèces, ni réglée, ni annulée, ni expirée', () => {
    expect(needsOnlinePayment(order({ paymentMethod: 'CASH' }))).toBe(false);
    expect(needsOnlinePayment(order({ paymentStatus: 'PAID' }))).toBe(false);
    expect(needsOnlinePayment(order({ status: 'CANCELLED' }))).toBe(false);
    expect(needsOnlinePayment(order({ status: 'DELIVERED' }))).toBe(false);
    expect(needsOnlinePayment(order({ archivedAt: '2026-10-01T00:00:00Z' }))).toBe(false);
  });
});

describe('isOrderTrackable', () => {
  it('suit une commande active, pas une commande close', () => {
    expect(isOrderTrackable(order())).toBe(true);
    expect(isOrderTrackable(order({ status: 'DELIVERED' }))).toBe(false);
  });
});
