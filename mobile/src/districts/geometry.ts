import { AreaFeature } from './api';

export interface LatLngPoint { latitude: number; longitude: number }

/** Un polígono listo para la capa: anillo de afuera, huecos y su caja. */
export interface AreaShape {
    id: number;
    outer: LatLngPoint[];
    holes: LatLngPoint[][];
    box: [number, number, number, number]; // minLon, minLat, maxLon, maxLat
}

const ring = (coords: number[][]): LatLngPoint[] => coords.map(([lon, lat]) => ({ latitude: lat, longitude: lon }));

/** GeoJSON (Polygon / MultiPolygon) → polígonos con {latitude, longitude}. */
export function toShapes(features: AreaFeature[]): AreaShape[] {
    const out: AreaShape[] = [];
    for (const f of features) {
        const polys = (f.geometry.type === 'Polygon'
            ? [f.geometry.coordinates]
            : f.geometry.coordinates) as number[][][][];
        for (const poly of polys) {
            if (!poly.length) continue;
            let minLon = 180, minLat = 90, maxLon = -180, maxLat = -90;
            for (const [lon, lat] of poly[0]) {
                if (lon < minLon) minLon = lon;
                if (lon > maxLon) maxLon = lon;
                if (lat < minLat) minLat = lat;
                if (lat > maxLat) maxLat = lat;
            }
            out.push({ id: f.id, outer: ring(poly[0]), holes: poly.slice(1).map(ring), box: [minLon, minLat, maxLon, maxLat] });
        }
    }
    return out;
}

export interface ViewBox { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number }

/** ¿La caja del polígono toca lo que se ve (con un margen de media pantalla)? */
export function isVisible(shape: AreaShape, view: ViewBox): boolean {
    const dLat = view.latitudeDelta, dLon = view.longitudeDelta;
    return !(shape.box[2] < view.longitude - dLon || shape.box[0] > view.longitude + dLon
        || shape.box[3] < view.latitude - dLat || shape.box[1] > view.latitude + dLat);
}

/** De lejos (zoom menor que ~9) se ven los departamentos; más cerca, los distritos. */
export function levelForView(view: ViewBox): 'district' | 'department' {
    return view.latitudeDelta > 1.2 ? 'department' : 'district';
}
