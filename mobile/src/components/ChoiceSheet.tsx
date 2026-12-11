import React from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, TouchableOpacity } from 'react-native';
import { SheetGrabber, useBackToClose, useSheetDrag } from './SheetGestures';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from '../i18n';
import { DS } from './DesignSystem';

export interface Choice {
    id: string;
    label: string;
}

/**
 * Elegir una opción de una lista. Alert.alert no sirve para esto: en Android
 * muestra como mucho 3 botones y en la web (webAlert) solo confirma o cancela.
 */
export function ChoiceSheet({ visible, title, message, choices, selected, onChoose, onClose }: {
    visible: boolean;
    title: string;
    message?: string;
    choices: Choice[];
    selected?: string;
    onChoose: (id: string) => void;
    onClose: () => void;
}) {
    const { bottom } = useSafeAreaInsets();
    const { t } = useTranslation();
    const drag = useSheetDrag({ onDismiss: onClose, resetKey: visible });
    useBackToClose(visible, onClose, { inModal: true });
    return (
        <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
            <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel={t('common.close')} />
            <Animated.View style={[styles.sheet, { paddingBottom: bottom + 16 }, drag.translateStyle]} onLayout={drag.onLayout}>
                <SheetGrabber panHandlers={drag.panHandlers} onClose={onClose} />
                <Text style={styles.title}>{title}</Text>
                {message ? <Text style={styles.message}>{message}</Text> : null}
                {choices.map(c => (
                    <TouchableOpacity
                        key={c.id}
                        style={[styles.option, c.id === selected && styles.optionOn]}
                        onPress={() => { onClose(); onChoose(c.id); }}
                        accessibilityRole="button"
                        accessibilityState={{ selected: c.id === selected }}
                    >
                        <Text style={[styles.optionText, c.id === selected && styles.optionTextOn]}>{c.label}</Text>
                    </TouchableOpacity>
                ))}
                <TouchableOpacity style={styles.cancel} onPress={onClose}>
                    <Text style={styles.cancelText}>{t('common.cancel')}</Text>
                </TouchableOpacity>
            </Animated.View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
    sheet: {
        backgroundColor: DS.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20,
        paddingHorizontal: 16, paddingTop: 0, gap: 8, width: '100%', maxWidth: 560, alignSelf: 'center',
    },
    title: { color: DS.text, fontSize: 17, fontWeight: '800' },
    message: { color: DS.textMid, fontSize: 13, marginBottom: 4 },
    option: { minHeight: 48, borderRadius: 12, backgroundColor: DS.surface, paddingHorizontal: 14, justifyContent: 'center' },
    optionOn: { borderWidth: 1.5, borderColor: DS.amber },
    optionText: { color: DS.text, fontSize: 15 },
    optionTextOn: { fontWeight: '700' },
    cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    cancelText: { color: DS.textMuted, fontSize: 14 },
});
