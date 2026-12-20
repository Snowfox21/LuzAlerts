import { useSyncExternalStore } from 'react';
import apiClient from '../api/client';
import { getOrCreateDeviceId } from '../utils/device';

/**
 * Mis mensajes (docs/design/respuestas.md): las conversaciones de «Reportar un
 * problema» de este dispositivo, con las respuestas del equipo. Se piden con el
 * device_id, como el resto de los datos del dispositivo.
 */
export type FeedbackKind = 'falla' | 'datos' | 'idea' | 'otro';

export interface FeedbackReply {
    id: number;
    author: 'team' | 'user';
    text: string;
    created_at: string;
}

export interface FeedbackThread {
    id: number;
    kind: FeedbackKind;
    text: string;
    created_at: string;
    last_activity_at: string;
    status: 'answered' | 'waiting';
    unread: number;
    replies: FeedbackReply[];
}

interface MineState {
    loaded: boolean;
    /** El último pedido falló (sin conexión): las pantallas ofrecen reintentar. */
    failed: boolean;
    unread: number;
    threads: FeedbackThread[];
}

let state: MineState = { loaded: false, failed: false, unread: 0, threads: [] };
const listeners = new Set<() => void>();

function setState(next: MineState) {
    state = next;
    listeners.forEach(l => l());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** Lo último que se sabe de Mis mensajes (para la fila de Ajustes y el punto de la pestaña). */
export function useMyMessages(): MineState {
    return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Pide la lista al servidor. Sin conexión deja lo que había y marca el fallo. */
export async function refreshMyMessages(): Promise<MineState> {
    if (state.failed) setState({ ...state, failed: false });
    try {
        const deviceId = await getOrCreateDeviceId();
        const { data } = await apiClient.get<{ unread: number; threads: FeedbackThread[] }>(
            `/feedback/mine/${encodeURIComponent(deviceId)}`,
        );
        setState({ loaded: true, failed: false, unread: data.unread, threads: data.threads });
    } catch {
        setState({ ...state, failed: true });
    }
    return state;
}

/** Marca leídas las respuestas de una conversación que está en pantalla. */
export async function markThreadRead(id: number): Promise<void> {
    const thread = state.threads.find(t => t.id === id);
    // Sin la conversación cargada (o sin nada nuevo) no se marca nada: la persona no la vio.
    if (!thread || thread.unread === 0) return;
    // Se baja ya, para que el punto se apague sin esperar al servidor.
    setState({
        ...state,
        unread: Math.max(0, state.unread - thread.unread),
        threads: state.threads.map(t => (t.id === id ? { ...t, unread: 0 } : t)),
    });
    // Solo hasta la última respuesta que se mostró: una que llegue mientras tanto sigue sin leer.
    const upToId = thread.replies.reduce((max, r) => Math.max(max, r.id), 0) || undefined;
    try {
        await apiClient.post(`/feedback/${id}/read`, { device_id: await getOrCreateDeviceId(), up_to_id: upToId });
    } catch {}
}

/** Contestar en la conversación. Devuelve la conversación actualizada. */
export async function sendThreadReply(id: number, text: string): Promise<FeedbackThread> {
    const { data } = await apiClient.post<FeedbackThread>(`/feedback/${id}/replies`, {
        device_id: await getOrCreateDeviceId(),
        text,
    });
    setState({ ...state, threads: [data, ...state.threads.filter(t => t.id !== id)] });
    return data;
}

/** «Eliminar mis datos» o un dispositivo nuevo: no queda nada que mostrar. */
export function forgetMyMessages() {
    setState({ loaded: false, failed: false, unread: 0, threads: [] });
}
