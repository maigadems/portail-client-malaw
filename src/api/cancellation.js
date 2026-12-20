import { isOnlinePayment } from '../constants/payments';
import { paidAmount } from './paidAmount';

/**
 * Résumé d'une commande annulée (ou expirée) pour la page dédiée : qui l'a
 * annulée, pourquoi, et où en est l'argent du client.
 *
 * Source principale : `order.cancellation` (GET /orders/:id, client
 * seulement). Tant que le serveur ne l'expose pas, on se rabat sur le motif
 * brut (« customer_cancel: … ») et sur `paymentStatus`.
 */

const PREFIX_BY = {
  customer: 'CUSTOMER',
  restaurant_owner: 'RESTAURANT',
  admin: 'MALAW',
};

function fallbackBy(reason) {
  const m = /^([a-z_]+)_cancel\b/i.exec(reason ?? '');
  if (m) return PREFIX_BY[m[1].toLowerCase()] ?? 'MALAW';
  if (/payment/i.test(reason ?? '')) return 'PAYMENT';
  return null;
}

function cleanReason(reason) {
  const raw = String(reason ?? '').replace(/^[a-z_]+_cancel:?\s*/i, '').trim();
  if (!raw || raw === 'Cancelled' || /payment/i.test(raw)) return null;
  return raw;
}

/**
 * @returns {{
 *   expired: boolean,
 *   by: 'CUSTOMER'|'RESTAURANT'|'MALAW'|'PAYMENT'|null,
 *   reason: string|null,
 *   money: { state: 'not_charged'|'cash'|'awaiting'|'pending'|'refunded'|'rejected', amountXof: number, at: string|null },
 * }}
 */
export function cancellationInfo(order) {
  const expired = !!order?.archivedAt && order?.status !== 'CANCELLED';
  const server = order?.cancellation ?? null;
  const by = expired ? null : (server?.by ?? fallbackBy(order?.cancellationReason));
  const reason = expired ? null : (server ? server.reason : cleanReason(order?.cancellationReason));

  // Pourboire compris : il a été débité et il est remboursé avec la commande.
  const total = paidAmount(order);
  const refunds = server?.refunds ?? [];
  const latest = refunds[0] ?? null;
  let money;
  if (latest) {
    const state = latest.status === 'COMPLETED'
      ? 'refunded'
      : (latest.status === 'REJECTED' || latest.status === 'FAILED') ? 'rejected' : 'pending';
    const paid = refunds.filter((r) => r.status === 'COMPLETED').reduce((n, r) => n + r.amountXof, 0);
    money = {
      state,
      amountXof: state === 'refunded' ? paid : latest.amountXof,
      at: latest.settledAt ?? latest.createdAt ?? null,
    };
  } else if (order?.paymentStatus === 'REFUNDED') {
    money = { state: 'refunded', amountXof: total, at: null };
  } else if (!isOnlinePayment(order?.paymentMethod)) {
    money = { state: 'cash', amountXof: 0, at: null };
  } else if (order?.paymentStatus === 'PAID') {
    // Payée puis annulée, sans remboursement encore créé : le service client
    // le déclenche (versement manuel, comme les retraits).
    money = { state: 'awaiting', amountXof: total, at: null };
  } else {
    money = { state: 'not_charged', amountXof: 0, at: null };
  }

  return { expired, by, reason, money };
}
