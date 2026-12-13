import { Outage, OutageSource } from '../api/types';
import { isWithinParaguay } from '../utils/homeZone';

/**
 * Los cortes que se ven en el mapa; la lista muestra exactamente los mismos
 * (docs/design/filtro-y-resumen-mapa.md, «Lista = mapa»).
 *
 * - Sin coordenadas, o con coordenadas fuera del país (geocodificación errada),
 *   no hay marcador: tampoco van en la lista.
 * - Las notas de medios (`source = twitter`) que caen en el mismo punto se
 *   apilan en un solo marcador; queda la más nueva de cada punto y estado.
 */
export function mapOutages(outages: Outage[]): Outage[] {
    const located = outages.filter(o =>
        o.latitude != null && o.longitude != null && isWithinParaguay(o.latitude, o.longitude));

    const newestMediaByPlace = new Map<string, Outage>();
    for (const o of located) {
        if (o.source !== OutageSource.TWITTER) continue;
        const key = `${o.latitude!.toFixed(4)},${o.longitude!.toFixed(4)},${o.status}`;
        const prev = newestMediaByPlace.get(key);
        if (!prev || (o.created_at ?? '') > (prev.created_at ?? '')) newestMediaByPlace.set(key, o);
    }
    const keep = new Set(newestMediaByPlace.values());
    return located.filter(o => o.source !== OutageSource.TWITTER || keep.has(o));
}
