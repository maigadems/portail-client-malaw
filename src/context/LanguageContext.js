import React, { createContext, useContext, useState, useEffect } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { translations } from '../constants/translations';
import { setErrorLanguage } from '../api/errors';
import { setTrLanguage, tr } from '../i18n/tr';

const STORAGE_KEY = '@malaw_language';

const LanguageContext = createContext({
  lang: 'fr',
  t: translations.fr,
  setLang: () => {},
});

export function LanguageProvider({ children }) {
  const [lang, setLangState] = useState('fr');

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY).then(value => {
      if (value === 'fr' || value === 'en') setLangState(value);
    });
  }, []);

  // Les messages d'erreur naissent dans la couche réseau, et `tr()` est aussi
  // appelé hors de React (api/restaurants.js…) : on leur transmet la langue
  // courante. Pendant le rendu, et non dans un effet, pour que les enfants
  // qui se redessinent lisent déjà la nouvelle langue.
  setErrorLanguage(lang);
  setTrLanguage(lang);

  const setLang = (newLang) => {
    setLangState(newLang);
    AsyncStorage.setItem(STORAGE_KEY, newLang);
  };

  return (
    <LanguageContext.Provider value={{ lang, t: translations[lang], setLang }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLang() {
  return useContext(LanguageContext);
}

/**
 * `const tr = useTr();` puis `tr('Texte français')` — voir i18n/tr.js.
 * Lire le contexte abonne le composant à la langue : il se redessine quand
 * l'utilisateur en change.
 */
export function useTr() {
  useContext(LanguageContext);
  return tr;
}
