import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, AppState, FlatList, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CheckCircle2, ChevronRight, Navigation, Settings, Zap } from 'lucide-react-native';
import { Outage, OutageSource, OutageStatus } from '../../src/api/types';
import apiClient from '../../src/api/client';
import { mapOutages } from '../../src/map/mapOutages';
import { OutageCard } from '../../src/components/OutageCard';
import { CHROME_MAX_FONT_SCALE, DS, IconButton, ScreenHeader, sharedStyles } from '../../src/components/DesignSystem';
import { parseApiDate } from '../../src/utils/date';
import { useShowResolved } from '../../src/utils/showResolved';
import { OutageDetail } from '../outage/[id]';
import { ReportDetail } from '../report/[id]';
import { t, useTranslation, useLanguage } from '../../src/i18n';
import { fetchGoodNews, placesCount } from '../../src/good/api';

type Filter = 'all' | 'planned' | 'active' | 'resolved' | 'near';

const FILTERS: { key: Filter; label: () => string }[] = [
    { key: 'all', label: () => t('list.filterAll') },
    { key: 'planned', label: () => t('list.filterPlanned') },
    { key: 'active', label: () => t('list.filterActive') },
    { key: 'resolved', label: () => t('list.filterResolved') },
    { key: 'near', label: () => t('list.filterNear') },
];

// ANDE не публикует новые данные с этой даты; используется, пока /status отдаёт null
const ANDE_SILENT_SINCE_FALLBACK = '05/05';
// Данные считаются устаревшими, если последнему official-корту больше суток
const ANDE_STALE_MS = 24 * 60 * 60 * 1000;
// Desde este ancho (tablet o teléfono grande en horizontal) la lista y el
// detalle van lado a lado en vez de navegar a otra pantalla.
const TWO_PANE_MIN_WIDTH = 768;
// Los reportes vecinales comparten la lista con los cortes oficiales: su id
// se corre por este offset para no chocar con los de ANDE.
const REPORT_ID_OFFSET = 1000000;

interface SystemStatus {
    status: string;
    last_success: string | null;
    last_attempt: string | null;
    coverage_valid_when: string | null;
    misses_confirmados_30d: number;
    ande_ids?: { monotonic: boolean | null; dense: boolean | null; added: number[]; removed: number[] };
}

const formatDayMonth = (iso: string): string => {
    const d = parseApiDate(iso);
    if (!d) return ANDE_SILENT_SINCE_FALLBACK;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    return `${dd}/${mm}`;
};

const formatDateTime = (iso: string | null | undefined): string => {
    if (!iso) return t('list.never');
    const d = parseApiDate(iso);
    if (!d) return t('list.unknown');
    return `${formatDayMonth(iso)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function ListScreen() {
    const { t } = useTranslation();
    const language = useLanguage();
    const [outages, setOutages] = useState<Outage[]>([]);
    // Solo la primera carga muestra el spinner de pantalla completa: las
    // automáticas (intervalo, volver a la app) no desmontan la lista ni el
    // detalle de la tablet, donde puede haber un comentario a medio escribir.
    const [initialLoading, setInitialLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [filter, setFilter] = useState<Filter>('all');
    // Misma preferencia que «Resuelto» en la leyenda del mapa: decide si
    // «Todos» incluye los resueltos (por defecto no).
    const [showResolved, setShowResolved] = useShowResolved();
    const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
    // Lugares donde volvió la luz en la última hora (docs/design/buenas-noticias.md).
    const [goodPlaces, setGoodPlaces] = useState(0);
    const [selectedId, setSelectedId] = useState<number | null>(null);
    // Sube con cada actualización de la lista: el detalle de la tablet se
    // recarga con ella para no quedar con datos viejos.
    const [reloadToken, setReloadToken] = useState(0);
    const router = useRouter();
    const { width } = useWindowDimensions();
    const twoPane = width >= TWO_PANE_MIN_WIDTH;

    const fetchOutages = async () => {
        // /status va aparte y no frena la lista: el spinner espera solo cortes y reportes.
        apiClient.get<SystemStatus>('/status')
            .then(res => setSystemStatus(res.data ?? null))
            .catch(err => console.warn('Error fetching system status:', err));
        // Las buenas noticias tampoco frenan la lista; si fallan, la franja no aparece.
        fetchGoodNews(1)
            .then(res => setGoodPlaces(placesCount(res.items)))
            .catch(() => setGoodPlaces(0));
        try {
            // Los dos pedidos van en paralelo: antes iban uno detrás del otro.
            const [outagesRes, reportsRes] = await Promise.allSettled([
                apiClient.get<Outage[]>('/outages/'),
                apiClient.get<any[]>('/reports/'),
            ]);

            let fetchedOutages: Outage[] = [];
            if (outagesRes.status === 'fulfilled') {
                fetchedOutages = outagesRes.value.data || [];
            } else {
                console.warn('Error fetching official outages:', outagesRes.reason);
            }

            let mappedReports: Outage[] = [];
            if (reportsRes.status === 'fulfilled') {
                mappedReports = (reportsRes.value.data || []).map(r => ({
                    id: r.id + REPORT_ID_OFFSET,
                    source: OutageSource.CROWDSOURCE,
                    status: OutageStatus.ACTIVE,
                    title: t('map.userReportedOutage'),
                    barrio: r.barrio || r.city || r.street || t('map.reportedZone'),
                    created_at: r.created_at,
                    latitude: r.latitude,
                    longitude: r.longitude,
                    confirmation_count: r.confirmation_count ?? 0,
                }));
            } else {
                console.warn('Error fetching user reports:', reportsRes.reason);
            }

            // Lo mismo que el mapa: sin los que no tienen marcador y con las notas
            // de medios del mismo punto juntas (docs/design/filtro-y-resumen-mapa.md).
            setOutages(mapOutages([...fetchedOutages, ...mappedReports]));
        } catch (error) {
            console.warn('Error fetching outages:', error);
        } finally {
            setInitialLoading(false);
            setRefreshing(false);
            setReloadToken(token => token + 1);
        }
    };

    useEffect(() => {
        fetchOutages();
    }, []);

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

    const hiddenResolved = useMemo(
        () => (showResolved ? 0 : outages.filter(item => item.status === OutageStatus.RESOLVED).length),
        [outages, showResolved],
    );

    const filtered = useMemo(() => {
        if (filter === 'all' || filter === 'near') {
            return showResolved ? outages : outages.filter(item => item.status !== OutageStatus.RESOLVED);
        }
        const status = {
            planned: OutageStatus.PLANNED,
            active: OutageStatus.ACTIVE,
            resolved: OutageStatus.RESOLVED,
        }[filter];
        return outages.filter(item => item.status === status);
    }, [filter, outages, showResolved]);

    // Проверяем свежесть последней успешной проверки источника, а не наличие
    // событий: пустой, но успешно обработанный раунд не считается поломкой.
    const andeStale = useMemo(() => {
        const date = parseApiDate(systemStatus?.last_success ?? undefined);
        if (!date) return true;
        return Date.now() - date.getTime() > ANDE_STALE_MS;
    }, [systemStatus?.last_success]);

    // En la tablet siempre hay algo en el panel derecho: si lo elegido ya no
    // está en la lista (cambió el filtro o se actualizó), mostramos el primero.
    const selected = twoPane
        ? filtered.find(item => item.id === selectedId) ?? filtered[0] ?? null
        : null;

    const openOutage = (item: Outage) => {
        if (twoPane) {
            setSelectedId(item.id);
            return;
        }
        if (item.source === OutageSource.CROWDSOURCE) router.push(`/report/${item.id - REPORT_ID_OFFSET}`);
        else router.push(`/outage/${item.id}`);
    };

    const showSystemStatus = Boolean(systemStatus);

    if (initialLoading) {
        return (
            <View style={sharedStyles.center}>
                <ActivityIndicator size="large" color={DS.amber} />
            </View>
        );
    }

    return (
        <View style={sharedStyles.screen}>
            <ScreenHeader
                title={t('list.title')}
                subtitle={t('list.found', { count: filtered.length })}
                right={
                    <IconButton onPress={() => router.push('/(tabs)/settings')}>
                        <Settings size={22} color={DS.textMuted} />
                    </IconButton>
                }
            />

            <View style={styles.filtersWrap}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
                    {FILTERS.map(item => {
                        const active = item.key === filter;
                        const disabled = item.key === 'near';
                        return (
                            <TouchableOpacity
                                key={item.key}
                                activeOpacity={disabled ? 1 : 0.8}
                                onPress={disabled ? undefined : () => setFilter(item.key)}
                                style={[styles.filterChip, active && styles.filterChipActive, disabled && styles.filterChipDisabled]}
                            >
                                <Text style={[styles.filterText, active && styles.filterTextActive, disabled && styles.filterTextDisabled]}>{item.label()}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            </View>

            {goodPlaces > 0 && (
                <TouchableOpacity style={styles.goodStrip} activeOpacity={0.8} accessibilityRole="button"
                    onPress={() => router.push('/buenas')}>
                    <View style={styles.goodIcon}><Zap size={18} color={DS.bg} /></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.goodText} numberOfLines={1} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                            {t('good.strip', { count: goodPlaces })}
                        </Text>
                        <Text style={styles.goodSub} numberOfLines={1} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                            {t('good.stripSub')}
                        </Text>
                    </View>
                    <ChevronRight size={18} color="#BBF7D0" />
                </TouchableOpacity>
            )}

            <View style={styles.body}>
                <View style={[styles.listWrap, twoPane && styles.listPane]}>
                    <FlatList
                        data={filtered}
                        keyExtractor={item => item.id.toString()}
                        extraData={`${selected?.id}:${language}`}
                        renderItem={({ item }) => (
                            <OutageCard
                                outage={item}
                                selected={selected?.id === item.id}
                                onPress={() => openOutage(item)}
                            />
                        )}
                        ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
                        contentContainerStyle={[
                            styles.listContent,
                            { paddingBottom: showSystemStatus ? 12 : 24 },
                            filtered.length === 0 && styles.listContentEmpty,
                        ]}
                        refreshControl={
                            <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); fetchOutages(); }} tintColor={DS.amber} />
                        }
                        ListFooterComponent={
                            filter === 'all' && (hiddenResolved > 0 || showResolved) ? (
                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    onPress={() => setShowResolved(!showResolved)}
                                    style={styles.resolvedFooter}
                                    accessibilityRole="button"
                                >
                                    <CheckCircle2 size={14} color={DS.greenLight} />
                                    <Text style={styles.resolvedFooterText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                                        {showResolved
                                            ? t('list.showingResolved')
                                            : t('list.hiddenResolved', { count: hiddenResolved })}
                                        <Text style={styles.resolvedFooterAction}>{showResolved ? t('list.hideResolved') : t('list.showResolved')}</Text>
                                    </Text>
                                </TouchableOpacity>
                            ) : null
                        }
                        ListEmptyComponent={
                            <View style={styles.emptyWrap}>
                                <View style={styles.emptyIconCircle}>
                                    <Zap size={40} color={DS.green} />
                                </View>
                                <Text style={styles.emptyTitle}>{t('list.empty')}</Text>
                                <Text style={styles.emptyBody}>
                                    {t('list.emptyBody')}
                                </Text>
                                <TouchableOpacity
                                    activeOpacity={0.8}
                                    onPress={() => { setRefreshing(true); fetchOutages(); }}
                                    style={styles.refreshBtn}
                                >
                                    <Navigation size={15} color={DS.textMuted} />
                                    <Text style={styles.refreshText}>{t('common.refresh')}</Text>
                                </TouchableOpacity>
                            </View>
                        }
                    />

                    {showSystemStatus && (
                        // Va debajo de la lista y no flotando: flotante tapaba para siempre
                        // la mitad de una tarjeta y su "Comentarios".
                        <View style={styles.systemStatus}>
                            <View style={styles.statusRow}>
                                <View style={[styles.statusDot, !andeStale && systemStatus?.coverage_valid_when ? styles.statusDotOk : styles.statusDotWarn]} />
                                <Text style={styles.statusTextPrimary} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                                    {!andeStale && systemStatus?.coverage_valid_when ? t('list.coverageOk') : t('list.coverageUnverified')}
                                </Text>
                            </View>
                            <View style={styles.statusDivider} />
                            <View style={styles.statusRow}>
                                <View style={[styles.statusDot, styles.statusDotWarn]} />
                                <Text style={styles.statusTextSecondary} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                                    {t('list.lastAttempt', { date: formatDateTime(systemStatus?.last_attempt) })}
                                    {t('list.lastSuccess', { date: formatDateTime(systemStatus?.last_success) })}
                                    {systemStatus?.coverage_valid_when ? t('list.validSince', { date: formatDateTime(systemStatus.coverage_valid_when) }) : ''}
                                    {systemStatus ? t('list.missesOutside', { count: systemStatus.misses_confirmados_30d }) : ''}
                                </Text>
                            </View>
                        </View>
                    )}
                </View>

                {twoPane && (
                    <View style={styles.detailPane}>
                        {selected == null ? (
                            <View style={sharedStyles.center}>
                                <Text style={styles.detailEmpty}>{t('list.pickOne')}</Text>
                            </View>
                        ) : selected.source === OutageSource.CROWDSOURCE ? (
                            <ReportDetail key={selected.id} id={String(selected.id - REPORT_ID_OFFSET)} embedded reloadToken={reloadToken} />
                        ) : (
                            <OutageDetail key={selected.id} id={String(selected.id)} embedded reloadToken={reloadToken} />
                        )}
                    </View>
                )}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    goodStrip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginHorizontal: 16,
        marginBottom: 12,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: 14,
        backgroundColor: 'rgba(34,197,94,0.16)',
        borderWidth: 1,
        borderColor: 'rgba(74,222,128,0.45)',
    },
    goodIcon: {
        width: 36,
        height: 36,
        borderRadius: 18,
        backgroundColor: DS.green,
        alignItems: 'center',
        justifyContent: 'center',
    },
    goodText: {
        color: DS.text,
        fontSize: 15,
        fontWeight: '700',
    },
    goodSub: {
        color: '#BBF7D0',
        fontSize: 12,
    },
    resolvedFooter: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingTop: 14,
        paddingBottom: 4,
    },
    resolvedFooterText: {
        color: DS.textMuted,
        fontSize: 12,
    },
    resolvedFooterAction: {
        color: DS.amber,
        fontWeight: '600',
    },
    filtersWrap: {
        paddingBottom: 12,
    },
    filters: {
        paddingHorizontal: 16,
        gap: 8,
    },
    filterChip: {
        minHeight: 34,
        borderRadius: 17,
        borderWidth: 1,
        borderColor: '#475569',
        paddingHorizontal: 14,
        paddingVertical: 4,
        alignItems: 'center',
        justifyContent: 'center',
    },
    filterChipDisabled: {
        opacity: 0.35,
    },
    filterTextDisabled: {
        color: DS.textMuted,
    },
    filterChipActive: {
        borderColor: DS.amber,
        backgroundColor: DS.amber,
    },
    filterText: {
        color: DS.textMid,
        fontSize: 13,
    },
    filterTextActive: {
        color: DS.ink,
        fontWeight: '800',
    },
    body: {
        flex: 1,
        flexDirection: 'row',
    },
    listWrap: {
        flex: 1,
    },
    listPane: {
        flexGrow: 0,
        flexShrink: 0,
        flexBasis: '40%',
        maxWidth: 440,
        minWidth: 320,
    },
    detailPane: {
        flex: 1,
        borderLeftWidth: 1,
        borderLeftColor: DS.border,
    },
    detailEmpty: {
        color: DS.textMuted,
        fontSize: 14,
        textAlign: 'center',
        paddingHorizontal: 32,
    },
    listContent: {
        paddingHorizontal: 16,
    },
    listContentEmpty: {
        flexGrow: 1,
    },
    emptyWrap: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 32,
        paddingBottom: 96,
    },
    emptyIconCircle: {
        width: 88,
        height: 88,
        borderRadius: 44,
        backgroundColor: 'rgba(34,197,94,0.12)',
        borderWidth: 1,
        borderColor: 'rgba(34,197,94,0.25)',
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 24,
    },
    emptyTitle: {
        color: DS.text,
        fontSize: 20,
        fontWeight: '700',
        lineHeight: 27,
        marginBottom: 8,
        textAlign: 'center',
    },
    emptyBody: {
        color: DS.textMid,
        fontSize: 14,
        lineHeight: 20,
        textAlign: 'center',
        maxWidth: 270,
    },
    refreshBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 20,
        height: 40,
        paddingHorizontal: 16,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: DS.border,
    },
    refreshText: {
        color: DS.textMid,
        fontSize: 13,
        fontWeight: '500',
    },
    systemStatus: {
        marginHorizontal: 16,
        marginTop: 8,
        marginBottom: 12,
        backgroundColor: DS.surface,
        borderWidth: 1,
        borderColor: DS.border,
        borderRadius: 12,
        paddingVertical: 10,
        paddingHorizontal: 12,
        gap: 8,
    },
    statusRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
    },
    statusDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        marginTop: 5,
    },
    statusDotOk: {
        backgroundColor: DS.green,
        shadowColor: DS.green,
        shadowOpacity: 0.8,
        shadowRadius: 4,
        shadowOffset: { width: 0, height: 0 },
    },
    statusDotWarn: {
        backgroundColor: DS.amber,
    },
    statusDivider: {
        height: 1,
        backgroundColor: DS.border,
    },
    statusTextPrimary: {
        flex: 1,
        color: DS.text,
        fontSize: 12,
        fontWeight: '600',
        lineHeight: 16,
    },
    statusTextSecondary: {
        flex: 1,
        color: DS.textMid,
        fontSize: 12,
        lineHeight: 16,
    },
});
