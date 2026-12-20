import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { onSessionCleared } from '../api/sessionEvents';
import { cartPayload, quoteOrder } from '../api/orders';

/**
 * Panier partagé sur tout le tunnel de commande :
 * DetailRestaurant/DetailPlat → Panier → Adresse → Paiement → Récap → Confirmation.
 *
 * Règle (imposée par le backend) : une commande = un seul restaurant.
 * Ajouter un article d'un autre restaurant remplace le panier.
 *
 * Le panier est persisté sur l'appareil. Sans cela, un appel reçu pendant
 * que le client choisit son adresse — ou simplement Android qui récupère la
 * mémoire — lui faisait perdre sa sélection entière et le renvoyait au
 * début. Seul le contenu du panier est conservé ; l'adresse et le moyen de
 * paiement sont redemandés, ce sont des choix de dernière minute.
 */
const CART_KEY = '@malaw/cart';

const CartContext = createContext(null);

export function CartProvider({ children }) {
  const [restaurant, setRestaurant] = useState(null); // carte restaurant (id, name, deliveryFee, ...)
  const [items, setItems] = useState([]); // [{ id: menuItemId, name, desc, price, qty, emoji, image, note? }]
  const [address, setAddress] = useState(null); // { id, label, line, detail? }
  const [payment, setPayment] = useState(null); // { id, api, label }
  const [notes, setNotes] = useState('');
  const [lastOrder, setLastOrder] = useState(null); // dernière commande créée
  // Frais calculés par le serveur d'après la distance restaurant → adresse
  // choisie ({ deliveryFee, distanceKm, distanceSource }), ou null tant qu'on
  // ne la connaît pas.
  const [quote, setQuote] = useState(null);
  // Code promo validé par le serveur ({ code, discountAmount, itemsTotal }).
  // Valable pour le sous-total sur lequel il a été vérifié : si le panier
  // change, il tombe (le client le réapplique, le serveur recalcule).
  const [coupon, setCoupon] = useState(null);
  // Pourboire pour le livreur (FCFA) : hors total, débité en plus. Choisi au
  // récapitulatif, il ne change pas le devis (le serveur l'ajoute à part).
  const [tip, setTipState] = useState(0);
  const setTip = (value) => setTipState(Math.max(0, Math.round(Number(value) || 0)));

  // Tant que la relecture du disque n'a pas eu lieu, on n'écrit pas : sinon
  // le premier rendu (panier vide) écraserait le panier enregistré.
  const hydrated = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(CART_KEY);
        if (raw) {
          const saved = JSON.parse(raw);
          if (Array.isArray(saved?.items) && saved.items.length > 0 && saved.restaurant) {
            setItems(saved.items);
            setRestaurant(saved.restaurant);
            if (saved.notes) setNotes(saved.notes);
          }
        }
      } catch {
        // Panier illisible (format changé, stockage corrompu) : on repart
        // d'un panier vide plutôt que de bloquer l'ouverture de l'app.
      } finally {
        hydrated.current = true;
      }
    })();
  }, []);

  // Déconnexion : le panier appartient au compte, pas au téléphone.
  useEffect(() => onSessionCleared(() => {
    setItems([]);
    setRestaurant(null);
    setAddress(null);
    setPayment(null);
    setNotes('');
    setLastOrder(null);
    setCoupon(null);
    setTipState(0);
  }), []);

  // Dès qu'une adresse est choisie, le serveur chiffre le panier entier
  // (POST /orders/quote) : nourriture, frais de service, livraison, remise,
  // total. C'est ce montant qui sera débité — l'app ne calcule plus le total
  // elle-même, sinon elle divergerait de l'API dès qu'un taux change.
  // Le devis porte la clé du panier qu'il chiffre : un devis d'un autre
  // panier (quantité changée, code retiré) n'est jamais affiché.
  //
  // Prix de la carte : ce sont déjà les prix client (marge comprise), le
  // serveur les envoie ainsi. Ce sous-total sert tant qu'aucun devis n'est là.
  const localSubtotal = useMemo(() => items.reduce((s, i) => s + i.price * i.qty, 0), [items]);
  // Un code vérifié sur un autre sous-total ne vaut plus : il est ignoré
  // (le client le réapplique, le serveur recalcule la remise). Le devis et
  // la commande portent le même code : sinon le total différerait.
  const activeCoupon = coupon && coupon.itemsTotal === localSubtotal ? coupon : null;
  const quoteKey =
    restaurant?.id && address?.id && items.length > 0
      ? JSON.stringify([
          restaurant.id,
          address.id,
          items.map((i) => [i.id, i.qty]),
          activeCoupon?.code ?? null,
        ])
      : null;
  // Redemander le devis du même panier (total refusé par le serveur, réseau
  // revenu) : le devis en cours est écarté, le bouton attend le nouveau.
  const [quoteTick, setQuoteTick] = useState(0);
  const refreshQuote = () => {
    setQuote(null);
    setQuoteTick((n) => n + 1);
  };
  useEffect(() => {
    if (!quoteKey) return undefined;
    let active = true;
    // Petit délai : taper « + » trois fois ne fait qu'un devis.
    const timer = setTimeout(() => {
      quoteOrder(
        cartPayload({ restaurant, address, items, coupon: activeCoupon }),
      )
        .then((q) => { if (active && typeof q?.total === 'number') setQuote({ ...q, key: quoteKey }); })
        .catch(() => {});
    }, 300);
    return () => { active = false; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- quoteKey résume le panier chiffré
  }, [quoteKey, quoteTick]);

  useEffect(() => {
    if (!hydrated.current) return;
    const payload = JSON.stringify({ restaurant, items, notes });
    AsyncStorage.setItem(CART_KEY, payload).catch(() => {});
  }, [restaurant, items, notes]);

  /**
   * Ajoute un article. Si le panier contient déjà des articles d'un AUTRE
   * restaurant, l'ajout est refusé (retourne `{ conflict: true, currentRestaurant }`)
   * au lieu de vider silencieusement le panier — l'appelant doit demander
   * confirmation à l'utilisateur puis rappeler avec `force: true`.
   */
  const addItem = (resto, item, qty = 1, { force = false } = {}) => {
    const hasOtherRestaurant = items.length > 0 && restaurant?.id !== resto?.id;
    if (hasOtherRestaurant && !force) {
      return { conflict: true, currentRestaurant: restaurant };
    }

    const sameResto = restaurant?.id === resto?.id;
    setItems((prev) => {
      const base = sameResto ? prev : [];
      const found = base.find((i) => i.id === item.id);
      return found
        ? base.map((i) => (i.id === item.id ? { ...i, qty: i.qty + qty, note: item.note ?? i.note } : i))
        : [...base, { ...item, qty }];
    });
    setRestaurant(resto);
    return { conflict: false };
  };

  /**
   * Ajoute plusieurs articles d'un même restaurant en une seule fois.
   *
   * `addItem` lit `items` et `restaurant` dans la fermeture de son rendu :
   * l'appeler plusieurs fois de suite dans le même cycle ne conserverait que
   * le dernier ajout. C'est le cas de la recommande, qui repose un panier
   * entier. Ici tout est calculé dans une seule mise à jour d'état.
   *
   * @param {object} resto restaurant de la commande
   * @param {Array<{item: object, qty: number}>} lines articles à poser
   */
  const addItems = (resto, lines) => {
    if (!resto || !Array.isArray(lines) || lines.length === 0) return;
    setItems(() => {
      const next = [];
      for (const { item, qty = 1 } of lines) {
        if (!item?.id) continue;
        const found = next.find((i) => i.id === item.id);
        if (found) found.qty += qty;
        else next.push({ ...item, qty });
      }
      return next;
    });
    setRestaurant(resto);
  };

  /**
   * Fait varier la quantité. Descendre à zéro retire l'article : sans cela,
   * un article ajouté par erreur ne pouvait plus être enlevé depuis le
   * panier, le bouton « − » restant bloqué à 1.
   */
  const updateQty = (id, delta) => {
    setItems((prev) =>
      prev.flatMap((i) => {
        if (i.id !== id) return [i];
        const qty = i.qty + delta;
        return qty <= 0 ? [] : [{ ...i, qty }];
      }),
    );
  };

  const removeItem = (id) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
  };

  const clearCart = () => {
    setItems([]);
    setRestaurant(null);
    setNotes('');
    setCoupon(null);
    setTipState(0);
  };

  // Devis du serveur pour CE panier, sinon rien (estimation locale).
  const serverQuote = quote && quote.key === quoteKey ? quote : null;
  const subtotal = serverQuote?.itemsTotal ?? localSubtotal;
  const serviceFee = serverQuote?.serviceFee ?? 0;
  const serviceFeePct = serverQuote?.serviceFeePct ?? null;
  // Frais réels (adresse connue), sinon l'estimation de la liste — calculée
  // d'après la distance depuis la position du client.
  const deliveryFee = serverQuote?.deliveryFee ?? restaurant?.deliveryFee ?? 0;
  const deliveryFeeExact = serverQuote != null;
  const deliveryDistanceKm = serverQuote?.distanceKm ?? null;
  const tax = serverQuote?.tax ?? 0;
  // Le devis dit si le code tient toujours (expiré entre-temps, minimum non
  // atteint…) : `couponError` pour l'écran, aucune remise dans ce cas.
  const couponError = serverQuote?.couponError ?? null;
  const discount = serverQuote ? serverQuote.discountAmount : (activeCoupon?.discountAmount ?? 0);
  // Livraison offerte par Malaw (minimum atteint, quota du mois non épuisé) :
  // `deliveryFee` reste le prix plein, la remise est déduite du total.
  const deliveryDiscount = serverQuote?.deliveryDiscount ?? 0;
  // `{ applied, minOrderXof, missingXof, remainingThisMonth, monthlyCap }` ou null.
  const freeDelivery = serverQuote?.freeDelivery ?? null;
  // Promotion du restaurant sur toute la commande (montant dès un minimum).
  const orderPromotionDiscount = serverQuote?.orderPromotionDiscount ?? 0;
  const total = serverQuote?.total ?? Math.max(0, subtotal - discount) + deliveryFee;
  // Montant envoyé à POST /orders (expectedTotal) : seulement un devis serveur.
  const quotedTotal = serverQuote?.total ?? null;
  // Ce qui sera débité : le total de la commande plus le pourboire.
  const amountToPay = total + tip;
  const pricingNotice = serverQuote?.pricingNotice ?? null;
  const itemCount = useMemo(() => items.reduce((s, i) => s + i.qty, 0), [items]);

  return (
    <CartContext.Provider
      value={{
        restaurant, items, address, payment, notes, lastOrder,
        coupon: activeCoupon, discount, couponError, pricingNotice,
        // Base sur laquelle valider un code promo (prix de la carte).
        couponBase: localSubtotal,
        subtotal, serviceFee, serviceFeePct, tax, deliveryFee, deliveryFeeExact, deliveryDistanceKm,
        deliveryDiscount, freeDelivery, orderPromotionDiscount,
        total, quotedTotal, refreshQuote, itemCount, tip, amountToPay,
        addItem, addItems, updateQty, removeItem, clearCart,
        setAddress, setPayment, setNotes, setLastOrder, setCoupon, setTip,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  return useContext(CartContext);
}
