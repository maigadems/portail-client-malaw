import { translations } from '../translations';

/** Liste des chemins de clés feuilles : « tracking.payNow », « errors.codes.OTP_INVALID »… */
function leafPaths(obj, prefix = '') {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value && typeof value === 'object' && !Array.isArray(value) ? leafPaths(value, path) : [path];
  });
}

describe('traductions', () => {
  it('ont exactement les mêmes clés en français et en anglais', () => {
    const fr = leafPaths(translations.fr).sort();
    const en = leafPaths(translations.en).sort();
    expect(en.filter((k) => !fr.includes(k))).toEqual([]);
    expect(fr.filter((k) => !en.includes(k))).toEqual([]);
  });

  it('traduisent tous les codes d’erreur publiés par l’API', () => {
    // Miroir de api backend/src/common/errors.ts (codes destinés aux clients).
    const clientFacing = [
      'VALIDATION_FAILED', 'INVALID_CREDENTIALS', 'ACCOUNT_EXISTS', 'ACCOUNT_NOT_FOUND',
      'OTP_NOT_PENDING', 'OTP_EXPIRED', 'OTP_INVALID', 'OTP_TOO_MANY_ATTEMPTS', 'OTP_RATE_LIMITED',
      'PIN_NOT_SET', 'PIN_INCORRECT', 'PIN_UNCHANGED', 'ALREADY_FAVORITE', 'ADDRESS_NOT_FOUND',
      'RESTAURANT_NOT_FOUND', 'RESTAURANT_CLOSED', 'MENU_ITEMS_UNAVAILABLE', 'ORDER_NOT_FOUND',
      'ORDER_NOT_CANCELLABLE', 'ORDER_NOT_PAYABLE', 'COUPON_NOT_FOUND', 'COUPON_NOT_ACTIVE_YET',
      'COUPON_EXPIRED', 'COUPON_LIMIT_REACHED', 'COUPON_MIN_ORDER', 'COUPON_ALREADY_USED',
      'ORDER_NOT_DELIVERED', 'ALREADY_REVIEWED', 'NOT_ORDER_PARTY', 'DISPUTE_ALREADY_OPEN',
      'ACCOUNT_DELETE_BLOCKED', 'PAYMENT_METHOD_NOT_ALLOWED', 'PAYMENT_SIMULATION_DISABLED',
      'ADDRESS_IN_USE', 'PRICE_CHANGED', 'APP_UPDATE_REQUIRED',
    ];
    for (const code of clientFacing) {
      expect(translations.fr.errors.codes[code]).toEqual(expect.any(String));
    }
  });
});
