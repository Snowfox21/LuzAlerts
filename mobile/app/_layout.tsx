import { Stack, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { LogBox, Platform, useColorScheme } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import * as NavigationBar from 'expo-navigation-bar';
import * as Notifications from 'expo-notifications';
import * as Linking from 'expo-linking';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Colors } from '../src/theme/Theme';
import { useDeviceSetup } from '../src/hooks/useDeviceSetup';
import { ONBOARDING_KEY } from './onboarding';
import { setPendingLink } from '../src/utils/pendingLink';
import { checkForUpdate } from '../src/update/checkForUpdate';
import { UpdateManifest } from '../src/update/manifest';
import { UpdateSheet } from '../src/update/UpdateSheet';
import { SELF_UPDATE_ENABLED } from '../src/update/distribution';
import { installWebAlert } from '../src/utils/webAlert';
import { loadStoredLanguage } from '../src/i18n';
import { refreshMyMessages } from '../src/feedback/api';

// Хосты, которые в разборе диплинка отбрасываются как домен, а не сегмент
// пути: лендинг (App Links на Android) и PWA (luzalerts.lat/app, раньше
// app.luzalerts.lat — оттуда теперь редирект).
const WEB_HOSTS = new Set(['luzalerts.lat', 'app.luzalerts.lat']);

installWebAlert();

LogBox.ignoreLogs([
    'expo-notifications: Android Push notifications',
    '`expo-notifications` functionality is not fully supported',
    'No "projectId" found',
]);

try {
    Notifications.setNotificationHandler({
        handleNotification: async () => ({
            shouldShowAlert: true,
            shouldPlaySound: true,
            shouldSetBadge: false,
            shouldShowBanner: true,
            shouldShowList: true,
        }),
    });
} catch {}

export default function RootLayout() {
    const colorScheme = useColorScheme() ?? 'dark';
    const router = useRouter();
    const [ready, setReady] = useState(false);
    const responseListener = useRef<Notifications.EventSubscription | null>(null);
    const [update, setUpdate] = useState<UpdateManifest | null>(null);
    // Отдельное состояние, а не onboardingDoneRef: на ref эффект проверки
    // обновления не переподпишется, а нам нужно дождаться ответа про онбординг.
    const [onboardingDone, setOnboardingDone] = useState(false);

    useDeviceSetup();

    // En el teléfono el idioma elegido a mano se lee de AsyncStorage al
    // arrancar (en la web ya se leyó antes del primer render).
    useEffect(() => {
        if (Platform.OS !== 'web') loadStoredLanguage();
    }, []);

    useEffect(() => {
        if (Platform.OS === 'android') {
            NavigationBar.setVisibilityAsync('hidden');
            NavigationBar.setBehaviorAsync('overlay-swipe');
        }
    }, []);

    // Диплинк, пришедший раньше, чем стало известно про онбординг, ждет
    // здесь: router.replace('/onboarding') затер бы открытый по ссылке
    // экран метки, а сосед пришел из WhatsApp именно за ней.
    const pendingUrlRef = useRef<string | null>(null);
    const onboardingDoneRef = useRef(false);

    // Разбор диплинка в маршрут приложения: luzalerts://report/123 и
    // https://luzalerts.lat/r/CODE. Возвращает путь, а не навигирует, чтобы
    // тот же разбор годился и для отложенной ссылки.
    const resolveDeepLinkRoute = useCallback((url: string): string | null => {
        const { hostname, path } = Linking.parse(url);

        // У кастомной схемы первый сегмент уезжает в hostname:
        // luzalerts://report/16 разбирается как hostname="report", path="16",
        // и матчить один path бесполезно. У https-ссылки hostname — это домен
        // (luzalerts.lat), а путь целиком лежит в path. Поэтому склеиваем, но
        // домен отбрасываем.
        const segments = [hostname, path]
            .filter((part): part is string => typeof part === 'string' && part.length > 0 && !WEB_HOSTS.has(part))
            .join('/')
            .replace(/^\/+|\/+$/g, '')
            // PWA: путь приходит с префиксом baseUrl (/app/r/CODE).
            .replace(/^app(\/|$)/, '');
        if (!segments) return null;

        const direct = segments.match(/^report\/(\d+)$/);
        if (direct) return `/report/${direct[1]}`;

        const shared = segments.match(/^r\/([A-Za-z0-9]+)$/);
        if (shared) return `/r/${shared[1]}`;

        // Официальное отключение: luzalerts://outage/123 и
        // https://luzalerts.lat/o/123 (ссылка из WhatsApp).
        const outage = segments.match(/^(?:outage|o)\/(\d+)$/);
        if (outage) return `/outage/${outage[1]}`;

        return null;
    }, []);

    const openFromUrl = useCallback((url: string) => {
        const route = resolveDeepLinkRoute(url);
        // navigate, а не push: этот же диплинк expo-router разбирает и сам,
        // и push положил бы второй такой же экран в стек — "назад"
        // упиралось бы в дубль.
        if (route) router.navigate(route);
    }, [resolveDeepLinkRoute]);

    useEffect(() => {
        // Оба ответа ждем вместе. По отдельности между ними гонка, и она
        // стабильно проигрывалась: флаг онбординга из AsyncStorage приходил
        // первым, ссылка из getInitialURL еще не была прочитана, ветка
        // "онбординг не пройден" видела пустой ref и ничего не откладывала.
        // Ссылка приезжала следом, ложилась в ref — и больше ее никто не
        // читал. Ровно тот случай, ради которого все делалось: сосед из
        // WhatsApp ставит приложение, проходит онбординг и не видит метки.
        Promise.all([
            // Провал чтения не должен подвесить readiness: без него диплинки
            // остались бы в очереди навсегда.
            AsyncStorage.getItem(ONBOARDING_KEY).catch(() => null),
            Linking.getInitialURL().catch(() => null),
        ]).then(([done, initialUrl]) => {
            const url = initialUrl ?? pendingUrlRef.current;
            pendingUrlRef.current = null;
            const route = url ? resolveDeepLinkRoute(url) : null;

            if (!done) {
                router.replace('/onboarding');
                // Маршрут переживает онбординг: его заберет последний шаг
                // онбординга и откроет метку вместо карты.
                if (route) setPendingLink(route);
            } else {
                onboardingDoneRef.current = true;
                setOnboardingDone(true);
                if (route) router.navigate(route);
            }
            setReady(true);
        });
    }, []);

    // Tap en un push. El recordatorio "¿Volvió la luz?" trae report_id y abre
    // ese reporte (con el banner); los avisos de cortes traen lat/lon y
    // centran el mapa.
    const routeForPushData = useCallback((data: Record<string, unknown> | undefined): string => {
        const reportId = Number(data?.report_id);
        if (Number.isInteger(reportId) && reportId > 0) return `/report/${reportId}`;
        // Avería publicada → su pantalla; rechazada → solo abre la app.
        // Respuesta del equipo a «Reportar un problema» → la conversación (respuestas.md).
        const feedbackId = Number(data?.feedback_id);
        if (data?.type === 'feedback_reply' && Number.isInteger(feedbackId) && feedbackId > 0) return `/mensajes/${feedbackId}`;
        const hazardId = Number(data?.hazard_id);
        if (Number.isInteger(hazardId) && hazardId > 0 && data?.status === 'published') return `/averia/${hazardId}`;
        if (data?.lat && data?.lon) return `/(tabs)?focusLat=${data.lat}&focusLon=${data.lon}`;
        return '/(tabs)';
    }, []);
    const handledResponseRef = useRef<string | null>(null);

    // Llega una respuesta con la app abierta: se actualiza el punto de Ajustes.
    useEffect(() => {
        if (Platform.OS === 'web') return;
        let sub: { remove: () => void } | null = null;
        try {
            sub = Notifications.addNotificationReceivedListener(n => {
                if (n.request.content.data?.type === 'feedback_reply') refreshMyMessages();
            });
        } catch {}
        return () => sub?.remove();
    }, []);

    // Navigate to map when user taps a push notification
    useEffect(() => {
        try {
            responseListener.current = Notifications.addNotificationResponseReceivedListener(response => {
                handledResponseRef.current = response.notification.request.identifier;
                try { Notifications.clearLastNotificationResponse(); } catch {}
                router.push(routeForPushData(response.notification.request.content.data));
            });
        } catch {}

        return () => {
            responseListener.current?.remove();
        };
    }, []);

    // App cerrada: el tap en el recordatorio la abre, pero el listener de
    // arriba todavía no existía. Se toma la última respuesta una vez que el
    // router está listo y el onboarding terminado. Solo para el recordatorio:
    // los avisos de cortes siguen abriendo la app en el mapa, como antes.
    useEffect(() => {
        if (!ready || !onboardingDone || Platform.OS === 'web') return;
        Notifications.getLastNotificationResponseAsync()
            .then(response => {
                if (!response) return;
                const id = response.notification.request.identifier;
                const data = response.notification.request.content.data;
                if (handledResponseRef.current === id || !(data?.report_id || data?.hazard_id || data?.feedback_id)) return;
                handledResponseRef.current = id;
                // Se borra para que la próxima vez que se abra la app no
                // vuelva a llevar a este reporte.
                try { Notifications.clearLastNotificationResponse(); } catch {}
                router.push(routeForPushData(data));
            })
            .catch(() => {});
    }, [ready, onboardingDone]);

    // PWA: тап по Web Push уведомлению при уже открытом приложении. Service
    // worker (public/sw.js) присылает сюда путь вида /?focusLat=..&focusLon=..
    // — тот же маршрут, что строит обработчик нативного пуша выше.
    useEffect(() => {
        if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
        const onMessage = (event: MessageEvent) => {
            const msg = event.data;
            if (msg?.type !== 'luzalerts:push-open' || typeof msg.url !== 'string') return;
            const url = new URL(msg.url, window.location.origin);
            // Recordatorio: el service worker manda /app/report/{id}.
            const report = url.pathname.match(/\/report\/(\d+)\/?$/);
            if (report) {
                router.push(`/report/${report[1]}`);
                return;
            }
            const thread = url.pathname.match(/\/mensajes\/(\d+)\/?$/);
            if (thread) {
                router.push(`/mensajes/${thread[1]}`);
                return;
            }
            const hazard = url.pathname.match(/\/averia\/(\d+)\/?$/);
            if (hazard) {
                router.push(`/averia/${hazard[1]}`);
                return;
            }
            const focusLat = url.searchParams.get('focusLat');
            const focusLon = url.searchParams.get('focusLon');
            if (focusLat && focusLon) {
                router.push(`/(tabs)?focusLat=${focusLat}&focusLon=${focusLon}`);
            } else {
                router.push('/(tabs)');
            }
        };
        navigator.serviceWorker.addEventListener('message', onMessage);
        return () => navigator.serviceWorker.removeEventListener('message', onMessage);
    }, []);

    useEffect(() => {
        const handle = (url: string | null) => {
            if (!url) return;
            if (!onboardingDoneRef.current) {
                // Онбординг еще идет (или ответ про него не пришел). Кладем и
                // в ref — на случай, если ответ еще впереди, — и в
                // pendingLink, чтобы ссылка, прилетевшая уже поверх
                // открытого онбординга, тоже дожила до его финала.
                pendingUrlRef.current = url;
                const route = resolveDeepLinkRoute(url);
                if (route) setPendingLink(route);
                return;
            }
            openFromUrl(url);
        };

        // Холодный старт разбирается выше, вместе с флагом онбординга:
        // здесь остаются только ссылки, прилетевшие в уже живое приложение.

        const sub = Linking.addEventListener('url', event => handle(event.url));
        return () => sub.remove();
    }, [openFromUrl]);

    // Обновление вне Google Play: стора, который догонял бы пользователей,
    // у сайдлоада нет. Задержка — чтобы проверка не конкурировала за сеть
    // со стартовой загрузкой карты.
    //
    // Ждем онбординг: иначе человек, впервые открывший приложение, получает
    // предложение скачать 110 МБ поверх экрана "что это вообще такое" —
    // диалог всплывает над онбордингом и перекрывает его кнопки. Тому, кто
    // проходит онбординг прямо сейчас, проверка достанется на следующем
    // запуске, и это правильный момент: сначала показать продукт.
    //
    // Только Android: самообновление = сайдлоад APK. В PWA (web) манифест
    // APK бессмысленен — PWA обновляется сама с сервера при следующем
    // открытии, а шторка "скачать APK" поверх нее только путала бы.
    useEffect(() => {
        if (Platform.OS !== 'android') return;
        // La build de Google Play se actualiza solo desde la tienda.
        if (!SELF_UPDATE_ENABLED) return;
        if (!onboardingDone) return;
        const timer = setTimeout(() => {
            checkForUpdate()
                .then(result => setUpdate(result?.manifest ?? null))
                .catch(() => {});
        }, 3000);
        return () => clearTimeout(timer);
    }, [onboardingDone]);

    return (
        <GestureHandlerRootView style={{ flex: 1 }}>
            <Stack
                screenOptions={{
                    headerStyle: {
                        backgroundColor: Colors[colorScheme].background,
                    },
                    headerTintColor: Colors[colorScheme].text,
                    headerTitleStyle: {
                        fontWeight: 'bold',
                    },
                    headerShadowVisible: false,
                    headerBackTitle: '',
                }}>
                <Stack.Screen name="onboarding" options={{ headerShown: false, gestureEnabled: false }} />
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
            </Stack>
            {Platform.OS === 'android' && SELF_UPDATE_ENABLED && (
                <UpdateSheet manifest={update} onDismiss={() => setUpdate(null)} />
            )}
        </GestureHandlerRootView>
    );
}
