import 'i18next';
import es from './es.json';

// Las claves salen del catálogo en español: tsc avisa si una clave no existe.
declare module 'i18next' {
    interface CustomTypeOptions {
        defaultNS: 'translation';
        resources: { translation: typeof es };
    }
}
