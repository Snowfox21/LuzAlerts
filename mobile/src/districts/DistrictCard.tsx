import React, { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { useTranslation } from '../i18n';
import { DistrictHours, DistrictRef, DistrictStats, fetchDistrictStats } from './api';
import { NowPills, PeriodChips, PeriodStats } from './DistrictParts';

/** Hoja de abajo al tocar un distrito con la capa prendida. */
export function DistrictCard({ district, tag, hours, refreshTick = 0, onHoursChange, onOpenStats, onOpenRanking }: {
    district: DistrictRef;
    /** «Mi zona» u otro lugar tuyo en este distrito. */
    tag?: string | null;
    hours: DistrictHours;
    /** Cambia cuando el mapa recarga sus datos (cada 5 min y al volver a la app). */
    refreshTick?: number;
    onHoursChange: (h: DistrictHours) => void;
    onOpenStats: () => void;
    onOpenRanking: () => void;
}) {
    const { t } = useTranslation();
    const [stats, setStats] = useState<DistrictStats | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let alive = true;
        setFailed(false);
        fetchDistrictStats(district.id, hours)
            .then(s => { if (alive) setStats(s); })
            .catch(() => { if (alive) setFailed(true); });
        return () => { alive = false; };
    }, [district.id, hours, refreshTick]);

    const s = stats && stats.id === district.id && stats.hours === hours ? stats : null;
    return (
        <View style={styles.body}>
            <View style={styles.titleRow}>
                <Text style={styles.name}>{district.name}</Text>
                <Text style={styles.dep} numberOfLines={1}>{district.department.name}</Text>
                {tag ? <Text style={styles.tag} numberOfLines={1}>{tag}</Text> : null}
            </View>
            {s ? <NowPills now={s.now} /> : failed ? (
                <Text style={styles.error}>{t('districts.loadError')}</Text>
            ) : <ActivityIndicator color={DS.amber} style={{ alignSelf: 'flex-start' }} />}
            <PeriodChips value={hours} onChange={onHoursChange} small />
            <PeriodStats pct={s?.pct_powered ?? null} outages={s?.outages ?? null}
                hayLuz={s?.reports_hay_luz ?? null} sinLuz={s?.reports_sin_luz ?? null} hours={hours} />
            <TouchableOpacity style={styles.button} onPress={onOpenStats} activeOpacity={0.85} accessibilityRole="button">
                <Text style={styles.buttonText}>{t('districts.seeStats')}</Text>
                <ChevronRight size={16} color={DS.ink} />
            </TouchableOpacity>
            <TouchableOpacity onPress={onOpenRanking} accessibilityRole="link" hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={styles.rankingLink}>
                <Text style={styles.rankingText}>{t('districts.rankingTitle')}</Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    body: { gap: 10, paddingBottom: 4 },
    titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
    name: { color: DS.text, fontSize: 19, fontWeight: '700' },
    dep: { color: DS.textMid, fontSize: 14, flex: 1 },
    tag: {
        color: DS.amber, fontSize: 12, fontWeight: '700', backgroundColor: 'rgba(251,191,36,0.14)',
        borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden', maxWidth: 140,
    },
    error: { color: DS.textMuted, fontSize: 13 },
    button: {
        height: 44, borderRadius: 8, backgroundColor: DS.amber, flexDirection: 'row',
        alignItems: 'center', justifyContent: 'center', gap: 6,
    },
    buttonText: { color: DS.ink, fontSize: 14, fontWeight: '700' },
    rankingLink: { alignSelf: 'center', paddingVertical: 4 },
    rankingText: { color: DS.amber, fontSize: 14, fontWeight: '600' },
});
