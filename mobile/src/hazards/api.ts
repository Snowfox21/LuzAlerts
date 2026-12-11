import { Platform } from 'react-native';
import apiClient from '../api/client';
import { t } from '../i18n';

/** Averías con foto (docs/design/averia.md) y de medios (docs/design/averia-fuente-externa.md). */
export type HazardCategory = 'cable' | 'poste' | 'chispas' | 'arbol_cables' | 'arbol_calle' | 'otra';

export interface HazardSource {
    outlet: string;
    url: string;
    title?: string | null;
}

export interface Hazard {
    id: number;
    /** "user": con foto, revisada. "media": de notas de medios, sin foto. */
    source?: 'user' | 'media';
    /** "zone": zona afectada (evento masivo), un círculo de radius_m. */
    kind?: 'point' | 'zone' | 'power';
    radius_m?: number | null;
    /** La más nueva primero. */
    sources?: HazardSource[];
    category: HazardCategory;
    category_label: string;
    latitude: number;
    longitude: number;
    city: string | null;
    barrio: string | null;
    street: string | null;
    comment: string | null;
    published_at: string | null;
    seen_count: number;
    photo_url: string | null;
}

export const isZone = (h: Hazard) => h.kind === 'zone';
export const isMedia = (h: Hazard) => h.source === 'media';
export const ZONE_COLOR = '#EF4444';

export const HAZARD_COLOR = '#FB923C';
export const HAZARD_BG = 'rgba(251,146,60,0.14)';

export const CATEGORIES: { id: HazardCategory; label: string; sub?: string }[] = [
    { id: 'cable', label: 'Cable caído', sub: 'En el suelo, colgando o sobre un auto' },
    { id: 'poste', label: 'Poste caído o inclinado' },
    { id: 'chispas', label: 'Chispas, fuego o explosión', sub: 'En un transformador o en los cables' },
    { id: 'arbol_cables', label: 'Árbol o rama sobre los cables' },
    { id: 'arbol_calle', label: 'Árbol caído en la calle', sub: 'Tronco o ramas que cortan el paso. Te ayudamos a avisar a la Municipalidad' },
    { id: 'otra', label: 'Otra avería' },
];

// CATEGORIES queda en español para la moderación; la app muestra estas.
const CATEGORY_KEY = {
    cable: 'cable', poste: 'poste', chispas: 'chispas', arbol_cables: 'arbolCables', arbol_calle: 'arbolCalle', otra: 'otra',
} as const satisfies Record<HazardCategory, string>;
const CATEGORY_SUB_KEY: Partial<Record<HazardCategory, 'cableSub' | 'chispasSub' | 'arbolCalleSub'>> = {
    cable: 'cableSub', chispas: 'chispasSub', arbol_calle: 'arbolCalleSub',
};

/** Nombre de la categoría en el idioma de la app. */
export const categoryLabel = (c: HazardCategory): string =>
    c in CATEGORY_KEY ? t(`hazardCat.${CATEGORY_KEY[c]}`) : t('status.hazard');

/** Aclaración de la categoría (si tiene) en el idioma de la app. */
export const categorySub = (c: HazardCategory): string | undefined => {
    const key = CATEGORY_SUB_KEY[c];
    return key ? t(`hazardCat.${key}`) : undefined;
};
export const isTreeCategory = (c: HazardCategory) => c === 'arbol_calle' || c === 'arbol_cables';

export async function fetchHazards(): Promise<Hazard[]> {
    const { data } = await apiClient.get<Hazard[]>('/hazards/');
    return data ?? [];
}

export async function getHazard(id: number): Promise<Hazard> {
    const { data } = await apiClient.get<Hazard>(`/hazards/${id}`);
    return data;
}

export async function markHazardSeen(id: number, deviceId: string): Promise<Hazard> {
    const { data } = await apiClient.post<Hazard>(`/hazards/${id}/seen`, { device_id: deviceId });
    return data;
}

export type FlagReason = 'se_ve_mi_casa' | 'persona' | 'no_es_averia' | 'ya_no_esta' | 'otro';

/** Motivos para denunciar una foto, en el idioma de la app. */
export const flagReasons = (): { id: FlagReason; label: string }[] => [
    { id: 'se_ve_mi_casa', label: t('hazard.photoReason.myHouse') },
    { id: 'persona', label: t('hazard.photoReason.person') },
    { id: 'no_es_averia', label: t('hazard.photoReason.notHazard') },
    { id: 'ya_no_esta', label: t('hazard.photoReason.fixed') },
    { id: 'otro', label: t('hazard.reason.other') },
];

export async function flagHazard(id: number, deviceId: string, reason: FlagReason): Promise<void> {
    await apiClient.post(`/hazards/${id}/flag`, { device_id: deviceId, reason });
}

export interface NewHazard {
    deviceId: string;
    category: HazardCategory;
    latitude: number;
    longitude: number;
    accuracy: number | null;
    takenAt: Date;
    comment: string;
    photoUri: string;
}

/** Mandar la avería (multipart). En la web la foto es un blob/data URI y se
 *  convierte a archivo; en el teléfono alcanza con {uri, name, type}. */
export async function createHazard(h: NewHazard): Promise<{ id: number; status: string }> {
    const form = new FormData();
    form.append('device_id', h.deviceId);
    form.append('category', h.category);
    form.append('latitude', String(h.latitude));
    form.append('longitude', String(h.longitude));
    if (h.accuracy != null) form.append('accuracy_m', String(Math.round(h.accuracy)));
    form.append('taken_at', h.takenAt.toISOString());
    if (h.comment.trim()) form.append('comment', h.comment.trim());
    if (Platform.OS === 'web') {
        const blob = await (await fetch(h.photoUri)).blob();
        form.append('photo', blob, 'averia.jpg');
    } else {
        form.append('photo', { uri: h.photoUri, name: 'averia.jpg', type: 'image/jpeg' } as unknown as Blob);
    }
    const { data } = await apiClient.post('/hazards/', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 60000,
    });
    return data;
}

/** Mensaje de error del backend (detail) o uno genérico. */
export function hazardErrorMessage(error: unknown): string {
    const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    return t('hazard.sendFailed');
}
