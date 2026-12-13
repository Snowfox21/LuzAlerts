import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
    ActivityIndicator, AppState, FlatList, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Check, ChevronDown } from 'lucide-react-native';

import { CONTENT_MAX_WIDTH, DS } from '../../src/components/DesignSystem';
import { useTranslation } from '../../src/i18n';
import {
    AreaStat, DistrictHours, fetchAreaStats, getDistrictHours, saveDistrictHours,
} from '../../src/districts/api';
import { PeriodChips } from '../../src/districts/DistrictParts';
import { districtOf } from '../../src/districts/DistrictSummary';
import { formatPct, pctBarColor } from '../../src/districts/scale';
import { listTrackedPlaces } from '../../src/places/places';
import { getHomeZone } from '../../src/utils/homeZone';

type Mode = 'best' | 'worst';

/** Ranking de distritos (docs/design/distritos.md, «Ranking»). */
export default function DistrictRankingScreen() {
    const { t } = useTranslation();
    const router = useRouter();
    const { highlight } = useLocalSearchParams<{ highlight?: string }>();
    const [hours, setHours] = useState<DistrictHours | null>(null);
    const [mode, setMode] = useState<Mode>('best');
    const [depId, setDepId] = useState<number | null>(null);
    const [picking, setPicking] = useState(false);
    // La lista recuerda su período: la de otro período no se muestra con los chips nuevos,
    // y la recarga del mismo período no borra lo que ya está en pantalla.
    const [loaded, setLoaded] = useState<{ hours: DistrictHours; list: AreaStat[] } | null>(null);
    const [failed, setFailed] = useState(false);
    const [tick, setTick] = useState(0);
    const items = loaded && loaded.hours === hours ? loaded.list : null;
    const [tags, setTags] = useState<Map<number, string>>(new Map());

    // El período se puede cambiar en Estadísticas: al volver se relee.
    useFocusEffect(useCallback(() => {
        getDistrictHours().then(h => setHours(prev => (prev === h ? prev : h))).catch(() => {});
    }, []));
    // Al volver a la pantalla o a la app, y cada 5 minutos, las cifras se recargan.
    useFocusEffect(useCallback(() => {
        const refresh = () => setTick(x => x + 1);
        refresh();
        const interval = setInterval(refresh, 5 * 60 * 1000);
        const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
        return () => { clearInterval(interval); sub.remove(); };
    }, []));
    useEffect(() => {
        if (hours == null) return;
        let alive = true;
        setFailed(false);
        fetchAreaStats('district', hours)
            .then(list => { if (alive) setLoaded({ hours, list }); })
            .catch(() => { if (alive) setFailed(true); });
        return () => { alive = false; };
    }, [hours, tick]);

    // Tus lugares se marcan en la lista: «Mi zona» y los que seguís.
    useEffect(() => {
        let alive = true;
        (async () => {
            const points: { label: string; latitude: number; longitude: number }[] = [];
            const home = await getHomeZone().catch(() => null);
            if (home) points.push({ label: t('districts.home'), latitude: home.latitude, longitude: home.longitude });
            const places = await listTrackedPlaces().catch(() => []);
            for (const p of places) points.push({ label: shortLabel(p.label), latitude: p.latitude, longitude: p.longitude });
            const map = new Map<number, string>();
            for (const p of points) {
                const d = await districtOf({ key: p.label, ...p });
                if (d && !map.has(d.id)) map.set(d.id, p.label);
            }
            if (alive) setTags(map);
        })();
        return () => { alive = false; };
    }, [t]);

    const departments = useMemo(() => {
        const seen = new Map<number, string>();
        for (const i of items ?? []) seen.set(i.department_id, i.department);
        return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
    }, [items]);

    const rows = useMemo(() => {
        const list = (items ?? []).filter(i => depId == null || i.department_id === depId);
        return mode === 'best'
            ? [...list].sort((a, b) => b.pct_powered - a.pct_powered || a.outages - b.outages || a.name.localeCompare(b.name))
            : [...list].sort((a, b) => b.outages - a.outages || a.pct_powered - b.pct_powered || a.name.localeCompare(b.name));
    }, [items, mode, depId]);

    const changeHours = (h: DistrictHours) => { setHours(h); saveDistrictHours(h); };
    const depName = departments.find(([id]) => id === depId)?.[1];
    const highlightId = highlight ? Number(highlight) : null;

    return (
        <View style={styles.screen}>
            <Stack.Screen options={{
                title: t('districts.rankingTitle'),
                headerStyle: { backgroundColor: DS.bg }, headerTintColor: DS.text, headerShadowVisible: false,
            }} />
            <View style={styles.controls}>
                <View style={styles.chips}>
                    <Chip on={mode === 'best'} onPress={() => setMode('best')} label={t('districts.mostPower')} />
                    <Chip on={mode === 'worst'} onPress={() => setMode('worst')} label={t('districts.mostOutages')} />
                    <Chip on={depId != null} onPress={() => setPicking(true)} label={depName ?? t('districts.wholeCountry')} caret />
                </View>
                {hours != null && <PeriodChips value={hours} onChange={changeHours} small />}
                {items && (
                    <Text style={styles.caption}>{t('districts.rankingCaption', { hours, count: rows.length })}</Text>
                )}
            </View>
            {!items && !failed && <ActivityIndicator color={DS.amber} style={{ marginTop: 24 }} />}
            {failed && !items && <Text style={[styles.caption, { padding: 16 }]}>{t('districts.loadError')}</Text>}
            {items && (
                <FlatList
                    data={rows}
                    keyExtractor={i => String(i.id)}
                    contentContainerStyle={styles.list}
                    renderItem={({ item, index }) => {
                        const tag = tags.get(item.id);
                        const marked = !!tag || item.id === highlightId;
                        return (
                            <TouchableOpacity activeOpacity={0.8} accessibilityRole="button"
                                onPress={() => router.push({ pathname: '/district/[id]', params: { id: String(item.id), ...(tag ? { tag } : {}) } })}
                                style={[styles.row, marked && styles.rowMarked]}>
                                <Text style={styles.pos}>{index + 1}</Text>
                                <View style={{ flex: 1, minWidth: 0 }}>
                                    <View style={styles.nameRow}>
                                        <Text style={styles.name} numberOfLines={1}>{item.name}</Text>
                                        {tag ? <Text style={styles.tag} numberOfLines={1}>{tag}</Text> : null}
                                    </View>
                                    <Text style={styles.dep}>
                                        {item.department}{mode === 'worst' ? ` · ${t('districts.outagesCount', { count: item.outages })}` : ''}
                                    </Text>
                                    <View style={styles.track}>
                                        <View style={[styles.fill, { width: `${item.pct_powered}%`, backgroundColor: pctBarColor(item.pct_powered) }]} />
                                    </View>
                                </View>
                                <Text style={styles.value}>{formatPct(item.pct_powered)}</Text>
                            </TouchableOpacity>
                        );
                    }}
                />
            )}
            <Modal visible={picking} transparent animationType="fade" onRequestClose={() => setPicking(false)}>
                <Pressable style={styles.backdrop} onPress={() => setPicking(false)}>
                    <Pressable style={styles.picker}>
                        <FlatList
                            data={[[null, t('districts.wholeCountry')] as [number | null, string], ...departments]}
                            keyExtractor={([id]) => String(id)}
                            renderItem={({ item: [id, name] }) => (
                                <TouchableOpacity style={styles.pickRow} accessibilityRole="button"
                                    onPress={() => { setDepId(id); setPicking(false); }}>
                                    <Text style={styles.pickText}>{name}</Text>
                                    {id === depId && <Check size={18} color={DS.amber} />}
                                </TouchableOpacity>
                            )}
                        />
                    </Pressable>
                </Pressable>
            </Modal>
        </View>
    );
}

/** «Villa Morra, Asunción» → «Villa Morra». */
function shortLabel(label: string): string {
    return label.split(',')[0].trim() || label;
}

function Chip({ on, label, onPress, caret }: { on: boolean; label: string; onPress: () => void; caret?: boolean }) {
    return (
        <TouchableOpacity onPress={onPress} activeOpacity={0.75} accessibilityRole="button" accessibilityState={{ selected: on }}
            style={[styles.chip, on && styles.chipOn]}>
            <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>{label}</Text>
            {caret && <ChevronDown size={14} color={on ? DS.amber : DS.textMid} />}
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    controls: { paddingHorizontal: 16, paddingBottom: 10, gap: 8, width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center' },
    chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    chip: {
        height: 30, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, borderColor: '#475569',
        flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: 200,
    },
    chipOn: { borderColor: 'rgba(251,191,36,0.55)', backgroundColor: 'rgba(251,191,36,0.14)' },
    chipText: { color: DS.textMid, fontSize: 13, fontWeight: '500' },
    chipTextOn: { color: DS.amber, fontWeight: '700' },
    caption: { color: DS.textMuted, fontSize: 12 },
    list: { paddingHorizontal: 16, paddingBottom: 24, gap: 6, width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center' },
    row: {
        flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: DS.surface, borderRadius: 12,
        paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: 'transparent',
    },
    rowMarked: { borderColor: 'rgba(251,191,36,0.55)' },
    pos: { width: 30, color: DS.textMuted, fontSize: 14, fontWeight: '700', textAlign: 'right' },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    name: { color: DS.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
    tag: {
        color: DS.amber, fontSize: 11, fontWeight: '700', backgroundColor: 'rgba(251,191,36,0.14)',
        borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden', maxWidth: 120,
    },
    dep: { color: DS.textMuted, fontSize: 12, marginBottom: 4 },
    track: { height: 6, borderRadius: 3, backgroundColor: DS.bg },
    fill: { height: 6, borderRadius: 3 },
    value: { color: DS.text, fontSize: 15, fontWeight: '700', minWidth: 64, textAlign: 'right' },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center', padding: 24 },
    picker: { backgroundColor: DS.surface, borderRadius: 14, maxHeight: '75%', width: '100%', maxWidth: 420, alignSelf: 'center', paddingVertical: 6 },
    pickRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, minHeight: 46 },
    pickText: { color: DS.text, fontSize: 15 },
});
