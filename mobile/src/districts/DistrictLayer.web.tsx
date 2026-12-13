import React, { useMemo } from 'react';
import { FeatureLayer } from '../maps/index.web';
import { AreaShape, ViewBox } from './geometry';
import { pctFill } from './scale';

/** Capa de distritos en la web (PWA): todos los polígonos en una capa de MapLibre. */
export function DistrictLayer({ shapes, pct, selectedId }: {
    shapes: AreaShape[];
    pct: Map<number, number>;
    view: ViewBox;
    selectedId?: number | null;
}) {
    const data = useMemo(() => ({
        type: 'FeatureCollection' as const,
        features: shapes.map(s => {
            const v = pct.get(s.id);
            const selected = s.id === selectedId;
            return {
                type: 'Feature',
                properties: {
                    fill: v == null ? 'rgba(0,0,0,0)' : pctFill(v),
                    stroke: selected ? '#FFFFFF' : 'rgba(148,163,184,0.55)',
                    width: selected ? 2.5 : 1,
                },
                geometry: {
                    type: 'Polygon',
                    coordinates: [s.outer, ...s.holes].map(r => r.map(p => [p.longitude, p.latitude])),
                },
            };
        }),
    }), [shapes, pct, selectedId]);
    return <FeatureLayer data={data} />;
}
