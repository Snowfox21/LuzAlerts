import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Reportes propios en los que el autor contestó "Todavía no" al recordatorio
 * de 24 h (docs/design/recordatorio-reporte.md). El banner no vuelve a salir
 * en ese reporte; el botón "Ya volvió la luz" sigue disponible.
 */
const KEY = '@luzalerts_reminder_dismissed';

let cached: Set<number> | null = null;

const load = async (): Promise<Set<number>> => {
    if (cached) return cached;
    try {
        const parsed = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]');
        cached = new Set(Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number') : []);
    } catch {
        cached = new Set();
    }
    return cached;
};

export const isReminderDismissed = async (id: number): Promise<boolean> => (await load()).has(id);

export const dismissReminder = async (id: number): Promise<void> => {
    const ids = await load();
    if (ids.has(id)) return;
    ids.add(id);
    try {
        // Solo los últimos 50: los reportes se borran a los 30 días.
        await AsyncStorage.setItem(KEY, JSON.stringify([...ids].slice(-50)));
    } catch {
        // Sin AsyncStorage queda en memoria durante esta sesión.
    }
};
