import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import AsyncStorage from '@react-native-async-storage/async-storage';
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
const CAMERA_EXAMPLE_KEY = '@luzalerts_averia_camera_example_seen';

/** Cámara de la app (Android/iOS nativo). En la web: CameraCapture.web.tsx. */
export function CameraCapture({ category, onClose, onTaken }: {
    category: HazardCategory;
    onClose: () => void;
    onTaken: (uri: string, takenAt: Date, fix: Fix) => void;
}) {
    const { top, bottom } = useSafeAreaInsets();
    const [permission, requestPermission] = useCameraPermissions();
    const { fix, error: locError } = useLocationFix();
    const [showExample, setShowExample] = useState(false);
    const [shooting, setShooting] = useState(false);
    const camera = useRef<CameraView>(null);

    useEffect(() => {
        // El ejemplo sale solo la primera vez que se abre la cámara.
        AsyncStorage.getItem(CAMERA_EXAMPLE_KEY).then(v => {
            if (!v) { setShowExample(true); AsyncStorage.setItem(CAMERA_EXAMPLE_KEY, '1').catch(() => {}); }
        }).catch(() => {});
    }, []);

    useEffect(() => {
        if (permission && !permission.granted && permission.canAskAgain) requestPermission();
    }, [permission, requestPermission]);

    const shoot = async () => {
        if (!camera.current || !fix || shooting) return;
        setShooting(true);
        try {
            const pic = await camera.current.takePictureAsync({ quality: 0.8, exif: false });
            if (pic?.uri) onTaken(pic.uri, new Date(), fix);
        } catch {
            Alert.alert('No se pudo sacar la foto', 'Probá de nuevo.');
        } finally {
            setShooting(false);
        }
    };

    if (permission && !permission.granted) {
        return (
            <View style={[styles.denied, { paddingTop: top + 48 }]}>
                <Camera size={42} color={DS.amber} />
                <Text style={styles.deniedTitle}>Necesitamos la cámara</Text>
                <Text style={styles.deniedText}>Para avisar de una avería hace falta una foto sacada en el momento.</Text>
                <TouchableOpacity style={styles.primary} onPress={() => (permission.canAskAgain ? requestPermission() : Linking.openSettings())}>
                    <Text style={styles.primaryText}>{permission.canAskAgain ? 'Permitir cámara' : 'Abrir ajustes'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.secondary} onPress={onClose}><Text style={styles.secondaryText}>Volver</Text></TouchableOpacity>
            </View>
        );
    }

    const ready = !!fix && !shooting;
    return (
        <View style={styles.screen}>
            <CameraView ref={camera} style={StyleSheet.absoluteFill} facing="back" />
            <View style={[styles.top, { top: top + 8 }]}>
                <TouchableOpacity onPress={onClose} style={styles.close} accessibilityLabel="Cerrar"><X size={20} color="#fff" /></TouchableOpacity>
                <View style={styles.cat}><Zap size={14} color={HAZARD_COLOR} /><Text style={styles.catText}>{categoryLabel(category)}</Text></View>
                <View style={{ width: 40 }} />
            </View>
            <View style={[styles.tipWrap, { top: top + 64 }]}>
                <View style={styles.tip}><AlertTriangle size={14} color="#fff" /><Text style={styles.tipText}>Sacala desde lejos</Text></View>
            </View>
            {showExample && (
                <TouchableOpacity style={[styles.example, { top: top + 108 }]} onPress={() => setShowExample(false)} activeOpacity={0.9}>
                    <Image source={isTreeCategory(category) ? EXAMPLES.tree : EXAMPLES.cable} style={styles.exampleImg} />
                    <Text style={styles.exampleText}>Ejemplo: desde lejos, con la calle</Text>
                </TouchableOpacity>
            )}
            <View style={[styles.bottom, { paddingBottom: bottom + 24 }]}>
                <View style={styles.loc}>
                    <MapPin size={14} color={fix ? DS.greenLight : DS.textMuted} />
                    <Text style={styles.locText}>
                        {locError ?? (fix ? `Ubicación lista${fix.accuracy != null ? ` · ±${Math.round(fix.accuracy)} m` : ''}` : 'Buscando ubicación…')}
                    </Text>
                </View>
                <TouchableOpacity onPress={shoot} disabled={!ready} style={[styles.shutter, !ready && { opacity: 0.4 }]} accessibilityLabel="Sacar foto">
                    {shooting ? <ActivityIndicator color="#fff" /> : <View style={styles.shutterInner} />}
                </TouchableOpacity>
            </View>
        </View>
    );
}

export const cameraStyles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: '#000' },
    top: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    close: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(0,0,0,0.5)', alignItems: 'center', justifyContent: 'center' },
    cat: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 },
    catText: { color: '#fff', fontSize: 13, fontWeight: '600' },
    tipWrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
    tip: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(239,68,68,0.9)', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 7 },
    tipText: { color: '#fff', fontSize: 13, fontWeight: '800' },
    example: { position: 'absolute', right: 12, width: 116, backgroundColor: 'rgba(15,23,42,0.9)', borderRadius: 10, padding: 6, gap: 4, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
    exampleImg: { width: 104, height: 70, borderRadius: 6 },
    exampleText: { color: DS.textMid, fontSize: 10, lineHeight: 13, textAlign: 'center' },
    bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', gap: 18, paddingTop: 40, backgroundColor: 'rgba(0,0,0,0.55)' },
    loc: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.12)', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6 },
    locText: { color: '#fff', fontSize: 12, fontWeight: '600' },
    shutter: { width: 74, height: 74, borderRadius: 37, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
    shutterInner: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#fff' },
    denied: { flex: 1, backgroundColor: DS.bg, alignItems: 'center', gap: 14, paddingHorizontal: 24 },
    deniedTitle: { color: DS.text, fontSize: 20, fontWeight: '800' },
    deniedText: { color: DS.textMuted, fontSize: 13, lineHeight: 18, textAlign: 'center', maxWidth: 300 },
    primary: { minHeight: 52, borderRadius: 12, backgroundColor: DS.amber, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
    primaryText: { color: DS.ink, fontSize: 16, fontWeight: '800' },
    secondary: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: DS.border, alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
    secondaryText: { color: DS.text, fontSize: 15, fontWeight: '600' },
});
const styles = cameraStyles;
