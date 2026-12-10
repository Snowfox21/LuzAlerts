import { formatSince } from '../ande/claimMessage';

/**
 * Aviso a la Municipalidad por un árbol caído (docs/design/averia.md, 5b).
 * Solo Asunción: el 0985 853 144 es el canal que la Municipalidad de Asunción
 * habilitó para árboles o ramas caídos; otras ciudades no tienen número
 * confirmado todavía.
 */
export const MUNI_WHATSAPP_DISPLAY = '0985 853 144';
export const MUNI_WHATSAPP_NUMBER = '595985853144';

export function isAsuncion(city?: string | null): boolean {
    if (!city) return false;
    const norm = city.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    return norm === 'asuncion' || norm.startsWith('asuncion ');
}

export function buildMuniMessage(opts: {
    address: string | null;
    latitude: number;
    longitude: number;
    takenAt: Date;
    now?: Date;
}): string {
    const when = formatSince(opts.takenAt.toISOString(), opts.now);
    const lines = [
        'Buenas. Quiero reportar un árbol caído en la vía pública.',
        '',
        opts.address ? `📍 Dirección: ${opts.address}` : null,
        `🗺️ Ubicación: https://maps.google.com/?q=${opts.latitude.toFixed(6)},${opts.longitude.toFixed(6)}`,
        when ? `🕒 Lo vi ${when}` : null,
        '📷 Les mando la foto.',
        '',
        '¿Me confirman si pueden pasar a retirarlo? Gracias.',
    ];
    return lines.filter((l): l is string => l !== null).join('\n');
}

export const muniWhatsAppUrl = (message: string) =>
    `https://wa.me/${MUNI_WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
