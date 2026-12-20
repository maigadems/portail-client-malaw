jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));

import { isFreshlyDelivered, deliveryDurationMin } from '../tracking';
import { buildDisputePayload, estimateClaim } from '../disputes';
import { buildReceiptHtml } from '../receipt';

describe('commande livrée', () => {
  const deliveredAt = '2026-11-03T13:12:00Z';
  const order = { status: 'DELIVERED', createdAt: '2026-11-03T12:48:00Z', deliveredAt };
  const at = (min) => Date.parse(deliveredAt) + min * 60_000;

  it('souhaite « Bon appétit » pendant 20 minutes seulement', () => {
    expect(isFreshlyDelivered(order, at(0))).toBe(true);
    expect(isFreshlyDelivered(order, at(19.9))).toBe(true);
    expect(isFreshlyDelivered(order, at(20))).toBe(false);
    expect(isFreshlyDelivered({ ...order, deliveredAt: null }, at(1))).toBe(false);
    expect(isFreshlyDelivered({ ...order, status: 'IN_TRANSIT' }, at(1))).toBe(false);
  });

  it('calcule la durée de livraison', () => {
    expect(deliveryDurationMin(order)).toBe(24);
    expect(deliveryDurationMin({ createdAt: order.createdAt })).toBeNull();
  });

  it('échappe le HTML du reçu', () => {
    const html = buildReceiptHtml({
      id: 'cm0000abcd1234',
      restaurant: { name: 'Chez <b>Fatou</b>' },
      items: [{ name: 'Dibi & frites', quantity: 1, subtotal: 4500 }],
      itemsTotal: 4500, deliveryFee: 800, total: 5300, paymentMethod: 'WAVE',
    });
    expect(html).toContain('Chez &lt;b&gt;Fatou&lt;/b&gt;');
    expect(html).toContain('Dibi &amp; frites');
    expect(html).toContain('ABCD1234');
  });
});

describe('réclamation en trois temps', () => {
  it('plat + remboursement : vise le restaurant et cite les plats', () => {
    expect(buildDisputePayload({
      target: 'RESTAURANT', request: 'REFUND', dishes: ['Dibi', 'Jus de bouye'], description: '  Froid et incomplet  ',
    })).toEqual({
      category: 'OTHER',
      subject: 'Remboursement · plat',
      description: 'Plats concernés : Dibi, Jus de bouye\n\nFroid et incomplet',
      target: 'RESTAURANT',
      refundRequested: true,
    });
  });

  it('articles et quantités : envoyés au serveur et repris dans l’explication', () => {
    const p = buildDisputePayload({
      target: 'RESTAURANT',
      request: 'REFUND',
      items: [
        { orderItemId: 'oi1', name: 'Dibi', quantity: 2 },
        { orderItemId: 'oi2', name: 'Jus de bouye', quantity: 0 },
      ],
      description: 'Il manquait deux dibis',
    });
    expect(p.items).toEqual([{ orderItemId: 'oi1', quantity: 2 }]);
    expect(p.description).toBe('Plat concerné : 2× Dibi\n\nIl manquait deux dibis');
  });

  it('estime le remboursement au prix payé, quantité plafonnée', () => {
    const lines = [
      { id: 'oi1', quantity: 2, unitPrice: 3000 },
      { id: 'oi2', quantity: 1, unitPrice: 1000 },
    ];
    expect(estimateClaim(lines, { oi1: 1, oi2: 5 })).toBe(4000);
    expect(estimateClaim(lines, {})).toBe(0);
  });

  it('livraison + autre : pas de remboursement demandé', () => {
    const p = buildDisputePayload({ target: 'DELIVERY', request: 'OTHER', description: 'Livreur très en retard' });
    expect(p).toMatchObject({ subject: 'Réclamation · livraison', target: 'DELIVERY', refundRequested: false });
    expect(p.description).toBe('Livreur très en retard');
  });
});
