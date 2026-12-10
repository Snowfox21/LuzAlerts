import React, { useRef, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AlertTriangle, Camera, MapPin, X, Zap } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { categoryLabel, HazardCategory, HAZARD_COLOR, isTreeCategory } from './api';
import { Fix, useLocationFix } from './useLocationFix';

export type { Fix } from './useLocationFix';

const EXAMPLES = {
    cable: require('../../assets/averia/ejemplo-cable.jpg'),
    tree: require('../../assets/averia/ejemplo-arbol.jpg'),
};

/**
 * En la PWA se usa la cámara del sistema (<input capture="environment">):
 * en iPhone abre directo la cámara. No se usa expo-camera en la web porque al
 * cargarse baja un script de cdn.jsdelivr.net para leer códigos QR.
 */
export function CameraCapture({ category, onClose, onTaken }: {
    category: HazardCategory;
    onClose: () => void;
    onTaken: (uri: string, takenAt: Date, fix: Fix) => void;
}) {
    const { top, bottom } = useSafeAreaInsets();
    const { fix, error } = useLocationFix();
    const input = useRef<HTMLInputElement | null>(null);
    const [stale, setStale] = useState(false);

    const onFile = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file || !fix) return;
        // Sin galería: si el archivo no es de recién (más de 2 min), no sirve.
        if (Date.now() - file.lastModified > 2 * 60 * 1000) { setStale(true); return; }
        setStale(false);
        onTaken(URL.createObjectURL(file), new Date(), fix);
    };

    return (
        <View style={[styles.screen, { paddingTop: top + 8, paddingBottom: bottom + 24 }]}>
            <View style={styles.top}>
                <TouchableOpacity onPress={onClose} style={styles.close} accessibilityLabel="Cerrar"><X size={20} color="#fff" /></TouchableOpacity>
                <View style={styles.cat}><Zap size={14} color={HAZARD_COLOR} /><Text style={styles.catText}>{categoryLabel(category)}</Text></View>
                <View style={{ width: 40 }} />
            </View>
            <View style={styles.center}>
                <View style={styles.tip}><AlertTriangle size={14} color="#fff" /><Text style={styles.tipText}>Sacala desde lejos</Text></View>
                <Image source={isTreeCategory(category) ? EXAMPLES.tree : EXAMPLES.cable} style={styles.example} />
                <Text style={styles.exampleText}>Ejemplo: desde lejos, con la calle</Text>
                {stale ? <Text style={styles.error}>Usá la cámara: la foto tiene que ser de recién.</Text> : null}
            </View>
            <View style={styles.loc}>
                <MapPin size={14} color={fix ? DS.greenLight : DS.textMuted} />
                <Text style={styles.locText}>{error ?? (fix ? `Ubicación lista${fix.accuracy != null ? ` · ±${Math.round(fix.accuracy)} m` : ''}` : 'Buscando ubicación…')}</Text>
            </View>
            <TouchableOpacity style={[styles.primary, !fix && { opacity: 0.5 }]} disabled={!fix} onPress={() => input.current?.click()}>
                <Camera size={19} color={DS.ink} />
                <Text style={styles.primaryText}>Abrir la cámara</Text>
            </TouchableOpacity>
            <input ref={input} type="file" accept="image/*" capture="environment" onChange={onFile} style={{ display: 'none' }} />
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: '#000', paddingHorizontal: 16, gap: 16 },
    top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    close: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
    cat: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
    catText: { color: '#fff', fontSize: 13, fontWeight: '600' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
    tip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(239,68,68,0.9)', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
    tipText: { color: '#fff', fontSize: 13, fontWeight: '800' },
    example: { width: 280, height: 187, borderRadius: 12 },
    exampleText: { color: DS.textMid, fontSize: 12 },
    error: { color: DS.redLight, fontSize: 13, textAlign: 'center' },
    loc: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
    locText: { color: '#fff', fontSize: 12, fontWeight: '600' },
    primary: { minHeight: 52, borderRadius: 12, backgroundColor: DS.amber, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    primaryText: { color: DS.ink, fontSize: 16, fontWeight: '800' },
});
