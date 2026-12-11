import React from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SheetGrabber, useBackToClose, useSheetDrag } from '../components/SheetGestures';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ChevronRight, Zap, ZapOff } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { HAZARD_BG, HAZARD_COLOR } from './api';
import { useTranslation } from '../i18n';

/** «¿Qué pasa?»: el botón amarillo del mapa ofrece corte o avería. */
export function ReportChooser({ visible, onClose, onOutage, onHazard }: {
    visible: boolean;
    onClose: () => void;
    onOutage: () => void;
    onHazard: () => void;
}) {
    const { bottom } = useSafeAreaInsets();
    const { t } = useTranslation();
    const drag = useSheetDrag({ onDismiss: onClose, resetKey: visible });
    useBackToClose(visible, onClose, { inModal: true });
    const options = [
        { key: 'outage', Icon: ZapOff, color: DS.redLight, bg: 'rgba(239,68,68,0.14)', title: t('chooser.outage'), sub: t('chooser.outageSub'), onPress: onOutage },
        { key: 'hazard', Icon: Zap, color: HAZARD_COLOR, bg: HAZARD_BG, title: t('chooser.hazard'), sub: t('chooser.hazardSub'), onPress: onHazard },
    ];
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')} />
            <Animated.View style={[styles.sheet, { paddingBottom: bottom + 20 }, drag.translateStyle]} onLayout={drag.onLayout}>
                <SheetGrabber panHandlers={drag.panHandlers} onClose={onClose} sidePadding={20} />
                <Text style={styles.title}>{t('chooser.title')}</Text>
                {options.map(o => (
                    <TouchableOpacity key={o.key} style={styles.option} onPress={() => { onClose(); o.onPress(); }} activeOpacity={0.85} accessibilityRole="button">
                        <View style={[styles.icon, { backgroundColor: o.bg }]}><o.Icon size={24} color={o.color} /></View>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.optTitle}>{o.title}</Text>
                            <Text style={styles.optSub}>{o.sub}</Text>
                        </View>
                        <ChevronRight size={18} color={DS.textMuted} />
                    </TouchableOpacity>
                ))}
                <TouchableOpacity onPress={onClose} style={styles.cancel}><Text style={styles.cancelText}>{t('common.cancel')}</Text></TouchableOpacity>
            </Animated.View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
    sheet: { backgroundColor: DS.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, gap: 12 },
    title: { color: DS.text, fontSize: 22, fontWeight: '800' },
    option: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: DS.surface, borderRadius: 14, padding: 16 },
    icon: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center' },
    optTitle: { color: DS.text, fontSize: 16, fontWeight: '800' },
    optSub: { color: DS.textMid, fontSize: 13, lineHeight: 18, marginTop: 2 },
    cancel: { alignItems: 'center', paddingVertical: 8 },
    cancelText: { color: DS.textMuted, fontSize: 14 },
});
