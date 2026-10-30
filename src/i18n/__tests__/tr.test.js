/**
 * Garde-fou de traduction : tout `tr('…')` du code doit avoir son anglais
 * dans `i18n/en.js`. Le message d'échec liste les textes manquants, prêts
 * à copier dans le dictionnaire.
 */
const fs = require('fs');
const path = require('path');

const { EN } = require('../en');
const { tr, setTrLanguage } = require('../tr');

const SRC = path.join(__dirname, '..', '..');

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sourceFiles(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}

/** Textes littéraux passés à tr() : tr('…'), tr("…") ou tr(`…`) sans interpolation. */
function trCalls() {
  const found = new Map();
  const re = /\btr\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g;
  for (const file of sourceFiles(SRC)) {
    // Sans les commentaires : les exemples de la documentation ne sont pas
    // des textes de l'app.
    const code = fs
      .readFileSync(file, 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    for (const m of code.matchAll(re)) {
      // Littéral JS → texte réel (\' et \n notamment).
      const text = m[2].replace(/\\(['"`\\])/g, '$1').replace(/\\n/g, '\n');
      found.set(text, path.relative(SRC, file));
    }
  }
  return found;
}

afterEach(() => setTrLanguage('fr'));

describe('tr()', () => {
  it('rend le français par défaut et l’anglais quand il est choisi', () => {
    const [text] = Object.keys(EN);
    if (!text) return;
    expect(tr(text)).toBe(text);
    setTrLanguage('en');
    expect(tr(text)).toBe(EN[text]);
  });

  it('retombe sur le français sans traduction et remplit les variables', () => {
    setTrLanguage('en');
    expect(tr('Texte jamais traduit {n}', { n: 3 })).toBe('Texte jamais traduit 3');
  });

  it('a une traduction anglaise pour chaque texte du code', () => {
    const missing = [...trCalls()]
      .filter(([text]) => !(text in EN))
      .map(([text, file]) => `  ${JSON.stringify(text)}: '',   // ${file}`);
    expect(missing).toEqual([]);
  });

  it('ne garde pas de traduction orpheline dans le dictionnaire', () => {
    const used = trCalls();
    expect(Object.keys(EN).filter((k) => !used.has(k))).toEqual([]);
  });
});
