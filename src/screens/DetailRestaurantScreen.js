import React, { useState, useRef, useEffect, useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Animated, Dimensions, Share, Image,
  ActivityIndicator, Linking,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { Alert } from '../components/AppAlert';
import {
  getRestaurant,
  getRestaurantHours,
  getTopDishes,
  describeOpening,
  weeklyHours,
  toRestaurantCard,
  toMenuItemCard,
  incontournables,
} from '../api/restaurants';
import { isFavorite, toggleFavorite, hasSession } from '../api/favorites';
import { restaurantShareLink, goBackOrHome } from '../utils/shareLink';
import { useTr } from '../context/LanguageContext';
import DataUnavailable from '../components/DataUnavailable';
import CategoryTiles from '../components/CategoryTiles';

const { width } = Dimensions.get('window');
const HEADER_HEIGHT = 280;

// Boutons de quantité de 32 px : la zone de tap est élargie à 48 px, la
// taille recommandée pour un pouce sur un petit écran.
const QTY_HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

export default function DetailRestaurantScreen({ navigation, route }) {
  const tr = useTr();
  const C = useColors();
  const S = styles(C);
  const { t } = useLang();
  const insets = useSafeAreaInsets();
  const scrollY = useRef(new Animated.Value(0)).current;
  // `restaurant` : ouverture normale (Accueil/Recherche). `id` seul : lien
  // partagé malaw://restaurant/:id — le fetch ci-dessous résout le reste.
  const fromLink = !route?.params?.restaurant && !!route?.params?.id;
  const resto = route?.params?.restaurant ?? (fromLink ? { id: route.params.id } : null);
  // Aucune fiche de démonstration : `info` part de ce que l'écran appelant a
  // transmis (déjà des données serveur), et le menu reste vide jusqu'à la
  // réponse de l'API.
  const [info, setInfo] = useState(resto ?? {});
  // Photo illisible (format non décodé, fichier absent) : visuel neutre.
  const [heroFailed, setHeroFailed] = useState(false);
  const [menuItems, setMenuItems] = useState([]);
  // Classement réel des ventes (commandes livrées, 30 jours). Distinct des
  // « Incontournables », choisis par le restaurateur.
  const [topDishes, setTopDishes] = useState([]);
  const [menuLoading, setMenuLoading] = useState(true);
  const [menuError, setMenuError] = useState(null);
  // Catégorie choisie dans les tuiles (null = tous les plats).
  const [activePostiche, setActivePostiche] = useState(null);
  const { restaurant: cartResto, items: cartItems, addItem, updateQty, removeItem } = useCart();
  // Favori : état réel chargé au montage, basculé de façon optimiste.
  const [liked, setLiked] = useState(false);
  const [likePending, setLikePending] = useState(false);
  const [hours, setHours] = useState(null);
  // Fenêtre des horaires d'ouverture (bouton sous les infos du restaurant).
  const [hoursOpen, setHoursOpen] = useState(false);
  // État d'ouverture réel : horaires de l'établissement s'ils existent, sinon
  // son drapeau isOpen. Null tant que la requête n'a pas répondu.
  const opening = describeOpening(hours) ?? (
    info.raw?.isOpen != null ? { open: info.raw.isOpen, text: info.raw.isOpen ? tr('Ouvert') : tr('Fermé') } : null
  );

  // Restaurant transmis à l'écran d'un plat : `opening` est plus fiable que
  // `info.isOpen`, car il tient compte des horaires réels chargés ensuite.
  // Sans cette synchronisation, l'écran du plat autoriserait l'ajout alors
  // que la fiche affiche « Fermé ».
  const restaurantForDish = { ...info, isOpen: opening ? opening.open : info.isOpen !== false };

  /** Ouvre l'emplacement du restaurant dans l'application de cartes. */
  const openInMaps = () => {
    if (info.latitude == null || info.longitude == null) return;
    const url = `https://www.google.com/maps/search/?api=1&query=${info.latitude},${info.longitude}`;
    Linking.openURL(url).catch(() => {});
  };

  // Quantités du panier partagé, limitées à CE restaurant
  const qtyOf = (id) => (cartResto?.id === info.id ? cartItems.find((i) => i.id === id)?.qty ?? 0 : 0);

  const [linkError, setLinkError] = useState(false);

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    if (!resto?.id) return;
    setMenuLoading(true);
    setMenuError(null);
    getRestaurant(resto.id)
      .then((d) => {
        if (!active) return;
        if (!d) { if (fromLink) setLinkError(true); return; }
        setInfo((prev) => ({ ...prev, ...toRestaurantCard(d) }));
        setMenuItems((d.menu ?? []).map(toMenuItemCard));
      })
      .catch((e) => {
        if (!active) return;
        // Serveur injoignable : le restaurant existe peut-être encore.
        if (fromLink && !e?.isNetworkError) setLinkError(true);
        // Le menu est le cœur de l'écran : sans lui on le dit, plutôt que
        // d'afficher les plats d'un autre restaurant.
        setMenuError(e?.message ?? tr('Menu indisponible.'));
      })
      .finally(() => { if (active) setMenuLoading(false); });

    // Horaires réels de l'établissement (remplace le "Ferme à 23h00" en dur).
    getRestaurantHours(resto.id)
      .then((h) => { if (active) setHours(h); })
      .catch(() => {}); // sans horaires, le bandeau retombe sur isOpen

    // Section facultative : sans classement, elle ne s'affiche pas.
    getTopDishes(resto.id)
      .then((list) => { if (active) setTopDishes(list); })
      .catch(() => { if (active) setTopDishes([]); });

    return () => { active = false; };
  }, [resto?.id, reloadKey]);

  // État réel du cœur. Sans session, il reste vide : le tap proposera alors
  // de se connecter plutôt que d'échouer en 401.
  useEffect(() => {
    let active = true;
    if (!resto?.id) return;
    (async () => {
      try {
        if (!(await hasSession())) return;
        const fav = await isFavorite(resto.id);
        if (active) setLiked(fav);
      } catch {
        // Le favori n'est qu'un ornement de la fiche : son échec ne doit
        // rien empêcher.
      }
    })();
    return () => { active = false; };
  }, [resto?.id]);

  const basculerFavori = async () => {
    if (likePending || !info.id) return;
    if (!(await hasSession())) {
      Alert.alert(
        tr('Favoris'),
        tr('Connectez-vous pour enregistrer vos restaurants préférés.'),
        [{ text: tr('Plus tard'), style: 'cancel' }, { text: tr('Se connecter'), onPress: () => navigation.navigate('Connexion') }],
      );
      return;
    }
    const etait = liked;
    setLikePending(true);
    setLiked(!etait);
    try {
      await toggleFavorite(info.id, etait);
    } catch (e) {
      setLiked(etait);
      Alert.alert(tr('Favoris'), e?.message ?? tr('Action impossible.'), [{ text: 'OK' }]);
    } finally {
      setLikePending(false);
    }
  };

  const headerOpacity = scrollY.interpolate({ inputRange: [HEADER_HEIGHT - 80, HEADER_HEIGHT - 40], outputRange: [0, 1], extrapolate: 'clamp' });
  // L'en-tête compact, transparent en haut de page, recouvre les boutons de
  // la photo : il captait leurs appuis. « Partager » basculait le favori, et
  // le cœur de la photo ne répondait pas. Il ne reçoit les appuis (et
  // n'existe pour le lecteur d'écran) qu'une fois visible.
  const [stickyVisible, setStickyVisible] = useState(false);
  const onScrollListener = (e) => setStickyVisible(e.nativeEvent.contentOffset.y > HEADER_HEIGHT - 60);
  const heroScale = scrollY.interpolate({ inputRange: [-50, 0], outputRange: [1.1, 1], extrapolate: 'clamp' });

  // Catégories proposées : seulement celles que portent les plats de CE
  // restaurant (un plat peut en avoir plusieurs), déduites du menu réel.
  const availableCategories = useMemo(
    () => [...new Set(menuItems.flatMap((i) => i.postiches ?? []))],
    [menuItems],
  );

  // Incontournables : thieb, burgers, sandwichs et fast-food toujours présents
  // (avec les plats marqués populaires), jamais deux de même catégorie à la suite.
  const highlights = useMemo(() => incontournables(menuItems), [menuItems]);

  const filtered = activePostiche
    ? menuItems.filter((i) => i.postiches?.includes(activePostiche))
    : menuItems;
  const inThisResto = cartResto?.id === info.id;
  const totalCartItems = inThisResto ? cartItems.reduce((a, i) => a + i.qty, 0) : 0;
  const totalCartPrice = inThisResto ? cartItems.reduce((a, i) => a + i.price * i.qty, 0) : 0;

  const addToCart = (item) => {
    // Même refus que sur l'écran d'un plat : le bouton « + » de la carte du
    // menu est le chemin le plus court vers le panier, il doit être barré ici
    // aussi.
    if (opening && !opening.open) {
      const cl = t.closed;
      Alert.alert(cl.title, cl.message, [{ text: cl.ok, style: 'cancel' }]);
      return;
    }
    const result = addItem(info, item);
    if (result?.conflict) {
      const cc = t.cartConflict;
      Alert.alert(
        cc.title,
        cc.message.replace('{restaurant}', result.currentRestaurant?.name ?? '').replace('{newRestaurant}', info.name),
        [
          { text: cc.cancel, style: 'cancel' },
          { text: cc.confirm, style: 'destructive', onPress: () => addItem(info, item, 1, { force: true }) },
        ],
      );
    }
  };
  const removeFromCart = (item) => {
    const q = qtyOf(item.id);
    if (q <= 1) removeItem(item.id);
    else updateQty(item.id, -1);
  };

  // Lien partagé en cours de résolution, ou restaurant introuvable.
  if (fromLink && !info.name) {
    return (
      <View style={[S.container, S.linkStateContainer, { paddingTop: insets.top }]}>
        <TouchableOpacity
          style={S.heroActionBtn}
          onPress={() => goBackOrHome(navigation)}
          accessibilityRole="button"
          accessibilityLabel={tr('Retour')}
        >
          <Ionicons name="arrow-back" size={18} color={C.charcoal} />
        </TouchableOpacity>
        {menuError && !linkError ? (
          <View style={S.linkStateBody}>
            <DataUnavailable onRetry={() => setReloadKey((k) => k + 1)} />
          </View>
        ) : (
        <View style={S.linkStateBody}>
          <Ionicons name={linkError ? 'alert-circle-outline' : 'hourglass-outline'} size={40} color={C.placeholder} />
          <Text style={S.linkStateText}>
            {linkError ? tr('Ce restaurant n\'est plus disponible.') : tr('Chargement du restaurant…')}
          </Text>
        </View>
        )}
      </View>
    );
  }

  return (
    <View style={S.container}>
      {/* Sticky header on scroll */}
      <Animated.View
        testID="sticky-header"
        style={[S.stickyHeader, { opacity: headerOpacity, paddingTop: insets.top }]}
        pointerEvents={stickyVisible ? 'auto' : 'none'}
        importantForAccessibility={stickyVisible ? 'auto' : 'no-hide-descendants'}
        accessibilityElementsHidden={!stickyVisible}
      >
        <TouchableOpacity
          onPress={() => goBackOrHome(navigation)}
          style={S.stickyBackBtn}
          accessibilityRole="button"
          accessibilityLabel={tr('Retour')}
        >
          <Ionicons name="arrow-back" size={20} color={C.white} />
        </TouchableOpacity>
        <Text style={S.stickyTitle}>{info.name}</Text>
        <TouchableOpacity
          onPress={basculerFavori}
          disabled={likePending}
          style={S.stickyActionBtn}
          accessibilityRole="button"
          accessibilityLabel={liked ? tr('Retirer des favoris') : tr('Ajouter aux favoris')}
        >
          <Ionicons name={liked ? 'heart' : 'heart-outline'} size={20} color={liked ? C.favorite : C.white} />
        </TouchableOpacity>
      </Animated.View>

      <Animated.ScrollView
        testID="restaurant-scroll"
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], { useNativeDriver: false, listener: onScrollListener })}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: totalCartItems > 0 ? 120 : 32 }}
      >
        {/* Hero image */}
        <Animated.View style={[S.hero, { transform: [{ scale: heroScale }] }]}>
          {info.image && !heroFailed ? (
            <Image source={info.image} style={StyleSheet.absoluteFill} resizeMode="cover" onError={() => setHeroFailed(true)} />
          ) : (
            <View style={S.heroPlaceholder}>
              <Ionicons name="restaurant-outline" size={72} color={C.white} style={{ opacity: 0.6 }} />
            </View>
          )}
          <View style={S.heroOverlay} />
          {/* Top actions */}
          <View style={[S.heroActions, { marginTop: insets.top + 8 }]}>
            <TouchableOpacity
              style={S.heroActionBtn}
              onPress={() => goBackOrHome(navigation)}
              hitSlop={QTY_HIT_SLOP}
              accessibilityRole="button"
              accessibilityLabel={tr('Retour')}
            >
              <Ionicons name="arrow-back" size={18} color={C.charcoal} />
            </TouchableOpacity>
            <View style={S.heroActionRight}>
              {/* Le cœur ne changeait que l'affichage local : le favori n'était
                  jamais enregistré et disparaissait à la visite suivante. */}
              <TouchableOpacity
                style={S.heroActionBtn}
                onPress={basculerFavori}
                disabled={likePending}
                accessibilityRole="button"
                accessibilityLabel={liked ? tr('Retirer des favoris') : tr('Ajouter aux favoris')}
              >
                <Ionicons name={liked ? 'heart' : 'heart-outline'} size={18} color={liked ? C.favorite : C.charcoal} />
              </TouchableOpacity>
              <TouchableOpacity
                style={S.heroActionBtn}
                accessibilityRole="button"
                accessibilityLabel={tr('Partager')}
                onPress={() => Share.share({ message: tr('Découvrez {name} sur Malaw : {link}', { name: info.name, link: restaurantShareLink(info.id) }) })}>
                <Ionicons name="share-outline" size={18} color={C.charcoal} />
              </TouchableOpacity>
            </View>
          </View>
          {/* Status badge — horaires réels du restaurant */}
          {opening && (
            <View style={S.openRow}>
              {/* Icône seule, juste devant le point vert : déplie les horaires
                  dans la carte de détail. Absente sans horaires déclarés. */}
              {hours?.items?.length > 0 ? (
                <TouchableOpacity
                  style={[S.hoursIconBtn, hoursOpen && S.hoursIconBtnActive]}
                  onPress={() => setHoursOpen((v) => !v)}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: hoursOpen }}
                  accessibilityLabel={tr('Horaires d\'ouverture')}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name={hoursOpen ? 'chevron-up' : 'calendar-outline'} size={22} color={C.darkGreen} />
                </TouchableOpacity>
              ) : null}
              <View style={[S.openBadge, S.openBadgeInline, !opening.open && S.closedBadge]}>
                <View style={[S.openDot, !opening.open && S.closedDot]} />
                <Text style={S.openText}>{opening.text}</Text>
              </View>
            </View>
          )}
        </Animated.View>

        {/* Restaurant info card */}
        <View style={S.infoCard}>
          <View style={S.infoHeader}>
            <View style={S.infoMain}>
              <Text style={S.restaurantName}>{info.name}</Text>
              {/* Adresse du restaurant, à la place de la cuisine : icône de
                  localisation puis adresse, comme sur les cartes de l'accueil.
                  Un tap l'ouvre dans l'application de cartes. */}
              {info.address ? (
                <TouchableOpacity
                  style={S.locationLine}
                  onPress={openInMaps}
                  disabled={info.latitude == null || info.longitude == null}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={tr('Voir sur la carte')}
                >
                  <Ionicons name="location-outline" size={14} color={C.placeholder} />
                  <Text style={S.restaurantLocation} numberOfLines={2}>{info.address}</Text>
                </TouchableOpacity>
              ) : null}
            </View>
            {/* Appeler le restaurant : à droite de son nom, lance l'appel vers
                son numéro. Absent si le restaurant n'en a pas. */}
            {info.raw?.phone ? (
              <TouchableOpacity
                style={S.callBtn}
                onPress={() => Linking.openURL(`tel:${info.raw.phone}`).catch(() => {})}
                accessibilityRole="button"
                accessibilityLabel={tr('Appeler le restaurant')}
                hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
              >
                <Ionicons name="call" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Stats row */}
          <View style={S.statsRow}>
            {[
              { icon: 'time-outline', label: info.time, sub: tr('Préparation') },
              // Note moyenne des clients, entre la préparation et la livraison.
              // Absente tant que le restaurant n'a pas de moyenne à afficher
              // (aucun avis, ou 3 étoiles et moins).
              ...(info.rating
                ? [{ icon: 'star', label: String(info.rating), sub: tr('Note'), color: C.activeGold }]
                : []),
              { icon: 'bicycle-outline', label: info.deliveryFee > 0 ? `${info.deliveryFee.toLocaleString()} FCFA` : tr('Gratuite'), sub: tr('Frais de livraison') },
            ].map((s, i) => (
              <View key={i} style={S.statItem}>
                <Ionicons name={s.icon} size={18} color={s.color ?? C.darkGreen} />
                <Text style={S.statValue}>{s.label}</Text>
                <Text style={S.statSub}>{s.sub}</Text>
              </View>
            ))}
          </View>

          {/* Offres en cours : promotion du restaurant sur la commande et
              livraison offerte par Malaw (dès un minimum, quota mensuel). */}
          {info.raw?.orderPromotion ? (
            <View style={S.offer}>
              <Ionicons name="pricetag" size={16} color={C.darkGreen} />
              <Text style={S.offerText}>
                {tr('{amount} offerts dès {min} de commande', {
                  amount: `${info.raw.orderPromotion.amountXof.toLocaleString('fr-FR')} F`,
                  min: `${info.raw.orderPromotion.minOrderXof.toLocaleString('fr-FR')} F`,
                })}
              </Text>
            </View>
          ) : null}
          {info.raw?.freeDelivery ? (
            <View style={S.offer}>
              <Ionicons name="bicycle" size={16} color={C.darkGreen} />
              <Text style={S.offerText}>
                {info.raw.freeDelivery.minOrderXof > 0
                  ? tr('Livraison offerte dès {min} de commande', {
                      min: `${info.raw.freeDelivery.minOrderXof.toLocaleString('fr-FR')} F`,
                    })
                  : tr('Livraison offerte')}
              </Text>
            </View>
          ) : null}

          {/* Horaires dépliés : la carte s'étend vers le bas, les sept jours à la suite. */}
          {hoursOpen && hours?.items?.length > 0 ? (
            <View style={S.hoursExpand}>
              {weeklyHours(hours).map((d) => {
                const isToday = d.dayOfWeek === new Date().getUTCDay();
                return (
                  <View key={d.dayOfWeek} style={[S.hoursRow, isToday && S.hoursRowToday]}>
                    <Text style={[S.hoursDay, isToday && S.hoursDayToday]}>{d.label}</Text>
                    <Text style={[S.hoursValue, d.closed && S.hoursClosed]}>
                      {d.closed ? tr('Fermé') : d.ranges.join(' · ')}
                    </Text>
                  </View>
                );
              })}
            </View>
          ) : null}

          {/* Les badges « Halal », « Emballage éco », « Livraison express »
              s'affichaient sur tous les restaurants sans aucune donnée
              derrière : retirés. */}
        </View>

        {/* Filtre par catégorie : les mêmes tuiles photo que l'accueil, limitées
            aux catégories des plats de ce restaurant. */}
        <CategoryTiles
          active={activePostiche}
          onSelect={setActivePostiche}
          only={availableCategories}
          style={S.categoryTiles}
        />

        {/* Menu : chargement, erreur avec réessai, menu vide. Ces trois états
            étaient calculés mais jamais affichés : en réseau faible, la fiche
            restait sans aucun plat, sans explication ni moyen de recharger. */}
        {menuLoading && menuItems.length === 0 ? (
          <View style={S.menuState}>
            <ActivityIndicator color={C.darkGreen} />
            <Text style={S.menuStateText}>{tr('Chargement du menu…')}</Text>
          </View>
        ) : menuError && menuItems.length === 0 ? (
          <View style={S.menuState}>
            <Ionicons name="cloud-offline-outline" size={36} color={C.placeholder} />
            <Text style={S.menuStateText}>{menuError}</Text>
            <TouchableOpacity
              style={S.menuRetryBtn}
              onPress={() => setReloadKey((k) => k + 1)}
              accessibilityRole="button"
            >
              <Text style={S.menuRetryText}>{tr('Réessayer')}</Text>
            </TouchableOpacity>
          </View>
        ) : menuItems.length === 0 ? (
          <View style={S.menuState}>
            <Ionicons name="restaurant-outline" size={36} color={C.placeholder} />
            <Text style={S.menuStateText}>{tr("Ce restaurant n'a pas encore de plats en ligne.")}</Text>
          </View>
        ) : null}

        {/* Ventes réelles : les plats les plus commandés ces 30 derniers jours */}
        {!activePostiche && topDishes.length > 0 && (
          <View style={S.section}>
            <View style={S.sectionTitleRow}>
              <Ionicons name="flame-outline" size={17} color={C.darkGreen} />
              <Text style={S.sectionTitle}>{tr('Les plus commandés')}</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              {topDishes.map((item, index) => (
                <TouchableOpacity key={item.id} style={S.popularCard} onPress={() => navigation.navigate('DetailPlat', { item, restaurant: restaurantForDish })}>
                  <View style={S.popularImageBg}>
                    {item.image
                      ? <Image source={item.image} style={StyleSheet.absoluteFill} resizeMode="cover" />
                      : <Ionicons name="restaurant-outline" size={32} color={C.placeholder} />}
                    <View style={S.rankBadge}><Text style={S.rankBadgeText}>{index + 1}</Text></View>
                  </View>
                  <View style={S.popularInfo}>
                    <Text style={S.popularName}>{item.name}</Text>
                    <Text style={S.popularPrice}>{item.price.toLocaleString()} FCFA</Text>
                    <Text style={S.orderedCount}>{tr('{n} commandés', { n: item.orderedQuantity })}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Popular items highlight — seulement s'il y a des plats mis en avant */}
        {!activePostiche && highlights.length > 0 && (
          <View style={S.section}>
            <View style={S.sectionTitleRow}>
              <Ionicons name="star-outline" size={17} color={C.darkGreen} />
              <Text style={S.sectionTitle}>{tr('Incontournables')}</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12 }}>
              {highlights.map(item => (
                <TouchableOpacity key={item.id} style={S.popularCard} onPress={() => navigation.navigate('DetailPlat', { item, restaurant: restaurantForDish })}>
                  <View style={S.popularImageBg}>
                    {item.image
                      ? <Image source={item.image} style={StyleSheet.absoluteFill} resizeMode="cover" />
                      : <Ionicons name="restaurant-outline" size={32} color={C.placeholder} />}
                  </View>
                  <View style={S.popularInfo}>
                    <Text style={S.popularName}>{item.name}</Text>
                    <Text style={S.popularPrice}>{item.price.toLocaleString()} FCFA</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Menu list */}
        {menuItems.length > 0 && (
        <View style={S.section}>
          <Text style={S.sectionTitle}>{activePostiche ?? tr('Tous les plats')}</Text>
          {filtered.map(item => (
            <TouchableOpacity key={item.id} style={S.menuItem} onPress={() => navigation.navigate('DetailPlat', { item, restaurant: restaurantForDish })}>
              <View style={S.menuItemImageBg}>
                {item.image
                  ? <Image source={item.image} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  : <Ionicons name="restaurant-outline" size={28} color={C.placeholder} />}
              </View>
              <View style={S.menuItemInfo}>
                <View style={S.menuItemTop}>
                  <Text style={S.menuItemName}>{item.name}</Text>
                  {item.popular && <View style={S.popularBadge}><Text style={S.popularBadgeText}>{tr('Top')}</Text></View>}
                </View>
                <Text style={S.menuItemDesc} numberOfLines={2}>{item.desc}</Text>
                <View style={S.menuItemFooter}>
                  <View>
                    <Text style={S.menuItemPrice}>{item.price.toLocaleString()} FCFA</Text>
                    <View style={S.menuItemTimeRow}>
                      <Ionicons name="time-outline" size={11} color={C.placeholder} />
                      <Text style={S.menuItemTime}>{item.time}</Text>
                    </View>
                  </View>
                  <View style={S.qtyControl}>
                    {qtyOf(item.id) > 0 && (
                      <TouchableOpacity
                        style={S.qtyBtn}
                        onPress={() => removeFromCart(item)}
                        hitSlop={QTY_HIT_SLOP}
                        accessibilityRole="button"
                        accessibilityLabel={tr('Retirer un {name}', { name: item.name })}
                      >
                        <Text style={S.qtyBtnText}>−</Text>
                      </TouchableOpacity>
                    )}
                    {qtyOf(item.id) > 0 && (
                      <Text style={S.qtyValue}>{qtyOf(item.id)}</Text>
                    )}
                    <TouchableOpacity
                      style={[S.qtyBtn, S.qtyBtnAdd]}
                      onPress={() => addToCart(item)}
                      hitSlop={QTY_HIT_SLOP}
                      accessibilityRole="button"
                      accessibilityLabel={tr('Ajouter un {name}', { name: item.name })}
                    >
                      <Text style={[S.qtyBtnText, { color: C.white }]}>+</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </TouchableOpacity>
          ))}
        </View>
        )}

      </Animated.ScrollView>

      {/* Sticky cart button */}
      {totalCartItems > 0 && (
        <View style={[S.cartBar, { paddingBottom: insets.bottom + 12 }]} pointerEvents="box-none">
          <TouchableOpacity style={S.cartBtn} onPress={() => navigation.navigate('Panier')}>
            <View style={S.cartBadge}><Text style={S.cartBadgeText}>{totalCartItems}</Text></View>
            <Ionicons name="cart-outline" size={17} color="#FFFFFF" />
            <Text style={S.cartBtnText}>{tr('Voir le panier')}</Text>
            <Text style={S.cartBtnPrice}>{totalCartPrice.toLocaleString()} FCFA</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  stickyHeader: {
    position: 'absolute', top: 0, left: 0, right: 0, zIndex: 100,
    backgroundColor: C.topBarGreen, flexDirection: 'row',
    alignItems: 'center', paddingHorizontal: 16, paddingBottom: 12,
  },
  stickyBackBtn: { padding: 8 },
  linkStateContainer: { paddingHorizontal: 16 },
  linkStateBody: { flex: 1, justifyContent: 'center', alignItems: 'center', gap: 12 },
  linkStateText: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.placeholder },
  stickyTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontFamily: Fonts.epilogue.bold, color: C.white },
  stickyActionBtn: { padding: 8 },
  hero: { height: HEADER_HEIGHT, position: 'relative' },
  heroPlaceholder: { flex: 1, backgroundColor: C.activeGreen, justifyContent: 'center', alignItems: 'center' },
  heroOverlay: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 120, backgroundColor: 'rgba(0,0,0,0.35)' },
  heroActions: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16 },
  heroActionRight: { flexDirection: 'row', gap: 8 },
  heroActionBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.85)', justifyContent: 'center', alignItems: 'center',
  },
  openBadge: {
    position: 'absolute', bottom: 16, left: 16,
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 20,
    paddingHorizontal: 12, paddingVertical: 6,
  },
  openDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#22C55E' },
  closedBadge: { backgroundColor: 'rgba(120,20,20,0.85)' },
  closedDot: { backgroundColor: '#F87171' },
  openText: { color: C.white, fontSize: 12, fontFamily: Fonts.manrope.semiBold },
  infoCard: {
    backgroundColor: C.white, marginHorizontal: 16, marginTop: -20,
    borderRadius: 24, padding: 20, gap: 16,
    shadowColor: '#000', shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08, shadowRadius: 16, elevation: 6,
  },
  categoryTiles: { marginTop: 16 },
  // Rangée posée sur la photo : icône des horaires puis état d'ouverture.
  openRow: { position: 'absolute', bottom: 16, left: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
  openBadgeInline: { position: 'relative', bottom: 0, left: 0 },
  hoursIconBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#FFFFFF', justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 6, elevation: 4 },
  hoursIconBtnActive: { backgroundColor: '#FFFFFF', borderWidth: 2, borderColor: C.darkGreen },
  hoursExpand: { marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: C.mediumGray },
  hoursRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8 },
  hoursRowToday: { backgroundColor: C.offWhite, borderRadius: 10, paddingHorizontal: 10, marginHorizontal: -10 },
  hoursDay: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  hoursDayToday: { fontFamily: Fonts.manrope.bold, color: C.darkGreen },
  hoursValue: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  hoursClosed: { color: C.placeholder, fontFamily: Fonts.manrope.regular },
  infoHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  callBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center' },
  infoMain: { flex: 1, gap: 4 },
  restaurantName: { fontSize: 22, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  locationLine: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  restaurantLocation: { flex: 1, fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  restaurantCuisine: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between' },
  offer: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.offWhite, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8 },
  offerText: { flex: 1, fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.darkGreen },
  statItem: { alignItems: 'center', gap: 2 },
  statValue: { fontSize: 12, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  statSub: { fontSize: 10, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  description: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.darkGray, lineHeight: 20 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.offWhite, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 },
  tagText: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  tagsScroll: { marginVertical: 4 },
  tagsScrollContent: { paddingHorizontal: 16, gap: 8 },
  catTab: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 20, backgroundColor: C.lightGray, marginRight: 8 },
  catTabActive: { backgroundColor: C.darkGreen },
  catTabText: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  catTabTextActive: { color: C.white },
  section: { paddingHorizontal: 16, marginTop: 20, gap: 12 },
  sectionTitle: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  popularCard: {
    width: 160, backgroundColor: C.white, borderRadius: 16, overflow: 'hidden',
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06, shadowRadius: 8, elevation: 2,
  },
  popularImageBg: { height: 100, backgroundColor: C.lightGray, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  popularInfo: { padding: 12, gap: 4 },
  popularName: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  popularPrice: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.gold },
  orderedCount: { fontSize: 11, fontFamily: Fonts.manrope.medium, color: C.placeholder },
  rankBadge: { position: 'absolute', top: 8, left: 8, minWidth: 24, height: 24, paddingHorizontal: 6, borderRadius: 12, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center' },
  rankBadgeText: { fontSize: 12, fontFamily: Fonts.manrope.bold, color: C.white },
  menuItem: {
    backgroundColor: C.white, borderRadius: 16, flexDirection: 'row',
    overflow: 'hidden', shadowColor: '#000', shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05, shadowRadius: 8, elevation: 2,
  },
  menuItemImageBg: { width: 90, height: 90, backgroundColor: C.lightGray, justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  menuItemInfo: { flex: 1, padding: 12, gap: 4 },
  menuItemTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  menuItemName: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  popularBadge: { backgroundColor: C.gold + '20', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  popularBadgeText: { fontSize: 10, fontFamily: Fonts.manrope.bold, color: C.gold },
  menuItemDesc: { fontSize: 11, fontFamily: Fonts.manrope.regular, color: C.placeholder, lineHeight: 16 },
  menuItemFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: 4 },
  menuItemPrice: { fontSize: 14, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  menuItemTimeRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  menuItemTime: { fontSize: 10, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  qtyControl: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  menuState: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 40, paddingHorizontal: 24 },
  menuStateText: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.placeholder, textAlign: 'center', lineHeight: 21 },
  menuRetryBtn: { minHeight: 46, paddingHorizontal: 24, borderRadius: 100, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center' },
  menuRetryText: { color: C.white, fontSize: 14, fontFamily: Fonts.manrope.bold },
  qtyBtn: {
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: C.offWhite, justifyContent: 'center', alignItems: 'center',
    borderWidth: 1, borderColor: C.mediumGray,
  },
  qtyBtnAdd: { backgroundColor: C.darkGreen, borderColor: C.darkGreen },
  qtyBtnText: { fontSize: 16, fontFamily: Fonts.manrope.bold, color: C.charcoal, lineHeight: 20 },
  qtyValue: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.darkGreen, minWidth: 16, textAlign: 'center' },
  // Bouton flottant : plus de barre blanche pleine largeur, seul le bouton
  // arrondi flotte au-dessus du contenu, avec son ombre.
  cartBar: {
    position: 'absolute', bottom: 0, left: 0, right: 0,
    paddingHorizontal: 16,
  },
  // Bouton discret : une petite pastille centrée à largeur du contenu, plutôt
  // qu'un bandeau pleine largeur ; ombre légère, textes plus petits.
  cartBtn: {
    alignSelf: 'center', backgroundColor: C.darkGreen, borderRadius: 22, height: 44,
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, gap: 8,
    shadowColor: '#000', shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.18, shadowRadius: 8, elevation: 6,
  },
  cartBadge: {
    width: 22, height: 22, borderRadius: 11,
    backgroundColor: C.gold, justifyContent: 'center', alignItems: 'center',
  },
  cartBadgeText: { color: C.white, fontSize: 12, fontFamily: Fonts.manrope.bold },
  cartBtnText: { color: C.white, fontSize: 13, fontFamily: Fonts.manrope.semiBold },
  cartBtnPrice: { color: C.white, fontSize: 13, fontFamily: Fonts.epilogue.bold },});
