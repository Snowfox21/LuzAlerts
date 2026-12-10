import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';

/** «No te acerques…» — va en toda pantalla de averías (docs/design/averia.md). */
export function DangerNote({ compact = false }: { compact?: boolean }) {
    return (
        <View style={[styles.box, compact && styles.compact]} accessibilityRole="alert">
            <AlertTriangle size={18} color={DS.redLight} />
            <Text style={styles.text}>
                <Text style={styles.bold}>No te acerques.</Text> Un cable caído puede tener corriente aunque no haya luz. Si hay peligro, llamá al <Text style={styles.bold}>160</Text>.
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    box: {
        flexDirection: 'row',
        gap: 10,
        alignItems: 'flex-start',
        backgroundColor: 'rgba(239,68,68,0.10)',
        borderLeftWidth: 4,
        borderLeftColor: DS.red,
        borderRadius: 10,
        paddingVertical: 12,
        paddingHorizontal: 14,
    },
    compact: { paddingVertical: 10, paddingHorizontal: 12 },
    text: { flex: 1, color: DS.text, fontSize: 13, lineHeight: 19 },
    bold: { fontWeight: '800' },
});
