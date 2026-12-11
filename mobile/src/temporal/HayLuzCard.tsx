import React, { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Location from 'expo-location';
import { Clock3 } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { parseApiDate } from '../utils/date';
import { resolveReport } from '../api/reports';
import { confirmHayLuz, HayLuzReport, POWER_BG, POWER_COLOR } from './api';
import { t, useTranslation } from '../i18n';

function ago(iso: string | null): string {
    const d = parseApiDate(iso ?? undefined);
    if (!d) return '';
    const min = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
    if (min < 1) return t('time.recent');
    if (min < 60) return t('time.minAgo', { n: min });
    return t('time.hAgo', { n: Math.round(min / 60) });
}

function hoursLeft(expiresAt: string): number {
    const d = parseApiDate(expiresAt);
    if (!d) return 0;
    return Math.max(0, Math.ceil((d.getTime() - Date.now()) / 3600000));
}

/** Tarjeta de «acá hay luz» (reporte de un vecino). */
export function HayLuzCard({ report, onChange, onClosed }: {
    report: HayLuzReport;
    onChange: (r: HayLuzReport) => void;
    onClosed: (id: number) => void;
}) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    const address = [report.street, report.barrio].filter(Boolean).join(', ') || report.city || '';
    const left = hoursLeft(report.expires_at);
    const confirmations = Math.max(0, (report.confirmation_count || 1) - 1);

    const confirm = async () => {
        if (busy) return;
        setBusy(true);
        try {
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') { Alert.alert(t('common.location'), t('hayLuz.enableLocationConfirm')); return; }
            const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            onChange(await confirmHayLuz(report.id, pos.coords.latitude, pos.coords.longitude));
        } catch (e) {
            const status = (e as { response?: { status?: number } })?.response?.status;
            Alert.alert(t('common.couldNot'), status === 400 ? t('hayLuz.ownReport') : t('common.checkConnection'));
        } finally {
            setBusy(false);
        }
    };

    const close = async () => {
        if (!report.is_mine) { onClosed(report.id); return; }
        setBusy(true);
        try {
            await resolveReport(report.id);
            onClosed(report.id);
        } catch {
            Alert.alert(t('common.couldNot'), t('common.checkConnection'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <View style={styles.wrap}>
            <View style={styles.chipRow}>
                <Text style={styles.chip}>{t('hayLuz.kicker')}</Text>
                <Text style={styles.time}>{t('status.neighbor')} · {ago(report.created_at).toLowerCase()}</Text>
            </View>
            <View>
                <Text style={styles.title}>{t('hayLuz.title')}</Text>
                {address ? <Text style={styles.address}>{address}</Text> : null}
            </View>
            {report.comment ? <Text style={styles.comment}>«{report.comment}»</Text> : null}
            <View style={styles.meta}>
                <Clock3 size={13} color={DS.textMuted} />
                <Text style={styles.metaText}>
                    {confirmations > 0 ? `${t('hayLuz.confirmed', { count: confirmations })} · ` : ''}
                    {left <= 1 ? t('hayLuz.expiresSoon') : t('hayLuz.expiresIn', { n: left })}{t('hayLuz.ifNoOneConfirms')}
                </Text>
            </View>
            <View style={styles.buttons}>
                {!report.is_mine && (
                    <TouchableOpacity style={[styles.btn, styles.btnYes]} onPress={confirm} disabled={busy} activeOpacity={0.85}>
                        {busy ? <ActivityIndicator color={DS.ink} /> : <Text style={styles.btnYesText}>{t('hayLuz.meToo')}</Text>}
                    </TouchableOpacity>
                )}
                <TouchableOpacity style={[styles.btn, styles.btnNo]} onPress={close} disabled={busy} activeOpacity={0.85}>
                    <Text style={styles.btnNoText}>{report.is_mine ? t('hayLuz.noLonger') : t('common.close')}</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
}


const styles = StyleSheet.create({
    wrap: { gap: 10 },
    chipRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    chip: { backgroundColor: POWER_BG, color: POWER_COLOR, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
    time: { color: DS.textMuted, fontSize: 12 },
    title: { color: DS.text, fontSize: 17, fontWeight: '800' },
    address: { color: DS.textMid, fontSize: 13, marginTop: 2 },
    comment: { color: DS.text, fontSize: 13, backgroundColor: 'rgba(148,163,184,0.10)', borderRadius: 10, padding: 10 },
    meta: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    metaText: { flex: 1, color: DS.textMuted, fontSize: 12 },
    buttons: { flexDirection: 'row', gap: 8 },
    btn: { flex: 1, minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
    btnYes: { backgroundColor: POWER_COLOR },
    btnYesText: { color: DS.ink, fontSize: 14, fontWeight: '800' },
    btnNo: { borderWidth: 1, borderColor: '#475569' },
    btnNoText: { color: DS.text, fontSize: 14 },
});
