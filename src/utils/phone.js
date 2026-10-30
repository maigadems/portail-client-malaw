/**
 * Numéro de mobile sénégalais saisi librement → format international, ou
 * null s'il n'en est pas un.
 *
 * Un mobile sénégalais compte 9 chiffres et commence par 7. Les écrans
 * acceptaient jusqu'ici n'importe quelle suite d'au moins 8 chiffres : un
 * numéro amputé d'un chiffre partait au serveur, et l'OTP vers un numéro
 * inexistant.
 *
 * Accepte : « 77 123 45 67 », « 771234567 », « +221 77… », « 00221 77… ».
 */
export function normalizeSenegalPhone(input) {
  let digits = String(input ?? '').replace(/\D/g, '');
  if (digits.startsWith('00221')) digits = digits.slice(5);
  else if (digits.startsWith('221') && digits.length === 12) digits = digits.slice(3);
  return /^7\d{8}$/.test(digits) ? `+221${digits}` : null;
}
