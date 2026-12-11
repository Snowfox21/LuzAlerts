import React from 'react';
import { Animated, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SheetGrabber, useBackToClose, useSheetDrag } from '../components/SheetGestures';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Eye, Zap } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { HAZARD_COLOR } from '../hazards/api';
import { CABLE_BANNER_IMAGE } from '../hazards/examples';
import { useTranslation } from '../i18n';

/** «Ahora podés avisar de una avería»: una vez después de actualizar. */
export function WhatsNewSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
    const { bottom, top } = useSafeAreaInsets();
    const drag = useSheetDrag({ onDismiss: onClose, resetKey: visible });
    useBackToClose(visible, onClose, { inModal: true });
    const { height } = useWindowDimensions();
    const { t } = useTranslation();
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')} />
            {/* Con pantalla chica o letra grande, el contenido se desplaza y los
                botones quedan siempre a la vista. */}
            <Animated.View style={[styles.sheet, { paddingBottom: bottom + 20, maxHeight: height - top - 24 }, drag.translateStyle]} onLayout={drag.onLayout}>
                <SheetGrabber panHandlers={drag.panHandlers} onClose={onClose} sidePadding={20} />
                <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12 }} showsVerticalScrollIndicator={false}>
                    <Text style={styles.chip}>{t('news.chip')}</Text>
                    <Text style={styles.title}>{t('news.title')}</Text>
                    <Image source={CABLE_BANNER_IMAGE} style={styles.image} />
                    <View style={styles.row}>
                        <View style={styles.marker}><Zap size={16} color={DS.ink} fill={DS.ink} /></View>
                        <Text style={styles.text}>{t('news.text')}</Text>
                    </View>
                    <View style={styles.box}>
                        <Eye size={18} color={DS.greenLight} />
                        <Text style={styles.boxText}>{t('news.box')}</Text>
                    </View>
                </ScrollView>
                <TouchableOpacity style={styles.primary} onPress={onClose}><Text style={styles.primaryText}>{t('news.gotIt')}</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => { onClose(); Linking.openURL('https://luzalerts.lat/novedades').catch(() => {}); }} style={styles.link}>
                    <Text style={styles.linkText}>{t('news.seeAll')}</Text>
                </TouchableOpacity>
            </Animated.View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
    sheet: { backgroundColor: DS.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, gap: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
    chip: { alignSelf: 'flex-start', backgroundColor: '#DBEAFE', color: '#1E40AF', fontSize: 11, fontWeight: '800', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
    title: { color: DS.text, fontSize: 22, fontWeight: '800' },
    image: { width: '100%', height: 150, borderRadius: 14 },
    row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
    marker: { width: 32, height: 32, borderRadius: 7, backgroundColor: HAZARD_COLOR, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: DS.ink },
    text: { flex: 1, color: DS.textMid, fontSize: 14, lineHeight: 20 },
    box: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: DS.surface, borderRadius: 12, padding: 12 },
    boxText: { flex: 1, color: DS.textMid, fontSize: 13, lineHeight: 18 },
    primary: { minHeight: 52, borderRadius: 12, backgroundColor: DS.amber, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
    primaryText: { color: DS.ink, fontSize: 16, fontWeight: '800' },
    link: { alignItems: 'center', paddingVertical: 4 },
    linkText: { color: DS.textMuted, fontSize: 13 },
});
