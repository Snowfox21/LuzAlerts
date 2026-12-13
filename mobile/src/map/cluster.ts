/**
 * Agrupar marcadores que se pisan (docs/design/agrupar-marcadores.md).
 *
 * Sin dependencias: se proyecta cada punto a puntos de pantalla con la región
 * visible y se juntan, de forma codiciosa, los que quedan a menos de `radius`
 * del primero libre. Desde cerca nada se pisa y todo queda suelto.
 */
export type ClusterKind = 'active' | 'planned' | 'crowd' | 'hazard' | 'power';

export const CLUSTER_KINDS: ClusterKind[] = ['active', 'planned', 'crowd', 'hazard', 'power'];

export interface ClusterPoint {
    key: string;
    latitude: number;
    longitude: number;
    kind: ClusterKind;
}

export interface MarkerCluster {
    key: string;
    latitude: number;
    longitude: number;
    count: number;
    kinds: Partial<Record<ClusterKind, number>>;
    /** Para acercar: la caja de los puntos del grupo. */
    minLat: number;
    maxLat: number;
    minLon: number;
    maxLon: number;
}

export interface ViewRegion {
    latitude: number;
    longitude: number;
    latitudeDelta: number;
    longitudeDelta: number;
}

/** Más cerca que esto (unas pocas cuadras) no se agrupa nada: se ve todo suelto como antes. */
export const MIN_CLUSTER_DELTA = 0.006;

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

/**
 * Devuelve los grupos (2 o más) y las claves que quedan dentro de alguno.
 * `keep` son claves que nunca se agrupan (el marcador elegido).
 */
/** Cámara del mapa: con el mapa girado la región visible es más ancha que la pantalla. */
export interface ViewCamera {
    heading: number;
    pitch: number;
}

/** Con el mapa inclinado más que esto la pantalla no es plana: no se agrupa. */
export const MAX_CLUSTER_PITCH = 10;

/**
 * Puntos de pantalla por unidad de Mercator (longitud en radianes). Mercator es
 * igual en x e y, así que una sola escala sirve; con el mapa girado la región
 * es la caja que encierra la pantalla girada: ancho·|cos| + alto·|sen|.
 */
export function screenScale(region: ViewRegion, size: { width: number; height: number }, heading = 0): number {
    const a = (heading * Math.PI) / 180;
    const c = Math.abs(Math.cos(a));
    const s = Math.abs(Math.sin(a));
    const lonRad = (region.longitudeDelta * Math.PI) / 180;
    return (size.width * c + size.height * s) / Math.max(1e-12, lonRad);
}

export function clusterPoints(
    points: ClusterPoint[],
    region: ViewRegion,
    size: { width: number; height: number },
    radius: number,
    keep: Set<string> = new Set(),
    camera: ViewCamera = { heading: 0, pitch: 0 },
): { clusters: MarkerCluster[]; hidden: Set<string> } {
    const hidden = new Set<string>();
    const clusters: MarkerCluster[] = [];
    if (points.length < 2 || region.longitudeDelta < MIN_CLUSTER_DELTA || region.latitudeDelta <= 0) return { clusters, hidden };
    if (camera.pitch > MAX_CLUSTER_PITCH) return { clusters, hidden };

    const k = screenScale(region, size, camera.heading);
    // Girar no cambia las distancias, solo la escala: con ella alcanza.
    const proj = points
        .filter(p => !keep.has(p.key))
        .map(p => ({ p, x: ((p.longitude * Math.PI) / 180) * k, y: -mercY(p.latitude) * k }))
        // Orden fijo: el mismo mapa da los mismos grupos.
        .sort((a, b) => (a.x - b.x) || (a.y - b.y) || a.p.key.localeCompare(b.p.key));

    const used = new Set<number>();
    const r2 = radius * radius;
    for (let i = 0; i < proj.length; i++) {
        if (used.has(i)) continue;
        const members = [i];
        for (let j = i + 1; j < proj.length; j++) {
            if (used.has(j)) continue;
            if (proj[j].x - proj[i].x > radius) break; // ordenados por x: los siguientes quedan más lejos
            const dy = proj[j].y - proj[i].y;
            const dx = proj[j].x - proj[i].x;
            if (dx * dx + dy * dy <= r2) members.push(j);
        }
        if (members.length < 2) continue;
        members.forEach(m => used.add(m));
        const ps = members.map(m => proj[m].p);
        const kinds: Partial<Record<ClusterKind, number>> = {};
        ps.forEach(p => { kinds[p.kind] = (kinds[p.kind] ?? 0) + 1; hidden.add(p.key); });
        const lats = ps.map(p => p.latitude);
        const lons = ps.map(p => p.longitude);
        clusters.push({
            key: `c:${ps.map(p => p.key).sort().join(',')}`,
            latitude: lats.reduce((s, v) => s + v, 0) / ps.length,
            longitude: lons.reduce((s, v) => s + v, 0) / ps.length,
            count: ps.length,
            kinds,
            minLat: Math.min(...lats), maxLat: Math.max(...lats),
            minLon: Math.min(...lons), maxLon: Math.max(...lons),
        });
    }
    return { clusters, hidden };
}

/** Región para acercar a un grupo: su caja con margen, y al menos 4 veces más cerca. */
export function zoomRegion(c: MarkerCluster, current: ViewRegion): ViewRegion {
    const latitudeDelta = Math.max(0.002, Math.min(current.latitudeDelta / 4, (c.maxLat - c.minLat) * 2.2 || current.latitudeDelta / 4));
    const longitudeDelta = Math.max(0.002, Math.min(current.longitudeDelta / 4, (c.maxLon - c.minLon) * 2.2 || current.longitudeDelta / 4));
    return {
        latitude: (c.minLat + c.maxLat) / 2,
        longitude: (c.minLon + c.maxLon) / 2,
        latitudeDelta,
        longitudeDelta,
    };
}

/**
 * El anillo se reparte en cuatro cuartos según cuántos hay de cada tipo
 * (mayor resto), en el orden de CLUSTER_KINDS. Un tipo con muy pocos puede
 * quedar sin cuarto; el número del centro siempre es el total.
 */
export function ringQuarters(kinds: Partial<Record<ClusterKind, number>>): ClusterKind[] {
    const present = CLUSTER_KINDS.filter(k => (kinds[k] ?? 0) > 0);
    const total = present.reduce((s, k) => s + (kinds[k] ?? 0), 0);
    if (total === 0) return [];
    const exact = present.map(k => ({ k, v: ((kinds[k] ?? 0) / total) * 4 }));
    const quarters = exact.map(e => ({ k: e.k, n: Math.floor(e.v), rest: e.v - Math.floor(e.v) }));
    let left = 4 - quarters.reduce((s, q) => s + q.n, 0);
    [...quarters].sort((a, b) => b.rest - a.rest).forEach(q => { if (left > 0) { q.n += 1; left -= 1; } });
    return quarters.flatMap(q => Array(q.n).fill(q.k) as ClusterKind[]);
}
