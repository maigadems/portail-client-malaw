import { registerRootComponent } from 'expo';

import { mountFrame, shouldShowFrame } from './webFrame';

// Version web sur grand écran : l'app s'affiche dans un cadre d'iPhone 14 Pro
// (voir webFrame.js). Sur un écran étroit, elle prend toute la fenêtre.
if (shouldShowFrame()) {
  mountFrame();
} else {
  // registerRootComponent calls AppRegistry.registerComponent('main', () => App);
  // It also ensures that whether you load the app in Expo Go or in a native build,
  // the environment is set up appropriately
  registerRootComponent(require('./App').default);
}
