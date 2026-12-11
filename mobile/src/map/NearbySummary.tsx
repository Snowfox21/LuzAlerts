import React from 'react';
import { LayoutChangeEvent, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { ChevronRight, MapPin, Zap } from 'lucide-react-native';
import { Outage, OutageStatus } from '../api/types';
import apiClient from '../api/client';
import { CHROME_MAX_FONT_SCALE, DS } from '../components/DesignSystem';
import { distanceMeters } from '../utils/geo';
import { HAZARD_BG, HAZARD_COLOR } from '../hazards/api';
import { useTranslation } from '../i18n';

/**
 * Resumen «Cerca tuyo» arriba del mapa: cuántos cortes activos, programados y
 * reportes de vecinos abiertos hay a menos de NEARBY_RADIUS_M de tu ubicación.
 * Se cuenta por radio (la ANDE no siempre manda el barrio, o lo escribe
 * distinto); el nombre del barrio o la ciudad es solo la etiqueta.
 * Especificación: docs/design/filtro-y-resumen-mapa.md.
 */
export const NEARBY_RADIUS_M = 2000;

export interface NearbyCounts {
    active: number;
    planned: number;
    reports: number;
    averias: number;
}

/**
 * Cuenta con datos pedidos por radio al backend: las listas generales del mapa
 * traen solo las 200 filas más nuevas del país, y filtrar eso por distancia
 * podía perder los cortes cercanos más viejos.
 */
export async function fetchNearbyCounts(latitude: number, longitude: number): Promise<NearbyCounts> {
    const [outages, reports] = await Promise.all([
        apiClient.get<Outage[]>('/outages/', { params: { lat: latitude, lon: longitude, radius_m: NEARBY_RADIUS_M } }),
        apiClient.get<unknown[]>('/reports/', { params: { latitude, longitude, radius_m: NEARBY_RADIUS_M } }),
    ]);
    const counts: NearbyCounts = { active: 0, planned: 0, reports: (reports.data || []).length, averias: 0 };
    for (const o of outages.data || []) {
        if (o.status === OutageStatus.ACTIVE) counts.active += 1;
        else if (o.status === OutageStatus.PLANNED) counts.planned += 1;
    }
    return counts;
}

/** Averías a menos de NEARBY_RADIUS_M. /hazards/ trae todas las visibles (sin límite). */
export function countHazardsNearby(latitude: number, longitude: number, hazards: { latitude: number; longitude: number }[]): number {
    return hazards.filter(h => distanceMeters(latitude, longitude, h.latitude, h.longitude) <= NEARBY_RADIUS_M).length;
}

function Pill({ label, color, bg }: { label: string; color: string; bg: string }) {
    return (
        <View style={[styles.pill, { backgroundColor: bg }]}>
            <View style={[styles.pillDot, { backgroundColor: color }]} />
            <Text style={[styles.pillText, { color }]} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                {label}
            </Text>
        </View>
    );
}

export function NearbySummary({ place, counts, onPress, style, onLayout }: {
    place: string | null;
    counts: NearbyCounts;
    onPress: () => void;
    style?: object;
    onLayout?: (e: LayoutChangeEvent) => void;
}) {
    const { t } = useTranslation();
    const total = counts.active + counts.planned + counts.reports + counts.averias;
    return (
        <TouchableOpacity activeOpacity={0.85} onPress={onPress} onLayout={onLayout} style={[styles.card, style]} accessibilityRole="button"
            accessibilityLabel={t('nearby.a11y', { place: place ? `, ${place}` : '', active: counts.active, planned: counts.planned, reports: counts.reports, hazards: counts.averias })}>
            <View style={styles.header}>
                <MapPin size={14} color={DS.amber} />
                <Text style={styles.kicker} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('nearby.label')}</Text>
                <Text style={styles.place} numberOfLines={1} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{place ?? ''}</Text>
                <ChevronRight size={14} color={DS.textMuted} />
            </View>
            {total === 0 ? (
                <View style={styles.emptyRow}>
                    <Zap size={14} color={DS.greenLight} />
                    <Text style={styles.emptyText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('nearby.allClear')}</Text>
                </View>
            ) : (
                <View style={styles.pills}>
                    <Pill label={t('nearby.active', { count: counts.active })} color={DS.redLight} bg="rgba(239,68,68,0.14)" />
                    <Pill label={t('nearby.planned', { count: counts.planned })} color={DS.amber} bg="rgba(251,191,36,0.14)" />
                    <Pill label={t('nearby.report', { count: counts.reports })} color={DS.violetLight} bg="rgba(168,85,247,0.14)" />
                    {/* La de averías solo si hay alguna (docs/design/averia.md) */}
                    {counts.averias > 0 && (
                        <Pill label={t('nearby.hazardCount', { count: counts.averias })} color={HAZARD_COLOR} bg={HAZARD_BG} />
                    )}
                </View>
            )}
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    card: {
        backgroundColor: 'rgba(15,23,42,0.92)',
        borderWidth: 1,
        borderColor: DS.border,
        borderRadius: 14,
        paddingHorizontal: 12,
        paddingVertical: 10,
        gap: 8,
    },
    header: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    kicker: { color: DS.textMuted, fontSize: 11, fontWeight: '600', letterSpacing: 0.4 },
    place: { flex: 1, color: DS.text, fontSize: 13, fontWeight: '700' },
    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 26, paddingHorizontal: 9, borderRadius: 13 },
    pillDot: { width: 7, height: 7, borderRadius: 4 },
    pillText: { fontSize: 12, fontWeight: '700' },
    emptyRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    emptyText: { color: DS.greenLight, fontSize: 13, fontWeight: '600' },
});
