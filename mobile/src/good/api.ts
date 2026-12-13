import apiClient from '../api/client';

/** Buenas noticias (docs/design/buenas-noticias.md). */
export type GoodNewsHours = 1 | 24;
export type GoodNewsKind = 'restored' | 'hay_luz' | 'power_zone';

export interface GoodNewsItem {
    kind: GoodNewsKind;
    /** Barrio o lugar; puede faltar en una zona con luz del temporal. */
    place: string | null;
    city: string | null;
    /** Vecinos que avisaron «Hay luz» (kind hay_luz); 1 en los demás. */
    count: number | null;
    /** Cuánto duró el corte (solo kind restored, si se sabe). */
    minutes: number | null;
    at: string;
    latitude: number | null;
    longitude: number | null;
}

export interface GoodNews {
    hours: GoodNewsHours;
    items: GoodNewsItem[];
}

export async function fetchGoodNews(hours: GoodNewsHours): Promise<GoodNews> {
    const res = await apiClient.get<GoodNews>('/good-news', { params: { hours } });
    return res.data;
}

/** Lugares distintos con buenas noticias (para «Volvió la luz en N lugares»). */
export function placesCount(items: GoodNewsItem[]): number {
    // Barrio y ciudad juntos: «Centro» de Luque y de Asunción son dos lugares.
    return new Set(items.map(i => (i.place ? `${i.place}|${i.city ?? ''}` : i.city || `${i.kind}:${i.at}`).toLowerCase())).size;
}
