import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, AppState, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { BellRing } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { registerDevice } from '../hooks/useDeviceSetup';
import { clearPermissionsDeferred } from '../utils/permissionsDeferred';

/**
 * Ajustes (teléfono): solo aparece si las notificaciones no están permitidas,
 * por ejemplo después de «Ahora no» en el onboarding. Al tocar, pide el permiso
 * y registra el token; si el sistema ya no deja preguntar, abre los ajustes del
 * teléfono.
 */
export function NativePushRow() {
    const [state, setState] = useState<'granted' | 'ask' | 'blocked' | null>(null);
    const [busy, setBusy] = useState(false);

    const refresh = useCallback(async () => {
        const p = await Notifications.getPermissionsAsync();
        const next = p.status === 'granted' ? 'granted' : p.canAskAgain ? 'ask' : 'blocked';
        setState(prev => {
            // Lo habilitó en los ajustes del teléfono y volvió: se registra el token ya,
            // sin esperar a reiniciar la app.
            if (next === 'granted' && prev !== null && prev !== 'granted') registerDevice();
            return next;
        });
    }, []);

    useEffect(() => {
        refresh().catch(() => {});
        // Puede haberlo cambiado en los ajustes del teléfono.
        const sub = AppState.addEventListener('change', s => { if (s === 'active') refresh().catch(() => {}); });
        return () => sub.remove();
    }, [refresh]);

    if (state === null || state === 'granted') return null;

    const onPress = async () => {
        if (state === 'blocked') { Linking.openSettings().catch(() => {}); return; }
        setBusy(true);
        try {
            await clearPermissionsDeferred();
            const p = await Notifications.requestPermissionsAsync();
            if (p.status === 'granted') await registerDevice();
            await refresh();
        } finally {
            setBusy(false);
        }
    };

    return (
        <TouchableOpacity style={styles.row} onPress={onPress} disabled={busy} activeOpacity={0.7} accessibilityRole="button">
            <BellRing size={20} color={state === 'blocked' ? DS.redLight : DS.amber} />
            <View style={styles.text}>
                <Text style={styles.label}>{state === 'blocked' ? 'Notificaciones bloqueadas' : 'Activar notificaciones'}</Text>
                <Text style={styles.sub}>
                    {state === 'blocked'
                        ? 'Tocá para abrir los ajustes del teléfono y permitirlas.'
                        : 'Tocá para recibir avisos de cortes cerca tuyo.'}
                </Text>
            </View>
            {busy ? <ActivityIndicator size="small" color={DS.amber} /> : null}
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    row: {
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: DS.border,
    },
    text: {
        flex: 1,
    },
    label: {
        color: DS.text,
        fontSize: 15,
    },
    sub: {
        color: DS.textMuted,
        fontSize: 12,
        lineHeight: 17,
        marginTop: 2,
    },
});
