import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Sun, Users, Zap } from 'lucide-react-native';
import { DS } from '../src/components/DesignSystem';
import { fetchGoodNews, GoodNewsHours, GoodNewsItem, GoodNewsKind, placesCount } from '../src/good/api';
import { formatDuration } from '../src/districts/format';
import { relativeTime } from '../src/utils/date';
import { useTranslation } from '../src/i18n';

/** Buenas noticias: dónde volvió la luz (docs/design/buenas-noticias.md). */
const ICONS: Record<GoodNewsKind, typeof Sun> = {
    restored: Zap,
    hay_luz: Users,
    power_zone: Sun,
};

const TABS: { hours: GoodNewsHours; key: 'good.lastHour' | 'good.today' }[] = [
    { hours: 1, key: 'good.lastHour' },
    { hours: 24, key: 'good.today' },
];

function itemTitle(item: GoodNewsItem, t: ReturnType<typeof useTranslation>['t']): string {
    const place = item.place || item.city || t('good.somePlace');
    if (item.kind === 'restored') return t('good.titleRestored', { place });
    if (item.kind === 'hay_luz') return t('good.titleNeighbors', { count: item.count ?? 1, place });
    return t('good.titlePowerZone', { place });
}

function itemSub(item: GoodNewsItem, t: ReturnType<typeof useTranslation>['t']): string {
    let detail: string;
    if (item.kind === 'restored') {
        detail = item.minutes ? t('good.restoredAfter', { time: formatDuration(item.minutes) }) : t('good.restored');
    } else if (item.kind === 'hay_luz') {
        detail = t('good.neighborsDetail');
    } else {
        detail = t('good.powerZone');
    }
    return [item.place ? item.city : null, detail].filter(Boolean).join(' · ');
}

function Row({ item, first, onPress }: { item: GoodNewsItem; first: boolean; onPress?: () => void }) {
    const { t } = useTranslation();
    const Icon = ICONS[item.kind];
    return (
        <TouchableOpacity
            style={[styles.row, !first && styles.rowBorder]}
            onPress={onPress}
            disabled={!onPress}
            activeOpacity={0.8}
            accessibilityRole={onPress ? 'button' : undefined}
        >
            <View style={styles.icon}><Icon size={16} color={DS.greenLight} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={styles.name} numberOfLines={2}>{itemTitle(item, t)}</Text>
                <Text style={styles.sub} numberOfLines={2}>{itemSub(item, t)}</Text>
            </View>
            <Text style={styles.time}>{relativeTime(item.at)}</Text>
        </TouchableOpacity>
    );
}

export default function GoodNewsScreen() {
    const { t } = useTranslation();
    const router = useRouter();
    const { top, bottom } = useSafeAreaInsets();
    const [hours, setHours] = useState<GoodNewsHours>(1);
    const [items, setItems] = useState<GoodNewsItem[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/list'));

    // La pestaña elegida ahora: una respuesta de la pestaña anterior que llega tarde no pisa la lista.
    const current = useRef<GoodNewsHours>(hours);
    current.current = hours;

    const load = useCallback((h: GoodNewsHours) => {
        setFailed(false);
        return fetchGoodNews(h)
            .then(res => { if (current.current === h) setItems(res.items); })
            .catch(() => { if (current.current === h) setFailed(true); })
            .finally(() => { if (current.current === h) setRefreshing(false); });
    }, []);

    useEffect(() => {
        setItems(null);
        load(hours);
    }, [hours, load]);

    const openOnMap = (item: GoodNewsItem) => router.push({
        pathname: '/(tabs)',
        params: { focusLat: String(item.latitude), focusLon: String(item.longitude) },
    });

    return (
        <View style={[styles.screen, { paddingTop: top }]}>
            <Stack.Screen options={{ headerShown: false }} />
            <View style={styles.header}>
                <TouchableOpacity onPress={back} style={styles.headerBtn} accessibilityLabel={t('common.back')}><ArrowLeft size={22} color={DS.text} /></TouchableOpacity>
                <Text style={styles.headerTitle}>{t('good.title')}</Text>
            </View>
            <View style={styles.tabs}>
                {TABS.map(tab => {
                    const active = tab.hours === hours;
                    return (
                        <TouchableOpacity key={tab.hours} style={[styles.tab, active && styles.tabActive]} onPress={() => setHours(tab.hours)}
                            accessibilityRole="tab" accessibilityState={{ selected: active }}>
                            <Text style={[styles.tabText, active && styles.tabTextActive]}>{t(tab.key)}</Text>
                        </TouchableOpacity>
                    );
                })}
            </View>
            <ScrollView
                contentContainerStyle={[styles.body, { paddingBottom: bottom + 16 }]}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(hours); }} tintColor={DS.greenLight} />}
            >
                {items == null && !failed && <ActivityIndicator color={DS.greenLight} style={{ marginTop: 24 }} />}
                {failed && items == null && (
                    <View style={styles.group}>
                        <Text style={styles.sub}>{t('good.loadError')}</Text>
                        <TouchableOpacity onPress={() => load(hours)} accessibilityRole="button" style={{ paddingVertical: 10 }}>
                            <Text style={styles.retry}>{t('districts.retry')}</Text>
                        </TouchableOpacity>
                    </View>
                )}
                {items != null && items.length > 0 && (
                    <>
                        <View style={styles.summary}>
                            <Zap size={20} color={DS.greenLight} />
                            <Text style={styles.summaryText}>
                                {t(hours === 1 ? 'good.summaryHour' : 'good.summaryDay', { count: placesCount(items) })}
                            </Text>
                        </View>
                        <View style={styles.group}>
                            {items.map((item, i) => (
                                <Row key={`${item.kind}:${item.place}:${item.at}:${i}`} item={item} first={i === 0}
                                    onPress={item.latitude != null && item.longitude != null ? () => openOnMap(item) : undefined} />
                            ))}
                        </View>
                    </>
                )}
                {items != null && items.length === 0 && (
                    <View style={styles.empty}>
                        <Text style={styles.emptyTitle}>{t(hours === 1 ? 'good.emptyHour' : 'good.emptyDay')}</Text>
                        <Text style={styles.sub}>{t('good.emptyBody')}</Text>
                    </View>
                )}
                <Text style={styles.note}>{t('good.note')}</Text>
            </ScrollView>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { color: DS.text, fontSize: 19, fontWeight: '600' },
    tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
    tab: { flex: 1, minHeight: 36, borderRadius: 18, borderWidth: 1, borderColor: '#475569', alignItems: 'center', justifyContent: 'center' },
    tabActive: { backgroundColor: 'rgba(74,222,128,0.16)', borderColor: DS.greenLight },
    tabText: { color: DS.textMid, fontSize: 14, fontWeight: '600' },
    tabTextActive: { color: DS.greenLight },
    body: { paddingHorizontal: 16, gap: 10, maxWidth: 560, width: '100%', alignSelf: 'center' },
    summary: { flexDirection: 'row', gap: 10, alignItems: 'center', backgroundColor: 'rgba(74,222,128,0.12)', borderWidth: 1, borderColor: 'rgba(74,222,128,0.35)', borderRadius: 12, padding: 12 },
    summaryText: { flex: 1, color: DS.text, fontSize: 15, fontWeight: '600' },
    group: { backgroundColor: DS.surface, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 2 },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 11, minHeight: 56 },
    rowBorder: { borderTopWidth: 1, borderTopColor: DS.border },
    icon: { width: 34, height: 34, borderRadius: 17, backgroundColor: 'rgba(74,222,128,0.12)', alignItems: 'center', justifyContent: 'center' },
    name: { color: DS.text, fontSize: 14, fontWeight: '600', lineHeight: 19 },
    sub: { color: DS.textMuted, fontSize: 12, lineHeight: 16 },
    time: { color: DS.textMuted, fontSize: 11, alignSelf: 'flex-start', marginTop: 2 },
    retry: { color: DS.amber, fontSize: 14, fontWeight: '600' },
    empty: { backgroundColor: DS.surface, borderRadius: 12, padding: 16, gap: 6 },
    emptyTitle: { color: DS.text, fontSize: 15, fontWeight: '600' },
    note: { color: DS.textMuted, fontSize: 12, lineHeight: 16 },
});
