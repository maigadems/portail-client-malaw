import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { emitSessionExpired, emitSessionCleared } from './sessionEvents';
import { messageFor } from './errors';

/**
 * Adresse de l'API.
 *
 * Surchargeable par `EXPO_PUBLIC_API_URL` (fichier `.env` à la racine de
 * l'app, voir `.env.example`) pour viser un backend local pendant le
 * développement, sans toucher au code.
 *
 * Attention sur appareil physique : « localhost » désigne le téléphone
 * lui-même, il faut l'adresse réseau de la machine de développement.
 */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'https://api.malaw.app/api';

/** Délai maximal d'une requête : au-delà, l'écran affiche une erreur au lieu d'attendre indéfiniment. */
export const DEFAULT_TIMEOUT_MS = 15000;
/** Nouvelles tentatives d'un GET après une coupure réseau ou une passerelle en panne. */
const GET_RETRIES = 2;
const RETRY_BASE_DELAY_MS = 600;
/** Statuts de passerelle : le serveur n'a pas traité la requête, la rejouer est sans risque. */
const RETRYABLE_STATUSES = new Set([502, 503, 504]);

// ---------- token & session storage ----------

/**
 * Les jetons vont dans le trousseau (iOS) / Keystore (Android) via
 * expo-secure-store : en AsyncStorage, ils se lisaient en clair sur un
 * appareil rooté ou dans une sauvegarde — et le jeton de rafraîchissement
 * vaut 30 jours d'accès au compte. Le profil (`user`), qui n'ouvre aucun
 * accès, reste en AsyncStorage.
 *
 * SecureStore n'accepte que [A-Za-z0-9._-] dans ses clés, d'où le format
 * différent des anciennes clés AsyncStorage (`LEGACY_*`), relues une fois
 * pour migrer les sessions ouvertes avant cette version.
 */
const TOKEN_KEY = 'malaw.token';
const REFRESH_KEY = 'malaw.refreshToken';
const LEGACY_TOKEN_KEY = '@malaw/token';
const LEGACY_REFRESH_KEY = '@malaw/refreshToken';
const USER_KEY = '@malaw/user';

/** Clés locales propres à un compte, effacées à la déconnexion. */
const ACCOUNT_SCOPED_KEYS = ['@malaw/cart', '@malaw/activeOrderId', '@malaw/pushToken'];
/**
 * Identifiant du dernier compte connecté. Survit à l'expiration de session :
 * à la reconnexion, on sait si c'est le même client (son panier l'attend) ou
 * un autre (le panier du précédent doit disparaître).
 */
const LAST_USER_KEY = '@malaw/lastUserId';

// SecureStore n'existe pas sur le web : on y retombe sur AsyncStorage.
const secure = Platform.OS === 'web'
  ? {
      get: (k) => AsyncStorage.getItem(k),
      set: (k, v) => AsyncStorage.setItem(k, v),
      remove: (k) => AsyncStorage.removeItem(k),
    }
  : {
      get: (k) => SecureStore.getItemAsync(k),
      set: (k, v) => SecureStore.setItemAsync(k, v),
      remove: (k) => SecureStore.deleteItemAsync(k),
    };

// Copie mémoire des jetons : chaque requête lit le jeton, et un aller-retour
// vers le trousseau à chaque appel ne sert à rien. `undefined` = pas encore lu.
let memToken;
let memRefresh;

async function readSecure(key, legacyKey) {
  const value = await secure.get(key).catch(() => null);
  if (value) return value;
  // Migration silencieuse d'une session ouverte par une version antérieure.
  const legacy = await AsyncStorage.getItem(legacyKey).catch(() => null);
  if (legacy) {
    await secure.set(key, legacy).catch(() => {});
    await AsyncStorage.removeItem(legacyKey).catch(() => {});
  }
  return legacy ?? null;
}

export async function saveSession({ token, refreshToken, user }) {
  if (token) {
    memToken = token;
    await secure.set(TOKEN_KEY, token);
  }
  if (refreshToken) {
    memRefresh = refreshToken;
    await secure.set(REFRESH_KEY, refreshToken);
  }
  if (user) {
    await AsyncStorage.setItem(USER_KEY, JSON.stringify(user));
    if (user.id) await rememberUser(user.id);
  }
}

/**
 * Un autre compte se connecte sur ce téléphone : le panier et la commande
 * suivie du précédent ne doivent pas lui être présentés. Le même compte qui
 * se reconnecte (après une expiration) retrouve, lui, son panier intact.
 */
async function rememberUser(userId) {
  const previous = await AsyncStorage.getItem(LAST_USER_KEY).catch(() => null);
  if (previous && previous !== userId) {
    await AsyncStorage.multiRemove(ACCOUNT_SCOPED_KEYS).catch(() => {});
    emitSessionCleared();
  }
  if (previous !== userId) await AsyncStorage.setItem(LAST_USER_KEY, userId).catch(() => {});
}

/**
 * Session expirée (refus du jeton de rafraîchissement) : seuls les jetons et
 * le profil partent. Le panier et la commande suivie restent : le client qui
 * se reconnecte reprend là où il en était — auparavant il perdait tout son
 * panier en plein tunnel de commande.
 */
async function expireSession() {
  memToken = null;
  memRefresh = null;
  await Promise.all([
    secure.remove(TOKEN_KEY).catch(() => {}),
    secure.remove(REFRESH_KEY).catch(() => {}),
  ]);
  await AsyncStorage.multiRemove([LEGACY_TOKEN_KEY, LEGACY_REFRESH_KEY, USER_KEY]).catch(() => {});
}

export async function getToken() {
  if (memToken === undefined) memToken = await readSecure(TOKEN_KEY, LEGACY_TOKEN_KEY);
  return memToken;
}

export async function getRefreshToken() {
  if (memRefresh === undefined) memRefresh = await readSecure(REFRESH_KEY, LEGACY_REFRESH_KEY);
  return memRefresh;
}

export async function getStoredUser() {
  const raw = await AsyncStorage.getItem(USER_KEY);
  return raw ? JSON.parse(raw) : null;
}

/**
 * Déconnexion volontaire : efface la session ET tout ce qui appartient au
 * compte sur l'appareil (panier, commande suivie, jeton push). Sans cela, un
 * second compte connecté sur le même téléphone héritait du panier du premier.
 * (L'expiration de session passe par `expireSession`, qui garde le panier.)
 */
export async function clearSession() {
  memToken = null;
  memRefresh = null;
  await Promise.all([
    secure.remove(TOKEN_KEY).catch(() => {}),
    secure.remove(REFRESH_KEY).catch(() => {}),
  ]);
  // Les trois dernières clés sont les vestiges de l'ancien mode simulation :
  // elles dorment encore sur les appareils de test et contiendraient de
  // fausses commandes. On les efface à chaque déconnexion.
  await AsyncStorage.multiRemove([
    LEGACY_TOKEN_KEY,
    LEGACY_REFRESH_KEY,
    USER_KEY,
    LAST_USER_KEY,
    ...ACCOUNT_SCOPED_KEYS,
    '@malaw/simulatedAccount',
    '@malaw/simulatedAddresses',
    '@malaw/simulatedOrders',
  ]);
  // Les contextes (panier, commande suivie) vident aussi leur état mémoire.
  emitSessionCleared();
}

/** Réservé aux tests : oublie la copie mémoire des jetons. */
export function __resetTokenCacheForTests() {
  memToken = undefined;
  memRefresh = undefined;
}

// ---------- error type ----------

/**
 * Erreur d'API.
 *
 * - `message` est TOUJOURS un texte affichable au client, dans sa langue
 *   (voir api/errors.js) : les écrans peuvent le montrer tel quel.
 * - `status` : code HTTP, 0 quand le serveur n'a pas été joint.
 * - `code` : code d'erreur stable renvoyé par l'API (ex. COUPON_EXPIRED).
 * - `kind` : 'network' | 'timeout' | 'session' | 'http'.
 * - `body` : corps brut de la réponse ; `serverMessage` : message serveur
 *   d'origine, pour les journaux uniquement.
 */
export class ApiError extends Error {
  constructor(message, status, body, { code = null, kind = 'http' } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
    this.code = code;
    this.kind = kind;
    this.serverMessage = extractServerMessage(body);
  }

  /** Vrai quand le serveur n'a pas pu être joint (réseau coupé, délai dépassé). */
  get isNetworkError() {
    return this.kind === 'network' || this.kind === 'timeout';
  }
}

function extractServerMessage(body) {
  if (!body || typeof body !== 'object') return typeof body === 'string' ? body : null;
  const msg = body.message;
  if (Array.isArray(msg)) return msg.join('\n');
  return msg || body.error || null;
}

function httpError(status, body) {
  const code = body && typeof body === 'object' && typeof body.code === 'string' ? body.code : null;
  return new ApiError(messageFor({ status, code, body }), status, body, { code });
}

function connectivityError(kind) {
  return new ApiError(messageFor({ kind }), 0, null, { kind });
}

// ---------- core fetch wrapper ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Un seul aller-retour HTTP, borné dans le temps. */
async function fetchOnce(path, { method = 'GET', body, token, headers, timeoutMs = DEFAULT_TIMEOUT_MS }) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  let res;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body: body != null ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
  } catch {
    throw connectivityError(timedOut ? 'timeout' : 'network');
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text().catch(() => '');
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }

  if (!res.ok) throw httpError(res.status, data);
  return data;
}

/**
 * Requête avec nouvelles tentatives pour les lectures.
 *
 * Seuls les GET sont rejoués : ils ne changent rien côté serveur. Une
 * écriture (POST /orders…) n'est jamais rejouée ici — sa protection contre
 * les doublons est la clé d'idempotence, gérée par l'appelant.
 */
async function rawRequest(path, options = {}) {
  const method = options.method ?? 'GET';
  const retries = method === 'GET' && options.retry !== false ? GET_RETRIES : 0;

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fetchOnce(path, options);
    } catch (e) {
      const retryable = e instanceof ApiError && (e.isNetworkError || RETRYABLE_STATUSES.has(e.status));
      if (!retryable || attempt >= retries) throw e;
      await sleep(RETRY_BASE_DELAY_MS * (attempt + 1));
    }
  }
}

let refreshing = null;

/**
 * Échange le jeton de rafraîchissement contre une nouvelle paire.
 * Un seul appel en vol : des 401 simultanés partagent le même refresh.
 */
async function refreshSession() {
  if (!refreshing) {
    refreshing = (async () => {
      const refreshToken = await getRefreshToken();
      if (!refreshToken) throw new ApiError(messageFor({ kind: 'session' }), 401, null, { kind: 'session' });
      const data = await rawRequest('/auth/refresh', { method: 'POST', body: { refreshToken } });
      await saveSession(data);
      return data.token;
    })().finally(() => { refreshing = null; });
  }
  return refreshing;
}

/**
 * Le refus de rafraîchir est-il définitif ? Oui si le serveur a examiné le
 * jeton et l'a rejeté (401/403, ou 400 sur un jeton mal formé). Non si le
 * serveur n'a simplement pas répondu (réseau, délai, 429, 5xx) : la session
 * est peut-être intacte, la détruire déconnecterait le client à chaque
 * coupure — parfois en pleine livraison.
 */
function isDefinitiveRefreshFailure(e) {
  return e instanceof ApiError && (e.kind === 'session' || [400, 401, 403].includes(e.status));
}

/**
 * Un 401 vient-il d'un jeton d'accès expiré ? Les 401 « métier » (PIN
 * incorrect, OTP invalide) portent leur propre code : rafraîchir puis
 * rejouer n'y changerait rien. Un ancien serveur sans `code` est traité
 * comme un jeton expiré.
 */
function isExpiredAccessToken(e) {
  return e instanceof ApiError && e.status === 401 && (!e.code || e.code === 'UNAUTHORIZED');
}

/**
 * Requête authentifiée. Joint le jeton d'accès s'il existe ; sur un 401 dû
 * à son expiration, le rafraîchit une fois puis rejoue la requête.
 *
 * Options : method, body, headers, timeoutMs, retry (false pour ne pas
 * rejouer un GET).
 */
export async function api(path, options = {}) {
  const token = await getToken();
  try {
    return await rawRequest(path, { ...options, token });
  } catch (e) {
    if (!token || !isExpiredAccessToken(e)) throw e;

    let newToken;
    try {
      newToken = await refreshSession();
    } catch (refreshError) {
      if (isDefinitiveRefreshFailure(refreshError)) {
        // La session est réellement perdue : invite de reconnexion claire
        // plutôt qu'un échec muet sur chaque écran. Le panier est conservé.
        await expireSession();
        emitSessionExpired();
        throw new ApiError(messageFor({ kind: 'session' }), 401, null, { kind: 'session' });
      }
      // Réseau ou serveur indisponible pendant le refresh : on garde la
      // session et on remonte l'erreur de connectivité.
      throw refreshError;
    }
    return rawRequest(path, { ...options, token: newToken });
  }
}

/** Unauthenticated request (login/signup endpoints). */
export function apiPublic(path, options = {}) {
  return rawRequest(path, options);
}
