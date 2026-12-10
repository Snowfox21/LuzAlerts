import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ImageStyle, Platform, StyleProp, View } from 'react-native';
import { DS } from '../components/DesignSystem';
import { photoSource } from './api';

/**
 * Foto para la moderación. En el teléfono Image acepta encabezados; en la web
 * no, así que se baja con fetch (con el token) y se muestra como blob.
 */
export function ModPhoto({ id, variant = 'public', bust = 0, style, onAspect }: {
    id: number;
    variant?: 'public' | 'original';
    bust?: number;
    style: StyleProp<ImageStyle>;
    /** Proporción ancho/alto real de la foto, cuando se conoce. */
    onAspect?: (ratio: number) => void;
}) {
    const [source, setSource] = useState<{ uri: string; headers?: Record<string, string> } | null>(null);

    useEffect(() => {
        let alive = true;
        let objectUrl: string | null = null;
        (async () => {
            const src = await photoSource(id, variant, bust);
            if (Platform.OS !== 'web') { if (alive) setSource(src); return; }
            const res = await fetch(src.uri, { headers: src.headers });
            if (!res.ok) return;
            objectUrl = URL.createObjectURL(await res.blob());
            if (alive) setSource({ uri: objectUrl });
        })().catch(() => {});
        return () => {
            alive = false;
            if (objectUrl) URL.revokeObjectURL(objectUrl);
        };
    }, [id, variant, bust]);

    useEffect(() => {
        if (!source || !onAspect) return;
        let alive = true;
        const ok = (w: number, h: number) => { if (alive && w > 0 && h > 0) onAspect(w / h); };
        if (source.headers) Image.getSizeWithHeaders(source.uri, source.headers, ok, () => {});
        else Image.getSize(source.uri, ok, () => {});
        return () => { alive = false; };
    }, [source, onAspect]);

    if (!source) {
        return <View style={[style as object, { alignItems: 'center', justifyContent: 'center', backgroundColor: DS.surfaceVar }]}><ActivityIndicator color={DS.amber} /></View>;
    }
    return <Image source={source} style={style} resizeMode={onAspect ? 'contain' : 'cover'} />;
}
