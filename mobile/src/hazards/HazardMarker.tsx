import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Zap } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { HAZARD_COLOR } from './api';

/** Marcador de avería: el mismo cuadrado que los cortes, naranja y con rayo. */
export function HazardMarkerIcon({ size, iconSize, selected = false }: { size: number; iconSize: number; selected?: boolean }) {
    return (
        <View style={[styles.square, { width: size, height: size, borderRadius: Math.round(size * 0.22) },
            selected && styles.selected]}>
            <Zap size={iconSize} color={DS.ink} fill={DS.ink} strokeWidth={2} />
        </View>
    );
}

const styles = StyleSheet.create({
    square: {
        backgroundColor: HAZARD_COLOR,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1.5,
        borderColor: DS.ink,
    },
    selected: {
        borderColor: '#FFFFFF',
        borderWidth: 2,
    },
});
