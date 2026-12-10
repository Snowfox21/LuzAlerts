import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * «Ahora no» en el último paso del onboarding aplaza dos permisos, cada uno con
 * su marca: activar uno no reactiva el otro.
 * - ubicación: el mapa no la pide al abrir; se pide con «Centrar en mí»;
 * - notificaciones: no se piden al arrancar; se activan desde Ajustes.
 */
export type DeferredPermission = 'location' | 'notifications';

const KEYS: Record<DeferredPermission, string> = {
    location: '@luzalerts_location_deferred',
    notifications: '@luzalerts_notifications_deferred',
};

export async function deferPermissions(): Promise<void> {
    try { await AsyncStorage.multiSet([[KEYS.location, '1'], [KEYS.notifications, '1']]); } catch {}
}

export async function isDeferred(kind: DeferredPermission): Promise<boolean> {
    try { return (await AsyncStorage.getItem(KEYS[kind])) === '1'; } catch { return false; }
}

export async function clearDeferred(kind: DeferredPermission): Promise<void> {
    try { await AsyncStorage.removeItem(KEYS[kind]); } catch {}
}
