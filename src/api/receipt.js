import { paidAmount } from './paidAmount';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { paymentLabelFor } from '../constants/payments';

/**
 * Reçu d'une commande livrée, généré sur le téléphone (expo-print) puis
 * proposé via la feuille de partage : enregistrer dans Fichiers, envoyer
 * par WhatsApp ou e-mail…
 *
 * Tout vient de la commande telle que le serveur l'a renvoyée : aucun
 * montant n'est recalculé ici.
 */

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const xof = (n) => `${(n ?? 0).toLocaleString('fr-FR')} FCFA`;

/** Numéro affiché au client — le même partout (fiche, reçu, réclamation). */
export function orderNumber(order) {
  return String(order?.id ?? '').slice(-8).toUpperCase();
}

export function buildReceiptHtml(order) {
  const date = order?.deliveredAt ?? order?.createdAt;
  const when = date
    ? new Date(date).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })
    : '';
  const lines = (order?.items ?? [])
    .map(
      (i) =>
        `<tr><td>${i.quantity}× ${esc(i.name)}</td><td class="r">${xof(i.subtotal ?? (i.unitPrice ?? 0) * (i.quantity ?? 0))}</td></tr>`,
    )
    .join('');
  const discount = order?.discountAmount > 0
    ? `<tr><td>Réduction</td><td class="r">−${xof(order.discountAmount)}</td></tr>`
    : '';
  const address = order?.deliveryAddress?.line ? `<p class="muted">Livrée à : ${esc(order.deliveryAddress.line)}</p>` : '';

  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8" />
<style>
  body { font-family: -apple-system, Roboto, Helvetica, Arial, sans-serif; color: #1B1C1A; padding: 32px; }
  h1 { color: #012D1D; font-size: 26px; margin: 0 0 4px; }
  .muted { color: #717973; font-size: 12px; margin: 2px 0; }
  table { width: 100%; border-collapse: collapse; margin-top: 24px; font-size: 14px; }
  td { padding: 8px 0; border-bottom: 1px solid #EAE8E4; }
  .r { text-align: right; white-space: nowrap; }
  .total td { border-bottom: none; font-weight: 700; font-size: 18px; color: #012D1D; padding-top: 14px; }
  .brand { color: #795900; font-weight: 700; letter-spacing: 1px; font-size: 12px; }
</style></head>
<body>
  <p class="brand">MALAW · REÇU</p>
  <h1>${esc(order?.restaurant?.name ?? 'Commande')}</h1>
  <p class="muted">Commande N° ${esc(orderNumber(order))}${when ? ` · ${esc(when)}` : ''}</p>
  ${address}
  <table>
    ${lines}
    <tr><td>Sous-total</td><td class="r">${xof(order?.itemsTotal)}</td></tr>
    ${order?.serviceFeeXof > 0 ? `<tr><td>Frais de service</td><td class="r">${xof(order.serviceFeeXof)}</td></tr>` : ''}
    <tr><td>Livraison</td><td class="r">${xof(order?.deliveryFee)}</td></tr>
    ${order?.deliveryDiscountXof > 0 ? `<tr><td>Livraison offerte</td><td class="r">−${xof(order.deliveryDiscountXof)}</td></tr>` : ''}
    ${order?.restaurantPromoClientXof > 0 ? `<tr><td>Promotion du restaurant</td><td class="r">−${xof(order.restaurantPromoClientXof)}</td></tr>` : ''}
    ${order?.taxXof > 0 ? `<tr><td>Taxe</td><td class="r">${xof(order.taxXof)}</td></tr>` : ''}
    ${discount}
    ${order?.tipXof > 0 ? `<tr><td>Pourboire pour le livreur</td><td class="r">${xof(order.tipXof)}</td></tr>` : ''}
    <tr class="total"><td>Total payé · ${esc(paymentLabelFor(order?.paymentMethod))}</td><td class="r">${xof(paidAmount(order))}</td></tr>
  </table>
</body></html>`;
}

/** Génère le PDF et ouvre la feuille de partage. Lève en cas d'échec. */
export async function shareReceipt(order) {
  const { uri } = await Print.printToFileAsync({ html: buildReceiptHtml(order) });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      UTI: 'com.adobe.pdf',
      dialogTitle: `Reçu ${orderNumber(order)}`,
    });
  } else {
    // Pas de feuille de partage (web) : on ouvre l'impression à la place.
    await Print.printAsync({ uri });
  }
}
