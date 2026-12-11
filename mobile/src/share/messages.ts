/**
 * Тексты для шеринга репорта в WhatsApp и контакты.
 *
 * Требования к языку — не косметика, а условие того, что сообщение
 * перешлют дальше:
 *  - voseo (vos/tenés/podés/confirmá/sumate). "tú" в Парагвае звучит
 *    как дубляж иностранного сериала, и сообщение читается как реклама;
 *  - "che" — парагвайское обращение к своему, из гуарани;
 *  - ANDE и жара — общий раздражитель, объединяющий соседей;
 *  - никакого корпоративного тона: это сообщение пишет сосед соседям
 *    в группу квартала, а не сервис мониторинга своим пользователям.
 */

import { t } from '../i18n';

export interface ShareMessageContext {
    /** Barrio или город метки. Подставляется в текст. */
    place?: string | null;
    /** Публичная ссылка на метку. */
    url: string;
    /** Сколько соседей уже подтвердили. */
    confirmations?: number;
}

// Los textos siguen el idioma de la app (docs/design/idioma.md). En español,
// los requisitos de arriba.
const fallbackPlace = () => t('share.fallbackPlace');

type Builder = (ctx: Required<Pick<ShareMessageContext, 'url'>> & {
    place: string;
    confirmations: number;
}) => string;

const BUILDERS: Builder[] = [
    // Соседский, короткий. Лучше всего заходит в группу квартала: его
    // дочитывают до ссылки и не воспринимают как рассылку.
    ({ place, url }) => t('share.msgNeighbor', { place, url }),

    // Эмоциональный: жара и дом. Работает в личных чатах и в семье.
    ({ place, url }) => t('share.msgEmotional', { place, url }),

    // Прагматичный: коллективный вес. Уместен, когда подтверждения уже есть.
    ({ place, url, confirmations }) => t('share.msgCount', { place, url, n: confirmations }),
];
/**
 * Собрать текст сообщения.
 *
 * Вариант выбирается по данным, а не случайно: обещать "ya somos N vecinos"
 * при одном-единственном репорте — значит соврать в первом же сообщении,
 * которое человек отправит соседям.
 */
export const buildShareMessage = (ctx: ShareMessageContext): string => {
    const place = ctx.place?.trim() || fallbackPlace();
    const confirmations = ctx.confirmations ?? 0;

    const index = confirmations >= 2 ? 2 : 0;
    return BUILDERS[index]({ place, url: ctx.url, confirmations });
};

/** Вариант для явной кнопки "ещё раз попросить соседей" — более личный. */
export const buildEmotionalShareMessage = (ctx: ShareMessageContext): string =>
    BUILDERS[1]({
        place: ctx.place?.trim() || fallbackPlace(),
        url: ctx.url,
        confirmations: ctx.confirmations ?? 0,
    });

export const shareTitle = () => t('share.title');
export const shareSubtitle = () => t('share.subtitle');
