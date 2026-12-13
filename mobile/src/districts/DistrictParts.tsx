import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Zap } from 'lucide-react-native';
import { CHROME_MAX_FONT_SCALE, DS } from '../components/DesignSystem';
import { HAZARD_BG, HAZARD_COLOR } from '../hazards/api';
import { useTranslation } from '../i18n';
import { DISTRICT_HOURS, DistrictHours, DistrictNow } from './api';
import { formatPct, pctColor } from './scale';

/** Piezas que comparten la tarjeta de arriba, la hoja del distrito y su pantalla. */

export function PeriodChips({ value, onChange, small }: {
    value: DistrictHours;
    onChange: (h: DistrictHours) => void;
    small?: boolean;
}) {
    const { t } = useTranslation();
    return (
        <View style={styles.chips} accessibilityRole="radiogroup">
            {DISTRICT_HOURS.map(h => {
                const on = h === value;
                return (
                    <TouchableOpacity
                        key={h}
                        onPress={() => onChange(h)}
                        activeOpacity={0.75}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={t('districts.periodA11y', { count: h })}
                        hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
                        style={[styles.chip, small && styles.chipSmall, on && styles.chipOn]}
                    >
                        <Text maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}
                            style={[styles.chipText, small && styles.chipTextSmall, on && styles.chipTextOn]}>
                            {t('districts.period', { hours: h })}
                        </Text>
                    </TouchableOpacity>
                );
            })}
        </View>
    );
}

function Pill({ label, color, bg }: { label: string; color: string; bg: string }) {
    return (
        <View style={[styles.pill, { backgroundColor: bg }]}>
            <View style={[styles.pillDot, { backgroundColor: color }]} />
            <Text style={[styles.pillText, { color }]} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{label}</Text>
        </View>
    );
}

/** Lo que pasa ahora dentro del distrito. Solo las pastillas con algo. */
export function NowPills({ now }: { now: DistrictNow }) {
    const { t } = useTranslation();
    const total = now.active + now.planned + now.reports + now.hazards;
    if (total === 0) {
        return (
            <View style={styles.clearRow}>
                <Zap size={14} color={DS.greenLight} />
                <Text style={styles.clearText} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('nearby.allClear')}</Text>
            </View>
        );
    }
    return (
        <View style={styles.pills}>
            {now.active > 0 && <Pill label={t('nearby.active', { count: now.active })} color={DS.redLight} bg="rgba(239,68,68,0.14)" />}
            {now.planned > 0 && <Pill label={t('nearby.planned', { count: now.planned })} color={DS.amber} bg="rgba(251,191,36,0.14)" />}
            {now.reports > 0 && <Pill label={t('nearby.report', { count: now.reports })} color={DS.violetLight} bg="rgba(168,85,247,0.14)" />}
            {now.hazards > 0 && <Pill label={t('nearby.hazardCount', { count: now.hazards })} color={HAZARD_COLOR} bg={HAZARD_BG} />}
        </View>
    );
}

/** Tres cifras del período: % con luz, cortes, vecinos con · sin luz. */
export function PeriodStats({ pct, outages, hayLuz, sinLuz, hours }: {
    pct: number | null;
    outages: number | null;
    hayLuz: number | null;
    sinLuz: number | null;
    hours: DistrictHours;
}) {
    const { t } = useTranslation();
    const dash = '—';
    return (
        <View style={styles.stats}>
            <View style={{ flex: 1.1 }}>
                <Text style={[styles.big, pct != null && { color: pctColor(pct) }]} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                    {pct == null ? dash : formatPct(pct)}
                </Text>
                <Text style={styles.small} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('districts.withPowerIn', { hours })}</Text>
            </View>
            <View style={styles.sep} />
            <View style={{ flex: 0.8 }}>
                <Text style={styles.big} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{outages ?? dash}</Text>
                <Text style={styles.small} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('districts.outagesWord', { count: outages ?? 0 })}</Text>
            </View>
            <View style={styles.sep} />
            <View style={{ flex: 1.1 }}>
                <Text style={styles.big} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                    <Text style={{ color: DS.greenLight }}>{hayLuz ?? dash}</Text>
                    <Text style={styles.dot}> · </Text>
                    <Text style={{ color: DS.redLight }}>{sinLuz ?? dash}</Text>
                </Text>
                <Text style={styles.small} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('districts.neighbors')}</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
    chip: {
        height: 30, paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, borderColor: '#475569',
        alignItems: 'center', justifyContent: 'center',
    },
    chipSmall: { height: 26, paddingHorizontal: 10, borderRadius: 13 },
    chipOn: { borderColor: 'rgba(251,191,36,0.55)', backgroundColor: 'rgba(251,191,36,0.14)' },
    chipText: { color: DS.textMid, fontSize: 13, fontWeight: '500' },
    chipTextSmall: { fontSize: 12 },
    chipTextOn: { color: DS.amber, fontWeight: '700' },
    pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 24, paddingHorizontal: 8, borderRadius: 12 },
    pillDot: { width: 7, height: 7, borderRadius: 4 },
    pillText: { fontSize: 12, fontWeight: '700' },
    clearRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    clearText: { color: DS.greenLight, fontSize: 13, fontWeight: '600' },
    stats: { flexDirection: 'row', alignItems: 'stretch', gap: 8 },
    sep: { width: 1, backgroundColor: DS.border },
    big: { color: DS.text, fontSize: 22, fontWeight: '700', lineHeight: 26 },
    small: { color: DS.textMuted, fontSize: 12 },
    dot: { color: DS.textMuted, fontSize: 16 },
});
