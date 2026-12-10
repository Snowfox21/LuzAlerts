import { useEffect, useState } from 'react';
import * as Location from 'expo-location';
import { isWithinParaguay } from '../utils/homeZone';

export interface Fix { latitude: number; longitude: number; accuracy: number | null }

/** Ubicación en vivo mientras se saca la foto de la avería. */
export function useLocationFix(): { fix: Fix | null; error: string | null } {
    const [fix, setFix] = useState<Fix | null>(null);
    const [error, setError] = useState<string | null>(null);
    useEffect(() => {
        let sub: Location.LocationSubscription | null = null;
        let alive = true;
        (async () => {
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (!alive) return;
            if (status !== 'granted') { setError('Activá la ubicación para mandar la avería.'); return; }
            const watcher = await Location.watchPositionAsync(
                { accuracy: Location.Accuracy.High, timeInterval: 2000, distanceInterval: 2 },
                pos => {
                    if (!alive) return;
                    if (!isWithinParaguay(pos.coords.latitude, pos.coords.longitude)) {
                        setError('Solo se pueden reportar averías en Paraguay.');
                        return;
                    }
                    setError(null);
                    setFix({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null });
                },
            );
            // Si la pantalla se cerró mientras arrancaba, el GPS no queda prendido.
            if (!alive) { watcher.remove(); return; }
            sub = watcher;
        })().catch(() => { if (alive) setError('No pudimos obtener tu ubicación.'); });
        return () => { alive = false; sub?.remove(); };
    }, []);
    return { fix, error };
}
