import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Switch,
  Image,
  ActivityIndicator,
  Linking,
  Animated,
  Easing,
  AccessibilityInfo,
  LayoutAnimation,
  Platform,
  UIManager,
} from 'react-native';

// Ancienne architecture Android : LayoutAnimation doit être activé
// explicitement (sans effet sur la nouvelle architecture).
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import { useCart } from '../context/CartContext';
import { SUPPORT_PHONE_LABEL, SUPPORT_TEL_URL } from '../constants/support';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang, useTr } from '../context/LanguageContext';
import { NAV_CLEARANCE } from '../components/BottomNavBar';
import { useUser, formatPhone } from '../hooks/useUser';
import { logout, updateProfile } from '../api/auth';
import { pickAvatar } from '../utils/pickAvatar';
import { uploadAvatar } from '../api/uploads';
import { getSettings, updateSettings } from '../api/settings';
import { unreadCount, registerPushDevice, unregisterPushDevice } from '../api/notifications';
import { Alert } from '../components/AppAlert';
import HeroLogo from '../components/HeroLogo';

/**
 * Ligne d'un groupe : pastille d'icône, titre + sous-titre, puis un élément
 * à droite (chevron par défaut, ou un interrupteur passé en `right`).
 * Même grammaire que les cartes des pages commande : carte blanche bordée,
 * lignes séparées d'un filet.
 */
function Row({ S, C, icon, title, subtitle, badge, onPress, right, last }) {
  const Wrapper = onPress ? TouchableOpacity : View;
  return (
    <Wrapper
      style={[S.row, !last && S.rowDivider]}
      {...(onPress ? { onPress, activeOpacity: 0.7, accessibilityRole: 'button' } : {})}
    >
      <View style={S.rowIcon}>
        <Ionicons name={icon} size={18} color={C.darkGreen} />
      </View>
      <View style={S.rowText}>
        <Text style={S.rowTitle} numberOfLines={1}>{title}</Text>
        {!!subtitle && <Text style={S.rowSub} numberOfLines={1}>{subtitle}</Text>}
      </View>
      {badge > 0 && (
        <View style={S.badge}>
          <Text style={S.badgeText}>{badge > 99 ? '99+' : badge}</Text>
        </View>
      )}
      {right ?? <Ionicons name="chevron-forward" size={18} color={C.placeholder} />}
    </Wrapper>
  );
}

function Group({ S, label, children }) {
  return (
    <View style={S.group}>
      <Text style={S.groupLabel}>{label}</Text>
      <View style={S.card}>{children}</View>
    </View>
  );
}

export default function ProfilScreen({ navigation }) {
  const C = useColors();
  const S = useMemo(() => styles(C), [C]);
  const insets = useSafeAreaInsets();
  const { t } = useLang();
  const tr = useTr();
  const p = t.profile;
  const { user, reload } = useUser();
  // Préférences du compte : `null` tant qu'elles ne sont pas chargées, pour
  // ne pas afficher un interrupteur dont on ignore la vraie valeur.
  const [settings, setSettings] = useState(null);
  const [loadingSettings, setLoadingSettings] = useState(true);
  const [savingKey, setSavingKey] = useState(null);
  const [unread, setUnread] = useState(0);
  // Échec sans aucune donnée connue : la zone le dit, au lieu d'afficher
  // un interrupteur éteint.
  const [settingsFailed, setSettingsFailed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const reloadData = () => {
    setLoadingSettings(true);
    setReloadKey((k) => k + 1);
  };
  const cartCount = useCart()?.itemCount ?? 0;

  // Agrandissement de l'en-tête : la page arrive avec la hauteur de la
  // barre du haut des autres pages, puis la partie identité se déplie. Rejoué
  // à chaque arrivée sur le profil (onglet ou retour d'une sous-page). Sans
  // animation si le téléphone demande de réduire les mouvements.
  // `grow` ne porte plus que le fondu du contenu (pilote natif) ; la
  // hauteur, elle, passe de 0 à sa taille naturelle via LayoutAnimation.
  const [grow] = useState(() => new Animated.Value(0));
  const [expanded, setExpanded] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let anim = null;
      let cancelled = false;
      grow.setValue(0);
      setExpanded(false);
      AccessibilityInfo.isReduceMotionEnabled()
        .catch(() => false)
        .then((reduce) => {
          if (cancelled) return;
          if (reduce) {
            setExpanded(true);
            grow.setValue(1);
            return;
          }
          // Une image d'abord à l'état replié, puis le dépliage animé.
          requestAnimationFrame(() => {
            if (cancelled) return;
            LayoutAnimation.configureNext(
              LayoutAnimation.create(420, LayoutAnimation.Types.easeOut, LayoutAnimation.Properties.scaleY),
            );
            setExpanded(true);
            anim = Animated.timing(grow, {
              toValue: 1,
              duration: 380,
              delay: 80,
              easing: Easing.out(Easing.cubic),
              useNativeDriver: true,
            });
            anim.start();
          });
        });
      return () => {
        cancelled = true;
        anim?.stop();
      };
    }, [grow]),
  );

  // Préférences + badge, relus à chaque affichage : le badge doit refléter
  // ce qui est arrivé pendant que l'écran n'était pas visible.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      getSettings()
        .then(async (data) => {
          if (!active) return;
          setSettings(data);
          setSettingsFailed(false);
          // Le serveur ne pousse qu'aux appareils enregistrés : c'est ici,
          // session ouverte et préférence connue, que l'inscription a du sens.
          if (data?.pushEnabled) await registerPushDevice();
        })
        .catch(() => { if (active) setSettingsFailed(true); })
        .finally(() => { if (active) setLoadingSettings(false); });
      unreadCount()
        .then((n) => { if (active) setUnread(n); })
        .catch(() => {});
      return () => { active = false; };
    }, [reloadKey]),
  );

  /**
   * Bascule une préférence : l'interrupteur bouge tout de suite, mais revient
   * à son état précédent si le serveur refuse — l'affichage ne doit jamais
   * promettre un réglage qui n'est pas enregistré.
   */
  const toggleSetting = async (key, value) => {
    if (savingKey || !settings) return;
    const previous = settings[key];
    setSettings({ ...settings, [key]: value });
    setSavingKey(key);
    try {
      const saved = await updateSettings({ [key]: value });
      setSettings(saved);
      if (key === 'pushEnabled') {
        if (value) await registerPushDevice();
        else await unregisterPushDevice();
      }
    } catch (e) {
      setSettings((cur) => ({ ...cur, [key]: previous }));
      Alert.alert(t.settings.preferences, e.message);
    } finally {
      setSavingKey(null);
    }
  };

  // Confirmation d'abord : un tap accidentel déconnectait et vidait le panier.
  // logout() retire aussi l'appareil des notifications et rend la main
  // aussitôt, même hors ligne.
  const handleLogout = () => {
    Alert.alert(tr('Se déconnecter ?'), tr('Votre panier en cours sera vidé.'), [
      { text: tr('Annuler'), style: 'cancel' },
      {
        text: tr('Se déconnecter'),
        style: 'destructive',
        onPress: async () => {
          await logout();
          navigation.reset({ index: 0, routes: [{ name: 'Connexion' }] });
        },
      },
    ]);
  };

  const handleChangeAvatar = async () => {
    try {
      const dataUrl = await pickAvatar();
      if (!dataUrl) return;
      // L'image part sur le service d'hébergement : on enregistre l'URL
      // renvoyée, pas la data-URL. Sans ça, la photo pèserait en base et
      // serait rechargée en entier à chaque affichage.
      const url = await uploadAvatar(dataUrl);
      await updateProfile({ avatarUrl: url });
      await reload();
    } catch (e) {
      Alert.alert(p.avatarAlertTitle, e.message);
    }
  };

  const name = user?.name || p.defaultName;
  const initial = (name || '?').trim().charAt(0).toUpperCase();
  const contact = [user?.phone ? formatPhone(user.phone) : null, user?.email].filter(Boolean).join(' · ');

  const pushSwitch = loadingSettings ? (
    <ActivityIndicator color={C.darkGreen} />
  ) : settingsFailed && !settings ? (
    <TouchableOpacity onPress={reloadData} hitSlop={10}>
      <Text style={S.retryText}>{tr('Réessayer')}</Text>
    </TouchableOpacity>
  ) : (
    <Switch
      value={!!settings?.pushEnabled}
      onValueChange={(v) => toggleSetting('pushEnabled', v)}
      trackColor={{ false: C.border, true: C.darkGreen }}
      thumbColor="#FFFFFF"
    />
  );

  return (
    <View style={S.container}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: NAV_CLEARANCE }}>
        {/* ---------- En-tête : même trame que les pages commande ---------- */}
        <View style={[S.hero, { paddingTop: insets.top }]}>
          <View style={S.heroDeco} pointerEvents="none" />
          {/* Rangée identique à la barre du haut des autres pages (logo,
              titre, cloche, panier) : seule la partie identité se déplie. */}
          <View style={S.heroTop}>
            <HeroLogo />
            <Text style={S.heroLabel} numberOfLines={1}>{p.title}</Text>
            <TouchableOpacity
              onPress={() => navigation.navigate('Notifications')}
              style={S.heroIcon}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={unread > 0 ? `${tr('Notifications')} (${unread})` : tr('Notifications')}
            >
              <Ionicons name="notifications-outline" size={22} color={C.emerald} />
              {unread > 0 ? (
                <View style={S.bellBadge}>
                  <Text style={S.bellBadgeText}>{unread > 9 ? '9+' : String(unread)}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => navigation.navigate('Panier')}
              style={S.heroIcon}
              hitSlop={12}
              accessibilityRole="button"
              accessibilityLabel={cartCount > 0 ? `${t.nav.cart} (${cartCount})` : t.nav.cart}
            >
              <Ionicons name="cart-outline" size={22} color={C.emerald} />
              {cartCount > 0 ? (
                <View style={S.cartBadge}>
                  <Text style={S.cartBadgeText}>{cartCount > 99 ? '99+' : String(cartCount)}</Text>
                </View>
              ) : null}
            </TouchableOpacity>
          </View>
          {/* Partie identité : part d'une hauteur nulle (la barre des autres
              pages) et se déplie à l'arrivée sur le profil. */}
          {/* Replié : hauteur nulle. Déplié : hauteur naturelle, sans aucune
              mesure — c'est le moteur de mise en page qui anime le passage
              (LayoutAnimation). Mesurer le bloc pendant qu'il était replié
              donnait une hauteur fausse sur téléphone, et le coupait. */}
          <Animated.View style={[expanded ? null : S.collapsed, { opacity: grow }]}>
          <View style={S.heroBodyWrap}>
          <View style={S.heroBody}>
            <TouchableOpacity
              onPress={handleChangeAvatar}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={tr('Changer la photo de profil')}
            >
              <View style={S.avatar}>
                {user?.avatarUrl ? (
                  <Image source={{ uri: user.avatarUrl }} style={S.avatarImg} />
                ) : (
                  <Text style={S.avatarInitial}>{initial}</Text>
                )}
              </View>
              <View style={S.avatarEdit}>
                <Ionicons name="camera" size={13} color={C.darkGreen} />
              </View>
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <Text style={S.heroName} numberOfLines={1}>{name}</Text>
              {!!contact && <Text style={S.heroSub} numberOfLines={2}>{contact}</Text>}
              <TouchableOpacity
                style={S.editPill}
                onPress={() => navigation.navigate('InfosPersonnelles')}
                accessibilityRole="button"
              >
                <Ionicons name="create-outline" size={14} color="#FFFFFF" />
                <Text style={S.editPillText}>{tr('Modifier mes infos')}</Text>
              </TouchableOpacity>
            </View>
          </View>
          </View>
          </Animated.View>
        </View>

        <View style={S.body}>
          <Group S={S} label={tr('Compte')}>
            <Row S={S} C={C} icon="person-outline"
              title={tr('Infos personnelles')} subtitle={tr('Gérer vos informations')}
              onPress={() => navigation.navigate('InfosPersonnelles')} />
            <Row S={S} C={C} icon="location-outline"
              title={p.addresses} subtitle={tr('Vos lieux de livraison')}
              onPress={() => navigation.navigate('MesAdresses')} />
            <Row S={S} C={C} icon="lock-closed-outline" last
              title={tr('Mot de passe')} subtitle={tr('Sécurité du compte')}
              onPress={() => navigation.navigate('ResetPassword')} />
          </Group>

          <Group S={S} label={tr('Activités')}>
            <Row S={S} C={C} icon="heart-outline"
              title={tr('Mes favoris')} subtitle={tr('Vos restaurants préférés')}
              onPress={() => navigation.navigate('Favoris')} />
            <Row S={S} C={C} icon="notifications-outline"
              title={p.myNotifications} badge={unread}
              onPress={() => navigation.navigate('Notifications')} />
            <Row S={S} C={C} icon="chatbubble-ellipses-outline" last
              title={tr('Mes réclamations')}
              onPress={() => navigation.navigate('MesReclamations')} />
          </Group>

          <Group S={S} label={tr('Préférences')}>
            <Row S={S} C={C} icon="phone-portrait-outline"
              title={p.notifOrders} right={pushSwitch} />
            <Row S={S} C={C} icon="settings-outline" last
              title={p.settings}
              onPress={() => navigation.navigate('Parametres')} />
          </Group>

          <Group S={S} label={tr('Aide')}>
            <Row S={S} C={C} icon="call-outline" last
              title={tr('Aide et support · {phone}', { phone: SUPPORT_PHONE_LABEL })}
              onPress={() => Linking.openURL(SUPPORT_TEL_URL).catch(() => {})} />
          </Group>

          {/* Déconnexion à part, comme les actions secondaires des pages commande. */}
          <TouchableOpacity style={S.logoutBtn} onPress={handleLogout} accessibilityRole="button">
            <Ionicons name="log-out-outline" size={18} color="#B42318" />
            <Text style={S.logoutText}>{p.logout}</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },

  hero: {
    backgroundColor: '#1A3D2B',
    paddingHorizontal: 20,
    borderBottomLeftRadius: 24,
    borderBottomRightRadius: 24,
    overflow: 'hidden',
  },
  heroDeco: {
    position: 'absolute',
    right: -50,
    top: -40,
    width: 190,
    height: 190,
    borderRadius: 95,
    borderWidth: 18,
    borderColor: 'rgba(255,255,255,0.06)',
  },
  // Mêmes mesures que la barre du haut (TopBar) : 68 de haut, logo 40,
  // icônes 22 espacées de 16 — la transition se fait sans saut.
  heroTop: { height: 68, flexDirection: 'row', alignItems: 'center', gap: 12 },
  heroLabel: { flex: 1, fontSize: 18, fontFamily: Fonts.epilogue.bold, color: '#FFFFFF' },
  heroIcon: { width: 24, height: 24, justifyContent: 'center', alignItems: 'center', marginLeft: 4 },
  bellBadge: {
    position: 'absolute', top: -6, right: -8, minWidth: 16, height: 16, borderRadius: 8,
    paddingHorizontal: 3, backgroundColor: '#DC2626', justifyContent: 'center', alignItems: 'center',
  },
  bellBadgeText: { color: '#FFFFFF', fontSize: 9, fontFamily: Fonts.manrope.bold, lineHeight: 12 },
  cartBadge: {
    position: 'absolute', top: -6, right: -9, minWidth: 16, height: 16, borderRadius: 8,
    paddingHorizontal: 4, backgroundColor: C.lightGold, justifyContent: 'center', alignItems: 'center',
  },
  cartBadgeText: { color: '#012D1D', fontSize: 9, fontFamily: Fonts.manrope.bold, lineHeight: 12 },
  heroBodyWrap: { paddingTop: 6, paddingBottom: 24 },
  collapsed: { height: 0, overflow: 'hidden' },
  heroBody: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: '#C8963E',
    borderWidth: 3,
    borderColor: 'rgba(255,255,255,0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  avatarImg: { width: '100%', height: '100%' },
  avatarInitial: { fontSize: 30, fontFamily: Fonts.epilogue.bold, color: '#1A3D2B' },
  avatarEdit: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  heroName: { fontSize: 24, fontFamily: Fonts.epilogue.bold, color: '#FFFFFF' },
  heroSub: { fontSize: 13, fontFamily: Fonts.manrope.medium, color: 'rgba(255,255,255,0.8)', marginTop: 2 },
  editPill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingHorizontal: 12,
    minHeight: 32,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  editPillText: { fontSize: 12, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },

  body: { padding: 16, gap: 18 },
  group: { gap: 8 },
  groupLabel: {
    marginLeft: 4,
    fontSize: 12,
    fontFamily: Fonts.manrope.bold,
    color: C.darkGray,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  card: {
    backgroundColor: C.white,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.lightGray,
    paddingHorizontal: 14,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 10 },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: C.lightGray },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(200,150,62,0.16)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.charcoal },
  rowSub: { fontSize: 12, fontFamily: Fonts.manrope.regular, color: C.darkGray },
  retryText: { fontSize: 13, fontFamily: Fonts.manrope.bold, color: C.darkGreen },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: '#C8963E',
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: { fontSize: 11, fontFamily: Fonts.manrope.bold, color: '#FFFFFF' },

  logoutBtn: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: 14,
    backgroundColor: C.white,
    borderWidth: 1,
    borderColor: C.lightGray,
  },
  logoutText: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: '#B42318' },
});
