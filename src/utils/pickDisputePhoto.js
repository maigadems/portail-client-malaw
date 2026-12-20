import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { tr } from '../i18n/tr';

/** Largeur maximale envoyée : assez pour lire une étiquette, léger en 3G. */
const MAX_WIDTH = 1280;

/**
 * Photo jointe à une réclamation, prise sur le moment ou choisie dans la
 * galerie. Réduite à 1280 px de large en JPEG, renvoyée en data-URL prête pour
 * POST /uploads/image (kind: dispute), avec l'URI locale pour l'aperçu.
 * Renvoie null si l'utilisateur annule.
 *
 * @param {'camera'|'library'} source
 * @returns {Promise<{ dataUrl: string, previewUri: string } | null>}
 */
export async function pickDisputePhoto(source) {
  const fromCamera = source === 'camera';
  const perm = fromCamera
    ? await ImagePicker.requestCameraPermissionsAsync()
    : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    throw new Error(
      fromCamera
        ? tr('Autorisez l’accès à l’appareil photo pour photographier le problème.')
        : tr('Autorisez l’accès à vos photos pour joindre une photo.'),
    );
  }

  const options = { mediaTypes: ['images'], quality: 1 };
  const picked = fromCamera
    ? await ImagePicker.launchCameraAsync(options)
    : await ImagePicker.launchImageLibraryAsync(options);
  if (picked.canceled || !picked.assets?.length) return null;

  const asset = picked.assets[0];
  const resize = asset.width && asset.width > MAX_WIDTH ? [{ resize: { width: MAX_WIDTH } }] : [];
  const out = await ImageManipulator.manipulateAsync(asset.uri, resize, {
    compress: 0.7,
    format: ImageManipulator.SaveFormat.JPEG,
    base64: true,
  });
  return { dataUrl: `data:image/jpeg;base64,${out.base64}`, previewUri: out.uri };
}
