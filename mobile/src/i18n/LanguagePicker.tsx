import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Globe } from 'lucide-react-native';
import { DS } from '../components/DesignSystem';
import { Language, LANGUAGES, setLanguage, useLanguage, useTranslation } from './index';

/**
 * Fila «Idioma» de Ajustes (docs/design/idioma.md): tres botones con bandera
 * y código. Las banderas se dibujan con vistas y no con emojis: en Windows
 * los emojis de banderas se ven como dos letras.
 */
const OPTIONS: { lang: Language; code: string; name: string }[] = [
    { lang: 'es', code: 'ES', name: 'Español' },
    { lang: 'en', code: 'EN', name: 'English' },
    { lang: 'pt-BR', code: 'PT', name: 'Português' },
];

export function LanguagePicker() {
    const { t } = useTranslation();
    const current = useLanguage();
    return (
        <View style={styles.row}>
            <Globe size={20} color={DS.amber} />
            <View style={styles.body}>
                <Text style={styles.label}>{t('settings.language')}</Text>
                <View style={styles.buttons} accessibilityRole="radiogroup">
                    {OPTIONS.filter(o => LANGUAGES.includes(o.lang)).map(o => {
                        const on = o.lang === current;
                        return (
                            <TouchableOpacity
                                key={o.lang}
                                style={[styles.button, on && styles.buttonOn]}
                                onPress={() => { if (!on) setLanguage(o.lang); }}
                                activeOpacity={0.8}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: on, selected: on }}
                                accessibilityLabel={o.name}
                            >
                                <Flag lang={o.lang} />
                                <Text style={[styles.code, on && styles.codeOn]}>{o.code}</Text>
                            </TouchableOpacity>
                        );
                    })}
                </View>
            </View>
        </View>
    );
}

const W = 28;
const H = 20;

function Flag({ lang }: { lang: Language }) {
    if (lang === 'es') {
        // Paraguay: rojo, blanco y azul con el escudo al centro.
        return (
            <View style={styles.flag}>
                <View style={{ flex: 1, backgroundColor: '#D52B1E' }} />
                <View style={{ flex: 1, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' }}>
                    <View style={styles.pyShield} />
                </View>
                <View style={{ flex: 1, backgroundColor: '#0038A8' }} />
            </View>
        );
    }
    if (lang === 'en') {
        // Estados Unidos: siete franjas y el cantón azul.
        return (
            <View style={styles.flag}>
                {Array.from({ length: 7 }, (_, i) => (
                    <View key={i} style={{ flex: 1, backgroundColor: i % 2 === 0 ? '#B22234' : '#FFFFFF' }} />
                ))}
                <View style={styles.usCanton} />
            </View>
        );
    }
    // Brasil: rombo amarillo y círculo azul sobre verde.
    return (
        <View style={[styles.flag, styles.brField]}>
            <View style={styles.brDiamondWrap}>
                <View style={styles.brDiamond} />
            </View>
            <View style={styles.brCircle} />
        </View>
    );
}

const DIAMOND = 12;

const styles = StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: DS.border },
    body: { flex: 1, gap: 10 },
    label: { color: DS.text, fontSize: 15 },
    buttons: { flexDirection: 'row', gap: 8 },
    button: {
        flex: 1,
        height: 44,
        borderRadius: 12,
        borderWidth: 1.5,
        borderColor: DS.border,
        backgroundColor: DS.bg,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    buttonOn: { borderColor: DS.amber, backgroundColor: 'rgba(251,191,36,0.14)' },
    code: { color: DS.text, fontSize: 15, fontWeight: '700' },
    codeOn: { color: DS.amber },
    flag: { width: W, height: H, borderRadius: 3, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.25)' },
    pyShield: { width: 4, height: 4, borderRadius: 2, borderWidth: 1, borderColor: '#0038A8' },
    usCanton: { position: 'absolute', left: 0, top: 0, width: 12, height: (H / 7) * 4, backgroundColor: '#3C3B6E' },
    brField: { backgroundColor: '#009C3B', alignItems: 'center', justifyContent: 'center' },
    brDiamondWrap: { position: 'absolute', transform: [{ scaleX: 1.6 }] },
    brDiamond: { width: DIAMOND, height: DIAMOND, backgroundColor: '#FFDF00', transform: [{ rotate: '45deg' }] },
    brCircle: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#002776' },
});
