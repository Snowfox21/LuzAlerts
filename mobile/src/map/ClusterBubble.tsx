import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { DS } from '../components/DesignSystem';
import { HAZARD_COLOR } from '../hazards/api';
import { POWER_COLOR } from '../temporal/api';
import { ClusterKind, MarkerCluster, ringQuarters } from './cluster';

/** Colores del anillo: los mismos que los marcadores sueltos. */
export const CLUSTER_COLOR: Record<ClusterKind, string> = {
    active: DS.red,
    planned: DS.amber,
    crowd: DS.violetLight,
    hazard: HAZARD_COLOR,
    power: POWER_COLOR,
};

/**
 * Burbuja de un grupo (docs/design/agrupar-marcadores.md): el total en el
 * centro y un anillo de cuatro cuartos repartido por tipo.
 */
export function ClusterBubble({ cluster, size }: { cluster: MarkerCluster; size: number }) {
    const q = ringQuarters(cluster.kinds);
    const color = (i: number) => CLUSTER_COLOR[q[i] ?? q[0] ?? 'crowd'];
    const ring = Math.max(3, Math.round(size * 0.13));
    return (
        <View
            style={[styles.bubble, {
                width: size, height: size, borderRadius: size / 2, borderWidth: ring,
                borderTopColor: color(0), borderRightColor: color(1), borderBottomColor: color(2), borderLeftColor: color(3),
            }]}
        >
            <Text style={[styles.count, { fontSize: cluster.count > 99 ? size * 0.3 : size * 0.38 }]} allowFontScaling={false}>
                {cluster.count > 999 ? '999+' : cluster.count}
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    bubble: { backgroundColor: DS.bg, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: '45deg' }] },
    count: { color: DS.text, fontWeight: '700', transform: [{ rotate: '-45deg' }] },
});
