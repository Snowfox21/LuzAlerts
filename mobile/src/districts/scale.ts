import { DS } from '../components/DesignSystem';
import { formatNumber } from './format';

/**
 * Escala de color del % con luz (docs/design/distritos.md, «Escala»):
 * relleno de los distritos en la capa y color de las cifras.
 */
export const PCT_STEPS = [
    { min: 99, fill: '#22C55E', opacity: 0.5, key: 'p99' },
    { min: 95, fill: '#22C55E', opacity: 0.22, key: 'p95' },
    { min: 85, fill: '#FBBF24', opacity: 0.34, key: 'p85' },
    { min: 0, fill: '#EF4444', opacity: 0.55, key: 'p0' },
] as const;

export function pctStep(pct: number) {
    return PCT_STEPS.find(s => pct >= s.min) ?? PCT_STEPS[PCT_STEPS.length - 1];
}

function hexToRgba(hex: string, alpha: number): string {
    const n = parseInt(hex.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** Relleno semitransparente del polígono. */
export function pctFill(pct: number): string {
    const s = pctStep(pct);
    return hexToRgba(s.fill, s.opacity);
}

/** Distrito sin cortes de ANDE y con menos de 3 avisos: gris, sin % (frescura.md). */
export const LOW_DATA_FILL = 'rgba(148,163,184,0.22)';

/** Relleno de la capa: sin dato, transparente; con pocos datos (null), gris. */
export function layerFill(v: number | null | undefined): string {
    if (v === undefined) return 'rgba(0,0,0,0)';
    return v === null ? LOW_DATA_FILL : pctFill(v);
}

/** Color de la cifra: verde desde 95 %, ámbar desde 85 %, rojo abajo. */
export function pctColor(pct: number): string {
    return pct >= 95 ? DS.greenLight : pct >= 85 ? DS.amber : DS.redLight;
}

/** Color de la barra del ranking. */
export function pctBarColor(pct: number): string {
    return pct >= 95 ? DS.greenLight : pct >= 85 ? '#FBBF24' : '#EF4444';
}

/** «91 %», «99,6 %» (con la coma o el punto del idioma). */
export function formatPct(pct: number): string {
    return `${formatNumber(pct)} %`;
}
