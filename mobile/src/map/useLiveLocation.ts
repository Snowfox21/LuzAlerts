import { useEffect, useRef, useState } from 'react';
import * as Location from 'expo-location';

/** Una lectura del GPS. `at` es cuándo se tomó (ms), no cuándo llegó. */
export interface LiveFix { latitude: number; longitude: number; accuracy: number | null; at: number }

// Sin lecturas nuevas por más de esto, el punto pasa a gris (docs/design/ubicacion-en-vivo.md, 1).
export const LIVE_STALE_MS = 60_000;
// Quieto, el GPS no manda nada (distanceInterval): cada tanto se pide una
// posición a mano para que el punto no se ponga gris sin motivo.
const HEARTBEAT_MS = 30_000;
const TICK_MS = 10_000;

/**
 * Ubicación en vivo para el punto del mapa (docs/design/ubicacion-en-vivo.md, 2).
 * Sigue el GPS solo con `active` (pestaña a la vista y app abierta) y `allowed`
 * (el permiso ya está dado: este hook nunca pregunta). Al apagarse, el GPS se
 * suelta; la última lectura queda para mostrarla al volver.
 */
export function useLiveLocation(active: boolean, allowed: boolean): { fix: LiveFix | null; stale: boolean } {
    const [fix, setFix] = useState<LiveFix | null>(null);
    const [now, setNow] = useState(() => Date.now());
    const lastAtRef = useRef(0);

    useEffect(() => {
        if (!active || !allowed) return;
        let alive = true;
        let sub: Location.LocationSubscription | null = null;
        let asking = false;
        const take = (pos: Location.LocationObject, at: number) => {
            if (!alive || at < lastAtRef.current) return;
            lastAtRef.current = at;
            setFix({ latitude: pos.coords.latitude, longitude: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null, at });
            setNow(Date.now());
        };
        const ask = () => {
            if (asking) return;
            asking = true;
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
                .then(pos => take(pos, Date.now()))
                .catch(() => {})
                .finally(() => { asking = false; });
        };
        setNow(Date.now());
        (async () => {
            // Primero la última conocida, con su hora real: si es vieja, sale gris.
            const last = await Location.getLastKnownPositionAsync().catch(() => null);
            if (last) take(last, last.timestamp || 0);
            const watcher = await Location.watchPositionAsync(
                { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, distanceInterval: 10 },
                pos => take(pos, Date.now()),
            );
            // Si se apagó mientras arrancaba, el GPS no queda prendido.
            if (!alive) { watcher.remove(); return; }
            sub = watcher;
        })().catch(() => {});
        const timer = setInterval(() => {
            setNow(Date.now());
            if (Date.now() - lastAtRef.current > HEARTBEAT_MS) ask();
        }, TICK_MS);
        return () => {
            alive = false;
            clearInterval(timer);
            sub?.remove();
        };
    }, [active, allowed]);

    return { fix, stale: !fix || now - fix.at > LIVE_STALE_MS };
}
