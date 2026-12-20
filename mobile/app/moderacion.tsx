import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator, Alert, GestureResponderEvent, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, RefreshControl,
    ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft, Check, ExternalLink, LogOut, Newspaper, Shield, Zap } from 'lucide-react-native';
import { HazardMarkerIcon } from '../src/hazards/HazardMarker';
import { ChoiceSheet } from '../src/components/ChoiceSheet';
import { DS } from '../src/components/DesignSystem';
import { CATEGORIES, HAZARD_BG, HAZARD_COLOR, isMedia, isZone } from '../src/hazards/api';
import {
    editHazard, fetchCounts, fetchQueue, FLAG_LABELS, forgetSession, getModToken, isUnauthorized, logout, ModHazard, ModTab,
    publishHazard, REJECT_REASONS, RejectReason, rejectHazard, requestCode, resolveFlags, verifyCode,
    removeHazard,
} from '../src/moderation/api';
import { ModPhoto } from '../src/moderation/ModPhoto';
import { MessageReview, MessagesList } from '../src/moderation/Messages';
import { parseApiDate } from '../src/utils/date';

/**
 * Moderación (docs/design/moderacion.md): acceso con código por correo,
 * pendientes / denuncias / publicadas y la revisión de cada avería. Se entra
 * con 7 toques en la versión (Ajustes) o en la compu por /app/moderacion.
 * La pestaña «Mensajes» responde a «Reportar un problema» (respuestas.md);
 * /app/moderacion?mensaje=N (el enlace del correo) abre ese mensaje.
 */
export default function ModerationScreen() {
    const router = useRouter();
    const { top, bottom } = useSafeAreaInsets();
    const [token, setToken] = useState<string | null | undefined>(undefined);
    const { mensaje } = useLocalSearchParams<{ mensaje?: string }>();
    const linkedMessage = Number(mensaje) > 0 ? Number(mensaje) : null;
    useEffect(() => { getModToken().then(setToken); }, []);

    const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/settings'));

    return (
        <View style={[styles.screen, { paddingTop: top }]}>
            <Stack.Screen options={{ headerShown: false }} />
            {token === undefined ? (
                <View style={styles.center}><ActivityIndicator color={DS.amber} /></View>
            ) : token ? (
                <Queue bottom={bottom} onClose={close} onSignedOut={() => setToken(null)} linkedMessage={linkedMessage} />
            ) : (
                <Login onClose={close} onSignedIn={() => getModToken().then(setToken)} />
            )}
        </View>
    );
}

function Header({ title, onBack, right }: { title: string; onBack: () => void; right?: React.ReactNode }) {
    return (
        <View style={styles.header}>
            <TouchableOpacity onPress={onBack} style={styles.headerBtn} accessibilityLabel="Atrás"><ArrowLeft size={22} color={DS.text} /></TouchableOpacity>
            <Text style={styles.headerTitle}>{title}</Text>
            <View style={{ flex: 1 }} />
            {right}
        </View>
    );
}

function Login({ onClose, onSignedIn }: { onClose: () => void; onSignedIn: () => void }) {
    const [email, setEmail] = useState('');
    const [code, setCode] = useState('');
    const [sent, setSent] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const send = async () => {
        if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setError('Escribí un correo válido.'); return; }
        setBusy(true); setError(null);
        try {
            await requestCode(email);
            setSent(true);
        } catch (e) {
            const status = (e as { response?: { status?: number } })?.response?.status;
            setError(status === 503 ? 'El correo no está configurado en el servidor.' : 'No se pudo mandar el código. Probá de nuevo.');
        } finally {
            setBusy(false);
        }
    };
    const verify = async () => {
        if (!/^\d{6}$/.test(code)) { setError('El código tiene 6 dígitos.'); return; }
        setBusy(true); setError(null);
        try {
            await verifyCode(email, code);
            onSignedIn();
        } catch {
            setError('Código incorrecto o vencido.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <Header title="Moderación" onBack={onClose} />
            <ScrollView contentContainerStyle={styles.loginBody} keyboardShouldPersistTaps="handled">
                <View style={styles.shield}><Shield size={30} color={DS.amber} /></View>
                <Text style={styles.h1}>Acceso de moderación</Text>
                <Text style={styles.lead}>Te mandamos un código al correo. Solo funciona con un correo autorizado.</Text>
                <Text style={styles.label}>CORREO</Text>
                <TextInput value={email} onChangeText={setEmail} editable={!sent} autoCapitalize="none" autoComplete="email"
                    keyboardType="email-address" placeholder="tu@correo.com" placeholderTextColor={DS.textMuted} style={styles.input} />
                {sent && (
                    <>
                        <Text style={styles.label}>CÓDIGO</Text>
                        <TextInput value={code} onChangeText={t => setCode(t.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad"
                            autoComplete="one-time-code" placeholder="000000" placeholderTextColor={DS.textMuted}
                            style={[styles.input, styles.codeInput]} maxLength={6} autoFocus />
                        <Text style={styles.hint}>Vence en 10 min · <Text style={styles.link} onPress={send}>Mandar otro</Text></Text>
                    </>
                )}
                {error ? <Text style={styles.error}>{error}</Text> : null}
                <TouchableOpacity style={[styles.primary, busy && { opacity: 0.6 }]} onPress={sent ? verify : send} disabled={busy}>
                    {busy ? <ActivityIndicator color={DS.ink} /> : <Text style={styles.primaryText}>{sent ? 'Entrar' : 'Mandar código'}</Text>}
                </TouchableOpacity>
                <Text style={styles.note}>La sesión dura 30 días en este teléfono. Podés cerrarla desde Moderación.</Text>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

type QueueTab = ModTab | 'messages';

const TABS: { key: QueueTab; label: string }[] = [
    { key: 'pending', label: 'Pendientes' },
    { key: 'flagged', label: 'Denuncias' },
    { key: 'published', label: 'Publicadas' },
    { key: 'messages', label: 'Mensajes' },
];

function ago(iso: string | null | undefined): string {
    const d = parseApiDate(iso ?? undefined);
    if (!d) return '';
    const min = Math.max(1, Math.round((Date.now() - d.getTime()) / 60000));
    return min < 60 ? `hace ${min} min` : min < 1440 ? `hace ${Math.round(min / 60)} h` : `hace ${Math.round(min / 1440)} d`;
}

function Queue({ bottom, onClose, onSignedOut, linkedMessage }: {
    bottom: number; onClose: () => void; onSignedOut: () => void; linkedMessage: number | null;
}) {
    const router = useRouter();
    const [tab, setTab] = useState<QueueTab>(linkedMessage ? 'messages' : 'pending');
    const [messagesCount, setMessagesCount] = useState(0);
    const [openMessage, setOpenMessage] = useState<number | null>(linkedMessage);
    const [messagesKey, setMessagesKey] = useState(0);
    useEffect(() => { fetchCounts().then(c => setMessagesCount(c.messages ?? 0)).catch(() => {}); }, []);
    const signedOut = useCallback(async () => { await forgetSession(); onSignedOut(); }, [onSignedOut]);
    const [items, setItems] = useState<ModHazard[] | null>(null);
    const [counts, setCounts] = useState<Record<ModTab, number>>({ pending: 0, flagged: 0, published: 0 });
    const [refreshing, setRefreshing] = useState(false);
    const [openId, setOpenId] = useState<number | null>(null);

    const loadGenRef = useRef(0);
    const load = useCallback(async () => {
        // Si cambia la pestaña mientras carga, la respuesta vieja no pisa la nueva.
        const gen = ++loadGenRef.current;
        if (tab === 'messages') { setRefreshing(false); return; }
        try {
            const [list, pending, flagged] = await Promise.all([
                fetchQueue(tab),
                tab === 'pending' ? Promise.resolve(null) : fetchQueue('pending'),
                tab === 'flagged' ? Promise.resolve(null) : fetchQueue('flagged'),
            ]);
            if (gen !== loadGenRef.current) return;
            setItems(list);
            setCounts(c => ({
                ...c,
                pending: tab === 'pending' ? list.length : pending?.length ?? c.pending,
                flagged: tab === 'flagged' ? list.length : flagged?.length ?? c.flagged,
            }));
        } catch (e) {
            if (isUnauthorized(e)) { await forgetSession(); onSignedOut(); return; }
            setItems(prev => prev ?? []);
        } finally {
            setRefreshing(false);
        }
    }, [tab, onSignedOut]);

    useEffect(() => { setItems(null); load(); }, [load]);

    const open = items?.find(h => h.id === openId) ?? null;
    const index = open && items ? items.indexOf(open) : -1;

    const afterAction = (updated: ModHazard, advance: boolean) => {
        // ¿Sigue en esta cola? (igual que el backend: en Denuncias también las
        // ocultas por denuncias, aunque ya no tengan filas abiertas)
        const stillHere = tab === 'pending' ? updated.status === 'pending'
            : tab === 'flagged' ? updated.status === 'published' && (Object.keys(updated.flags).length > 0 || updated.hidden_by_flags)
            : updated.status === 'published';
        const wasHere = !!items?.some(h => h.id === updated.id);
        setItems(list => {
            if (!list) return list;
            const next = stillHere ? list.map(h => (h.id === updated.id ? updated : h)) : list.filter(h => h.id !== updated.id);
            if (advance && !stillHere) {
                // al terminar pasa sola a la siguiente
                const i = list.findIndex(h => h.id === updated.id);
                const following = next[i] ?? null;
                // Lo de medios no tiene revisión con foto: se vuelve a la lista.
                setOpenId(following && !isMedia(following) ? following.id : null);
            }
            return next;
        });
        // El contador baja solo si la avería salió de esta cola: editar la
        // categoría o las zonas tapadas no la saca.
        if ((tab === 'pending' || tab === 'flagged') && wasHere && !stillHere) setCounts(c => ({ ...c, [tab]: Math.max(0, c[tab] - 1) }));
    };

    if (openMessage !== null) {
        return (
            <MessageReview
                key={openMessage}
                id={openMessage}
                bottom={bottom}
                onBack={() => { setOpenMessage(null); setMessagesKey(k => k + 1); }}
                onChanged={() => { fetchCounts().then(c => setMessagesCount(c.messages ?? 0)).catch(() => {}); }}
                onUnauthorized={signedOut}
            />
        );
    }

    if (open && !isMedia(open)) {
        return (
            <Review
                // Una instancia por avería: zonas tapadas a medio guardar, menú de
                // rechazo o foto no pasan a la siguiente.
                key={open.id}
                hazard={open}
                position={`${index + 1} de ${items?.length ?? 0}`}
                flaggedTab={tab === 'flagged'}
                bottom={bottom}
                onBack={() => setOpenId(null)}
                onDone={afterAction}
                onUnauthorized={async () => { await forgetSession(); onSignedOut(); }}
                onShowMap={() => router.push(`/(tabs)?focusLat=${open.latitude}&focusLon=${open.longitude}`)}
            />
        );
    }

    return (
        <View style={{ flex: 1 }}>
            <Header title="Moderación" onBack={onClose} right={
                <TouchableOpacity style={styles.headerBtn} accessibilityLabel="Cerrar sesión" onPress={() =>
                    Alert.alert('Cerrar sesión', '¿Salir de la moderación en este dispositivo?', [
                        { text: 'Cancelar', style: 'cancel' },
                        { text: 'Salir', style: 'destructive', onPress: async () => { await logout(); onSignedOut(); } },
                    ])}>
                    <LogOut size={20} color={DS.textMuted} />
                </TouchableOpacity>
            } />
            {/* Cuatro pestañas no entran en un teléfono angosto: la fila se desliza. */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.tabsScroll} contentContainerStyle={styles.tabs}>
                {TABS.map(t => {
                    const on = t.key === tab;
                    const n = t.key === 'messages' ? messagesCount : t.key === 'published' ? 0 : counts[t.key];
                    return (
                        <TouchableOpacity key={t.key} onPress={() => setTab(t.key)} style={[styles.tab, on && styles.tabOn]}>
                            <Text style={[styles.tabText, on && styles.tabTextOn]}>{t.label}</Text>
                            {n > 0 && <Text style={[styles.tabCount, t.key === 'flagged' && !on && { backgroundColor: DS.redLight }, on && styles.tabCountOn]}>{n}</Text>}
                        </TouchableOpacity>
                    );
                })}
            </ScrollView>
            {tab === 'messages' ? (
                <MessagesList key={messagesKey} bottom={bottom} onOpen={setOpenMessage} onCount={setMessagesCount} onUnauthorized={signedOut} />
            ) : <>
            {tab === 'published' && (
                <Text style={styles.mediaHint}>Lo de los medios se publica solo. Si algo está mal, quitalo acá.</Text>
            )}
            <ScrollView contentContainerStyle={[styles.list, { paddingBottom: bottom + 16 }]}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={DS.amber} />}>
                {items === null ? <ActivityIndicator color={DS.amber} style={{ marginTop: 40 }} /> : items.length === 0 ? (
                    <Text style={styles.empty}>{tab === 'pending' ? 'No hay averías para revisar.' : tab === 'flagged' ? 'No hay denuncias.' : 'No hay averías publicadas.'}</Text>
                ) : items.map(h => isMedia(h) ? (
                    <MediaItem key={h.id} hazard={h} flaggedTab={tab === 'flagged'} onDone={updated => afterAction(updated, false)}
                        onUnauthorized={async () => { await forgetSession(); onSignedOut(); }} />
                ) : (
                    <TouchableOpacity key={h.id} style={styles.item} onPress={() => setOpenId(h.id)} activeOpacity={0.85}>
                        <ModPhoto id={h.id} style={styles.thumb} />
                        <View style={{ flex: 1, gap: 3 }}>
                            <View style={styles.itemTop}>
                                <Text style={styles.itemTitle}>{h.category_label}</Text>
                                <Text style={styles.itemTime}>{ago(tab === 'pending' ? h.created_at : h.published_at)}</Text>
                            </View>
                            <Text style={styles.itemPlace} numberOfLines={1}>{[h.street, h.barrio, h.city].filter(Boolean).join(', ')}</Text>
                            {tab === 'flagged' ? (
                                <Text style={styles.itemFlag}>{Object.values(h.flags).reduce((a, b) => a + b, 0)} denuncias{h.hidden_by_flags ? ' · oculta' : ''}</Text>
                            ) : h.context.reports_within_300m > 0 ? (
                                <Text style={styles.itemContext}>{h.context.reports_within_300m} reportes «sin luz» a 300 m</Text>
                            ) : null}
                        </View>
                    </TouchableOpacity>
                ))}
            </ScrollView>
            </>}
        </View>
    );
}

// Avería o zona de los medios (docs/design/averia-fuente-externa.md): sin foto ni
// revisión; se ve la nota y se quita del mapa si está mal.
function MediaItem({ hazard, flaggedTab, onDone, onUnauthorized }: {
    hazard: ModHazard;
    flaggedTab: boolean;
    onDone: (h: ModHazard) => void;
    onUnauthorized: () => void;
}) {
    const [busy, setBusy] = useState(false);
    const zone = isZone(hazard);
    const outlets = [...new Set((hazard.sources ?? []).map(s => s.outlet))].join(', ');
    const url = hazard.sources?.[0]?.url;
    const run = async (fn: () => Promise<ModHazard>) => {
        setBusy(true);
        try { onDone(await fn()); } catch (e) {
            if (isUnauthorized(e)) onUnauthorized();
            else Alert.alert('No se pudo', 'Probá de nuevo.');
        } finally { setBusy(false); }
    };
    const remove = () => Alert.alert('Quitar del mapa', zone ? '¿Quitar esta zona afectada?' : '¿Quitar esta avería?', [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Quitar', style: 'destructive', onPress: () => run(() => removeHazard(hazard.id)) },
    ]);
    const place = zone
        ? `${hazard.city ?? ''}${hazard.radius_m ? ` · radio ${Math.round(hazard.radius_m / 1000)} km` : ''}`
        : [hazard.street, hazard.barrio, hazard.city].filter(Boolean).join(', ');
    return (
        <View style={[styles.item, { flexDirection: 'column', gap: 10 }]}>
            <View style={{ flexDirection: 'row', gap: 12 }}>
                <View style={[styles.thumb, styles.mediaTile, zone && styles.mediaTileZone]}>
                    {zone ? <HazardMarkerIcon size={30} iconSize={17} /> : <Zap size={30} color={HAZARD_COLOR} />}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                    <View style={styles.itemTop}>
                        <Text style={styles.itemTitle} numberOfLines={2}>{zone ? `Zona afectada · ${hazard.comment ?? ''}` : hazard.category_label}</Text>
                        <Text style={styles.itemTime}>{ago(hazard.published_at)}</Text>
                    </View>
                    <Text style={styles.itemPlace} numberOfLines={1}>{place}</Text>
                    <View style={styles.mediaSource}>
                        <Newspaper size={12} color={DS.textMuted} />
                        <Text style={styles.mediaSourceText} numberOfLines={2}>FUENTE EXTERNA · {outlets}</Text>
                    </View>
                    {flaggedTab && <Text style={styles.itemFlag}>{Object.values(hazard.flags).reduce((a, b) => a + b, 0)} denuncias{hazard.hidden_by_flags ? ' · oculta' : ''}</Text>}
                    {/* Los motivos, para decidir sin abrir nada (lo de medios no tiene revisión). */}
                    {flaggedTab && Object.entries(hazard.flags).map(([k, n]) => (
                        <Text key={k} style={styles.flagLine}>{n} × {FLAG_LABELS[k] ?? k}</Text>
                    ))}
                </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
                {url ? (
                    <TouchableOpacity style={styles.mediaBtn} onPress={() => Linking.openURL(url).catch(() => {})}>
                        <Text style={styles.mediaBtnText}>Ver la nota</Text>
                        <ExternalLink size={12} color={DS.text} />
                    </TouchableOpacity>
                ) : null}
                {flaggedTab && (
                    <TouchableOpacity style={styles.mediaBtn} disabled={busy} onPress={() => run(() => resolveFlags(hazard.id, 'keep'))}>
                        <Text style={styles.mediaBtnText}>Mantener</Text>
                    </TouchableOpacity>
                )}
                {hazard.status === 'published' && (
                    <TouchableOpacity style={[styles.mediaBtn, styles.mediaBtnRemove]} disabled={busy} onPress={remove}>
                        {busy ? <ActivityIndicator color={DS.redLight} /> : <Text style={styles.mediaBtnRemoveText}>Quitar del mapa</Text>}
                    </TouchableOpacity>
                )}
            </View>
        </View>
    );
}

function Review({ hazard, position, flaggedTab, bottom, onBack, onDone, onUnauthorized, onShowMap }: {
    hazard: ModHazard;
    position: string;
    flaggedTab: boolean;
    bottom: number;
    onBack: () => void;
    onDone: (h: ModHazard, advance: boolean) => void;
    onUnauthorized: () => void;
    onShowMap: () => void;
}) {
    const [variant, setVariant] = useState<'public' | 'original'>('public');
    const [bust, setBust] = useState(0);
    const [busy, setBusy] = useState(false);
    const [rejectOpen, setRejectOpen] = useState(false);
    const [reason, setReason] = useState<RejectReason>('no_averia');
    const [boxes, setBoxes] = useState<number[][] | null>(null);
    const [photoSize, setPhotoSize] = useState({ w: 1, h: 1 });

    /** true si salió bien. */
    const run = async (fn: () => Promise<ModHazard>, advance: boolean): Promise<boolean> => {
        setBusy(true);
        try {
            const updated = await fn();
            setBust(b => b + 1);
            onDone(updated, advance);
            return true;
        } catch (e) {
            if (isUnauthorized(e)) onUnauthorized();
            else Alert.alert('No se pudo', (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail ?? 'Probá de nuevo.');
            return false;
        } finally {
            setBusy(false);
        }
    };

    const [categoryOpen, setCategoryOpen] = useState(false);
    const changeCategory = () => setCategoryOpen(true);

    // La foto se muestra entera (marco con la proporción de la foto), así que las
    // coordenadas del toque relativas al marco son fracciones de la foto, que es
    // lo que espera blur_boxes. Con un marco 3:2 y «cover» una foto vertical
    // salía recortada y el cuadrado tapaba otra zona.
    const [aspect, setAspect] = useState(3 / 2);
    // «Publicar» espera a que se vea la foto de ESTA avería (al avanzar se reusa
    // la pantalla): no se publica algo que no se revisó.
    const [photoReadyFor, setPhotoReadyFor] = useState<number | null>(null);
    const onPhotoAspect = useCallback((r: number) => { setAspect(r); setPhotoReadyFor(hazard.id); }, [hazard.id]);
    // Tapar a mano: cada toque agrega un cuadrado (20 % del ancho) centrado ahí.
    const addBox = (e: GestureResponderEvent) => {
        if (!boxes) return;
        // En la web locationX/Y llegan vacíos: se calculan con el rectángulo del marco.
        const ne = e.nativeEvent as typeof e.nativeEvent & { clientX?: number; clientY?: number };
        const rect = (e.currentTarget as unknown as { getBoundingClientRect?: () => DOMRect }).getBoundingClientRect?.();
        const locationX = typeof ne.locationX === 'number' ? ne.locationX : rect && ne.clientX != null ? ne.clientX - rect.left : NaN;
        const locationY = typeof ne.locationY === 'number' ? ne.locationY : rect && ne.clientY != null ? ne.clientY - rect.top : NaN;
        if (!Number.isFinite(locationX) || !Number.isFinite(locationY)) return;
        const w = 0.2, h = 0.2 * (photoSize.w / photoSize.h);
        const x = Math.min(Math.max(locationX / photoSize.w - w / 2, 0), 1 - w);
        const y = Math.min(Math.max(locationY / photoSize.h - h / 2, 0), 1 - Math.min(h, 1));
        setBoxes([...boxes, [x, y, w, Math.min(h, 1)]]);
    };

    const ctx = hazard.context;
    const rows: [string, string, boolean?][] = [
        ['Ubicación', `${hazard.accuracy_m != null ? `±${Math.round(hazard.accuracy_m)} m · ` : ''}${hazard.barrio ?? hazard.city ?? '—'}`],
        ['Foto', `${ago(hazard.taken_at)} · cámara de la app`, true],
        ['Cerca', ctx.reports_within_300m > 0 ? `${ctx.reports_within_300m} «sin luz» a 300 m` : 'Sin reportes «sin luz» a 300 m', ctx.reports_within_300m > 0],
        ['ANDE', ctx.nearest_active_ande_m != null ? `Corte activo a ${(ctx.nearest_active_ande_m / 1000).toFixed(1).replace('.', ',')} km` : 'Sin cortes activos cerca'],
        ['Quien lo mandó', `${ctx.sender.alias} · ${ctx.sender.published} publicadas, ${ctx.sender.rejected} rechazadas`],
    ];

    return (
        <View style={{ flex: 1 }}>
            <Header title={position} onBack={onBack} />
            <ScrollView contentContainerStyle={styles.reviewBody}>
                <View style={styles.reviewHead}>
                    <Text style={styles.chip}>AVERÍA</Text>
                    <Text style={styles.reviewTitle}>{hazard.category_label}</Text>
                    <Text style={styles.link} onPress={changeCategory}>Cambiar</Text>
                </View>
                <ChoiceSheet
                    visible={categoryOpen}
                    title="Cambiar categoría"
                    choices={CATEGORIES.map(c => ({ id: c.id, label: c.label }))}
                    selected={hazard.category}
                    onChoose={id => run(() => editHazard(hazard.id, { category: id as (typeof CATEGORIES)[number]['id'] }), false)}
                    onClose={() => setCategoryOpen(false)}
                />
                <Pressable onPress={addBox} disabled={!boxes || busy} style={[styles.reviewFrame, { aspectRatio: aspect }]} onLayout={e => setPhotoSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
                    <ModPhoto id={hazard.id} variant={boxes ? 'original' : variant} bust={bust} style={styles.reviewPhoto} onAspect={onPhotoAspect} />
                    {boxes?.map((b, i) => (
                        <View key={i} pointerEvents="none" style={[styles.box, { left: b[0] * photoSize.w, top: b[1] * photoSize.h, width: b[2] * photoSize.w, height: b[3] * photoSize.h }]} />
                    ))}
                </Pressable>
                {boxes ? (
                    <View style={styles.toolRow}>
                        <Text style={styles.toolHint}>Tocá la foto donde hay que tapar ({boxes.length})</Text>
                        <SmallBtn label="Cancelar" onPress={() => setBoxes(null)} />
                        <SmallBtn label="Guardar" strong disabled={busy} onPress={async () => {
                            // Los cuadrados se descartan recién cuando se guardaron: si falla, quedan para reintentar.
                            const b = boxes;
                            if (await run(() => editHazard(hazard.id, { blur_boxes: [...(hazard.blur_boxes ?? []), ...b] }), false)) setBoxes(null);
                        }} />
                    </View>
                ) : (
                    <View style={styles.toolRow}>
                        <SmallBtn label={variant === 'public' ? 'Ver original' : 'Ver tapada'} onPress={() => setVariant(v => (v === 'public' ? 'original' : 'public'))} />
                        <SmallBtn label="Tapar otra zona" onPress={() => setBoxes([])} />
                        <SmallBtn label="Ver en el mapa" onPress={onShowMap} />
                    </View>
                )}
                {flaggedTab && Object.keys(hazard.flags).length > 0 && (
                    <View style={styles.flagBox}>
                        <Text style={styles.flagTitle}>Denuncias</Text>
                        {Object.entries(hazard.flags).map(([k, n]) => <Text key={k} style={styles.flagLine}>{n} × {FLAG_LABELS[k] ?? k}</Text>)}
                        <Text style={styles.flagNote}>{hazard.hidden_by_flags ? 'Oculta hasta que decidas.' : 'Sigue publicada mientras tanto.'}</Text>
                    </View>
                )}
                <View style={styles.meta}>
                    {rows.map(([k, v, ok], i) => (
                        <View key={k} style={[styles.metaRow, i < rows.length - 1 && styles.metaDivider]}>
                            <Text style={styles.metaKey}>{k}</Text>
                            <Text style={[styles.metaVal, ok && { color: DS.greenLight }]}>{v}</Text>
                        </View>
                    ))}
                </View>
                {hazard.comment ? <Text style={styles.comment}>Comentario: «{hazard.comment}»</Text> : null}
            </ScrollView>
            <View style={[styles.actions, { paddingBottom: bottom + 12 }]}>
                {flaggedTab ? (
                    <>
                        <ActionBtn label="Mantener" onPress={() => run(() => resolveFlags(hazard.id, 'keep'), true)} disabled={busy || boxes !== null} />
                        <ActionBtn label="Quitar foto" danger onPress={() => run(() => resolveFlags(hazard.id, 'remove_photo'), true)} disabled={busy || boxes !== null} />
                        <ActionBtn label="Quitar avería" danger onPress={() => run(() => resolveFlags(hazard.id, 'remove'), true)} disabled={busy} />
                    </>
                ) : hazard.status === 'pending' ? (
                    <>
                        <ActionBtn label="Rechazar" danger onPress={() => setRejectOpen(true)} disabled={busy} />
                        {/* Mientras se tapan zonas, los cuadrados solo existen acá: primero
                            «Guardar» (o «Cancelar»), después publicar. */}
                        <ActionBtn label="Publicar" primary wide onPress={() => run(() => publishHazard(hazard.id), true)} disabled={busy || boxes !== null || photoReadyFor !== hazard.id} />
                    </>
                ) : (
                    <ActionBtn label="Quitar avería" danger onPress={() => run(() => resolveFlags(hazard.id, 'remove'), true)} disabled={busy} />
                )}
            </View>
            <Modal visible={rejectOpen} transparent animationType="slide" onRequestClose={() => setRejectOpen(false)}>
                <Pressable style={styles.backdrop} onPress={() => setRejectOpen(false)} />
                <View style={[styles.sheet, { paddingBottom: bottom + 20 }]}>
                    <Text style={styles.sheetTitle}>¿Por qué no se publica?</Text>
                    {REJECT_REASONS.map(r => {
                        const on = r.id === reason;
                        return (
                            <TouchableOpacity key={r.id} style={styles.reasonRow} onPress={() => setReason(r.id)}>
                                <View style={[styles.radio, on && { borderColor: DS.redLight }]}>{on && <View style={styles.radioDot} />}</View>
                                <Text style={styles.reasonText}>{r.label}</Text>
                            </TouchableOpacity>
                        );
                    })}
                    <Text style={styles.sheetNote}>El motivo va en el aviso al autor. «Contenido inapropiado» no lo avisa y bloquea el dispositivo para avisos de avería.</Text>
                    <TouchableOpacity style={styles.rejectBtn} onPress={() => { setRejectOpen(false); run(() => rejectHazard(hazard.id, reason), true); }}>
                        <Text style={styles.rejectText}>Rechazar</Text>
                    </TouchableOpacity>
                </View>
            </Modal>
        </View>
    );
}

function SmallBtn({ label, onPress, strong, disabled }: { label: string; onPress: () => void; strong?: boolean; disabled?: boolean }) {
    return (
        <TouchableOpacity style={[styles.small, strong && { borderColor: DS.amber }, disabled && { opacity: 0.5 }]} onPress={onPress} disabled={disabled}>
            <Text style={[styles.smallText, strong && { color: DS.amber, fontWeight: '700' }]}>{label}</Text>
        </TouchableOpacity>
    );
}

function ActionBtn({ label, onPress, disabled, danger, primary, wide }: {
    label: string; onPress: () => void; disabled?: boolean; danger?: boolean; primary?: boolean; wide?: boolean;
}) {
    return (
        <TouchableOpacity onPress={onPress} disabled={disabled}
            style={[styles.action, wide && { flex: 1.4 }, danger && styles.actionDanger, primary && styles.actionPrimary, disabled && { opacity: 0.6 }]}>
            {primary && <Check size={18} color={DS.ink} />}
            <Text style={[styles.actionText, danger && { color: DS.redLight }, primary && { color: DS.ink }]}>{label}</Text>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { color: DS.text, fontSize: 19, fontWeight: '600' },
    loginBody: { padding: 20, gap: 12, maxWidth: 480, width: '100%', alignSelf: 'center' },
    shield: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(251,191,36,0.12)', alignItems: 'center', justifyContent: 'center' },
    h1: { color: DS.text, fontSize: 22, fontWeight: '800' },
    lead: { color: DS.textMid, fontSize: 14, lineHeight: 20 },
    label: { color: DS.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 0.6, marginTop: 4 },
    input: { height: 48, borderRadius: 10, borderWidth: 1, borderColor: DS.border, paddingHorizontal: 14, color: DS.text, fontSize: 15 },
    codeInput: { fontSize: 22, letterSpacing: 8, fontWeight: '700', textAlign: 'center', borderColor: DS.amber },
    hint: { color: DS.textMuted, fontSize: 12 },
    link: { color: DS.amber, fontWeight: '700', fontSize: 13 },
    error: { color: DS.redLight, fontSize: 13 },
    primary: { minHeight: 52, borderRadius: 12, backgroundColor: DS.amber, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
    primaryText: { color: DS.ink, fontSize: 16, fontWeight: '800' },
    note: { color: DS.textMuted, fontSize: 12, textAlign: 'center', lineHeight: 17 },
    tabsScroll: { flexGrow: 0, flexShrink: 0 },
    tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingBottom: 12 },
    tab: { height: 34, paddingHorizontal: 14, borderRadius: 17, borderWidth: 1, borderColor: '#475569', flexDirection: 'row', alignItems: 'center', gap: 6 },
    tabOn: { backgroundColor: DS.amber, borderColor: DS.amber },
    tabText: { color: DS.textMid, fontSize: 13 },
    tabTextOn: { color: DS.ink, fontWeight: '800' },
    tabCount: { color: DS.ink, backgroundColor: DS.amber, fontSize: 11, fontWeight: '800', borderRadius: 9, paddingHorizontal: 6, overflow: 'hidden' },
    tabCountOn: { color: DS.amber, backgroundColor: DS.ink },
    list: { paddingHorizontal: 16, gap: 10, maxWidth: 720, width: '100%', alignSelf: 'center' },
    empty: { color: DS.textMuted, fontSize: 14, textAlign: 'center', marginTop: 40 },
    item: { flexDirection: 'row', gap: 12, backgroundColor: DS.surface, borderRadius: 12, padding: 10 },
    thumb: { width: 76, height: 76, borderRadius: 8 },
    mediaHint: { color: DS.textMuted, fontSize: 12, lineHeight: 17, paddingHorizontal: 16, paddingBottom: 10 },
    mediaTile: { backgroundColor: HAZARD_BG, alignItems: 'center', justifyContent: 'center' },
    mediaTileZone: { backgroundColor: 'rgba(239,68,68,0.14)' },
    mediaSource: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    mediaSourceText: { flex: 1, color: DS.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
    mediaBtn: { flex: 1, minHeight: 36, borderRadius: 8, borderWidth: 1, borderColor: '#475569', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
    mediaBtnText: { color: DS.text, fontSize: 13 },
    mediaBtnRemove: { backgroundColor: 'rgba(239,68,68,0.15)', borderColor: 'rgba(239,68,68,0.45)' },
    mediaBtnRemoveText: { color: DS.redLight, fontSize: 13, fontWeight: '800' },
    itemTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
    itemTitle: { color: DS.text, fontSize: 15, fontWeight: '800', flexShrink: 1 },
    itemTime: { color: DS.textMuted, fontSize: 11 },
    itemPlace: { color: DS.textMid, fontSize: 13 },
    itemContext: { color: DS.greenLight, fontSize: 12 },
    itemFlag: { color: DS.redLight, fontSize: 12 },
    reviewBody: { paddingHorizontal: 16, paddingBottom: 16, gap: 10, maxWidth: 720, width: '100%', alignSelf: 'center' },
    reviewHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    chip: { backgroundColor: HAZARD_BG, color: HAZARD_COLOR, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
    reviewTitle: { color: DS.text, fontSize: 18, fontWeight: '800', flex: 1 },
    reviewFrame: { width: '100%', alignSelf: 'center', borderRadius: 12, overflow: 'hidden', backgroundColor: DS.surfaceVar },
    reviewPhoto: { width: '100%', height: '100%' },
    box: { position: 'absolute', borderWidth: 2, borderColor: DS.amber, backgroundColor: 'rgba(251,191,36,0.25)' },
    toolRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
    toolHint: { color: DS.textMid, fontSize: 12, flexBasis: '100%' },
    small: { height: 32, paddingHorizontal: 10, borderRadius: 8, borderWidth: 1, borderColor: DS.border, justifyContent: 'center' },
    smallText: { color: DS.textMid, fontSize: 12 },
    flagBox: { backgroundColor: 'rgba(239,68,68,0.10)', borderRadius: 12, padding: 12, gap: 4 },
    flagTitle: { color: DS.text, fontSize: 14, fontWeight: '800' },
    flagLine: { color: DS.textMid, fontSize: 13 },
    flagNote: { color: DS.textMuted, fontSize: 12, marginTop: 4 },
    meta: { backgroundColor: DS.surface, borderRadius: 12, paddingHorizontal: 12 },
    metaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 8 },
    metaDivider: { borderBottomWidth: 1, borderBottomColor: DS.border },
    metaKey: { color: DS.textMuted, fontSize: 12 },
    metaVal: { color: DS.text, fontSize: 12, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
    comment: { color: DS.textMuted, fontSize: 12 },
    actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: DS.border, backgroundColor: DS.bg },
    action: { flex: 1, minHeight: 50, borderRadius: 12, borderWidth: 1, borderColor: DS.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
    actionDanger: { backgroundColor: 'rgba(239,68,68,0.15)', borderColor: 'rgba(239,68,68,0.45)' },
    actionPrimary: { backgroundColor: DS.green, borderColor: DS.green },
    actionText: { color: DS.text, fontSize: 15, fontWeight: '800' },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' },
    sheet: { backgroundColor: DS.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 18, gap: 4 },
    sheetTitle: { color: DS.text, fontSize: 20, fontWeight: '800', marginBottom: 6 },
    reasonRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: DS.border },
    radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#475569', alignItems: 'center', justifyContent: 'center' },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: DS.redLight },
    reasonText: { color: DS.text, fontSize: 15 },
    sheetNote: { color: DS.textMuted, fontSize: 12, marginVertical: 8, lineHeight: 17 },
    rejectBtn: { minHeight: 50, borderRadius: 12, backgroundColor: DS.red, alignItems: 'center', justifyContent: 'center' },
    rejectText: { color: '#fff', fontSize: 15, fontWeight: '800' },
});
