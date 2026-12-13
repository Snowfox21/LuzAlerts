import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Animated, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SheetGrabber, useBackToClose, useSheetDrag } from '../components/SheetGestures';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { Plug } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { isWithinParaguay } from '../utils/homeZone';
import { reverseGeocode } from '../utils/reverseGeocode';
import { PowerMarkerIcon } from './PowerMarker';
import { HayLuzReport, hayLuzPayload, markHayLuz, POWER_COLOR } from './api';
import { enqueueReport, isNetworkError } from '../offline/queue';
import { useTranslation } from '../i18n';

/** «¿Tenés luz acá?»: marca la ubicación actual como «acá hay luz». */
export function HayLuzMarkSheet({ visible, onClose, onMarked }: {
    visible: boolean;
    onClose: () => void;
    onMarked: (r: HayLuzReport) => void;
}) {
    const { bottom } = useSafeAreaInsets();
    const { t } = useTranslation();
    const drag = useSheetDrag({ onDismiss: onClose, resetKey: visible });
    useBackToClose(visible, onClose, { inModal: true });
    const [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null);
    const [address, setAddress] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [comment, setComment] = useState('');
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (!visible) return;
        let alive = true;
        setPoint(null); setAddress(null); setError(null); setComment('');
        (async () => {
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (!alive) return;
            if (status !== 'granted') { setError(t('hayLuz.enableLocationMark')); return; }
            const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            if (!alive) return;
            if (!isWithinParaguay(pos.coords.latitude, pos.coords.longitude)) { setError(t('hayLuz.onlyParaguay')); return; }
            setPoint({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
            const geo = await reverseGeocode(pos.coords.latitude, pos.coords.longitude).catch(() => null);
            if (alive && geo) setAddress([geo.street, geo.district ?? geo.subregion, geo.city].filter(Boolean).join(', ') || null);
        })().catch(() => { if (alive) setError(t('hayLuz.noFix')); });
        return () => { alive = false; };
    }, [visible]);

    const submit = async () => {
        if (!point || busy) return;
        setBusy(true);
        const payload = await hayLuzPayload(point.latitude, point.longitude, comment);
        try {
            const r = await markHayLuz(payload);
            onMarked(r);
            onClose();
        } catch (e) {
            // Sin señal: se guarda y se manda solo (docs/design/envio-sin-conexion.md).
            // Mismo client_ref: si el servidor lo llegó a crear, el reintento no lo duplica.
            if (isNetworkError(e)) {
                try {
                    await enqueueReport('hay_luz', payload, address);
                } catch {
                    Alert.alert(t('offline.notSavedTitle'), t('offline.notSavedBody'));
                    return;
                }
                onClose();
                Alert.alert(t('offline.savedTitle'), t('offline.savedBodyHayLuz'));
                return;
            }
            const status = (e as { response?: { status?: number } })?.response?.status;
            Alert.alert(t('common.couldNot'), status === 429 ? t('hayLuz.tooMany') : t('common.checkConnection'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')} />
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
                <Animated.View style={[styles.sheet, { paddingBottom: bottom + 16 }, drag.translateStyle]} onLayout={drag.onLayout}>
                    <SheetGrabber panHandlers={drag.panHandlers} onClose={onClose} sidePadding={16} />
                    <View style={styles.head}>
                        <PowerMarkerIcon size={40} iconSize={22} />
                        <View style={{ flex: 1 }}>
                            <Text style={styles.title}>{t('hayLuz.sheetTitle')}</Text>
                            <Text style={styles.address} numberOfLines={2}>
                                {error ?? (address ?? (point ? t('common.yourCurrentLocation') : t('hayLuz.locating')))}
                            </Text>
                        </View>
                    </View>
                    <Text style={styles.body}>{t('hayLuz.sheetNote')}</Text>
                    <View style={styles.tip}>
                        <Plug size={15} color={DS.textMid} />
                        <Text style={styles.tipText}>{t('hayLuz.chargingHint')}</Text>
                    </View>
                    <TextInput
                        style={styles.input}
                        placeholder={t('hayLuz.commentPlaceholder')}
                        placeholderTextColor={DS.textMuted}
                        value={comment}
                        onChangeText={setComment}
                        maxLength={280}
                    />
                    <TouchableOpacity style={[styles.primary, (!point || busy) && { opacity: 0.6 }]} onPress={submit} disabled={!point || busy} accessibilityRole="button">
                        {busy ? <ActivityIndicator color={DS.ink} /> : <Text style={styles.primaryText}>{t('hayLuz.submit')}</Text>}
                    </TouchableOpacity>
                    <TouchableOpacity onPress={onClose} style={styles.cancel}><Text style={styles.cancelText}>{t('common.cancel')}</Text></TouchableOpacity>
                </Animated.View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
    sheet: { backgroundColor: DS.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingHorizontal: 16, gap: 12, width: '100%', maxWidth: 560, alignSelf: 'center' },
    head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
    title: { color: DS.text, fontSize: 18, fontWeight: '800' },
    address: { color: DS.textMid, fontSize: 13 },
    body: { color: DS.textMid, fontSize: 13, lineHeight: 19 },
    tip: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(148,163,184,0.10)', borderRadius: 10, padding: 10 },
    tipText: { flex: 1, color: DS.textMid, fontSize: 12 },
    input: { minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: DS.border, paddingHorizontal: 12, color: DS.text, fontSize: 14 },
    primary: { minHeight: 52, borderRadius: 12, backgroundColor: POWER_COLOR, alignItems: 'center', justifyContent: 'center' },
    primaryText: { color: DS.ink, fontSize: 16, fontWeight: '800' },
    cancel: { alignItems: 'center', paddingVertical: 6 },
    cancelText: { color: DS.textMuted, fontSize: 14 },
});
