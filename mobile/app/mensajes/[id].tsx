import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator, AppState, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput,
    TouchableOpacity, View,
} from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Clock, Send, Zap } from 'lucide-react-native';
import { DS } from '../../src/components/DesignSystem';
import { markThreadRead, refreshMyMessages, sendThreadReply, useMyMessages } from '../../src/feedback/api';
import { kindLabel } from '../../src/feedback/kinds';
import { LoadFailed } from '../../src/feedback/LoadFailed';
import { useTranslation } from '../../src/i18n';
import { formatDateTime24 } from '../../src/utils/date';

const MAX = 2000;
const REFRESH_MS = 60_000;

/** Una conversación de Mis mensajes (docs/design/respuestas.md). */
export default function MessageThreadScreen() {
    const { t } = useTranslation();
    const router = useRouter();
    const { top, bottom } = useSafeAreaInsets();
    const { id } = useLocalSearchParams<{ id: string }>();
    const threadId = Number(id);
    const { loaded, failed, threads } = useMyMessages();
    const thread = threads.find(th => th.id === threadId);
    const [text, setText] = useState('');
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const scroll = useRef<ScrollView>(null);
    const back = () => (router.canGoBack() ? router.back() : router.replace('/mensajes'));

    // Al abrir (también desde el aviso): pedir la lista. Lo leído se marca abajo,
    // solo cuando la conversación ya está a la vista con respuestas sin leer.
    useFocusEffect(useCallback(() => {
        refreshMyMessages();
    }, [threadId]));
    const focused = useIsFocused();
    // Una respuesta puede llegar sin push (PWA, avisos apagados): con la
    // conversación a la vista se vuelve a pedir cada minuto y al volver a la app.
    // App en primer plano (en la PWA, la pestaña visible): sin eso no se pide
    // ni se marca nada como leído.
    const [appActive, setAppActive] = useState(AppState.currentState === 'active');
    useEffect(() => {
        const sub = AppState.addEventListener('change', st => {
            setAppActive(st === 'active');
            if (st === 'active') refreshMyMessages();
        });
        return () => sub.remove();
    }, []);
    useEffect(() => {
        if (!focused || !appActive) return;
        const timer = setInterval(() => { refreshMyMessages(); }, REFRESH_MS);
        return () => clearInterval(timer);
    }, [focused, appActive]);
    const [refreshing, setRefreshing] = useState(false);
    const onRefresh = async () => {
        setRefreshing(true);
        await refreshMyMessages();
        setRefreshing(false);
    };

    // Solo con la conversación a la vista (pantalla enfocada y app en primer
    // plano): no se marca como leída una respuesta que la persona no vio.
    useEffect(() => {
        if (focused && appActive && thread && thread.unread > 0) markThreadRead(threadId);
    }, [focused, appActive, thread?.unread, threadId]);

    const send = async () => {
        const body = text.trim();
        if (!body || sending) return;
        setSending(true);
        setError(null);
        try {
            await sendThreadReply(threadId, body);
            setText('');
            setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50);
        } catch (e) {
            const res = (e as { response?: { status?: number; data?: { detail?: unknown } } })?.response;
            setError(res?.status === 429 && typeof res.data?.detail === 'string' ? res.data.detail : t('support.sendFailed'));
        } finally {
            setSending(false);
        }
    };

    const header = (
        <View style={styles.header}>
            <TouchableOpacity onPress={back} style={styles.headerBtn} accessibilityLabel={t('common.back')}><ArrowLeft size={22} color={DS.text} /></TouchableOpacity>
            <Text style={styles.headerTitle}>{t('messages.threadTitle', { id: threadId })}</Text>
        </View>
    );

    if (!thread) {
        return (
            <View style={[styles.screen, { paddingTop: top }]}>
                <Stack.Screen options={{ headerShown: false }} />
                {header}
                {loaded && !failed ? <Text style={styles.empty}>{t('messages.notFound')}</Text>
                    : failed ? <LoadFailed /> : <ActivityIndicator color={DS.amber} style={{ marginTop: 40 }} />}
            </View>
        );
    }

    const waiting = thread.status === 'waiting' && !thread.replies.some(r => r.author === 'team');
    const canSend = text.trim().length > 0 && !sending;

    return (
        <KeyboardAvoidingView style={[styles.screen, { paddingTop: top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <Stack.Screen options={{ headerShown: false }} />
            {header}
            <View style={styles.kindRow}><Text style={styles.kind}>{kindLabel(thread.kind).toUpperCase()}</Text></View>
            <ScrollView ref={scroll} contentContainerStyle={styles.body} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={DS.amber} />}>
                <Bubble mine text={thread.text} time={formatDateTime24(thread.created_at)} />
                {thread.replies.map(r => (
                    <Bubble key={r.id} mine={r.author === 'user'} text={r.text} time={formatDateTime24(r.created_at)}
                        author={r.author === 'team' ? t('messages.team') : undefined} />
                ))}
                {waiting && (
                    <View style={styles.waiting}>
                        <Clock size={15} color={DS.textMuted} />
                        <Text style={styles.waitingText}>{t('messages.notYet')}</Text>
                    </View>
                )}
            </ScrollView>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={[styles.composer, { paddingBottom: bottom + 10 }]}>
                <TextInput
                    value={text}
                    onChangeText={v => setText(v.slice(0, MAX))}
                    placeholder={t('messages.replyPlaceholder')}
                    placeholderTextColor={DS.textMuted}
                    multiline
                    style={[styles.input, text.trim() && styles.inputOn]}
                    accessibilityLabel={t('messages.replyPlaceholder')}
                />
                <TouchableOpacity style={[styles.sendBtn, canSend && styles.sendOn]} onPress={send} disabled={!canSend}
                    accessibilityRole="button" accessibilityLabel={t('support.send')}>
                    {sending ? <ActivityIndicator color={DS.ink} /> : <Send size={18} color={canSend ? DS.ink : DS.textMuted} />}
                </TouchableOpacity>
            </View>
        </KeyboardAvoidingView>
    );
}

function Bubble({ mine, text, time, author }: { mine?: boolean; text: string; time: string; author?: string }) {
    return (
        <View style={[styles.bubbleWrap, mine ? styles.right : styles.left]}>
            {author ? (
                <View style={styles.authorRow}><Zap size={13} color={DS.amber} /><Text style={styles.author}>{author}</Text></View>
            ) : null}
            <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTeam]}>
                <Text style={styles.bubbleText} selectable>{text}</Text>
            </View>
            <Text style={styles.time}>{time}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { color: DS.text, fontSize: 19, fontWeight: '600' },
    kindRow: { paddingHorizontal: 16, paddingBottom: 8, maxWidth: 560, width: '100%', alignSelf: 'center' },
    kind: { alignSelf: 'flex-start', color: DS.amber, fontSize: 11, fontWeight: '800', letterSpacing: 0.6, backgroundColor: 'rgba(251,191,36,0.12)', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
    body: { padding: 16, gap: 16, maxWidth: 560, width: '100%', alignSelf: 'center' },
    bubbleWrap: { maxWidth: '84%', gap: 4 },
    left: { alignSelf: 'flex-start', alignItems: 'flex-start' },
    right: { alignSelf: 'flex-end', alignItems: 'flex-end' },
    authorRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    author: { color: DS.amber, fontSize: 12, fontWeight: '700' },
    bubble: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
    bubbleMine: { backgroundColor: DS.surfaceVar, borderTopRightRadius: 4 },
    bubbleTeam: { backgroundColor: DS.surface, borderWidth: 1, borderColor: 'rgba(251,191,36,0.35)', borderTopLeftRadius: 4 },
    bubbleText: { color: DS.text, fontSize: 15, lineHeight: 21 },
    time: { color: DS.textMuted, fontSize: 11 },
    waiting: { alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, backgroundColor: DS.surface },
    waitingText: { color: DS.textMid, fontSize: 13 },
    error: { color: DS.redLight, fontSize: 12, paddingHorizontal: 16, paddingBottom: 4 },
    composer: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: DS.border },
    input: { flex: 1, minHeight: 44, maxHeight: 140, borderRadius: 22, borderWidth: 1, borderColor: DS.border, paddingHorizontal: 16, paddingTop: 11, paddingBottom: 11, color: DS.text, fontSize: 15 },
    inputOn: { borderColor: DS.amber },
    sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: DS.surfaceVar, alignItems: 'center', justifyContent: 'center' },
    sendOn: { backgroundColor: DS.amber },
    empty: { color: DS.textMuted, fontSize: 14, textAlign: 'center', marginTop: 40, paddingHorizontal: 24 },
});
