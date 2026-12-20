import { t } from '../i18n';
import type { FeedbackKind } from './api';

export function kindLabel(kind: FeedbackKind): string {
    switch (kind) {
        case 'falla': return t('support.kindBug');
        case 'datos': return t('support.kindData');
        case 'idea': return t('support.kindIdea');
        default: return t('support.kindOther');
    }
}
