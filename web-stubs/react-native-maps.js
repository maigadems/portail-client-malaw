/**
 * Remplaçant web de react-native-maps (qui n'existe qu'en natif) : une carte
 * Leaflet alimentée par les tuiles publiques de l'API (/geo/public/tiles),
 * les mêmes que celles de l'espace restaurant. Le token Mapbox reste sur le
 * serveur.
 *
 * Seule la partie utilisée par l'écran « Choisir l'adresse » est reprise :
 * région initiale, déplacement (onPanDrag / onRegionChange /
 * onRegionChangeComplete) et animateToRegion().
 */
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import React from 'react';

import { API_URL } from '../src/api/client';

const MIN_ZOOM = 6;
const MAX_ZOOM = 19;
// Cadre servi par l'API (voir api backend/src/geo/map-tiles.ts).
const SENEGAL_BOUNDS = L.latLngBounds([12.1, -17.8], [16.8, -11.2]);

const zoomFromDelta = (latitudeDelta) =>
  Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(Math.log2(360 / (latitudeDelta || 0.01)))));

function regionOf(map) {
  const b = map.getBounds();
  const c = map.getCenter();
  return {
    latitude: c.lat,
    longitude: c.lng,
    latitudeDelta: b.getNorth() - b.getSouth(),
    longitudeDelta: b.getEast() - b.getWest(),
  };
}

const MapView = React.forwardRef(function MapView(
  { style, initialRegion, onPress, onPanDrag, onRegionChange, onRegionChangeComplete, children },
  ref,
) {
  const elRef = React.useRef(null);
  const mapRef = React.useRef(null);
  const handlers = React.useRef({});
  handlers.current = { onPress, onPanDrag, onRegionChange, onRegionChangeComplete };

  React.useImperativeHandle(ref, () => ({
    animateToRegion: (region) => {
      const map = mapRef.current;
      if (!map || !region) return;
      map.setView([region.latitude, region.longitude], zoomFromDelta(region.latitudeDelta), { animate: true });
    },
    animateCamera: () => {},
    fitToCoordinates: () => {},
  }));

  React.useEffect(() => {
    const el = elRef.current;
    if (!el) return undefined;
    const start = initialRegion ?? { latitude: 14.6937, longitude: -17.4441, latitudeDelta: 0.02 };
    const map = L.map(el, {
      center: [start.latitude, start.longitude],
      zoom: zoomFromDelta(start.latitudeDelta),
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      maxBounds: SENEGAL_BOUNDS,
      maxBoundsViscosity: 1,
      zoomControl: true,
      attributionControl: true,
    });
    mapRef.current = map;

    L.tileLayer(`${API_URL}/geo/public/tiles/{z}/{x}/{y}`, {
      // Tuile Mapbox 512 px affichée en 256 : nette sur les écrans haute densité.
      tileSize: 256,
      minZoom: MIN_ZOOM,
      maxZoom: MAX_ZOOM,
      bounds: SENEGAL_BOUNDS,
      attribution: '© Mapbox © OpenStreetMap',
    }).addTo(map);

    map.on('click', () => handlers.current.onPress?.());
    map.on('dragstart', () => handlers.current.onPanDrag?.());
    map.on('move', () => handlers.current.onRegionChange?.(regionOf(map)));
    map.on('moveend', () => handlers.current.onRegionChangeComplete?.(regionOf(map)));

    // La carte s'ouvre dans une vue dont la taille n'est connue qu'après mise en page.
    const fix = setTimeout(() => map.invalidateSize(), 150);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => map.invalidateSize()) : null;
    ro?.observe(el);
    // Premier rapport de région, comme le fait la carte native au chargement.
    setTimeout(() => handlers.current.onRegionChangeComplete?.(regionOf(map)), 200);

    return () => {
      clearTimeout(fix);
      ro?.disconnect();
      map.remove();
      mapRef.current = null;
    };
    // La carte n'est créée qu'une fois ; les changements de région passent par animateToRegion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flat = Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : style || {};
  // Une StyleSheet.absoluteFill (objet figé ou identifiant numérique) se résout par défaut en plein cadre.
  const box = typeof flat === 'object' ? flat : {};
  return (
    <div
      ref={elRef}
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, background: '#e9efe3', zIndex: 0, isolation: 'isolate', ...box }}
    >
      {children}
    </div>
  );
});

export const Marker = () => null;
export const Polyline = () => null;
export const PROVIDER_GOOGLE = 'google';
export default MapView;
