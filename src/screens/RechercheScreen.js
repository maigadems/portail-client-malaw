import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, Image, Keyboard, ActivityIndicator, Platform, Animated, Easing, AccessibilityInfo } from 'react-native';
import { takeSearchOrigin } from '../navigation/navTabStore';
import { useKeyboard } from '../hooks/useKeyboard';
import { useFavoriteDishes } from '../hooks/useFavoriteDishes';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang } from '../context/LanguageContext';
import TopBar from '../components/TopBar';
import { NAV_CLEARANCE } from '../components/BottomNavBar';
import { useUnreadNotifications } from '../hooks/useUnreadNotifications';
import ClosedOverlay from '../components/ClosedOverlay';
import CoverImage from '../components/CoverImage';
import CategoryTiles from '../components/CategoryTiles';
import { Alert } from '../components/AppAlert';
import { favoriteIds, hasSession } from '../api/favorites';
import {
  listRestaurantsNearby,
  listNearbyDishes,
  mixDishes,
  toRestaurantCard,
  neighborhoodOf,
} from '../api/restaurants';
import { useTr } from '../context/LanguageContext';

const RECENT_SEARCHES_KEY = 'malaw_recent_searches';
const MAX_RECENT_SEARCHES = 3;

// Délai d'anti-rebond avant d'interroger le serveur : assez court pour que
// la liste suive la frappe, assez long pour ne pas lancer une requête par
// caractère.
const SEARCH_DEBOUNCE_MS = 400;

// Nombre de restaurants proches dont les plats alimentent la section
// « Plats » (un seul appel, GET /menu-items/nearby). Le mot-clé est appliqué
// localement : le corpus ne se recharge que sur les filtres serveur.
const MENU_FETCH_LIMIT = 12;

export default function RechercheScreen({ navigation, initialQuery = '', initialSection = null, focusOnMount = false }) {
  const tr = useTr();
  const C = useColors();
  const { t } = useLang();
  const unreadNotifs = useUnreadNotifications();
  const r = t.search;
  const [query, setQuery] = useState(initialQuery);
  // Terme réellement envoyé au serveur, en retard sur la frappe.
  const [debouncedQuery, setDebouncedQuery] = useState(initialQuery.trim());

  // Aucune donnée de démonstration : les listes restent vides tant que le
  // serveur n'a pas répondu, et l'écran explique ce qui se passe.
  const [restaurants, setRestaurants] = useState([]);
  const [loadingRestaurants, setLoadingRestaurants] = useState(true);
  const [errorRestaurants, setErrorRestaurants] = useState(null);

  const [plats, setPlats] = useState([]);
  const [loadingPlats, setLoadingPlats] = useState(true);
  const [errorPlats, setErrorPlats] = useState(null);

  const [openOnly, setOpenOnly] = useState(false);
  // Incrémenté par « Réessayer » : relance les deux chargements sans
  // toucher aux filtres en cours.
  const [reloadKey, setReloadKey] = useState(0);

  // Quartier de chaque restaurant, résolu par géocodage inverse — même
  // logique que l'écran d'accueil.
  const [neighborhoods, setNeighborhoods] = useState({});
  const [recentSearches, setRecentSearches] = useState([]);

  // Identifiants stables ; libellés traduits à l'affichage
  // `initialSection` vient des « Tout voir » de l'accueil : l'onglet
  // « Plats » ou « Restaurants » de « Découvrir » est déjà sélectionné.
  const [activeSection, setActiveSection] = useState(initialSection ?? 'Tout');
  const sections = [
    { id: 'Tout', label: r.all },
    { id: 'Plats', label: r.dishes },
    { id: 'Restaurants', label: r.restaurants },
  ];
  // Spécialité sélectionnée dans la liste de catégories (Dibi, Thieb…) — null
  // veut dire « toutes ». Filtre les plats par les spécialités de leur restaurant ;
  // indépendante de `query` : on peut combiner une catégorie et un mot-clé.
  const [activePostiche, setActivePostiche] = useState(null);
  const S = styles(C);

  const scrollRef = useRef(null);
  const searchInputRef = useRef(null);
  const keyboard = useKeyboard();
  const dishFavs = useFavoriteDishes(navigation);
  // Mode « favoris » : toute la page se limite à mes restaurants et mes plats
  // favoris (résultats, catégories proposées, listes).
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favRestoIds, setFavRestoIds] = useState(new Set());
  const loadFavRestaurants = useCallback(async () => {
    try {
      if (!(await hasSession())) { setFavRestoIds(new Set()); return; }
      setFavRestoIds(await favoriteIds());
    } catch {
      // Sans réponse, le mode favoris montre simplement une liste vide.
    }
  }, []);
  useFocusEffect(useCallback(() => { void loadFavRestaurants(); }, [loadFavRestaurants]));

  const toggleFavoritesOnly = async () => {
    if (!favoritesOnly && !(await hasSession())) {
      Alert.alert(
        tr('Favoris'),
        tr('Connectez-vous pour enregistrer vos restaurants préférés.'),
        [{ text: tr('Plus tard'), style: 'cancel' }, { text: tr('Se connecter'), onPress: () => navigation.navigate('Connexion') }],
      );
      return;
    }
    setFavoritesOnly((v) => !v);
  };
  // Arrivée depuis le faux champ de l'accueil : la barre part de l'endroit où
  // se trouvait ce champ et remonte à sa place, pendant que le reste de la
  // page apparaît en fondu. Le clavier s'ouvre à la fin du mouvement (sur
  // Android, un focus donné pendant l'affichage de l'écran est perdu, et un
  // clavier qui monte pendant le glissement le fait saccader).
  const [origin] = useState(() => (focusOnMount ? takeSearchOrigin() : null));
  const [barShift] = useState(() => new Animated.Value(0));
  const [reveal] = useState(() => new Animated.Value(focusOnMount ? 0 : 1));
  const searchBarRef = useRef(null);
  const animated = useRef(false);
  const playEntrance = () => {
    if (!focusOnMount || animated.current) return;
    animated.current = true;
    const focus = () => searchInputRef.current?.focus();
    const run = (shift, reduce) => {
      if (reduce) {
        barShift.setValue(0);
        reveal.setValue(1);
        setTimeout(focus, 300);
        return;
      }
      barShift.setValue(shift);
      Animated.parallel([
        Animated.timing(barShift, { toValue: 0, duration: 280, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(reveal, { toValue: 1, duration: 320, delay: 60, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      ]).start(() => setTimeout(focus, 30));
    };
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        const bar = searchBarRef.current;
        if (origin == null || !bar?.measureInWindow) {
          run(0, reduce);
          return;
        }
        bar.measureInWindow((_x, y) => run(origin - y, reduce));
      });
  };
  const discoverY = useRef(null);
  const restY = useRef(null);
  const revealStyle = {
    opacity: reveal,
    transform: [{ translateY: reveal.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  };
  // Une section initiale vient des « Tout voir » de l'accueil : le client veut
  // voir directement la liste, pas remonter depuis le haut de l'écran.
  const pendingScrollToDiscover = useRef(!!initialSection);
  // Les deux mesures (bloc du bas, puis « Découvrir » dedans) arrivent dans
  // un ordre quelconque : on ne défile qu'une fois les deux connues.
  const scrollToDiscoverIfPending = () => {
    if (!pendingScrollToDiscover.current || restY.current == null || discoverY.current == null) return;
    pendingScrollToDiscover.current = false;
    scrollRef.current?.scrollTo({ y: restY.current + discoverY.current, animated: true });
  };

  useEffect(() => {
    AsyncStorage.getItem(RECENT_SEARCHES_KEY).then((raw) => {
      if (raw) setRecentSearches(JSON.parse(raw));
    }).catch(() => {});
  }, []);

  const saveRecentSearch = (term) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((s) => s.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT_SEARCHES);
      AsyncStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  // Une recherche est retenue dès que le clavier se ferme dessus (bouton
  // « descendre », retour Android…), pas seulement sur « Rechercher » : la
  // plupart des clients tapent un mot, regardent la liste, puis ferment.
  const keyboardWasVisible = useRef(false);
  useEffect(() => {
    if (keyboardWasVisible.current && !keyboard.visible && query.trim().length >= 2) {
      saveRecentSearch(query);
    }
    keyboardWasVisible.current = keyboard.visible;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyboard.visible]);

  // Anti-rebond de la frappe.
  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [query]);

  /**
   * Recherche serveur : `q` porte sur le nom ET la description des
   * restaurants, `cuisine` et `openOnly` sont appliqués en base. Le tri par
   * proximité est conservé.
   */
  useEffect(() => {
    let active = true;
    setLoadingRestaurants(true);
    setErrorRestaurants(null);
    listRestaurantsNearby({
      ...(debouncedQuery ? { q: debouncedQuery } : {}),
      ...(openOnly ? { openOnly: true } : {}),
    })
      .then(({ items }) => {
        if (!active) return;
        const cards = items.map(toRestaurantCard);
        setRestaurants(cards);
        cards.forEach((c) => {
          neighborhoodOf(c).then((label) => {
            if (label) setNeighborhoods((prev) => ({ ...prev, [c.id]: label }));
          });
        });
      })
      .catch((e) => { if (active) setErrorRestaurants(e?.message ?? tr('Recherche impossible.')); })
      .finally(() => { if (active) setLoadingRestaurants(false); });
    return () => { active = false; };
  }, [debouncedQuery, openOnly, reloadKey]);

  /**
   * Corpus de plats : menus des restaurants proches.
   *
   * Rechargé sur les seuls filtres serveur, pas à chaque frappe — le mot-clé
   * est appliqué localement ci-dessous, car `q` ne cherche que dans les
   * restaurants. Un plat sans photo est bien inclus : l'écran affiche un
   * visuel de remplacement au lieu de le faire disparaître.
   */
  useEffect(() => {
    let active = true;
    setLoadingPlats(true);
    setErrorPlats(null);
    (async () => {
      try {
        const dishes = await listNearbyDishes({
          ...(openOnly ? { openOnly: true } : {}),
          restaurants: MENU_FETCH_LIMIT,
        });
        if (!active) return;
        setPlats(dishes);
      } catch (e) {
        if (active) setErrorPlats(e?.message ?? tr('Chargement des plats impossible.'));
      } finally {
        if (active) setLoadingPlats(false);
      }
    })();
    return () => { active = false; };
  }, [openOnly, reloadKey]);

  useEffect(() => { setQuery(initialQuery); }, [initialQuery]);

  // Filtrage local des plats : complément du `q` serveur, qui ne couvre que
  // les restaurants.
  const q = debouncedQuery.toLowerCase();
  const matchesQuery = (p) => !q || (
    p.name.toLowerCase().includes(q)
    || p.restaurant?.toLowerCase().includes(q)
    || p.desc?.toLowerCase().includes(q)
  );
  // Seules les catégories qui contiennent au moins un plat correspondant
  // (au mot-clé saisi) sont proposées : une tuile qui mène à une liste vide
  // n'a aucune utilité.
  // Mode favoris : mes plats favoris ET tous les plats de mes restaurants
  // favoris ; seules leurs catégories sont proposées.
  const basePlats = favoritesOnly
    ? plats.filter((p) => dishFavs.ids.has(p.id) || favRestoIds.has(p.resto?.id))
    : plats;
  const baseRestaurants = favoritesOnly ? restaurants.filter((x) => favRestoIds.has(x.id)) : restaurants;
  const categoriesWithDishes = [...new Set(
    basePlats.filter(matchesQuery).flatMap((p) => p.postiches ?? []),
  )];
  // Une catégorie choisie qui n'a plus de plat (le mot-clé a changé) se retire.
  useEffect(() => {
    if (activePostiche && !categoriesWithDishes.includes(activePostiche)) setActivePostiche(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [categoriesWithDishes.join('|')]);

  // Plats de repas d'abord (thieb, burgers, sandwichs…), mélangés entre les
  // restaurants les plus proches ; puis le reste, mélangé de la même façon.
  const filteredPlats = mixDishes(
    basePlats
      // Catégories du plat lui-même (un plat peut en avoir plusieurs).
      .filter((p) => !activePostiche || p.postiches?.includes(activePostiche))
      .filter(matchesQuery),
  );

  const searchFor = (term) => {
    setQuery(term);
    saveRecentSearch(term);
  };

  const relancer = () => setReloadKey((k) => k + 1);

  return (
    <View style={S.container}>
      <TopBar title={r.title} onBellPress={() => navigation.navigate('Notifications')} unreadCount={unreadNotifs} onCartPress={() => navigation.navigate('Panier')} />

      {/* `handled` : toucher un résultat marche clavier ouvert, au lieu de
          devoir d'abord fermer le clavier ; le faire défiler le referme. */}
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: NAV_CLEARANCE }}
      >

        <View style={S.searchSection}>
          <Animated.View
            ref={searchBarRef}
            style={[S.searchBar, { transform: [{ translateY: barShift }] }]}
            onLayout={playEntrance}
          >
            <Ionicons name="search-outline" size={18} color={C.placeholder} />
            <TextInput
              ref={searchInputRef}
              style={S.searchInput}
              placeholder={tr('Plat, restaurant, quartier…')}
              placeholderTextColor={C.placeholder}
              value={query}
              onChangeText={setQuery}
              returnKeyType="search"
              onSubmitEditing={() => { saveRecentSearch(query); Keyboard.dismiss(); }}
              onEndEditing={() => saveRecentSearch(query)}
            />
            {/* Le chargement se lit dans la barre elle-même : la recherche
                part sans qu'on valide, il faut voir qu'elle travaille. */}
            {loadingRestaurants && query.length > 0 && <ActivityIndicator size="small" color={C.darkGreen} />}
            {query.length > 0 && <TouchableOpacity onPress={() => setQuery('')}><Ionicons name="close-circle" size={18} color={C.placeholder} /></TouchableOpacity>}
          </Animated.View>

          <Animated.View style={[S.filtersRow, revealStyle]}>
            <TouchableOpacity
              style={[S.filterChip, openOnly && S.filterChipActive]}
              onPress={() => setOpenOnly((v) => !v)}
            >
              <Ionicons name="time-outline" size={13} color={openOnly ? '#FFFFFF' : C.charcoal} />
              <Text style={[S.filterChipText, openOnly && S.filterChipTextActive]}>{tr('Ouverts')}</Text>
            </TouchableOpacity>
            {/* Limite toute la page à mes favoris (restaurants et plats). */}
            <TouchableOpacity
              style={[S.filterChip, favoritesOnly && S.filterChipActive]}
              onPress={toggleFavoritesOnly}
              accessibilityRole="button"
              accessibilityState={{ selected: favoritesOnly }}
            >
              <Ionicons name={favoritesOnly ? 'heart' : 'heart-outline'} size={13} color={favoritesOnly ? '#FFFFFF' : C.charcoal} />
              <Text style={[S.filterChipText, favoritesOnly && S.filterChipTextActive]}>{tr('Favoris')}</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>

        {/* Reste de la page : apparaît en fondu derrière la barre qui remonte.
            `restY` situe ce bloc dans la page pour le défilement vers
            « Découvrir » (les positions mesurées dedans lui sont relatives). */}
        <Animated.View
          style={revealStyle}
          onLayout={(e) => {
            restY.current = e.nativeEvent.layout.y;
            scrollToDiscoverIfPending();
          }}
        >
        {/* Raccourcis masqués dès qu'une recherche est en cours : ils n'ont
            plus de sens une fois que le client tape un mot-clé précis, et
            reviennent dès que la barre est vidée. */}
        {!query && !favoritesOnly && (
          <>
            {recentSearches.length > 0 && (
              <View style={S.section}>
                <Text style={S.sectionTitle}>{r.recent}</Text>
                <View>
                  {recentSearches.map((s) => (
                    <TouchableOpacity key={s} style={S.recentRow} onPress={() => searchFor(s)} accessibilityRole="button">
                      <Ionicons name="time-outline" size={18} color={C.placeholder} />
                      <Text style={S.recentRowText} numberOfLines={1}>{s}</Text>
                      <Ionicons name="chevron-forward" size={16} color={C.placeholder} />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

          </>
        )}

        <View
          style={S.section}
          onLayout={(e) => {
            discoverY.current = e.nativeEvent.layout.y;
            scrollToDiscoverIfPending();
          }}
        >
          <Text style={S.sectionTitle}>{r.discover}</Text>
          <View style={S.tabsRow}>
            {sections.map(s => (
              <TouchableOpacity key={s.id} style={[S.tab, activeSection === s.id && S.tabActive]} onPress={() => setActiveSection(s.id)}>
                <Text style={[S.tabText, activeSection === s.id && S.tabTextActive]}>{s.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {(activeSection === 'Tout' || activeSection === 'Plats') && (
            <View style={S.subSection}>
              {activeSection === 'Tout' && <Text style={S.subSectionTitle}>{r.dishes}</Text>}
              {/* Liste horizontale des catégories : filtre les plats par spécialité. */}
              <CategoryTiles active={activePostiche} onSelect={setActivePostiche} only={categoriesWithDishes} style={S.categoryTiles} />

              {loadingPlats && plats.length === 0 && (
                <View style={S.stateBox}>
                  <ActivityIndicator color={C.darkGreen} />
                  <Text style={S.stateText}>{tr('Chargement des plats…')}</Text>
                </View>
              )}
              {!loadingPlats && errorPlats && (
                <View style={S.stateBox}>
                  <Ionicons name="cloud-offline-outline" size={34} color={C.placeholder} />
                  <Text style={S.stateText}>{errorPlats}</Text>
                  <TouchableOpacity style={S.retryBtn} onPress={relancer}>
                    <Text style={S.retryBtnText}>{tr('Réessayer')}</Text>
                  </TouchableOpacity>
                </View>
              )}
              {!loadingPlats && !errorPlats && filteredPlats.length === 0 && (
                <Text style={S.emptyText}>
                  {favoritesOnly && dishFavs.ids.size === 0
                    ? tr('Aucun favori pour le moment. Touchez le cœur d’un restaurant ou d’un plat pour le retrouver ici.')
                    : r.noResults}
                </Text>
              )}

              {filteredPlats.map((plat) => {
                // Un plat reste listé même si son restaurant est fermé : on le
                // signale ici, sinon le client ne le découvrirait qu'en
                // ouvrant la fiche.
                const platFerme = plat.resto?.isOpen === false;
                return (
                  <TouchableOpacity key={plat.id} style={S.platCard} onPress={() => { saveRecentSearch(query); navigation.navigate('DetailPlat', { item: plat }); }}>
                    <View style={S.platImageBox}>
                      {/* Plat sans photo : vignette neutre, il reste
                          trouvable au lieu d'être écarté de la liste. */}
                      {plat.image
                        ? <Image source={plat.image} style={S.platImage} resizeMode="cover" />
                        : <View style={S.platImagePlaceholder}><Text style={S.platEmoji}>{plat.emoji}</Text></View>}
                      {platFerme && <ClosedOverlay compact />}
                      <TouchableOpacity
                        style={S.platHeartBtn}
                        onPress={() => dishFavs.toggle(plat)}
                        disabled={dishFavs.pending.includes(plat.id)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityRole="button"
                        accessibilityLabel={dishFavs.ids.has(plat.id) ? tr('Retirer des favoris') : tr('Ajouter aux favoris')}
                      >
                        <Ionicons
                          name={dishFavs.ids.has(plat.id) ? 'heart' : 'heart-outline'}
                          size={14}
                          color={dishFavs.ids.has(plat.id) ? C.favorite : C.charcoal}
                        />
                      </TouchableOpacity>
                    </View>
                    <View style={[S.platInfo, platFerme && S.cardInfoClosed]}>
                      <Text style={S.platName}>{plat.name}</Text>
                      <Text style={S.platRestau}>
                        {plat.restaurant}
                        {platFerme ? ` • ${r.closedNow}` : ''}
                      </Text>
                      <Text style={S.platPrix}>{plat.price.toLocaleString()} FCFA</Text>
                    </View>
                    <TouchableOpacity
                      style={[S.platAddBtn, platFerme && S.platAddBtnDisabled]}
                      onPress={() => navigation.navigate('DetailPlat', { item: plat })}
                    >
                      <Ionicons name="add" size={20} color="#FFFFFF" />
                    </TouchableOpacity>
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          {(activeSection === 'Tout' || activeSection === 'Restaurants') && (
            <View style={S.subSection}>
              {activeSection === 'Tout' && <Text style={S.subSectionTitle}>{r.restaurants}</Text>}

              {loadingRestaurants && baseRestaurants.length === 0 && (
                <View style={S.stateBox}>
                  <ActivityIndicator color={C.darkGreen} />
                  <Text style={S.stateText}>{tr('Recherche en cours…')}</Text>
                </View>
              )}
              {!loadingRestaurants && errorRestaurants && (
                <View style={S.stateBox}>
                  <Ionicons name="cloud-offline-outline" size={34} color={C.placeholder} />
                  <Text style={S.stateText}>{errorRestaurants}</Text>
                  <TouchableOpacity style={S.retryBtn} onPress={relancer}>
                    <Text style={S.retryBtnText}>{tr('Réessayer')}</Text>
                  </TouchableOpacity>
                </View>
              )}
              {!loadingRestaurants && !errorRestaurants && baseRestaurants.length === 0 && (
                <Text style={S.emptyText}>{favoritesOnly ? tr('Aucun restaurant favori.') : r.noResults}</Text>
              )}

              {baseRestaurants.map((resto) => (
                <TouchableOpacity key={resto.id} style={S.restaurantCard} onPress={() => { saveRecentSearch(query); navigation.navigate('DetailRestaurant', { restaurant: resto }); }}>
                  <View style={S.restaurantImageBox}>
                    <CoverImage source={resto.image} iconSize={36} />
                    {!resto.isOpen && <ClosedOverlay />}
                  </View>
                  <View style={[S.cardInfo, !resto.isOpen && S.cardInfoClosed]}>
                    <Text style={S.cardName}>{resto.name}</Text>
                    <Text style={S.cardSub}>{resto.cuisine}</Text>
                    <View style={S.cardMeta}>
                      {/* Préparation, puis livraison estimée (moto). */}
                      <Ionicons name="restaurant-outline" size={13} color={C.charcoal} />
                      <Text style={S.metaText}>{resto.time}</Text>
                      <View style={S.metaDot} />
                      <Ionicons name="bicycle-outline" size={14} color={C.charcoal} />
                      <Text style={S.metaText}>{resto.eta}</Text>
                      {/* Quartier : affiché uniquement quand il a pu être résolu. */}
                      {neighborhoods[resto.id] && (
                        <>
                          <View style={S.metaDot} />
                          <Ionicons name="location-outline" size={13} color={C.charcoal} />
                          <Text style={S.metaText}>{neighborhoods[resto.id]}</Text>
                        </>
                      )}
                    </View>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
        </Animated.View>
      </ScrollView>

      {/* Bouton « descendre le clavier » : on continue de naviguer sans
          devoir chercher la touche de retour. Sur iOS la vue ne rétrécit pas
          avec le clavier, on remonte donc le bouton de sa hauteur. */}
      {keyboard.visible ? (
        <TouchableOpacity
          style={[S.dismissKeyboardBtn, { bottom: 12 + (Platform.OS === 'ios' ? keyboard.height : 0) }]}
          onPress={() => Keyboard.dismiss()}
          accessibilityRole="button"
          accessibilityLabel={tr('Masquer le clavier')}
          hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
        >
          <Ionicons name="chevron-down" size={24} color="#FFFFFF" />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  categoryTiles: { marginHorizontal: -24 },
  platHeartBtn: { position: 'absolute', top: 6, left: 6, width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.9)', justifyContent: 'center', alignItems: 'center' },
  dismissKeyboardBtn: { position: 'absolute', right: 16, width: 48, height: 48, borderRadius: 24, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.25, shadowRadius: 6, elevation: 6 },
  searchSection: { paddingHorizontal: 24, paddingTop: 20, paddingBottom: 8 },
  // Même champ que le faux champ de l'accueil (hauteur, fond, bordure,
  // icône, police) : il remonte d'une page à l'autre sans changer d'aspect.
  searchBar: { height: 52, backgroundColor: C.white, borderWidth: 1, borderColor: C.border, borderRadius: 16, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 10, zIndex: 2 },
  searchInput: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.charcoal, paddingVertical: 0 },
  section: { paddingHorizontal: 24, marginTop: 28, gap: 14 },
  sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  sectionTitle: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  sectionSubtitle: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder, marginTop: 2 },
  seeAllText: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.gold },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  recentRowText: { flex: 1, fontSize: 15, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  recentTag: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.lightGray, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 8 },
  recentTagText: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  fillImage: { width: '100%', height: '100%' },
  bentoGrid: { gap: 6 },
  bentoRow: { flexDirection: 'row', gap: 6 },
  bentoFull: { height: 160, borderRadius: 14, overflow: 'hidden', justifyContent: 'flex-end', padding: 14 },
  bentoHalf: { flex: 1, height: 110, borderRadius: 14, overflow: 'hidden', justifyContent: 'flex-end', padding: 14 },
  bentoOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.38)' },
  bentoLabel: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.manrope.bold },
  tabsRow: { flexDirection: 'row', gap: 8 },
  tab: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 20, backgroundColor: C.offWhite, borderWidth: 1.5, borderColor: C.mediumGray },
  tabActive: { backgroundColor: C.darkGreen, borderColor: C.darkGreen },
  tabText: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  tabTextActive: { color: '#FFFFFF' },
  subSection: { gap: 12, marginTop: 4 },
  subSectionTitle: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.darkGray },
  categoryRow: { gap: 8, paddingVertical: 2 },
  categoryChip: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: 20, backgroundColor: C.offWhite, borderWidth: 1.5, borderColor: C.mediumGray },
  categoryChipActive: { backgroundColor: C.darkGreen, borderColor: C.darkGreen },
  categoryChipText: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  categoryChipTextActive: { color: '#FFFFFF' },
  emptyText: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.placeholder, paddingVertical: 8 },
  stateBox: { alignItems: 'center', justifyContent: 'center', gap: 12, paddingVertical: 28 },
  stateText: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.placeholder, textAlign: 'center', lineHeight: 21 },
  retryBtn: { height: 44, paddingHorizontal: 22, borderRadius: 100, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center' },
  retryBtnText: { color: '#FFFFFF', fontSize: 14, fontFamily: Fonts.manrope.bold },
  filtersRow: { flexDirection: 'row', gap: 8, marginTop: 12 },
  filterChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: C.offWhite, borderWidth: 1.5, borderColor: C.mediumGray },
  filterChipActive: { backgroundColor: C.darkGreen, borderColor: C.darkGreen },
  filterChipText: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  filterChipTextActive: { color: '#FFFFFF' },
  cuisineChip: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 20, backgroundColor: C.offWhite, borderWidth: 1.5, borderColor: C.mediumGray },
  cuisineChipActive: { backgroundColor: C.darkGreen, borderColor: C.darkGreen },
  cuisineChipText: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  cuisineChipTextActive: { color: '#FFFFFF' },
  platImagePlaceholder: { width: 90, height: 90, backgroundColor: C.lightGray, justifyContent: 'center', alignItems: 'center' },
  platEmoji: { fontSize: 32 },
  restaurantCard: { backgroundColor: C.white, borderRadius: 16, overflow: 'hidden', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 },
  restaurantImageBox: { height: 180, overflow: 'hidden' },
  cardInfo: { padding: 16, gap: 4 },
  // Restaurant fermé : le texte s'estompe en plus du voile sur la photo.
  cardInfoClosed: { opacity: 0.5 },
  cardName: { fontSize: 17, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  cardSub: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  cardMeta: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4, flexWrap: 'wrap' },
  metaDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: C.placeholder, marginHorizontal: 4 },
  metaText: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  platCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.white, borderRadius: 16, overflow: 'hidden', shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 2 },
  platImageBox: { width: 90, height: 90, overflow: 'hidden' },
  platImage: { width: 90, height: 90 },
  platInfo: { flex: 1, paddingHorizontal: 14, gap: 3 },
  platName: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.darkGreen },
  platRestau: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  platPrix: { fontSize: 14, fontFamily: Fonts.epilogue.bold, color: C.gold },
  platAddBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  // Bouton grisé quand le restaurant est fermé. Il reste cliquable : le
  // client ouvre la fiche du plat, où le refus lui est expliqué.
  platAddBtnDisabled: { opacity: 0.4 },
});
