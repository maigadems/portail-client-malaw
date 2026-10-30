/* global jest */
const { configure } = require('@testing-library/react-native');

// Les écrans attendent plusieurs lectures asynchrones (stockage, réseau
// simulé) : la seconde par défaut de findBy*/waitFor ne suffit pas quand
// toutes les suites tournent en parallèle sur une machine chargée.
configure({ asyncUtilTimeout: 8000 });
jest.setTimeout(20000);
