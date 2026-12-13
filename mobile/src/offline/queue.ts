import AsyncStorage from '@react-native-async-storage/async-storage';
import axios from 'axios';
import apiClient from '../api/client';
import { addMyReportId } from '../utils/myReports';

/**
 * Avisos guardados sin señal (docs/design/envio-sin-conexion.md).
 *
 * Un aviso «Sin luz» o «Hay luz» que no se pudo mandar por falta de conexión
 * queda en el teléfono y se manda solo cuando vuelve la señal. Dura lo mismo
 * que un aviso en el mapa (12 h); si tiene más de 2 h, antes de mandarlo se
 * pregunta si sigue igual.
 */
export type QueuedKind = 'sin_luz' | 'hay_luz';

export interface QueuedReport {
    /** Id local, solo para la cola. */
    key: string;
    kind: QueuedKind;
    /** Cuerpo de POST /reports/ tal cual, con device_id. */
    payload: Record<string, unknown>;
    /** Para mostrar: barrio, ciudad o calle. */
    place: string | null;
    /** Milisegundos (Date.now()) de cuando se quiso mandar. */
    createdAt: number;
}

const KEY = 'luz.offlineQueue.v1';
export const MAX_AGE_MS = 12 * 60 * 60 * 1000;
export const ASK_AFTER_MS = 2 * 60 * 60 * 1000;

let cache: QueuedReport[] | null = null;
const listeners = new Set<(items: QueuedReport[]) => void>();

async function load(): Promise<QueuedReport[]> {
    if (cache) return cache;
    try {
        const raw = await AsyncStorage.getItem(KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        cache = Array.isArray(parsed) ? parsed : [];
    } catch {
        cache = [];
    }
    return cache;
}

/**
 * Guarda en el teléfono. La lista en memoria cambia igual; si el teléfono no la
 * pudo guardar (memoria llena), falla y quien llama decide.
 */
async function save(items: QueuedReport[]) {
    cache = items;
    listeners.forEach(l => l(items));
    await AsyncStorage.setItem(KEY, JSON.stringify(items));
}

/**
 * Id de un envío, para POST /reports/ (client_ref). Se pone antes del primer
 * intento y viaja con el aviso a la cola: si el servidor lo creó pero la
 * respuesta no llegó, el reintento devuelve el mismo reporte en vez de otro.
 */
export function newClientRef(): string {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
}

/** Los guardados que todavía sirven; los de más de 12 h se borran. */
export async function queuedReports(now = Date.now()): Promise<QueuedReport[]> {
    const items = await load();
    const alive = items.filter(i => now - i.createdAt < MAX_AGE_MS);
    if (alive.length !== items.length) await mutate(list => list.filter(i => now - i.createdAt < MAX_AGE_MS)).catch(() => {});
    return alive;
}

export function subscribeQueue(listener: (items: QueuedReport[]) => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

// Los cambios a la cola van en fila: dos que se pisan no se borran lo que hizo el otro.
let chain: Promise<unknown> = Promise.resolve();
function mutate(fn: (items: QueuedReport[]) => QueuedReport[]): Promise<void> {
    const run = chain.then(async () => { await save(fn(await load())); });
    chain = run.catch(() => {});
    return run;
}

/**
 * Guarda un aviso para mandarlo después. Falla si el teléfono no lo pudo guardar
 * (por ejemplo, sin espacio): así la pantalla no dice «Guardamos tu aviso» en falso.
 */
export async function enqueueReport(kind: QueuedKind, payload: Record<string, unknown>, place: string | null): Promise<QueuedReport> {
    const item: QueuedReport = {
        key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        kind,
        payload: payload.client_ref ? payload : { ...payload, client_ref: newClientRef() },
        place, createdAt: Date.now(),
    };
    try {
        await mutate(items => [...items.filter(i => Date.now() - i.createdAt < MAX_AGE_MS), item]);
    } catch (error) {
        // No quedó guardado: tampoco lo dejamos en memoria, para no mostrar algo que se pierde.
        await mutate(items => items.filter(i => i.key !== item.key)).catch(() => {});
        throw error;
    }
    return item;
}

/**
 * Lo saca de la cola. Si el teléfono no pudo guardar el cambio, el aviso puede
 * volver al abrir la app; el servidor no lo duplica gracias a client_ref.
 */
export function removeQueued(key: string): Promise<void> {
    return mutate(items => items.filter(i => i.key !== key)).catch(() => {});
}

/** «Eliminar mis datos»: lo guardado sin señal también se borra. */
export function clearQueue(): Promise<void> {
    return mutate(() => []);
}

const isQueued = async (key: string) => (await load()).some(i => i.key === key);

/** No hubo respuesta del servidor: sin señal, DNS, tiempo agotado. */
export function isNetworkError(error: unknown): boolean {
    return axios.isAxiosError(error) && !error.response;
}

// Claves que se están mandando ahora: el mismo aviso nunca sale dos veces a la vez.
const sending = new Set<string>();

// Después de un 429 o 5xx, cuándo se puede probar de nuevo: 2, 4, 8… hasta 30 min.
const RETRY_BASE_MS = 2 * 60 * 1000;
const RETRY_MAX_MS = 30 * 60 * 1000;
const retryAt = new Map<string, { tries: number; until: number }>();
const forget = (key: string) => { retryAt.delete(key); confirmedKeys.delete(key); };

/**
 * POST /reports/. Solo si el servidor no conoce el dispositivo (404: se instaló
 * sin señal y nunca se registró) se registra con POST /users/ y se prueba una
 * vez más. Así un aviso que espera no gasta el límite de /users/ en cada intento.
 */
async function postReport(item: QueuedReport) {
    try {
        return await apiClient.post<{ id?: number }>('/reports/', item.payload);
    } catch (error) {
        if (!axios.isAxiosError(error) || error.response?.status !== 404) throw error;
        await apiClient.post('/users/', { device_id: item.payload.device_id });
        return await apiClient.post<{ id?: number }>('/reports/', item.payload);
    }
}

/** Manda uno. 'busy' si ya se está mandando o si se borró de la cola mientras tanto. */
async function sendOne(item: QueuedReport): Promise<'sent' | 'rejected' | 'offline' | 'later' | 'busy'> {
    if (sending.has(item.key) || !(await isQueued(item.key))) return 'busy';
    sending.add(item.key);
    try {
        const { data } = await postReport(item);
        if (item.kind === 'sin_luz' && typeof data?.id === 'number') await addMyReportId(data.id);
        forget(item.key);
        return 'sent';
    } catch (error) {
        if (isNetworkError(error)) return 'offline';
        const status = axios.isAxiosError(error) ? error.response?.status ?? 0 : 0;
        // 429 o 5xx: probar más tarde, cada vez más espaciado. Otro 4xx no va a pasar nunca.
        if (status === 429 || status >= 500) {
            const tries = (retryAt.get(item.key)?.tries ?? 0) + 1;
            retryAt.set(item.key, { tries, until: Date.now() + Math.min(RETRY_BASE_MS * 2 ** (tries - 1), RETRY_MAX_MS) });
            return 'later';
        }
        forget(item.key);
        return 'rejected';
    } finally {
        sending.delete(item.key);
    }
}

export interface FlushResult {
    sent: QueuedReport[];
    /** Más de 2 h guardados: esperan que la persona diga si sigue igual. */
    toConfirm: QueuedReport[];
    offline: boolean;
}

let flushing: Promise<FlushResult> | null = null;

/**
 * Manda lo guardado si hay señal. Los de más de 2 h no se mandan: vuelven en
 * toConfirm para preguntar. Nunca corre dos veces a la vez.
 */
export function flushQueue(now = Date.now()): Promise<FlushResult> {
    if (flushing) return flushing;
    flushing = (async () => {
        const result: FlushResult = { sent: [], toConfirm: [], offline: false };
        const items = await queuedReports(now);
        if (items.length === 0) return result;
        for (const item of items) {
            // Un 429 o 5xx reciente: todavía no le toca, ni para preguntar.
            if ((retryAt.get(item.key)?.until ?? 0) > now) continue;
            // De más de 2 h: se pregunta, salvo que la persona ya haya dicho «Sí, mandarlo».
            if (now - item.createdAt >= ASK_AFTER_MS && !confirmedKeys.has(item.key)) { result.toConfirm.push(item); continue; }
            const r = await sendOne(item);
            if (r === 'offline') { result.offline = true; break; }
            if (r === 'sent') result.sent.push(item);
            if (r === 'sent' || r === 'rejected') await removeQueued(item.key);
        }
        // Si no se probó ninguno (todos esperan respuesta), ver si hay señal antes de preguntar.
        if (!result.offline && result.sent.length === 0 && result.toConfirm.length > 0) {
            try { await apiClient.get('/status'); } catch (e) { if (isNetworkError(e)) result.offline = true; }
        }
        return result;
    })().finally(() => { flushing = null; });
    return flushing;
}

// Viejos a los que la persona ya dijo «Sí, mandarlo»: si el servidor pidió esperar,
// se mandan solos después, sin volver a preguntar.
const confirmedKeys = new Set<string>();

/**
 * La persona dijo «Sí, mandarlo» a uno viejo. Si el servidor pidió esperar
 * (429 o 5xx hace poco), no se llama ahora: queda para el próximo intento,
 * que lo manda solo cuando le toque.
 */
export async function sendConfirmed(item: QueuedReport, now = Date.now()): Promise<'sent' | 'offline' | 'failed' | 'busy'> {
    confirmedKeys.add(item.key);
    if ((retryAt.get(item.key)?.until ?? 0) > now) return 'failed';
    const r = await sendOne(item);
    if (r === 'sent' || r === 'rejected') await removeQueued(item.key);
    return r === 'sent' ? 'sent' : r === 'offline' ? 'offline' : r === 'busy' ? 'busy' : 'failed';
}
