/**
 * Les catégories (« postiches ») cochées côté restaurant, notées côté API et
 * filtrées côté client doivent être EXACTEMENT les mêmes : un libellé qui
 * diffère d'une lettre (« Pizza » / « PIZZA ») ferait disparaître un plat du
 * filtre sans la moindre erreur. Ce test compare les quatre copies de la liste.
 */
import { POSTICHES as CLIENT } from '../constants/postiches';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const COPIES = {
  api: 'api backend/src/restaurants/postiches.constants.ts',
  restaurant: 'portail-restaurant/src/constants/postiches.ts',
  admin: 'portail-admin/src/constants/postiches.ts',
};

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const parse = (src) => {
  const block = src.match(/POSTICHES\s*=\s*\[([\s\S]*?)\]/)[1];
  return [...block.matchAll(/^\s*'([^']+)'/gm)].map((m) => m[1]);
};

describe('catégories partagées restaurant / API / admin / client', () => {
  for (const [name, rel] of Object.entries(COPIES)) {
    it(`${name} : même liste, même ordre que le client`, () => {
      expect(parse(read(rel))).toEqual(CLIENT);
    });
  }

  it('chaque catégorie a sa photo et son pictogramme côté client', () => {
    const tiles = read('portail-client/src/components/CategoryTiles.js');
    for (const p of CLIENT) {
      const key = /^[A-Za-z]+$/.test(p) ? `${p}:` : `'${p}':`;
      // une occurrence dans les photos, une dans les pictogrammes
      expect(tiles.split(key).length - 1).toBeGreaterThanOrEqual(2);
    }
  });
});
