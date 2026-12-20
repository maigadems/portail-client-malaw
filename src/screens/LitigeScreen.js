import React, { useEffect, useRef, useState } from 'react';
import TopBar from '../components/TopBar';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, Image } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang } from '../context/LanguageContext';
import { useCart } from '../context/CartContext';
import { createDispute, buildDisputePayload, estimateClaim, DISPUTE_STATUS_LABELS, DISPUTE_TARGETS, DISPUTE_REQUESTS, MAX_DISPUTE_PHOTOS } from '../api/disputes';
import { uploadImage } from '../api/uploads';
import { pickDisputePhoto } from '../utils/pickDisputePhoto';
import { listMyOrders } from '../api/orders';
import { Alert } from '../components/AppAlert';
import { goToMain } from '../navigation/goToMain';
import { dateLocale, tr } from '../i18n/tr';

// Nombre de commandes proposées au choix quand l'écran est ouvert sans
// commande : au-delà, le client ne signale plus « à chaud ».
const PICKER_SIZE = 10;


export default function LitigeScreen({ navigation, route }) {
  const C = useColors();
  const S = styles(C);
  const { t } = useLang();
  const l = t.litige;
  const insets = useSafeAreaInsets();
  const { lastOrder } = useCart();
  // La commande vient de l'écran appelant (Suivi, Détail de commande) ;
  // `lastOrder` sert de repli quand on arrive ici autrement.
  const presetOrder = route?.params?.order ?? lastOrder ?? null;

  // Parcours en trois temps : 1) un plat ou la livraison (décide qui traite :
  // le restaurant ou Malaw), 2) un remboursement ou autre chose, 3) une
  // explication.
  const [target, setTarget] = useState(null);
  const [request, setRequest] = useState(null); // 'REFUND' | 'OTHER'
  // Plats concernés (réclamation « plat ») : repris en tête de l'explication
  // pour que le restaurant sache tout de suite de quoi il s'agit.
  // { [orderItemId]: quantité } — le support s'en sert pour un remboursement
  // à l'article (cahier Finance, phase 2.4).
  const [claims, setClaims] = useState({});
  const changeClaim = (line, delta) =>
    setClaims((prev) => {
      const qty = Math.max(0, Math.min(line.quantity ?? 1, (prev[line.id] ?? 0) + delta));
      const next = { ...prev };
      if (qty > 0) next[line.id] = qty;
      else delete next[line.id];
      return next;
    });
  const [description, setDescription] = useState('');
  const [dispute, setDispute] = useState(null);
  const [loading, setLoading] = useState(false);
  // Photos du problème : envoyées dès qu'elles sont choisies, pour que l'envoi
  // de la réclamation ne dépende pas d'un gros transfert au dernier moment.
  // { key, previewUri, url (null tant que l'envoi est en cours) }
  const [photos, setPhotos] = useState([]);
  const photosUploading = photos.some((p) => !p.url);

  const addPhoto = async (source) => {
    if (photos.length >= MAX_DISPUTE_PHOTOS) return;
    let picked;
    try {
      picked = await pickDisputePhoto(source);
    } catch (e) {
      Alert.alert(l.title, e?.message ?? tr('Photo indisponible.'));
      return;
    }
    if (!picked) return;
    const key = `${Date.now()}-${Math.random()}`;
    setPhotos((prev) => [...prev, { key, previewUri: picked.previewUri, url: null }]);
    try {
      const { url } = await uploadImage(picked.dataUrl, 'dispute');
      setPhotos((prev) => prev.map((p) => (p.key === key ? { ...p, url } : p)));
    } catch (e) {
      setPhotos((prev) => prev.filter((p) => p.key !== key));
      Alert.alert(l.title, e?.message ?? tr('La photo n’a pas pu être envoyée. Réessayez.'));
    }
  };
  const removePhoto = (key) => setPhotos((prev) => prev.filter((p) => p.key !== key));

  // Sans commande fournie, l'écran affichait « aucune commande » et n'offrait
  // aucune issue : on va chercher les dernières commandes pour que le client
  // désigne lui-même celle qui pose problème.
  const [recent, setRecent] = useState([]);
  const [recentLoading, setRecentLoading] = useState(!presetOrder);
  const [recentError, setRecentError] = useState('');
  const [picked, setPicked] = useState(null);

  const order = presetOrder ?? picked;

  const loadRecent = async () => {
    setRecentLoading(true);
    setRecentError('');
    try {
      const { items } = await listMyOrders({ limit: PICKER_SIZE });
      setRecent(items);
      // Une seule commande : inutile de faire choisir.
      if (items.length === 1) setPicked(items[0]);
    } catch (e) {
      setRecentError(e?.message ?? l.noOrder);
    } finally {
      setRecentLoading(false);
    }
  };

  useEffect(() => {
    if (presetOrder) return;
    loadRecent();
    // Une seule tentative au montage : la relance passe par « Réessayer ».
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetOrder]);

  const orderLines = (order?.items ?? []).filter((i) => i?.id && i.name);
  const claimedCount = Object.keys(claims).length;
  const dishesOk = target !== 'RESTAURANT' || orderLines.length === 0 || claimedCount > 0;
  const estimate = estimateClaim(orderLines, claims);
  const canSubmit = !!order?.id && !!target && dishesOk && !!request && description.trim().length >= 10 && !loading && !photosUploading;

  const submitting = useRef(false);
  const handleSubmit = async () => {
    // Verrou synchrone : `loading` n'est vu qu'au rendu suivant, et un double
    // appui envoyait une 2e réclamation, refusée avec un message d'erreur.
    if (submitting.current) return;
    if (!order?.id) {
      Alert.alert(l.title, l.noOrder);
      return;
    }
    const payload = buildDisputePayload({
      target,
      request,
      items: orderLines
        .filter((line) => claims[line.id] > 0)
        .map((line) => ({ orderItemId: line.id, name: line.name, quantity: claims[line.id] })),
      description,
      photoUrls: photos.map((p) => p.url).filter(Boolean),
    });
    submitting.current = true;
    setLoading(true);
    try {
      const created = await createDispute(order.id, payload);
      setDispute(created);
    } catch (e) {
      Alert.alert(l.title, e?.message ?? l.submitError);
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  };

  if (dispute) {
    const createdAt = dispute.createdAt ? new Date(dispute.createdAt) : new Date();
    return (
      <View style={[S.container, { paddingTop: insets.top, justifyContent: 'center', alignItems: 'center', gap: 20, paddingHorizontal: 24 }]}>
        <View style={S.submittedCircle}><Text style={{ fontSize: 48 }}>📋</Text></View>
        <Text style={S.submittedTitle}>{l.successTitle}</Text>
        <Text style={S.submittedSub}>{l.successSub}</Text>
        <View style={S.ticketCard}>
          <Text style={S.ticketLabel}>{l.dossierLabel}</Text>
          {/* Vrai identifiant serveur — il permet au support de retrouver le
              dossier via la recherche unifiée de la console. */}
          <Text style={S.ticketNumber}>#{String(dispute.id).slice(-8).toUpperCase()}</Text>
          <Text style={S.ticketMeta}>
            {createdAt.toLocaleDateString()} · {DISPUTE_STATUS_LABELS[dispute.status] ?? dispute.status}
          </Text>
        </View>
        <View style={S.refundNote}>
          <Text style={S.refundNoteIcon}>💰</Text>
          <Text style={S.refundNoteText}>{l.refundNote}</Text>
        </View>
        {/* Le dossier existe côté serveur : on montre tout de suite où en
            suivre l'issue, sinon le client n'y revient jamais. */}
        <TouchableOpacity style={S.primaryBtn} onPress={() => navigation.replace('MesReclamations')}>
          <Text style={S.primaryBtnText}>{l.trackClaims}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={() => goToMain(navigation)}>
          <Text style={S.contactLink}>{l.backHome}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={S.container}>
      <TopBar title={l.title} showBack onBackPress={() => navigation.goBack()} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 140, gap: 16 }}>

        {/* Commande concernée — le litige lui est rattaché côté serveur */}
        {presetOrder?.id ? (
          <View style={S.orderCard}>
            <Text style={S.orderCardLabel}>{l.orderLabel}</Text>
            <Text style={S.orderCardId}>#{String(presetOrder.id).slice(-8).toUpperCase()}</Text>
            {presetOrder.restaurant?.name && (
              <Text style={S.orderCardMeta}>{presetOrder.restaurant.name}</Text>
            )}
          </View>
        ) : recentLoading ? (
          <View style={S.pickerLoading}><ActivityIndicator color={C.darkGreen} /></View>
        ) : recentError ? (
          <View style={S.sectionBlock}>
            <Text style={S.pickerError}>{recentError}</Text>
            <TouchableOpacity style={S.retryBtn} onPress={loadRecent}>
              <Text style={S.retryBtnText}>{l.retry}</Text>
            </TouchableOpacity>
          </View>
        ) : recent.length === 0 ? (
          <View style={S.orderCard}>
            <Text style={S.orderCardMeta}>{l.noOrder}</Text>
          </View>
        ) : (
          <View style={S.sectionBlock}>
            <Text style={S.sectionTitle}>{l.orderLabel}</Text>
            <View style={S.categoryList}>
              {recent.map((candidate) => {
                const selected = picked?.id === candidate.id;
                const date = candidate.createdAt
                  ? new Date(candidate.createdAt).toLocaleDateString(dateLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
                  : '';
                return (
                  <TouchableOpacity
                    key={candidate.id}
                    style={[S.categoryItem, selected && S.categoryItemSelected]}
                    onPress={() => setPicked(candidate)}
                    activeOpacity={0.8}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[S.categoryLabel, selected && S.categoryLabelSelected]}>
                        {candidate.restaurant?.name ?? `#${String(candidate.id).slice(-8).toUpperCase()}`}
                      </Text>
                      <Text style={S.orderCardMeta}>
                        {date}{candidate.total != null ? ` · ${candidate.total.toLocaleString()} FCFA` : ''}
                      </Text>
                    </View>
                    <View style={[S.radio, selected && S.radioSelected]}>
                      {selected && <View style={S.radioInner} />}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* 1. Un plat (le restaurant répond) ou la livraison (Malaw répond). */}
        <View style={S.sectionBlock}>
          <Text style={S.sectionTitle}>{tr('1. Le problème concerne')}</Text>
          <View style={S.choiceRow}>
            {DISPUTE_TARGETS.map((x) => {
              const on = target === x.value;
              return (
                <TouchableOpacity
                  key={x.value}
                  style={[S.choiceTile, on && S.choiceTileOn]}
                  onPress={() => setTarget(x.value)}
                  activeOpacity={0.8}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                >
                  <Ionicons name={x.icon} size={26} color={on ? '#FFFFFF' : C.darkGreen} />
                  <Text style={[S.choiceTitle, on && S.choiceTitleOn]}>{x.label}</Text>
                  <Text style={[S.choiceHint, on && S.choiceHintOn]}>{x.hint}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Plats concernés */}
        {target === 'RESTAURANT' && orderLines.length > 0 && (
          <View style={S.sectionBlock}>
            <Text style={S.sectionTitle}>{tr('Quels articles, combien ?')}</Text>
            <View style={{ gap: 8 }}>
              {orderLines.map((line) => {
                const qty = claims[line.id] ?? 0;
                const max = line.quantity ?? 1;
                return (
                  <View key={line.id} style={[S.claimRow, qty > 0 && S.claimRowOn]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={S.categoryLabel} numberOfLines={2}>{line.name}</Text>
                      <Text style={S.orderCardMeta}>
                        {tr('{n} commandé(s) · {price} F l’unité', {
                          n: max,
                          price: (line.unitPrice ?? 0).toLocaleString('fr-FR'),
                        })}
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={[S.claimBtn, qty === 0 && S.claimBtnOff]}
                      onPress={() => changeClaim(line, -1)}
                      disabled={qty === 0}
                      accessibilityRole="button"
                      accessibilityLabel={tr('Retirer un {name}', { name: line.name })}
                    >
                      <Ionicons name="remove" size={16} color={C.darkGreen} />
                    </TouchableOpacity>
                    <Text style={S.claimQty} accessibilityLabel={tr('{n} concerné(s)', { n: qty })}>{qty}</Text>
                    <TouchableOpacity
                      style={[S.claimBtn, qty >= max && S.claimBtnOff]}
                      onPress={() => changeClaim(line, 1)}
                      disabled={qty >= max}
                      accessibilityRole="button"
                      accessibilityLabel={tr('Ajouter un {name}', { name: line.name })}
                    >
                      <Ionicons name="add" size={16} color={C.darkGreen} />
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
            {request === 'REFUND' && estimate > 0 ? (
              <Text style={S.claimEstimate}>
                {tr('Montant estimé : {amount} F. Malaw confirme le montant final après examen.', {
                  amount: estimate.toLocaleString('fr-FR'),
                })}
              </Text>
            ) : null}
          </View>
        )}

        {/* 2. Remboursement ou autre demande */}
        {!!target && (
          <View style={S.sectionBlock}>
            <Text style={S.sectionTitle}>{tr('2. Votre demande')}</Text>
            <View style={S.categoryList}>
              {DISPUTE_REQUESTS.map((r) => {
                const on = request === r.value;
                return (
                  <TouchableOpacity
                    key={r.value}
                    style={[S.categoryItem, on && S.categoryItemSelected]}
                    onPress={() => setRequest(r.value)}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                  >
                    <Ionicons name={r.icon} size={20} color={C.darkGreen} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[S.categoryLabel, on && S.categoryLabelSelected]}>{r.label}</Text>
                      <Text style={S.orderCardMeta}>{r.hint}</Text>
                    </View>
                    <View style={[S.radio, on && S.radioSelected]}>
                      {on && <View style={S.radioInner} />}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        )}

        {/* 3. Explication */}
        {!!request && <View style={S.sectionBlock}>
          <Text style={S.sectionTitle}>{tr('3. Expliquez-nous')}</Text>
          <TextInput
            style={S.descInput}
            placeholder={l.placeholder}
            placeholderTextColor={C.placeholder}
            value={description}
            onChangeText={setDescription}
            multiline
            numberOfLines={6}
            maxLength={2000}
            textAlignVertical="top"
          />
          <Text style={S.charCount}>{description.length}{l.charCount}</Text>
        </View>}

        {/* 4. Photos du problème — facultatives, mais elles accélèrent le traitement */}
        {!!request && <View style={S.sectionBlock}>
          <Text style={S.sectionTitle}>{tr('4. Photos du problème (facultatif)')}</Text>
          <Text style={S.orderCardMeta}>
            {tr('Jusqu’à {n} photos : plat erroné, article manquant, sac abîmé…', { n: MAX_DISPUTE_PHOTOS })}
          </Text>
          {photos.length > 0 && (
            <View style={S.photoRow}>
              {photos.map((p) => (
                <View key={p.key} style={S.photoThumb}>
                  <Image source={{ uri: p.previewUri }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  {!p.url ? (
                    <View style={S.photoBusy}><ActivityIndicator color="#FFFFFF" /></View>
                  ) : (
                    <TouchableOpacity
                      style={S.photoRemove}
                      onPress={() => removePhoto(p.key)}
                      accessibilityLabel={tr('Retirer cette photo')}
                      hitSlop={8}
                    >
                      <Ionicons name="close" size={14} color="#FFFFFF" />
                    </TouchableOpacity>
                  )}
                </View>
              ))}
            </View>
          )}
          {photos.length < MAX_DISPUTE_PHOTOS && (
            <View style={S.photoActions}>
              <TouchableOpacity style={S.photoBtn} onPress={() => addPhoto('camera')} accessibilityRole="button">
                <Ionicons name="camera-outline" size={18} color={C.darkGreen} />
                <Text style={S.photoBtnText}>{tr('Prendre une photo')}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={S.photoBtn} onPress={() => addPhoto('library')} accessibilityRole="button">
                <Ionicons name="images-outline" size={18} color={C.darkGreen} />
                <Text style={S.photoBtnText}>{tr('Galerie')}</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>}

        {/* What to expect */}
        <View style={S.processCard}>
          <Text style={S.processTitle}>{l.howTitle}</Text>
          {l.steps.map((p, i) => (
            <View key={i} style={S.processRow}>
              <View style={S.processStep}><Text style={S.processStepText}>{i + 1}</Text></View>
              <Text style={S.processText}>{p.text}</Text>
              <Text style={S.processTime}>{p.time}</Text>
            </View>
          ))}
        </View>

        {/* Refund info */}
        <View style={S.refundInfo}>
          <Text style={S.refundInfoIcon}>💳</Text>
          <Text style={S.refundInfoText}>{l.refundText}</Text>
        </View>
      </ScrollView>

      {/* Submit — le backend exige une catégorie et une description d'au
          moins 10 caractères : on désactive plutôt que d'essuyer un 400. */}
      <View style={[S.submitBar, { paddingBottom: insets.bottom + 12 }]}>
        {description.trim().length > 0 && description.trim().length < 10 && (
          <Text style={S.hint}>{l.minChars}</Text>
        )}
        <TouchableOpacity
          style={[S.submitBtn, (!canSubmit || loading) && S.submitBtnDisabled]}
          onPress={handleSubmit}
          disabled={!canSubmit || loading}
        >
          <Text style={S.submitBtnText}>
            {loading ? l.sending : l.submit}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16 },
  backIcon: { fontSize: 22, color: C.darkGreen, padding: 4 },
  headerTitle: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  submittedCircle: { width: 100, height: 100, borderRadius: 50, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center', shadowColor: C.darkGreen, shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.3, shadowRadius: 16, elevation: 8 },
  submittedTitle: { fontSize: 24, fontFamily: Fonts.epilogue.bold, color: C.darkGreen, textAlign: 'center' },
  submittedSub: { fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.darkGray, textAlign: 'center', lineHeight: 22 },
  ticketCard: { width: '100%', backgroundColor: C.white, borderRadius: 20, padding: 20, alignItems: 'center', gap: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.05, shadowRadius: 8, elevation: 2 },
  ticketLabel: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  ticketNumber: { fontSize: 22, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  ticketMeta: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder },
  refundNote: { width: '100%', flexDirection: 'row', gap: 10, backgroundColor: '#FEF9EC', borderRadius: 14, padding: 14, borderLeftWidth: 3, borderLeftColor: C.gold },
  refundNoteIcon: { fontSize: 18 },
  refundNoteText: { flex: 1, fontSize: 12, fontFamily: Fonts.manrope.regular, color: '#92400E', lineHeight: 18 },
  primaryBtn: { width: '100%', height: 56, backgroundColor: C.darkGreen, borderRadius: 100, justifyContent: 'center', alignItems: 'center' },
  primaryBtnText: { color: C.white, fontSize: 16, fontFamily: Fonts.manrope.bold },
  contactLink: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.gold },
  orderCard: { backgroundColor: C.white, borderRadius: 16, padding: 16, gap: 4, borderLeftWidth: 3, borderLeftColor: C.gold },
  orderCardLabel: { fontSize: 11, fontFamily: Fonts.manrope.regular, color: C.placeholder, textTransform: 'uppercase', letterSpacing: 0.5 },
  orderCardId: { fontSize: 18, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  orderCardMeta: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  categoryList: { gap: 8 },
  categoryItem: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.white, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 14, borderWidth: 1.5, borderColor: 'transparent' },
  categoryItemSelected: { borderColor: C.gold },
  categoryIcon: { fontSize: 18 },
  categoryLabel: { flex: 1, fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.charcoal },
  categoryLabelSelected: { fontFamily: Fonts.manrope.bold, color: C.darkGreen },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: C.mediumGray, alignItems: 'center', justifyContent: 'center' },
  radioSelected: { borderColor: C.gold, backgroundColor: C.gold },
  radioInner: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.white },
  hint: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.placeholder, textAlign: 'center' },
  pickerLoading: { paddingVertical: 24, alignItems: 'center' },
  pickerError: { fontSize: 13, fontFamily: Fonts.manrope.regular, color: '#DC2626', textAlign: 'center' },
  retryBtn: { alignSelf: 'center', paddingHorizontal: 24, paddingVertical: 12, backgroundColor: C.darkGreen, borderRadius: 100 },
  retryBtnText: { color: C.white, fontSize: 14, fontFamily: Fonts.manrope.bold },
  sectionBlock: { gap: 10 },
  choiceRow: { flexDirection: 'row', gap: 10 },
  choiceTile: { flex: 1, backgroundColor: C.white, borderRadius: 16, padding: 14, gap: 6, borderWidth: 1.5, borderColor: C.lightGray },
  choiceTileOn: { backgroundColor: '#1A3D2B', borderColor: '#1A3D2B' },
  choiceTitle: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.darkGreen },
  choiceTitleOn: { color: '#FFFFFF' },
  choiceHint: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.darkGray, lineHeight: 16 },
  choiceHintOn: { color: 'rgba(255,255,255,0.75)' },
  photoRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  photoThumb: { width: 88, height: 88, borderRadius: 12, overflow: 'hidden', backgroundColor: C.lightGray },
  photoBusy: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', alignItems: 'center' },
  photoRemove: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center' },
  photoActions: { flexDirection: 'row', gap: 10, marginTop: 10 },
  photoBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.white },
  photoBtnText: { fontSize: 14, fontFamily: Fonts.manrope.semiBold, color: C.darkGreen },
  claimRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.white, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1.5, borderColor: 'transparent' },
  claimRowOn: { borderColor: C.darkGreen },
  claimBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.border },
  claimBtnOff: { opacity: 0.35 },
  claimQty: { minWidth: 20, textAlign: 'center', fontFamily: Fonts.manrope.bold, color: C.charcoal },
  claimEstimate: { marginTop: 10, fontSize: 13, fontFamily: Fonts.manrope.semiBold, color: C.darkGreen },
  sectionTitle: { fontSize: 16, fontFamily: Fonts.epilogue.bold, color: C.darkGreen },
  descInput: { backgroundColor: C.white, borderRadius: 16, padding: 16, minHeight: 160, fontSize: 14, fontFamily: Fonts.manrope.regular, color: C.charcoal, borderWidth: 1.5, borderColor: C.mediumGray },
  charCount: { fontSize: 11, fontFamily: Fonts.manrope.regular, color: C.placeholder, alignSelf: 'flex-end' },
  processCard: { backgroundColor: C.white, borderRadius: 20, padding: 20, gap: 12, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.04, shadowRadius: 8, elevation: 2 },
  processTitle: { fontSize: 14, fontFamily: Fonts.epilogue.bold, color: C.darkGreen, marginBottom: 4 },
  processRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  processStep: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.darkGreen, justifyContent: 'center', alignItems: 'center' },
  processStepText: { color: C.white, fontSize: 12, fontFamily: Fonts.manrope.bold },
  processText: { flex: 1, fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.darkGray, lineHeight: 18 },
  processTime: { fontSize: 11, fontFamily: Fonts.manrope.bold, color: C.gold },
  refundInfo: { flexDirection: 'row', gap: 10, backgroundColor: '#FEF9EC', borderRadius: 14, padding: 14, borderLeftWidth: 3, borderLeftColor: C.gold },
  refundInfoIcon: { fontSize: 18 },
  refundInfoText: { flex: 1, fontSize: 12, fontFamily: Fonts.manrope.regular, color: '#92400E', lineHeight: 18 },
  submitBar: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: C.white, paddingHorizontal: 20, paddingTop: 12, gap: 10, shadowColor: '#000', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.08, shadowRadius: 12, elevation: 10 },
  submitBtn: { height: 58, backgroundColor: '#DC2626', borderRadius: 100, justifyContent: 'center', alignItems: 'center' },
  submitBtnDisabled: { backgroundColor: C.mediumGray },
  submitBtnText: { color: C.white, fontSize: 16, fontFamily: Fonts.manrope.bold },
});
