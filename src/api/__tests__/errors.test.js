import { messageFor, setErrorLanguage } from '../errors';

afterEach(() => setErrorLanguage('fr'));

describe('messageFor', () => {
  it('traduit un code connu', () => {
    expect(messageFor({ status: 400, code: 'RESTAURANT_CLOSED' })).toBe(
      'Ce restaurant est fermé pour le moment.',
    );
  });

  it('insère le montant minimum d’un code promo', () => {
    expect(messageFor({ status: 400, code: 'COUPON_MIN_ORDER', body: { minOrder: 2500 } })).toBe(
      'Ce code est valable à partir de 2 500 FCFA d’achat.',
    );
  });

  it('retombe sur le statut quand le code est inconnu ou absent (ancien serveur)', () => {
    expect(messageFor({ status: 404, code: 'SOMETHING_NEW' })).toBe('Élément introuvable.');
    expect(messageFor({ status: 503 })).toBe('Le service rencontre un problème. Réessayez plus tard.');
    expect(messageFor({ status: 418 })).toBe('Une erreur est survenue. Réessayez.');
  });

  it('n’affiche jamais un message serveur anglais', () => {
    const msg = messageFor({ status: 400, body: { message: 'Restaurant is currently closed' } });
    expect(msg).not.toMatch(/Restaurant is/);
  });

  it('reprend le message serveur rédigé pour le client quand l’app est en français', () => {
    const body = { message: 'Vous avez une commande en cours. Attendez sa livraison…' };
    expect(messageFor({ status: 400, code: 'ACCOUNT_DELETE_BLOCKED', body })).toBe(body.message);
    setErrorLanguage('en');
    expect(messageFor({ status: 400, code: 'ACCOUNT_DELETE_BLOCKED', body })).toBe(
      'Your account cannot be deleted right now.',
    );
  });

  it('distingue réseau, délai et session', () => {
    expect(messageFor({ kind: 'network' })).toMatch(/joindre le serveur/);
    expect(messageFor({ kind: 'timeout' })).toMatch(/trop de temps/);
    expect(messageFor({ kind: 'session' })).toMatch(/session a expiré/);
  });

  it('suit la langue de l’app', () => {
    setErrorLanguage('en');
    expect(messageFor({ status: 400, code: 'COUPON_EXPIRED' })).toBe('This promo code has expired.');
  });
});
