import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CheckCircle2, Flag, Phone } from 'lucide-react-native';
import { ChoiceSheet } from '../components/ChoiceSheet';
import { DS } from '../components/DesignSystem';
import { getOrCreateDeviceId } from '../utils/device';
import { parseApiDate } from '../utils/date';
import { DangerNote } from './DangerNote';
import { FLAG_REASONS, flagHazard, Hazard, HAZARD_BG, HAZARD_COLOR, markHazardSeen } from './api';
import { hasSeenHazard, rememberSeenHazard } from './seen';

function ago(iso: string | null): string {
    const d = parseApiDate(iso ?? undefined);
    if (!d) return '';
    const min = Math.max(1, Math.round((Date.now() - d.getTime()) / 60000));
    if (min < 60) return `Hace ${min} min`;
    const h = Math.round(min / 60);
    return h < 24 ? `Hace ${h} h` : `Hace ${Math.round(h / 24)} d`;
}

/** Tarjeta de una avería publicada (mapa y pantalla de la avería). */
export function HazardCard({ hazard, onChange, large = false }: {
    hazard: Hazard;
    onChange?: (h: Hazard) => void;
    large?: boolean;
}) {
    const [busy, setBusy] = useState(false);
    const [seen, setSeen] = useState<boolean | null>(null);
    const [flagOpen, setFlagOpen] = useState(false);
    React.useEffect(() => { hasSeenHazard(hazard.id).then(setSeen); }, [hazard.id]);

    const address = [hazard.street, hazard.barrio].filter(Boolean).join(', ') || hazard.city || '';

    const onSeen = async () => {
        if (busy || seen) return;
        setBusy(true);
        try {
            const updated = await markHazardSeen(hazard.id, await getOrCreateDeviceId());
            await rememberSeenHazard(hazard.id);
            setSeen(true);
            onChange?.(updated);
        } catch {
            Alert.alert('No se pudo', 'Revisá la conexión y probá de nuevo.');
        } finally {
            setBusy(false);
        }
    };

    const onFlag = () => setFlagOpen(true);
    const sendFlag = async (reason: string) => {
        try {
            await flagHazard(hazard.id, await getOrCreateDeviceId(), reason as (typeof FLAG_REASONS)[number]['id']);
            Alert.alert('Gracias', 'La vamos a revisar.');
        } catch {
            Alert.alert('No se pudo', 'Revisá la conexión y probá de nuevo.');
        }
    };

    return (
        <View style={styles.wrap}>
            <ChoiceSheet
                visible={flagOpen}
                title="Reportar esta foto"
                message="¿Qué pasa con la foto?"
                choices={FLAG_REASONS.map(r => ({ id: r.id, label: r.label }))}
                onChoose={sendFlag}
                onClose={() => setFlagOpen(false)}
            />
            <View style={[styles.top, large && styles.topLarge]}>
                <Image source={{ uri: hazard.photo_url }} style={large ? styles.photoLarge : styles.photo} accessibilityLabel={`Foto: ${hazard.category_label}`} />
                <View style={large ? styles.infoLarge : styles.info}>
                    <View style={styles.chipRow}>
                        <Text style={styles.chip}>AVERÍA</Text>
                        <Text style={styles.time}>{ago(hazard.published_at)}</Text>
                    </View>
                    <Text style={styles.title}>{hazard.category_label}</Text>
                    {address ? <Text style={styles.address}>{address}</Text> : null}
                    <View style={styles.seenRow}>
                        <CheckCircle2 size={13} color={DS.greenLight} />
                        <Text style={styles.seenText}>
                            Revisado{hazard.seen_count > 0 ? ` · ${hazard.seen_count} ${hazard.seen_count === 1 ? 'vecino lo vio' : 'vecinos lo vieron'}` : ''}
                        </Text>
                    </View>
                </View>
            </View>
            {hazard.comment ? <Text style={styles.comment}>«{hazard.comment}»</Text> : null}
            <DangerNote compact />
            <View style={styles.buttons}>
                <TouchableOpacity style={[styles.btn, styles.btnSeen, seen && styles.btnDone]} onPress={onSeen} disabled={busy || !!seen} activeOpacity={0.8}>
                    {busy ? <ActivityIndicator color={DS.ink} /> : (
                        <Text style={[styles.btnSeenText, seen && styles.btnDoneText]}>{seen ? 'Lo marcaste' : 'Yo también lo veo'}</Text>
                    )}
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, styles.btnCall]} onPress={() => Linking.openURL('tel:160').catch(() => {})} activeOpacity={0.8}>
                    <Phone size={15} color={DS.text} />
                    <Text style={styles.btnCallText}>Llamar al 160</Text>
                </TouchableOpacity>
            </View>
            <TouchableOpacity style={styles.flag} onPress={onFlag} hitSlop={8}>
                <Flag size={12} color={DS.textMuted} />
                <Text style={styles.flagText}>Reportar esta foto</Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { gap: 12 },
    top: { flexDirection: 'row', gap: 12 },
    topLarge: { flexDirection: 'column' },
    photo: { width: 104, height: 104, borderRadius: 10, backgroundColor: DS.surfaceVar },
    photoLarge: { width: '100%', aspectRatio: 3 / 2, borderRadius: 12, backgroundColor: DS.surfaceVar },
    info: { flex: 1, minWidth: 0 },
    infoLarge: { minWidth: 0 },
    chipRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
    chip: { backgroundColor: HAZARD_BG, color: HAZARD_COLOR, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
    time: { color: DS.textMuted, fontSize: 12 },
    title: { color: DS.text, fontSize: 16, fontWeight: '800' },
    address: { color: DS.textMid, fontSize: 13, marginTop: 2 },
    seenRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
    seenText: { color: DS.textMuted, fontSize: 12 },
    comment: { color: DS.textMid, fontSize: 13, fontStyle: 'italic' },
    buttons: { flexDirection: 'row', gap: 8 },
    btn: { flex: 1, minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
    btnSeen: { backgroundColor: HAZARD_COLOR },
    btnSeenText: { color: DS.ink, fontSize: 14, fontWeight: '800' },
    btnDone: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(251,146,60,0.5)' },
    btnDoneText: { color: HAZARD_COLOR },
    btnCall: { borderWidth: 1, borderColor: '#475569' },
    btnCallText: { color: DS.text, fontSize: 14, fontWeight: '600' },
    flag: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
    flagText: { color: DS.textMuted, fontSize: 12 },
});
