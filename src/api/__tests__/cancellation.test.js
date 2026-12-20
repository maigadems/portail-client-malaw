import { cancellationInfo } from '../cancellation';

const base = { status: 'CANCELLED', total: 4000, paymentMethod: 'WAVE', paymentStatus: 'PAID' };

describe('commande annulée : qui, pourquoi, et l’argent', () => {
  it('lit le résumé du serveur en priorité', () => {
    const info = cancellationInfo({
      ...base,
      cancellation: {
        by: 'RESTAURANT',
        reason: 'Rupture de poisson',
        refunds: [{ status: 'COMPLETED', amountXof: 4000, settledAt: '2026-11-02T10:00:00Z' }],
      },
    });
    expect(info).toMatchObject({ expired: false, by: 'RESTAURANT', reason: 'Rupture de poisson' });
    expect(info.money).toEqual({ state: 'refunded', amountXof: 4000, at: '2026-11-02T10:00:00Z' });
  });

  it('se rabat sur le motif brut sans le résumé du serveur', () => {
    const info = cancellationInfo({ ...base, cancellationReason: 'customer_cancel: Annulée par le client' });
    expect(info.by).toBe('CUSTOMER');
    expect(info.reason).toBe('Annulée par le client');
    // Payée, aucun remboursement créé : il est à venir.
    expect(info.money.state).toBe('awaiting');
  });

  it('remboursement en cours, refusé, espèces, rien débité', () => {
    const pending = cancellationInfo({ ...base, cancellation: { by: 'MALAW', reason: null, refunds: [{ status: 'PENDING', amountXof: 2500, createdAt: 'x' }] } });
    expect(pending.money).toMatchObject({ state: 'pending', amountXof: 2500 });
    const rejected = cancellationInfo({ ...base, cancellation: { by: 'MALAW', reason: null, refunds: [{ status: 'REJECTED', amountXof: 2500 }] } });
    expect(rejected.money.state).toBe('rejected');
    expect(cancellationInfo({ ...base, paymentMethod: 'CASH', paymentStatus: 'PENDING' }).money.state).toBe('cash');
    expect(cancellationInfo({ ...base, paymentStatus: 'FAILED', cancellationReason: 'Payment initiation failed' }))
      .toMatchObject({ by: 'PAYMENT', reason: null, money: { state: 'not_charged' } });
  });

  it('commande expirée : pas d’auteur', () => {
    const info = cancellationInfo({ ...base, status: 'READY_FOR_PICKUP', archivedAt: '2026-11-02T10:00:00Z', paymentStatus: 'REFUNDED' });
    expect(info).toMatchObject({ expired: true, by: null, reason: null, money: { state: 'refunded', amountXof: 4000 } });
  });
});
