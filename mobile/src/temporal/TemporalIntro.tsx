import React from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SheetGrabber, useBackToClose, useSheetDrag } from '../components/SheetGestures';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Zap } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { HazardMarkerIcon } from '../hazards/HazardMarker';
import { PowerMarkerIcon } from './PowerMarker';
import { POWER_COLOR } from './api';
import { t, useTranslation } from '../i18n';

const ZR = '#F87171';

function ZoneIcon({ green }: { green: boolean }) {
    return (
        <View style={[styles.zoneIcon, green ? styles.zoneGreen : styles.zoneRed]}>
            {green ? <PowerMarkerIcon size={14} iconSize={8} /> : <HazardMarkerIcon size={14} iconSize={8} />}
        </View>
    );
}

const rows = () => [
    { key: 'power', icon: <ZoneIcon green />, title: t('status.powerBack'), body: t('storm.legendPowerBack') },
    { key: 'hayLuz', icon: <PowerMarkerIcon size={28} iconSize={15} />, title: t('hayLuz.title'), body: t('storm.legendHayLuz') },
    { key: 'zone', icon: <ZoneIcon green={false} />, title: t('status.affectedZone'), body: t('storm.legendZone') },
];

/** Contenido de «Modo temporal» (primera pantalla del onboarding y hoja). */
export function TemporalIntroContent({ compact = false }: { compact?: boolean }) {
    const { t } = useTranslation();
    const ROWS = rows();
    return (
        <View style={{ gap: 12 }}>
            <Text style={styles.chip}>{t('storm.introKicker')}</Text>
            <Text style={[styles.title, compact && styles.titleCompact]}>{t('storm.introTitle')}</Text>
            <Text style={styles.body}>
                {t('storm.introBody')}
            </Text>
            <View style={styles.legend}>
                {ROWS.map((r, i) => (
                    <View key={r.key} style={[styles.row, i < ROWS.length - 1 && styles.rowBorder]}>
                        <View style={styles.rowIcon}>{r.icon}</View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.rowTitle}>{r.title}</Text>
                            <Text style={styles.rowBody}>{r.body}</Text>
                        </View>
                    </View>
                ))}
            </View>
        </View>
    );
}

export function MarkButton({ onPress }: { onPress: () => void }) {
    const { t } = useTranslation();
    return (
        <TouchableOpacity style={styles.mark} onPress={onPress} activeOpacity={0.85} accessibilityRole="button">
            <Zap size={18} color={DS.ink} fill={DS.ink} />
            <Text style={styles.markText}>{t('storm.introCta')}</Text>
        </TouchableOpacity>
    );
}

/** Hoja para quien ya usa la app: una vez por temporal. */
export function TemporalSheet({ visible, onMark, onClose }: { visible: boolean; onMark: () => void; onClose: () => void }) {
    const { bottom, top } = useSafeAreaInsets();
    const drag = useSheetDrag({ onDismiss: onClose, resetKey: visible });
    useBackToClose(visible, onClose, { inModal: true });
    const { height } = useWindowDimensions();
    const { t } = useTranslation();
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')} />
            <Animated.View style={[styles.sheet, { paddingBottom: bottom + 16, maxHeight: height - top - 24 }, drag.translateStyle]} onLayout={drag.onLayout}>
                <SheetGrabber panHandlers={drag.panHandlers} onClose={onClose} sidePadding={20} />
                <ScrollView style={{ flexShrink: 1 }} showsVerticalScrollIndicator={false}>
                    <TemporalIntroContent compact />
                </ScrollView>
                <MarkButton onPress={onMark} />
                <TouchableOpacity onPress={onClose} style={styles.later}><Text style={styles.laterText}>{t('common.notNow')}</Text></TouchableOpacity>
            </Animated.View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    chip: { alignSelf: 'flex-start', backgroundColor: 'rgba(239,68,68,0.16)', color: ZR, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
    title: { color: DS.text, fontSize: 28, lineHeight: 34, fontWeight: '800' },
    titleCompact: { fontSize: 22, lineHeight: 28 },
    body: { color: DS.textMid, fontSize: 15, lineHeight: 22 },
    legend: { backgroundColor: DS.surface, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 9 },
    rowBorder: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: DS.border },
    rowIcon: { width: 30, alignItems: 'center' },
    rowTitle: { color: DS.text, fontSize: 14, fontWeight: '800' },
    rowBody: { color: DS.textMid, fontSize: 12, lineHeight: 17 },
    zoneIcon: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.3, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
    zoneGreen: { borderColor: POWER_COLOR, backgroundColor: 'rgba(34,197,94,0.12)' },
    zoneRed: { borderColor: ZR, backgroundColor: 'rgba(239,68,68,0.18)' },
    mark: { minHeight: 52, borderRadius: 12, backgroundColor: POWER_COLOR, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 12 },
    markText: { color: DS.ink, fontSize: 16, fontWeight: '800' },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
    sheet: { backgroundColor: DS.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, width: '100%', maxWidth: 560, alignSelf: 'center' },
    later: { alignItems: 'center', paddingVertical: 12 },
    laterText: { color: DS.textMuted, fontSize: 14 },
});
