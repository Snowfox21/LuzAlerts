import React from 'react';
import { Image, Linking, Modal, Pressable, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Eye, Zap } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { HAZARD_COLOR } from '../hazards/api';
import { CABLE_BANNER_IMAGE } from '../hazards/examples';

/** «Ahora podés avisar de una avería»: una vez después de actualizar. */
export function WhatsNewSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
    const { bottom, top } = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Cerrar" />
            {/* Con pantalla chica o letra grande, el contenido se desplaza y los
                botones quedan siempre a la vista. */}
            <View style={[styles.sheet, { paddingBottom: bottom + 20, maxHeight: height - top - 24 }]}>
                <View style={styles.handle} />
                <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12 }} showsVerticalScrollIndicator={false}>
                    <Text style={styles.chip}>NUEVO</Text>
                    <Text style={styles.title}>Ahora podés avisar de una avería</Text>
                    <Image source={CABLE_BANNER_IMAGE} style={styles.image} />
                    <View style={styles.row}>
                        <View style={styles.marker}><Zap size={16} color={DS.ink} fill={DS.ink} /></View>
                        <Text style={styles.text}>¿Ves un cable caído, un poste o chispas? Sacale una foto desde lejos con el botón amarillo. La revisamos y la publicamos en el mapa.</Text>
                    </View>
                    <View style={styles.box}>
                        <Eye size={18} color={DS.greenLight} />
                        <Text style={styles.boxText}>Además, los cortes resueltos ahora están ocultos. Los mostrás tocando «Resuelto» en la leyenda.</Text>
                    </View>
                </ScrollView>
                <TouchableOpacity style={styles.primary} onPress={onClose}><Text style={styles.primaryText}>Entendido</Text></TouchableOpacity>
                <TouchableOpacity onPress={() => { onClose(); Linking.openURL('https://luzalerts.lat/novedades').catch(() => {}); }} style={styles.link}>
                    <Text style={styles.linkText}>Ver todas las novedades</Text>
                </TouchableOpacity>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
    sheet: { backgroundColor: DS.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, gap: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
    handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: '#475569', marginTop: 12 },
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
