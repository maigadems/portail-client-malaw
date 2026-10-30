import { EN } from './en';

/**
 * Traduction « le texte français est la clé ».
 *
 * Pourquoi ce mécanisme en plus de `translations.js` (`t.section.cle`) :
 * c'est le moins coûteux pour traduire les textes écrits en dur dans les
 * écrans. Envelopper `'Récapitulatif'` dans `tr('Récapitulatif')` suffit —
 * pas de clé à inventer, le code reste lisible en français, et l'anglais
 * vit dans un seul dictionnaire (`en.js`). Un texte sans traduction
 * s'affiche en français : rien ne casse.
 *
 * Le test `i18n/__tests__/tr.test.js` liste tout `tr('…')` dont le texte
 * manque dans `en.js` : ajouter un texte sans sa traduction fait échouer
 * `npm test`.
 *
 * Variables : `tr('Payer {amount} FCFA', { amount: '6 500' })`.
 */

let currentLang = 'fr';

/** Appelé par LanguageProvider à chaque rendu (langue courante). */
export function setTrLanguage(lang) {
  currentLang = lang === 'en' ? 'en' : 'fr';
}

export function tr(text, vars) {
  const out = (currentLang === 'en' && EN[text]) || text;
  if (!vars) return out;
  return out.replace(/\{(\w+)\}/g, (m, name) => (vars[name] != null ? String(vars[name]) : m));
}

/**
 * Locale des dates et heures : `fr-FR` ou `en-GB` selon la langue de l'app.
 * Les écrans formataient toujours en `fr-FR`, même en anglais.
 */
export function dateLocale() {
  return currentLang === 'en' ? 'en-GB' : 'fr-FR';
}

// Dans un composant, utiliser `useTr()` (context/LanguageContext.js) : il
// abonne le composant à la langue pour qu'il se redessine au changement.
