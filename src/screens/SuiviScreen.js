import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
  Image,
  ActivityIndicator,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Fonts } from '../constants/theme';
import { addressDisplayLabel } from '../api/addresses';
import { useColors } from '../context/ThemeContext';
import { useLang, useTr } from '../context/LanguageContext';
import TopBar from '../components/TopBar';
import BottomNavBar from '../components/BottomNavBar';
import { useCart } from '../context/CartContext';
import { useActiveOrder } from '../context/OrderContext';
import {
  TRACKING_STAGES,
  trackingStageIndex,
  trackingContact,
  trackingHeadline,
  isOrderTrackable,
  canCustomerCancel,
  needsOnlinePayment,
} from '../api/tracking';
import { cancelOrder, getOrder } from '../api/orders';
import { paidAmount } from '../api/paidAmount';
import DeliveredOrderView from '../components/DeliveredOrderView';
import CancelledOrderView from '../components/CancelledOrderView';
import { useNetworkStatus } from '../components/OfflineBanner';
import { getRoute } from '../api/geo';
import { staticMapUri } from '../api/staticMap';
import { paymentLabelFor } from '../constants/payments';
import { describeVehicle } from '../api/reviews';
import { Alert } from '../components/AppAlert';
import { goToMain } from '../navigation/goToMain';
import { dateLocale } from '../i18n/tr';
import { SUPPORT_TEL_URL } from '../constants/support';

/**
 * Le retour ne doit jamais renvoyer dans le tunnel de commande (Récap,
 * Paiement...) qui a mené ici : une fois la commande passée et le panier
 * vidé, ces écrans n'ont plus de sens. On réinitialise la pile vers l'onglet
 * Commandes du tab bar principal.
 */
const goToHistoryFrom = (navigation) => () => {
  navigation.reset({
    index: 0,
    routes: [{ name: 'Main', params: { initialTab: 'Commandes' } }],
  });
};

/** Évite de recharger carte et itinéraire pour un déplacement de quelques mètres. */
const roundCoord = (value) => (value == null ? null : Math.round(value * 10000) / 10000);

/** « Moussa Diop » → « MD » : avatar de repli sans photo. */
const initials = (name) =>
  (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';

const formatHour = (date) =>
  date.toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' });

/**
 * Itinéraire routier entre deux points, recalculé seulement quand l'un des
 * deux bouge vraiment (coordonnées arrondies à ~10 m).
 */
function useRoute(from, to) {
  const [route, setRoute] = useState(null);
  const fLat = roundCoord(from?.latitude);
  const fLng = roundCoord(from?.longitude);
  const tLat = roundCoord(to?.latitude);
  const tLng = roundCoord(to?.longitude);
  useEffect(() => {
    if (fLat == null || fLng == null || tLat == null || tLng == null) {
      setRoute(null);
      return undefined;
    }
    let active = true;
    getRoute({ latitude: fLat, longitude: fLng }, { latitude: tLat, longitude: tLng })
      .then((r) => { if (active) setRoute(r); })
      .catch(() => {});
    return () => { active = false; };
  }, [fLat, fLng, tLat, tLng]);
  return route;
}

export default function SuiviScreen({ navigation }) {
  const C = useColors();
  const S = useMemo(() => styles(C), [C]);
  const { t } = useLang();
  const tr = useTr();
  const trk = t.tracking;
  const insets = useSafeAreaInsets();
  const { width: screenW, height: screenH } = useWindowDimensions();
  const { lastOrder, setLastOrder } = useCart();
  const { order: activeOrder, courierPosition, loading, trackOrder, stopTracking, refresh } = useActiveOrder();
  const isOnline = useNetworkStatus();
  const [cancelling, setCancelling] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  // Fait avancer « dans 12 min » sans attendre une nouvelle position.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Dernière commande suivie par le contexte sur cet écran : quand elle se
  // termine, le contexte la relâche (null) et l'écran doit la relire pour
  // afficher son état final — `lastOrder` n'en garde qu'une photo ancienne
  // (souvent « en livraison »).
  const [seenId, setSeenId] = useState(null);
  const [closedOrder, setClosedOrder] = useState(null);
  useEffect(() => {
    if (activeOrder?.id) setSeenId(activeOrder.id);
  }, [activeOrder?.id]);
  useEffect(() => {
    if (activeOrder || !seenId) return undefined;
    let alive = true;
    getOrder(seenId)
      .then((fresh) => { if (alive && fresh && !isOrderTrackable(fresh)) setClosedOrder(fresh); })
      .catch(() => {});
    return () => { alive = false; };
  }, [activeOrder, seenId]);

  // La commande ouverte depuis l'historique n'est pas forcément celle que le
  // contexte suivait : on la lui confie pour que l'abonnement temps réel se
  // rattache à elle — un seul abonnement, tenu par le contexte. Jamais une
  // commande que le contexte vient de relâcher (terminée) : on la
  // re-suivrait en boucle sur une photo périmée.
  useEffect(() => {
    if (
      lastOrder?.id
      && lastOrder.id !== activeOrder?.id
      && lastOrder.id !== seenId
      && isOrderTrackable(lastOrder)
    ) {
      void trackOrder(lastOrder);
    }
  }, [lastOrder, activeOrder?.id, seenId, trackOrder]);

  // Aucune commande fabriquée : en cours (contexte), terminée (relue), ou
  // celle transmise par l'écran appelant.
  const order = activeOrder
    ?? (closedOrder && closedOrder.id === seenId ? closedOrder : null)
    ?? lastOrder
    ?? null;

  const status = order?.status;
  const courierAssigned = !!order?.delivery?.courierId;
  const isFinished = status === 'DELIVERED' || status === 'CANCELLED';

  // Les trois points de la course : restaurant, client et — une fois la
  // course acceptée — le livreur. Position poussée en temps réel d'abord ;
  // `delivery.lastLat/lastLng` n'est qu'un repli (dernier point en base).
  const restaurant = order?.restaurant ?? null;
  const restoPoint = restaurant?.latitude != null && restaurant?.longitude != null
    ? { latitude: restaurant.latitude, longitude: restaurant.longitude }
    : null;
  const destPoint = order?.deliveryAddress?.latitude != null && order?.deliveryAddress?.longitude != null
    ? { latitude: order.deliveryAddress.latitude, longitude: order.deliveryAddress.longitude }
    : null;
  const courierLat = courierPosition?.latitude ?? order?.delivery?.lastLat ?? null;
  const courierLng = courierPosition?.longitude ?? order?.delivery?.lastLng ?? null;
  const courierPoint = courierAssigned && !isFinished && courierLat != null && courierLng != null
    ? { latitude: courierLat, longitude: courierLng }
    : null;

  // Itinéraire restaurant → client : affiché dès la commande passée, en
  // attendant le livreur. Une fois le repas récupéré (IN_TRANSIT), le tracé
  // part de la position réelle du livreur ; avant, le livreur rejoint le
  // restaurant.
  const mainRoute = useRoute(restoPoint, destPoint);
  const courierTarget = status === 'IN_TRANSIT' ? destPoint : restoPoint;
  const courierRoute = useRoute(courierPoint, courierPoint ? courierTarget : null);
  const pathRoute = status === 'IN_TRANSIT' && courierRoute ? courierRoute : mainRoute;
  const polyline = typeof pathRoute?.geometry === 'string' ? pathRoute.geometry : null;

  // Attente estimée (restaurant pas encore d'accord, puis recherche d'un
  // livreur), préparation estimée en cuisine, arrivée estimée dès qu'un
  // livreur a accepté la course.
  const headline = isFinished ? null : trackingHeadline(order, { mainRoute, courierRoute, now });

  // Carte : environ 45 % de l'écran, comme la maquette ; le panneau du bas
  // la recouvre légèrement.
  const mapH = Math.round(Math.min(Math.max(screenH * 0.48, 300), 460));
  const mapW = Math.round(screenW);

  // Marges du cadrage (zoom arrière) : restaurant, maison, livreur et tracé
  // restent loin des bords, sous les boutons Retour / Aide et au-dessus du
  // panneau qui recouvre le bas de la carte.
  //  - haut : zone système + boutons (12 + 44) + hauteur d'un repère (~40)
  //    + respiration ;
  //  - bas : recouvrement du panneau (24) + étiquette de position + respiration.
  // Si l'écran est trop court, les marges haut/bas sont réduites ensemble
  // pour garder au moins 90 points de carte utile.
  const mapPadding = (() => {
    let top = insets.top + 12 + 44 + 40 + 16;
    let bottom = 24 + 40 + 16;
    const side = 48;
    const room = mapH - 90;
    if (top + bottom > room) {
      const k = room / (top + bottom);
      top *= k;
      bottom *= k;
    }
    return { top, right: side, bottom, left: side };
  })();
  const [mapSource, setMapSource] = useState(null);
  const [mapFailed, setMapFailed] = useState(false);
  const anchor = restoPoint ?? destPoint;
  const second = restoPoint ? destPoint : null;
  const mapKey = [
    roundCoord(anchor?.latitude), roundCoord(anchor?.longitude),
    roundCoord(second?.latitude), roundCoord(second?.longitude),
    roundCoord(courierPoint?.latitude), roundCoord(courierPoint?.longitude),
    polyline ?? '', mapW, mapH, Math.round(insets.top),
  ].join('|');

  useEffect(() => {
    if (!anchor) {
      setMapSource(null);
      return undefined;
    }
    let active = true;
    setMapFailed(false);
    staticMapUri({
      latitude: roundCoord(anchor.latitude),
      longitude: roundCoord(anchor.longitude),
      toLatitude: second ? roundCoord(second.latitude) : undefined,
      toLongitude: second ? roundCoord(second.longitude) : undefined,
      viaLatitude: courierPoint ? roundCoord(courierPoint.latitude) : undefined,
      viaLongitude: courierPoint ? roundCoord(courierPoint.longitude) : undefined,
      polyline: polyline ?? undefined,
      labeled: true,
      // Un seul point (adresse sans restaurant connu) : carte centrée, un
      // cran plus large qu'avant pour situer le quartier.
      zoom: second ? undefined : 14,
      padding: mapPadding,
      width: Math.min(Math.max(mapW, 120), 1280),
      height: Math.min(Math.max(mapH, 120), 1280),
    })
      .then((source) => { if (active) setMapSource(source); })
      .catch(() => { if (active) setMapSource(null); });
    return () => { active = false; };
    // mapKey résume toutes les entrées : éviter de recharger l'image à
    // chaque rendu pour des objets recréés mais identiques.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapKey]);

  // Fraîcheur de la position du livreur.
  const positionTime = courierPosition?.timestamp ?? order?.delivery?.lastLocAt ?? null;
  const positionLabel = courierPoint && positionTime ? formatHour(new Date(positionTime)) : null;

  if (!order) {
    return (
      <View style={S.container}>
        <TopBar title={trk.title} showBack onBackPress={goToHistoryFrom(navigation)} />
        <View style={S.emptyWrap}>
          {loading ? (
            <ActivityIndicator color={C.darkGreen} />
          ) : !isOnline ? (
            // Hors ligne, « aucune commande en cours » faisait croire au
            // client que sa commande avait disparu.
            <>
              <Ionicons name="cloud-offline-outline" size={44} color={C.darkGreen} />
              <Text style={S.emptyTitle}>{trk.offlineTitle}</Text>
              <Text style={S.emptySub}>{trk.offlineSub}</Text>
              <TouchableOpacity style={S.emptyBtn} onPress={() => { void refresh(); }} accessibilityRole="button">
                <Text style={S.emptyBtnText}>{trk.retry}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Ionicons name="bag-handle-outline" size={44} color={C.darkGreen} />
              <Text style={S.emptyTitle}>{trk.noActiveOrderTitle}</Text>
              <Text style={S.emptySub}>{trk.noActiveOrderSub}</Text>
              <TouchableOpacity style={S.emptyBtn} onPress={goToHistoryFrom(navigation)}>
                <Text style={S.emptyBtnText}>{trk.backToHistory}</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
        <BottomNavBar activeTab="Commandes" onTabPress={(tab) => goToMain(navigation, tab)} />
      </View>
    );
  }

  const goToHistory = goToHistoryFrom(navigation);

  // Commande remise : page « Bon appétit ! » (notation, reçu, recommander).
  if (status === 'DELIVERED') {
    return (
      <DeliveredOrderView
        order={order}
        navigation={navigation}
        onBack={goToHistory}
        onReviewed={() => setClosedOrder((prev) => (prev ? { ...prev, review: { id: 'local' } } : prev))}
      />
    );
  }

  // Commande annulée ou expirée : page dédiée (motif, remboursement).
  if (status === 'CANCELLED' || order.archivedAt) {
    return <CancelledOrderView order={order} navigation={navigation} onBack={goToHistory} />;
  }

  // ---------- Statut et frise ----------
  const stageIndex = trackingStageIndex(order);
  const stageLabels = [tr('Confirmée'), tr('En cuisine'), tr('En route'), tr('Livrée')];
  let statusPill;
  switch (status) {
    case 'PENDING': statusPill = tr('En attente'); break;
    case 'ACCEPTED':
    case 'PREPARING': statusPill = tr('En cuisine'); break;
    case 'READY_FOR_PICKUP': statusPill = courierAssigned ? tr('Récupération') : tr('Recherche d’un livreur'); break;
    case 'IN_TRANSIT': statusPill = tr('En route'); break;
    default: statusPill = null;
  }

  // ---------- Contact : restaurant, puis livreur ----------
  const contactKind = trackingContact(order);
  const courierProfile = order.delivery?.courier ?? null;
  const contact = contactKind === 'courier'
    ? {
        name: courierProfile?.name ?? order.delivery?.courierName ?? trk.courier,
        role: tr('votre livreur'),
        phone: courierProfile?.phone ?? order.delivery?.phone ?? null,
        photo: courierProfile?.avatarUrl ?? null,
        sub: status === 'READY_FOR_PICKUP'
          ? tr('Récupère votre commande au restaurant')
          : (describeVehicle(courierProfile) ?? tr('En route vers vous')),
      }
    : {
        name: restaurant?.name ?? tr('Le restaurant'),
        role: tr('votre restaurant'),
        phone: restaurant?.phone ?? null,
        photo: restaurant?.imageUrl ?? null,
        sub: status === 'PENDING'
          ? tr('Doit confirmer votre commande')
          : status === 'READY_FOR_PICKUP'
            ? tr('Commande prête · recherche d’un livreur')
            : tr('Prépare votre commande'),
      };

  const callErrorSub = contactKind === 'courier'
    ? trk.callErrorSub
    : tr('Le numéro du restaurant n’est pas disponible pour le moment.');
  const openContact = (scheme) => {
    if (!contact.phone) {
      Alert.alert(trk.callErrorTitle, callErrorSub);
      return;
    }
    Linking.openURL(`${scheme}:${contact.phone}`).catch(() => {
      Alert.alert(trk.callErrorTitle, callErrorSub);
    });
  };

  const openHelp = () => {
    Alert.alert(tr('Besoin d’aide ?'), tr('Un souci avec votre commande ? Signalez-le ou appelez le service client.'), [
      { text: tr('Signaler un problème'), onPress: () => navigation.navigate('Litige', { order }) },
      { text: tr('Appeler le service client'), onPress: () => Linking.openURL(SUPPORT_TEL_URL).catch(() => {}) },
      { text: tr('Fermer'), style: 'cancel' },
    ]);
  };

  // ---------- Récapitulatif ----------
  const items = order.items ?? [];
  const itemCount = items.reduce((n, i) => n + (i.quantity ?? 0), 0);
  const payLabel = paymentLabelFor(order.paymentMethod);
  const deliveryAddr = order.deliveryAddress;
  const summaryParts = [
    restaurant?.name,
    itemCount === 1 ? tr('1 article') : tr('{n} articles', { n: itemCount }),
    `${paidAmount(order).toLocaleString('fr-FR')} FCFA`,
    payLabel,
  ].filter(Boolean);

  const showPay = needsOnlinePayment(order);
  const showCancel = canCustomerCancel(order);

  const confirmCancel = () => {
    if (cancelling) return;
    Alert.alert(trk.cancelConfirmTitle, trk.cancelConfirmMsg, [
      { text: trk.cancelKeep, style: 'cancel' },
      {
        text: trk.cancelConfirmYes,
        style: 'destructive',
        onPress: async () => {
          setCancelling(true);
          try {
            const cancelled = await cancelOrder(order.id, 'Annulée par le client');
            // La commande close reste affichée via lastOrder ; le contexte
            // cesse de la suivre.
            setLastOrder({ ...order, ...cancelled });
            await stopTracking();
            // Relecture : le détail porte qui a annulé et l'état du
            // remboursement, que la réponse d'annulation n'inclut pas.
            getOrder(order.id).then((fresh) => { if (fresh) setLastOrder(fresh); }).catch(() => {});
          } catch (e) {
            Alert.alert(trk.cancelErrorTitle, e.message);
          } finally {
            setCancelling(false);
          }
        },
      },
    ]);
  };

  return (
    <View style={S.container}>
      {/* ---------- Carte ---------- */}
      <View style={[S.map, { height: mapH }]}>
        {mapSource && !mapFailed ? (
          <Image
            source={mapSource}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            fadeDuration={0}
            onError={() => setMapFailed(true)}
            accessibilityLabel={tr('Carte de la livraison')}
          />
        ) : (
          <View style={S.mapFallback}>
            <Ionicons name="map-outline" size={36} color={C.placeholder} />
            <Text style={S.mapFallbackText}>
              {anchor ? tr('Carte indisponible pour le moment') : tr('Position non renseignée')}
            </Text>
          </View>
        )}

        <View style={[S.mapTopRow, { top: insets.top + 12 }]}>
          <TouchableOpacity
            style={S.roundBtn}
            onPress={goToHistory}
            accessibilityRole="button"
            accessibilityLabel={t.nav.backLabel}
          >
            <Ionicons name="arrow-back" size={22} color={C.charcoal} />
          </TouchableOpacity>
          <TouchableOpacity style={S.helpBtn} onPress={openHelp} accessibilityRole="button">
            <Ionicons name="help-circle-outline" size={18} color={C.charcoal} />
            <Text style={S.helpBtnText}>{tr('Aide')}</Text>
          </TouchableOpacity>
        </View>

        {positionLabel ? (
          <View style={S.positionChip}>
            <Ionicons name="bicycle" size={14} color={C.darkGreen} />
            <Text style={S.positionChipText}>{tr('Position à {time}', { time: positionLabel })}</Text>
          </View>
        ) : null}
      </View>

      {/* ---------- Panneau ---------- */}
      <ScrollView
        style={S.sheet}
        contentContainerStyle={[S.sheetContent, { paddingBottom: insets.bottom + 24 }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={S.handle} />

        {isFinished ? (
          <View style={S.finishedBanner}>
            <Ionicons
              name={status === 'DELIVERED' ? 'checkmark-circle' : 'close-circle'}
              size={40}
              color={status === 'DELIVERED' ? C.darkGreen : '#DC2626'}
            />
            <Text style={S.finishedTitle}>
              {status === 'DELIVERED' ? trk.deliveredTitle : trk.cancelledTitle}
            </Text>
            <Text style={S.finishedSub}>
              {status === 'DELIVERED' ? trk.deliveredSub : trk.cancelledSub}
            </Text>
          </View>
        ) : (
          <>
            {/* Préparation estimée (plat chez le restaurant) puis arrivée
                estimée (livreur trouvé) + statut */}
            <View style={S.etaRow}>
              <View style={{ flex: 1 }}>
                {headline?.kind === 'arrival' ? (
                  <>
                    <Text style={S.etaLabel}>{trk.eta}</Text>
                    <View style={S.etaLine}>
                      <Text style={S.etaTime}>
                        {headline.minutes != null ? formatHour(new Date(now + headline.minutes * 60_000)) : '—'}
                      </Text>
                      <Text style={S.etaIn}>
                        {headline.minutes != null
                          ? tr('dans {n} min', { n: Math.max(1, headline.minutes) })
                          : tr('Calcul en cours…')}
                      </Text>
                    </View>
                  </>
                ) : headline?.kind === 'wait' ? (
                  <>
                    <Text style={S.etaLabel}>{tr('Attente estimée')}</Text>
                    <View style={S.etaLine}>
                      <Text style={S.etaTime}>{formatHour(new Date(headline.until))}</Text>
                      <Text style={S.etaIn}>
                        {headline.phase === 'courier'
                          ? headline.minutes > 0
                            ? tr('Recherche d’un livreur · {n} min', { n: headline.minutes })
                            : tr('Recherche d’un livreur')
                          : headline.minutes > 0
                            ? tr('Réponse du restaurant · {n} min', { n: headline.minutes })
                            : tr('En attente du restaurant')}
                      </Text>
                    </View>
                  </>
                ) : (
                  <>
                    <Text style={S.etaLabel}>{tr('Préparation estimée')}</Text>
                    <View style={S.etaLine}>
                      <Text style={S.etaTime}>
                        {headline?.readyAt != null ? formatHour(new Date(headline.readyAt)) : '—'}
                      </Text>
                      <Text style={S.etaIn}>
                        {headline?.minutes == null
                          ? tr('En attente du restaurant')
                          : headline.minutes === 0
                            ? tr('D’un instant à l’autre')
                            : tr('prête dans {n} min', { n: headline.minutes })}
                      </Text>
                    </View>
                  </>
                )}
              </View>
              {statusPill ? (
                <View style={S.statusPill}>
                  <Text style={S.statusPillText} numberOfLines={1}>{statusPill}</Text>
                </View>
              ) : null}
            </View>

            {/* Frise des étapes */}
            <View style={S.stepper} accessibilityRole="progressbar">
              {TRACKING_STAGES.map((id, i) => {
                const done = i < stageIndex;
                const active = i === stageIndex;
                return (
                  <View key={id} style={S.stepCol}>
                    <View style={S.stepTrack}>
                      <View style={[S.stepLine, i === 0 && S.stepLineHidden, (done || active) && S.stepLineDone]} />
                      {done ? (
                        <View style={[S.stepDot, S.stepDotDone]}>
                          <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                        </View>
                      ) : active ? (
                        <View style={[S.stepDot, S.stepDotActive]} />
                      ) : (
                        <View style={S.stepDot} />
                      )}
                      <View
                        style={[
                          S.stepLine,
                          i === TRACKING_STAGES.length - 1 && S.stepLineHidden,
                          done && S.stepLineDone,
                        ]}
                      />
                    </View>
                    <Text
                      style={[S.stepLabel, (done || active) && S.stepLabelOn]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                    >
                      {stageLabels[i]}
                    </Text>
                  </View>
                );
              })}
            </View>

            {/* Restaurant tant que la commande est chez lui, livreur ensuite */}
            <View style={S.contactCard}>
              {contact.photo ? (
                <Image source={{ uri: contact.photo }} style={S.avatar} />
              ) : (
                <View style={[S.avatar, S.avatarInitials]}>
                  <Text style={S.avatarText}>{initials(contact.name)}</Text>
                </View>
              )}
              <View style={S.contactText}>
                <Text style={S.contactName} numberOfLines={2}>
                  {contact.name}
                  <Text style={S.contactRole}>{` · ${contact.role}`}</Text>
                </Text>
                <Text style={S.contactSub} numberOfLines={2}>{contact.sub}</Text>
              </View>
              <TouchableOpacity
                style={S.msgBtn}
                onPress={() => openContact('sms')}
                accessibilityRole="button"
                accessibilityLabel={tr('Envoyer un message')}
              >
                <Ionicons name="chatbubble-outline" size={18} color={C.darkGreen} />
              </TouchableOpacity>
              <TouchableOpacity
                style={S.callBtn}
                onPress={() => openContact('tel')}
                accessibilityRole="button"
                accessibilityLabel={tr('Appeler')}
              >
                <Ionicons name="call-outline" size={18} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            {/* Code de remise — généré dès que la commande est prête. */}
            {order.deliveryCode ? (
              <View style={S.codeCard}>
                <Ionicons name="lock-closed-outline" size={20} color="rgba(255,255,255,0.75)" />
                <View style={{ flex: 1 }}>
                  <Text style={S.codeTitle}>{tr('Code de remise')}</Text>
                  <Text style={S.codeSub}>{tr('À donner au livreur à l’arrivée')}</Text>
                </View>
                <Text style={S.codeDigits} accessibilityLabel={order.deliveryCode.split('').join(' ')}>
                  {order.deliveryCode}
                </Text>
              </View>
            ) : null}

            {showPay ? (
              <View style={S.payPendingCard}>
                <Text style={S.payPendingTitle}>{trk.payPendingTitle}</Text>
                <Text style={S.payPendingSub}>{trk.payPendingSub}</Text>
                <TouchableOpacity
                  style={S.payNowBtn}
                  onPress={() => navigation.navigate('Paiement', { orderId: order.id })}
                  accessibilityRole="button"
                >
                  <Text style={S.payNowBtnText}>{trk.payNow}</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </>
        )}

        {/* Récapitulatif repliable : « Chez Fatou · 3 articles · 9 000 FCFA · Wave » */}
        <TouchableOpacity
          style={S.summaryRow}
          onPress={() => setShowDetails((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: showDetails }}
        >
          <Text style={S.summaryText} numberOfLines={1}>
            {summaryParts.map((part, i) => (
              <Text key={i} style={i === 0 ? S.summaryStrong : null}>
                {i > 0 ? ' · ' : ''}{part}
              </Text>
            ))}
          </Text>
          <Ionicons name={showDetails ? 'chevron-down' : 'chevron-forward'} size={18} color={C.charcoal} />
        </TouchableOpacity>

        {showDetails ? (
          <View style={S.details}>
            {items.map((item, i) => (
              <View key={item.id ?? i} style={S.detailLine}>
                <Text style={S.detailItem}>{item.quantity}× {item.name}</Text>
                <Text style={S.detailPrice}>{(item.unitPrice ?? 0).toLocaleString('fr-FR')} FCFA</Text>
              </View>
            ))}
            <View style={[S.detailLine, S.detailTotal]}>
              <Text style={S.detailTotalText}>{trk.total}</Text>
              <Text style={S.detailTotalText}>{paidAmount(order).toLocaleString('fr-FR')} FCFA</Text>
            </View>
            <View style={S.detailInfo}>
              <Ionicons name="location-outline" size={18} color={C.darkGreen} />
              <View style={{ flex: 1 }}>
                <Text style={S.detailInfoLabel}>{trk.deliveryAddressLabel}</Text>
                <Text style={S.detailInfoValue}>
                  {deliveryAddr?.label ? `${addressDisplayLabel(deliveryAddr.label)} — ` : ''}{deliveryAddr?.line ?? '—'}
                </Text>
              </View>
            </View>
            <View style={S.detailInfo}>
              <Ionicons name="card-outline" size={18} color={C.darkGreen} />
              <View style={{ flex: 1 }}>
                <Text style={S.detailInfoLabel}>{trk.paymentLabel}</Text>
                <Text style={S.detailInfoValue}>{payLabel}</Text>
              </View>
            </View>
          </View>
        ) : null}

        {showCancel ? (
          <TouchableOpacity
            style={S.cancelLink}
            onPress={confirmCancel}
            disabled={cancelling}
            accessibilityRole="button"
          >
            {cancelling
              ? <ActivityIndicator color="#DC2626" />
              : <Text style={S.cancelLinkText}>{trk.cancelOrder}</Text>}
          </TouchableOpacity>
        ) : null}

        {isFinished ? (
          <View style={S.finishedActions}>
            {status === 'DELIVERED' && !order.review ? (
              <TouchableOpacity
                style={S.primaryBtn}
                onPress={() => navigation.navigate('Evaluation', { orderId: order.id })}
              >
                <Text style={S.primaryBtnText}>{trk.rateOrder}</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={S.primaryBtn} onPress={goToHistory}>
                <Text style={S.primaryBtnText}>{trk.backToHistory}</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={S.outlineBtn}
              onPress={() => navigation.navigate('Litige', { order })}
            >
              <Text style={S.outlineBtnText}>{tr('Signaler un problème')}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },

  // Carte
  map: { width: '100%', backgroundColor: C.lightGray, overflow: 'hidden' },
  mapFallback: { ...StyleSheet.absoluteFillObject, justifyContent: 'center', alignItems: 'center', gap: 8 },
  mapFallbackText: { fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.placeholder },
  mapTopRow: {
    position: 'absolute',
    left: 20,
    right: 20,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  roundBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: C.white,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  helpBtn: {
    height: 40,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: C.white,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 3,
  },
  helpBtnText: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  positionChip: {
    position: 'absolute',
    left: 20,
    bottom: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: C.white,
  },
  positionChipText: { fontSize: 12, fontFamily: Fonts.manrope.semiBold, color: C.darkGreen },

  // Panneau
  sheet: {
    flex: 1,
    marginTop: -24,
    backgroundColor: C.cream,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  sheetContent: { paddingHorizontal: 20, paddingTop: 10, gap: 16 },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.border },

  etaRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  etaLabel: {
    fontSize: 11,
    fontFamily: Fonts.manrope.bold,
    color: C.darkGray,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  etaLine: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 2 },
  etaTime: { fontSize: 34, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  etaIn: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  statusPill: {
    maxWidth: 150,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: 'rgba(202,138,4,0.16)',
    marginBottom: 6,
  },
  statusPillText: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.gold },

  // Frise
  stepper: { flexDirection: 'row' },
  stepCol: { flex: 1, alignItems: 'center', gap: 6 },
  stepTrack: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  stepLine: { flex: 1, height: 3, backgroundColor: C.lightGray },
  stepLineHidden: { backgroundColor: 'transparent' },
  stepLineDone: { backgroundColor: C.darkGreen },
  stepDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: C.border,
    backgroundColor: C.white,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepDotDone: { backgroundColor: C.darkGreen, borderColor: C.darkGreen },
  stepDotActive: {
    width: 24,
    height: 24,
    borderRadius: 6,
    borderColor: C.activeGold,
    backgroundColor: C.activeGold,
  },
  stepLabel: { fontSize: 12, fontFamily: Fonts.manrope.medium, color: C.placeholder },
  stepLabelOn: { fontFamily: Fonts.manrope.bold, color: C.charcoal },

  // Contact
  contactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.lightGray,
  },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.offWhite },
  avatarInitials: { backgroundColor: C.mediumGreen, justifyContent: 'center', alignItems: 'center' },
  avatarText: { fontSize: 16, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },
  contactText: { flex: 1, gap: 2 },
  contactName: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  contactRole: { fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  contactSub: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  msgBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    borderColor: C.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  callBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },

  // Code de remise
  codeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 18,
    backgroundColor: C.darkGreen,
  },
  codeTitle: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },
  codeSub: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: 'rgba(255,255,255,0.7)' },
  codeDigits: {
    fontSize: 28,
    fontFamily: Fonts.epilogue.bold,
    color: C.lightGold,
    letterSpacing: 6,
  },

  payPendingCard: {
    backgroundColor: C.offWhite,
    borderRadius: 18,
    padding: 16,
    gap: 6,
    borderWidth: 1.5,
    borderColor: C.gold,
  },
  payPendingTitle: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.darkGreen },
  payPendingSub: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.charcoal, lineHeight: 19 },
  payNowBtn: {
    marginTop: 6,
    height: 46,
    borderRadius: 12,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  payNowBtnText: { fontSize: 14, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },

  // Récapitulatif
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  summaryText: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  summaryStrong: { fontFamily: Fonts.manrope.bold, color: C.charcoal },
  details: { backgroundColor: C.offWhite, borderRadius: 16, padding: 16, gap: 10 },
  detailLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  detailItem: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.charcoal },
  detailPrice: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },
  detailTotal: { paddingTop: 10, borderTopWidth: 1, borderTopColor: C.mediumGray },
  detailTotalText: { fontSize: 15, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  detailInfo: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 4 },
  detailInfoLabel: {
    fontSize: 11,
    fontFamily: Fonts.manrope.bold,
    color: C.placeholder,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  detailInfoValue: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.charcoal },

  cancelLink: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  cancelLinkText: {
    fontSize: 14,
    fontFamily: Fonts.manrope.semiBold,
    color: '#DC2626',
    textDecorationLine: 'underline',
  },

  // Commande terminée
  finishedBanner: { alignItems: 'center', gap: 6, paddingVertical: 12 },
  finishedTitle: { fontSize: 20, fontFamily: Fonts.epilogue.bold, color: C.darkGreen, textAlign: 'center' },
  finishedSub: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.placeholder, textAlign: 'center' },
  finishedActions: { gap: 10 },
  primaryBtn: {
    height: 48,
    borderRadius: 14,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primaryBtnText: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },
  outlineBtn: {
    height: 48,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: '#DC2626',
    justifyContent: 'center',
    alignItems: 'center',
  },
  outlineBtnText: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: '#DC2626' },

  // Aucune commande
  emptyWrap: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32, gap: 12 },
  emptyTitle: { fontSize: 20, fontFamily: Fonts.epilogue.bold, color: C.darkGreen, textAlign: 'center' },
  emptySub: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.placeholder, textAlign: 'center', lineHeight: 21 },
  emptyBtn: {
    marginTop: 8,
    height: 50,
    paddingHorizontal: 26,
    borderRadius: 100,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyBtnText: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },
});
