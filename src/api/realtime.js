import { io } from 'socket.io-client';
import { API_URL, api, getToken } from './client';
import { onSessionCleared, onSessionExpired } from './sessionEvents';

/**
 * Temps réel (WebSocket) — le backend pousse sur la room d'une commande à la
 * fois son statut (`order:<id>:status`) et la position du livreur
 * (`delivery:<id>:location`), voir realtime/orders.gateway.ts.
 *
 * Le polling reste en filet de sécurité (réseau instable, canal bloqué par un
 * proxy) mais le temps réel rend la mise à jour instantanée. Sans l'écoute de
 * la position, le client voyait un livreur figé jusqu'à une minute, puis un
 * saut : les coordonnées ne remontaient que par le rechargement HTTP.
 */
const ORIGIN = API_URL.replace(/\/api\/?$/, '');

/** Tentatives de réouverture après un refus du serveur, avant d'abandonner au sondage. */
const MAX_AUTH_RECOVERIES = 3;

let socket = null;
let authRecoveries = 0;

/**
 * Connexion partagée, authentifiée par le JWT de la session.
 *
 * Le jeton est relu à CHAQUE handshake (`auth` en fonction) : figé à la
 * création, il expirait au bout de 30 minutes et toute reconnexion
 * ultérieure — après une simple coupure réseau — était refusée. Le suivi
 * retombait alors sur le sondage sans que rien ne le signale.
 */
async function getSocket() {
  if (!(await getToken())) return null;
  if (socket) {
    if (!socket.connected && !socket.active) socket.connect();
    return socket;
  }

  socket = io(`${ORIGIN}/realtime`, {
    // `polling` en repli : certains réseaux mobiles et proxys bloquent les
    // websockets. Mieux vaut un canal dégradé que pas de canal du tout.
    transports: ['websocket', 'polling'],
    auth: (cb) => {
      getToken()
        .then((token) => cb({ token }))
        .catch(() => cb({}));
    },
    reconnection: true,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
  });

  socket.on('connect', () => {
    authRecoveries = 0;
  });

  // Le serveur coupe la connexion quand le jeton est refusé (expiré). Dans
  // ce cas précis, socket.io ne se reconnecte jamais de lui-même : on fait
  // renouveler le jeton par la couche HTTP (un appel authentifié suffit à
  // déclencher le refresh), puis on rouvre.
  socket.on('disconnect', (reason) => {
    if (reason !== 'io server disconnect' || authRecoveries >= MAX_AUTH_RECOVERIES) return;
    authRecoveries += 1;
    const s = socket;
    api('/auth/me', { retry: false })
      .then(() => {
        if (s && s === socket && !s.connected) s.connect();
      })
      .catch(() => {
        // Hors ligne ou session perdue : le sondage de OrderContext prend le
        // relais, et l'invite de reconnexion s'affiche si besoin.
      });
  });

  return socket;
}

/**
 * Ferme le canal — à appeler à la déconnexion. Sans cela le socket reste
 * ouvert avec l'ancien jeton jusqu'à ce que le serveur le coupe.
 */
export function closeRealtime() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
  authRecoveries = 0;
}

// Toute fin de session (déconnexion, expiration) ferme le canal, y compris
// quand elle ne passe pas par logout().
onSessionCleared(closeRealtime);
onSessionExpired(closeRealtime);

/**
 * S'abonne à une commande.
 *
 * `onStatusChange` est volontairement appelé sans charge utile : l'appelant
 * doit recharger la commande depuis l'API, qui reste la source de vérité.
 * `onLocation` reçoit en revanche directement la position, car c'est une
 * donnée d'affichage sans conséquence métier et la recharger n'apporterait
 * rien qu'un délai.
 *
 * @param {string} orderId
 * @param {() => void} onStatusChange appelé à chaque changement de statut
 * @param {(pos: {latitude:number, longitude:number, accuracy?:number, timestamp?:string}) => void} [onLocation]
 * @returns {() => void} fonction de désabonnement
 */
export function subscribeToOrder(orderId, onStatusChange, onLocation) {
  let cancelled = false;
  let cleanup = () => {};

  (async () => {
    const s = await getSocket();
    if (!s || cancelled) return;

    const statusEvent = `order:${orderId}:status`;
    const locationEvent = `delivery:${orderId}:location`;

    const handleStatus = () => onStatusChange();
    const handleLocation = (pos) => {
      if (pos && onLocation) onLocation(pos);
    };

    const join = () => s.emit('subscribe_order', { orderId });
    if (s.connected) join();
    s.on('connect', join);
    s.on(statusEvent, handleStatus);
    s.on(locationEvent, handleLocation);

    cleanup = () => {
      s.off(statusEvent, handleStatus);
      s.off(locationEvent, handleLocation);
      s.off('connect', join);
      s.emit('unsubscribe_order', { orderId });
    };
  })();

  return () => {
    cancelled = true;
    cleanup();
  };
}
