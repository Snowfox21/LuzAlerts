import i18n from 'i18next';
import { initReactI18next, useTranslation } from 'react-i18next';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import es from './es.json';
import en from './en.json';
import ptBR from './pt-BR.json';

// Idiomas de la app (docs/design/idioma.md). El español es la base: si falta
// una traducción, se muestra el texto en español.
export const LANGUAGES = ['es', 'en', 'pt-BR'] as const;
export type Language = (typeof LANGUAGES)[number];

const STORAGE_KEY = '@luzalerts_language';

// Locale para fechas y números con Intl. Siempre con la hora de Paraguay.
const DATE_LOCALE: Record<Language, string> = { es: 'es-PY', en: 'en-US', 'pt-BR': 'pt-BR' };

function isLanguage(value: unknown): value is Language {
    return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);
}

/** Idioma del teléfono: portugués → pt-BR, inglés → en, cualquier otro → es. */
export function deviceLanguage(): Language {
    let tag = '';
    try {
        if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
            tag = navigator.languages?.[0] ?? navigator.language ?? '';
        } else {
            tag = Intl.DateTimeFormat().resolvedOptions().locale ?? '';
        }
    } catch {
        tag = '';
    }
    const base = tag.toLowerCase().split(/[-_]/)[0];
    if (base === 'pt') return 'pt-BR';
    if (base === 'en') return 'en';
    return 'es';
}

// En la web AsyncStorage es localStorage: se puede leer antes del primer
// render y así no se ve la app un instante en otro idioma.
function storedLanguageSync(): Language | null {
    if (Platform.OS !== 'web') return null;
    try {
        const value = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
        return isLanguage(value) ? value : null;
    } catch {
        return null;
    }
}

i18n.use(initReactI18next).init({
    resources: {
        es: { translation: es },
        en: { translation: en },
        'pt-BR': { translation: ptBR },
    },
    lng: storedLanguageSync() ?? deviceLanguage(),
    fallbackLng: 'es',
    supportedLngs: [...LANGUAGES],
    interpolation: { escapeValue: false },
    react: { useSuspense: false },
});

// En la web, <html lang> sigue al idioma (lectores de pantalla, traductor del navegador).
function syncHtmlLang(lng: string) {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = lng;
}
syncHtmlLang(i18n.language);
i18n.on('languageChanged', syncHtmlLang);

export function currentLanguage(): Language {
    return isLanguage(i18n.language) ? i18n.language : 'es';
}

/** Locale para toLocaleString / Intl.DateTimeFormat en el idioma actual. */
export function dateLocale(): string {
    return DATE_LOCALE[currentLanguage()];
}

let storedLanguageLoad: Promise<void> | null = null;

/** Lee el idioma elegido a mano (si lo hay). En el teléfono, al arrancar. La
 *  lectura se hace una sola vez: quien llame después (el registro del
 *  dispositivo) espera a la misma, así no manda al servidor el idioma del
 *  teléfono antes de saber cuál eligió la persona. */
export function loadStoredLanguage(): Promise<void> {
    storedLanguageLoad ??= (async () => {
        try {
            const value = await AsyncStorage.getItem(STORAGE_KEY);
            if (isLanguage(value) && value !== i18n.language) await i18n.changeLanguage(value);
        } catch {}
    })();
    return storedLanguageLoad;
}

type Listener = (lang: Language) => void;
const listeners = new Set<Listener>();

/** Avisa cuando la persona cambia el idioma a mano (para mandarlo al servidor). */
export function onLanguageChosen(listener: Listener): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

/** Cambia el idioma al instante, lo guarda en el teléfono y avisa al servidor. */
export async function setLanguage(lang: Language): Promise<void> {
    await i18n.changeLanguage(lang);
    try {
        await AsyncStorage.setItem(STORAGE_KEY, lang);
    } catch {}
    listeners.forEach(listener => listener(lang));
}

/** El idioma actual, y re-render cuando cambia. */
export function useLanguage(): Language {
    const { i18n: instance } = useTranslation();
    return isLanguage(instance.language) ? instance.language : 'es';
}

export const t = i18n.t.bind(i18n);
export { useTranslation };
export default i18n;
