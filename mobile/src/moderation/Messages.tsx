import React, { useCallback, useEffect, useState } from 'react';
import {
    ActivityIndicator, Alert, KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, Text, TextInput,
    TouchableOpacity, View,
} from 'react-native';
import { ArrowLeft, Bell, BellOff, Send } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { parseApiDate } from '../utils/date';
import {
    closeFeedback, fetchFeedback, fetchFeedbackOne, isUnauthorized, ModFeedback, replyFeedback,
} from './api';

/**
 * Moderación → pestaña «Mensajes» (docs/design/respuestas.md): los mensajes de
 * «Reportar un problema», primero los que esperan respuesta. La respuesta queda
 * en la conversación de la app de quien escribió y, si dejó correo, también le
 * llega ahí. La moderación no se traduce: queda en español.
 */
const KIND: Record<ModFeedback['kind'], string> = {
    falla: 'Algo no funciona', datos: 'Datos que no coinciden', idea: 'Una idea', otro: 'Otro',
};

function when(iso: string): string {
    const d = parseApiDate(iso);
    if (!d) return '';
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function techLine(m: ModFeedback): string {
    const t = m.tech ?? {};
    const app = [t.app_version, t.platform ? `(${t.platform})` : null].filter(Boolean).join(' ');
    return [app, t.device_model, t.os_version].filter(Boolean).join(' · ');
}

function where(m: ModFeedback): string {
    if (m.in_app) return m.email ? 'en la app y por correo' : 'se puede responder en la app';
    return m.email ? 'solo por correo' : 'sin a dónde responder';
}

export function MessagesList({ bottom, onOpen, onCount, onUnauthorized }: {
    bottom: number;
    onOpen: (id: number) => void;
    onCount: (n: number) => void;
    onUnauthorized: () => void;
}) {
    const [items, setItems] = useState<ModFeedback[] | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const load = useCallback(async () => {
        try {
            const list = await fetchFeedback();
            setItems(list);
            onCount(list.filter(m => m.needs_reply).length);
        } catch (e) {
            if (isUnauthorized(e)) { onUnauthorized(); return; }
            setItems(prev => prev ?? []);
        } finally {
            setRefreshing(false);
        }
    }, [onCount, onUnauthorized]);
    useEffect(() => { load(); }, [load]);

    return (
        <ScrollView contentContainerStyle={[styles.list, { paddingBottom: bottom + 16 }]}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={DS.amber} />}>
            {items === null ? <ActivityIndicator color={DS.amber} style={{ marginTop: 40 }} /> : items.length === 0 ? (
                <Text style={styles.empty}>No hay mensajes.</Text>
            ) : items.map(m => {
                const last = m.replies.length ? m.replies[m.replies.length - 1] : null;
                const badge = m.needs_reply ? 'Sin responder' : m.closed ? 'Cerrado' : 'Respondido';
                return (
                    <TouchableOpacity key={m.id} style={styles.item} onPress={() => onOpen(m.id)} activeOpacity={0.85}>
                        <View style={styles.itemTop}>
                            <Text style={styles.itemTitle}>#{m.id} · {KIND[m.kind] ?? m.kind}</Text>
                            <Text style={[styles.itemBadge, m.needs_reply && { color: DS.amber, fontWeight: '700' }]}>{badge}</Text>
                        </View>
                        <Text style={styles.itemText} numberOfLines={3}>{last?.author === 'user' ? last.text : m.text}</Text>
                        <Text style={styles.itemMeta}>{when(m.last_activity_at)} · {m.tech?.app_version ?? 'sin datos'} · {where(m)}</Text>
                    </TouchableOpacity>
                );
            })}
            <Text style={styles.note}>Primero los que no tienen respuesta, del más viejo al más nuevo. Se borran 30 días después del último mensaje.</Text>
        </ScrollView>
    );
}

export function MessageReview({ id, bottom, onBack, onChanged, onUnauthorized }: {
    id: number;
    bottom: number;
    onBack: () => void;
    onChanged: () => void;
    onUnauthorized: () => void;
}) {
    const [m, setM] = useState<ModFeedback | null>(null);
    const [missing, setMissing] = useState(false);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        fetchFeedbackOne(id).then(setM).catch(e => {
            if (isUnauthorized(e)) onUnauthorized();
            else setMissing(true);
        });
    }, [id, onUnauthorized]);

    const run = async (fn: () => Promise<ModFeedback>, after?: () => void) => {
        setBusy(true);
        try {
            setM(await fn());
            onChanged();
            after?.();
        } catch (e) {
            if (isUnauthorized(e)) onUnauthorized();
            else Alert.alert('No se pudo', 'Probá de nuevo.');
        } finally {
            setBusy(false);
        }
    };
    const send = () => {
        const body = text.trim();
        if (!body || busy) return;
        run(() => replyFeedback(id, body), () => setText(''));
    };

    const header = (
        <View style={styles.header}>
            <TouchableOpacity onPress={onBack} style={styles.headerBtn} accessibilityLabel="Atrás"><ArrowLeft size={22} color={DS.text} /></TouchableOpacity>
            <Text style={styles.headerTitle}>Mensaje #{id}</Text>
        </View>
    );
    if (!m) {
        return (
            <View style={{ flex: 1 }}>
                {header}
                {missing ? <Text style={styles.empty}>Este mensaje ya no está.</Text> : <ActivityIndicator color={DS.amber} style={{ marginTop: 40 }} />}
            </View>
        );
    }
    const canReply = m.in_app || !!m.email;
    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            {header}
            <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                <Bubble author={`Usuario anónimo · ${KIND[m.kind] ?? m.kind}`} text={m.text} time={when(m.created_at)} />
                {m.replies.map(r => (
                    <Bubble key={r.id} team={r.author === 'team'} author={r.author === 'team' ? 'Equipo LuzAlerts' : 'Usuario anónimo'}
                        text={r.text} time={when(r.created_at)} />
                ))}
                <View style={styles.tech}>
                    <Text style={styles.techText}>{techLine(m) || 'Sin datos técnicos'}</Text>
                    <Text style={styles.techText}>Idioma: {m.tech?.locale ?? '—'} · {m.email ? `Correo: ${m.email}` : 'Sin correo'}</Text>
                </View>
                {m.push ? (
                    <View style={styles.reach}><Bell size={16} color={DS.greenLight} /><Text style={[styles.reachText, { color: DS.greenLight }]}>Este teléfono recibe avisos: la respuesta le llega al instante.</Text></View>
                ) : m.in_app ? (
                    <View style={styles.reach}><BellOff size={16} color={DS.textMuted} /><Text style={styles.reachText}>Sin avisos en ese teléfono: la ve al abrir Ajustes → Mis mensajes{m.email ? ', y le llega por correo' : ''}.</Text></View>
                ) : (
                    <View style={styles.reach}><BellOff size={16} color={DS.textMuted} /><Text style={styles.reachText}>{m.email ? 'No sabemos su teléfono: solo le llega por correo.' : 'No sabemos su teléfono ni su correo: no hay a dónde responder.'}</Text></View>
                )}
            </ScrollView>
            <View style={[styles.composer, { paddingBottom: bottom + 12 }]}>
                {canReply && (
                    <TextInput
                        value={text}
                        onChangeText={v => setText(v.slice(0, 2000))}
                        placeholder="Escribí la respuesta…"
                        placeholderTextColor={DS.textMuted}
                        multiline
                        style={[styles.input, !!text.trim() && { borderColor: DS.amber }]}
                    />
                )}
                <View style={styles.actions}>
                    {m.needs_reply && (
                        <TouchableOpacity style={styles.secondary} disabled={busy} onPress={() => run(() => closeFeedback(id))}>
                            <Text style={styles.secondaryText}>Cerrar sin responder</Text>
                        </TouchableOpacity>
                    )}
                    {canReply && (
                        <TouchableOpacity style={[styles.primary, (!text.trim() || busy) && styles.primaryOff]} disabled={!text.trim() || busy} onPress={send}>
                            {busy ? <ActivityIndicator color={DS.ink} /> : <Send size={17} color={text.trim() ? DS.ink : DS.textMuted} />}
                            <Text style={[styles.primaryText, !text.trim() && { color: DS.textMuted }]}>Responder</Text>
                        </TouchableOpacity>
                    )}
                </View>
            </View>
        </KeyboardAvoidingView>
    );
}

function Bubble({ team, author, text, time }: { team?: boolean; author: string; text: string; time: string }) {
    return (
        <View style={[styles.bubbleWrap, team ? styles.right : styles.left]}>
            <Text style={[styles.author, team && { color: DS.amber }]}>{author}</Text>
            <View style={[styles.bubble, team ? styles.bubbleTeam : styles.bubbleUser]}>
                <Text style={styles.bubbleText} selectable>{text}</Text>
            </View>
            <Text style={styles.time}>{time}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { color: DS.text, fontSize: 19, fontWeight: '600' },
    list: { paddingHorizontal: 16, gap: 10, maxWidth: 720, width: '100%', alignSelf: 'center' },
    item: { backgroundColor: DS.surface, borderRadius: 12, padding: 14, gap: 6 },
    itemTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
    itemTitle: { color: DS.textMid, fontSize: 13, fontWeight: '700' },
    itemBadge: { color: DS.textMuted, fontSize: 12 },
    itemText: { color: DS.text, fontSize: 14, lineHeight: 19 },
    itemMeta: { color: DS.textMuted, fontSize: 12 },
    empty: { color: DS.textMuted, fontSize: 14, textAlign: 'center', marginTop: 40 },
    note: { color: DS.textMuted, fontSize: 12, lineHeight: 17, paddingTop: 6 },
    body: { padding: 16, gap: 14, maxWidth: 720, width: '100%', alignSelf: 'center' },
    bubbleWrap: { maxWidth: '86%', gap: 4 },
    left: { alignSelf: 'flex-start', alignItems: 'flex-start' },
    right: { alignSelf: 'flex-end', alignItems: 'flex-end' },
    author: { color: DS.textMuted, fontSize: 12, fontWeight: '700' },
    bubble: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
    bubbleUser: { backgroundColor: DS.surfaceVar, borderTopLeftRadius: 4 },
    bubbleTeam: { backgroundColor: DS.surface, borderWidth: 1, borderColor: 'rgba(251,191,36,0.35)', borderTopRightRadius: 4 },
    bubbleText: { color: DS.text, fontSize: 15, lineHeight: 21 },
    time: { color: DS.textMuted, fontSize: 11 },
    tech: { backgroundColor: DS.surface, borderRadius: 10, padding: 12, gap: 2 },
    techText: { color: DS.textMid, fontSize: 12, lineHeight: 18 },
    reach: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    reachText: { color: DS.textMuted, fontSize: 13, flex: 1 },
    composer: { paddingHorizontal: 16, paddingTop: 10, gap: 10, borderTopWidth: 1, borderTopColor: DS.border, maxWidth: 720, width: '100%', alignSelf: 'center' },
    input: { minHeight: 90, maxHeight: 200, borderRadius: 12, borderWidth: 1.5, borderColor: DS.border, padding: 12, color: DS.text, fontSize: 15, lineHeight: 21, textAlignVertical: 'top' },
    actions: { flexDirection: 'row', gap: 10 },
    secondary: { flex: 1, height: 48, borderRadius: 12, borderWidth: 1, borderColor: DS.border, alignItems: 'center', justifyContent: 'center' },
    secondaryText: { color: DS.textMid, fontSize: 15 },
    primary: { flex: 1.4, height: 48, borderRadius: 12, backgroundColor: DS.amber, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    primaryOff: { backgroundColor: DS.surfaceVar },
    primaryText: { color: DS.ink, fontSize: 15, fontWeight: '800' },
});
