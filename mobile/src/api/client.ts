import axios from 'axios';
import { Platform } from 'react-native';
import { currentLanguage } from '../i18n';

// Auto-detect backend host for simulators/emulators
const getBaseUrl = () => {
    if (__DEV__) {
        if (Platform.OS === 'android') {
            return 'http://10.0.2.2:8000'; // Special loopback for Android Emulator
        }
        return 'http://localhost:8000'; // Works for iOS Simulator
    }
    return 'https://luzalerts.lat';
};

const apiClient = axios.create({
    baseURL: getBaseUrl(),
    timeout: 10000,
    headers: {
        'Content-Type': 'application/json',
    },
});

// El servidor contesta los errores que ve la persona (detail) en su idioma.
apiClient.interceptors.request.use(config => {
    config.headers.set('Accept-Language', currentLanguage());
    return config;
});

apiClient.interceptors.response.use(
    response => response,
    error => {
        if (error.response) {
            const status = error.response.status;
            // Счётчик шеринга отправляется по принципу «выстрелил и забыл»:
            // его провал ничего не значит для пользователя, а в консоли
            // выглядит как ошибка приложения.
            const isFireAndForget = error.config?.url?.endsWith('/shared');
            // 404 is expected (device not yet registered, empty results, etc.)
            if (status !== 404 && !isFireAndForget) {
                console.error(`API Error - Status ${status}:`, JSON.stringify(error.response.data, null, 2));
            }
        } else if (error.request) {
            console.warn('API: No response received (backend unreachable?)');
        } else {
            console.error('API Error:', error.message);
        }
        return Promise.reject(error);
    }
);

export default apiClient;
