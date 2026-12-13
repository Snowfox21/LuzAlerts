import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AlertTriangle, CheckCircle2, ExternalLink, Flag, Flame, Newspaper, Phone, TreePine, Zap } from 'lucide-react-native';
import { ChoiceSheet } from '../components/ChoiceSheet';
import { DS } from '../components/DesignSystem';
import { getOrCreateDeviceId } from '../utils/device';
import { parseApiDate } from '../utils/date';
import { DangerNote } from './DangerNote';
import { categoryLabel, FlagReason, flagHazard, flagReasons, Hazard, HAZARD_BG, HAZARD_COLOR, HazardCategory, isMedia, isZone, markHazardSeen } from './api';
import { dateLocale, t, useTranslation } from '../i18n';
import { WhatsAppButton } from '../share/WhatsAppButton';
import { router } from 'expo-router';
import { whatsAppSendUrl } from '../share/shareReport';
import { hasSeenHazard, rememberSeenHazard } from './seen';

function ago(iso: string | null): string {
    const d = parseApiDate(iso ?? undefined);
    if (!d) return '';
    const min = Math.max(1, Math.round((Date.now() - d.getTime()) / 60000));
    if (min < 60) return t('time.minAgo', { n: min });
    const h = Math.round(min / 60);
    return h < 24 ? t('time.hAgo', { n: h }) : t('time.dAgo', { n: Math.round(h / 24) });
}

// Sin foto (avería de medios): el ícono de la categoría en su lugar.
const CATEGORY_ICON: Record<HazardCategory, typeof Zap> = {
    cable: Zap, poste: Zap, chispas: Flame, arbol_cables: TreePine, arbol_calle: TreePine, otra: AlertTriangle,
};

// Para lo de los medios no hay foto que denunciar: «Ya no está / es un error».
const mediaFlagReasons = () => [
    { id: 'ya_no_esta', label: t('hazard.reason.fixed') },
    { id: 'no_es_averia', label: t('hazard.reason.notHazard') },
    { id: 'otro', label: t('hazard.reason.other') },
];

/** «Desde hoy 14:05» o, con short, «hoy 14:05». Siempre en hora de Paraguay. */
function timeOf(iso: string | null, short = false): string {
    const d = parseApiDate(iso ?? undefined);
    if (!d) return '';
    const locale = dateLocale();
    const hm = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Asuncion' });
    const today = new Date().toLocaleDateString(locale, { timeZone: 'America/Asuncion' }) === d.toLocaleDateString(locale, { timeZone: 'America/Asuncion' });
    if (today) return short ? t('time.todayShort', { time: hm }) : t('time.sinceToday', { time: hm });
    const date = d.toLocaleDateString(locale, { day: 'numeric', month: 'numeric', timeZone: 'America/Asuncion' });
    return short ? t('time.dateShort', { date, time: hm }) : t('time.sinceDate', { date, time: hm });
}

/** «Por datos de una fuente externa · Medio, hace N min» y «Ver la nota». */
export function SourceLine({ hazard }: { hazard: Hazard }) {
    const { t } = useTranslation();
    const sources = hazard.sources ?? [];
    const first = sources[0];
    if (!first) return null;
    const more = sources.length - 1;
    return (
        <TouchableOpacity style={styles.source} activeOpacity={0.8} onPress={() => Linking.openURL(first.url).catch(() => {})}
            accessibilityRole="link" accessibilityLabel={t('hazard.readArticleFrom', { outlet: first.outlet })}>
            <Newspaper size={15} color={DS.textMid} />
            <Text style={styles.sourceText}>
                {t('hazard.sourcePrefix')}<Text style={styles.sourceOutlet}>{first.outlet}</Text>
                {more > 0 ? t('hazard.andMore', { n: more }) : ''}{hazard.published_at ? `, ${ago(hazard.published_at).toLowerCase()}` : ''}
            </Text>
            <View style={styles.sourceLink}>
                <Text style={styles.sourceLinkText}>{t('hazard.readArticle')}</Text>
                <ExternalLink size={12} color={DS.amber} />
            </View>
        </TouchableOpacity>
    );
}

/** Tarjeta de una zona afectada (evento masivo según medios). */
/** Zona verde: según medios, ya volvió la luz (modo temporal). */
function PowerZoneCard({ hazard }: { hazard: Hazard }) {
    const { t } = useTranslation();
    const link = hazard.sources?.[0]?.url;
    const place = [hazard.barrio, hazard.city].filter(Boolean).join(', ') || t('hazard.zone');
    const share = t('hazard.sharePower', { text: hazard.comment ?? t('status.powerBack'), place, link: link ? `: ${link}` : '' });
    return (
        <View style={styles.wrap}>
            <View style={styles.chipRow}>
                <Text style={[styles.chip, styles.chipPower]}>{t('hazard.powerKicker')}</Text>
                <Text style={styles.time}>{timeOf(hazard.published_at, true)}</Text>
            </View>
            <View>
                <Text style={styles.title}>{hazard.comment || t('status.powerBack')}</Text>
                <Text style={styles.address}>{place}{t('hazard.approx')}</Text>
            </View>
            <Text style={styles.powerNote}>{t('hazard.powerNote')}</Text>
            <SourceLine hazard={hazard} />
            <WhatsAppButton label={t('common.share')} onPress={() => Linking.openURL(whatsAppSendUrl(share)).catch(() => {})} />
        </View>
    );
}

function ZoneCard({ hazard }: { hazard: Hazard }) {
    const { t } = useTranslation();
    if (hazard.kind === 'power') return <PowerZoneCard hazard={hazard} />;
    const link = hazard.sources?.[0]?.url;
    const share = t('hazard.shareZone', {
        text: hazard.comment ?? t('status.affectedZone'),
        city: hazard.city ? ` (${hazard.city})` : '',
        link: link ? `: ${link}` : '',
    });
    return (
        <View style={styles.wrap}>
            <View style={styles.chipRow}>
                <Text style={[styles.chip, styles.chipZone]}>{t('hazard.zoneKicker')}</Text>
                <Text style={styles.time}>{timeOf(hazard.published_at)}</Text>
            </View>
            <View>
                <Text style={styles.title}>{hazard.comment || t('hazard.zoneTitle')}</Text>
                <Text style={styles.address}>{hazard.city ?? t('hazard.zone')}{t('hazard.approx')}</Text>
            </View>
            <SourceLine hazard={hazard} />
            <View style={styles.zoneDanger}>
                <AlertTriangle size={15} color={DS.redLight} />
                <Text style={styles.zoneDangerText}>{t('hazard.zoneWarning')}</Text>
            </View>
            <View style={styles.buttons}>
                <TouchableOpacity style={[styles.btn, styles.btnCall]} onPress={() => Linking.openURL('tel:160').catch(() => {})} activeOpacity={0.8}>
                    <Phone size={15} color={DS.text} />
                    <Text style={styles.btnCallText}>{t('common.call160')}</Text>
                </TouchableOpacity>
                <WhatsAppButton label={t('common.share')} compact style={{ flex: 1 }}
                    onPress={() => Linking.openURL(whatsAppSendUrl(share)).catch(() => {})} />
            </View>
            {/* Teléfonos útiles (docs/design/telefonos-utiles.md) */}
            <TouchableOpacity style={styles.phones} onPress={() => router.push('/telefonos')} hitSlop={8} accessibilityRole="link">
                <Text style={styles.phonesText}>{t('phones.otherNumbers')}</Text>
            </TouchableOpacity>
        </View>
    );
}

/** Tarjeta de una avería publicada (mapa y pantalla de la avería). */
export function HazardCard({ hazard, onChange, large = false }: {
    hazard: Hazard;
    onChange?: (h: Hazard) => void;
    large?: boolean;
}) {
    const { t } = useTranslation();
    const [busy, setBusy] = useState(false);
    const [seen, setSeen] = useState<boolean | null>(null);
    const [flagOpen, setFlagOpen] = useState(false);
    React.useEffect(() => { hasSeenHazard(hazard.id).then(setSeen); }, [hazard.id]);

    const address = [hazard.street, hazard.barrio].filter(Boolean).join(', ') || hazard.city || '';
    const media = isMedia(hazard);
    const CatIcon = CATEGORY_ICON[hazard.category] ?? AlertTriangle;
    const catLabel = categoryLabel(hazard.category);

    const onSeen = async () => {
        if (busy || seen) return;
        setBusy(true);
        try {
            const updated = await markHazardSeen(hazard.id, await getOrCreateDeviceId());
            await rememberSeenHazard(hazard.id);
            setSeen(true);
            onChange?.(updated);
        } catch {
            Alert.alert(t('common.couldNot'), t('common.checkConnection'));
        } finally {
            setBusy(false);
        }
    };

    const onFlag = () => setFlagOpen(true);
    const sendFlag = async (reason: string) => {
        try {
            await flagHazard(hazard.id, await getOrCreateDeviceId(), reason as FlagReason);
            Alert.alert(t('common.thanks'), t('hazard.weWillReview'));
        } catch {
            Alert.alert(t('common.couldNot'), t('common.checkConnection'));
        }
    };

    if (isZone(hazard) || hazard.kind === 'power') return <ZoneCard hazard={hazard} />;

    return (
        <View style={styles.wrap}>
            <ChoiceSheet
                visible={flagOpen}
                title={media ? t('hazard.goneOrError') : t('hazard.reportPhoto')}
                message={media ? t('hazard.whatsWrong') : t('hazard.whatsWrongPhoto')}
                choices={media ? mediaFlagReasons() : flagReasons()}
                onChoose={sendFlag}
                onClose={() => setFlagOpen(false)}
            />
            <View style={[styles.top, large && styles.topLarge]}>
                {hazard.photo_url ? (
                    <Image source={{ uri: hazard.photo_url }} style={large ? styles.photoLarge : styles.photo} accessibilityLabel={t('hazard.photoOf', { label: catLabel })} />
                ) : (
                    <View style={styles.iconTile}><CatIcon size={34} color={HAZARD_COLOR} /></View>
                )}
                <View style={large ? styles.infoLarge : styles.info}>
                    <View style={styles.chipRow}>
                        <Text style={styles.chip}>{t('hazard.kicker')}</Text>
                        <Text style={styles.time}>{ago(hazard.published_at)}</Text>
                    </View>
                    <Text style={styles.title}>{catLabel}</Text>
                    {address ? <Text style={styles.address}>{address}</Text> : null}
                    {!media && (
                        <View style={styles.seenRow}>
                            <CheckCircle2 size={13} color={DS.greenLight} />
                            <Text style={styles.seenText}>
                                {t('hazard.reviewed')}{hazard.seen_count > 0 ? ` · ${t('hazard.seen', { count: hazard.seen_count })}` : ''}
                            </Text>
                        </View>
                    )}
                </View>
            </View>
            {media ? <SourceLine hazard={hazard} /> : null}
            {!media && hazard.comment ? <Text style={styles.comment}>«{hazard.comment}»</Text> : null}
            {!media && <DangerNote compact />}
            <View style={styles.buttons}>
                <TouchableOpacity style={[styles.btn, styles.btnSeen, seen && styles.btnDone]} onPress={onSeen} disabled={busy || !!seen} activeOpacity={0.8}>
                    {busy ? <ActivityIndicator color={DS.ink} /> : (
                        <Text style={[styles.btnSeenText, seen && styles.btnDoneText]}>{seen ? t('hazard.youMarked') : t('hazard.iSeeItToo')}</Text>
                    )}
                </TouchableOpacity>
                <TouchableOpacity style={[styles.btn, styles.btnCall]} onPress={() => Linking.openURL('tel:160').catch(() => {})} activeOpacity={0.8}>
                    <Phone size={15} color={DS.text} />
                    <Text style={styles.btnCallText}>{t('common.call160')}</Text>
                </TouchableOpacity>
            </View>
            {/* Teléfonos útiles (docs/design/telefonos-utiles.md) */}
            <TouchableOpacity style={styles.phones} onPress={() => router.push('/telefonos')} hitSlop={8} accessibilityRole="link">
                <Text style={styles.phonesText}>{t('phones.otherNumbers')}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.flag} onPress={onFlag} hitSlop={8}>
                <Flag size={12} color={DS.textMuted} />
                <Text style={styles.flagText}>{media ? t('hazard.goneOrError') : t('hazard.reportPhoto')}</Text>
            </TouchableOpacity>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { gap: 12 },
    top: { flexDirection: 'row', gap: 12 },
    topLarge: { flexDirection: 'column' },
    photo: { width: 104, height: 104, borderRadius: 10, backgroundColor: DS.surfaceVar },
    photoLarge: { width: '100%', aspectRatio: 3 / 2, borderRadius: 12, backgroundColor: DS.surfaceVar },
    info: { flex: 1, minWidth: 0 },
    infoLarge: { minWidth: 0 },
    chipRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
    chip: { backgroundColor: HAZARD_BG, color: HAZARD_COLOR, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, overflow: 'hidden' },
    time: { color: DS.textMuted, fontSize: 12 },
    title: { color: DS.text, fontSize: 16, fontWeight: '800' },
    address: { color: DS.textMid, fontSize: 13, marginTop: 2 },
    seenRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
    seenText: { color: DS.textMuted, fontSize: 12 },
    comment: { color: DS.textMid, fontSize: 13, fontStyle: 'italic' },
    buttons: { flexDirection: 'row', gap: 8 },
    btn: { flex: 1, minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 },
    btnSeen: { backgroundColor: HAZARD_COLOR },
    btnSeenText: { color: DS.ink, fontSize: 14, fontWeight: '800' },
    btnDone: { backgroundColor: 'transparent', borderWidth: 1, borderColor: 'rgba(251,146,60,0.5)' },
    btnDoneText: { color: HAZARD_COLOR },
    btnCall: { borderWidth: 1, borderColor: '#475569' },
    btnCallText: { color: DS.text, fontSize: 14, fontWeight: '600' },
    iconTile: { width: 72, height: 72, borderRadius: 12, backgroundColor: HAZARD_BG, alignItems: 'center', justifyContent: 'center' },
    chipZone: { backgroundColor: 'rgba(239,68,68,0.14)', color: DS.redLight },
    chipPower: { backgroundColor: 'rgba(74,222,128,0.14)', color: '#4ADE80' },
    powerNote: { color: DS.textMid, fontSize: 13, lineHeight: 19 },
    source: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(148,163,184,0.10)', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 10 },
    sourceText: { flex: 1, color: DS.textMid, fontSize: 12, lineHeight: 16 },
    sourceOutlet: { color: DS.text, fontWeight: '700' },
    sourceLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    sourceLinkText: { color: DS.amber, fontSize: 12, fontWeight: '800' },
    zoneDanger: { flexDirection: 'row', gap: 8, backgroundColor: 'rgba(239,68,68,0.10)', borderRadius: 10, paddingVertical: 9, paddingHorizontal: 10 },
    zoneDangerText: { flex: 1, color: DS.textMid, fontSize: 12, lineHeight: 17 },
    flag: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
    flagText: { color: DS.textMuted, fontSize: 12 },
    phones: { alignItems: 'center', paddingVertical: 2 },
    phonesText: { color: DS.amber, fontSize: 13, fontWeight: '600' },
});
