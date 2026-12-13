import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient from '../api/client';

/**
 * Luz por distrito (docs/design/distritos.md): tarjeta de arriba del mapa,
 * capa de distritos, pantalla de estadísticas y ranking.
 */

export const DISTRICT_HOURS = [1, 3, 6, 12, 24] as const;
export type DistrictHours = (typeof DISTRICT_HOURS)[number];
export const DEFAULT_DISTRICT_HOURS: DistrictHours = 24;

export type DistrictLevel = 'district' | 'department';

export interface DistrictRef {
    id: number;
    name: string;
    department: { id: number; name: string };
}

export interface DistrictNow {
    active: number;
    planned: number;
    reports: number;
    hazards: number;
}

export interface DistrictStats extends DistrictRef {
    hours: DistrictHours;
    /** % del tiempo sin cortes: entero, o con un decimal entre 99 y 100. */
    pct_powered: number;
    outages: number;
    outage_minutes: number;
    avg_outage_minutes: number | null;
    reports_hay_luz: number;
    reports_sin_luz: number;
    now: DistrictNow;
    buckets: { start: string; outage_minutes: number }[];
    top_barrios: { name: string; outages: number; outage_minutes: number }[];
    /** Lo bueno del período (docs/design/buenas-noticias.md); falta en un servidor viejo. */
    good?: { restored_barrios: string[]; pct_change: number };
}

export interface AreaStat {
    id: number;
    name: string;
    department_id: number;
    department: string;
    pct_powered: number;
    outages: number;
    outage_minutes: number;
    /** Avisos de vecinos en el período. */
    reports?: number;
    /** Sin cortes de ANDE y con menos de 3 avisos: la capa lo pinta gris (frescura.md). */
    low_data?: boolean;
}

export interface AreaFeature {
    type: 'Feature';
    id: number;
    properties: { id: number; name: string; department_id: number };
    geometry: { type: 'Polygon' | 'MultiPolygon'; coordinates: number[][][] | number[][][][] };
}

export interface AreaCollection {
    type: 'FeatureCollection';
    features: AreaFeature[];
}

/** Distrito del punto. null si cae fuera (o todavía no se cargaron los bordes). */
export async function fetchDistrictAt(latitude: number, longitude: number): Promise<DistrictRef | null> {
    try {
        const { data } = await apiClient.get<DistrictRef>('/districts/at', { params: { lat: latitude, lon: longitude } });
        return data;
    } catch (err: any) {
        if (err?.response?.status === 404) return null;
        throw err;
    }
}

export async function fetchDistrictStats(id: number, hours: DistrictHours): Promise<DistrictStats> {
    const { data } = await apiClient.get<DistrictStats>(`/districts/${id}/stats`, { params: { hours } });
    return data;
}

export async function fetchAreaStats(level: DistrictLevel, hours: DistrictHours): Promise<AreaStat[]> {
    const { data } = await apiClient.get<{ items: AreaStat[] }>('/districts/stats', { params: { level, hours } });
    return data?.items ?? [];
}

// Los bordes casi no cambian: se piden una vez por sesión de la app.
const geoCache: Partial<Record<DistrictLevel, Promise<AreaCollection>>> = {};

export function fetchAreaGeo(level: DistrictLevel): Promise<AreaCollection> {
    if (!geoCache[level]) {
        geoCache[level] = apiClient
            .get<AreaCollection>('/districts/geo', { params: { level } })
            .then(r => r.data)
            .catch(err => {
                delete geoCache[level];
                throw err;
            });
    }
    return geoCache[level]!;
}

// --- Preferencias -----------------------------------------------------------

const HOURS_KEY = '@luzalerts_district_hours';
const LAYER_KEY = '@luzalerts_district_layer';

export async function getDistrictHours(): Promise<DistrictHours> {
    try {
        const raw = Number(await AsyncStorage.getItem(HOURS_KEY));
        return (DISTRICT_HOURS as readonly number[]).includes(raw) ? (raw as DistrictHours) : DEFAULT_DISTRICT_HOURS;
    } catch {
        return DEFAULT_DISTRICT_HOURS;
    }
}

export function saveDistrictHours(hours: DistrictHours): void {
    AsyncStorage.setItem(HOURS_KEY, String(hours)).catch(() => {});
}

export async function getDistrictLayer(): Promise<boolean> {
    try {
        return (await AsyncStorage.getItem(LAYER_KEY)) === '1';
    } catch {
        return false;
    }
}

export function saveDistrictLayer(on: boolean): void {
    AsyncStorage.setItem(LAYER_KEY, on ? '1' : '0').catch(() => {});
}
