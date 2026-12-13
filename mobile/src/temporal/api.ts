import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient from '../api/client';
import { getOrCreateDeviceId } from '../utils/device';
import type { Hazard } from '../hazards/api';
import { newClientRef } from '../offline/queue';

/** Modo temporal (docs/design/modo-temporal.md). */
export const POWER_COLOR = '#4ADE80';
export const POWER_BG = 'rgba(74,222,128,0.14)';

export interface HayLuzReport {
    id: number;
    latitude: number;
    longitude: number;
    city: string | null;
    barrio: string | null;
    street: string | null;
    comment: string | null;
    confirmation_count: number;
    created_at: string;
    last_confirmed_at: string | null;
    expires_at: string;
    is_mine: boolean;
    resolved: boolean;
    kind: 'hay_luz';
}

/** Hay temporal mientras /hazards/ trae alguna zona roja o verde de medios. */
export const isStormActive = (hazards: Hazard[]) => hazards.some(h => h.kind === 'zone' || h.kind === 'power');
export const isPowerZone = (h: Hazard) => h.kind === 'power';

/** Id del temporal: la zona más vieja (roja o verde). Cambia con el próximo temporal. */
export function stormKey(hazards: Hazard[]): string | null {
    const zones = hazards.filter(h => h.kind === 'zone' || h.kind === 'power');
    if (zones.length === 0) return null;
    return String(Math.min(...zones.map(z => z.id)));
}

const STORM_SEEN_KEY = '@luzalerts_storm_seen';
export async function stormSheetSeen(key: string): Promise<boolean> {
    try { return (await AsyncStorage.getItem(STORM_SEEN_KEY)) === key; } catch { return true; }
}
export async function markStormSeen(key: string): Promise<void> {
    try { await AsyncStorage.setItem(STORM_SEEN_KEY, key); } catch {}
}

// «Tengo luz, marcarlo» desde el onboarding: el mapa abre la hoja al llegar.
const PENDING_MARK_KEY = '@luzalerts_pending_hay_luz';
export async function setPendingMark(): Promise<void> {
    try { await AsyncStorage.setItem(PENDING_MARK_KEY, '1'); } catch {}
}
export async function takePendingMark(): Promise<boolean> {
    try {
        const v = await AsyncStorage.getItem(PENDING_MARK_KEY);
        if (v) await AsyncStorage.removeItem(PENDING_MARK_KEY);
        return v === '1';
    } catch { return false; }
}

export async function fetchHayLuz(): Promise<HayLuzReport[]> {
    const device_id = await getOrCreateDeviceId();
    const { data } = await apiClient.get<HayLuzReport[]>('/reports/', { params: { kind: 'hay_luz', device_id } });
    return (data || []).filter(r => r.latitude && r.longitude);
}

/** Cuerpo de POST /reports/ para «Hay luz»; también lo guarda la cola sin señal. */
/** Cuerpo de POST /reports/ para «Hay luz»; client_ref es el id de este envío. */
export async function hayLuzPayload(latitude: number, longitude: number, comment: string) {
    const device_id = await getOrCreateDeviceId();
    return { device_id, latitude, longitude, kind: 'hay_luz', comment: comment.trim() || null, client_ref: newClientRef() };
}

/** Manda el cuerpo que armó hayLuzPayload: si falla sin señal, el mismo va a la cola. */
export async function markHayLuz(payload: Awaited<ReturnType<typeof hayLuzPayload>>): Promise<HayLuzReport> {
    const { data } = await apiClient.post<HayLuzReport>('/reports/', payload);
    return data;
}

/** «Yo también tengo luz»: un reporte propio cerca, que renueva las 12 h del otro. */
export async function confirmHayLuz(id: number, latitude: number, longitude: number): Promise<HayLuzReport> {
    const device_id = await getOrCreateDeviceId();
    const { data } = await apiClient.post<HayLuzReport>(`/reports/${id}/corroborate`, { device_id, latitude, longitude });
    return data;
}

/** El autor: «Sigo sin luz» / «Sigue habiendo luz». Renueva las 12 h. */
export async function stillReport(id: number) {
    const device_id = await getOrCreateDeviceId();
    const { data } = await apiClient.post(`/reports/${id}/still`, { device_id });
    return data as { id: number; last_confirmed_at: string | null; expires_at: string };
}
