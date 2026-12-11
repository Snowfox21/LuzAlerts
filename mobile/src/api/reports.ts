import axios from 'axios';
import { Alert } from 'react-native';
import apiClient from './client';
import { getOrCreateDeviceId } from '../utils/device';
import { removeMyReportId } from '../utils/myReports';
import { t } from '../i18n';

export interface CorroboratedReport {
    id: number;
    confirmed: boolean;
    confirmation_count: number;
    share_code: string | null;
    share_url: string | null;
}

export interface ResolvedReport {
    id: number;
    resolved: boolean;
    resolved_at: string | null;
}

// Единая точка вызова закрытия репорта: ручка идемпотентна, повторный вызов тоже 200.
export const resolveReport = async (reportId: number): Promise<ResolvedReport> => {
    const deviceId = await getOrCreateDeviceId();
    const res = await apiClient.post<ResolvedReport>(`/reports/${reportId}/resolve`, { device_id: deviceId });
    return res.data;
};

const getResolveErrorCopy = (error: unknown): { title: string; message: string } => {
    if (axios.isAxiosError(error)) {
        const status = error.response?.status;

        if (status === 403) {
            return {
                title: t('reportsApi.cantCloseTitle'),
                message: t('reportsApi.cantCloseBody'),
            };
        }

        if (status === 404) {
            return {
                title: t('reportsApi.notFoundTitle'),
                message: t('reportsApi.notFoundBody'),
            };
        }

        if (!error.response) {
            return {
                title: t('common.offline'),
                message: t('common.serverUnreachable'),
            };
        }
    }

    return {
        title: t('common.error'),
        message: t('reportsApi.closeFailed'),
    };
};

// Cierre sin preguntar + manejo de errores. Lo usa el recordatorio de 24 h,
// donde la pregunta ya está en pantalla ("¿Ya volvió la luz?") y el botón
// "Sí, ya volvió" es la respuesta.
export const resolveReportHandlingErrors = async (options: {
    reportId: number;
    onStart?: () => void;
    onResolved: (report: ResolvedReport) => void;
    onFinish?: () => void;
}): Promise<void> => {
    const { reportId, onStart, onResolved, onFinish } = options;
    onStart?.();
    try {
        onResolved(await resolveReport(reportId));
    } catch (error) {
        // 403 = устройство больше не автор, локальный реестр разъехался с сервером
        if (axios.isAxiosError(error) && error.response?.status === 403) {
            await removeMyReportId(reportId);
        }
        const copy = getResolveErrorCopy(error);
        Alert.alert(copy.title, copy.message);
    } finally {
        onFinish?.();
    }
};

// Подтверждение + запрос + разбор ошибок в одном месте, чтобы список и деталь не дублировали логику.
export const confirmAndResolveReport = (options: {
    reportId: number;
    onStart?: () => void;
    onResolved: (report: ResolvedReport) => void;
    onFinish?: () => void;
}): void => {
    Alert.alert(
        t('reportsApi.confirmCloseTitle'),
        t('reportsApi.confirmCloseBody'),
        [
            { text: t('reportsApi.notYet'), style: 'cancel' },
            {
                text: t('reportsApi.yesClose'),
                style: 'default',
                onPress: () => resolveReportHandlingErrors(options),
            },
        ],
    );
};

/**
 * Подтвердить чужую метку: "yo tambien estoy sin luz".
 *
 * Сервер заводит собственную метку подтверждающего с его координатами —
 * подтверждение это не лайк, а такой же репорт, иначе порог "3 соседа"
 * ничего не значил бы. Возвращается исходная метка с новым счетчиком.
 */
export const corroborateReport = async (
    reportId: number,
    coords: { latitude: number; longitude: number },
): Promise<CorroboratedReport> => {
    const deviceId = await getOrCreateDeviceId();
    // Метка соседа привязывается к устройству, которого сервер может еще
    // не знать: он пришел по ссылке из WhatsApp и приложение только поставил.
    try {
        await apiClient.post('/users/', { device_id: deviceId });
    } catch {}

    const res = await apiClient.post<CorroboratedReport>(`/reports/${reportId}/corroborate`, {
        device_id: deviceId,
        latitude: coords.latitude,
        longitude: coords.longitude,
    });
    return res.data;
};

export const getCorroborateErrorCopy = (error: unknown): { title: string; message: string } => {
    if (axios.isAxiosError(error)) {
        const status = error.response?.status;

        if (status === 400) {
            return {
                title: t('reportsApi.ownTitle'),
                message: t('reportsApi.ownBody'),
            };
        }

        if (status === 404) {
            return {
                title: t('reportsApi.notFoundTitle'),
                message: t('reportsApi.notFoundBody'),
            };
        }

        if (status === 429) {
            return {
                title: t('reportsApi.tooManyTitle'),
                message: t('reportsApi.tooManyBody'),
            };
        }

        if (!error.response) {
            return {
                title: t('common.offline'),
                message: t('common.serverUnreachable'),
            };
        }
    }

    return {
        title: t('common.error'),
        message: t('reportsApi.confirmFailed'),
    };
};
