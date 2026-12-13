import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CHROME_MAX_FONT_SCALE, DS } from '../components/DesignSystem';
import { useTranslation } from '../i18n';
import { DistrictHours } from './api';
import { LOW_DATA_FILL, PCT_STEPS, pctFill } from './scale';

/** Leyenda de la capa: reemplaza a la de estados mientras está prendida. */
export function PctLegend({ hours, level, style }: { hours: DistrictHours; level: 'district' | 'department'; style?: object }) {
    const { t } = useTranslation();
    return (
        <View style={[styles.box, style]}>
            <Text style={styles.title} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                {t(level === 'district' ? 'districts.legendDistricts' : 'districts.legendDepartments', { hours })}
            </Text>
            {PCT_STEPS.map(s => (
                <View key={s.key} style={styles.item}>
                    <View style={[styles.swatch, { backgroundColor: pctFill(s.min === 0 ? 50 : s.min) }]} />
                    <Text style={styles.text} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t(`districts.step.${s.key}`)}</Text>
                </View>
            ))}
            <View style={styles.item}>
                <View style={[styles.swatch, { backgroundColor: LOW_DATA_FILL }]} />
                <Text style={styles.text} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{t('districts.step.lowData')}</Text>
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    box: {
        position: 'absolute', left: 12, backgroundColor: 'rgba(15,23,42,0.92)', borderRadius: 10,
        borderWidth: 1, borderColor: DS.border, paddingHorizontal: 10, paddingVertical: 8, gap: 4,
    },
    title: { color: DS.textMid, fontSize: 11, fontWeight: '700', marginBottom: 2 },
    item: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    swatch: { width: 14, height: 10, borderRadius: 2, borderWidth: 1, borderColor: 'rgba(148,163,184,0.55)' },
    text: { color: DS.textMuted, fontSize: 11 },
});
