import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Linking,
  Image,
  ActivityIndicator,
} from 'react-native';
import { Fonts } from '../constants/theme';
import { addressDisplayLabel } from '../api/addresses';
import { useColors } from '../context/ThemeContext';
import { useLang } from '../context/LanguageContext';
import TopBar from '../components/TopBar';
import BottomNavBar from '../components/BottomNavBar';
import { useCart } from '../context/CartContext';
import { useActiveOrder } from '../context/OrderContext';
import {
  TRACKING_STEP_IDS,
  resolveTrackingStep,
  isOrderTrackable,
  canCustomerCancel,
  needsOnlinePayment,
} from '../api/tracking';
import { cancelOrder } from '../api/orders';
import { useNetworkStatus } from '../components/OfflineBanner';
import { getRoute } from '../api/geo';
import { staticMapUri } from '../api/staticMap';
import { paymentLabelFor } from '../constants/payments';
import { describeVehicle, vehicleIcon } from '../api/reviews';
import { Alert } from '../components/AppAlert';
import { goToMain } from '../navigation/goToMain';
import { dateLocale } from '../i18n/tr';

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

/** Évite de recharger l'image de carte pour un déplacement de quelques mètres. */
const roundCoord = (value) => (value == null ? null : Math.round(value * 10000) / 10000);

export default function SuiviScreen({ navigation }) {
  const C = useColors();
  const S = styles(C);
  const { t } = useLang();
  const tr = t.tracking;
  const { lastOrder, setLastOrder } = useCart();
  const { order: activeOrder, courierPosition, loading, trackOrder, stopTracking, refresh } = useActiveOrder();
  const isOnline = useNetworkStatus();
  const [cancelling, setCancelling] = useState(false);

  // La commande ouverte depuis l'historique n'est pas forcément celle que le
  // contexte suivait : on la lui confie pour que l'abonnement temps réel se
  // rattache à elle — un seul abonnement, tenu par le contexte.
  useEffect(() => {
    if (lastOrder?.id && lastOrder.id !== activeOrder?.id && isOrderTrackable(lastOrder)) {
      void trackOrder(lastOrder);
    }
  }, [lastOrder?.id, activeOrder?.id, trackOrder]);

  // Le contexte cesse de suivre une commande terminée ; `lastOrder` garde
  // alors le dernier état connu du serveur, qui reste une donnée réelle et
  // permet d'afficher le récapitulatif de fin. Aucune commande fabriquée :
  // sans l'un ni l'autre, l'écran dit simplement qu'il n'y a rien à suivre.
  const order = activeOrder ?? lastOrder ?? null;

  // Trajet restant du livreur jusqu'au client : distance et durée réelles.
  const [trip, setTrip] = useState(null);
  // Position poussée en temps réel d'abord ; `delivery.lastLat/lastLng` n'est
  // qu'un repli (dernier point enregistré en base, jusqu'à une minute vieux).
  const courierLat = courierPosition?.latitude ?? order?.delivery?.lastLat ?? null;
  const courierLng = courierPosition?.longitude ?? order?.delivery?.lastLng ?? null;
  const destLat = order?.deliveryAddress?.latitude ?? null;
  const destLng = order?.deliveryAddress?.longitude ?? null;

  useEffect(() => {
    if (courierLat == null || courierLng == null || destLat == null || destLng == null) {
      setTrip(null);
      return;
    }
    let active = true;
    getRoute(
      { latitude: courierLat, longitude: courierLng },
      { latitude: destLat, longitude: destLng },
    )
      .then((r) => { if (active) setTrip(r); })
      .catch(() => {});
    return () => { active = false; };
  }, [courierLat, courierLng, destLat, destLng]);

  // Heure d'arrivée estimée = maintenant + durée du trajet restant.
  const etaLabel = trip
    ? new Date(Date.now() + trip.durationMin * 60_000).toLocaleTimeString(dateLocale(), {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

  // Carte statique servie par notre API (le jeton Mapbox reste côté serveur) :
  // aucune dépendance native supplémentaire, et l'image se recharge dès que la
  // position poussée change. On centre sur le livreur quand il est connu,
  // sinon sur l'adresse de livraison — qui reste une information utile.
  const [mapSource, setMapSource] = useState(null);
  const [mapFailed, setMapFailed] = useState(false);
  const mapLat = roundCoord(courierLat ?? destLat);
  const mapLng = roundCoord(courierLng ?? destLng);
  const mapToLat = courierLat != null ? roundCoord(destLat) : null;
  const mapToLng = courierLng != null ? roundCoord(destLng) : null;

  useEffect(() => {
    if (mapLat == null || mapLng == null) {
      setMapSource(null);
      return undefined;
    }
    let active = true;
    setMapFailed(false);
    staticMapUri({
      latitude: mapLat,
      longitude: mapLng,
      toLatitude: mapToLat ?? undefined,
      toLongitude: mapToLng ?? undefined,
      width: 640,
      height: 320,
    })
      .then((source) => { if (active) setMapSource(source); })
      .catch(() => { if (active) setMapSource(null); });
    return () => { active = false; };
  }, [mapLat, mapLng, mapToLat, mapToLng]);

  // Fraîcheur de la position : le client doit pouvoir juger si le point
  // affiché date de dix secondes ou de dix minutes.
  const positionTime = courierPosition?.timestamp ?? order?.delivery?.lastLocAt ?? null;
  const positionLabel = positionTime
    ? new Date(positionTime).toLocaleTimeString(dateLocale(), { hour: '2-digit', minute: '2-digit' })
    : null;

  // Chargement initial du contexte : on ne conclut pas trop vite à l'absence
  // de commande, sinon l'écran clignote « rien à suivre » au démarrage.
  if (!order) {
    return (
      <View style={S.container}>
        <TopBar title={tr.title} showBack onBackPress={goToHistoryFrom(navigation)} />
        <View style={S.emptyWrap}>
          {loading ? (
            <ActivityIndicator color={C.darkGreen} />
          ) : !isOnline ? (
            // Hors ligne, « aucune commande en cours » faisait croire au
            // client que sa commande avait disparu.
            <>
              <Text style={S.emptyIcon}>📡</Text>
              <Text style={S.emptyTitle}>{tr.offlineTitle}</Text>
              <Text style={S.emptySub}>{tr.offlineSub}</Text>
              <TouchableOpacity style={S.emptyBtn} onPress={() => { void refresh(); }} accessibilityRole="button">
                <Text style={S.emptyBtnText}>{tr.retry}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={S.emptyIcon}>📦</Text>
              <Text style={S.emptyTitle}>
                {tr.noActiveOrderTitle}
              </Text>
              <Text style={S.emptySub}>
                {tr.noActiveOrderSub}
              </Text>
              <TouchableOpacity
                style={S.emptyBtn}
                onPress={goToHistoryFrom(navigation)}
              >
                <Text style={S.emptyBtnText}>{tr.backToHistory}</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
        {/* Chaque onglet mène à lui-même : tous ouvraient les Commandes. */}
        <BottomNavBar activeTab="Commandes" onTabPress={(tab) => goToMain(navigation, tab)} />
      </View>
    );
  }

  const { currentStepId, courierAssigned } = resolveTrackingStep(order);
  const isFinished = order.status === 'DELIVERED' || order.status === 'CANCELLED';
  const currentIndex = TRACKING_STEP_IDS.indexOf(currentStepId);
  const STEPS = TRACKING_STEP_IDS.map((id, i) => ({
    id,
    ...tr.steps[i],
    done: i < currentIndex,
    active: i === currentIndex,
  }));
  // Libellé court de l'étape courante (ex. "Commande reçue", "Recherche
  // d'un livreur"...) — avant ça le bandeau "Statut" n'affichait que
  // "Recherche d'un livreur" / "En route" quel que soit le vrai statut.
  const currentStatusLabel = STEPS[currentIndex]?.label ?? tr.searchingCourier;
  const orderItems = (order.items ?? []).map((i) => ({
    name: i.name,
    qty: i.quantity,
    price: `${(i.unitPrice ?? 0).toLocaleString()} FCFA`,
  }));
  // Détails de la commande : adresse de livraison + moyen de paiement.
  const deliveryAddr = order.deliveryAddress;
  const payLabel = paymentLabelFor(order.paymentMethod);
  const courier = order.delivery;
  // Le backend expose le livreur via delivery.courier.{name,phone}
  // (relation User) ; le mode simulé pose directement courierName/phone sur
  // delivery. On normalise pour que le rendu ne se soucie pas de l'origine.
  const courierName = courier?.courier?.name ?? courier?.courierName ?? tr.courier;
  const courierPhone = courier?.courier?.phone ?? courier?.phone ?? null;
  // Identité enrichie (GET /orders/:id → delivery.courier) : photo, véhicule
  // et note agrégée (`rating` vaut null tant que personne ne l'a noté).
  // Chaque ligne est masquée si le serveur ne fournit rien — on n'invente pas.
  const courierProfile = courier?.courier ?? null;
  const courierAvatarUrl = courierProfile?.avatarUrl ?? null;
  const courierVehicle = describeVehicle(courierProfile);
  const courierVehicleIcon = vehicleIcon(courierProfile);
  const courierRating = courierProfile?.rating ?? null;
  const courierRatingCount = courierProfile?.ratingCount ?? 0;

  const goToHistory = goToHistoryFrom(navigation);

  const callCourier = () => {
    if (!courierPhone) {
      Alert.alert(tr.callErrorTitle, tr.callErrorSub);
      return;
    }
    Linking.openURL(`tel:${courierPhone}`).catch(() => {
      Alert.alert(tr.callErrorTitle, tr.callErrorSub);
    });
  };

  // Un paiement en ligne laissé en attente se reprend d'ici : avant, seul
  // l'écran Détail le proposait, et il ne s'ouvre que pour une commande
  // terminée — une commande en cours impayée n'avait aucune issue.
  const showPay = needsOnlinePayment(order);
  const showCancel = canCustomerCancel(order);

  const confirmCancel = () => {
    if (cancelling) return;
    Alert.alert(tr.cancelConfirmTitle, tr.cancelConfirmMsg, [
      { text: tr.cancelKeep, style: 'cancel' },
      {
        text: tr.cancelConfirmYes,
        style: 'destructive',
        onPress: async () => {
          setCancelling(true);
          try {
            const cancelled = await cancelOrder(order.id, 'Annulée par le client');
            // La commande close reste affichée (bandeau « annulée ») via
            // lastOrder ; le contexte cesse de la suivre.
            setLastOrder({ ...order, ...cancelled });
            await stopTracking();
          } catch (e) {
            Alert.alert(tr.cancelErrorTitle, e.message);
          } finally {
            setCancelling(false);
          }
        },
      },
    ]);
  };

  return (
    <View style={S.container}>
      <TopBar title={tr.title} showBack onBackPress={goToHistory} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>

        {/* Commande terminée (livrée ou annulée) : pas de tunnel de suivi
            actif à afficher — juste un récapitulatif final. Réafficher un
            stepper "recherche de livreur" ici serait incohérent avec la
            base : la commande est close. */}
        {isFinished ? (
          <View style={S.finishedBanner}>
            <Text style={S.finishedIcon}>{order.status === 'DELIVERED' ? '✅' : '⛔'}</Text>
            <Text style={S.finishedTitle}>
              {order.status === 'DELIVERED' ? tr.deliveredTitle : tr.cancelledTitle}
            </Text>
            <Text style={S.finishedSub}>
              {order.status === 'DELIVERED' ? tr.deliveredSub : tr.cancelledSub}
            </Text>
          </View>
        ) : (
          <>
            {/* Summary header — ETA et distance calculés depuis la position
                réelle du livreur, ou « — » tant qu'aucune n'est connue. */}
            <View style={S.summaryHeader}>
              <View style={S.etaBlock}>
                <Text style={S.etaLabel}>{tr.eta}</Text>
                <Text style={S.etaTime}>{etaLabel}</Text>
              </View>
              <View style={S.dividerVertical} />
              <View style={S.etaBlock}>
                <Text style={S.etaLabel}>{tr.distance}</Text>
                <Text style={S.etaTime}>
                  {trip ? `${trip.distanceKm} km` : '—'}
                </Text>
              </View>
              <View style={S.dividerVertical} />
              <View style={S.etaBlock}>
                <Text style={S.etaLabel}>{tr.status}</Text>
                <Text
                  style={[S.etaTime, S.etaStatusText, { color: C.gold }]}
                  numberOfLines={2}
                  adjustsFontSizeToFit
                  minimumFontScale={0.7}
                >
                  {currentStatusLabel}
                </Text>
              </View>
            </View>

            {/* Carte — position du livreur (marqueur vert) et adresse de
                livraison (marqueur doré). L'image vient de notre API : si le
                serveur n'a pas de jeton Mapbox il répond 204, ce que <Image>
                signale par onError — on retombe alors sur le texte plutôt
                que sur un cadre vide. */}
            {mapSource && !mapFailed ? (
              <View style={S.mapSection}>
                <Image
                  source={mapSource}
                  style={S.mapImage}
                  resizeMode="cover"
                  onError={() => setMapFailed(true)}
                />
                <View style={S.mapLegend}>
                  <Text style={S.mapLegendText}>
                    {courierLat != null
                      ? `🛵 ${tr.courier}${positionLabel ? ` · ${positionLabel}` : ''}`
                      : `📍 ${tr.deliveryAddressLabel}`}
                  </Text>
                </View>
              </View>
            ) : null}

            {/* Status tracker */}
            <View style={S.trackerSection}>
              <View style={S.trackerCard}>
                <Text style={S.trackerTitle}>{currentStatusLabel}</Text>

                <View style={S.stepperContainer}>
                  {STEPS.map((step, index) => (
                    <View key={step.id} style={S.stepRow}>
                      {/* Step icon */}
                      <View style={S.stepIconColumn}>
                        <View style={[
                          S.stepCircle,
                          step.done && S.stepCircleDone,
                          step.active && S.stepCircleActive,
                        ]}>
                          {step.done && <Text style={S.stepCheckmark}>✓</Text>}
                          {step.active && <View style={S.stepActiveDot} />}
                        </View>
                        {index < STEPS.length - 1 && (
                          <View style={[S.stepLine, step.done && S.stepLineDone]} />
                        )}
                      </View>
                      {/* Step text */}
                      <View style={S.stepTextColumn}>
                        <Text style={[S.stepLabel, (step.done || step.active) && S.stepLabelActive]}>
                          {step.label}
                        </Text>
                        <Text style={S.stepSub}>{step.sub}</Text>
                      </View>
                    </View>
                  ))}
                </View>
              </View>

              {/* Courier card — uniquement une fois qu'un livreur a réellement
                  accepté la course (order.delivery.courierId). Avant ça,
                  afficher un coursier serait mensonger : personne n'a encore
                  pris la commande en charge. */}
              {courierAssigned ? (
                <View style={S.courierCard}>
                  <View style={S.courierInfo}>
                    <View style={S.courierAvatarBg}>
                      {courierAvatarUrl
                        ? <Image source={{ uri: courierAvatarUrl }} style={S.courierAvatarImg} />
                        : <Text style={S.courierAvatarEmoji}>🧑🏾‍🦱</Text>}
                    </View>
                    <View style={S.courierTextBlock}>
                      <Text style={S.courierName}>{courierName}</Text>
                      <Text style={S.courierSub}>
                        {tr.courier}
                        {courierRating != null ? ` • ⭐ ${courierRating} (${courierRatingCount})` : ''}
                      </Text>
                      {courierVehicle ? (
                        <Text style={S.courierVehicle}>
                          {courierVehicleIcon ? `${courierVehicleIcon} ` : ''}{courierVehicle}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <TouchableOpacity style={S.callBtn} onPress={callCourier}>
                    <Text style={S.callBtnIcon}>📞</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={S.searchingCard}>
                  <View style={S.searchingIconBg}>
                    <Text style={S.searchingIcon}>📡</Text>
                  </View>
                  <View style={S.searchingTextBlock}>
                    <Text style={S.searchingTitle}>{tr.noCourierTitle}</Text>
                    <Text style={S.searchingSub}>{tr.noCourierSub}</Text>
                  </View>
                </View>
              )}

              {/* Delivery confirmation code — généré par le backend dès que
                  la commande est prête (READY_FOR_PICKUP) ; absent avant ce
                  stade, donc la carte ne s'affiche que si le code existe. */}
              {order.deliveryCode ? (
                <View style={S.deliveryCodeCard}>
                  <View style={S.deliveryCodeHeader}>
                    <Text style={S.deliveryCodeIcon}>🔐</Text>
                    <View style={S.deliveryCodeHeaderText}>
                      <Text style={S.deliveryCodeTitle}>{tr.deliveryCode}</Text>
                      <Text style={S.deliveryCodeSub}>{tr.deliveryCodeSub}</Text>
                    </View>
                  </View>
                  <View style={S.deliveryCodeDigits}>
                    {order.deliveryCode.split('').map((digit, i) => (
                      <View key={i} style={S.deliveryCodeDigitBox}>
                        <Text style={S.deliveryCodeDigitText}>{digit}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : null}

              {showPay ? (
                <View style={S.payPendingCard}>
                  <Text style={S.payPendingTitle}>{tr.payPendingTitle}</Text>
                  <Text style={S.payPendingSub}>{tr.payPendingSub}</Text>
                  <TouchableOpacity
                    style={S.payNowBtn}
                    onPress={() => navigation.navigate('Paiement', { orderId: order.id })}
                    accessibilityRole="button"
                  >
                    <Text style={S.payNowBtnText}>{tr.payNow}</Text>
                  </TouchableOpacity>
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
                    : <Text style={S.cancelLinkText}>{tr.cancelOrder}</Text>}
                </TouchableOpacity>
              ) : null}
            </View>
          </>
        )}

        {/* Order items preview — pertinent dans tous les cas */}
        <View style={[S.orderPreview, { paddingHorizontal: 24, marginTop: isFinished ? 16 : 12 }]}>
          <View style={S.orderPreviewHeader}>
            <Text style={S.orderPreviewTitle}>{tr.yourOrder}</Text>
          </View>
          <View style={S.orderPreviewCard}>
            {orderItems.map((item, i) => (
              <View key={i}>
                <View style={S.orderPreviewLine}>
                  <Text style={S.orderPreviewItemName}>{item.qty}× {item.name}</Text>
                  <Text style={S.orderPreviewItemPrice}>{item.price}</Text>
                </View>
                {i < orderItems.length - 1 && <View style={S.orderPreviewDivider} />}
              </View>
            ))}
            <View style={S.orderPreviewTotalRow}>
              <Text style={S.orderPreviewTotalLabel}>{tr.total}</Text>
              <Text style={S.orderPreviewTotalValue}>{(order.total ?? 0).toLocaleString()} FCFA</Text>
            </View>
          </View>
        </View>

        {/* Détails : adresse de livraison + moyen de paiement */}
        <View style={[S.detailsSection, { paddingHorizontal: 24 }]}>
          <View style={S.detailCard}>
            <Text style={S.detailIcon}>📍</Text>
            <View style={S.detailTextBlock}>
              <Text style={S.detailLabel}>{tr.deliveryAddressLabel}</Text>
              <Text style={S.detailValue}>
                {deliveryAddr?.label ? `${addressDisplayLabel(deliveryAddr.label)} — ` : ''}{deliveryAddr?.line ?? '—'}
              </Text>
            </View>
          </View>
          <View style={S.detailCard}>
            <Text style={S.detailIcon}>💳</Text>
            <View style={S.detailTextBlock}>
              <Text style={S.detailLabel}>{tr.paymentLabel}</Text>
              <Text style={S.detailValue}>{payLabel}</Text>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Barre fixe */}
      <View style={S.actionBar}>
        {/* Commande livrée et pas encore évaluée : proposer l'évaluation
            (restaurant + livreur). `order.review` est exposé par le serveur
            uniquement pour ce test ; l'écran d'évaluation gère quand même le
            409 si deux appareils évaluent en même temps. */}
        {order.status === 'DELIVERED' && order?.id && !order.review ? (
          <TouchableOpacity
            style={[S.backToHistoryBtn, { flex: 1 }]}
            onPress={() => navigation.navigate('Evaluation', { orderId: order.id })}
          >
            <Text style={S.backToHistoryBtnText}>{tr.rateOrder}</Text>
          </TouchableOpacity>
        ) : isFinished && (
          <TouchableOpacity style={[S.backToHistoryBtn, { flex: 1 }]} onPress={goToHistory}>
            <Text style={S.backToHistoryBtnText}>{tr.backToHistory}</Text>
          </TouchableOpacity>
        )}
        {/* Un litige se rattache toujours à une commande précise : on la passe
            à l'écran, qui la transmet à POST /disputes/orders/:id. Le bouton
            reste utile après livraison (commande incomplète, qualité...) —
            c'est même le cas le plus fréquent. */}
        {order?.id && (
          <TouchableOpacity
            style={[S.litigeBtn, { flex: 1 }]}
            onPress={() => navigation.navigate('Litige', { order })}
          >
            <Text style={S.litigeBtnText}>{tr.reportProblem}</Text>
          </TouchableOpacity>
        )}
      </View>
      <BottomNavBar activeTab="Commandes" onTabPress={goToHistory} />
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: C.cream,
  },
  summaryHeader: {
    flexDirection: 'row',
    backgroundColor: C.darkGreen,
    marginHorizontal: 24,
    marginTop: 20,
    borderRadius: 20,
    paddingVertical: 20,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  etaBlock: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  etaLabel: {
    fontSize: 11,
    fontFamily: Fonts.manrope.bold,
    color: 'rgba(255,255,255,0.6)',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  etaTime: {
    fontSize: 20,
    fontFamily: Fonts.epilogue.bold,
    color: C.white,
    textAlign: 'center',
  },
  // Le statut ("Recherche d'un livreur", "Préparation en cours"...) est bien
  // plus long qu'une heure ("12:45") — taille réduite pour tenir dans la
  // même colonne étroite sans wrap au milieu d'un mot.
  etaStatusText: {
    fontSize: 13,
    lineHeight: 16,
  },
  dividerVertical: {
    width: 1,
    height: 40,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  mapSection: {
    marginHorizontal: 24,
    marginTop: 16,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: C.offWhite,
  },
  mapImage: {
    width: '100%',
    height: 180,
  },
  mapLegend: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    backgroundColor: C.offWhite,
  },
  mapLegendText: {
    fontSize: 12,
    fontFamily: Fonts.manrope.semiBold,
    color: C.darkGray,
  },
  emptyWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 32,
    gap: 12,
  },
  emptyIcon: {
    fontSize: 46,
  },
  emptyTitle: {
    fontSize: 20,
    fontFamily: Fonts.epilogue.bold,
    color: C.darkGreen,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 14,
    fontFamily: Fonts.manrope.regular,
    color: C.placeholder,
    textAlign: 'center',
    lineHeight: 21,
  },
  emptyBtn: {
    marginTop: 8,
    height: 50,
    paddingHorizontal: 26,
    borderRadius: 100,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyBtnText: {
    fontSize: 15,
    fontFamily: Fonts.manrope.bold,
    color: '#FFFFFF',
  },
  trackerSection: {
    paddingHorizontal: 24,
    marginTop: 16,
    gap: 12,
  },
  trackerCard: {
    backgroundColor: C.offWhite,
    borderRadius: 20,
    padding: 24,
    gap: 24,
  },
  trackerTitle: {
    fontSize: 24,
    fontFamily: Fonts.epilogue.regular,
    color: C.darkGreen,
  },
  stepperContainer: {
    gap: 0,
  },
  stepRow: {
    flexDirection: 'row',
    gap: 16,
    minHeight: 56,
  },
  stepIconColumn: {
    alignItems: 'center',
    width: 24,
  },
  stepCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: C.border,
    backgroundColor: C.white,
    justifyContent: 'center',
    alignItems: 'center',
  },
  stepCircleDone: {
    backgroundColor: C.darkGreen,
    borderColor: C.darkGreen,
  },
  stepCircleActive: {
    borderColor: C.gold,
    backgroundColor: 'rgba(121,89,0,0.1)',
  },
  stepCheckmark: {
    color: C.white,
    fontSize: 12,
    fontFamily: Fonts.manrope.bold,
  },
  stepActiveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: C.gold,
  },
  stepLine: {
    width: 2,
    flex: 1,
    backgroundColor: C.lightGray,
    marginTop: 2,
    marginBottom: 0,
    minHeight: 24,
  },
  stepLineDone: {
    backgroundColor: C.darkGreen,
  },
  stepTextColumn: {
    flex: 1,
    paddingBottom: 20,
    gap: 2,
  },
  stepLabel: {
    fontSize: 15,
    fontFamily: Fonts.manrope.semiBold,
    color: C.placeholder,
  },
  stepLabelActive: {
    color: C.darkGreen,
    fontFamily: Fonts.manrope.bold,
  },
  stepSub: {
    fontSize: 12,
    fontFamily: Fonts.manrope.regular,
    color: C.placeholder,
  },
  courierCard: {
    backgroundColor: C.white,
    borderRadius: 20,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  courierInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  courierAvatarBg: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: C.offWhite,
    justifyContent: 'center',
    alignItems: 'center',
  },
  courierAvatarEmoji: {
    fontSize: 30,
  },
  courierAvatarImg: {
    width: 56,
    height: 56,
    borderRadius: 28,
  },
  courierTextBlock: {
    gap: 2,
  },
  courierName: {
    fontSize: 16,
    fontFamily: Fonts.manrope.bold,
    color: C.charcoal,
  },
  courierSub: {
    fontSize: 12,
    fontFamily: Fonts.manrope.regular,
    color: C.placeholder,
  },
  courierVehicle: {
    fontSize: 12,
    fontFamily: Fonts.manrope.semiBold,
    color: C.darkGray,
  },
  callBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  callBtnIcon: {
    fontSize: 20,
  },
  searchingCard: {
    backgroundColor: C.white,
    borderRadius: 20,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  searchingIconBg: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(121,89,0,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchingIcon: {
    fontSize: 26,
  },
  searchingTextBlock: {
    flex: 1,
    gap: 2,
  },
  searchingTitle: {
    fontSize: 15,
    fontFamily: Fonts.manrope.bold,
    color: C.darkGreen,
  },
  searchingSub: {
    fontSize: 12,
    fontFamily: Fonts.manrope.regular,
    color: C.placeholder,
    lineHeight: 17,
  },
  deliveryCodeCard: {
    backgroundColor: C.darkGreen,
    borderRadius: 20,
    padding: 20,
    gap: 16,
    shadowColor: C.darkGreen,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 4,
  },
  deliveryCodeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  deliveryCodeIcon: {
    fontSize: 28,
  },
  deliveryCodeHeaderText: {
    flex: 1,
    gap: 2,
  },
  deliveryCodeTitle: {
    fontSize: 15,
    fontFamily: Fonts.manrope.bold,
    color: C.white,
  },
  deliveryCodeSub: {
    fontSize: 12,
    fontFamily: Fonts.manrope.regular,
    color: 'rgba(255,255,255,0.65)',
  },
  deliveryCodeDigits: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
  },
  deliveryCodeDigitBox: {
    width: 56,
    height: 64,
    borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.15)',
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.3)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  deliveryCodeDigitText: {
    fontSize: 32,
    fontFamily: Fonts.epilogue.bold,
    color: C.white,
    letterSpacing: 2,
  },
  payPendingCard: {
    backgroundColor: C.offWhite,
    borderRadius: 20,
    padding: 20,
    gap: 8,
    borderWidth: 1.5,
    borderColor: C.gold,
  },
  payPendingTitle: {
    fontSize: 15,
    fontFamily: Fonts.manrope.bold,
    color: C.darkGreen,
  },
  payPendingSub: {
    fontSize: 13,
    fontFamily: Fonts.manrope.regular,
    color: C.charcoal,
    lineHeight: 19,
  },
  payNowBtn: {
    marginTop: 6,
    height: 46,
    borderRadius: 12,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  payNowBtnText: {
    fontSize: 14,
    fontFamily: Fonts.manrope.bold,
    color: C.white,
  },
  cancelLink: {
    minHeight: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelLinkText: {
    fontSize: 14,
    fontFamily: Fonts.manrope.semiBold,
    color: '#DC2626',
    textDecorationLine: 'underline',
  },
  detailsSection: {
    marginTop: 12,
    gap: 10,
  },
  detailCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: C.offWhite,
    borderRadius: 16,
    padding: 16,
  },
  detailIcon: {
    fontSize: 22,
  },
  detailTextBlock: {
    flex: 1,
    gap: 2,
  },
  detailLabel: {
    fontSize: 12,
    fontFamily: Fonts.manrope.bold,
    color: C.placeholder,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  detailValue: {
    fontSize: 14,
    fontFamily: Fonts.manrope.semiBold,
    color: C.charcoal,
  },
  orderPreview: {
    gap: 12,
  },
  orderPreviewHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  orderPreviewTitle: {
    fontSize: 16,
    fontFamily: Fonts.epilogue.bold,
    color: C.darkGreen,
  },
  orderPreviewLink: {
    fontSize: 13,
    fontFamily: Fonts.manrope.semiBold,
    color: C.gold,
  },
  orderPreviewCard: {
    backgroundColor: C.offWhite,
    borderRadius: 16,
    padding: 20,
    gap: 0,
  },
  orderPreviewLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  orderPreviewItemName: {
    fontSize: 14,
    fontFamily: Fonts.manrope.regular,
    color: C.charcoal,
  },
  orderPreviewItemPrice: {
    fontSize: 14,
    fontFamily: Fonts.manrope.semiBold,
    color: C.charcoal,
  },
  orderPreviewDivider: {
    height: 1,
    backgroundColor: C.lightGray,
  },
  orderPreviewTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 12,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: C.mediumGray,
  },
  orderPreviewTotalLabel: {
    fontSize: 15,
    fontFamily: Fonts.epilogue.bold,
    color: C.darkGreen,
  },
  orderPreviewTotalValue: {
    fontSize: 15,
    fontFamily: Fonts.epilogue.bold,
    color: C.darkGreen,
  },
  actionBar: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 10,
    backgroundColor: C.white,
    borderTopWidth: 1,
    borderTopColor: C.offWhite,
  },
  litigeBtn: {
    flex: 1,
    height: 46,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#DC2626',
    justifyContent: 'center',
    alignItems: 'center',
  },
  litigeBtnText: {
    fontSize: 14,
    fontFamily: Fonts.manrope.bold,
    color: '#DC2626',
  },
  finishedBanner: {
    marginHorizontal: 24,
    marginTop: 24,
    backgroundColor: C.offWhite,
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    gap: 8,
  },
  finishedIcon: {
    fontSize: 40,
    marginBottom: 4,
  },
  finishedTitle: {
    fontSize: 20,
    fontFamily: Fonts.epilogue.bold,
    color: C.darkGreen,
    textAlign: 'center',
  },
  finishedSub: {
    fontSize: 13,
    fontFamily: Fonts.manrope.regular,
    color: C.placeholder,
    textAlign: 'center',
  },
  backToHistoryBtn: {
    height: 46,
    borderRadius: 12,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  backToHistoryBtnText: {
    fontSize: 14,
    fontFamily: Fonts.manrope.bold,
    color: '#FFFFFF',
  },
});
