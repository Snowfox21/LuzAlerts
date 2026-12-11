import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Circle, MapMarker, Marker } from '../maps';
import { DS } from '../components/DesignSystem';
import type { LiveFix } from './useLiveLocation';

// El círculo de precisión aparece solo si el GPS es peor que esto.
const ACCURACY_MIN_M = 30;

/**
 * Punto azul de tu ubicación (docs/design/ubicacion-en-vivo.md, 1): marcador
 * propio, igual en Android y en la PWA. Debajo de los marcadores de cortes
 * (zIndex) y sin toque propio.
 *
 * `epoch` cambia cuando el mapa se vuelve a montar: igual que con los otros
 * marcadores, en Android hay que volver a sacar la foto del punto.
 */
export function UserLocationMarker({ fix, stale, epoch }: { fix: LiveFix; stale: boolean; epoch: number }) {
    const markerRef = useRef<MapMarker>(null);
    const [tracks, setTracks] = useState(true);
    useEffect(() => {
        setTracks(true);
        let second = 0;
        let timer: ReturnType<typeof setTimeout> | null = null;
        const first = requestAnimationFrame(() => {
            second = requestAnimationFrame(() => {
                timer = setTimeout(() => {
                    markerRef.current?.redraw();
                    setTracks(false);
                }, 250);
            });
        });
        return () => {
            cancelAnimationFrame(first);
            if (second) cancelAnimationFrame(second);
            if (timer) clearTimeout(timer);
        };
    }, [stale, epoch]);

    const coordinate = { latitude: fix.latitude, longitude: fix.longitude };
    const showAccuracy = !stale && fix.accuracy != null && fix.accuracy > ACCURACY_MIN_M;
    return (
        <>
            {showAccuracy && (
                <Circle
                    center={coordinate}
                    radius={fix.accuracy!}
                    fillColor="rgba(10,132,255,0.15)"
                    strokeColor="rgba(10,132,255,0.35)"
                    strokeWidth={1}
                />
            )}
            <Marker
                ref={markerRef}
                coordinate={coordinate}
                anchor={{ x: 0.5, y: 0.5 }}
                centerOffset={{ x: 0, y: 0 }}
                tracksViewChanges={tracks}
                tappable={false}
                zIndex={-1}
            >
                <View style={styles.box}>
                    <View style={styles.shadow}>
                        <View style={styles.ring}>
                            <View style={[styles.dot, { backgroundColor: stale ? DS.textMuted : DS.blue }]} />
                        </View>
                    </View>
                </View>
            </Marker>
        </>
    );
}

// 16 px + borde blanco de 3 px + un anillo oscuro de 1 px como sombra (la
// sombra real no sale en la foto del marcador en Android). Entra holgado en
// los 100 px físicos del marcador.
const styles = StyleSheet.create({
    box: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
    shadow: { width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(0,0,0,0.35)', alignItems: 'center', justifyContent: 'center' },
    ring: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
    dot: { width: 16, height: 16, borderRadius: 8 },
});
