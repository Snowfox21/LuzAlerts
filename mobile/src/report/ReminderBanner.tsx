import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CheckCircle2, Clock3 } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';

/**
 * Recordatorio en el reporte propio antes de que venza: «¿Sigue sin luz?».
 * Especificación: docs/design/modo-temporal.md (12 h desde la última confirmación).
 */
export function ReminderBanner({ onYes, onNo, busy = false, hours, hoursLeft, hayLuz = false }: {
    onYes: () => void;
    onNo: () => void;
    busy?: boolean;
    hours: number;
    hoursLeft: number;
    /** Reporte «acá hay luz»: las preguntas van al revés. */
    hayLuz?: boolean;
}) {
    const title = hayLuz ? '¿Sigue habiendo luz?' : '¿Sigue sin luz?';
    return (
        <View style={styles.banner} accessibilityRole="summary" accessibilityLabel={title}>
            <View style={styles.row}>
                <Clock3 size={20} color={DS.amber} />
                <View style={styles.texts}>
                    <Text style={styles.title}>{title}</Text>
                    <Text style={styles.body}>
                        {hayLuz ? `Marcaste que había luz hace ${hours} h.` : `Reportaste este corte hace ${hours} h.`} Si nadie lo confirma, en {hoursLeft <= 1 ? '1 h' : `${hoursLeft} h`} se quita del mapa.
                    </Text>
                </View>
            </View>
            <View style={styles.buttons}>
                <TouchableOpacity
                    style={[styles.button, styles.yes]}
                    onPress={onYes}
                    disabled={busy}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                >
                    {busy ? <ActivityIndicator color={DS.ink} /> : <Text style={styles.yesText}>{hayLuz ? 'Ya no hay luz' : 'Sí, ya volvió'}</Text>}
                </TouchableOpacity>
                <TouchableOpacity
                    style={[styles.button, styles.no]}
                    onPress={onNo}
                    disabled={busy}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                >
                    <Text style={styles.noText}>{hayLuz ? 'Sí, sigue habiendo' : 'Sigo sin luz'}</Text>
                </TouchableOpacity>
            </View>
        </View>
    );
}

/** Confirmación después de "Sí, ya volvió". */
export function ReminderClosedNotice() {
    return (
        <View style={styles.closed} accessibilityRole="alert">
            <CheckCircle2 size={18} color={DS.greenLight} />
            <Text style={styles.closedText}>Listo, cerramos tu reporte. ¡Gracias por avisar!</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    banner: {
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(251,191,36,0.35)',
        backgroundColor: 'rgba(251,191,36,0.08)',
        padding: 14,
        gap: 12,
    },
    row: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
    },
    texts: {
        flex: 1,
        gap: 4,
    },
    title: {
        color: DS.text,
        fontSize: 16,
        fontWeight: '800',
    },
    body: {
        color: DS.textMid,
        fontSize: 14,
        lineHeight: 20,
    },
    buttons: {
        flexDirection: 'row',
        gap: 10,
    },
    button: {
        flex: 1,
        minHeight: 44,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    yes: {
        backgroundColor: DS.amber,
    },
    yesText: {
        color: DS.ink,
        fontSize: 14,
        fontWeight: '800',
    },
    no: {
        borderWidth: 1,
        borderColor: DS.border,
    },
    noText: {
        color: DS.textMid,
        fontSize: 14,
        fontWeight: '700',
    },
    closed: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: 'rgba(74,222,128,0.35)',
        backgroundColor: 'rgba(34,197,94,0.12)',
        padding: 14,
    },
    closedText: {
        flex: 1,
        color: DS.text,
        fontSize: 14,
        fontWeight: '700',
        lineHeight: 20,
    },
});
