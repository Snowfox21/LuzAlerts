import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import apiClient from '../api/client';
import { getWebPushSubscription, registerServiceWorker } from '../push/webPush';
// Единая реализация id устройства: своя копия здесь давала гонку на старте
import { getOrCreateDeviceId } from '../utils/device';
import { zoneFromGps } from '../utils/homeZone';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isDeferred } from '../utils/permissionsDeferred';
import { currentLanguage, Language, loadStoredLanguage, onLanguageChosen } from '../i18n';

// El mismo valor que ONBOARDING_KEY de app/onboarding.tsx (no se importa para no
// arrastrar la pantalla al arranque).
const ONBOARDING_DONE_KEY = '@luzalerts_onboarding_done';

/** Pedir permiso de notificaciones al arrancar solo con el onboarding hecho y sin
 *  «Ahora no»: antes lo pide el propio onboarding, y después de «Ahora no», nadie
 *  hasta que la persona lo active en Ajustes. */
async function mayAskNotifications(): Promise<boolean> {
    try {
        const done = (await AsyncStorage.getItem(ONBOARDING_DONE_KEY)) === '1';
        return done && !(await isDeferred('notifications'));
    } catch {
        return false;
    }
}

async function getExpoPushToken(): Promise<string | null> {
    // PWA пушится через Web Push (VAPID), не через Expo: см. getWebPushSubscription
    if (Platform.OS === 'web') return null;

    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;

    if (existing !== 'granted' && (await mayAskNotifications())) {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
    }

    if (finalStatus !== 'granted') return null;

    try {
        const token = await Notifications.getExpoPushTokenAsync();
        return token.data;
    } catch (e) {
        console.warn('Could not get Expo push token:', e);
        return null;
    }
}

async function getUserLocation(): Promise<{ latitude: number; longitude: number } | null> {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') return null;

    try {
        const pos =
            (await Location.getLastKnownPositionAsync()) ??
            (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
        return pos ? { latitude: pos.coords.latitude, longitude: pos.coords.longitude } : null;
    } catch {
        return null;
    }
}

/** Registra el dispositivo (token de push, zona). Al arrancar y, de nuevo, al
 *  terminar el onboarding: ahí recién puede haber permiso. */
export function registerDevice(): Promise<void> {
    return (async () => {
        try {
            const [deviceId, pushToken, location] = await Promise.all([
                getOrCreateDeviceId(),
                getExpoPushToken(),
                getUserLocation(),
                // Antes de leer currentLanguage(): el idioma elegido a mano
                // tiene que estar cargado.
                loadStoredLanguage(),
            ]);

            // За границей или при зоне, выбранной руками, координаты не
            // шлем: на сервере остается дом, и пуши о нем продолжают приходить.
            const zone = location ? await zoneFromGps(location.latitude, location.longitude) : null;
            const payload: Record<string, unknown> = {
                device_id: deviceId,
                fcm_token: pushToken,
                // Idioma de la app: los pushes llegan en este idioma.
                locale: currentLanguage(),
                latitude: zone?.latitude ?? null,
                longitude: zone?.longitude ?? null,
            };

            if (Platform.OS === 'web') {
                // Service worker нужен PWA всегда (иначе пуш некому
                // показать). Разрешение здесь не спрашиваем — iOS
                // принимает запрос только из тапа, он живет в Ajustes.
                // Уже выданную подписку просто досылаем: она могла
                // смениться, пока приложение было закрыто.
                await registerServiceWorker();
                const webPushSubscription = await getWebPushSubscription();
                if (webPushSubscription) payload.web_push_subscription = webPushSubscription;
            }

            await apiClient.post('/users/', payload);
        } catch (err) {
            // Non-critical — app works without notifications
            console.warn('Device setup failed:', err);
        }
    })();
}

/** Cuando la persona cambia el idioma a mano, se lo decimos al servidor para
 *  que los pushes lleguen en ese idioma. */
async function sendLocale(locale: Language): Promise<void> {
    try {
        await apiClient.post('/users/', { device_id: await getOrCreateDeviceId(), locale });
    } catch (err) {
        console.warn('Locale update failed:', err);
    }
}

export function useDeviceSetup() {
    useEffect(() => { registerDevice(); }, []);
    useEffect(() => onLanguageChosen(lang => { sendLocale(lang); }), []);
}
