import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckCircle2, ChevronRight, Clock, RefreshCw, Trash2, WifiOff } from 'lucide-react-native';
import { CHROME_MAX_FONT_SCALE, DS } from '../components/DesignSystem';
import { useTranslation } from '../i18n';
import { flushQueue, QueuedReport, queuedReports, removeQueued, sendConfirmed, subscribeQueue } from './queue';

/** Cada cuánto se prueba mandar mientras haya algo guardado. */
const RETRY_MS = 60 * 1000;
const DONE_TOAST_MS = 5000;

const hhmm = (ms: number) => {
    const d = new Date(ms);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const hoursAgo = (ms: number) => Math.max(1, Math.floor((Date.now() - ms) / 3600000));

/**
 * La cola de avisos guardados sin señal, en el mapa
 * (docs/design/envio-sin-conexion.md): la franja «Esperando señal», la hoja
 * con la lista, la pregunta para los de más de 2 h y el aviso de enviado.
 */
export function OfflineQueue({ top, onSent }: { top: number; onSent: () => void }) {
    const { t } = useTranslation();
    const { bottom } = useSafeAreaInsets();
    const [items, setItems] = useState<QueuedReport[]>([]);
    const [open, setOpen] = useState(false);
    const [trying, setTrying] = useState(false);
    const [offline, setOffline] = useState(false);
    const [confirm, setConfirm] = useState<QueuedReport[]>([]);
    const [done, setDone] = useState<string | null>(null);
    // «Más tarde» (atrás) en la pregunta: no se vuelve a preguntar hasta reabrir la app.
    const skipped = useRef(new Set<string>());
    const onSentRef = useRef(onSent);
    onSentRef.current = onSent;

    const flush = useCallback(async () => {
        setTrying(true);
        try {
            const r = await flushQueue();
            setOffline(r.offline);
            if (r.sent.length > 0) {
                const last = r.sent[r.sent.length - 1];
                setDone(r.sent.length === 1
                    ? t('offline.sentOne', { time: hhmm(last.createdAt) })
                    : t('offline.sentMany', { count: r.sent.length }));
                onSentRef.current();
            }
            const ask = r.toConfirm.filter(i => !skipped.current.has(i.key));
            if (!r.offline && ask.length > 0) setConfirm(ask);
        } finally {
            setTrying(false);
        }
    }, [t]);

    useEffect(() => {
        queuedReports().then(setItems);
        const unsub = subscribeQueue(setItems);
        flush();
        const sub = AppState.addEventListener('change', s => {
            if (s !== 'active') return;
            skipped.current.clear();
            flush();
        });
        return () => { unsub(); sub.remove(); };
    }, [flush]);

    // Mientras haya algo guardado (y no esté esperando una respuesta), se prueba cada minuto.
    useEffect(() => {
        if (items.length === 0 || confirm.length > 0) return;
        const id = setInterval(flush, RETRY_MS);
        return () => clearInterval(id);
    }, [items.length, confirm.length, flush]);

    useEffect(() => {
        if (!done) return;
        const id = setTimeout(() => setDone(null), DONE_TOAST_MS);
        return () => clearTimeout(id);
    }, [done]);

    useEffect(() => { if (items.length === 0) setOpen(false); }, [items.length]);

    const current = confirm[0];
    // Mientras se manda la respuesta, los dos botones quedan quietos: un doble toque no manda dos veces.
    const [answering, setAnswering] = useState(false);
    const answer = async (send: boolean) => {
        if (!current || answering) return;
        setAnswering(true);
        try {
            if (send) {
                const r = await sendConfirmed(current);
                if (r === 'sent') { setDone(t('offline.sentOne', { time: hhmm(current.createdAt) })); onSentRef.current(); }
                if (r === 'offline') { setOffline(true); setConfirm([]); return; }
            } else {
                await removeQueued(current.key);
            }
            setConfirm(list => list.filter(i => i.key !== current.key));
        } finally {
            setAnswering(false);
        }
    };

    const later = () => {
        if (answering) return;
        if (current) skipped.current.add(current.key);
        setConfirm(list => list.slice(1));
    };

    const kindLabel = (i: QueuedReport) => t(i.kind === 'hay_luz' ? 'offline.kindHayLuz' : 'offline.kindSinLuz');

    return (
        <>
            {items.length > 0 && (
                <TouchableOpacity style={[styles.pill, { top }]} activeOpacity={0.85} onPress={() => setOpen(true)} accessibilityRole="button">
                    <Clock size={16} color={DS.violetLight} />
                    <Text style={styles.pillText} numberOfLines={1} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>
                        {t('offline.pill', { count: items.length })}
                    </Text>
                    <ChevronRight size={16} color={DS.textMuted} />
                </TouchableOpacity>
            )}
            {done && items.length === 0 && (
                <View style={[styles.pill, styles.donePill, { top }]} accessibilityLiveRegion="polite">
                    <CheckCircle2 size={16} color={DS.greenLight} />
                    <Text style={styles.pillText} numberOfLines={2} maxFontSizeMultiplier={CHROME_MAX_FONT_SCALE}>{done}</Text>
                </View>
            )}

            <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
                <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel={t('common.close')} />
                <View style={[styles.sheet, { paddingBottom: bottom + 16 }]}>
                    <View style={styles.sheetHead}>
                        <Clock size={20} color={DS.violetLight} />
                        <Text style={styles.sheetTitle}>{t('offline.sheetTitle')}</Text>
                        <Text style={styles.muted}>{t('offline.count', { count: items.length })}</Text>
                    </View>
                    {offline && (
                        <View style={styles.offlineRow}>
                            <WifiOff size={15} color={DS.textMid} />
                            <Text style={styles.offlineText}>{t('offline.noSignal')}</Text>
                        </View>
                    )}
                    {items.map(i => (
                        <View key={i.key} style={styles.item}>
                            <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={styles.itemTitle}>{kindLabel(i)}</Text>
                                <Text style={styles.muted} numberOfLines={1}>{[i.place, hhmm(i.createdAt)].filter(Boolean).join(' · ')}</Text>
                                <Text style={styles.itemNote}>{t('offline.itemNote')}</Text>
                            </View>
                            <TouchableOpacity onPress={() => removeQueued(i.key)} style={styles.trash} accessibilityRole="button"
                                accessibilityLabel={t('offline.deleteA11y', { kind: kindLabel(i) })}>
                                <Trash2 size={18} color={DS.textMuted} />
                            </TouchableOpacity>
                        </View>
                    ))}
                    <TouchableOpacity style={[styles.primary, trying && { opacity: 0.7 }]} onPress={flush} disabled={trying} accessibilityRole="button">
                        {trying ? <ActivityIndicator color={DS.ink} /> : <RefreshCw size={16} color={DS.ink} />}
                        <Text style={styles.primaryText}>{t('offline.tryNow')}</Text>
                    </TouchableOpacity>
                    <Text style={styles.note}>{t('offline.sheetNote')}</Text>
                </View>
            </Modal>

            <Modal visible={!!current} transparent animationType="fade" onRequestClose={later}>
                <View style={styles.dim}>
                    {current && (
                        <View style={styles.dialog}>
                            <WifiOff size={26} color={DS.amber} />
                            <Text style={styles.dialogTitle}>{t('offline.backTitle')}</Text>
                            <Text style={styles.dialogBody}>
                                {t(current.kind === 'hay_luz' ? 'offline.askHayLuz' : 'offline.askSinLuz', {
                                    time: hhmm(current.createdAt), hours: hoursAgo(current.createdAt),
                                })}
                            </Text>
                            <TouchableOpacity style={[styles.primary, answering && { opacity: 0.7 }]} onPress={() => answer(true)} disabled={answering} accessibilityRole="button">
                                {answering ? <ActivityIndicator color={DS.ink} /> : null}
                                <Text style={styles.primaryText}>{t('offline.yesSend')}</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={[styles.secondary, answering && { opacity: 0.5 }]} onPress={() => answer(false)} disabled={answering} accessibilityRole="button">
                                <Text style={styles.secondaryText}>{t(current.kind === 'hay_luz' ? 'offline.noLongerHayLuz' : 'offline.noLongerSinLuz')}</Text>
                            </TouchableOpacity>
                        </View>
                    )}
                </View>
            </Modal>
        </>
    );
}

const styles = StyleSheet.create({
    pill: {
        position: 'absolute', left: 12, right: 12, minHeight: 44, borderRadius: 12,
        backgroundColor: 'rgba(30,41,59,0.96)', borderWidth: 1, borderColor: 'rgba(192,132,252,0.5)',
        flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8,
        maxWidth: 560, alignSelf: 'center',
    },
    donePill: { borderColor: 'rgba(74,222,128,0.5)' },
    pillText: { flex: 1, color: DS.text, fontSize: 13, fontWeight: '600' },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
    sheet: { backgroundColor: DS.surface, borderTopLeftRadius: 16, borderTopRightRadius: 16, padding: 16, gap: 10, width: '100%', maxWidth: 560, alignSelf: 'center' },
    sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    sheetTitle: { flex: 1, color: DS.text, fontSize: 18, fontWeight: '700' },
    muted: { color: DS.textMuted, fontSize: 12 },
    offlineRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    offlineText: { flex: 1, color: DS.textMid, fontSize: 13 },
    item: { backgroundColor: DS.bg, borderRadius: 10, paddingVertical: 10, paddingLeft: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
    itemTitle: { color: DS.text, fontSize: 14, fontWeight: '700' },
    itemNote: { color: DS.violetLight, fontSize: 11.5, marginTop: 2 },
    trash: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    primary: { minHeight: 44, borderRadius: 8, backgroundColor: DS.amber, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
    primaryText: { color: DS.ink, fontSize: 14, fontWeight: '700' },
    secondary: { minHeight: 44, borderRadius: 8, backgroundColor: 'rgba(74,222,128,0.12)', borderWidth: 1, borderColor: 'rgba(74,222,128,0.45)', alignItems: 'center', justifyContent: 'center' },
    secondaryText: { color: DS.greenLight, fontSize: 14, fontWeight: '700' },
    note: { color: DS.textMuted, fontSize: 12, lineHeight: 16 },
    dim: { flex: 1, backgroundColor: 'rgba(2,6,23,0.55)', justifyContent: 'center', padding: 24 },
    dialog: { backgroundColor: DS.surface, borderRadius: 20, padding: 20, gap: 12, width: '100%', maxWidth: 420, alignSelf: 'center' },
    dialogTitle: { color: DS.text, fontSize: 18, fontWeight: '700' },
    dialogBody: { color: DS.textMid, fontSize: 14, lineHeight: 20 },
});
