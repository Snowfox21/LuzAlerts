import React, { useCallback, useEffect, useRef } from 'react';
import { Animated, BackHandler, LayoutChangeEvent, PanResponder, Platform, StyleSheet, TouchableOpacity, View, ViewStyle } from 'react-native';
import { X } from 'lucide-react-native';
import { DS } from './DesignSystem';
import { useTranslation } from '../i18n';

// Reglas de docs/design/hojas-y-gestos.md: se cierra si bajó más del 30 % de su
// alto o si el gesto iba rápido (800 px/s); si no, vuelve con un resorte.
const DISMISS_RATIO = 0.3;
const DISMISS_VELOCITY = 0.8; // px/ms, lo que da PanResponder
const RESIST = 0.1;

type Axis = 'down' | 'left';

/**
 * Arrastre para cerrar una hoja o la tarjeta del mapa. PanResponder y Animated
 * del núcleo, y no gesture-handler: así funciona igual dentro de un Modal de
 * Android (que necesitaría su propio GestureHandlerRootView) y en la PWA.
 *
 * `canDismiss` en false (formulario con borrador): la hoja vuelve a su lugar y
 * se llama igual a `onDismiss`, que pregunta antes de cerrar.
 */
export function useSheetDrag({ onDismiss, canDismiss, axis = 'down', resetKey }: {
    onDismiss: () => void;
    canDismiss?: () => boolean;
    axis?: Axis;
    /** Cuando cambia (por ejemplo, la hoja se vuelve a abrir), vuelve a 0. */
    resetKey?: unknown;
}) {
    const offset = useRef(new Animated.Value(0)).current;
    const size = useRef(0);
    // PanResponder se crea una vez: lo fresco se lee de ref.
    const latest = useRef({ onDismiss, canDismiss, axis });
    latest.current = { onDismiss, canDismiss, axis };

    // Cada resetKey es otra hoja (u otra tarjeta): un cierre animado que quedó
    // a medias de la anterior no debe cerrar la nueva.
    const generation = useRef(0);
    useEffect(() => {
        generation.current += 1;
        offset.setValue(0);
    }, [resetKey, offset]);

    const onLayout = useCallback((e: LayoutChangeEvent) => {
        const { width, height } = e.nativeEvent.layout;
        size.current = latest.current.axis === 'left' ? width : height;
    }, []);

    const springBack = () => {
        Animated.spring(offset, { toValue: 0, useNativeDriver: Platform.OS !== 'web', bounciness: 4 }).start();
    };

    const panResponder = useRef(PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => {
            // Hacia abajo (o a la izquierda en la tarjeta lateral) sigue al dedo;
            // al revés frena.
            const d = latest.current.axis === 'left' ? -g.dx : g.dy;
            offset.setValue(d > 0 ? d : d * RESIST);
        },
        onPanResponderRelease: (_e, g) => {
            const d = latest.current.axis === 'left' ? -g.dx : g.dy;
            const v = latest.current.axis === 'left' ? -g.vx : g.vy;
            const passed = d > size.current * DISMISS_RATIO || v > DISMISS_VELOCITY;
            if (!passed) {
                springBack();
                return;
            }
            if (latest.current.canDismiss && !latest.current.canDismiss()) {
                springBack();
                latest.current.onDismiss();
                return;
            }
            const started = generation.current;
            Animated.timing(offset, {
                toValue: Math.max(size.current, 400),
                duration: 160,
                useNativeDriver: Platform.OS !== 'web',
            }).start(({ finished }) => {
                if (finished && generation.current === started) latest.current.onDismiss();
            });
        },
        onPanResponderTerminate: () => springBack(),
    })).current;

    const translateStyle = axis === 'left'
        ? { transform: [{ translateX: Animated.multiply(offset, -1) }] }
        : { transform: [{ translateY: offset }] };

    return { panHandlers: panResponder.panHandlers, onLayout, translateStyle };
}

/**
 * Cabecera de arrastre: franja de ancho completo con la barrita al centro y,
 * si hay `onClose`, la cruz a la derecha. La cruz va fuera de la zona de
 * arrastre para que el toque no lo tome el PanResponder.
 */
export function SheetGrabber({ panHandlers, onClose, sidePadding = 16, style }: {
    panHandlers: ReturnType<typeof useSheetDrag>['panHandlers'];
    onClose?: () => void;
    /** Padding horizontal de la hoja: la X queda a 8 px del borde, como en el canvas. */
    sidePadding?: number;
    style?: ViewStyle;
}) {
    const { t } = useTranslation();
    return (
        <View style={[styles.row, style]}>
            <View style={styles.dragZone} {...panHandlers} accessibilityHint={t('common.swipeToClose')}>
                <View style={styles.handle} />
            </View>
            {onClose && (
                <TouchableOpacity
                    onPress={onClose}
                    style={[styles.close, { right: 8 - sidePadding }]}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={t('common.close')}
                >
                    <X size={18} color={DS.textMuted} />
                </TouchableOpacity>
            )}
        </View>
    );
}

/**
 * «Atrás» cierra lo que está abierto encima de la pantalla.
 * - Android: botón o gesto del sistema.
 * - PWA: botón o gesto «atrás» del navegador (entrada propia en el historial)
 *   y la tecla Esc.
 * Los Modal ya tienen onRequestClose en Android; en la PWA les sirve igual.
 */
export function useBackToClose(open: boolean, onClose: () => void, { inModal = false }: {
    /** Dentro de un Modal: «atrás» de Android y Esc ya llaman a onRequestClose. */
    inModal?: boolean;
} = {}) {
    const latest = useRef(onClose);
    latest.current = onClose;

    useEffect(() => {
        if (!open) return;

        if (Platform.OS === 'android') {
            if (inModal) return;
            // BackHandler llama primero al último que se suscribió: la hoja de arriba.
            const sub = BackHandler.addEventListener('hardwareBackPress', () => {
                latest.current();
                return true;
            });
            return () => sub.remove();
        }

        if (Platform.OS !== 'web' || typeof window === 'undefined') return;
        return webOverlays.add({ close: () => latest.current(), escape: !inModal });
    }, [open, inModal]);
}

/**
 * Pila de hojas abiertas en la PWA. Mientras haya alguna, arriba del historial
 * hay UNA entrada nuestra (`luzSheet`); «atrás» la consume y cierra solo la hoja
 * de arriba. Si la hoja no se cierra (el formulario con borrador pregunta y la
 * persona sigue), la entrada se vuelve a poner. Cuando la última hoja se cierra
 * de otra forma, se saca la entrada con history.back().
 */
type WebOverlay = { close: () => void; escape: boolean };

const webOverlays = (() => {
    const stack: WebOverlay[] = [];
    let guard: string | null = null; // id de nuestra entrada, si está arriba del historial
    let ignoreNextPop = false;  // el próximo popstate es nuestro history.back()
    let listening = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    // Se espera al render: una hoja que reemplaza a otra (de la intro del
    // temporal a «Acá hay luz») se suscribe después de que la anterior se fue,
    // y la entrada del historial pasa de una a otra sin tocarla.
    const reconcile = (delay = 0) => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
            timer = null;
            if (stack.length > 0 && !guard) {
                const current = window.history.state?.luzSheet;
                if (typeof current === 'string') {
                    // Ya hay una entrada nuestra arriba: quedó de cuando se abrió
                    // otra pantalla con la hoja abierta y se volvió. Se reusa.
                    guard = current;
                } else {
                    // Se copia el estado actual: expo-router guarda ahí su id y
                    // así no toma la entrada nueva por otra pantalla.
                    guard = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
                    window.history.pushState({ ...(window.history.state ?? {}), luzSheet: guard }, '');
                }
            } else if (stack.length === 0 && guard) {
                const ours = window.history.state?.luzSheet === guard;
                guard = null;
                // Si la hoja se cerró con una navegación (una opción abre otra
                // pantalla), nuestra entrada ya no está arriba y un back() la
                // desharía.
                if (ours) {
                    ignoreNextPop = true;
                    window.history.back();
                }
            }
        }, delay);
    };

    const onPop = () => {
        if (ignoreNextPop) {
            ignoreNextPop = false;
            return;
        }
        // Solo cuenta salir de nuestra entrada. Si debajo quedó otra entrada
        // nuestra vieja, reconcile la reusa en vez de agregar otra.
        if (!guard || window.history.state?.luzSheet === guard) return;
        guard = null;
        stack[stack.length - 1]?.close();
        // Si la hoja sigue abierta después del render, se repone la entrada.
        reconcile(150);
    };

    const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        const top = stack[stack.length - 1];
        if (top?.escape) top.close();
    };

    return {
        add(overlay: WebOverlay) {
            if (!listening) {
                window.addEventListener('popstate', onPop);
                window.addEventListener('keydown', onKey);
                listening = true;
            }
            stack.push(overlay);
            reconcile();
            return () => {
                const i = stack.indexOf(overlay);
                if (i >= 0) stack.splice(i, 1);
                reconcile();
            };
        },
    };
})();

const styles = StyleSheet.create({
    row: {
        alignSelf: 'stretch',
        height: 28,
        justifyContent: 'center',
    },
    dragZone: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
    },
    handle: {
        width: 36,
        height: 4,
        borderRadius: 2,
        backgroundColor: '#475569',
    },
    close: {
        position: 'absolute',
        top: -2,
        width: 32,
        height: 32,
        alignItems: 'center',
        justifyContent: 'center',
    },
});
