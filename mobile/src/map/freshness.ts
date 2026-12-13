import { parseApiDate } from '../utils/date';

/**
 * Frescura de un aviso de vecinos (docs/design/frescura.md): cuanto más viejo,
 * más se apaga su marcador. Cuenta desde la última confirmación, o desde que
 * se creó si nadie lo confirmó.
 */
export type Freshness = 'fresh' | 'mid' | 'old';

const HOUR = 3600000;

export function freshness(lastConfirmedAt: string | null | undefined, createdAt: string | null | undefined,
                          now: number = Date.now()): Freshness {
    const since = parseApiDate(lastConfirmedAt ?? undefined) ?? parseApiDate(createdAt ?? undefined);
    if (!since) return 'fresh';
    const age = now - since.getTime();
    if (age < HOUR) return 'fresh';
    if (age < 6 * HOUR) return 'mid';
    return 'old';
}

/** Opacidad del marcador: entero, un poco apagado, muy apagado. */
export const FRESHNESS_OPACITY: Record<Freshness, number> = { fresh: 1, mid: 0.7, old: 0.38 };

/** Minutos desde el último aviso y horas que faltan para que se quite (redondeadas hacia arriba). */
export function lastReportInfo(lastConfirmedAt: string | null | undefined, createdAt: string | null | undefined,
                               expiresAt: string | null | undefined, now: number = Date.now()) {
    const since = parseApiDate(lastConfirmedAt ?? undefined) ?? parseApiDate(createdAt ?? undefined);
    const until = parseApiDate(expiresAt ?? undefined);
    if (!since || !until) return null;
    const total = until.getTime() - since.getTime();
    return {
        minutesAgo: Math.max(0, (now - since.getTime()) / 60000),
        hoursLeft: Math.max(0, Math.ceil((until.getTime() - now) / HOUR)),
        /** 0 → recién confirmado, 1 → a punto de quitarse. */
        used: total > 0 ? Math.min(1, Math.max(0, (now - since.getTime()) / total)) : 1,
    };
}
