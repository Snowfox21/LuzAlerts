import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * ¿Mostrar los cortes resueltos? Una sola preferencia para el mapa (el
 * «Resuelto» de la leyenda) y para «Todos» de la lista. Por defecto no: después
 * de un temporal los resueltos tapan lo que todavía está sin luz.
 * Especificación: docs/design/filtro-y-resumen-mapa.md.
 */
const KEY = '@luzalerts_show_resolved';

let current: boolean | null = null;
const listeners = new Set<(value: boolean) => void>();

const load = async (): Promise<boolean> => {
    if (current !== null) return current;
    try {
        current = (await AsyncStorage.getItem(KEY)) === '1';
    } catch {
        current = false;
    }
    return current;
};

export const setShowResolved = (value: boolean): void => {
    current = value;
    listeners.forEach(listener => listener(value));
    AsyncStorage.setItem(KEY, value ? '1' : '0').catch(() => {});
};

/** Valor actual y setter; las dos pantallas se enteran del cambio al instante. */
export function useShowResolved(): [boolean, (value: boolean) => void] {
    const [value, setValue] = useState<boolean>(current ?? false);
    useEffect(() => {
        let alive = true;
        load().then(v => { if (alive) setValue(v); });
        listeners.add(setValue);
        return () => {
            alive = false;
            listeners.delete(setValue);
        };
    }, []);
    return [value, setShowResolved];
}
