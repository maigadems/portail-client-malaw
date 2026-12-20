import React, { useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput, ActivityIndicator, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Fonts } from '../constants/theme';
import { useColors } from '../context/ThemeContext';
import { useLang, useTr } from '../context/LanguageContext';
import TopBar from '../components/TopBar';
import { useUser, formatPhone } from '../hooks/useUser';
import { updateProfile } from '../api/auth';
import { Alert } from '../components/AppAlert';

/**
 * Infos personnelles : nom et e-mail modifiables, téléphone en lecture seule
 * (c'est l'identifiant de connexion). Page à part, ouverte depuis le Profil.
 */
export default function InfosPersonnellesScreen({ navigation }) {
  const C = useColors();
  const S = styles(C);
  const { t } = useLang();
  const tr = useTr();
  const p = t.profile;
  const { user, reload } = useUser();

  // Champs initialisés une seule fois avec le compte ; `null` tant que
  // l'utilisateur n'a rien modifié, pour suivre le compte rechargé.
  const [name, setName] = useState(null);
  const [email, setEmail] = useState(null);
  const [saving, setSaving] = useState(false);

  const nameValue = name ?? user?.name ?? '';
  const emailValue = email ?? user?.email ?? '';
  const dirty = nameValue.trim() !== (user?.name ?? '') || emailValue.trim() !== (user?.email ?? '');

  const save = async () => {
    const n = nameValue.trim();
    const e = emailValue.trim();
    if (!n) {
      Alert.alert(p.profileAlertTitle, p.nameRequired);
      return;
    }
    if (e && !/^\S+@\S+\.\S+$/.test(e)) {
      Alert.alert(p.profileAlertTitle, p.invalidEmail);
      return;
    }
    setSaving(true);
    try {
      await updateProfile({ name: n, ...(e ? { email: e } : {}) });
      await reload();
      navigation.goBack();
    } catch (err) {
      Alert.alert(p.profileAlertTitle, err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={S.container}>
      <TopBar showLocation={false} title={tr('Infos personnelles')} showBack onBackPress={() => navigation.goBack()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={S.content}>
          <View style={S.card}>
            <Field S={S} C={C} icon="person" label={p.fullName}>
              <TextInput
                style={S.input}
                value={nameValue}
                onChangeText={setName}
                placeholder={p.namePlaceholder}
                placeholderTextColor={C.placeholder}
                autoComplete="name"
                textContentType="name"
              />
            </Field>
            <Field S={S} C={C} icon="mail" label={p.email}>
              <TextInput
                style={S.input}
                value={emailValue}
                onChangeText={setEmail}
                placeholder={p.emailPlaceholder}
                placeholderTextColor={C.placeholder}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
              />
            </Field>
            <Field S={S} C={C} icon="call" label={p.phoneReadonly}>
              <Text style={S.readonly}>{formatPhone(user?.phone) || p.notProvided}</Text>
            </Field>
          </View>

          <TouchableOpacity
            style={[S.saveBtn, (!dirty || saving) && { opacity: 0.5 }]}
            onPress={save}
            disabled={!dirty || saving}
            activeOpacity={0.85}
          >
            {saving ? <ActivityIndicator color={C.white} /> : <Text style={S.saveText}>{p.save}</Text>}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

function Field({ S, C, icon, label, children }) {
  return (
    <View style={S.field}>
      <View style={S.fieldIcon}>
        <Ionicons name={icon} size={20} color={C.darkGreen} />
      </View>
      <View style={S.fieldBody}>
        <Text style={S.label}>{label}</Text>
        {children}
      </View>
    </View>
  );
}

const styles = (C) => StyleSheet.create({
  container: { flex: 1, backgroundColor: C.cream },
  content: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 40, gap: 16 },
  card: {
    backgroundColor: C.white,
    borderRadius: 28,
    padding: 20,
    gap: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 1,
  },
  field: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  fieldIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: `${C.gold}22`,
    justifyContent: 'center',
    alignItems: 'center',
  },
  fieldBody: { flex: 1, gap: 4 },
  label: {
    fontSize: 11,
    letterSpacing: 1,
    textTransform: 'uppercase',
    fontFamily: Fonts.manrope.bold,
    color: C.gold,
  },
  input: {
    height: 44,
    backgroundColor: C.offWhite,
    borderRadius: 14,
    paddingHorizontal: 14,
    fontSize: 15,
    fontFamily: Fonts.manrope.semiBold,
    color: C.charcoal,
  },
  readonly: {
    fontSize: 15,
    fontFamily: Fonts.manrope.semiBold,
    color: C.placeholder,
    paddingVertical: 10,
  },
  saveBtn: {
    height: 56,
    borderRadius: 28,
    backgroundColor: C.darkGreen,
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveText: { fontSize: 15, fontFamily: Fonts.manrope.bold, color: C.white },
});
