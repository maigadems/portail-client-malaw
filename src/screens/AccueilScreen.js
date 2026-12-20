import React, { useState, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal, Pressable, ActivityIndicator, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang } from '../context/LanguageContext';
import TopBar from '../components/TopBar';
import { NAV_CLEARANCE } from '../components/BottomNavBar';
import { useUnreadNotifications } from '../hooks/useUnreadNotifications';
import ClosedOverlay from '../components/ClosedOverlay';
import CoverImage from '../components/CoverImage';
import { Alert } from '../components/AppAlert';
import { listRestaurantsNearby, listNearbyDishes, toRestaurantCard, shortAddress } from '../api/restaurants';
import { favoriteIds, toggleFavorite, hasSession } from '../api/favorites';
import { reverseGeocode } from '../api/geo';
import { askLocationPermission } from '../utils/askLocation';
import CategoryTiles from '../components/CategoryTiles';
import { useFavoriteDishes } from '../hooks/useFavoriteDishes';
import { useTr } from '../context/LanguageContext';
import { useUser } from '../hooks/useUser';
import ActiveOrders from '../components/ActiveOrders';
import { goToMain } from '../navigation/goToMain';
import { requestTab, setSearchOrigin } from '../navigation/navTabStore';

// Seuils réels derrière les libellés de filtres, par position dans
// h.deliveryOptions / h.timeOptions. On indexe plutôt qu'on ne lit le texte :
// les libellés sont traduits, leur analyse casserait en anglais.
// Frais de livraison (FCFA) : « moins de 1 500 », « 2 000 », « 2 500 », « 3 000 ».
const DELIVERY_FEE_MAX = [1500, 2000, 2500, 3000];
// Temps de préparation maximal (min) : de 15 à 40 par pas de 5.
const PREP_TIME_MAX = [15, 20, 25, 30, 35, 40];

// Boutons ronds de 40 px (favoris, filtres) : zone de tap portée à 48 px.
const ROUND_HIT_SLOP = { top: 4, bottom: 4, left: 4, right: 4 };

// Section « Plats » : restaurants les plus proches retenus, et plats par restaurant.
const DISH_RESTAURANTS = 6;
const DISHES_PER_RESTAURANT = 2;

/**
 * Libellé de position de l'en-tête : les deux premiers segments de l'adresse
 * (« Rue 10, Médina ») plutôt que le seul premier, qui ne situe pas le client.
 * Retombe sur le nom du lieu quand l'adresse n'a qu'un segment.
 */
function shortLocation(place) {
  const parts = String(place?.address ?? '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2) return parts.slice(0, 2).join(', ');
  return place?.name ?? place?.address ?? null;
}

export default function AccueilScreen({ navigation }) {
  const tr = useTr();
  const insets = useSafeAreaInsets();
  const C = useColors();
  const { t } = useLang();
  const unreadNotifs = useUnreadNotifications();
  const h = t.home;
  const { width: screenWidth } = useWindowDimensions();
  // Une carte et demie à l'écran : la suivante dépasse, ce qui invite à faire défiler.
  const cardWidth = Math.round(screenWidth * 0.62);
  const { user } = useUser();
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? '';
  // null = aucun filtre : tous les restaurants s'affichent. Cliquer sur un
  // postiche ne laisse plus voir que les restaurants qui l'ont choisi ;
  // cliquer à nouveau dessus retire le filtre.
  const [activePostiche, setActivePostiche] = useState(null);
  // Aucune liste de repli : tant que le serveur n'a pas répondu, l'écran
  // annonce son chargement, et en cas d'échec il le dit. Afficher un
  // catalogue inventé mènerait le client vers des restaurants inexistants.
  const [restaurants, setRestaurants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  // Favoris du client, pour colorer les cœurs des cartes.
  const [favIds, setFavIds] = useState(new Set());
  const [favPending, setFavPending] = useState([]);
  // Plats favoris (cœurs des cartes de plats) et mode « favoris seulement ».
  const dishFavs = useFavoriteDishes(navigation);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [showFilter, setShowFilter] = useState(false);

  // Quartier réel de l'utilisateur, affiché dans la barre du haut.
  const [locationLabel, setLocationLabel] = useState(null);
  // Vrai quand la position n'a pas pu être lue : l'en-tête propose alors
  // d'activer la localisation au lieu d'afficher un repli muet.
  const [locationDenied, setLocationDenied] = useState(false);

  /**
   * Charge les restaurants et résout le quartier de l'utilisateur.
   *
   * @param askPermission demande la permission si elle manque. Réservé au
   *   geste explicite de l'utilisateur sur l'en-tête : au chargement, on ne
   *   fait qu'utiliser une permission déjà accordée.
   */
  const load = useCallback(async (askPermission = false) => {
    if (askPermission) {
      await askLocationPermission(
        tr('Malaw affiche les restaurants les plus proches de vous et votre quartier de livraison.'),
      );
    }
    setLoading(true);
    setError(null);
    try {
      const { items, position } = await listRestaurantsNearby();
      const cards = items.map(toRestaurantCard);
      setRestaurants(cards);
      setLocationDenied(!position);

      if (!position) {
        // eslint-disable-next-line no-console
        if (__DEV__) console.warn('[accueil] position indisponible — permission refusée ou GPS coupé');
        return;
      }

      // Géocodage inverse pour remplacer le libellé de quartier figé.
      // L'échec est journalisé : sans ça, un 401 (session expirée) ou un
      // refus Mapbox se traduit par un en-tête muet, impossible à diagnostiquer.
      try {
        const place = await reverseGeocode(position.latitude, position.longitude);
        if (place) setLocationLabel(shortLocation(place));
        else {
          // eslint-disable-next-line no-console
          if (__DEV__) console.warn('[accueil] géocodage inverse sans résultat pour', position);
        }
      } catch (e) {
        // eslint-disable-next-line no-console
        if (__DEV__) console.warn('[accueil] géocodage inverse en échec :', e?.status ?? '', e?.message ?? e);
      }
    } catch (e) {
      // Message du serveur affiché tel quel : « Impossible de joindre le
      // serveur… » est plus actionnable qu'un écran muet.
      setError(e?.message ?? tr('Chargement impossible.'));
    } finally {
      setLoading(false);
    }
  }, []);

  // Cœurs des cartes : chargés seulement si une session existe — sinon le
  // 401 déclencherait à tort l'invite de reconnexion.
  const loadFavorites = useCallback(async () => {
    try {
      if (!(await hasSession())) { setFavIds(new Set()); return; }
      setFavIds(await favoriteIds());
    } catch {
      // Les favoris ne conditionnent pas l'affichage du catalogue : en cas
      // d'échec, les cœurs restent simplement vides.
    }
  }, []);

  const basculerFavori = async (resto) => {
    if (favPending.includes(resto.id)) return;
    if (!(await hasSession())) {
      Alert.alert(
        tr('Favoris'),
        tr('Connectez-vous pour enregistrer vos restaurants préférés.'),
        [{ text: tr('Plus tard'), style: 'cancel' }, { text: tr('Se connecter'), onPress: () => navigation.navigate('Connexion') }],
      );
      return;
    }
    const etait = favIds.has(resto.id);
    setFavPending((p) => [...p, resto.id]);
    // Mise à jour optimiste : le cœur réagit à l'instant, et revient à son
    // état précédent si le serveur refuse.
    setFavIds((prev) => {
      const next = new Set(prev);
      if (etait) next.delete(resto.id); else next.add(resto.id);
      return next;
    });
    try {
      await toggleFavorite(resto.id, etait);
    } catch (e) {
      setFavIds((prev) => {
        const next = new Set(prev);
        if (etait) next.add(resto.id); else next.delete(resto.id);
        return next;
      });
      Alert.alert(tr('Favoris'), e?.message ?? tr('Action impossible.'), [{ text: 'OK' }]);
    } finally {
      setFavPending((p) => p.filter((id) => id !== resto.id));
    }
  };

  // Plats des restaurants les plus proches. Un échec ne fait que masquer la
  // section : les restaurants restent l'essentiel de l'écran.
  const [dishes, setDishes] = useState([]);
  const loadDishes = useCallback(async () => {
    try {
      setDishes(await listNearbyDishes({ restaurants: DISH_RESTAURANTS }));
    } catch {
      setDishes([]);
    }
  }, []);

  // Rechargé à chaque affichage : la permission a pu être accordée entre-temps
  // (depuis les réglages du téléphone ou l'écran d'adresse).
  useFocusEffect(useCallback(() => { load(false); loadFavorites(); loadDishes(); }, [load, loadFavorites, loadDishes]));

  // Index de l'option choisie (null = filtre inactif).
  const [maxLivraison, setMaxLivraison] = useState(null);
  const [maxTemps, setMaxTemps] = useState(null);

  const activeFiltersCount = [maxLivraison, maxTemps].filter((v) => v != null).length;
  const S = styles(C);
  const searchFieldRef = useRef(null);

  // Filtres réellement appliqués à la liste reçue. Ni les frais ni la durée
  // de préparation ne sont des paramètres de GET /restaurants : le tri se
  // fait donc ici, sur les données du serveur.
  const favoriteRestaurants = restaurants.filter((r) => favIds.has(r.id));
  // Mes plats favoris ET tous les plats de mes restaurants favoris.
  const favoriteDishes = dishes.filter((d) => dishFavs.ids.has(d.id) || favIds.has(d.resto?.id));

  // Mode « favoris » : seules les catégories de mes restaurants et de mes
  // plats favoris sont proposées, et la page ne montre que ces favoris.
  const favoriteCategories = favoritesOnly
    ? [...new Set([
        ...favoriteRestaurants.flatMap((r) => r.postiches ?? []),
        ...favoriteDishes.flatMap((d) => d.postiches ?? []),
      ])]
    : null;

  const toggleFavoritesOnly = () => {
    setFavoritesOnly((v) => !v);
    // Une catégorie choisie avant pourrait ne plus exister parmi les favoris.
    setActivePostiche(null);
  };

  // Filtres de la feuille : frais de livraison et temps de préparation du
  // restaurant. Les plats affichés plus bas suivent les restaurants retenus.
  const passesFilters = (r) =>
    (maxLivraison == null || (r.deliveryFee ?? 0) <= DELIVERY_FEE_MAX[maxLivraison])
    && (maxTemps == null || (r.prepMin ?? 20) <= PREP_TIME_MAX[maxTemps]);

  const visibleRestaurants = (favoritesOnly ? favoriteRestaurants : restaurants)
    .filter((r) => !activePostiche || r.postiches?.includes(activePostiche))
    .filter(passesFilters);

  // Deux plats par restaurant, restaurants dans l'ordre de proximité, en
  // respectant les filtres appliqués à la liste ci-dessus.
  const homeDishes = (() => {
    // Catégorie choisie : celle du plat lui-même (un plat en a plusieurs).
    const inCategory = (d) => !activePostiche || d.postiches?.includes(activePostiche);
    // Mode favoris : tous mes plats favoris, sans plafond par restaurant.
    if (favoritesOnly) return favoriteDishes.filter((d) => inCategory(d) && (!d.resto || passesFilters(d.resto)));

    const visibleIds = new Set(visibleRestaurants.map((r) => r.id));
    const perRestaurant = new Map();
    const picked = [];
    for (const dish of dishes) {
      const id = dish.resto?.id;
      if (!visibleIds.has(id) || !inCategory(dish)) continue;
      const n = perRestaurant.get(id) ?? 0;
      if (n >= DISHES_PER_RESTAURANT) continue;
      perRestaurant.set(id, n + 1);
      picked.push(dish);
    }
    return picked;
  })();

  // Changement d'onglet sur place : `goToMain` réinitialisait toute la
  // navigation, et l'app entière se redessinait d'un coup. Il ne sert plus que
  // de repli si l'écran des onglets n'est pas monté.
  const openTab = (tab, options) => {
    if (!requestTab(tab, options)) goToMain(navigation, tab, options);
  };

  // Faux champ → vraie barre de Recherche : on note où il se trouve à
  // l'écran, la page Recherche fait glisser sa barre depuis là.
  const openSearch = () => {
    const field = searchFieldRef.current;
    if (field?.measureInWindow) {
      field.measureInWindow((_x, y) => {
        setSearchOrigin(y);
        openTab('Recherche', { focusSearch: true });
      });
    } else {
      openTab('Recherche', { focusSearch: true });
    }
  };

  return (
    <View style={S.container}>
      {/* Quartier réel dès que la position est connue. Sans permission, on
          affiche une invite cliquable plutôt qu'un repli muet : c'est le seul
          endroit où l'utilisateur peut comprendre pourquoi son quartier ne
          s'affiche pas, et y remédier. */}
      <TopBar
        showLocation
        location={locationLabel ?? (locationDenied ? tr('Activer ma position') : tr('Dakar, Sénégal'))}
        onLocationPress={locationDenied ? () => load(true) : undefined}
        onBellPress={() => navigation.navigate('Notifications')}
        unreadCount={unreadNotifs}
        onCartPress={() => navigation.navigate('Panier')}
      />

      <ScrollView showsVerticalScrollIndicator={false} style={S.scrollView} contentContainerStyle={{ paddingBottom: NAV_CLEARANCE }}>

        <View style={S.greeting}>
          <Text style={S.greetingHello}>
            {firstName ? tr('Bonjour {name},', { name: firstName }) : tr('Bonjour,')}
          </Text>
          <Text style={S.greetingTitle}>{tr("Qu'est-ce qu'on mange ?")}</Text>
        </View>

        {/* Faux champ : taper dessus ouvre l'onglet Recherche, où la saisie a lieu. */}
        <TouchableOpacity
          ref={searchFieldRef}
          style={S.searchField}
          onPress={openSearch}
          activeOpacity={0.8}
          accessibilityRole="search"
          accessibilityLabel={tr('Plat, restaurant, quartier…')}
        >
          <Ionicons name="search-outline" size={18} color={C.placeholder} />
          <Text style={S.searchFieldText} numberOfLines={1}>{tr('Plat, restaurant, quartier…')}</Text>
        </TouchableOpacity>

        <ActiveOrders navigation={navigation} />

        {/* Catégories : chaque tuile filtre les restaurants par spécialité ;
            toucher à nouveau la tuile active retire le filtre. */}
        <View style={S.sectionContainer}>
          <View style={S.sectionHeader}>
            <Text style={S.sectionTitle}>{tr('Catégories')}</Text>
            <View style={S.headerActions}>
              {/* Cœur : n'afficher que mes favoris (restaurants et plats) et
                  les catégories qui leur correspondent. */}
              <TouchableOpacity
                style={[S.filterBtn, favoritesOnly && S.filterBtnFavorite]}
                onPress={toggleFavoritesOnly}
                hitSlop={ROUND_HIT_SLOP}
                accessibilityRole="button"
                accessibilityState={{ selected: favoritesOnly }}
                accessibilityLabel={tr('Afficher mes favoris')}
              >
                <Ionicons name={favoritesOnly ? 'heart' : 'heart-outline'} size={20} color={favoritesOnly ? C.favorite : C.darkGreen} />
              </TouchableOpacity>
              <TouchableOpacity style={S.filterBtn} onPress={() => setShowFilter(true)} hitSlop={ROUND_HIT_SLOP} accessibilityRole="button" accessibilityLabel={activeFiltersCount > 0 ? tr('Filtres ({n} actifs)', { n: activeFiltersCount }) : tr('Filtres')}>
                <Ionicons name="options-outline" size={20} color={C.darkGreen} />
                {activeFiltersCount > 0 && (
                  <View style={S.filterBadge}><Text style={S.filterBadgeText}>{activeFiltersCount}</Text></View>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
        <CategoryTiles active={activePostiche} onSelect={setActivePostiche} only={favoriteCategories} style={S.categoriesScroll} />

        <View style={S.sectionContainer}>
          <View style={S.sectionHeader}>
            <Text style={S.sectionTitle}>{h.partnersTitle}</Text>
            <TouchableOpacity onPress={() => openTab('Recherche', { searchSection: 'Restaurants' })} hitSlop={ROUND_HIT_SLOP} accessibilityRole="button">
              <Text style={S.seeAll}>{tr('Tout voir')}</Text>
            </TouchableOpacity>
          </View>

          {loading && restaurants.length === 0 && (
            <View style={S.stateBox}>
              <ActivityIndicator color={C.darkGreen} />
              <Text style={S.stateText}>{tr('Chargement des restaurants…')}</Text>
            </View>
          )}

          {!loading && error && (
            <View style={S.stateBox}>
              <Ionicons name="cloud-offline-outline" size={36} color={C.placeholder} />
              <Text style={S.stateText}>{error}</Text>
              <TouchableOpacity style={S.retryBtn} onPress={() => load(false)}>
                <Text style={S.retryBtnText}>{tr('Réessayer')}</Text>
              </TouchableOpacity>
            </View>
          )}

          {!loading && !error && restaurants.length === 0 && (
            <View style={S.stateBox}>
              <Ionicons name="restaurant-outline" size={36} color={C.placeholder} />
              <Text style={S.stateText}>{tr('Aucun restaurant partenaire disponible pour le moment.')}</Text>
            </View>
          )}

          {favoritesOnly && favoriteRestaurants.length === 0 && favoriteDishes.length === 0 && (
            <View style={S.stateBox}>
              <Ionicons name="heart-outline" size={36} color={C.placeholder} />
              <Text style={S.stateText}>{tr('Aucun favori pour le moment. Touchez le cœur d’un restaurant ou d’un plat pour le retrouver ici.')}</Text>
            </View>
          )}

          {favoritesOnly && favoriteRestaurants.length === 0 && favoriteDishes.length > 0 && (
            <Text style={S.emptyText}>{tr('Aucun restaurant favori.')}</Text>
          )}

          {!favoritesOnly && !error && restaurants.length > 0 && visibleRestaurants.length === 0 && (
            <Text style={S.emptyText}>{tr('Aucun restaurant ne correspond à vos filtres.')}</Text>
          )}
        </View>

        {visibleRestaurants.length > 0 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={S.carousel} contentContainerStyle={S.carouselContent}>
            {visibleRestaurants.map((resto) => (
              <TouchableOpacity key={resto.id} style={[S.restaurantCard, { width: cardWidth }]} activeOpacity={0.9} onPress={() => navigation.navigate('DetailRestaurant', { restaurant: resto })}>
                <View style={S.restaurantImageContainer}>
                  {/* Visuel neutre quand l'établissement n'a pas de photo ou
                      qu'elle ne se charge pas — plutôt qu'un cadre vide. */}
                  <CoverImage source={resto.image} />
                  {/* Préparation (couverts) puis livraison estimée (moto). */}
                  <View style={S.timeBadge}>
                    <Ionicons name="restaurant-outline" size={11} color={C.charcoal} />
                    <Text style={S.timeBadgeText}>{resto.time}</Text>
                    <View style={S.timeBadgeDot} />
                    <Ionicons name="bicycle-outline" size={12} color={C.charcoal} />
                    <Text style={S.timeBadgeText}>{resto.eta}</Text>
                  </View>
                  <TouchableOpacity
                    style={S.cardHeartBtn}
                    onPress={() => basculerFavori(resto)}
                    disabled={favPending.includes(resto.id)}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                    accessibilityLabel={favIds.has(resto.id) ? tr('Retirer des favoris') : tr('Ajouter aux favoris')}
                  >
                    <Ionicons
                      name={favIds.has(resto.id) ? 'heart' : 'heart-outline'}
                      size={16}
                      color={favIds.has(resto.id) ? C.favorite : C.charcoal}
                    />
                  </TouchableOpacity>
                  {!resto.isOpen && <ClosedOverlay />}
                </View>
                <View style={[S.restaurantInfo, !resto.isOpen && S.restaurantInfoClosed]}>
                  <View style={S.nameRow}>
                    <Text style={S.restaurantName} numberOfLines={1}>{resto.name}</Text>
                    {resto.rating ? (
                      <Text style={S.rating}>
                        <Text style={S.ratingStar}>★ </Text>{resto.rating}
                      </Text>
                    ) : null}
                  </View>
                  {/* Localisation du restaurant, juste sous sa note. */}
                  {shortAddress(resto.address) ? (
                    <View style={S.locationRow}>
                      <Ionicons name="location-outline" size={13} color={C.placeholder} />
                      <Text style={S.restaurantLocation} numberOfLines={1}>{shortAddress(resto.address)}</Text>
                    </View>
                  ) : null}
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        {/* Plats : les deux premiers de chacun des restaurants les plus
            proches, dans l'ordre de proximité renvoyé par le serveur. */}
        {homeDishes.length > 0 && (
          <>
            <View style={[S.sectionContainer, S.dishesHeader]}>
              <View style={S.sectionHeader}>
                <Text style={S.sectionTitle}>{t.search.dishes}</Text>
                <TouchableOpacity onPress={() => openTab('Recherche', { searchSection: 'Plats' })} hitSlop={ROUND_HIT_SLOP} accessibilityRole="button">
                  <Text style={S.seeAll}>{tr('Tout voir')}</Text>
                </TouchableOpacity>
              </View>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={S.carousel} contentContainerStyle={S.carouselContent}>
              {homeDishes.map((dish) => (
                <TouchableOpacity key={dish.id} style={S.dishCard} activeOpacity={0.9} onPress={() => navigation.navigate('DetailPlat', { item: dish })}>
                  <View style={S.dishImage}>
                    <CoverImage source={dish.image} iconSize={28} />
                    {dish.resto?.isOpen === false && <ClosedOverlay />}
                    <TouchableOpacity
                      style={S.cardHeartBtn}
                      onPress={() => dishFavs.toggle(dish)}
                      disabled={dishFavs.pending.includes(dish.id)}
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      accessibilityRole="button"
                      accessibilityLabel={dishFavs.ids.has(dish.id) ? tr('Retirer des favoris') : tr('Ajouter aux favoris')}
                    >
                      <Ionicons
                        name={dishFavs.ids.has(dish.id) ? 'heart' : 'heart-outline'}
                        size={16}
                        color={dishFavs.ids.has(dish.id) ? C.favorite : C.charcoal}
                      />
                    </TouchableOpacity>
                  </View>
                  <View style={[S.dishInfo, dish.resto?.isOpen === false && S.restaurantInfoClosed]}>
                    <Text style={S.dishName} numberOfLines={1}>{dish.name}</Text>
                    <Text style={S.dishResto} numberOfLines={1}>{dish.restaurant}</Text>
                    <Text style={S.dishPrice}>{dish.price.toLocaleString()} FCFA</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </>
        )}
      </ScrollView>

      <Modal visible={showFilter} transparent animationType="slide" onRequestClose={() => setShowFilter(false)}>
        <Pressable style={S.modalOverlay} onPress={() => setShowFilter(false)} />
        <View style={[S.modalSheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={S.modalHandle} />
          <View style={S.modalHeader}>
            <Text style={S.modalTitle}>{h.filterTitle}</Text>
            <TouchableOpacity onPress={() => { setMaxLivraison(null); setMaxTemps(null); }}>
              <Text style={S.modalReset}>{h.reset}</Text>
            </TouchableOpacity>
          </View>
          {/* Le tri (« Trier par ») a été retiré : aucun de ses critères
              n'était appliqué, et le serveur classe déjà par proximité. */}
          {[
            { label: h.deliveryFee, items: h.deliveryOptions, active: maxLivraison, setActive: setMaxLivraison },
            { label: h.prepTime, items: h.timeOptions, active: maxTemps, setActive: setMaxTemps },
          ].map(({ label, items, active, setActive }) => (
            <View key={label}>
              <Text style={S.filterGroupLabel}>{label}</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={S.chipsRow}>
                {items.map((v, i) => (
                  <TouchableOpacity key={v} style={[S.chip, active === i && S.chipActive]} onPress={() => setActive(active === i ? null : i)}>
                    <Text style={[S.chipText, active === i && S.chipTextActive]}>{v}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          ))}
          <TouchableOpacity style={S.applyBtn} onPress={() => setShowFilter(false)}>
            <Text style={S.applyBtnText}>{h.applyFilters}</Text>
          </TouchableOpacity>
        </View>
      </Modal>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  scrollView: { flex: 1 },
  greeting: { paddingHorizontal: 24, marginTop: 20, gap: 2 },
  greetingHello: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  greetingTitle: { fontSize: 26, lineHeight: 32, fontFamily: Fonts.epilogue.black, color: C.darkGreen },
  searchField: { flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 24, marginTop: 16, height: 52, paddingHorizontal: 16, borderRadius: 16, backgroundColor: C.white, borderWidth: 1, borderColor: C.border },
  searchFieldText: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  categoriesScroll: { marginTop: 12, flexGrow: 0 },
  sectionContainer: { paddingHorizontal: 24, marginTop: 20, gap: 16 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 20, fontFamily: Fonts.epilogue.bold, color: C.darkGreen, lineHeight: 28 },
  seeAll: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.activeGreen },
  carousel: { marginTop: 12, flexGrow: 0 },
  carouselContent: { paddingHorizontal: 24, gap: 14 },
  dishesHeader: { marginTop: 24 },
  timeBadge: { position: 'absolute', top: 10, right: 10, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.92)' },
  timeBadgeDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: C.placeholder, marginHorizontal: 2 },
  timeBadgeText: { fontSize: 11, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  nameRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rating: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  ratingStar: { color: C.activeGold },
  dishCard: { width: 156 },
  dishImage: { height: 112, borderRadius: 16, overflow: 'hidden' },
  dishInfo: { paddingTop: 8, gap: 2 },
  dishName: { fontSize: 14, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  dishResto: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  dishPrice: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  sectionSubtitle: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.darkGray, marginTop: 4 },
  emptyText: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.placeholder, paddingVertical: 8 },
  stateBox: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 36 },
  stateText: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.placeholder, textAlign: 'center', lineHeight: 21 },
  retryBtn: { height: 46, paddingHorizontal: 24, borderRadius: 100, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center' },
  retryBtnText: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.manrope.bold },
  headerActions: { flexDirection: 'row', gap: 8 },
  cardHeartBtn: { position: 'absolute', top: 8, left: 8, width: 30, height: 30, borderRadius: 15, backgroundColor: 'rgba(255,255,255,0.9)', justifyContent: 'center', alignItems: 'center' },
  filterBtnFavorite: { backgroundColor: 'rgba(31,138,76,0.15)', borderWidth: 1.5, borderColor: C.favorite },
  filterBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.offWhite, justifyContent: 'center', alignItems: 'center', position: 'relative' },
  filterBadge: { position: 'absolute', top: -2, right: -2, width: 16, height: 16, borderRadius: 8, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center' },
  filterBadgeText: { color: '#FFFFFF', fontSize: 9, fontFamily: Fonts.manrope.bold },
  restaurantCard: {},
  restaurantImageContainer: { height: 132, position: 'relative', overflow: 'hidden', borderRadius: 20 },
  restaurantInfo: { paddingTop: 10, gap: 2 },
  // Le texte s'estompe aussi : le voile seul ne suffit pas quand on parcourt
  // la liste au pouce, sans regarder les photos.
  restaurantInfoClosed: { opacity: 0.5 },
  restaurantName: { flexShrink: 1, fontSize: 16, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  restaurantLocation: { flex: 1, fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  restaurantCuisine: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  restaurantMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  metaDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: C.placeholder, marginHorizontal: 4 },
  restaurantTime: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' },
  modalSheet: { backgroundColor: C.white, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 24, paddingTop: 12, gap: 4 },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: C.mediumGray, alignSelf: 'center', marginBottom: 16 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  modalTitle: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  modalReset: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.gold },
  filterGroupLabel: { fontSize: 12, fontFamily: Fonts.manrope.bold, color: C.placeholder, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 12, marginBottom: 4 },
  chipsRow: { gap: 8, paddingVertical: 4 },
  chip: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 20, backgroundColor: C.offWhite, borderWidth: 1.5, borderColor: C.mediumGray, marginRight: 4 },
  chipActive: { backgroundColor: C.darkGreen, borderColor: C.darkGreen },
  chipText: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  chipTextActive: { color: '#FFFFFF' },
  applyBtn: { height: 56, backgroundColor: C.darkGreen, borderRadius: 100, justifyContent: 'center', alignItems: 'center', marginTop: 20 },
  applyBtnText: { color: '#FFFFFF', fontSize: 16, fontFamily: Fonts.manrope.bold },
});
