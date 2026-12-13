import React from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, ArrowLeft, Droplet, Flame, HeartPulse, MessageCircle, Phone, Shield, Zap } from 'lucide-react-native';
import { DS } from '../src/components/DesignSystem';
import { PHONE_GROUPS, PhoneIcon, USEFUL_PHONES, UsefulPhone } from '../src/phones/phones';
import { useTranslation } from '../src/i18n';

/** Teléfonos útiles (docs/design/telefonos-utiles.md). */
const ICONS: Record<PhoneIcon, { C: typeof Zap; color: string }> = {
    zap: { C: Zap, color: DS.amber },
    whatsapp: { C: MessageCircle, color: DS.greenLight },
    shield: { C: Shield, color: DS.text },
    flame: { C: Flame, color: DS.redLight },
    heart: { C: HeartPulse, color: DS.redLight },
    drop: { C: Droplet, color: '#60A5FA' },
};

function PhoneRow({ phone, first }: { phone: UsefulPhone; first: boolean }) {
    const { t } = useTranslation();
    const { C, color } = ICONS[phone.icon];
    const wa = phone.icon === 'whatsapp';
    const name = t(`phones.${phone.id}.name`);
    return (
        <TouchableOpacity
            style={[styles.row, !first && styles.rowBorder]}
            onPress={() => Linking.openURL(phone.url).catch(() => {})}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={wa ? t('phones.writeA11y', { name, number: phone.display }) : t('phones.callA11y', { name, number: phone.display })}
        >
            <View style={styles.icon}><C size={18} color={color} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.name}>{name}</Text>
                <Text style={styles.sub}>{t(`phones.${phone.id}.sub`)}</Text>
            </View>
            <View style={[styles.pill, wa && styles.pillWa]}>
                {wa ? <MessageCircle size={15} color={DS.greenLight} /> : <Phone size={15} color={DS.amber} />}
                <Text style={[styles.pillText, wa && styles.pillTextWa]}>{phone.display}</Text>
            </View>
        </TouchableOpacity>
    );
}

export default function PhonesScreen() {
    const { t } = useTranslation();
    const router = useRouter();
    const { top, bottom } = useSafeAreaInsets();
    const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'));
    return (
        <View style={[styles.screen, { paddingTop: top }]}>
            <Stack.Screen options={{ headerShown: false }} />
            <View style={styles.header}>
                <TouchableOpacity onPress={back} style={styles.headerBtn} accessibilityLabel={t('common.back')}><ArrowLeft size={22} color={DS.text} /></TouchableOpacity>
                <Text style={styles.headerTitle}>{t('phones.title')}</Text>
            </View>
            <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom + 16 }]}>
                <View style={styles.danger}>
                    <AlertTriangle size={18} color={DS.redLight} />
                    <Text style={styles.dangerText}>{t('phones.danger')}</Text>
                </View>
                {PHONE_GROUPS.map(g => {
                    const items = USEFUL_PHONES.filter(p => p.group === g);
                    return (
                        <View key={g} style={styles.group}>
                            <Text style={styles.groupTitle}>{t(`phones.group.${g}`)}</Text>
                            {items.map((p, i) => <PhoneRow key={p.id} phone={p} first={i === 0} />)}
                        </View>
                    );
                })}
                <Text style={styles.note}>{t('phones.note')}</Text>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { color: DS.text, fontSize: 19, fontWeight: '600' },
    body: { paddingHorizontal: 16, gap: 10, maxWidth: 560, width: '100%', alignSelf: 'center' },
    danger: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: 'rgba(239,68,68,0.14)', borderWidth: 1, borderColor: 'rgba(239,68,68,0.4)', borderRadius: 12, padding: 12 },
    dangerText: { flex: 1, color: DS.text, fontSize: 13, lineHeight: 18 },
    group: { backgroundColor: DS.surface, borderRadius: 12, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 2 },
    groupTitle: { color: DS.textMuted, fontSize: 11, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase', marginBottom: 2 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, minHeight: 56 },
    rowBorder: { borderTopWidth: 1, borderTopColor: DS.border },
    icon: { width: 36, height: 36, borderRadius: 10, backgroundColor: DS.bg, alignItems: 'center', justifyContent: 'center' },
    name: { color: DS.text, fontSize: 15, fontWeight: '600' },
    sub: { color: DS.textMuted, fontSize: 12 },
    pill: { height: 36, paddingHorizontal: 12, borderRadius: 18, backgroundColor: 'rgba(251,191,36,0.16)', flexDirection: 'row', alignItems: 'center', gap: 6 },
    pillWa: { backgroundColor: 'rgba(74,222,128,0.16)' },
    pillText: { color: DS.amber, fontSize: 14, fontWeight: '700' },
    pillTextWa: { color: DS.greenLight },
    note: { color: DS.textMuted, fontSize: 12, lineHeight: 16 },
});
