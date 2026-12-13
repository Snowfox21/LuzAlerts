import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, AppState, PixelRatio, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import MapView, { Circle, MapMarker, Marker, MapPressEvent, Region } from '../../src/maps';
import { useFocusEffect, useGlobalSearchParams, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { AlertTriangle, ChevronRight, Eye, EyeOff, Layers, LocateFixed, Settings, Zap } from 'lucide-react-native';
import { Outage, OutageSource, OutageStatus } from '../../src/api/types';
import apiClient from '../../src/api/client';
import { OutageCard } from '../../src/components/OutageCard';
import { SheetGrabber, useBackToClose, useSheetDrag } from '../../src/components/SheetGestures';
import { CHROME_MAX_FONT_SCALE, DS, IconButton, sharedStyles, statusMeta } from '../../src/components/DesignSystem';
import { darkMapStyle } from '../../src/theme/mapStyle';
import { getHomeZone, isWithinParaguay } from '../../src/utils/homeZone';
import { shareOutage } from '../../src/share/outageShare';
import { WhatsAppButton } from '../../src/share/WhatsAppButton';
import { NEARBY_RADIUS_M, NearbyCounts, NearbySummary, countHazardsNearby, fetchNearbyCounts } from '../../src/map/NearbySummary';
import { useShowResolved } from '../../src/utils/showResolved';
import { reverseGeocode } from '../../src/utils/reverseGeocode';
import { mapOutages } from '../../src/map/mapOutages';
import { fetchHazards, Hazard, HAZARD_COLOR, isZone, ZONE_COLOR } from '../../src/hazards/api';
import { HazardCard } from '../../src/hazards/HazardCard';
import { HazardMarkerIcon } from '../../src/hazards/HazardMarker';
import { ReportChooser } from '../../src/hazards/ReportChooser';
import { WhatsNewSheet } from '../../src/news/WhatsNewSheet';
import { fetchHayLuz, HayLuzReport, isPowerZone, markStormSeen, POWER_COLOR, stormKey, stormSheetSeen, takePendingMark } from '../../src/temporal/api';
import { PowerMarkerIcon } from '../../src/temporal/PowerMarker';
import { TemporalSheet } from '../../src/temporal/TemporalIntro';
import { HayLuzMarkSheet } from '../../src/temporal/HayLuzMarkSheet';
import { OfflineQueue } from '../../src/offline/OfflineQueue';
import { ClusterKind, ClusterPoint, clusterPoints, MarkerCluster, ViewCamera, zoomRegion } from '../../src/map/cluster';
import { ClusterBubble } from '../../src/map/ClusterBubble';
import { HayLuzCard } from '../../src/temporal/HayLuzCard';
import { markNewsSeen, shouldShowNews } from '../../src/news/news';
import { clearDeferred, isDeferred } from '../../src/utils/permissionsDeferred';
import { distanceMeters } from '../../src/utils/geo';
import { useLiveLocation } from '../../src/map/useLiveLocation';
import { UserLocationMarker } from '../../src/map/UserLocationMarker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { listTrackedPlaces, TrackedPlace } from '../../src/places/places';
import { PlaceSettings } from '../../src/places/placeSettings';
import { FRESHNESS_OPACITY, Freshness, freshness } from '../../src/map/freshness';
import { formatDuration } from '../../src/districts/format';
import {
    DEFAULT_DISTRICT_HOURS, DistrictHours, DistrictLevel, DistrictRef, fetchAreaGeo, fetchAreaStats, fetchDistrictAt,
    getDistrictHours, getDistrictLayer, saveDistrictHours, saveDistrictLayer,
} from '../../src/districts/api';
import { DistrictSummary, PlacePoint, useDistrictPages } from '../../src/districts/DistrictSummary';
import { DistrictLayer } from '../../src/districts/DistrictLayer';
import { DistrictCard } from '../../src/districts/DistrictCard';
import { PctLegend } from '../../src/districts/PctLegend';
import { AreaShape, levelForView, toShapes } from '../../src/districts/geometry';
import { t, useTranslation } from '../../src/i18n';

// Globo «Una avería cerca tuyo» (docs/design/averia.md, 8): una sola vez.
const HAZARD_TIP_KEY = '@luzalerts_hazard_tip_seen';

// react-native-maps на новой архитектуре не сообщает нативной стороне размер вьюхи маркера
// (MapMarkerManager.updateExtraData вызывается только из шэдоу-ноды старой архитектуры),
// поэтому MapMarker.createDrawable всегда рисует битмап ровно 100x100 ФИЗИЧЕСКИХ пикселей
// и все, что крупнее, обрезается. Значит вся вьюха маркера должна укладываться в эти 100 px.
const MARKER_BOX = PixelRatio.roundToNearestPixel(100 / PixelRatio.get());
const MARKER_SELECTED_SCALE = 1.2;
// квадрат считаем от бокса с запасом, чтобы увеличенный вариант тоже влезал целиком
const MARKER_SQUARE = PixelRatio.roundToNearestPixel((MARKER_BOX - 1) / MARKER_SELECTED_SCALE);
// иконка занимает ту же долю квадрата, что и раньше (14 из 30)
const MARKER_ICON = Math.max(9, Math.round(MARKER_SQUARE * 0.47));

// La tarjeta de abajo nunca tapa más que esto de la pantalla: si con letra grande
// no entra, se desplaza por dentro y los botones quedan siempre a la vista.
const SHEET_MAX_HEIGHT_RATIO = 0.6;
// En horizontal la pantalla es baja: la tarjeta va a un costado y deja libre el mapa.
const SIDE_SHEET_WIDTH_RATIO = 0.45;
const SIDE_SHEET_MAX_WIDTH = 440;

// Ícono de la leyenda: el mismo marcador del mapa (cuadrado con triángulo), en chico.
function LegendIcon({ color, off = false, hazard = false }: { color: string; off?: boolean; hazard?: boolean }) {
    return (
        <View style={[styles.legendIcon, { backgroundColor: color }, off && styles.legendIconOff]}>
            {hazard
                ? <Zap size={8} color={DS.ink} fill={DS.ink} strokeWidth={2} />
                : <AlertTriangle size={8} color={DS.ink} strokeWidth={3} />}
        </View>
    );
}

// Los marcadores de averías comparten markerRefs con los cortes: su clave es
// negativa para no chocar con los ids de los cortes.
const hazardKey = (id: number) => -id - 1;

// «Cerca tuyo» sigue al GPS en vivo solo con saltos de más de esto
// (docs/design/ubicacion-en-vivo.md, 4): no se recuenta a cada paso.
const LIVE_POINT_MIN_MOVE_M = 500;

const ASUNCION: Region = {
    latitude: -25.2637,
    longitude: -57.5759,
    latitudeDelta: 0.18,
    longitudeDelta: 0.18,
};

export default function MapScreen() {
    const { t } = useTranslation();
    const { top } = useSafeAreaInsets();
    const [outages, setOutages] = useState<Outage[]>([]);
    // спиннер только на самую первую загрузку, фоновые обновления карту не размонтируют
    const [initialLoading, setInitialLoading] = useState(true);
    const [selectedOutage, setSelectedOutage] = useState<Outage | null>(null);
    // Averías publicadas (docs/design/averia.md) y la elegida en el mapa.
    const [hazards, setHazards] = useState<Hazard[]>([]);
    const zones = useMemo(() => hazards.filter(isZone), [hazards]);
    // Modo temporal (docs/design/modo-temporal.md): zonas verdes y «acá hay luz».
    const powerZones = useMemo(() => hazards.filter(isPowerZone), [hazards]);
    const allZones = useMemo(() => [...zones, ...powerZones], [zones, powerZones]);
    const [hayLuz, setHayLuz] = useState<HayLuzReport[]>([]);
    const [selectedHayLuz, setSelectedHayLuz] = useState<HayLuzReport | null>(null);
    const [markOpen, setMarkOpen] = useState(false);
    const [stormOpen, setStormOpen] = useState(false);
    const pendingMarkRef = useRef(false);
    // «Tengo luz, marcarlo» en el onboarding: al llegar al mapa se abre la hoja.
    useEffect(() => {
        takePendingMark().then(v => { if (v) { pendingMarkRef.current = true; setMarkOpen(true); } });
    }, []);
    // Hoja «Modo temporal»: una vez por temporal.
    useEffect(() => {
        const key = stormKey(hazards);
        if (!key) return;
        stormSheetSeen(key).then(seen => {
            if (seen) return;
            if (pendingMarkRef.current) { markStormSeen(key); return; }
            setStormOpen(true);
        });
    }, [hazards]);
    const [selectedHazard, setSelectedHazard] = useState<Hazard | null>(null);
    // Distrito tocado con la capa prendida (hoja de abajo).
    const [selectedDistrict, setSelectedDistrict] = useState<DistrictRef | null>(null);
    const districtTapRef = useRef(0);
    const [chooserOpen, setChooserOpen] = useState(false);
    const [newsOpen, setNewsOpen] = useState(false);
    const [hazardTip, setHazardTip] = useState<Hazard | null>(null);
    useEffect(() => { shouldShowNews().then(setNewsOpen); }, []);
    const [savedRegion, setSavedRegion] = useState<Region>(ASUNCION);
    // Giro e inclinación del mapa: cambian cuánto se pisan los marcadores en pantalla.
    const [camera, setCamera] = useState<ViewCamera>({ heading: 0, pitch: 0 });
    const [sheetHeight, setSheetHeight] = useState(0);
    // на Android битмап кастомного маркера снимается сразу, до раскладки вложенной View,
    // поэтому первое время после монтирования и после обновления списка трекаем изменения
    const [tracksChanges, setTracksChanges] = useState(true);
    // счетчик монтирований карты: MapView размонтируется при расфокусе таба, и новым
    // маркерам снова нужно окно трекинга, иначе они остаются пустыми
    const [mapEpoch, setMapEpoch] = useState(0);
    const router = useRouter();
    const mapRef = useRef<MapView>(null);
    const isFocused = useIsFocused();
    const tabBarHeight = useBottomTabBarHeight();
    const { width: windowWidth, height: windowHeight } = useWindowDimensions();
    const sideSheet = windowWidth > windowHeight;

    // Tarjeta de abajo (docs/design/hojas-y-gestos.md): se cierra con la X,
    // arrastrando la barra o con «atrás», además de tocando el mapa.
    const closeCard = useCallback(() => {
        setSelectedOutage(null);
        setSelectedHazard(null);
        setSelectedHayLuz(null);
        setSelectedDistrict(null);
        districtTapRef.current += 1;
    }, []);
    const cardKey = selectedOutage ? `o${selectedOutage.id}` : selectedHazard ? `h${selectedHazard.id}` : selectedHayLuz ? `l${selectedHayLuz.id}` : selectedDistrict ? `d${selectedDistrict.id}` : null;
    const cardDrag = useSheetDrag({ onDismiss: closeCard, axis: sideSheet ? 'left' : 'down', resetKey: cardKey });
    // Con una hoja abierta encima, «atrás» es de la hoja.
    const sheetOnTop = chooserOpen || newsOpen || stormOpen || markOpen;
    useBackToClose(cardKey != null && isFocused && !sheetOnTop, closeCard);
    // глобальные параметры: навигация идет на группу (tabs), сегмент может отличаться
    const { focusLat, focusLon } = useGlobalSearchParams<{ focusLat?: string; focusLon?: string }>();
    const pendingFocusRef = useRef<{ latitude: number; longitude: number } | null>(null);
    // Карту открыли на конкретной точке (пуш, ссылка): стартовое
    // позиционирование по GPS/"Mi zona" ее больше не перебивает.
    const explicitFocusRef = useRef(false);
    const mapReadyRef = useRef(false);
    const savedRegionRef = useRef<Region>(ASUNCION);
    const restoringRegionRef = useRef(true);
    const restoreTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const markerRefs = useRef(new Map<number, MapMarker>());
    // Resueltos ocultos por defecto; «Resuelto» de la leyenda los muestra.
    const [showResolved, setShowResolved] = useShowResolved();
    // Punto para el resumen «Cerca tuyo»: GPS dentro de Paraguay o, si no,
    // "Mi zona". Sin ninguno de los dos el resumen no se muestra.
    const [userPoint, setUserPoint] = useState<{ latitude: number; longitude: number } | null>(null);
    // Punto azul en vivo (docs/design/ubicacion-en-vivo.md): solo con la pestaña a
    // la vista, la app abierta y el permiso ya dado (acá no se pregunta).
    const [appActive, setAppActive] = useState(AppState.currentState === 'active');
    useEffect(() => {
        const sub = AppState.addEventListener('change', state => setAppActive(state === 'active'));
        return () => sub.remove();
    }, []);
    const [locationAllowed, setLocationAllowed] = useState(false);
    // El permiso se puede dar en otra pantalla (p. ej. Reportes) mientras el mapa
    // sigue montado: al volver a la pestaña o a la app se revisa, sin preguntar.
    useEffect(() => {
        if (!isFocused || !appActive || locationAllowed) return;
        let cancelled = false;
        Location.getForegroundPermissionsAsync()
            .then(({ status }) => {
                if (!cancelled && status === 'granted') setLocationAllowed(true);
            })
            .catch(() => {});
        return () => {
            cancelled = true;
        };
    }, [isFocused, appActive, locationAllowed]);
    const live = useLiveLocation(isFocused && appActive, locationAllowed);
    const liveFix = live.fix && isWithinParaguay(live.fix.latitude, live.fix.longitude) ? live.fix : null;
    // El botón de centrar va en ámbar mientras el mapa está centrado en vos.
    const [centeredOnMe, setCenteredOnMe] = useState(false);
    // El punto del resumen sale del GPS o, fuera de Paraguay / sin permiso, de «Mi zona».
    // true si el punto vino del GPS. Si no (todavía no hay punto o es «Mi zona»),
    // al volver al mapa se relee «Mi zona»: puede que recién la hayan guardado.
    const pointFromGpsRef = useRef(false);
    const [dataTick, setDataTick] = useState(0);
    const [placeLabel, setPlaceLabel] = useState<string | null>(null);
    const [topBarHeight, setTopBarHeight] = useState(0);
    const [summaryHeight, setSummaryHeight] = useState(0);

    // Distritos (docs/design/distritos.md): período elegido y capa de colores, los dos recordados.
    const [districtHours, setDistrictHours] = useState<DistrictHours>(DEFAULT_DISTRICT_HOURS);
    const [layerOn, setLayerOn] = useState(false);
    useEffect(() => {
        getDistrictLayer().then(setLayerOn).catch(() => {});
    }, []);
    // El período se puede cambiar en Estadísticas o Ranking: al volver al mapa se relee.
    useFocusEffect(useCallback(() => {
        getDistrictHours().then(h => setDistrictHours(prev => (prev === h ? prev : h))).catch(() => {});
    }, []));
    const changeDistrictHours = useCallback((h: DistrictHours) => {
        setDistrictHours(h);
        saveDistrictHours(h);
    }, []);
    // Lugares que seguís: una página más de la tarjeta de arriba por cada uno.
    const [trackedPlaces, setTrackedPlaces] = useState<TrackedPlace[]>([]);
    // Al volver al mapa la tarjeta de arriba vuelve a «Mi zona».
    const [summaryResetKey, setSummaryResetKey] = useState(0);
    useFocusEffect(useCallback(() => {
        setSummaryResetKey(k => k + 1);
        let alive = true;
        listTrackedPlaces()
            .then(list => { if (alive) setTrackedPlaces(list.filter(p => (p as TrackedPlace & PlaceSettings).enabled !== false)); })
            .catch(() => {});
        return () => { alive = false; };
    }, []));
    // Bordes (se bajan una vez por nivel) y % con luz del nivel y período a la vista.
    const [areaShapes, setAreaShapes] = useState<Record<DistrictLevel, AreaShape[]>>({ district: [], department: [] });
    const [areaPct, setAreaPct] = useState<{ key: string; pct: Map<number, number | null> }>({ key: '', pct: new Map() });

    const stopRestoreGuard = useCallback(() => {
        if (restoreTimerRef.current) clearTimeout(restoreTimerRef.current);
        restoreTimerRef.current = null;
        restoringRegionRef.current = false;
    }, []);

    const finishRestoreAfter = useCallback((delay: number) => {
        if (restoreTimerRef.current) clearTimeout(restoreTimerRef.current);
        restoreTimerRef.current = setTimeout(stopRestoreGuard, delay);
    }, [stopRestoreGuard]);

    const saveRegion = useCallback((region: Region) => {
        savedRegionRef.current = region;
        setSavedRegion(region);
    }, []);

    const fetchOutages = async () => {
        try {
            // Los cuatro pedidos van en paralelo: antes iban uno detrás del otro
            // y la primera carga esperaba la suma de los cuatro.
            const [outagesRes, reportsRes, hazardsRes, hayLuzRes] = await Promise.allSettled([
                apiClient.get<Outage[]>('/outages/'),
                apiClient.get<any[]>('/reports/'),
                fetchHazards(),
                fetchHayLuz(),
            ]);

            let fetchedOutages: Outage[] = [];
            if (outagesRes.status === 'fulfilled') {
                fetchedOutages = outagesRes.value.data || [];
            } else {
                console.warn('Error fetching official outages:', outagesRes.reason);
            }

            let mappedReports: Outage[] = [];
            if (reportsRes.status === 'fulfilled') {
                mappedReports = (reportsRes.value.data || [])
                    .map(r => ({
                        id: r.id + 1000000,
                        source: OutageSource.CROWDSOURCE,
                        status: OutageStatus.ACTIVE,
                        title: r.comment || t('map.userReportedOutage'),
                        barrio: r.barrio || r.city || r.street || t('map.reportedZone'),
                        created_at: r.created_at,
                        latitude: r.latitude,
                        longitude: r.longitude,
                        // Ссылка метки (/r/{code}): id здесь синтетический,
                        // и /o/{id} для него вел бы на 404.
                        share_url: r.share_url ?? null,
                        last_confirmed_at: r.last_confirmed_at ?? null,
                        expires_at: r.expires_at ?? null,
                    }));
            } else {
                console.warn('Error fetching user reports:', reportsRes.reason);
            }

            // La lista usa el mismo filtro: lo que está en el mapa está en la lista.
            const mapped = mapOutages([...fetchedOutages, ...mappedReports]);
            setOutages(mapped);
            // La tarjeta abierta toma la versión nueva: si un vecino confirmó el reporte,
            // «Último aviso» y «Se quita en…» tienen que reflejarlo. Si ya no está, queda
            // la que se veía (puede haber vencido mientras estaba abierta).
            setSelectedOutage(prev => (prev ? mapped.find(o => o.id === prev.id) ?? prev : null));

            if (hazardsRes.status === 'fulfilled') {
                const fetchedHazards = hazardsRes.value;
                setHazards(fetchedHazards);
                // Si la elegida ya no está (se cerró o la quitaron), se cierra la tarjeta.
                setSelectedHazard(prev => (prev ? fetchedHazards.find(h => h.id === prev.id) ?? null : null));
            } else {
                console.warn('Error fetching hazards:', hazardsRes.reason);
            }
            if (hayLuzRes.status === 'fulfilled') {
                const list = hayLuzRes.value;
                setHayLuz(list);
                setSelectedHayLuz(prev => (prev ? list.find(r => r.id === prev.id) ?? null : null));
            } else {
                console.warn('Error fetching hay luz:', hayLuzRes.reason);
            }
            setDataTick(t => t + 1);
        } catch (error) {
            console.error('General error fetching data for map:', error);
        } finally {
            setInitialLoading(false);
        }
    };

    // Куда смотреть, если телефон не в Парагвае (или геолокации нет):
    // на "Mi zona" из Ajustes, иначе на Асунсьон. Отключения бывают только
    // в Парагвае, и карта вокруг Мадрида выглядела бы просто пустой.
    const homeRegion = useCallback(async (): Promise<Region> => {
        const home = await getHomeZone();
        return home ? { latitude: home.latitude, longitude: home.longitude, latitudeDelta: 0.1, longitudeDelta: 0.1 } : ASUNCION;
    }, []);

    useEffect(() => {
        fetchOutages();
        (async () => {
            try {
                // Si en el onboarding dijo «Ahora no», acá no se pregunta: solo se usa
                // la ubicación si ya hay permiso.
                const { status } = (await isDeferred('location'))
                    ? await Location.getForegroundPermissionsAsync()
                    : await Location.requestForegroundPermissionsAsync();
                if (status === 'granted') setLocationAllowed(true);
                const pos = status === 'granted'
                    ? (await Location.getLastKnownPositionAsync()) ?? (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }))
                    : null;
                const gpsOk = !!pos && isWithinParaguay(pos.coords.latitude, pos.coords.longitude);
                // El punto de «Cerca tuyo» es del GPS aunque el mapa se haya abierto
                // enfocado en otro lado (push, enlace): solo la vista respeta ese foco.
                if (pos && gpsOk) {
                    pointFromGpsRef.current = true;
                    setUserPoint({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
                }
                // GPS отвечает асинхронно и может опоздать к фокусу из пуша.
                if (explicitFocusRef.current) {
                    if (!gpsOk) {
                        const home = await getHomeZone();
                        if (home) setUserPoint({ latitude: home.latitude, longitude: home.longitude });
                    }
                    return;
                }
                if (pos && gpsOk) {
                    saveRegion({
                        latitude: pos.coords.latitude,
                        longitude: pos.coords.longitude,
                        latitudeDelta: 0.1,
                        longitudeDelta: 0.1,
                    });
                    return;
                }
            } catch {}
            const home = await getHomeZone();
            if (home && !pointFromGpsRef.current) {
                pointFromGpsRef.current = false;
                setUserPoint({ latitude: home.latitude, longitude: home.longitude });
            }
            const region = await homeRegion();
            if (explicitFocusRef.current) return;
            saveRegion(region);
            // Карта могла уже смонтироваться на Асунсьоне, пока ждали GPS.
            if (mapReadyRef.current) mapRef.current?.animateToRegion(region, 0);
        })();
    }, [saveRegion, homeRegion]);

    useEffect(() => {
        const interval = setInterval(fetchOutages, 5 * 60 * 1000);
        const subscription = AppState.addEventListener('change', state => {
            if (state === 'active') fetchOutages();
        });
        return () => {
            clearInterval(interval);
            subscription.remove();
        };
    }, []);

    const selectedId = selectedOutage?.id ?? null;

    const visibleOutages = useMemo(
        () => (showResolved ? outages : outages.filter(o => o.status !== OutageStatus.RESOLVED)),
        [outages, showResolved],
    );

    // Marcadores que se pisan van juntos en una burbuja (docs/design/agrupar-marcadores.md).
    // Las zonas del temporal, tu punto y el marcador elegido nunca se agrupan.
    const { clusters, hidden: clustered } = useMemo(() => {
        const points: ClusterPoint[] = [];
        visibleOutages.forEach(o => {
            const kind: ClusterKind = o.source === OutageSource.CROWDSOURCE ? 'crowd'
                : o.status === OutageStatus.PLANNED ? 'planned'
                : o.status === OutageStatus.RESOLVED ? 'power' : 'active';
            points.push({ key: `o${o.id}`, latitude: o.latitude!, longitude: o.longitude!, kind });
        });
        hayLuz.forEach(r => points.push({ key: `l${r.id}`, latitude: r.latitude, longitude: r.longitude, kind: 'power' }));
        hazards.forEach(h => {
            if (isZone(h) || isPowerZone(h)) return;
            points.push({ key: `h${h.id}`, latitude: h.latitude, longitude: h.longitude, kind: h.kind === 'power' ? 'power' : 'hazard' });
        });
        const keep = new Set<string>();
        if (selectedOutage) keep.add(`o${selectedOutage.id}`);
        if (selectedHayLuz) keep.add(`l${selectedHayLuz.id}`);
        if (selectedHazard) keep.add(`h${selectedHazard.id}`);
        return clusterPoints(points, savedRegion, { width: windowWidth, height: windowHeight }, MARKER_SQUARE * 1.1, keep, camera);
    }, [visibleOutages, hayLuz, hazards, savedRegion, camera, windowWidth, windowHeight, selectedOutage, selectedHayLuz, selectedHazard]);
    const clusterSig = useMemo(() => clusters.map(c => c.key).join('|'), [clusters]);

    const openCluster = (c: MarkerCluster) => {
        const region = zoomRegion(c, savedRegionRef.current);
        saveRegion(region);
        mapRef.current?.animateToRegion(region, 500);
    };
    // «Cerca tuyo» sigue al punto en vivo, pero solo si el punto ya era del GPS
    // (o no había ninguno) y te moviste más de LIVE_POINT_MIN_MOVE_M.
    useEffect(() => {
        if (!liveFix || live.stale) return;
        if (userPoint && !pointFromGpsRef.current) return;
        if (userPoint && distanceMeters(userPoint.latitude, userPoint.longitude, liveFix.latitude, liveFix.longitude) <= LIVE_POINT_MIN_MOVE_M) return;
        pointFromGpsRef.current = true;
        setUserPoint({ latitude: liveFix.latitude, longitude: liveFix.longitude });
    }, [liveFix, live.stale, userPoint]);
    const [areaCounts, setAreaCounts] = useState<NearbyCounts | null>(null);
    // Cuando cambia el punto, los números del punto anterior ya no valen: el
    // resumen se oculta hasta que lleguen los del nuevo (si el pedido falla, no
    // queda mostrando datos de otra zona).
    useEffect(() => { setAreaCounts(null); }, [userPoint?.latitude, userPoint?.longitude]);
    useEffect(() => {
        if (!userPoint) return;
        let alive = true;
        fetchNearbyCounts(userPoint.latitude, userPoint.longitude)
            .then(c => { if (alive) setAreaCounts(c); })
            .catch(() => {});
        return () => { alive = false; };
    }, [userPoint?.latitude, userPoint?.longitude, dataTick]);
    const nearbyCounts = useMemo(
        () => (areaCounts && userPoint
            // Las zonas afectadas no son un punto: no cuentan en «Cerca tuyo».
            ? { ...areaCounts, averias: countHazardsNearby(userPoint.latitude, userPoint.longitude, hazards.filter(h => (h.kind ?? 'point') === 'point')) }
            : null),
        [areaCounts, hazards, userPoint],
    );

    // Tarjeta de arriba por distrito: página 0 = «Mi zona» (o donde estás), después
    // cada lugar que seguís. Si el punto cae fuera de los distritos, queda «Cerca tuyo».
    const districtPoints = useMemo<PlacePoint[]>(() => {
        if (!userPoint) return [];
        return [
            { key: 'me', label: t(pointFromGpsRef.current ? 'districts.here' : 'districts.home'), ...userPoint },
            ...trackedPlaces.map(p => ({
                key: `p${p.id}`,
                label: p.label.split(',')[0].trim() || p.label,
                latitude: p.latitude,
                longitude: p.longitude,
            })),
        ];
    }, [userPoint, trackedPlaces, t]);
    const { state: districtState, pages: districtPages } = useDistrictPages(districtPoints, districtHours, dataTick);
    const districtTag = useCallback(
        (id: number) => districtPages.find(p => p.district.id === id)?.labels.join(' · ') ?? null,
        [districtPages],
    );
    const openDistrict = useCallback((id: number) => {
        const tag = districtTag(id);
        router.push({ pathname: '/district/[id]', params: tag ? { id: String(id), tag } : { id: String(id) } });
    }, [districtTag, router]);

    // Capa de distritos: con el país entero a la vista van los departamentos.
    const layerLevel: DistrictLevel = levelForView(savedRegion);
    useEffect(() => {
        if (!layerOn || areaShapes[layerLevel].length > 0) return;
        let alive = true;
        fetchAreaGeo(layerLevel)
            .then(c => { if (alive) setAreaShapes(s => ({ ...s, [layerLevel]: toShapes(c.features) })); })
            .catch(() => {});
        return () => { alive = false; };
        // dataTick: si la primera carga falló (sin conexión), se reintenta con la recarga del mapa.
    }, [layerOn, layerLevel, areaShapes, dataTick]);
    const areaPctKey = `${layerLevel}:${districtHours}`;
    useEffect(() => {
        if (!layerOn) return;
        let alive = true;
        fetchAreaStats(layerLevel, districtHours)
            .then(items => { if (alive) setAreaPct({ key: areaPctKey, pct: new Map(items.map(i => [i.id, i.low_data ? null : i.pct_powered])) }); })
            .catch(() => {});
        return () => { alive = false; };
    }, [layerOn, layerLevel, districtHours, areaPctKey, dataTick]);
    // Los números de otro nivel no se pintan (los ids de distritos y departamentos se pisan).
    const layerPct = useMemo(() => (areaPct.key === areaPctKey ? areaPct.pct : new Map<number, number | null>()), [areaPct, areaPctKey]);
    const toggleLayer = () => {
        const next = !layerOn;
        setLayerOn(next);
        saveDistrictLayer(next);
        if (!next) {
            setSelectedDistrict(null);
            districtTapRef.current += 1;
        }
    };

    // Globo de la primera avería: solo si hay una a menos de NEARBY_RADIUS_M del
    // punto del resumen (GPS o «Mi zona»); una lejana no es «cerca tuyo».
    const tipCheckedRef = useRef(false);
    useEffect(() => {
        if (tipCheckedRef.current || !userPoint || hazards.length === 0) return;
        const near = hazards.find(h => (h.kind ?? 'point') === 'point' && distanceMeters(userPoint.latitude, userPoint.longitude, h.latitude, h.longitude) <= NEARBY_RADIUS_M);
        if (!near) return;
        tipCheckedRef.current = true;
        AsyncStorage.getItem(HAZARD_TIP_KEY).then(seen => { if (!seen) setHazardTip(near); }).catch(() => {});
    }, [hazards, userPoint]);
    // Si la avería del globo se cerró o la quitaron, el globo se va con ella.
    useEffect(() => {
        if (hazardTip && !hazards.some(h => h.id === hazardTip.id)) setHazardTip(null);
    }, [hazards, hazardTip]);

    // Al volver de Ajustes con otra «Mi zona», el resumen la sigue (las pestañas
    // no se desmontan, así que el efecto inicial no vuelve a correr).
    useFocusEffect(useCallback(() => {
        if (pointFromGpsRef.current) return;
        getHomeZone().then(home => {
            if (!home || pointFromGpsRef.current) return;
            setUserPoint(p => (p && p.latitude === home.latitude && p.longitude === home.longitude
                ? p : { latitude: home.latitude, longitude: home.longitude }));
        }).catch(() => {});
    }, []));

    // Etiqueta del resumen: barrio (o ciudad) del punto, del geocodificador.
    useEffect(() => {
        if (!userPoint) return;
        let alive = true;
        reverseGeocode(userPoint.latitude, userPoint.longitude)
            .then(place => {
                if (!alive) return;
                const parts = [place?.district, place?.city].filter((p): p is string => Boolean(p));
                setPlaceLabel(parts.length ? [...new Set(parts)].join(', ') : null);
            })
            .catch(() => { if (alive) setPlaceLabel(null); });
        return () => { alive = false; };
    }, [userPoint?.latitude, userPoint?.longitude]);

    // Si se ocultan los resueltos con uno abierto en la tarjeta, se cierra.
    useEffect(() => {
        if (!showResolved && selectedOutage?.status === OutageStatus.RESOLVED) setSelectedOutage(null);
    }, [showResolved, selectedOutage]);

    useEffect(() => {
        // После двух кадров SVG уже нарисован. Явно переснимаем битмап и закрываем
        // общее окно трекинга, чтобы постоянный трекинг не съедал тапы.
        if (!isFocused) return;
        setTracksChanges(true);

        let secondFrame = 0;
        let captureTimer: ReturnType<typeof setTimeout> | null = null;
        const firstFrame = requestAnimationFrame(() => {
            secondFrame = requestAnimationFrame(() => {
                markerRefs.current.forEach(marker => marker.redraw());
                captureTimer = setTimeout(() => {
                    markerRefs.current.forEach(marker => marker.redraw());
                    setTracksChanges(false);
                }, 250);
            });
        });

        return () => {
            cancelAnimationFrame(firstFrame);
            if (secondFrame) cancelAnimationFrame(secondFrame);
            if (captureTimer) clearTimeout(captureTimer);
        };
    }, [visibleOutages, hazards, hayLuz, clusterSig, isFocused, mapEpoch, selectedId, selectedHazard?.id]);

    // центрируем только когда карта реально смонтирована и готова, иначе анимация уходит в никуда
    const applyFocus = useCallback(() => {
        const target = pendingFocusRef.current;
        if (!target || !mapReadyRef.current) return;
        pendingFocusRef.current = null;
        setCenteredOnMe(false);
        const region = { ...target, latitudeDelta: 0.01, longitudeDelta: 0.01 };
        saveRegion(region);
        mapRef.current?.animateToRegion(region, 600);
        if (restoringRegionRef.current) finishRestoreAfter(700);
    }, [finishRestoreAfter, saveRegion]);

    useEffect(() => {
        if (!isFocused || !focusLat || !focusLon) return;
        const latitude = parseFloat(focusLat);
        const longitude = parseFloat(focusLon);
        if (Number.isNaN(latitude) || Number.isNaN(longitude)) return;
        pendingFocusRef.current = { latitude, longitude };
        explicitFocusRef.current = true;
        // Убираем обработанные параметры, чтобы те же координаты можно было открыть повторно
        router.setParams({ focusLat: undefined, focusLon: undefined });
        applyFocus();
    }, [focusLat, focusLon, isFocused, router, applyFocus]);

    useEffect(() => {
        // при расфокусе MapView размонтируется, значит готовность надо сбросить
        if (!isFocused) {
            mapReadyRef.current = false;
            restoringRegionRef.current = true;
            if (restoreTimerRef.current) clearTimeout(restoreTimerRef.current);
            restoreTimerRef.current = null;
        }
    }, [isFocused]);

    useEffect(() => () => {
        if (restoreTimerRef.current) clearTimeout(restoreTimerRef.current);
    }, []);


    // Arriba va la tarjeta del distrito; si el punto no cae en ninguno, «Cerca tuyo».
    const showDistrictSummary = districtState === 'ready' && districtPages.length > 0;
    const showNearbySummary = districtState === 'none' && !!nearbyCounts;
    // Debajo de la tarjeta de arriba (o de la barra, si todavía no hay).
    const zoneBannerTop = topBarHeight + 8 + ((showDistrictSummary || showNearbySummary) && summaryHeight ? summaryHeight + 8 : 0);

    // Franja de zonas: aleja el mapa hasta que se vean todas.
    const showAllZones = () => {
        if (allZones.length === 0) return;
        setCenteredOnMe(false);
        let minLat = 90, maxLat = -90, minLon = 180, maxLon = -180;
        for (const z of allZones) {
            const dLat = (z.radius_m ?? 4000) / 111320;
            const dLon = dLat / Math.cos((z.latitude * Math.PI) / 180);
            minLat = Math.min(minLat, z.latitude - dLat); maxLat = Math.max(maxLat, z.latitude + dLat);
            minLon = Math.min(minLon, z.longitude - dLon); maxLon = Math.max(maxLon, z.longitude + dLon);
        }
        const region = {
            latitude: (minLat + maxLat) / 2, longitude: (minLon + maxLon) / 2,
            latitudeDelta: (maxLat - minLat) * 1.4, longitudeDelta: (maxLon - minLon) * 1.4,
        };
        saveRegion(region);
        mapRef.current?.animateToRegion(region, 650);
    };

    const moveToMe = (latitude: number, longitude: number) => {
        pointFromGpsRef.current = true;
        setUserPoint({ latitude, longitude });
        const region = { latitude, longitude, latitudeDelta: 0.06, longitudeDelta: 0.06 };
        saveRegion(region);
        mapRef.current?.animateToRegion(region, 650);
        setCenteredOnMe(true);
    };

    const centerOnUser = async () => {
        clearDeferred('location');
        // Con el punto en vivo (y reciente) no se espera al GPS: se va a la última lectura.
        if (liveFix && !live.stale) {
            moveToMe(liveFix.latitude, liveFix.longitude);
            return;
        }
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return;
        setLocationAllowed(true);
        const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (!isWithinParaguay(pos.coords.latitude, pos.coords.longitude)) {
            const home = await homeRegion();
            const zone = await getHomeZone();
            if (zone) {
                pointFromGpsRef.current = false;
                setUserPoint({ latitude: zone.latitude, longitude: zone.longitude });
            }
            setCenteredOnMe(false);
            saveRegion(home);
            mapRef.current?.animateToRegion(home, 650);
            Alert.alert(t('map.outsideParaguayTitle'), t('map.outsideParaguayBody'));
            return;
        }
        moveToMe(pos.coords.latitude, pos.coords.longitude);
    };

    if (initialLoading) {
        return (
            <View style={sharedStyles.center}>
                <ActivityIndicator size="large" color={DS.amber} />
            </View>
        );
    }

    if (!isFocused) {
        // экран не в фокусе: не рендерим MapView и оверлеи, чтобы нативный SurfaceView
        // и его контролы не просвечивали поверх других табов на Android
        return <View style={styles.container} />;
    }

    return (
        <View style={styles.container}>
            <MapView
                ref={mapRef}
                style={styles.map}
                initialRegion={savedRegion}
                customMapStyle={darkMapStyle}
                // Sin la barra de Google Maps (cómo llegar / abrir en Maps) que Android
                // muestra al tocar un marcador y que quedaba pegada tras cerrar la tarjeta.
                toolbarEnabled={false}
                loadingEnabled
                loadingBackgroundColor={DS.bg}
                loadingIndicatorColor={DS.amber}
                onRegionChangeComplete={(region, details) => {
                    // Mount-события не должны затирать сохраненный viewport.
                    if (restoringRegionRef.current && !details.isGesture) return;
                    if (details.isGesture) {
                        stopRestoreGuard();
                        setCenteredOnMe(false);
                    }
                    saveRegion(region);
                    mapRef.current?.getCamera?.()
                        .then(c => setCamera(prev => {
                            const next = { heading: c?.heading ?? 0, pitch: c?.pitch ?? 0 };
                            return Math.abs(prev.heading - next.heading) < 1 && Math.abs(prev.pitch - next.pitch) < 1 ? prev : next;
                        }))
                        .catch(() => {});
                }}
                onMapReady={() => {
                    mapReadyRef.current = true;
                    setMapEpoch(epoch => epoch + 1);
                    if (pendingFocusRef.current) {
                        applyFocus();
                    } else {
                        mapRef.current?.animateToRegion(savedRegionRef.current, 0);
                        finishRestoreAfter(500);
                    }
                }}
                onPress={(e: MapPressEvent) => {
                    // на Android тап по маркеру тоже долетает как press карты отдельным нативным
                    // событием — stopPropagation в Marker его не гасит, поэтому фильтруем тут
                    if (e.nativeEvent.action === 'marker-press') return;
                    setSelectedOutage(null);
                    // Un toque dentro de una zona afectada abre su tarjeta («Tocá un
                    // círculo para ver más»); con varias superpuestas, la más chica.
                    const at = e.nativeEvent.coordinate;
                    setSelectedHayLuz(null);
                    const zone = at
                        ? allZones
                            .filter(z => distanceMeters(at.latitude, at.longitude, z.latitude, z.longitude) <= (z.radius_m ?? 4000))
                            .sort((a, b) => (a.radius_m ?? 4000) - (b.radius_m ?? 4000))[0]
                        : undefined;
                    setSelectedHazard(zone ?? null);
                    // Con la capa prendida, tocar fuera de una zona abre el distrito.
                    setSelectedDistrict(null);
                    const tap = ++districtTapRef.current;
                    if (!zone && layerOn && at) {
                        fetchDistrictAt(at.latitude, at.longitude)
                            .then(d => { if (districtTapRef.current === tap) setSelectedDistrict(d); })
                            .catch(() => {});
                    }
                }}
                zoomEnabled
                scrollEnabled
                pitchEnabled
                rotateEnabled
            >
                {visibleOutages.map(outage => {
                    if (clustered.has(`o${outage.id}`)) return null;
                    const meta = statusMeta(outage.status, outage.source);
                    const selected = selectedOutage?.id === outage.id;
                    // Avisos de vecinos: se apagan con la edad (docs/design/frescura.md).
                    const fresh: Freshness = outage.source === OutageSource.CROWDSOURCE
                        ? freshness(outage.last_confirmed_at, outage.created_at)
                        : 'fresh';
                    return (
                        <Marker
                            key={outage.id}
                            ref={marker => {
                                if (marker) markerRefs.current.set(outage.id, marker);
                                else markerRefs.current.delete(outage.id);
                            }}
                            coordinate={{ latitude: outage.latitude!, longitude: outage.longitude! }}
                            // якорь задаем явно: у кастомной View размер меняется, а дефолтный
                            // якорь на Android при этом уезжает с точки
                            anchor={{ x: 0.5, y: 0.5 }}
                            centerOffset={{ x: 0, y: 0 }}
                            // окно трекинга общее для всех маркеров: держать его по selected
                            // нельзя, иначе битмап после снятия выбора не пересъемется
                            tracksViewChanges={tracksChanges}
                            onPress={e => {
                                e.stopPropagation();
                                setSelectedHazard(null);
                                setSelectedHayLuz(null);
                                setSelectedOutage(outage);
                            }}
                        >
                            <View style={styles.markerWrap}>
                                {fresh === 'old' && !selected && <View style={[styles.oldRing, { borderColor: meta.color }]} />}
                                <View
                                    style={[
                                        styles.marker,
                                        { backgroundColor: meta.color },
                                        !selected && { opacity: FRESHNESS_OPACITY[fresh] },
                                        // масштабируем сам квадрат, а не обертку: размер обертки
                                        // (и снимаемого битмапа) не меняется никогда
                                        selected && { transform: [{ scale: MARKER_SELECTED_SCALE }] },
                                    ]}
                                >
                                    <AlertTriangle size={MARKER_ICON} color={DS.ink} strokeWidth={3} />
                                </View>
                            </View>
                        </Marker>
                    );
                })}
                {/* Capa de distritos (docs/design/distritos.md): debajo de todo lo demás. */}
                {layerOn && (
                    <DistrictLayer
                        shapes={areaShapes[layerLevel]}
                        pct={layerPct}
                        view={savedRegion}
                        selectedId={layerLevel === 'district' ? selectedDistrict?.id ?? null : null}
                    />
                )}
                {/* Zonas afectadas (docs/design/averia-fuente-externa.md): círculo
                    rojo casi transparente; el marcador de avería va al centro. */}
                {zones.map(zone => (
                    <Circle
                        key={`zone-${zone.id}`}
                        center={{ latitude: zone.latitude, longitude: zone.longitude }}
                        radius={zone.radius_m ?? 4000}
                        fillColor="rgba(239,68,68,0.10)"
                        strokeColor="rgba(239,68,68,0.45)"
                        strokeWidth={1.5}
                        lineDashPattern={[6, 5]}
                    />
                ))}
                {/* Zonas verdes: volvió la luz según medios (más transparentes que las rojas). */}
                {powerZones.map(zone => (
                    <Circle
                        key={`power-${zone.id}`}
                        center={{ latitude: zone.latitude, longitude: zone.longitude }}
                        radius={zone.radius_m ?? 1200}
                        fillColor="rgba(34,197,94,0.06)"
                        strokeColor="rgba(74,222,128,0.5)"
                        strokeWidth={1.5}
                        lineDashPattern={[6, 5]}
                    />
                ))}
                {/* Tu ubicación en vivo (docs/design/ubicacion-en-vivo.md): encima de
                    las zonas, debajo de los marcadores. */}
                {liveFix && <UserLocationMarker fix={liveFix} stale={live.stale} epoch={mapEpoch} />}
                {hayLuz.map(r => {
                    if (clustered.has(`l${r.id}`)) return null;
                    const hayFresh = freshness(r.last_confirmed_at, r.created_at);
                    const hayOn = selectedHayLuz?.id === r.id;
                    return (
                    <Marker
                        key={`hayluz-${r.id}`}
                        coordinate={{ latitude: r.latitude, longitude: r.longitude }}
                        anchor={{ x: 0.5, y: 0.5 }}
                        centerOffset={{ x: 0, y: 0 }}
                        tracksViewChanges={tracksChanges}
                        onPress={e => {
                            e.stopPropagation();
                            setSelectedOutage(null);
                            setSelectedHazard(null);
                            setSelectedHayLuz(r);
                        }}
                    >
                        <View style={styles.markerWrap}>
                            {hayFresh === 'old' && !hayOn && <View style={[styles.oldRing, { borderColor: POWER_COLOR }]} />}
                            <View style={hayOn ? { transform: [{ scale: MARKER_SELECTED_SCALE }] } : { opacity: FRESHNESS_OPACITY[hayFresh] }}>
                                <PowerMarkerIcon size={MARKER_SQUARE} iconSize={MARKER_ICON} selected={hayOn} />
                            </View>
                        </View>
                    </Marker>
                    );
                })}
                {hazards.map(hazard => {
                    if (clustered.has(`h${hazard.id}`)) return null;
                    const selected = selectedHazard?.id === hazard.id;
                    return (
                        <Marker
                            key={`hazard-${hazard.id}`}
                            ref={marker => {
                                if (marker) markerRefs.current.set(hazardKey(hazard.id), marker);
                                else markerRefs.current.delete(hazardKey(hazard.id));
                            }}
                            coordinate={{ latitude: hazard.latitude, longitude: hazard.longitude }}
                            anchor={{ x: 0.5, y: 0.5 }}
                            centerOffset={{ x: 0, y: 0 }}
                            tracksViewChanges={tracksChanges}
                            onPress={e => {
                                e.stopPropagation();
                                setSelectedOutage(null);
                                setSelectedHayLuz(null);
                                setSelectedHazard(hazard);
                            }}
                        >
                            <View style={styles.markerWrap}>
                                <View style={selected && { transform: [{ scale: MARKER_SELECTED_SCALE }] }}>
                                    {hazard.kind === 'power'
                                        ? <PowerMarkerIcon size={MARKER_SQUARE} iconSize={MARKER_ICON} selected={selected} />
                                        : <HazardMarkerIcon size={MARKER_SQUARE} iconSize={MARKER_ICON} selected={selected} />}
                                </View>
                            </View>
                        </Marker>
                    );
                })}
                {clusters.map(c => (
                    <Marker
                        key={c.key}
                        coordinate={{ latitude: c.latitude, longitude: c.longitude }}
                        anchor={{ x: 0.5, y: 0.5 }}
                        centerOffset={{ x: 0, y: 0 }}
                        tracksViewChanges={tracksChanges}
                        accessibilityLabel={t('cluster.a11y', { count: c.count })}
                        onPress={e => {
                            e.stopPropagation();
                            openCluster(c);
                        }}
                    >
                        <View style={styles.markerWrap}>
                            <ClusterBubble cluster={c} size={MARKER_BOX - 2} />
                        </View>
                    </Marker>
                ))}
            </MapView>

            <View style={[styles.topBar, { paddingTop: top + 4 }]} onLayout={e => setTopBarHeight(e.nativeEvent.layout.height)}>
                <View style={styles.brand}>
                    <Zap size={22} color={DS.amber} fill={DS.amber} />
                    <Text style={styles.brandText}>LuzAlerts</Text>
                </View>
                <IconButton onPress={() => router.push('/(tabs)/settings')}>
                    <Settings size={22} color={DS.textMuted} />
                </IconButton>
            </View>

            {showDistrictSummary && topBarHeight > 0 && (
                <DistrictSummary
                    pages={districtPages}
                    hours={districtHours}
                    onHoursChange={changeDistrictHours}
                    onOpen={openDistrict}
                    resetKey={summaryResetKey}
                    onLayout={e => setSummaryHeight(e.nativeEvent.layout.height)}
                    style={[styles.nearby, { top: topBarHeight + 8 }, sideSheet && styles.nearbyLandscape]}
                />
            )}

            {showNearbySummary && nearbyCounts && topBarHeight > 0 && (
                <NearbySummary
                    place={placeLabel}
                    counts={nearbyCounts}
                    onPress={() => router.push('/(tabs)/list')}
                    onLayout={e => setSummaryHeight(e.nativeEvent.layout.height)}
                    style={[styles.nearby, { top: topBarHeight + 8 }, sideSheet && styles.nearbyLandscape]}
                />
            )}

            {allZones.length > 0 && topBarHeight > 0 && (
                <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={showAllZones}
                    accessibilityRole="button"
                    style={[styles.nearby, styles.zoneBanner, { top: zoneBannerTop }, sideSheet && styles.nearbyLandscape]}
                >
                    <View style={styles.zoneBannerIcon}>
                        <HazardMarkerIcon size={20} iconSize={12} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.zoneBannerTitle} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                            {zones.length > 0 ? zoneBannerTitle(zones) : powerBannerTitle(powerZones)}
                        </Text>
                        <Text style={styles.zoneBannerText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                            {zones.length > 0 ? zoneBannerText(zones, powerZones) : t('storm.tapCircle')}
                        </Text>
                    </View>
                    <ChevronRight size={16} color="#FECACA" />
                </TouchableOpacity>
            )}

            {layerOn && <PctLegend hours={districtHours} level={layerLevel} style={{ bottom: tabBarHeight + 20 }} />}
            {!layerOn && (
                <View style={[styles.legend, { bottom: tabBarHeight + 20 }]}>
                    <View style={styles.legendItem}>
                        <LegendIcon color={DS.redLight} />
                        <Text style={styles.legendText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('status.active')}</Text>
                    </View>
                    <View style={styles.legendItem}>
                        <LegendIcon color={DS.amber} />
                        <Text style={styles.legendText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('status.planned')}</Text>
                    </View>
                    {/* «Resuelto» es además el filtro de los resueltos */}
                    <TouchableOpacity
                        activeOpacity={0.75}
                        onPress={() => setShowResolved(!showResolved)}
                        style={[styles.legendItem, styles.legendToggle, showResolved && styles.legendToggleOn]}
                        accessibilityRole="switch"
                        accessibilityState={{ checked: showResolved }}
                        accessibilityLabel={t('legend.showResolved')}
                        hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                        <LegendIcon color={DS.greenLight} off={!showResolved} />
                        <Text style={[styles.legendText, !showResolved && styles.legendTextOff]} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('status.resolved')}</Text>
                        {showResolved ? <Eye size={12} color={DS.greenLight} /> : <EyeOff size={12} color={DS.textMuted} />}
                    </TouchableOpacity>
                    <View style={styles.legendItem}>
                        <LegendIcon color={DS.violetLight} />
                        <Text style={styles.legendText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('status.neighbor')}</Text>
                    </View>
                    <View style={styles.legendItem}>
                        <LegendIcon color={HAZARD_COLOR} hazard />
                        <Text style={styles.legendText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('status.hazard')}</Text>
                    </View>
                    {zones.length > 0 && (
                        <View style={styles.legendItem}>
                            <View style={styles.legendZone} />
                            <Text style={styles.legendText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('status.affectedZone')}</Text>
                        </View>
                )}
                {powerZones.length > 0 && (
                    <View style={styles.legendItem}>
                        <View style={[styles.legendZone, styles.legendPowerZone]} />
                        <Text style={styles.legendText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('status.powerBack')}</Text>
                    </View>
                )}
                {/* El botón «Hay luz» está siempre, así que su marca también va siempre en la leyenda. */}
                <View style={styles.legendItem}>
                    <PowerMarkerIcon size={13} iconSize={8} />
                    <Text style={styles.legendText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('status.hayLuzNeighbor')}</Text>
                </View>
            </View>
            )}

            <View
                style={[
                    styles.fabs,
                    { bottom: tabBarHeight + 24 },
                    (selectedOutage || selectedHazard || selectedHayLuz || selectedDistrict) && !sideSheet && { bottom: sheetHeight + 16 },
                ]}
            >
                <IconButton
                    style={layerOn ? { ...styles.locateButton, ...styles.layerButtonOn } : styles.locateButton}
                    onPress={toggleLayer}
                    accessibilityLabel={t(layerOn ? 'districts.layerHide' : 'districts.layerShow')}
                    accessibilityState={{ selected: layerOn }}
                >
                    <Layers size={21} color={layerOn ? DS.amber : DS.text} />
                </IconButton>
                <IconButton style={styles.locateButton} onPress={centerOnUser}>
                    <LocateFixed size={21} color={centeredOnMe ? DS.amber : DS.text} />
                </IconButton>
                {/* «Hay luz» está siempre, no solo en modo temporal (docs/design/modo-temporal.md, sección 2). */}
                <TouchableOpacity
                    style={[styles.reportButton, styles.powerButton]}
                    onPress={() => setMarkOpen(true)}
                    activeOpacity={0.85}
                    accessibilityLabel={t('map.markPowerHere')}
                >
                    <Zap size={20} color={DS.ink} fill={DS.ink} />
                    <Text style={styles.reportButtonText}>{t('map.powerOn')}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                    style={styles.reportButton}
                    onPress={() => setChooserOpen(true)}
                    activeOpacity={0.85}
                >
                    <AlertTriangle size={20} color={DS.ink} strokeWidth={2.5} />
                    <Text style={styles.reportButtonText}>{t('map.noPower')}</Text>
                </TouchableOpacity>
            </View>

            {selectedHayLuz && !selectedHazard && (
                <Animated.View
                    style={[
                        styles.sheet,
                        { maxHeight: windowHeight * SHEET_MAX_HEIGHT_RATIO },
                        sideSheet && [
                            styles.sideSheet,
                            { width: Math.min(windowWidth * SIDE_SHEET_WIDTH_RATIO, SIDE_SHEET_MAX_WIDTH) },
                        ],
                        cardDrag.translateStyle,
                    ]}
                    onLayout={e => {
                        setSheetHeight(e.nativeEvent.layout.height);
                        cardDrag.onLayout(e);
                    }}
                >
                    <SheetGrabber panHandlers={cardDrag.panHandlers} onClose={closeCard} />
                    <ScrollView style={styles.sheetBody} contentContainerStyle={styles.hazardSheetBody} bounces={false}>
                        <HayLuzCard
                            key={selectedHayLuz.id}
                            report={selectedHayLuz}
                            onChange={updated => {
                                setSelectedHayLuz(prev => (prev?.id === updated.id ? updated : prev));
                                setHayLuz(list => list.map(r => (r.id === updated.id ? updated : r)));
                            }}
                            onClosed={id => {
                                setSelectedHayLuz(null);
                                if (selectedHayLuz.is_mine) setHayLuz(list => list.filter(r => r.id !== id));
                            }}
                        />
                    </ScrollView>
                </Animated.View>
            )}

            {selectedHazard && (
                <Animated.View
                    style={[
                        styles.sheet,
                        { maxHeight: windowHeight * SHEET_MAX_HEIGHT_RATIO },
                        sideSheet && [
                            styles.sideSheet,
                            { width: Math.min(windowWidth * SIDE_SHEET_WIDTH_RATIO, SIDE_SHEET_MAX_WIDTH) },
                        ],
                        cardDrag.translateStyle,
                    ]}
                    onLayout={e => {
                        setSheetHeight(e.nativeEvent.layout.height);
                        cardDrag.onLayout(e);
                    }}
                >
                    <SheetGrabber panHandlers={cardDrag.panHandlers} onClose={closeCard} />
                    <ScrollView style={styles.sheetBody} contentContainerStyle={styles.hazardSheetBody} bounces={false}>
                        <HazardCard
                            // Una tarjeta por avería: el «lo veo» que termina tarde no marca otra.
                            key={selectedHazard.id}
                            hazard={selectedHazard}
                            onChange={updated => {
                                // La respuesta puede llegar después de elegir otra cosa:
                                // solo se actualiza la tarjeta si sigue abierta esa avería.
                                setSelectedHazard(prev => (prev?.id === updated.id ? updated : prev));
                                setHazards(list => list.map(h => (h.id === updated.id ? updated : h)));
                            }}
                        />
                    </ScrollView>
                </Animated.View>
            )}

            {selectedDistrict && !selectedOutage && !selectedHazard && !selectedHayLuz && (
                <Animated.View
                    style={[
                        styles.sheet,
                        { maxHeight: windowHeight * SHEET_MAX_HEIGHT_RATIO },
                        sideSheet && [
                            styles.sideSheet,
                            { width: Math.min(windowWidth * SIDE_SHEET_WIDTH_RATIO, SIDE_SHEET_MAX_WIDTH) },
                        ],
                        cardDrag.translateStyle,
                    ]}
                    onLayout={e => {
                        setSheetHeight(e.nativeEvent.layout.height);
                        cardDrag.onLayout(e);
                    }}
                >
                    <SheetGrabber panHandlers={cardDrag.panHandlers} onClose={closeCard} />
                    <ScrollView style={styles.sheetBody} contentContainerStyle={styles.hazardSheetBody} bounces={false}>
                        <DistrictCard
                            key={selectedDistrict.id}
                            district={selectedDistrict}
                            tag={districtTag(selectedDistrict.id)}
                            hours={districtHours}
                            refreshTick={dataTick}
                            onHoursChange={changeDistrictHours}
                            onOpenStats={() => openDistrict(selectedDistrict.id)}
                            onOpenRanking={() => router.push({ pathname: '/district/ranking', params: { highlight: String(selectedDistrict.id) } })}
                        />
                    </ScrollView>
                </Animated.View>
            )}

            {/* Avisos guardados sin señal (docs/design/envio-sin-conexion.md). */}
            <OfflineQueue top={zoneBannerTop + (allZones.length > 0 ? 64 : 0)} onSent={fetchOutages} />

            {hazardTip && !newsOpen && !selectedHazard && !selectedOutage && !selectedDistrict && (
                <View style={[styles.tip, { top: zoneBannerTop + (allZones.length > 0 ? 64 : 0) }]}>
                    <Text style={styles.tipTitle}>{t('map.hazardNearTitle')}</Text>
                    <Text style={styles.tipText}>{t('map.hazardNearBody')}</Text>
                    <View style={styles.tipActions}>
                        <Text style={styles.tipLink} onPress={() => {
                            const h = hazardTip;
                            setHazardTip(null);
                            AsyncStorage.setItem(HAZARD_TIP_KEY, '1').catch(() => {});
                            setSelectedHazard(h);
                            mapRef.current?.animateToRegion({ latitude: h.latitude, longitude: h.longitude, latitudeDelta: 0.02, longitudeDelta: 0.02 }, 500);
                        }}>{t('common.view')}</Text>
                        <Text style={styles.tipLink} onPress={() => { setHazardTip(null); AsyncStorage.setItem(HAZARD_TIP_KEY, '1').catch(() => {}); }}>{t('common.gotIt')}</Text>
                    </View>
                </View>
            )}

            {/* «Modo temporal» va antes que las novedades. */}
            <WhatsNewSheet visible={newsOpen && !stormOpen && !markOpen} onClose={() => { setNewsOpen(false); markNewsSeen(); }} />
            <TemporalSheet
                visible={stormOpen}
                onMark={() => {
                    const key = stormKey(hazards);
                    if (key) markStormSeen(key);
                    setStormOpen(false);
                    setMarkOpen(true);
                }}
                onClose={() => {
                    const key = stormKey(hazards);
                    if (key) markStormSeen(key);
                    setStormOpen(false);
                }}
            />
            <HayLuzMarkSheet
                visible={markOpen}
                onClose={() => setMarkOpen(false)}
                onMarked={r => {
                    setHayLuz(list => [r, ...list.filter(x => x.id !== r.id)]);
                    setSelectedOutage(null);
                    setSelectedHazard(null);
                    setSelectedHayLuz(r);
                }}
            />

            <ReportChooser
                visible={chooserOpen}
                onClose={() => setChooserOpen(false)}
                onOutage={() => router.push('/(tabs)/reports')}
                onHazard={() => router.push('/averia/nueva')}
            />

            {selectedOutage && (
                <Animated.View
                    style={[
                        styles.sheet,
                        { maxHeight: windowHeight * SHEET_MAX_HEIGHT_RATIO },
                        sideSheet && [
                            styles.sideSheet,
                            { width: Math.min(windowWidth * SIDE_SHEET_WIDTH_RATIO, SIDE_SHEET_MAX_WIDTH) },
                        ],
                        cardDrag.translateStyle,
                    ]}
                    onLayout={e => {
                        setSheetHeight(e.nativeEvent.layout.height);
                        cardDrag.onLayout(e);
                    }}
                >
                    <SheetGrabber panHandlers={cardDrag.panHandlers} onClose={closeCard} />
                    <ScrollView style={styles.sheetBody} bounces={false}>
                        <OutageCard
                            outage={selectedOutage}
                            compact
                            showFreshness
                            onPress={selectedOutage.source === OutageSource.CROWDSOURCE
                                ? () => router.push(`/report/${selectedOutage.id - 1000000}`)
                                : () => router.push(`/outage/${selectedOutage.id}`)}
                        />
                    </ScrollView>
                    <View style={styles.sheetActions}>
                        <TouchableOpacity
                            style={styles.sheetAction}
                            activeOpacity={0.8}
                            onPress={selectedOutage.source === OutageSource.CROWDSOURCE
                                ? () => router.push(`/report/${selectedOutage.id - 1000000}`)
                                : () => router.push(`/outage/${selectedOutage.id}`)}
                        >
                            <Text style={styles.sheetActionText}>{t('common.viewDetails')}</Text>
                        </TouchableOpacity>
                        <WhatsAppButton compact label={t('common.share')} onPress={() => shareOutage(selectedOutage)} />
                    </View>
                </Animated.View>
            )}
        </View>
    );
}

// Solo zonas verdes (las rojas ya se quitaron): «Temporal: volvió la luz en 3 barrios».
function powerPlaces(zones: Hazard[]): string {
    const n = zones.length;
    const barrios = zones.every(z => !!z.barrio);
    return barrios ? t('storm.placeBarrio', { count: n }) : t('storm.placeZone', { count: n });
}
function powerBannerTitle(zones: Hazard[]): string {
    return t('storm.powerBackIn', { places: powerPlaces(zones) });
}

// «Temporal», «Tormenta»…: la palabra sale del título de la nota.
function stormEvent(zones: Hazard[]): string {
    const text = zones.map(z => z.comment ?? '').join(' ').toLowerCase();
    return /tormenta/.test(text) ? t('storm.event.storm') : /vendaval/.test(text) ? t('storm.event.windstorm') : /temporal/.test(text) ? t('storm.event.temporal') : t('map.attention');
}

// «Temporal · desde hace 31 h»: cuenta desde la nota más vieja que sigue en
// el mapa. Sin fecha, queda el título de antes («Temporal: problemas en 2 zonas»).
function zoneBannerTitle(zones: Hazard[], now: number = Date.now()): string {
    const event = stormEvent(zones);
    const since = stormStartedAt(zones);
    if (since != null) {
        return t('storm.since', { event, time: formatDuration(Math.max(1, (now - since) / 60000)) });
    }
    return t('storm.problemsIn', { event, places: t('storm.placeZone', { count: zones.length }) });
}

/** Fecha (ms) de la nota más vieja de las zonas, o null si ninguna trae fecha. */
function stormStartedAt(zones: Hazard[]): number | null {
    let first: number | null = null;
    for (const z of zones) {
        const ms = z.published_at ? Date.parse(z.published_at) : NaN;
        if (!Number.isNaN(ms) && (first == null || ms < first)) first = ms;
    }
    return first;
}

// «Quedan 2 zonas con problemas. Ya volvió la luz en 5 barrios, según medios.»
function zoneBannerText(zones: Hazard[], powerZones: Hazard[]): string {
    const left = t('storm.zonesLeft', { places: t('storm.placeZone', { count: zones.length }) });
    return powerZones.length > 0
        ? `${left} ${t('storm.powerBackMedia', { places: powerPlaces(powerZones) })}`
        : `${left} ${t('storm.tapCircle')}`;
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: DS.bg,
    },
    map: {
        ...StyleSheet.absoluteFillObject,
    },
    topBar: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        paddingBottom: 10,
        paddingHorizontal: 8,
        backgroundColor: DS.bg,
        flexDirection: 'row',
        alignItems: 'center',
    },
    brand: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 8,
    },
    brandText: {
        color: DS.text,
        fontSize: 20,
        fontWeight: '800',
    },
    markerWrap: {
        // ровно 100 физических пикселей — столько и рисует нативная сторона, поэтому
        // ничего не обрезается, а якорь 0.5/0.5 попадает точно в центр квадрата
        width: MARKER_BOX,
        height: MARKER_BOX,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // Aviso de vecinos de más de 6 h: borde punteado alrededor (docs/design/frescura.md).
    oldRing: {
        position: 'absolute',
        width: Math.min(MARKER_BOX - 1, MARKER_SQUARE + 6),
        height: Math.min(MARKER_BOX - 1, MARKER_SQUARE + 6),
        borderRadius: Math.round(MARKER_SQUARE * 0.32),
        borderWidth: 1.5,
        borderStyle: 'dashed',
        opacity: 0.85,
    },
    marker: {
        width: MARKER_SQUARE,
        height: MARKER_SQUARE,
        borderRadius: Math.round(MARKER_SQUARE * 0.27),
        alignItems: 'center',
        justifyContent: 'center',
        // elevation убрана: тень рисуется за границами вьюхи и обрезалась бы битмапом,
        // контраст на темной карте дает темная рамка
        borderWidth: 1.5,
        borderColor: DS.ink,
    },
    legend: {
        position: 'absolute',
        left: 12,
        // bottom считается от высоты таб-бара (см. inline-стиль в рендере)
        backgroundColor: 'rgba(13,22,38,0.85)',
        borderRadius: 10,
        paddingHorizontal: 10,
        paddingVertical: 8,
        gap: 5,
    },
    legendItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    legendText: {
        color: DS.textMid,
        fontSize: 11,
        fontWeight: '600',
    },
    legendToggle: {
        marginHorizontal: -6,
        paddingHorizontal: 6,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: '#475569',
    },
    legendToggleOn: {
        borderColor: 'rgba(74,222,128,0.45)',
    },
    tip: {
        position: 'absolute',
        left: 24,
        right: 24,
        backgroundColor: DS.text,
        borderRadius: 12,
        padding: 14,
        shadowColor: '#000',
        shadowOpacity: 0.4,
        shadowRadius: 16,
        elevation: 8,
    },
    tipTitle: { color: DS.ink, fontSize: 14, fontWeight: '800', marginBottom: 4 },
    tipText: { color: '#334155', fontSize: 13, lineHeight: 18 },
    tipActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 20, marginTop: 8 },
    tipLink: { color: '#B45309', fontSize: 13, fontWeight: '800' },
    hazardSheetBody: {
        paddingHorizontal: 16,
        paddingBottom: 16,
    },
    legendIcon: {
        width: 13,
        height: 13,
        borderRadius: 3,
        alignItems: 'center',
        justifyContent: 'center',
    },
    legendZone: {
        width: 13,
        height: 13,
        borderRadius: 7,
        borderWidth: 1.2,
        borderStyle: 'dashed',
        borderColor: '#F87171',
        backgroundColor: 'rgba(239,68,68,0.18)',
    },
    legendPowerZone: { borderColor: POWER_COLOR, backgroundColor: 'rgba(34,197,94,0.12)' },
    powerButton: { backgroundColor: POWER_COLOR, shadowColor: POWER_COLOR },
    zoneBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        backgroundColor: 'rgba(127,29,29,0.92)',
        borderWidth: 1,
        borderColor: 'rgba(248,113,113,0.45)',
        borderRadius: 12,
        paddingVertical: 9,
        paddingHorizontal: 12,
    },
    zoneBannerIcon: { width: 22, alignItems: 'center' },
    zoneBannerTitle: { color: DS.text, fontSize: 13, fontWeight: '800' },
    zoneBannerText: { color: '#FECACA', fontSize: 12 },
    legendIconOff: {
        opacity: 0.4,
    },
    legendTextOff: {
        color: DS.textMuted,
    },
    nearby: {
        position: 'absolute',
        left: 12,
        right: 12,
    },
    nearbyLandscape: {
        right: undefined,
        width: 360,
    },
    fabs: {
        position: 'absolute',
        right: 16,
        // bottom считается от высоты таб-бара либо от высоты шторки (см. inline-стиль в рендере)
        alignItems: 'flex-end',
        gap: 10,
    },
    locateButton: {
        backgroundColor: DS.surface,
        elevation: 5,
    },
    layerButtonOn: {
        borderWidth: 1,
        borderColor: 'rgba(251,191,36,0.55)',
    },
    reportButton: {
        minHeight: 56,
        borderRadius: 28,
        paddingHorizontal: 20,
        paddingVertical: 8,
        backgroundColor: DS.amber,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        elevation: 7,
    },
    reportButtonText: {
        color: DS.ink,
        fontSize: 16,
        fontWeight: '800',
    },
    sheet: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: DS.surface,
        borderTopLeftRadius: 16,
        borderTopRightRadius: 16,
        paddingHorizontal: 16,
        // Arriba va la barra de 28 px de SheetGrabber (manija y X).
        paddingTop: 0,
        // La pantalla ya termina arriba de las pestañas: acá no hace falta sumar su altura.
        paddingBottom: 16,
        gap: 10,
    },
    sideSheet: {
        right: 'auto',
        borderTopLeftRadius: 0,
    },
    sheetBody: {
        flexGrow: 0,
    },
    sheetActions: {
        flexDirection: 'row',
        flexShrink: 0,
        gap: 8,
    },
    sheetAction: {
        flex: 1,
        minHeight: 44,
        paddingHorizontal: 12,
        paddingVertical: 8,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: '#475569',
        borderRadius: 8,
    },
    sheetActionText: {
        color: DS.text,
        fontSize: 14,
        fontWeight: '500',
    },
});
