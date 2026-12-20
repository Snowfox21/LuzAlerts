import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient from '../api/client';
import type { Hazard, HazardCategory } from '../hazards/api';

/** Moderación (docs/design/moderacion.md). El token se guarda en el teléfono;
 *  la seguridad la pone el servidor, no la entrada oculta. */
const TOKEN_KEY = '@luzalerts_moderation_token';

export interface ModHazard extends Hazard {
    status: 'pending' | 'published' | 'rejected' | 'removed';
    accuracy_m: number | null;
    taken_at: string;
    created_at: string;
    reject_reason: string | null;
    hidden_by_flags: boolean;
    /** Zonas tapadas a mano: [[x, y, ancho, alto], ...] en fracciones de la foto. */
    blur_boxes: number[][] | null;
    flags: Record<string, number>;
    context: {
        reports_within_300m: number;
        nearest_active_ande_m: number | null;
        sender: { alias: string; published: number; rejected: number };
    };
}

export type ModTab = 'pending' | 'flagged' | 'published';
export type RejectReason = 'no_averia' | 'no_se_entiende' | 'ubicacion' | 'duplicada' | 'inapropiado';

export const REJECT_REASONS: { id: RejectReason; label: string }[] = [
    { id: 'no_averia', label: 'En la foto no se ve una avería' },
    { id: 'no_se_entiende', label: 'La foto no se entiende' },
    { id: 'ubicacion', label: 'La ubicación no coincide' },
    { id: 'duplicada', label: 'Ya está publicada' },
    { id: 'inapropiado', label: 'Contenido inapropiado' },
];

export const FLAG_LABELS: Record<string, string> = {
    se_ve_mi_casa: '«Se ve mi casa»',
    persona: '«Se ve una persona o una patente»',
    no_es_averia: '«No es una avería»',
    ya_no_esta: '«Ya la arreglaron»',
    otro: '«Otro motivo»',
};

let tokenCache: string | null | undefined;

export async function getModToken(): Promise<string | null> {
    if (tokenCache !== undefined) return tokenCache;
    try { tokenCache = await AsyncStorage.getItem(TOKEN_KEY); } catch { tokenCache = null; }
    return tokenCache;
}

async function setModToken(token: string | null): Promise<void> {
    tokenCache = token;
    try {
        if (token) await AsyncStorage.setItem(TOKEN_KEY, token);
        else await AsyncStorage.removeItem(TOKEN_KEY);
    } catch {}
}

async function auth() {
    const token = await getModToken();
    return { Authorization: `Bearer ${token ?? ''}` };
}

/** 401 → la sesión venció: se borra y la pantalla vuelve al acceso. */
export function isUnauthorized(error: unknown): boolean {
    return (error as { response?: { status?: number } })?.response?.status === 401;
}

export async function requestCode(email: string): Promise<void> {
    await apiClient.post('/moderation/login', { email: email.trim().toLowerCase() });
}

export async function verifyCode(email: string, code: string): Promise<void> {
    const { data } = await apiClient.post<{ token: string }>('/moderation/verify', { email: email.trim().toLowerCase(), code });
    await setModToken(data.token);
}

export async function logout(): Promise<void> {
    try { await apiClient.post('/moderation/logout', null, { headers: await auth() }); } catch {}
    await setModToken(null);
}

export async function forgetSession(): Promise<void> {
    await setModToken(null);
}

export async function fetchCounts(): Promise<{ pending: number; flagged: number; messages?: number; email: string }> {
    const { data } = await apiClient.get('/moderation/me', { headers: await auth() });
    return data;
}

export async function fetchQueue(tab: ModTab): Promise<ModHazard[]> {
    const { data } = await apiClient.get<ModHazard[]>('/moderation/hazards', { params: { status: tab }, headers: await auth() });
    return data ?? [];
}

export async function publishHazard(id: number): Promise<ModHazard> {
    const { data } = await apiClient.post<ModHazard>(`/moderation/hazards/${id}/publish`, null, { headers: await auth() });
    return data;
}

export async function rejectHazard(id: number, reason: RejectReason): Promise<ModHazard> {
    const { data } = await apiClient.post<ModHazard>(`/moderation/hazards/${id}/reject`, { reason }, { headers: await auth() });
    return data;
}

export async function editHazard(id: number, patch: { category?: HazardCategory; blur_boxes?: number[][] }): Promise<ModHazard> {
    const { data } = await apiClient.patch<ModHazard>(`/moderation/hazards/${id}`, patch, { headers: await auth() });
    return data;
}

export async function resolveFlags(id: number, action: 'keep' | 'remove_photo' | 'remove'): Promise<ModHazard> {
    const { data } = await apiClient.post<ModHazard>(`/moderation/hazards/${id}/flags/resolve`, { action }, { headers: await auth() });
    return data;
}

/** «Quitar del mapa» una publicada (p. ej. algo de los medios que está mal). */
export async function removeHazard(id: number): Promise<ModHazard> {
    const { data } = await apiClient.post<ModHazard>(`/moderation/hazards/${id}/remove`, {}, { headers: await auth() });
    return data;
}

/** URL de la foto para la moderación (pública u original) y los encabezados. */
export async function photoSource(id: number, variant: 'public' | 'original', bust: number) {
    const base = apiClient.defaults.baseURL ?? '';
    return { uri: `${base}/moderation/hazards/${id}/photo?variant=${variant}&v=${bust}`, headers: await auth() };
}

// ---------- mensajes de «Reportar un problema» (docs/design/respuestas.md) ----------

export interface ModFeedbackReply {
    id: number;
    author: 'team' | 'user';
    text: string;
    created_at: string;
}

export interface ModFeedback {
    id: number;
    kind: 'falla' | 'datos' | 'idea' | 'otro';
    text: string;
    email: string | null;
    tech: { app_version?: string; platform?: string; os_version?: string; device_model?: string; locale?: string } | null;
    created_at: string;
    last_activity_at: string;
    needs_reply: boolean;
    closed: boolean;
    /** El mensaje tiene dispositivo: la respuesta aparece en su app. */
    in_app: boolean;
    /** Ese dispositivo recibe avisos: le llega al instante. */
    push: boolean;
    replies: ModFeedbackReply[];
}

export async function fetchFeedback(): Promise<ModFeedback[]> {
    const { data } = await apiClient.get<ModFeedback[]>('/moderation/feedback', { headers: await auth() });
    return data ?? [];
}

export async function fetchFeedbackOne(id: number): Promise<ModFeedback> {
    const { data } = await apiClient.get<ModFeedback>(`/moderation/feedback/${id}`, { headers: await auth() });
    return data;
}

export async function replyFeedback(id: number, text: string): Promise<ModFeedback> {
    const { data } = await apiClient.post<ModFeedback>(`/moderation/feedback/${id}/reply`, { text }, { headers: await auth() });
    return data;
}

export async function closeFeedback(id: number): Promise<ModFeedback> {
    const { data } = await apiClient.post<ModFeedback>(`/moderation/feedback/${id}/close`, null, { headers: await auth() });
    return data;
}
