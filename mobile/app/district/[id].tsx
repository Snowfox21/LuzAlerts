import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChevronRight, Share2, Trophy, Zap } from 'lucide-react-native';

import { contentColumn, DS } from '../../src/components/DesignSystem';
import { useTranslation } from '../../src/i18n';
import {
    DistrictHours, DistrictStats, fetchDistrictStats, getDistrictHours, saveDistrictHours,
} from '../../src/districts/api';
import { NowPills, PeriodChips } from '../../src/districts/DistrictParts';
import { formatDuration, formatNumber } from '../../src/districts/format';
import { formatPct, pctColor } from '../../src/districts/scale';

/** Estadística de un distrito (docs/design/distritos.md, «Pantalla del distrito»). */
export default function DistrictScreen() {
    const { t } = useTranslation();
    const router = useRouter();
    const { id, tag } = useLocalSearchParams<{ id: string; tag?: string }>();
    const districtId = Number(id);
    const [hours, setHours] = useState<DistrictHours | null>(null);
    const [stats, setStats] = useState<DistrictStats | null>(null);
    const [failed, setFailed] = useState(false);
    const [tick, setTick] = useState(0);

    // El período se puede cambiar en el ranking: al volver se relee.
    useFocusEffect(useCallback(() => {
        getDistrictHours().then(h => setHours(prev => (prev === h ? prev : h))).catch(() => {});
    }, []));
    // Al volver a la pantalla o a la app, y cada 5 minutos, «Ahora» y las cifras se
    // recargan, como el mapa: un corte que terminó no queda como actual.
    useFocusEffect(useCallback(() => {
        const refresh = () => setTick(x => x + 1);
        refresh();
        const interval = setInterval(refresh, 5 * 60 * 1000);
        const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
        return () => { clearInterval(interval); sub.remove(); };
    }, []));
    useEffect(() => {
        if (hours == null || !Number.isFinite(districtId)) return;
        let alive = true;
        setFailed(false);
        fetchDistrictStats(districtId, hours)
            .then(s => { if (alive) setStats(s); })
            .catch(() => { if (alive) setFailed(true); });
        return () => { alive = false; };
    }, [districtId, hours, tick]);

    const changeHours = (h: DistrictHours) => { setHours(h); saveDistrictHours(h); };
    const s = stats && hours != null && stats.hours === hours ? stats : null;

    const share = () => {
        if (!s) return;
        Share.share({
            message: t('districts.shareText', {
                name: s.name, department: s.department.name, pct: formatPct(s.pct_powered),
                hours: s.hours, count: s.outages,
            }),
        }).catch(() => {});
    };

    return (
        <View style={styles.screen}>
            <Stack.Screen
                options={{
                    title: stats?.name ?? t('districts.screenTitle'),
                    headerStyle: { backgroundColor: DS.bg },
                    headerTintColor: DS.text,
                    headerShadowVisible: false,
                    headerRight: () => (
                        <TouchableOpacity onPress={share} disabled={!s} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                            accessibilityRole="button" accessibilityLabel={t('common.share')}>
                            <Share2 size={20} color={DS.textMuted} />
                        </TouchableOpacity>
                    ),
                }}
            />
            <ScrollView contentContainerStyle={[styles.content, contentColumn]}>
                {stats && (
                    <View style={styles.panel}>
                        <View style={styles.rowBetween}>
                            <Text style={styles.label}>{t('districts.now')}</Text>
                            <Text style={styles.muted} numberOfLines={1}>
                                {[tag, stats.department.name].filter(Boolean).join(' · ')}
                            </Text>
                        </View>
                        <NowPills now={stats.now} />
                    </View>
                )}
                {hours != null && <PeriodChips value={hours} onChange={changeHours} />}

                {!s && !failed && <ActivityIndicator color={DS.amber} style={{ marginTop: 24 }} />}
                {failed && !s && (
                    <View style={styles.panel}>
                        <Text style={styles.muted}>{t('districts.loadError')}</Text>
                        <TouchableOpacity onPress={() => setTick(x => x + 1)} accessibilityRole="button">
                            <Text style={styles.link}>{t('districts.retry')}</Text>
                        </TouchableOpacity>
                    </View>
                )}

                {s && (
                    <>
                        <View style={styles.grid}>
                            <Metric value={formatPct(s.pct_powered)} label={t('districts.metricPct')} color={pctColor(s.pct_powered)}
                                sub={s.outage_minutes > 0 ? t('districts.metricPctSub', { time: formatDuration(s.outage_minutes) }) : null} />
                            <Metric value={String(s.outages)} label={t('districts.metricOutages', { count: s.outages })}
                                sub={s.now.active > 0 ? t('districts.metricOutagesSub', { count: s.now.active }) : null} />
                            <Metric value={s.avg_outage_minutes != null ? formatDuration(s.avg_outage_minutes) : '—'}
                                label={t('districts.metricAvg')} sub={t('districts.metricAvgSub')} />
                            <Metric value={`${s.reports_hay_luz} · ${s.reports_sin_luz}`} label={t('districts.neighbors')}
                                sub={t('districts.metricNeighborsSub', { hours: s.hours })} />
                        </View>
                        <Chart stats={s} />
                        <GoodBlock stats={s} />
                        {s.top_barrios.length > 0 && (
                            <View style={styles.panel}>
                                <Text style={styles.panelTitle}>{t('districts.topBarrios')}</Text>
                                {s.top_barrios.map(b => (
                                    <View key={b.name} style={styles.barrioRow}>
                                        <Text style={styles.barrio} numberOfLines={1}>{b.name}</Text>
                                        <Text style={styles.mid}>{t('districts.outagesCount', { count: b.outages })}</Text>
                                    </View>
                                ))}
                            </View>
                        )}
                    </>
                )}

                <TouchableOpacity style={[styles.panel, styles.rankingLink]} activeOpacity={0.8} accessibilityRole="button"
                    onPress={() => router.push({ pathname: '/district/ranking', params: { highlight: String(districtId) } })}>
                    <Trophy size={18} color={DS.amber} />
                    <Text style={styles.rankingText}>{t('districts.rankingTitle')}</Text>
                    <ChevronRight size={16} color={DS.textMuted} />
                </TouchableOpacity>
                <Text style={styles.footnote}>{t('districts.footnote')}</Text>
            </ScrollView>
        </View>
    );
}

/** «Lo bueno» del distrito (docs/design/buenas-noticias.md): solo si hay algo bueno que decir. */
function GoodBlock({ stats }: { stats: DistrictStats }) {
    const { t } = useTranslation();
    const good = stats.good;
    const lines: string[] = [];
    if (good && good.restored_barrios.length > 0) {
        lines.push(t('good.districtRestored', { places: good.restored_barrios.join(', ') }));
    }
    if (good && good.pct_change >= 1) {
        lines.push(t('good.districtBetter', { points: formatNumber(good.pct_change) }));
    }
    if (stats.reports_hay_luz > 0) {
        lines.push(t('good.districtNeighbors', { count: stats.reports_hay_luz }));
    }
    if (lines.length === 0) return null;
    return (
        <View style={[styles.panel, styles.goodPanel]}>
            <View style={styles.goodTitleRow}>
                <Zap size={16} color={DS.greenLight} />
                <Text style={styles.goodTitle}>{t('good.districtTitle', { name: stats.name })}</Text>
            </View>
            {lines.map(line => (
                <View key={line} style={styles.goodLine}>
                    <Check size={15} color={DS.greenLight} />
                    <Text style={styles.goodLineText}>{line}</Text>
                </View>
            ))}
        </View>
    );
}

function Metric({ value, label, sub, color = DS.text }: { value: string; label: string; sub?: string | null; color?: string }) {
    return (
        <View style={styles.metric}>
            <Text style={[styles.metricValue, { color }]}>{value}</Text>
            <Text style={styles.mid}>{label}</Text>
            {sub ? <Text style={styles.metricSub}>{sub}</Text> : null}
        </View>
    );
}

const BAR_MAX = 70;

/** Minutos con algún corte en cada tramo de la ventana. */
function Chart({ stats }: { stats: DistrictStats }) {
    const { t } = useTranslation();
    const n = stats.buckets.length;
    const bucketMin = (stats.hours * 60) / n;
    return (
        <View style={styles.panel}>
            <Text style={styles.panelTitle}>{t('districts.chartTitle', { time: formatDuration(bucketMin) })}</Text>
            <View style={styles.bars} accessibilityRole="image"
                accessibilityLabel={t('districts.chartA11y', { time: formatDuration(stats.outage_minutes) })}>
                {stats.buckets.map(b => {
                    const f = Math.min(1, b.outage_minutes / bucketMin);
                    return (
                        <View key={b.start} style={[styles.bar, {
                            height: Math.max(3, f * BAR_MAX),
                            backgroundColor: f === 0 ? DS.greenLight : f >= 0.75 ? '#EF4444' : '#FBBF24',
                            opacity: f === 0 ? 0.55 : 1,
                        }]} />
                    );
                })}
            </View>
            <View style={styles.axis}>
                <Text style={styles.axisText}>{t('districts.ago', { time: formatDuration(stats.hours * 60) })}</Text>
                <Text style={styles.axisText}>{t('districts.ago', { time: formatDuration(stats.hours * 30) })}</Text>
                <Text style={styles.axisText}>{t('districts.nowLower')}</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    content: { padding: 16, gap: 12, paddingBottom: 32 },
    panel: { backgroundColor: DS.surface, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, gap: 8 },
    rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    label: { color: DS.textMuted, fontSize: 11, fontWeight: '600', letterSpacing: 0.4, textTransform: 'uppercase' },
    muted: { color: DS.textMuted, fontSize: 12, flexShrink: 1 },
    mid: { color: DS.textMid, fontSize: 13 },
    link: { color: DS.amber, fontSize: 14, fontWeight: '700' },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    metric: { flexBasis: '48%', flexGrow: 1, backgroundColor: DS.surface, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
    metricValue: { fontSize: 22, fontWeight: '700' },
    metricSub: { color: DS.textMuted, fontSize: 12, marginTop: 2 },
    goodPanel: { backgroundColor: 'rgba(34,197,94,0.10)', borderWidth: 1, borderColor: 'rgba(74,222,128,0.4)', gap: 6 },
    goodTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    goodTitle: { color: DS.greenLight, fontSize: 14, fontWeight: '700', flexShrink: 1 },
    goodLine: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
    goodLineText: { color: DS.text, fontSize: 13, lineHeight: 18, flex: 1 },
    panelTitle: { color: DS.textMid, fontSize: 13, fontWeight: '600' },
    bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: BAR_MAX },
    bar: { flex: 1, borderRadius: 2 },
    axis: { flexDirection: 'row', justifyContent: 'space-between' },
    axisText: { color: DS.textMuted, fontSize: 11 },
    barrioRow: {
        flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 5,
        borderTopWidth: 1, borderTopColor: DS.border,
    },
    barrio: { color: DS.text, fontSize: 14, flex: 1 },
    rankingLink: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    rankingText: { color: DS.text, fontSize: 15, fontWeight: '600', flex: 1 },
    footnote: { color: DS.textMuted, fontSize: 11.5, lineHeight: 16 },
});
