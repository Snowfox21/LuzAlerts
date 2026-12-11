import React from 'react';
import { StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { Clock3, MessageCircle, UsersRound } from 'lucide-react-native';
import { Outage, OutageSource, OutageStatus } from '../api/types';
import { DS, StatusChip } from './DesignSystem';
import { parseApiLocalDate, relativeTime } from '../utils/date';
import { dateLocale, t, useTranslation } from '../i18n';

interface Props {
    outage: Outage;
    onPress?: () => void;
    compact?: boolean;
    /** Tarjeta abierta en el panel de detalle (tablet). */
    selected?: boolean;
}

function formatTime(value?: string) {
    if (!value) return t('time.noSchedule');
    const date = parseApiLocalDate(value);
    if (!date) return value;
    const locale = dateLocale();
    const time = date.toLocaleString(locale, { hour: '2-digit', minute: '2-digit', hour12: false });
    // En inglés el mes va antes del día (December 11); en español y
    // portugués, «11 diciembre» / «11 dezembro» como siempre.
    if (locale === 'en-US') {
        return `${date.toLocaleString(locale, { month: 'long', day: 'numeric' })}, ${time}`;
    }
    const day = date.toLocaleString(locale, { day: '2-digit' });
    const month = date.toLocaleString(locale, { month: 'long' });
    return `${day} ${month}, ${time}`;
}

// Los títulos de ANDE terminan en la fecha: con letra grande entran menos
// palabras por línea, y dos líneas cortarían justo ese dato.
const TITLE_BASE_LINES = 2;

export const OutageCard = ({ outage, onPress, compact = false, selected = false }: Props) => {
    const { fontScale } = useWindowDimensions();
    const { t } = useTranslation();
    const titleLines = Math.ceil(TITLE_BASE_LINES * Math.max(fontScale, 1));
    const isCrowd = outage.source === OutageSource.CROWDSOURCE;
    const timeLabel = outage.status === OutageStatus.PLANNED
        ? formatTime(outage.scheduled_start)
        : relativeTime(outage.created_at);

    return (
        <TouchableOpacity
            onPress={onPress}
            activeOpacity={0.75}
            style={[styles.card, compact && styles.compactCard, selected && styles.selectedCard]}
            accessibilityState={selected ? { selected } : undefined}
        >
            <View style={styles.topRow}>
                <StatusChip status={outage.status} source={outage.source} />
                <Text style={styles.time}>{timeLabel}</Text>
            </View>

            <Text style={styles.title} numberOfLines={titleLines}>
                {outage.title || t('outage.reported')}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
                {outage.barrio || t('outage.zoneUnknown')}
            </Text>

            <View style={styles.metaRow}>
                {outage.scheduled_start || outage.scheduled_end ? (
                    <View style={styles.inlineMeta}>
                        <Clock3 size={13} color={DS.textMuted} />
                        <Text style={styles.metaText}>
                            {formatTime(outage.scheduled_start)}{outage.scheduled_end ? ` - ${formatTime(outage.scheduled_end)}` : ''}
                        </Text>
                    </View>
                ) : (
                    <View />
                )}
                {isCrowd ? (
                    <View style={[styles.reportBadge, styles.metaEnd]}>
                        <UsersRound size={12} color={DS.violetLight} />
                        <Text style={styles.reportBadgeText}>{t('status.neighbor')}</Text>
                    </View>
                ) : (
                    <View style={[styles.inlineMeta, styles.metaEnd]}>
                        <MessageCircle size={13} color={DS.textMuted} />
                        <Text style={styles.metaText}>{t('outage.comments')}</Text>
                    </View>
                )}
            </View>
        </TouchableOpacity>
    );
};

const styles = StyleSheet.create({
    card: {
        backgroundColor: DS.surface,
        borderRadius: 12,
        padding: 16,
        gap: 6,
    },
    compactCard: {
        padding: 14,
    },
    selectedCard: {
        borderWidth: 1,
        borderColor: DS.amber,
        padding: 15,
    },
    // Con letra grande el estado y la hora no entran en una línea: pasan a dos
    // en vez de apretarse y cortar una palabra al medio.
    topRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 4,
        columnGap: 10,
    },
    time: {
        color: DS.textMuted,
        fontSize: 12,
        flexShrink: 1,
    },
    title: {
        color: DS.text,
        fontSize: 15,
        lineHeight: 21,
        fontWeight: '800',
    },
    subtitle: {
        color: DS.textMid,
        fontSize: 13,
    },
    metaRow: {
        minHeight: 22,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 4,
        columnGap: 8,
        marginTop: 2,
    },
    inlineMeta: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        flexShrink: 1,
    },
    // Si baja a otra línea, sigue alineado a la derecha.
    metaEnd: {
        marginLeft: 'auto',
    },
    metaText: {
        color: DS.textMuted,
        fontSize: 12,
        flexShrink: 1,
    },
    reportBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        borderRadius: 8,
        backgroundColor: 'rgba(168,85,247,0.15)',
        paddingHorizontal: 7,
        paddingVertical: 3,
    },
    reportBadgeText: {
        color: DS.violetLight,
        fontSize: 11,
        fontWeight: '700',
    },
});
