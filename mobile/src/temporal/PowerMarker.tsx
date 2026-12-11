import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Zap } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { POWER_COLOR } from './api';

/** «Acá hay luz»: cuadrado verde con rayo (también al centro de la zona verde). */
export function PowerMarkerIcon({ size, iconSize, selected = false }: { size: number; iconSize: number; selected?: boolean }) {
    return (
        <View style={[styles.square, { width: size, height: size, borderRadius: Math.round(size * 0.22) }, selected && styles.selected]}>
            <Zap size={iconSize} color={DS.ink} fill={DS.ink} strokeWidth={2} />
        </View>
    );
}

const styles = StyleSheet.create({
    square: { backgroundColor: POWER_COLOR, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: DS.ink },
    selected: { borderColor: '#FFFFFF', borderWidth: 2 },
});
