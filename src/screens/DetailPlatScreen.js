import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated, Dimensions, Image, Share,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { Alert } from '../components/AppAlert';
import { getRestaurant, toRestaurantCard, toMenuItemCard, shortAddress } from '../api/restaurants';
import { platShareLink, goBackOrHome } from '../utils/shareLink';
import { useTr } from '../context/LanguageContext';
import DataUnavailable from '../components/DataUnavailable';
import { useFavoriteDishes } from '../hooks/useFavoriteDishes';

const { height } = Dimensions.get('window');

export default function DetailPlatScreen({ navigation, route }) {
  const tr = useTr();
  const C = useColors();
  const S = styles(C);
  const { t } = useLang();
  const insets = useSafeAreaInsets();
  // Ouverture normale (depuis DetailRestaurant/Recherche) : le plat et son
  // restaurant arrivent déjà en mémoire. Ouverture par lien partagé
  // (malaw://plat/:restaurantId/:itemId) : seuls des id arrivent, on
  // résout le reste ci-dessous via l'API — le seul endpoint disponible pour
  // un plat est la fiche complète de son restaurant.
  const linkIds = route?.params?.restaurantId && route?.params?.itemId
    ? { restaurantId: route.params.restaurantId, itemId: route.params.itemId }
    : null;
  // Aucun plat par défaut : un écran ouvert sans paramètre affiche une
  // erreur, il n'invente pas un plat qui n'existe pas au catalogue.
  const [item, setItem] = useState(route?.params?.item ?? null);
  const [restaurant, setRestaurant] = useState(
    route?.params?.restaurant ?? route?.params?.item?.resto ?? null,
  );
  const [linkError, setLinkError] = useState(false);
  // Serveur injoignable : le plat existe peut-être, on ne dit pas le contraire.
  const [linkUnreachable, setLinkUnreachable] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const { addItem, itemCount, restaurant: cartRestaurant } = useCart();
  // Verrou synchrone : deux appuis rapprochés ajoutaient deux fois le plat.
  const adding = useRef(false);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  const addScale = useRef(new Animated.Value(1)).current;
  // Favori du plat : cœur plein (vert) quand il est dans mes favoris.
  const dishFavs = useFavoriteDishes(navigation);
  const [desserts, setDesserts] = useState([]);
  // Vrai une fois la carte lue : évite d'afficher la carte du restaurant le
  // temps du chargement, avant de savoir s'il a des desserts.
  const [dessertsLoaded, setDessertsLoaded] = useState(false);
  // Proportions de la photo (largeur / hauteur), lues au chargement ; 4/3 d'ici là.
  const [imageRatio, setImageRatio] = useState(4 / 3);

  useEffect(() => {
    if (!linkIds) return;
    let active = true;
    setLinkUnreachable(false);
    getRestaurant(linkIds.restaurantId)
      .then((d) => {
        if (!active) return;
        const found = d?.menu?.find((m) => m.id === linkIds.itemId);
        if (!found) { setLinkError(true); return; }
        setRestaurant(toRestaurantCard(d));
        setItem(toMenuItemCard(found));
      })
      .catch((e) => {
        if (!active) return;
        if (e?.isNetworkError) setLinkUnreachable(true);
        else setLinkError(true);
      });
    return () => { active = false; };
  }, [linkIds?.restaurantId, linkIds?.itemId, reloadKey]);

  useEffect(() => {
    let active = true;
    if (!restaurant?.id || !item?.id) return;
    getRestaurant(restaurant.id)
      .then((d) => {
        if (!active || !d?.menu?.length) return;
        const items = d.menu
          .map(toMenuItemCard)
          .filter((m) => (m.cat === 'Desserts' || m.postiches?.includes('Desserts')) && m.id !== item.id);
        setDesserts(items);
        setDessertsLoaded(true);
      })
      .catch(() => { if (active) setDessertsLoaded(true); }); // API injoignable : pas de suggestion, l'écran reste utilisable
    return () => { active = false; };
  }, [restaurant?.id, item?.id]);

  const total = (item?.price ?? 0) * qty;

  /**
   * Confirmation sur place : l'app partait d'office vers le panier au bout de
   * 0,7 s, et commander un second plat obligeait à revenir deux fois en
   * arrière. Le client reste sur la fiche ; « Voir le panier » apparaît.
   */
  const confirmAdd = () => {
    Animated.sequence([
      Animated.spring(addScale, { toValue: 0.94, useNativeDriver: true }),
      Animated.spring(addScale, { toValue: 1, useNativeDriver: true }),
    ]).start();
    setAdded(true);
    setTimeout(() => {
      setAdded(false);
      adding.current = false;
    }, 1200);
  };

  const handleAdd = () => {
    if (!restaurant || adding.current) return;
    adding.current = true;

    // Restaurant fermé : on refuse l'ajout ici plutôt qu'à la validation du
    // panier. Le client saurait sinon seulement après avoir composé toute sa
    // commande, ce qui est bien plus frustrant.
    if (restaurant.isOpen === false) {
      adding.current = false;
      const cl = t.closed;
      Alert.alert(cl.title, cl.message, [
        { text: cl.seeHours, onPress: () => navigation.navigate('DetailRestaurant', { restaurant }) },
        { text: cl.ok, style: 'cancel' },
      ]);
      return;
    }

    const result = addItem(restaurant, item, qty);
    if (result?.conflict) {
      const cc = t.cartConflict;
      Alert.alert(
        cc.title,
        cc.message.replace('{restaurant}', result.currentRestaurant?.name ?? '').replace('{newRestaurant}', restaurant.name),
        [
          { text: cc.cancel, style: 'cancel', onPress: () => { adding.current = false; } },
          {
            text: cc.confirm,
            style: 'destructive',
            onPress: () => {
              addItem(restaurant, item, qty, { force: true });
              confirmAdd();
            },
          },
        ],
      );
      return;
    }
    confirmAdd();
  };

  // Note affichée : celle du plat (moyenne des avis), à défaut celle du
  // restaurant ; null si aucune n'existe.
  const dishRating = typeof item?.rating === 'number' && item.rating > 0 ? item.rating : null;
  const restaurantRating = restaurant?.rating ? Number(restaurant.rating) : null;
  const ratingValue = dishRating ?? (Number.isFinite(restaurantRating) && restaurantRating > 0 ? restaurantRating : null);

  const handleShare = () => {
    if (!restaurant?.id || !item?.id) return;
    const link = platShareLink(restaurant.id, item.id);
    Share.share({ message: tr('{dish} chez {restaurant} sur Malaw : {link}', { dish: item.name, restaurant: restaurant.name, link }) });
  };

  // Lien partagé en cours de résolution, ou plat introuvable (supprimé,
  // restaurant injoignable) : on évite de rendre la page avec un `item` nul.
  if (!item) {
    return (
      <View style={[S.container, S.linkStateContainer, { paddingTop: insets.top }]}>
        <TouchableOpacity style={S.topBtn} onPress={() => goBackOrHome(navigation)} accessibilityRole="button" accessibilityLabel={tr('Retour')}>
          <Ionicons name="arrow-back" size={18} color={C.charcoal} />
        </TouchableOpacity>
        {linkUnreachable ? (
          <View style={S.linkStateBody}>
            <DataUnavailable onRetry={() => setReloadKey((k) => k + 1)} />
          </View>
        ) : (
        <View style={S.linkStateBody}>
          {/* Sans lien à résoudre, il n'y a rien à attendre : afficher
              « Chargement » laisserait l'écran tourner indéfiniment. */}
          <Ionicons
            name={linkError || !linkIds ? 'alert-circle-outline' : 'hourglass-outline'}
            size={40}
            color={C.placeholder}
          />
          <Text style={S.linkStateText}>
            {linkError || !linkIds ? tr('Ce plat n\'est plus disponible.') : tr('Chargement du plat…')}
          </Text>
        </View>
        )}
      </View>
    );
  }

  return (
    <View style={S.container}>
      {/* Top actions : posées sur la photo, qui occupe tout le haut de l'écran. */}
      <View style={[S.topBar, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity style={S.topBtn} onPress={() => goBackOrHome(navigation)} accessibilityRole="button" accessibilityLabel={tr('Retour')}>
          <Ionicons name="arrow-back" size={18} color={C.charcoal} />
        </TouchableOpacity>
        <View style={S.topBarTitlePill}>
          <Text style={S.topBarTitle} numberOfLines={1}>{item.name}</Text>
        </View>
        <TouchableOpacity
          style={[S.topBtn, S.topBtnGap]}
          onPress={() => dishFavs.toggle(item)}
          disabled={dishFavs.pending.includes(item.id)}
          accessibilityRole="button"
          accessibilityLabel={dishFavs.ids.has(item.id) ? tr('Retirer des favoris') : tr('Ajouter aux favoris')}
        >
          <Ionicons
            name={dishFavs.ids.has(item.id) ? 'heart' : 'heart-outline'}
            size={18}
            color={dishFavs.ids.has(item.id) ? C.favorite : C.charcoal}
          />
        </TouchableOpacity>
        <TouchableOpacity style={S.topBtn} onPress={handleShare} accessibilityRole="button" accessibilityLabel={tr('Partager')}>
          <Ionicons name="share-outline" size={18} color={C.charcoal} />
        </TouchableOpacity>
      </View>

      {/* Photo : à la largeur de l'écran et dans ses proportions d'origine —
          ni recadrée ni étirée. L'espace restant autour est rempli par la même
          photo, floutée. */}
      <View style={S.hero}>
        {item.image ? (
          <>
          {/* Fond : la même photo, floutée, qui remplit l'espace laissé
              autour de la photo nette. */}
          <Image
            source={item.image}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            blurRadius={28}
            accessibilityIgnoresInvertColors
          />
          <View style={[StyleSheet.absoluteFill, S.heroDim]} />
          <Image
            source={item.image}
            style={[S.heroImage, { aspectRatio: imageRatio }]}
            resizeMode="contain"
            onLoad={(e) => {
              const { width: w, height: h } = e.nativeEvent?.source ?? {};
              if (w > 0 && h > 0) setImageRatio(w / h);
            }}
          />
          </>
        ) : (
          <View style={S.heroPlaceholder}>
            <Ionicons name="restaurant-outline" size={80} color={C.darkGreen} style={{ opacity: 0.5 }} />
          </View>
        )}
      </View>

      {/* Tout le reste est collé au bas de l'écran, sur la photo. */}
      <View style={S.sheet}>
        <View style={S.titleBlock}>
          {/* Nom complet sur une ligne : la taille se réduit si l'écran est étroit. */}
          <Text style={S.itemName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{item.name}</Text>
          <Text style={S.itemPrice}>{total.toLocaleString()} FCFA</Text>
          {/* Note du plat ; sinon celle du restaurant ; sinon cinq étoiles. */}
          <View style={S.ratingRow} accessibilityLabel={ratingValue != null ? tr('Note : {n} sur 5', { n: ratingValue.toFixed(1) }) : tr('Cinq étoiles')}>
            {[1, 2, 3, 4, 5].map((n) => {
              const shown = ratingValue ?? 5;
              const name = shown >= n ? 'star' : shown >= n - 0.5 ? 'star-half' : 'star-outline';
              return <Ionicons key={n} name={name} size={16} color={C.activeGold} />;
            })}
            {ratingValue != null ? <Text style={S.ratingText}>{ratingValue.toFixed(1).replace('.', ',')}</Text> : null}
          </View>
        </View>
        <View style={S.metaRow}>
          <View style={S.metaChip}>
            <Ionicons name="time-outline" size={12} color={C.charcoal} />
            <Text style={S.metaChipText}>{item.time}</Text>
          </View>
        </View>
        {item.desc ? <Text style={S.description} numberOfLines={3}>{item.desc}</Text> : null}

        {/* Desserts du même restaurant ; sans dessert, la carte du restaurant
            les remplace et renvoie vers sa page. La zone garde sa hauteur. */}
        <View style={S.dessertsSection}>
          {desserts.length > 0 && (
            <>
            <Text style={S.dessertsTitle}>{tr('Desserts')}</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              {desserts.map((d) => (
                <TouchableOpacity
                  key={d.id}
                  style={S.dessertCard}
                  onPress={() => navigation.push('DetailPlat', { item: d, restaurant })}
                >
                  <View style={S.dessertImageBg}>
                    {d.image
                      ? <Image source={d.image} style={StyleSheet.absoluteFill} resizeMode="cover" />
                      : <Ionicons name="restaurant-outline" size={28} color={C.placeholder} />}
                  </View>
                  <View style={S.dessertInfo}>
                    <Text style={S.dessertName} numberOfLines={1}>{d.name}</Text>
                    <Text style={S.dessertPrice}>{d.price.toLocaleString()} FCFA</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
            </>
          )}
          {dessertsLoaded && desserts.length === 0 && restaurant?.id ? (
            <TouchableOpacity
              style={S.restoCard}
              activeOpacity={0.85}
              onPress={() => navigation.navigate('DetailRestaurant', { restaurant })}
              accessibilityRole="button"
              accessibilityLabel={tr('Retourner au restaurant {name}', { name: restaurant.name })}
            >
              <View style={S.restoImage}>
                {restaurant.image
                  ? <Image source={restaurant.image} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  : <Ionicons name="restaurant-outline" size={26} color={C.placeholder} />}
              </View>
              <View style={S.restoInfo}>
                <Text style={S.restoName} numberOfLines={1}>{restaurant.name}</Text>
                {shortAddress(restaurant.address) ? (
                  <View style={S.restoLocation}>
                    <Ionicons name="location-outline" size={13} color={C.placeholder} />
                    <Text style={S.restoLocationText} numberOfLines={1}>{shortAddress(restaurant.address)}</Text>
                  </View>
                ) : null}
                <Text style={S.restoLink}>{tr('Retourner au restaurant')}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={C.placeholder} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Barre de commande */}
        <View style={[S.orderBarWrap, { paddingBottom: insets.bottom + 12 }]}>
          {/* Panier déjà garni chez ce restaurant : accès direct, sans quitter la fiche. */}
          {itemCount > 0 && cartRestaurant?.id === restaurant?.id ? (
            <TouchableOpacity style={S.viewCartLink} onPress={() => navigation.navigate('Panier')} accessibilityRole="button">
              <Ionicons name="cart-outline" size={18} color={C.darkGreen} />
              <Text style={S.viewCartLinkText}>{tr('Voir le panier ({n})', { n: itemCount })} →</Text>
            </TouchableOpacity>
          ) : null}
          <View style={S.orderBar}>
            {/* Qty */}
            <View style={S.qtyRow}>
              <TouchableOpacity
                style={S.qtyBtn}
                onPress={() => setQty(q => Math.max(1, q - 1))}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={tr('Diminuer la quantité')}
              >
                <Text style={S.qtyBtnText}>−</Text>
              </TouchableOpacity>
              <Text style={S.qtyValue}>{qty}</Text>
              <TouchableOpacity
                style={S.qtyBtn}
                onPress={() => setQty(q => q + 1)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={tr('Augmenter la quantité')}
              >
                <Text style={S.qtyBtnText}>+</Text>
              </TouchableOpacity>
            </View>

            <Animated.View style={{ flex: 1, transform: [{ scale: addScale }] }}>
              <TouchableOpacity style={[S.addBtn, added && S.addBtnSuccess]} onPress={handleAdd}>
                <Text style={S.addBtnText}>{added ? `✓ ${tr('Ajouté !')}` : tr('Ajouter au panier')}</Text>
              </TouchableOpacity>
            </Animated.View>
          </View>
        </View>
      </View>
    </View>
  );
}

// Titre (≈ 22) + écart (8) + carte de dessert (image 64 + infos ≈ 52).
const DESSERTS_AREA_HEIGHT = 146;

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  topBar: {
    position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, paddingTop: 52,
  },
  topBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.9)', justifyContent: 'center', alignItems: 'center',
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 8, elevation: 4,
  },
  topBarTitlePill: {
    flex: 1, marginHorizontal: 10, height: 36, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.9)', justifyContent: 'center', alignItems: 'center',
    paddingHorizontal: 14,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 8, elevation: 4,
  },
  topBtnGap: { marginRight: 8 },
  topBarTitle: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  linkStateContainer: { paddingHorizontal: 16 },
  linkStateBody: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  linkStateText: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.placeholder },
  // La photo remplit tout l'espace libre au-dessus du bas de l'écran.
  hero: { flex: 1, minHeight: 200, backgroundColor: C.lightGray, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  heroImage: { width: '100%', maxHeight: '100%' },
  // Léger voile sur le fond flouté : la photo nette ressort mieux.
  heroDim: { backgroundColor: 'rgba(0,0,0,0.12)' },
  heroPlaceholder: { flex: 1, width: '100%', backgroundColor: '#E8F0ED', justifyContent: 'center', alignItems: 'center' },
  // Bas de l'écran : infos, desserts et barre de commande, collés en bas, par-dessus la photo.
  sheet: { backgroundColor: C.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, marginTop: -28, paddingTop: 20, paddingHorizontal: 16, gap: 10, shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.1, shadowRadius: 12, elevation: 10 },
  // Hauteur réservée : titre + une rangée de cartes. Vide quand le restaurant n'a pas de dessert.
  dessertsSection: { gap: 8, minHeight: DESSERTS_AREA_HEIGHT },
  restoCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 16, backgroundColor: C.offWhite },
  restoImage: { width: 72, height: 72, borderRadius: 14, backgroundColor: C.lightGray, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  restoInfo: { flex: 1, gap: 3 },
  restoName: { fontSize: 15, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  restoLocation: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  restoLocationText: { flex: 1, fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  restoLink: { fontSize: 12, fontFamily: Fonts.manrope.bold, color: C.activeGreen },
  dessertsTitle: { fontSize: 16, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  titleBlock: { gap: 2, marginBottom: 4 },
  itemName: { fontSize: 22, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: 2 },
  ratingText: { marginLeft: 6, fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  // Prix principal : grand, avec de l'air autour pour se lire d'un coup d'œil.
  itemPrice: { fontSize: 28, lineHeight: 34, fontFamily: Fonts.epilogue.bold, color: C.gold, marginTop: 8, marginBottom: 6 },
  metaRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  metaChip: { flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: C.offWhite, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 5 },
  metaChipText: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  description: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.darkGray, lineHeight: 22 },
  section: { marginHorizontal: 16, marginTop: 20, gap: 10 },
  sectionTitle: { flex: 1, fontSize: 16, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  dessertCard: {
    width: 140, backgroundColor: C.white, borderRadius: 16, overflow: 'hidden',
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
  },
  dessertImageBg: { height: 64, backgroundColor: C.lightGray, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  dessertInfo: { padding: 10, gap: 4 },
  dessertName: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  dessertPrice: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.gold, marginTop: 4 },
  orderBarWrap: { gap: 8, paddingTop: 4 },
  orderBar: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  viewCartLink: { minHeight: 40, flexDirection: 'row', gap: 8, justifyContent: 'center', alignItems: 'center' },
  viewCartLinkText: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.darkGreen },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.offWhite, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8 },
  qtyBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: C.white, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.06, shadowRadius: 4, elevation: 2 },
  qtyBtnText: { fontSize: 18, fontFamily: Fonts.manrope.bold, color: C.darkGreen, lineHeight: 22 },
  qtyValue: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen, minWidth: 20, textAlign: 'center' },
  addBtn: { height: 54, backgroundColor: C.darkGreen, borderRadius: 100, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  addBtnSuccess: { backgroundColor: '#16A34A' },
  addBtnText: { color: C.white, fontSize: 15, fontFamily: Fonts.manrope.bold },
});
