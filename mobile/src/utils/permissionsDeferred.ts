import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * «Ahora no» en el último paso del onboarding: el mapa no pide la ubicación al
 * abrir; solo mira si ya hay permiso. Se vuelve a pedir recién con un gesto
 * explícito («Centrar en mí»), que además borra la marca.
 */
const KEY = '@luzalerts_permissions_deferred';

export async function deferPermissions(): Promise<void> {
    try { await AsyncStorage.setItem(KEY, '1'); } catch {}
}

export async function arePermissionsDeferred(): Promise<boolean> {
    try { return (await AsyncStorage.getItem(KEY)) === '1'; } catch { return false; }
}

export async function clearPermissionsDeferred(): Promise<void> {
    try { await AsyncStorage.removeItem(KEY); } catch {}
}
