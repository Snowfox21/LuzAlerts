import { currentLanguage } from '../i18n';

/** 99.6 → «99,6» en español y portugués, «99.6» en inglés. Sin Intl (Hermes). */
export function formatNumber(value: number): string {
    const text = Number.isInteger(value) ? String(value) : value.toFixed(1);
    return currentLanguage() === 'en' ? text : text.replace('.', ',');
}

/** Minutos → «43 min», «2 h 10 min», «5 h». */
export function formatDuration(minutes: number): string {
    const m = Math.round(minutes);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${h} h ${rest} min` : `${h} h`;
}
