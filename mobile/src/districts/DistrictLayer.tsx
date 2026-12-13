import React, { useMemo } from 'react';
import { Polygon } from '../maps';
import { AreaShape, isVisible, ViewBox } from './geometry';
import { layerFill } from './scale';

/**
 * Capa de distritos en Android (react-native-maps): un Polygon por cada
 * distrito que se ve. Dibujar los 263 a la vez trababa el mapa.
 * La web usa DistrictLayer.web.tsx (una sola capa de MapLibre).
 */
export function DistrictLayer({ shapes, pct, view, selectedId }: {
    shapes: AreaShape[];
    /** % con luz por id; sin dato, el polígono va sin relleno; null = pocos datos (gris). */
    pct: Map<number, number | null>;
    view: ViewBox;
    selectedId?: number | null;
}) {
    const visible = useMemo(() => shapes.filter(s => isVisible(s, view)), [shapes, view]);
    return (
        <>
            {visible.map((s, i) => {
                const v = pct.get(s.id);
                const selected = s.id === selectedId;
                return (
                    <Polygon
                        key={`${s.id}-${i}`}
                        coordinates={s.outer}
                        holes={s.holes.length ? s.holes : undefined}
                        fillColor={layerFill(v)}
                        strokeColor={selected ? '#FFFFFF' : 'rgba(148,163,184,0.55)'}
                        strokeWidth={selected ? 2.5 : 1}
                        zIndex={0}
                        tappable={false}
                    />
                );
            })}
        </>
    );
}
