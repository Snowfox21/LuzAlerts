import React, { useEffect, useRef, useState } from 'react';
import {
    LayoutChangeEvent, NativeScrollEvent, NativeSyntheticEvent, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { ChevronRight, MapPin } from 'lucide-react-native';
import { CHROME_MAX_FONT_SCALE, DS } from '../components/DesignSystem';
import { useTranslation } from '../i18n';
import { DistrictHours, DistrictRef, DistrictStats, fetchDistrictAt, fetchDistrictStats } from './api';
import { NowPills, PeriodChips, PeriodStats } from './DistrictParts';
import { formatPct } from './scale';

/**
 * Tarjeta de arriba del mapa (docs/design/distritos.md, «Tarjeta de arriba»):
 * la luz en el distrito de «Mi zona» (o donde estás) y, deslizando, en el de
 * cada lugar que seguís. Lugares del mismo distrito comparten página.
 */

export interface PlacePoint {
    key: string;
    /** Lo que va en mayúsculas antes del distrito: «MI ZONA», «ESTÁS EN», «VILLA MORRA». */
    label: string;
    latitude: number;
    longitude: number;
}

export interface DistrictPage {
    labels: string[];
    district: DistrictRef;
    stats: DistrictStats | null;
}

// El distrito de un punto no cambia: se recuerda por coordenada (~10 m).
const districtCache = new Map<string, DistrictRef | null>();
const pointKey = (p: { latitude: number; longitude: number }) => `${p.latitude.toFixed(4)},${p.longitude.toFixed(4)}`;

export async function districtOf(p: PlacePoint): Promise<DistrictRef | null | undefined> {
    const k = pointKey(p);
    if (districtCache.has(k)) return districtCache.get(k);
    try {
        const d = await fetchDistrictAt(p.latitude, p.longitude);
        districtCache.set(k, d);
        return d;
    } catch {
        return undefined; // sin red: no se recuerda, se vuelve a probar
    }
}

/**
 * 'loading' hasta saber el distrito del primer punto; 'none' si cae fuera de
 * los distritos cargados (o el servidor todavía no los tiene): ahí la
 * pantalla muestra el «Cerca tuyo» de antes.
 */
export function useDistrictPages(points: PlacePoint[], hours: DistrictHours, refreshTick: number) {
    const [state, setState] = useState<'loading' | 'none' | 'ready'>('loading');
    const [pages, setPages] = useState<DistrictPage[]>([]);
    const pointsKey = points.map(p => `${p.key}:${p.label}:${pointKey(p)}`).join('|');
    const lastPointsKey = useRef('');

    useEffect(() => {
        if (points.length === 0) { setState('none'); setPages([]); return; }
        let alive = true;
        // Otro punto: los números del anterior ya no valen.
        if (lastPointsKey.current !== pointsKey) { setState('loading'); setPages([]); }
        lastPointsKey.current = pointsKey;
        (async () => {
            const districts = await Promise.all(points.map(districtOf));
            if (!alive) return;
            if (!districts[0]) { setState('none'); setPages([]); return; }
            const merged: DistrictPage[] = [];
            districts.forEach((d, i) => {
                if (!d) return;
                const same = merged.find(m => m.district.id === d.id);
                if (same) same.labels.push(points[i].label);
                else merged.push({ labels: [points[i].label], district: d, stats: null });
            });
            const stats = await Promise.all(merged.map(m => fetchDistrictStats(m.district.id, hours).catch(() => null)));
            if (!alive) return;
            // Sin números del distrito principal (sin red, API caída): queda «Cerca tuyo».
            if (!stats[0]) { setState('none'); setPages([]); return; }
            setPages(merged.map((m, i) => ({ ...m, stats: stats[i] })));
            setState('ready');
        })();
        return () => { alive = false; };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pointsKey, hours, refreshTick]);

    return { state, pages };
}

export function DistrictSummary({ pages, hours, onHoursChange, onOpen, resetKey, style, onLayout }: {
    pages: DistrictPage[];
    hours: DistrictHours;
    onHoursChange: (h: DistrictHours) => void;
    onOpen: (districtId: number) => void;
    /** Cambia al volver al mapa: la tarjeta vuelve a la primera página. */
    resetKey?: number;
    style?: object;
    onLayout?: (e: LayoutChangeEvent) => void;
}) {
    const { t } = useTranslation();
    const [width, setWidth] = useState(0);
    const [page, setPage] = useState(0);
    const scrollRef = useRef<ScrollView>(null);

    useEffect(() => {
        setPage(0);
        scrollRef.current?.scrollTo({ x: 0, animated: false });
    }, [resetKey]);
    useEffect(() => { if (page >= pages.length) setPage(0); }, [page, pages.length]);

    const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
        if (!width) return;
        setPage(Math.round(e.nativeEvent.contentOffset.x / width));
    };

    return (
        <View style={[styles.card, style]} onLayout={onLayout}>
            <View onLayout={e => setWidth(e.nativeEvent.layout.width)}>
                {width > 0 && (
                    <ScrollView
                        ref={scrollRef}
                        horizontal
                        pagingEnabled
                        scrollEnabled={pages.length > 1}
                        showsHorizontalScrollIndicator={false}
                        onMomentumScrollEnd={onScrollEnd}
                        onScrollEndDrag={onScrollEnd}
                        scrollEventThrottle={16}
                    >
                        {pages.map(p => <Page key={p.district.id} p={p} width={width} hours={hours}
                            onHoursChange={onHoursChange} onOpen={onOpen} />)}
                    </ScrollView>
                )}
            </View>
            {pages.length > 1 && (
                <View style={styles.dots} accessibilityLabel={t('districts.pageA11y', { n: page + 1, total: pages.length })}>
                    {pages.map((p, i) => (
                        <View key={p.district.id} style={[styles.dot, i === page && styles.dotOn]} />
                    ))}
                </View>
            )}
        </View>
    );
}

function Page({ p, width, hours, onHoursChange, onOpen }: {
    p: DistrictPage;
    width: number;
    hours: DistrictHours;
    onHoursChange: (h: DistrictHours) => void;
    onOpen: (id: number) => void;
}) {
    const { t } = useTranslation();
    // Mientras llegan los del período nuevo, no se muestran los del anterior.
    const s = p.stats && p.stats.hours === hours ? p.stats : null;
    const name = `${p.district.name}, ${p.district.department.name}`;
    return (
        <View style={{ width, gap: 8 }}>
            <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => onOpen(p.district.id)}
                accessibilityRole="button"
                accessibilityLabel={t('districts.cardA11y', {
                    label: p.labels.join(', '), name,
                    pct: s ? formatPct(s.pct_powered) : '—', hours, count: s?.outages ?? 0,
                })}
                style={styles.header}
            >
                <MapPin size={14} color={DS.amber} />
                <Text style={styles.kicker} numberOfLines={1} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                    {p.labels.join(' · ')}
                </Text>
                <Text style={styles.place} numberOfLines={1} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{name}</Text>
                <ChevronRight size={14} color={DS.textMuted} />
            </TouchableOpacity>
            {s && <NowPills now={s.now} />}
            <View style={styles.divider} />
            <PeriodChips value={hours} onChange={onHoursChange} small />
            <TouchableOpacity activeOpacity={0.8} onPress={() => onOpen(p.district.id)} importantForAccessibility="no">
                <PeriodStats pct={s?.pct_powered ?? null} outages={s?.outages ?? null}
                    hayLuz={s?.reports_hay_luz ?? null} sinLuz={s?.reports_sin_luz ?? null} hours={hours} />
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    card: {
        backgroundColor: 'rgba(15,23,42,0.94)',
        borderWidth: 1,
        borderColor: DS.border,
        borderRadius: 14,
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 8,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 24 },
    kicker: {
        color: DS.textMuted, fontSize: 11, fontWeight: '600', letterSpacing: 0.4,
        textTransform: 'uppercase', maxWidth: '45%',
    },
    place: { flex: 1, color: DS.text, fontSize: 13, fontWeight: '700' },
    divider: { height: 1, backgroundColor: DS.border },
    dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingTop: 2 },
    dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#475569' },
    dotOn: { width: 16, backgroundColor: DS.amber },
});
