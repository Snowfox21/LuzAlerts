import React, { useState } from 'react';
import {
    ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import * as Device from 'expo-device';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Check, Send } from 'lucide-react-native';
import apiClient from '../src/api/client';
import { DS } from '../src/components/DesignSystem';
import { getOrCreateDeviceId } from '../src/utils/device';
import { getInstalledVersionName } from '../src/update/manifest';
import { t, useTranslation } from '../src/i18n';
import { refreshMyMessages } from '../src/feedback/api';

/**
 * «Reportar un problema» (docs/design/soporte.md): texto libre, anónimo; el
 * servidor lo manda por correo. El correo del usuario es opcional: la respuesta
 * llega a la app, en Ajustes → Mis mensajes (docs/design/respuestas.md).
 */
type Kind = 'falla' | 'datos' | 'idea' | 'otro';
const KINDS: { key: Kind; label: () => string }[] = [
    { key: 'falla', label: () => t('support.kindBug') },
    { key: 'datos', label: () => t('support.kindData') },
    { key: 'idea', label: () => t('support.kindIdea') },
    { key: 'otro', label: () => t('support.kindOther') },
];
const MIN = 10;
const MAX = 2000;

function techInfo() {
    let locale: string | undefined;
    try { locale = Intl.DateTimeFormat().resolvedOptions().locale; } catch {}
    return {
        app_version: Platform.OS === 'web' ? 'web' : getInstalledVersionName(),
        platform: Platform.OS,
        os_version: `${Device.osName ?? Platform.OS} ${Device.osVersion ?? String(Platform.Version ?? '')}`.trim().slice(0, 32),
        device_model: (Device.modelName ?? undefined)?.slice(0, 64),
        locale: locale?.slice(0, 16),
    };
}

export default function SupportScreen() {
    const { t } = useTranslation();
    const router = useRouter();
    const { top, bottom } = useSafeAreaInsets();
    const [kind, setKind] = useState<Kind>('falla');
    const [text, setText] = useState('');
    const [email, setEmail] = useState('');
    const [withTech, setWithTech] = useState(true);
    const [touched, setTouched] = useState(false);
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const tooShort = text.trim().length < MIN;
    const badEmail = email.trim() !== '' && !/^\S+@\S+\.\S+$/.test(email.trim());
    const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'));

    const send = async () => {
        setTouched(true);
        if (tooShort || badEmail || sending) return;
        setSending(true);
        setError(null);
        try {
            await apiClient.post('/feedback/', {
                device_id: await getOrCreateDeviceId(),
                kind,
                text: text.trim(),
                email: email.trim() || null,
                tech: withTech ? techInfo() : null,
            });
            setSent(true);
            refreshMyMessages();
        } catch (e) {
            const res = (e as { response?: { status?: number; data?: { detail?: unknown } } })?.response;
            setError(res?.status === 429 && typeof res.data?.detail === 'string'
                ? res.data.detail
                : t('support.sendFailed'));
        } finally {
            setSending(false);
        }
    };

    if (sent) {
        return (
            <View style={[styles.screen, styles.sent, { paddingTop: top + 80, paddingBottom: bottom + 24 }]}>
                <Stack.Screen options={{ headerShown: false }} />
                <View style={styles.sentIcon}><Check size={46} color={DS.greenLight} /></View>
                <Text style={styles.sentTitle}>{t('support.thanks')}</Text>
                <Text style={styles.sentText}>{t('support.received')}</Text>
                <View style={{ flex: 1 }} />
                <TouchableOpacity style={styles.primary} onPress={back}><Text style={styles.primaryText}>{t('common.done')}</Text></TouchableOpacity>
            </View>
        );
    }

    return (
        <KeyboardAvoidingView style={[styles.screen, { paddingTop: top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <Stack.Screen options={{ headerShown: false }} />
            <View style={styles.header}>
                <TouchableOpacity onPress={back} style={styles.headerBtn} accessibilityLabel={t('common.back')}><ArrowLeft size={22} color={DS.text} /></TouchableOpacity>
                <Text style={styles.headerTitle}>{t('settings.reportProblem')}</Text>
            </View>
            <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom + 16 }]} keyboardShouldPersistTaps="handled">
                <Text style={styles.lead}>{t('support.lead')}</Text>
                <View style={styles.chips}>
                    {KINDS.map(k => {
                        const on = k.key === kind;
                        return (
                            <TouchableOpacity key={k.key} onPress={() => setKind(k.key)} style={[styles.chip, on && styles.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                                <Text style={[styles.chipText, on && styles.chipTextOn]}>{k.label()}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>
                <TextInput
                    value={text}
                    onChangeText={value => setText(value.slice(0, MAX))}
                    onBlur={() => setTouched(true)}
                    placeholder={t('support.placeholder')}
                    placeholderTextColor={DS.textMuted}
                    multiline
                    textAlignVertical="top"
                    style={[styles.textarea, touched && tooShort && styles.inputError]}
                    accessibilityLabel={t('support.messageA11y')}
                />
                <View style={styles.counterRow}>
                    <Text style={[styles.small, touched && tooShort && { color: DS.redLight }]}>
                        {touched && tooShort ? t('support.minChars', { n: MIN }) : t('support.noPersonal')}
                    </Text>
                    <Text style={styles.small}>{text.length} / {MAX}</Text>
                </View>
                <Text style={styles.label}>{t('support.emailCaps')}</Text>
                <TextInput
                    value={email}
                    onChangeText={setEmail}
                    placeholder={t('support.emailPlaceholder')}
                    placeholderTextColor={DS.textMuted}
                    autoCapitalize="none"
                    keyboardType="email-address"
                    autoComplete="email"
                    style={[styles.input, badEmail && touched && styles.inputError]}
                />
                {badEmail && touched
                    ? <Text style={[styles.small, { color: DS.redLight }]}>{t('support.checkEmail')}</Text>
                    : <Text style={styles.small}>{t('support.emailHint')}</Text>}
                <TouchableOpacity style={styles.checkRow} onPress={() => setWithTech(v => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: withTech }}>
                    <View style={[styles.check, withTech && styles.checkOn]}>{withTech && <Check size={13} color={DS.ink} strokeWidth={3} />}</View>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.checkLabel}>{t('support.techLabel')}</Text>
                        <Text style={styles.small}>{t('support.techSub')}</Text>
                    </View>
                </TouchableOpacity>
                {error ? <Text style={[styles.small, { color: DS.redLight }]}>{error}</Text> : null}
                <TouchableOpacity style={[styles.primary, (tooShort || sending) && styles.primaryOff]} onPress={send} disabled={sending}>
                    {sending ? <ActivityIndicator color={DS.ink} /> : <Send size={18} color={tooShort ? DS.textMuted : DS.ink} />}
                    <Text style={[styles.primaryText, tooShort && { color: DS.textMuted }]}>{t('support.send')}</Text>
                </TouchableOpacity>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { color: DS.text, fontSize: 19, fontWeight: '600' },
    body: { paddingHorizontal: 16, gap: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
    lead: { color: DS.textMid, fontSize: 14, lineHeight: 20 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { height: 34, paddingHorizontal: 14, borderRadius: 17, borderWidth: 1, borderColor: '#475569', justifyContent: 'center' },
    chipOn: { backgroundColor: DS.amber, borderColor: DS.amber },
    chipText: { color: DS.textMid, fontSize: 13 },
    chipTextOn: { color: DS.ink, fontWeight: '800' },
    textarea: { minHeight: 150, borderRadius: 12, borderWidth: 1.5, borderColor: DS.border, padding: 14, color: DS.text, fontSize: 15, lineHeight: 22 },
    inputError: { borderColor: DS.redLight },
    counterRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: -6 },
    small: { color: DS.textMuted, fontSize: 12, lineHeight: 16 },
    label: { color: DS.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 0.6 },
    input: { height: 46, borderRadius: 10, borderWidth: 1, borderColor: DS.border, paddingHorizontal: 14, color: DS.text, fontSize: 14 },
    checkRow: { flexDirection: 'row', gap: 12, alignItems: 'flex-start', paddingVertical: 4 },
    check: { width: 20, height: 20, borderRadius: 5, marginTop: 1, borderWidth: 1.5, borderColor: '#475569', alignItems: 'center', justifyContent: 'center' },
    checkOn: { backgroundColor: DS.amber, borderColor: DS.amber },
    checkLabel: { color: DS.text, fontSize: 14 },
    primary: { minHeight: 52, borderRadius: 12, backgroundColor: DS.amber, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'stretch', marginTop: 4 },
    primaryOff: { backgroundColor: DS.surfaceVar },
    primaryText: { color: DS.ink, fontSize: 16, fontWeight: '800' },
    sent: { alignItems: 'center', paddingHorizontal: 28 },
    sentIcon: { width: 96, height: 96, borderRadius: 48, backgroundColor: 'rgba(34,197,94,0.15)', alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
    sentTitle: { color: DS.text, fontSize: 24, fontWeight: '800', marginBottom: 10 },
    sentText: { color: DS.textMid, fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 300 },
});
