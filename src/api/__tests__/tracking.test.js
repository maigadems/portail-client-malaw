import {
  canCustomerCancel,
  needsOnlinePayment,
  isOrderTrackable,
  trackingStageIndex,
  trackingContact,
  etaMinutes,
  trackingHeadline,
} from '../tracking';

describe('suivi : étape, contact et arrivée estimée', () => {
  const now = Date.parse('2026-11-08T12:00:00Z');
  const main = { durationMin: 15 };

  it('place chaque statut sur la bonne étape de la frise', () => {
    expect(trackingStageIndex({ status: 'PENDING' })).toBe(0);
    expect(trackingStageIndex({ status: 'PREPARING' })).toBe(1);
    expect(trackingStageIndex({ status: 'READY_FOR_PICKUP' })).toBe(2);
    expect(trackingStageIndex({ status: 'IN_TRANSIT' })).toBe(2);
    expect(trackingStageIndex({ status: 'DELIVERED' })).toBe(4);
  });

  it('montre le restaurant tant qu’aucun livreur n’a accepté', () => {
    expect(trackingContact({ status: 'PREPARING', delivery: null })).toBe('restaurant');
    expect(trackingContact({ status: 'READY_FOR_PICKUP', delivery: { courierId: null } })).toBe('restaurant');
    expect(trackingContact({ status: 'READY_FOR_PICKUP', delivery: { courierId: 'c1' } })).toBe('courier');
  });

  it('en cuisine : temps restant promis + trajet restaurant → client', () => {
    const o = { status: 'PREPARING', estimatedReadyAt: new Date(now + 10 * 60_000).toISOString() };
    expect(etaMinutes(o, { mainRoute: main, now })).toBe(25);
  });

  it('avant acceptation : temps moyen du restaurant + trajet', () => {
    const o = { status: 'PENDING', restaurant: { prepTimeMin: 20 } };
    expect(etaMinutes(o, { mainRoute: main, now })).toBe(35);
  });

  it('livreur vers le restaurant puis vers le client', () => {
    const o = { status: 'READY_FOR_PICKUP', delivery: { courierId: 'c1' } };
    expect(etaMinutes(o, { mainRoute: main, courierRoute: { durationMin: 6 }, now })).toBe(21);
  });

  it('en route : seul le trajet restant du livreur compte', () => {
    const o = { status: 'IN_TRANSIT', delivery: { courierId: 'c1' } };
    expect(etaMinutes(o, { mainRoute: main, courierRoute: { durationMin: 4 }, now })).toBe(4);
  });

  it('sans itinéraire connu : pas d’estimation inventée', () => {
    expect(etaMinutes({ status: 'PREPARING' }, { now })).toBeNull();
  });

  it('attente (restaurant), préparation, attente (livreur), puis arrivée', () => {
    const readyAt = new Date(now + 12 * 60_000).toISOString();
    // Commandée il y a 3 min, pas encore acceptée : 10 min d'attente, 7 restantes.
    expect(trackingHeadline(
      { status: 'PENDING', createdAt: new Date(now - 3 * 60_000).toISOString(), restaurant: { prepTimeMin: 20 } },
      { now },
    )).toEqual({ kind: 'wait', phase: 'restaurant', until: now + 7 * 60_000, minutes: 7 });
    expect(trackingHeadline({ status: 'PREPARING', estimatedReadyAt: readyAt }, { mainRoute: main, now }))
      .toEqual({ kind: 'prep', readyAt: now + 12 * 60_000, minutes: 12 });
    // Prête depuis 4 min, aucun livreur : 6 min restantes.
    expect(trackingHeadline(
      { status: 'READY_FOR_PICKUP', delivery: { courierId: null, createdAt: new Date(now - 4 * 60_000).toISOString() } },
      { now },
    )).toMatchObject({ kind: 'wait', phase: 'courier', minutes: 6 });
    // Attente dépassée : jamais de minutes négatives.
    expect(trackingHeadline({ status: 'PENDING', createdAt: new Date(now - 30 * 60_000).toISOString() }, { now }))
      .toMatchObject({ kind: 'wait', minutes: 0 });
    expect(trackingHeadline(
      { status: 'READY_FOR_PICKUP', delivery: { courierId: 'c1' } },
      { mainRoute: main, courierRoute: { durationMin: 6 }, now },
    )).toEqual({ kind: 'arrival', minutes: 21 });
  });
});

const order = (overrides = {}) => ({
  id: 'o1',
  status: 'PENDING',
  paymentMethod: 'WAVE',
  paymentStatus: 'PENDING',
  archivedAt: null,
  ...overrides,
});

describe('canCustomerCancel', () => {
  it.each(['PENDING', 'ACCEPTED'])('autorise %s', (status) => {
    expect(canCustomerCancel(order({ status }))).toBe(true);
  });

  // Préparation commencée : le client passe par le support (phase 2.4).
  it.each(['PREPARING', 'READY_FOR_PICKUP', 'IN_TRANSIT', 'DELIVERED', 'CANCELLED'])('refuse %s', (status) => {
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
