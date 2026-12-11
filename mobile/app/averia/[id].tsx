import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Map as MapIcon } from 'lucide-react-native';
import { DS } from '../../src/components/DesignSystem';
import { getHazard, Hazard } from '../../src/hazards/api';
import { HazardCard } from '../../src/hazards/HazardCard';
import { useTranslation } from '../../src/i18n';

/** Una avería publicada (se abre desde el push «Tu aviso está en el mapa»). */
export default function HazardScreen() {
    const { id } = useLocalSearchParams<{ id: string }>();
    const router = useRouter();
    const { top, bottom } = useSafeAreaInsets();
    const { t } = useTranslation();
    const [hazard, setHazard] = useState<Hazard | null>(null);
    const [missing, setMissing] = useState(false);

    useEffect(() => {
        const n = Number(id);
        if (!Number.isInteger(n)) { setMissing(true); return; }
        getHazard(n).then(setHazard).catch(() => setMissing(true));
    }, [id]);

    return (
        <View style={[styles.screen, { paddingTop: top }]}>
            <Stack.Screen options={{ headerShown: false }} />
            <View style={styles.header}>
                <TouchableOpacity onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} style={styles.headerBtn} accessibilityLabel={t('common.back')}>
                    <ArrowLeft size={22} color={DS.text} />
                </TouchableOpacity>
                <Text style={styles.headerTitle}>{t('hazardScreen.title')}</Text>
            </View>
            {hazard ? (
                <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom + 16 }]}>
                    <HazardCard hazard={hazard} onChange={setHazard} large />
                    <TouchableOpacity
                        style={styles.mapBtn}
                        onPress={() => router.replace(`/(tabs)?focusLat=${hazard.latitude}&focusLon=${hazard.longitude}`)}
                    >
                        <MapIcon size={17} color={DS.textMid} />
                        <Text style={styles.mapBtnText}>{t('hazardScreen.viewOnMap')}</Text>
                    </TouchableOpacity>
                </ScrollView>
            ) : missing ? (
                <View style={styles.center}>
                    <Text style={styles.missingTitle}>{t('hazardScreen.missingTitle')}</Text>
                    <Text style={styles.missingText}>{t('hazardScreen.missingText')}</Text>
                </View>
            ) : (
                <View style={styles.center}><ActivityIndicator color={DS.amber} size="large" /></View>
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { color: DS.text, fontSize: 19, fontWeight: '600' },
    body: { paddingHorizontal: 16, gap: 14, maxWidth: 560, width: '100%', alignSelf: 'center' },
    mapBtn: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: DS.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    mapBtnText: { color: DS.text, fontSize: 15, fontWeight: '600' },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 32 },
    missingTitle: { color: DS.text, fontSize: 18, fontWeight: '800', textAlign: 'center' },
    missingText: { color: DS.textMid, fontSize: 14, textAlign: 'center' },
});
