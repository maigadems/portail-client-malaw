/**
 * Montant réellement débité pour une commande : son total plus le pourboire
 * du livreur, payé en même temps mais tenu hors du total. C'est aussi ce qui
 * est remboursé si la commande est annulée.
 */
export function paidAmount(order) {
  return (order?.total ?? 0) + Math.max(0, order?.tipXof ?? 0);
}
