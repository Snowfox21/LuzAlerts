import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { DS } from '../components/DesignSystem';
import { useTranslation } from '../i18n';
import { refreshMyMessages } from './api';

/** Mis mensajes sin conexión al abrir: el aviso y un botón para volver a pedir (respuestas.md). */
export function LoadFailed() {
    const { t } = useTranslation();
    return (
        <View style={styles.wrap}>
            <Text style={styles.text}>{t('messages.loadFailed')}</Text>
            <TouchableOpacity style={styles.retry} onPress={() => { refreshMyMessages(); }} accessibilityRole="button">
                <Text style={styles.retryText}>{t('messages.retry')}</Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { alignItems: 'center', gap: 16, marginTop: 40, paddingHorizontal: 24 },
    text: { color: DS.textMuted, fontSize: 14, textAlign: 'center' },
    retry: { height: 44, paddingHorizontal: 20, borderRadius: 12, borderWidth: 1, borderColor: DS.amber, justifyContent: 'center' },
    retryText: { color: DS.amber, fontSize: 15, fontWeight: '700' },
});
