import { ANDE_WHATSAPP_DISPLAY, ANDE_WHATSAPP_URL } from '../ande/claimMessage';

/**
 * Teléfonos útiles (docs/design/telefonos-utiles.md). Números nacionales,
 * fijos en la app: se ven sin internet. Verificados el 13/12/2026.
 */
export type PhoneGroup = 'power' | 'emergency' | 'water';
export type PhoneIcon = 'zap' | 'whatsapp' | 'shield' | 'flame' | 'heart' | 'drop';

export type PhoneId = 'ande' | 'andeWhatsapp' | 'emergency' | 'firefighters' | 'ambulance' | 'essap';

export interface UsefulPhone {
    id: PhoneId;
    group: PhoneGroup;
    icon: PhoneIcon;
    /** Número a mostrar en el botón. */
    display: string;
    /** Lo que abre el botón: tel: o wa.me. */
    url: string;
}

export const USEFUL_PHONES: UsefulPhone[] = [
    { id: 'ande', group: 'power', icon: 'zap', display: '160', url: 'tel:160' },
    { id: 'andeWhatsapp', group: 'power', icon: 'whatsapp', display: ANDE_WHATSAPP_DISPLAY, url: ANDE_WHATSAPP_URL },
    { id: 'emergency', group: 'emergency', icon: 'shield', display: '911', url: 'tel:911' },
    { id: 'firefighters', group: 'emergency', icon: 'flame', display: '132', url: 'tel:132' },
    { id: 'ambulance', group: 'emergency', icon: 'heart', display: '141', url: 'tel:141' },
    { id: 'essap', group: 'water', icon: 'drop', display: '162', url: 'tel:162' },
];

export const PHONE_GROUPS: PhoneGroup[] = ['power', 'emergency', 'water'];
