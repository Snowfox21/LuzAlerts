import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Hoja de novedades para quien ya usa la app (docs/design/onboarding-corto.md).
 * Cada versión con algo que contar cambia NEWS_ID; la hoja sale una sola vez.
 */
export const NEWS_ID = '2026-12-averias';
const KEY = '@luzalerts_news_seen';

export async function shouldShowNews(): Promise<boolean> {
    try {
        return (await AsyncStorage.getItem(KEY)) !== NEWS_ID;
    } catch {
        return false;
    }
}

export async function markNewsSeen(): Promise<void> {
    try { await AsyncStorage.setItem(KEY, NEWS_ID); } catch {}
}
