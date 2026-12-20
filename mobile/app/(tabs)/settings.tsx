import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Alert,
    KeyboardAvoidingView,
    LayoutChangeEvent,
    Linking,
    PanResponder,
    Platform,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { BarChart3, Bell, ChevronRight, Download, Hash, Info, Map as MapIcon, MapPin, Megaphone, MessageCircle, Phone, Send, Shield, ShieldCheck, Trash2, Zap } from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import apiClient from '../../src/api/client';
import { getOrCreateDeviceId, resetDeviceId } from '../../src/utils/device';
import { getHomeZone, HOME_ZONE_KEY } from '../../src/utils/homeZone';
import { HomeZoneEditor } from '../../src/places/HomeZoneEditor';
import { listTrackedPlaces, MAX_TRACKED_PLACES } from '../../src/places/places';
import { contentColumn, DS, ScreenHeader, sharedStyles } from '../../src/components/DesignSystem';
import { checkForUpdate } from '../../src/update/checkForUpdate';
import { getInstalledVersionName, UpdateManifest } from '../../src/update/manifest';
import { UpdateSheet } from '../../src/update/UpdateSheet';
import { SELF_UPDATE_ENABLED } from '../../src/update/distribution';
import { WebPushRow } from '../../src/push/WebPushRow';
import { NativePushRow } from '../../src/push/NativePushRow';
import { disableWebPush } from '../../src/push/webPush';
import { getNis, NIS_KEY, setNis } from '../../src/ande/nis';
import { forgetCorroborationPoints } from '../../src/ande/corroborationPoint';
import { NisField } from '../../src/ande/NisField';
import { LanguagePicker } from '../../src/i18n/LanguagePicker';
import { fetchCounts, forgetSession, getModToken, isUnauthorized } from '../../src/moderation/api';
import { useTranslation } from '../../src/i18n';
import { clearQueue } from '../../src/offline/queue';
import { forgetMyMessages, refreshMyMessages, useMyMessages } from '../../src/feedback/api';

// Entrada oculta a la moderación (docs/design/moderacion.md): 7 toques
// seguidos en la versión, sin pista. La seguridad la pone el servidor.
const MOD_TAPS = 7;
const MOD_TAP_WINDOW_MS = 3000;

// Версия сборки, а не строковый литерал: с самообновлением вне стора
// расхождение экрана и реального APK путает при поддержке.
// В PWA нативной версии нет: веб-сборка всегда последняя с сервера.
const appVersion = Platform.OS === 'web' ? 'web' : getInstalledVersionName();

// Шаги радиуса уведомлений; бэкенд принимает 1–20 км (notify_radius_m).
const RADIUS_STEPS_KM = [1, 3, 5, 10, 20];

interface NotifyPrefs {
    notify_outages: boolean;
    notify_resolved: boolean;
    notify_radius_m: number;
}

const DEFAULT_PREFS: NotifyPrefs = { notify_outages: true, notify_resolved: true, notify_radius_m: 5000 };

// Локальная копия настроек и подписи зоны: экран рисуется сразу, без
// ожидания сети, а без связи показывает последнее сохраненное.
const PREFS_KEY = '@luzalerts_notify_prefs';
// Подпись зоны из 1.2.4 до появления HOME_ZONE_KEY: читаем как запасную.
const LEGACY_ZONE_LABEL_KEY = '@luzalerts_zone_label';

// Что стирает "Eliminar mis datos" на устройстве, помимо id.
// Онбординг и проверку обновлений не трогаем — это не данные человека.
const LOCAL_DATA_KEYS = [PREFS_KEY, HOME_ZONE_KEY, LEGACY_ZONE_LABEL_KEY, '@luzalerts_my_reports', '@luzalerts_corroborated_reports', NIS_KEY];

export default function SettingsScreen() {
    const { t } = useTranslation();
    const [prefs, setPrefs] = useState<NotifyPrefs>(DEFAULT_PREFS);
    const [zoneLabel, setZoneLabel] = useState<string | null>(null);
    const [editingZone, setEditingZone] = useState(false);
    // Смена ключа перечитывает список мест (после "Eliminar mis datos").
    // Сколько мест отслеживается — для счетчика N/2 у строки "Mis zonas".
    const [placesCount, setPlacesCount] = useState<number | null>(null);
    const router = useRouter();
    const [deletingData, setDeletingData] = useState(false);
    const [deviceId, setDeviceId] = useState('');
    // Moderación: números de la fila de Ajustes (solo con sesión abierta).
    const [modCounts, setModCounts] = useState<{ pending: number; flagged: number; messages: number } | null>(null);
    // Mis mensajes (respuestas.md): la fila aparece después del primer mensaje.
    const myMessages = useMyMessages();
    useFocusEffect(useCallback(() => { refreshMyMessages(); }, []));
    const modTaps = useRef<number[]>([]);
    const onVersionTap = () => {
        const now = Date.now();
        modTaps.current = [...modTaps.current.filter(stamp => now - stamp < MOD_TAP_WINDOW_MS), now];
        if (modTaps.current.length >= MOD_TAPS) {
            modTaps.current = [];
            router.push('/moderacion');
        }
    };
    useFocusEffect(useCallback(() => {
        let alive = true;
        getModToken().then(async token => {
            if (!token) { if (alive) setModCounts(null); return; }
            try {
                const c = await fetchCounts();
                if (alive) setModCounts({ pending: c.pending, flagged: c.flagged, messages: c.messages ?? 0 });
            } catch (e) {
                if (isUnauthorized(e)) { await forgetSession(); if (alive) setModCounts(null); }
            }
        });
        return () => { alive = false; };
    }, []));
    const [checkingUpdate, setCheckingUpdate] = useState(false);
    const [update, setUpdate] = useState<UpdateManifest | null>(null);
    // Пока тянут ползунок радиуса, вертикальный скролл отключаем:
    // иначе на Android ScrollView перехватывает жест.
    const [draggingRadius, setDraggingRadius] = useState(false);
    const [nis, setNisValue] = useState<string | null>(null);
    const [editingNis, setEditingNis] = useState(false);
    const [nisDraft, setNisDraft] = useState('');

    useFocusEffect(useCallback(() => {
        getNis().then(setNisValue);
    }, []));

    const saveNis = async () => {
        await setNis(nisDraft).catch(() => {});
        setNisValue(await getNis());
        setEditingNis(false);
    };

    const loadPrefs = useCallback(async () => {
        try {
            const cached = await AsyncStorage.getItem(PREFS_KEY);
            if (cached) setPrefs({ ...DEFAULT_PREFS, ...JSON.parse(cached) });
            const home = await getHomeZone();
            setZoneLabel(home
                ? home.label ?? (home.manual ? t('settings.chosenZone') : t('common.yourCurrentLocation'))
                : await AsyncStorage.getItem(LEGACY_ZONE_LABEL_KEY));
        } catch {}
        try {
            const id = await getOrCreateDeviceId();
            const res = await apiClient.get<NotifyPrefs>(`/users/${id}`);
            const next = {
                notify_outages: res.data.notify_outages ?? true,
                notify_resolved: res.data.notify_resolved ?? true,
                notify_radius_m: res.data.notify_radius_m ?? 5000,
            };
            setPrefs(next);
            AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => {});
        } catch {
            // 404: устройство еще не зарегистрировано — остаются дефолты.
        }
    }, []);

    useFocusEffect(useCallback(() => {
        listTrackedPlaces().then(list => setPlacesCount(list.length)).catch(() => {});
    }, []));

    useEffect(() => {
        loadPrefs();
        getOrCreateDeviceId().then(id => setDeviceId(id.slice(0, 8).toUpperCase())).catch(() => {});
    }, []);

    // Оптимистично: переключатель реагирует сразу, при ошибке откатываем.
    const updatePrefs = async (patch: Partial<NotifyPrefs>) => {
        const previous = prefs;
        const next = { ...prefs, ...patch };
        setPrefs(next);
        try {
            const id = await getOrCreateDeviceId();
            await apiClient.post('/users/', { device_id: id, ...patch });
            AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next)).catch(() => {});
        } catch {
            setPrefs(previous);
            Alert.alert(t('common.offline'), t('settings.saveFailed'));
        }
    };

    const eraseMyData = async () => {
        setDeletingData(true);
        try {
            // Сначала web push: иначе при следующем запуске PWA сама дошлет
            // браузерную подписку и устройство снова появится на сервере.
            if (Platform.OS === 'web') await disableWebPush().catch(() => {});
            const id = await getOrCreateDeviceId();
            await apiClient.delete(`/users/${id}/data`);
            await forgetCorroborationPoints();
            await AsyncStorage.multiRemove(LOCAL_DATA_KEYS).catch(() => {});
            // Lo guardado sin señal también (docs/design/envio-sin-conexion.md).
            await clearQueue().catch(() => {});
            forgetMyMessages();
            await resetDeviceId();
            setPlacesCount(0);
            setPrefs(DEFAULT_PREFS);
            setZoneLabel(null);
            setEditingZone(false);
            setNisValue(null);
            setEditingNis(false);
            const newId = await getOrCreateDeviceId();
            setDeviceId(newId.slice(0, 8).toUpperCase());
            Alert.alert(t('settings.dataDeletedTitle'), t('settings.dataDeletedBody'));
        } catch {
            Alert.alert(t('common.error'), t('settings.deleteFailed'));
        } finally {
            setDeletingData(false);
        }
    };

    const confirmEraseMyData = () => {
        if (deletingData) return;
        Alert.alert(
            t('settings.deleteConfirmTitle'),
            t('settings.deleteConfirmBody'),
            [
                { text: t('common.cancel'), style: 'cancel' },
                { text: t('settings.delete'), style: 'destructive', onPress: eraseMyData },
            ],
        );
    };

    const radiusKm = prefs.notify_radius_m / 1000;

    // Ручная проверка: игнорирует и суточный интервал, и ранее нажатое
    // "Después" — человек пришел за обновлением осознанно.
    const handleCheckUpdate = async () => {
        if (checkingUpdate) return;
        setCheckingUpdate(true);
        try {
            const result = await checkForUpdate({ force: true });
            if (result) {
                setUpdate(result.manifest);
            } else {
                Alert.alert(t('settings.upToDateTitle'), t('settings.upToDateBody'));
            }
        } catch {
            Alert.alert(t('common.offline'), t('settings.updateCheckFailed'));
        } finally {
            setCheckingUpdate(false);
        }
    };

    return (
        <KeyboardAvoidingView style={sharedStyles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScreenHeader title={t('settings.title')} narrow />
            <ScrollView contentContainerStyle={[styles.content, contentColumn]} keyboardShouldPersistTaps="handled" scrollEnabled={!draggingRadius}>
                {/* Первым блоком: "где я получаю avisos" — главное, что человек
                    настраивает, особенно если следит за домом родных. */}
                {modCounts && (
                    <SettingSection title="Moderación">
                        <SettingRow
                            icon={<ShieldCheck size={20} color={DS.amber} />}
                            label="Moderación"
                            sub={`${modCounts.pending} ${modCounts.pending === 1 ? 'pendiente' : 'pendientes'} · ${modCounts.flagged} ${modCounts.flagged === 1 ? 'denuncia' : 'denuncias'} · ${modCounts.messages} ${modCounts.messages === 1 ? 'mensaje' : 'mensajes'}`}
                            right={
                                <View style={styles.modRight}>
                                    {modCounts.pending + modCounts.flagged + modCounts.messages > 0 && <Text style={styles.modBadge}>{modCounts.pending + modCounts.flagged + modCounts.messages}</Text>}
                                    <ChevronRight size={16} color={DS.textMuted} />
                                </View>
                            }
                            onPress={() => router.push('/moderacion')}
                        />
                    </SettingSection>
                )}

                <SettingSection title={t('settings.myPlaces')}>
                    <SettingRow
                        icon={<MapPin size={20} color={DS.amber} />}
                        label={t('settings.myZone')}
                        sub={zoneLabel ?? t('settings.myZoneSub')}
                        right={<Text style={styles.link}>{editingZone ? t('settings.close') : t('common.change')}</Text>}
                        onPress={() => setEditingZone(v => !v)}
                    />
                    {editingZone && (
                        <View style={styles.zonePanel}>
                            <HomeZoneEditor onSaved={place => { setZoneLabel(place.label); setEditingZone(false); }} />
                        </View>
                    )}
                    <SettingRow
                        icon={<MapIcon size={20} color={DS.textMuted} />}
                        label={t('settings.myZones')}
                        sub={t('settings.myZonesSub')}
                        right={
                            <View style={styles.zonesRight}>
                                {placesCount != null && (
                                    <Text style={styles.zonesCount}>{placesCount}/{MAX_TRACKED_PLACES}</Text>
                                )}
                                <ChevronRight size={16} color={DS.textMuted} />
                            </View>
                        }
                        onPress={() => router.push('/zones')}
                    />
                    <SettingRow
                        icon={<Hash size={20} color={DS.textMuted} />}
                        label={t('settings.nis')}
                        sub={nis ?? t('settings.nisSub')}
                        right={<Text style={styles.link}>{editingNis ? t('settings.close') : nis ? t('common.change') : t('settings.add')}</Text>}
                        onPress={() => {
                            setNisDraft(nis ?? '');
                            setEditingNis(v => !v);
                        }}
                    />
                    {editingNis && (
                        <View style={styles.zonePanel}>
                            <NisField
                                value={nisDraft}
                                onChange={setNisDraft}
                                onSave={saveNis}
                                allowEmptySave={!!nis}
                                autoFocus
                            />
                        </View>
                    )}
                </SettingSection>

                <SettingSection title={t('settings.notifications')}>
                    {/* PWA (iOS): включение Web Push только по тапу — iOS не
                        дает спросить разрешение без жеста пользователя. */}
                    {Platform.OS === 'web' ? <WebPushRow /> : <NativePushRow />}
                    <SettingRow
                        icon={<Bell size={20} color={DS.amber} />}
                        label={t('settings.outageAlerts')}
                        sub={t('settings.outageAlertsSub', { km: radiusKm })}
                        right={<Switch value={prefs.notify_outages} onValueChange={v => updatePrefs({ notify_outages: v })} trackColor={{ true: DS.amber, false: DS.surfaceVar }} thumbColor={prefs.notify_outages ? DS.ink : DS.textMuted} />}
                    />
                    <SettingRow
                        icon={<Zap size={20} color={DS.greenLight} />}
                        label={t('settings.restoredAlerts')}
                        sub={t('settings.restoredAlertsSub')}
                        right={<Switch value={prefs.notify_resolved} onValueChange={v => updatePrefs({ notify_resolved: v })} trackColor={{ true: DS.amber, false: DS.surfaceVar }} thumbColor={prefs.notify_resolved ? DS.ink : DS.textMuted} />}
                    />
                    <RadiusSlider
                        valueKm={radiusKm}
                        onChange={km => updatePrefs({ notify_radius_m: km * 1000 })}
                        onDragStateChange={setDraggingRadius}
                    />
                </SettingSection>

                {/* Самообновление = сайдлоад APK, в PWA смысла не имеет:
                    веб-версия обновляется сама при следующем открытии. */}
                <SettingSection title={t('settings.app')}>
                    {/* Idioma va primero y también en la PWA (docs/design/idioma.md). */}
                    <LanguagePicker />
                    {Platform.OS !== 'web' && (
                        /* La build de Google Play se actualiza desde la tienda:
                            solo mostramos la versión, sin buscar el APK. */
                        SELF_UPDATE_ENABLED ? (
                            <SettingRow
                                icon={<Download size={20} color={DS.textMuted} />}
                                label={t('settings.checkUpdates')}
                                sub={t('settings.versionValue', { v: appVersion })}
                                right={checkingUpdate
                                    ? <ActivityIndicator size="small" color={DS.amber} />
                                    : <ChevronRight size={16} color={DS.textMuted} />}
                                onPress={handleCheckUpdate}
                            />
                        ) : (
                            <SettingRow
                                icon={<Info size={20} color={DS.textMuted} />}
                                label={t('settings.version')}
                                sub={appVersion}
                            />
                        )
                    )}
                </SettingSection>

                <SettingSection title={t('settings.privacy')}>
                    <SettingRow icon={<Info size={20} color={DS.textMuted} />} label={t('settings.anonId')} sub={deviceId ? `#${deviceId}` : t('settings.loading')} />
                    <SettingRow
                        icon={<Trash2 size={20} color={DS.redLight} />}
                        label={t('settings.deleteData')}
                        danger
                        right={deletingData ? <ActivityIndicator size="small" color={DS.redLight} /> : <ChevronRight size={16} color={DS.textMuted} />}
                        onPress={confirmEraseMyData}
                    />
                    <SettingRow icon={<Shield size={20} color={DS.textMuted} />} label={t('settings.privacyPolicy')} right={<ChevronRight size={16} color={DS.textMuted} />} onPress={() => Linking.openURL('https://luzalerts.lat/privacy')} />
                    <SettingRow icon={<Info size={20} color={DS.textMuted} />} label={t('settings.terms')} right={<ChevronRight size={16} color={DS.textMuted} />} onPress={() => Linking.openURL('https://luzalerts.lat/terms')} />
                </SettingSection>

                <SettingSection title={t('settings.info')}>
                    <SettingRow
                        icon={<Phone size={20} color={DS.amber} />}
                        label={t('phones.title')}
                        sub={t('phones.settingsSub')}
                        right={<ChevronRight size={16} color={DS.textMuted} />}
                        onPress={() => router.push('/telefonos')}
                    />
                    <SettingRow
                        icon={<BarChart3 size={20} color={DS.textMuted} />}
                        label={t('settings.openData')}
                        sub={t('settings.openDataSub')}
                        right={<ChevronRight size={16} color={DS.textMuted} />}
                        onPress={() => Linking.openURL('https://luzalerts.lat/informe')}
                    />
                    <SettingRow
                        icon={<Megaphone size={20} color={DS.textMuted} />}
                        label={t('settings.news')}
                        sub={t('settings.whatsNew')}
                        right={<ChevronRight size={16} color={DS.textMuted} />}
                        onPress={() => Linking.openURL('https://luzalerts.lat/novedades')}
                    />
                    <SettingRow
                        icon={<Send size={20} color={DS.amber} />}
                        label={t('settings.reportProblem')}
                        sub={t('settings.reportProblemSub')}
                        right={<ChevronRight size={16} color={DS.textMuted} />}
                        onPress={() => router.push('/soporte')}
                    />
                    {myMessages.threads.length > 0 && (
                        <SettingRow
                            icon={<MessageCircle size={20} color={DS.amber} />}
                            label={t('settings.myMessages')}
                            sub={myMessages.unread > 0
                                ? t('settings.myMessagesNew', { count: myMessages.unread })
                                : t('settings.myMessagesSub')}
                            right={(
                                <View style={styles.modRight}>
                                    {myMessages.unread > 0 && <Text style={styles.modBadge}>{myMessages.unread}</Text>}
                                    <ChevronRight size={16} color={DS.textMuted} />
                                </View>
                            )}
                            onPress={() => router.push('/mensajes')}
                        />
                    )}
                </SettingSection>

                <View style={styles.footer}>
                    {/* 7 toques seguidos → moderación (sin pista visible) */}
                    <TouchableOpacity activeOpacity={1} onPress={onVersionTap} style={styles.footerBrand} accessible={false}>
                        <Zap size={14} color={DS.textMuted} />
                        <Text style={styles.footerTitle}>LuzAlerts v{appVersion}</Text>
                    </TouchableOpacity>
                    <Text style={styles.footerText}>{t('common.independent')}</Text>
                </View>
            </ScrollView>
            {Platform.OS !== 'web' && SELF_UPDATE_ENABLED && <UpdateSheet manifest={update} onDismiss={() => setUpdate(null)} />}
        </KeyboardAvoidingView>
    );
}

// Ползунок радиуса со ступенями RADIUS_STEPS_KM: его можно зажать и тянуть
// (в APK и в PWA), на сервер уходит только итоговое значение, когда палец
// отпущен. Тап по подписям под ним тоже работает.
function RadiusSlider({ valueKm, onChange, onDragStateChange }: {
    valueKm: number;
    onChange: (km: number) => void;
    onDragStateChange: (dragging: boolean) => void;
}) {
    const [dragIndex, setDragIndex] = useState<number | null>(null);
    const { t } = useTranslation();
    // Бэкенд принимает любой радиус 1–20 км, не только ступени: такой
    // показываем как есть, а ползунок ставим на ближайшую ступень.
    const valueIndex = nearestRadiusStep(valueKm);
    const index = dragIndex ?? valueIndex;
    const shownKm = dragIndex != null ? RADIUS_STEPS_KM[dragIndex] : valueKm;
    const percent = `${(index / (RADIUS_STEPS_KM.length - 1)) * 100}%` as const;

    // PanResponder создается один раз, поэтому свежие значения читаем из ref.
    const latest = useRef({ valueKm, valueIndex, onChange, onDragStateChange });
    latest.current = { valueKm, valueIndex, onChange, onDragStateChange };
    const trackWidth = useRef(0);
    const startX = useRef(0);
    const currentIndex = useRef<number | null>(null);

    const indexAt = (x: number) => {
        const width = trackWidth.current;
        if (width <= 0) return latest.current.valueIndex;
        const ratio = Math.min(1, Math.max(0, x / width));
        return Math.round(ratio * (RADIUS_STEPS_KM.length - 1));
    };

    const finish = (commit: boolean) => {
        const finalIndex = currentIndex.current;
        currentIndex.current = null;
        setDragIndex(null);
        latest.current.onDragStateChange(false);
        if (commit && finalIndex != null && RADIUS_STEPS_KM[finalIndex] !== latest.current.valueKm) {
            latest.current.onChange(RADIUS_STEPS_KM[finalIndex]);
        }
    };

    const responder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: evt => {
            // У детей трека pointerEvents="none", поэтому locationX
            // всегда отсчитывается от самого трека.
            startX.current = evt.nativeEvent.locationX;
            currentIndex.current = indexAt(startX.current);
            setDragIndex(currentIndex.current);
            latest.current.onDragStateChange(true);
        },
        onPanResponderMove: (_evt, gesture) => {
            const next = indexAt(startX.current + gesture.dx);
            if (next !== currentIndex.current) {
                currentIndex.current = next;
                setDragIndex(next);
            }
        },
        onPanResponderRelease: () => finish(true),
        onPanResponderTerminate: () => finish(true),
    })).current;

    const onTrackLayout = (e: LayoutChangeEvent) => {
        trackWidth.current = e.nativeEvent.layout.width;
    };

    const track = (
        <View style={styles.slider} pointerEvents="none">
            <View style={[styles.sliderFill, { width: percent }]} />
            <View style={[styles.sliderKnob, dragIndex != null && styles.sliderKnobActive, { left: percent }]} />
        </View>
    );

    return (
        <View style={styles.radiusRow}>
            <Text style={styles.radiusLabel}>{t('settings.radiusLabel', { km: shownKm })}</Text>
            <View
                style={[styles.sliderTouchArea, webDragStyle]}
                onLayout={onTrackLayout}
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={t('settings.radius')}
                accessibilityValue={{ text: `${shownKm} km` }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={e => {
                    const step = e.nativeEvent.actionName === 'increment' ? 1 : -1;
                    const next = Math.min(RADIUS_STEPS_KM.length - 1, Math.max(0, valueIndex + step));
                    if (RADIUS_STEPS_KM[next] !== valueKm) onChange(RADIUS_STEPS_KM[next]);
                }}
                {...webTapTarget}
                {...responder.panHandlers}
            >
                {track}
            </View>
            <View style={styles.sliderLabels}>
                {RADIUS_STEPS_KM.map(km => (
                    <TouchableOpacity
                        key={km}
                        style={styles.sliderStep}
                        onPress={() => km !== valueKm && onChange(km)}
                        // Сверху без запаса: иначе подписи перекрывают зону ползунка.
                        hitSlop={{ top: 0, bottom: 10, left: 4, right: 4 }}
                        accessibilityRole="button"
                        accessibilityLabel={t('settings.radiusValue', { km })}
                    >
                        <Text style={[styles.sliderLabel, km === shownKm && styles.sliderLabelActive]}>{km}km</Text>
                    </TouchableOpacity>
                ))}
            </View>
        </View>
    );
}

function nearestRadiusStep(km: number) {
    let best = 0;
    RADIUS_STEPS_KM.forEach((step, i) => {
        if (Math.abs(step - km) < Math.abs(RADIUS_STEPS_KM[best] - km)) best = i;
    });
    return best;
}

// В браузере без touch-action: none палец прокручивает страницу вместо
// ползунка, а мышь выделяет текст. В RN этих свойств в типах нет.
const webDragStyle = Platform.OS === 'web'
    ? ({ touchAction: 'none', userSelect: 'none', cursor: 'pointer' } as object)
    : null;
// Chrome на телефоне "доводит" касание до ближайшего кликабельного элемента:
// без обработчика клика палец на полоске уходит в подписи км под ней.
const webTapTarget = Platform.OS === 'web' ? { onClick: () => {} } : null;

function SettingSection({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <View style={styles.section}>
            <Text style={styles.sectionTitle}>{title}</Text>
            <View style={styles.sectionCard}>{children}</View>
        </View>
    );
}

function SettingRow({
    icon,
    label,
    sub,
    right,
    danger,
    onPress,
}: {
    icon?: React.ReactNode;
    label: string;
    sub?: string;
    right?: React.ReactNode;
    danger?: boolean;
    onPress?: () => void;
}) {
    const Wrapper = onPress ? TouchableOpacity : View;
    return (
        <Wrapper style={styles.row} onPress={onPress as any} activeOpacity={0.75}>
            {icon}
            <View style={styles.rowText}>
                <Text style={[styles.rowLabel, danger && { color: DS.redLight }]}>{label}</Text>
                {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
            </View>
            {right}
        </Wrapper>
    );
}

const styles = StyleSheet.create({
    content: {
        paddingBottom: 24,
    },
    section: {
        marginBottom: 4,
    },
    modRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    modBadge: {
        backgroundColor: DS.amber,
        color: DS.ink,
        borderRadius: 10,
        fontSize: 11,
        fontWeight: '800',
        paddingHorizontal: 7,
        paddingVertical: 2,
        overflow: 'hidden',
    },
    sectionTitle: {
        color: DS.textMuted,
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.8,
        textTransform: 'uppercase',
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 8,
    },
    sectionCard: {
        marginHorizontal: 16,
        borderRadius: 12,
        overflow: 'hidden',
        backgroundColor: DS.surface,
    },
    row: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: DS.border,
    },
    rowText: {
        flex: 1,
    },
    rowLabel: {
        color: DS.text,
        fontSize: 15,
    },
    rowSub: {
        color: DS.textMuted,
        fontSize: 12,
        lineHeight: 17,
        marginTop: 2,
    },
    radiusRow: {
        paddingHorizontal: 16,
        paddingVertical: 14,
    },
    radiusLabel: {
        color: DS.text,
        fontSize: 15,
        marginBottom: 12,
    },
    slider: {
        height: 4,
        borderRadius: 2,
        backgroundColor: DS.surfaceVar,
        marginBottom: 8,
    },
    sliderFill: {
        height: '100%',
        borderRadius: 2,
        backgroundColor: DS.amber,
    },
    sliderKnob: {
        position: 'absolute',
        top: -5,
        width: 14,
        height: 14,
        marginLeft: -7,
        borderRadius: 7,
        backgroundColor: DS.amber,
    },
    // Высокая зона касания вокруг тонкого трека: проще попасть пальцем.
    sliderTouchArea: {
        height: 32,
        justifyContent: 'center',
        marginTop: -10,
        marginBottom: -10,
    },
    sliderKnobActive: {
        top: -9,
        width: 22,
        height: 22,
        marginLeft: -11,
        borderRadius: 11,
    },
    sliderLabels: {
        flexDirection: 'row',
        justifyContent: 'space-between',
    },
    sliderStep: {
        paddingVertical: 6,
    },
    sliderLabel: {
        color: DS.textMuted,
        fontSize: 10,
    },
    sliderLabelActive: {
        color: DS.amber,
        fontWeight: '800',
    },
    link: {
        color: DS.amber,
        fontSize: 13,
        fontWeight: '700',
    },
    zonePanel: {
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: DS.border,
    },
    zonesRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    zonesCount: {
        color: DS.ink,
        backgroundColor: DS.amber,
        borderRadius: 10,
        overflow: 'hidden',
        fontSize: 11,
        fontWeight: '700',
        paddingHorizontal: 7,
        paddingVertical: 2,
    },
    footer: {
        alignItems: 'center',
        paddingVertical: 20,
        paddingHorizontal: 16,
    },
    footerBrand: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 4,
    },
    footerTitle: {
        color: '#64748B',
        fontSize: 13,
        fontWeight: '800',
    },
    footerText: {
        color: '#64748B',
        fontSize: 11,
        lineHeight: 16,
        textAlign: 'center',
    },
});
