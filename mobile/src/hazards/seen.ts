import AsyncStorage from '@react-native-async-storage/async-storage';

/** Averías en las que este teléfono ya tocó «Yo también lo veo». */
const KEY = '@luzalerts_hazards_seen';
let cache: Set<number> | null = null;

async function load(): Promise<Set<number>> {
    if (cache) return cache;
    try {
        const parsed = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '[]');
        cache = new Set(Array.isArray(parsed) ? parsed.filter((x): x is number => typeof x === 'number') : []);
    } catch {
        cache = new Set();
    }
    return cache;
}

export const hasSeenHazard = async (id: number) => (await load()).has(id);

export async function rememberSeenHazard(id: number): Promise<void> {
    const ids = await load();
    ids.add(id);
    try { await AsyncStorage.setItem(KEY, JSON.stringify([...ids].slice(-100))); } catch {}
}
