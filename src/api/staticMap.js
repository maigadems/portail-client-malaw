import { API_URL, getToken } from './client';

/**
 * URI d'une carte statique, servie par notre API (qui relaie Mapbox).
 *
 * L'image est protégée par le même JWT que le reste de l'API : on la charge
 * donc via la forme `{ uri, headers }` acceptée par <Image> de React Native,
 * plutôt qu'une simple URL.
 *
 * Renvoie null si la session est absente — l'écran garde alors son visuel de
 * repli. Le serveur répond aussi 204 quand aucun token Mapbox n'est
 * configuré, ce que <Image> traite comme un échec de chargement (onError).
 */
export async function staticMapUri({
  latitude,
  longitude,
  toLatitude,
  toLongitude,
  width = 640,
  height = 320,
  zoom,
  // Suivi de commande : position du livreur (3ᵉ repère), tracé de
  // l'itinéraire (polyline renvoyée par /geo/route) et repères illustrés.
  viaLatitude,
  viaLongitude,
  polyline,
  labeled = false,
  // Marges du cadrage automatique : { top, right, bottom, left } en points.
  padding,
}) {
  if (latitude == null || longitude == null) return null;
  const token = await getToken();
  if (!token) return null;

  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    width: String(width),
    height: String(height),
  });
  if (toLatitude != null && toLongitude != null) {
    params.set('toLatitude', String(toLatitude));
    params.set('toLongitude', String(toLongitude));
  }
  if (zoom != null) params.set('zoom', String(zoom));
  if (viaLatitude != null && viaLongitude != null) {
    params.set('viaLatitude', String(viaLatitude));
    params.set('viaLongitude', String(viaLongitude));
  }
  if (polyline) params.set('polyline', polyline);
  if (labeled) params.set('labeled', 'true');
  if (padding) {
    const p = [padding.top, padding.right, padding.bottom, padding.left]
      .map((v) => Math.max(0, Math.min(999, Math.round(v ?? 0))));
    params.set('padding', p.join(','));
  }

  return {
    uri: `${API_URL}/geo/static-map?${params}`,
    headers: { Authorization: `Bearer ${token}` },
  };
}
