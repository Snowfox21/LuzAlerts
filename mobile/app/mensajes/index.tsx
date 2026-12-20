import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft } from 'lucide-react-native';
import { DS } from '../../src/components/DesignSystem';
import { FeedbackThread, refreshMyMessages, useMyMessages } from '../../src/feedback/api';
import { kindLabel } from '../../src/feedback/kinds';
import { LoadFailed } from '../../src/feedback/LoadFailed';
import { useTranslation } from '../../src/i18n';
import { relativeTime } from '../../src/utils/date';

/** Ajustes → Mis mensajes (docs/design/respuestas.md). */
export default function MyMessagesScreen() {
    const { t } = useTranslation();
    const router = useRouter();
    const { top, bottom } = useSafeAreaInsets();
    const { loaded, failed, threads } = useMyMessages();
    const [refreshing, setRefreshing] = useState(false);
    const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'));

    useFocusEffect(useCallback(() => { refreshMyMessages(); }, []));

    const onRefresh = async () => {
        setRefreshing(true);
        await refreshMyMessages();
        setRefreshing(false);
    };

    const last = (th: FeedbackThread) => th.replies.length ? th.replies[th.replies.length - 1].text : th.text;
    const status = (th: FeedbackThread) => th.unread > 0 ? t('messages.statusNew')
        : th.status === 'answered' ? t('messages.statusAnswered') : t('messages.statusWaiting');

    return (
        <View style={[styles.screen, { paddingTop: top }]}>
            <Stack.Screen options={{ headerShown: false }} />
            <View style={styles.header}>
                <TouchableOpacity onPress={back} style={styles.headerBtn} accessibilityLabel={t('common.back')}><ArrowLeft size={22} color={DS.text} /></TouchableOpacity>
                <Text style={styles.headerTitle}>{t('messages.title')}</Text>
            </View>
            {!loaded ? (
                failed ? <LoadFailed /> : <ActivityIndicator color={DS.amber} style={{ marginTop: 40 }} />
            ) : (
                <FlatList
                    data={threads}
                    keyExtractor={th => String(th.id)}
                    contentContainerStyle={[styles.list, { paddingBottom: bottom + 16 }]}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={DS.amber} />}
                    ListEmptyComponent={<Text style={styles.empty}>{t('messages.empty')}</Text>}
                    ListFooterComponent={threads.length ? <Text style={styles.note}>{t('messages.kept30')}</Text> : null}
                    renderItem={({ item }) => (
                        <TouchableOpacity style={styles.row} onPress={() => router.push(`/mensajes/${item.id}`)}
                            accessibilityRole="button" accessibilityLabel={`${kindLabel(item.kind)}. ${status(item)}. ${last(item)}`}>
                            <View style={styles.dotCol}>{item.unread > 0 && <View style={styles.dot} />}</View>
                            <View style={{ flex: 1, gap: 6 }}>
                                <View style={styles.rowTop}>
                                    <Text style={styles.kind}>{kindLabel(item.kind).toUpperCase()}</Text>
                                    <Text style={styles.date}>{relativeTime(item.last_activity_at)}</Text>
                                </View>
                                <Text style={styles.text} numberOfLines={2}>{last(item)}</Text>
                                <Text style={[styles.status, item.unread > 0 && styles.statusNew]}>{status(item)}</Text>
                            </View>
                        </TouchableOpacity>
                    )}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { color: DS.text, fontSize: 19, fontWeight: '600' },
    list: { maxWidth: 560, width: '100%', alignSelf: 'center' },
    row: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: DS.border },
    dotCol: { width: 10, paddingTop: 6 },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: DS.amber },
    rowTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    kind: { color: DS.amber, fontSize: 11, fontWeight: '800', letterSpacing: 0.6, backgroundColor: 'rgba(251,191,36,0.12)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
    date: { color: DS.textMuted, fontSize: 12 },
    text: { color: DS.text, fontSize: 15, lineHeight: 20 },
    status: { color: DS.textMuted, fontSize: 13 },
    statusNew: { color: DS.amber, fontWeight: '700' },
    empty: { color: DS.textMuted, fontSize: 14, textAlign: 'center', marginTop: 40, paddingHorizontal: 24 },
    note: { color: DS.textMuted, fontSize: 12, lineHeight: 17, paddingHorizontal: 20, paddingTop: 16 },
});
