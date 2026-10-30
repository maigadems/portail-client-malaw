// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', '.expo/*', '.expo-export-check/*', 'node_modules/*'],
  },
  {
    files: ['src/**/__tests__/**/*.js'],
    languageOptions: {
      globals: {
        jest: 'readonly',
        describe: 'readonly',
        it: 'readonly',
        expect: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        __dirname: 'readonly',
      },
    },
  },
  {
    rules: {
      // Règle pensée pour le HTML : en React Native, une apostrophe dans du
      // texte JSX ne pose aucun problème — et l'UI est en français.
      'react/no-unescaped-entities': 'off',
      // Règles du React Compiler. Elles signalent surtout le motif standard
      // `useRef(new Animated.Value(0)).current` et des setState en effet qui
      // fonctionnent : avertissement plutôt qu'erreur, pour que le lint
      // bloque sur les vrais défauts sans imposer de réécrire les écrans.
      'react-hooks/refs': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
    },
  },
]);
