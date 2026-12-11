import React, { useEffect, useRef, useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { takePendingLink } from '../src/utils/pendingLink';
import { AlertTriangle, Bell, BellRing, Building2, Home, MapPin, MessageCircle, Zap, ZapOff } from 'lucide-react-native';
import { DS, PrimaryButton } from '../src/components/DesignSystem';
import { HomeZoneEditor } from '../src/places/HomeZoneEditor';
import { TrackedPlacesEditor } from '../src/places/TrackedPlacesEditor';
import { getHomeZone } from '../src/utils/homeZone';
import { HAZARD_BG, HAZARD_COLOR } from '../src/hazards/api';
import { markNewsSeen } from '../src/news/news';
import { deferPermissions } from '../src/utils/permissionsDeferred';
import { registerDevice } from '../src/hooks/useDeviceSetup';
import { CABLE_BANNER_IMAGE } from '../src/hazards/examples';
import { fetchHazards } from '../src/hazards/api';
import { isStormActive, POWER_COLOR, setPendingMark } from '../src/temporal/api';
import { MarkButton, TemporalIntroContent } from '../src/temporal/TemporalIntro';
import { PowerMarkerIcon } from '../src/temporal/PowerMarker';
import { t, useTranslation } from '../src/i18n';

export const ONBOARDING_KEY = '@luzalerts_onboarding_done';

// Onboarding corto (docs/design/onboarding-corto.md): 5 pantallas. La
// leyenda es la misma del mapa, con la avería; los resueltos están ocultos.
const legendItems = () => [
    { color: DS.redLight, pulse: true, hazard: false, term: t('status.active'), body: t('onb.legendActive') },
    { color: DS.amber, pulse: false, hazard: false, term: t('status.planned'), body: t('onb.legendPlanned') },
    { color: DS.violetLight, pulse: false, hazard: false, term: t('status.neighbor'), body: t('onb.legendNeighbor') },
    { color: HAZARD_COLOR, pulse: false, hazard: true, term: t('status.hazard'), body: t('onb.legendHazard') },
    { color: DS.greenLight, pulse: false, hazard: false, term: t('status.resolved'), body: t('onb.legendResolved') },
];

// Квадрат без хвостика — как маркеры на карте.
function LegendPin({ color, pulse, hazard }: { color: string; pulse: boolean; hazard?: boolean }) {
    return (
        <View style={styles.pinWrap}>
            {pulse && (
                <>
                    <View style={[styles.pulseOuter, { backgroundColor: color }]} />
                    <View style={[styles.pulseInner, { backgroundColor: color }]} />
                </>
            )}
            <View style={[styles.pinBody, { backgroundColor: color }]}>
                {hazard
                    ? <Zap size={17} color={DS.ink} fill={DS.ink} strokeWidth={2} />
                    : <AlertTriangle size={17} color={DS.ink} strokeWidth={2.4} />}
            </View>
        </View>
    );
}

function LegendRow({ color, pulse, hazard, term, body }: ReturnType<typeof legendItems>[number]) {
    return (
        <View style={styles.legendRow}>
            <LegendPin color={color} pulse={pulse} hazard={hazard} />
            <View style={styles.legendText}>
                <View style={styles.legendHeader}>
                    <Text style={styles.legendTerm}>{term}</Text>
                    <Text style={[styles.legendBadge, { color }]}>{term.toUpperCase()}</Text>
                </View>
                <Text style={styles.legendBody}>{body}</Text>
            </View>
        </View>
    );
}

interface Slide {
    key: string;
    Icon: typeof Zap | null;
    iconColor: string;
    iconBg: string;
    title: string;
    body: string;
    cta: string;
    /** Вместо "Saltar": пропустить только этот слайд. */
    secondary?: string;
}

const buildSlides = (): Slide[] => [
    {
        key: 'welcome',
        Icon: Zap,
        iconColor: DS.amberDim,
        iconBg: 'rgba(245,158,11,0.14)',
        title: t('onb.welcomeTitle'),
        body: t('onb.welcomeBody'),
        cta: t('common.next'),
    },
    {
        key: 'legend',
        Icon: null,
        iconColor: '',
        iconBg: '',
        title: t('onb.mapTitle'),
        body: t('onb.mapBody'),
        cta: t('common.next'),
    },
    {
        key: 'actions',
        Icon: null,
        iconColor: '',
        iconBg: '',
        title: t('onb.reportTitle'),
        body: t('onb.reportBody'),
        cta: t('common.next'),
    },
    {
        // Сначала "зачем" (пример пуша про дом мамы), а редактор мест —
        // только по "Agregar una zona": без мотивации шаг с полями пропускают.
        key: 'zones',
        Icon: null,
        iconColor: '',
        iconBg: '',
        title: t('onb.familyTitle'),
        body: t('onb.familyBody'),
        cta: t('onb.addPlace'),
        secondary: t('common.notNow'),
    },
    {
        key: 'notifications',
        Icon: BellRing,
        iconColor: '#0A84FF',
        iconBg: 'rgba(10,132,255,0.14)',
        title: t('onb.permTitle'),
        body: t('onb.permBody'),
        cta: t('onb.permCta'),
        secondary: t('common.notNow'),
    },
];

// Durante un temporal, la primera pantalla (docs/design/modo-temporal.md).
const temporalSlide = (): Slide => ({
    key: 'temporal',
    Icon: null,
    iconColor: '',
    iconBg: '',
    title: t('storm.introTitle'),
    body: '',
    cta: t('storm.introCta'),
    secondary: t('common.next'),
});

// Filas que suma la leyenda mientras dura el temporal.
const stormLegend = () => [
    { zone: true, term: t('status.powerBack'), body: t('storm.legendPowerBack') },
    { zone: false, term: t('report.titleHayLuz'), body: t('storm.legendHayLuz') },
];

export default function OnboardingScreen() {
    const { top, bottom } = useSafeAreaInsets();
    const { t } = useTranslation();
    const router = useRouter();
    const [index, setIndex] = useState(0);
    // "Agregar una zona" на слайде zones разворачивает редактор мест на
    // том же слайде (точка прогресса та же), а не отдельным шагом.
    const [editingPlaces, setEditingPlaces] = useState(false);
    const touchStartX = useRef(0);
    // Los textos se arman en cada render para seguir el idioma elegido.
    const [withTemporal, setWithTemporal] = useState(false);
    const slides = withTemporal ? [temporalSlide(), ...buildSlides()] : buildSlides();
    const [storm, setStorm] = useState(false);
    const indexRef = useRef(0);
    indexRef.current = index;
    // Si hay un temporal, «Modo temporal» va primero (solo si todavía está en la primera).
    useEffect(() => {
        fetchHazards().then(list => {
            if (!isStormActive(list)) return;
            setStorm(true);
            if (indexRef.current === 0) setWithTemporal(true);
        }).catch(() => {});
    }, []);
    const slide = slides[index];

    const handleSwipe = (endX: number) => {
        const diff = touchStartX.current - endX;
        if (diff > 50 && index < slides.length - 1) setIndex(index + 1);
        if (diff < -50 && index > 0) setIndex(index - 1);
    };

    const finish = async (askPermissions = true) => {
        if (askPermissions) {
            await Promise.allSettled([
                Notifications.requestPermissionsAsync(),
                Location.requestForegroundPermissionsAsync(),
            ]);
        } else {
            await deferPermissions();
        }
        await AsyncStorage.setItem(ONBOARDING_KEY, '1');
        // Al arrancar todavía no había permiso: se registra el token ahora.
        registerDevice();
        // Quien recién instala ya vio todo acá: la hoja de novedades no le sale.
        await markNewsSeen();

        // Если приложение открыли ссылкой на метку, а онбординг был не
        // пройден — сосед пришел из WhatsApp за конкретной меткой, и
        // высаживать его на общую карту значит терять ровно тот переход,
        // ради которого шеринг и делался.
        const pending = takePendingLink();
        router.replace(pending ?? '/(tabs)');
    };

    const next = () => {
        if (index < slides.length - 1) {
            setIndex(index + 1);
        } else {
            finish();
        }
    };

    const isLegend = slide.key === 'legend';
    const isPlaces = slide.key === 'zones' && editingPlaces;

    const primary = async () => {
        if (slide.key === 'temporal') { await setPendingMark(); next(); return; }
        if (slide.key === 'zones' && !editingPlaces) setEditingPlaces(true);
        else next();
    };
    const cta = isPlaces ? t('common.next') : slide.cta;
    const ctaDisabled = false;
    // "Ahora no" пропускает только этот слайд, "Saltar" — весь онбординг.
    const secondary = isPlaces ? null : slide.secondary;

    return (
        <View style={[styles.container, { paddingTop: top + 16, paddingBottom: bottom + 16 }]}>
            <View style={styles.dots}>
                {slides.map((_, i) => (
                    <View key={i} style={[styles.dot, i === index && styles.dotActive]} />
                ))}
            </View>

            <View
                style={styles.slide}
                onTouchStart={e => { touchStartX.current = e.nativeEvent.pageX; }}
                // На шаге с полями свайп мешал бы выделять текст в поиске.
                onTouchEnd={e => { if (!isPlaces) handleSwipe(e.nativeEvent.pageX); }}
            >
                {isPlaces ? (
                    <PlacesStep
                        title={t('onb.whereTitle')}
                        body={t('onb.whereBody')}
                    />
                ) : slide.key === 'temporal' ? (
                    <ScrollView style={{ alignSelf: 'stretch' }} showsVerticalScrollIndicator={false}>
                        <TemporalIntroContent />
                    </ScrollView>
                ) : slide.key === 'zones' ? (
                    <ZonesIntro title={slide.title} body={slide.body} />
                ) : slide.key === 'actions' ? (
                    <ActionsIntro title={slide.title} body={slide.body} />
                ) : isLegend ? (
                    <>
                        <Text style={styles.title}>{slide.title}</Text>
                        <Text style={[styles.body, { marginBottom: 24 }]}>{slide.body}</Text>
                        <ScrollView style={styles.legendList} showsVerticalScrollIndicator={false}>
                            {legendItems().map(item => (
                                <LegendRow key={item.term} {...item} />
                            ))}
                            {storm && stormLegend().map(item => (
                                <View key={item.term} style={styles.legendRow}>
                                    <View style={styles.stormPin}>
                                        {item.zone
                                            ? <View style={styles.stormZone}><PowerMarkerIcon size={14} iconSize={8} /></View>
                                            : <PowerMarkerIcon size={30} iconSize={16} />}
                                    </View>
                                    <View style={styles.legendText}>
                                        <View style={styles.legendHeader}>
                                            <Text style={styles.legendTerm}>{item.term}</Text>
                                            <Text style={[styles.legendBadge, { color: POWER_COLOR }]}>{item.term.toUpperCase()}</Text>
                                        </View>
                                        <Text style={styles.legendBody}>{item.body}</Text>
                                    </View>
                                </View>
                            ))}
                        </ScrollView>
                    </>
                ) : (
                    <>
                        <View style={[styles.iconCircle, { backgroundColor: slide.iconBg }]}>
                            {slide.Icon && <slide.Icon size={50} color={slide.iconColor} strokeWidth={1.7} />}
                        </View>
                        <Text style={styles.title}>{slide.title}</Text>
                        <Text style={styles.body}>{slide.body}</Text>
                        {slide.key === 'welcome' && <Text style={styles.footNote}>{t('common.independent')}</Text>}
                        {slide.key === 'notifications' && <Text style={styles.footNote}>{t('onb.nisLater')}</Text>}
                    </>
                )}
            </View>

            <View style={styles.footer}>
                {slide.key === 'temporal'
                    ? <MarkButton onPress={primary} />
                    : <PrimaryButton label={cta} onPress={primary} disabled={ctaDisabled} />}
                {secondary ? (
                    <TouchableOpacity onPress={index === slides.length - 1 ? () => finish(false) : next} style={styles.skip}>
                        <Text style={styles.skipText}>{secondary}</Text>
                    </TouchableOpacity>
                ) : index < slides.length - 1 ? (
                    <TouchableOpacity onPress={() => finish()} style={styles.skip}>
                        <Text style={styles.skipText}>{t('common.skip')}</Text>
                    </TouchableOpacity>
                ) : (
                    <View style={styles.skipPlaceholder} />
                )}
            </View>
        </View>
    );
}

function IntroHeading({ title, body }: { title: string; body: string }) {
    return (
        <View style={styles.introHeading}>
            <Text style={styles.introTitle}>{title}</Text>
            <Text style={styles.introBody}>{body}</Text>
        </View>
    );
}

function ZoneRow({ Icon, color, name, place, you }: {
    Icon: typeof Zap;
    color: string;
    name: string;
    place: string;
    you?: boolean;
}) {
    const { t } = useTranslation();
    return (
        <View style={styles.zoneIntroRow}>
            <View style={[styles.zoneIntroIcon, { backgroundColor: `${color}22` }]}>
                <Icon size={18} color={color} />
            </View>
            <View style={styles.zoneIntroText}>
                <View style={styles.zoneIntroNameRow}>
                    <Text style={styles.zoneIntroName}>{name}</Text>
                    {you && <Text style={styles.youBadge}>{t('onb.you')}</Text>}
                </View>
                <Text style={styles.zoneIntroPlace}>{place}</Text>
            </View>
            <Bell size={18} color={DS.amber} />
        </View>
    );
}

/** Слайд "Cuidá también a los tuyos": пример пуша про чужой дом и список мест. */
function ZonesIntro({ title, body }: { title: string; body: string }) {
    const { t } = useTranslation();
    return (
        <ScrollView style={styles.introWrap} showsVerticalScrollIndicator={false}>
            <IntroHeading title={title} body={body} />

            <View style={styles.samplePush}>
                <View style={styles.samplePushIcon}>
                    <Zap size={16} color={DS.ink} />
                </View>
                <View style={styles.samplePushText}>
                    <View style={styles.samplePushTop}>
                        <Text style={styles.samplePushTitle} numberOfLines={1}>{t('onb.sampleTitle')}</Text>
                        <Text style={styles.samplePushTime}>{t('onb.sampleTime')}</Text>
                    </View>
                    <Text style={styles.samplePushBody}>{t('onb.sampleBody')}</Text>
                </View>
            </View>

            <View style={styles.zoneIntroList}>
                <ZoneRow Icon={MapPin} color={DS.amber} name={t('settings.myZone')} place="Villa Morra, Asunción" you />
                <View style={styles.zoneIntroDivider} />
                <ZoneRow Icon={Home} color={DS.blue} name={t('onb.momsHouse')} place="Encarnación, Itapúa" />
                <View style={styles.zoneIntroDivider} />
                <ZoneRow Icon={Building2} color={DS.violetLight} name={t('onb.office')} place="San Lorenzo, Central" />
            </View>
        </ScrollView>
    );
}

/** Слайд "Avisá a tu familia por WhatsApp": пример переписки с бабушкой. */
// «Avisá lo que ves»: corte, avería y WhatsApp (antes eran dos slides de
// compartir y reclamo; el NIS ahora se pide recién al armar el reclamo).
const actions = () => [
    { Icon: ZapOff, color: DS.redLight, bg: 'rgba(239,68,68,0.14)', title: t('onb.reportOutage'), body: t('onb.reportOutageSub') },
    { Icon: Zap, color: HAZARD_COLOR, bg: HAZARD_BG, title: t('onb.reportHazard'), body: t('onb.reportHazardSub') },
    { Icon: MessageCircle, color: '#4ADE80', bg: 'rgba(37,211,102,0.12)', title: t('onb.reportShare'), body: t('onb.reportShareSub') },
];

function ActionsIntro({ title, body }: { title: string; body: string }) {
    const { t } = useTranslation();
    return (
        <ScrollView style={{ alignSelf: 'stretch' }} contentContainerStyle={styles.actionsWrap} showsVerticalScrollIndicator={false}>
            <IntroHeading title={title} body={body} />
            <Image source={CABLE_BANNER_IMAGE} style={styles.actionsImage} accessibilityIgnoresInvertColors />
            {actions().map(a => (
                <View key={a.title} style={styles.actionRow}>
                    <View style={[styles.actionIcon, { backgroundColor: a.bg }]}><a.Icon size={21} color={a.color} /></View>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.actionTitle}>{a.title}</Text>
                        <Text style={styles.actionBody}>{a.body}</Text>
                    </View>
                </View>
            ))}
            <View style={styles.actionDanger}>
                <AlertTriangle size={14} color={DS.redLight} />
                <Text style={styles.actionDangerText}>{t('onb.dangerNote')}</Text>
            </View>
        </ScrollView>
    );
}

function PlacesStep({ title, body }: { title: string; body: string }) {
    const { t } = useTranslation();
    const [zoneLabel, setZoneLabel] = useState<string | null>(null);
    const [editingZone, setEditingZone] = useState(true);

    useEffect(() => {
        getHomeZone().then(zone => {
            if (zone?.manual && zone.label) {
                setZoneLabel(zone.label);
                setEditingZone(false);
            }
        });
    }, []);

    return (
        <KeyboardAvoidingView style={styles.placesWrap} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView contentContainerStyle={styles.placesScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                <Text style={styles.title}>{title}</Text>
                <Text style={[styles.body, { marginBottom: 20, alignSelf: 'center' }]}>{body}</Text>

                <Text style={styles.placesLabel}>{t('onb.myZoneCaps')}</Text>
                <View style={styles.placesCard}>
                    {editingZone ? (
                        <View style={{ padding: 12 }}>
                            <HomeZoneEditor onSaved={place => { setZoneLabel(place.label); setEditingZone(false); }} />
                        </View>
                    ) : (
                        <TouchableOpacity style={styles.zoneRow} onPress={() => setEditingZone(true)}>
                            <MapPin size={18} color={DS.amber} />
                            <Text style={styles.zoneText} numberOfLines={1}>{zoneLabel}</Text>
                            <Text style={styles.zoneChange}>{t('common.change')}</Text>
                        </TouchableOpacity>
                    )}
                </View>

                <Text style={styles.placesLabel}>{t('onb.otherPlacesCaps')}</Text>
                <View style={styles.placesCard}>
                    <TrackedPlacesEditor />
                </View>
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

const styles = StyleSheet.create({
    stormPin: { width: 44, alignItems: 'center' },
    stormZone: {
        width: 32, height: 32, borderRadius: 16, borderWidth: 1.3, borderStyle: 'dashed',
        borderColor: POWER_COLOR, backgroundColor: 'rgba(34,197,94,0.12)', alignItems: 'center', justifyContent: 'center',
    },
    footNote: {
        color: DS.textMuted,
        fontSize: 12,
        textAlign: 'center',
        marginTop: 20,
        maxWidth: 300,
    },
    actionsWrap: {
        gap: 10,
        paddingBottom: 8,
    },
    actionsImage: {
        width: '100%',
        height: 120,
        borderRadius: 14,
    },
    actionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        backgroundColor: DS.surface,
        borderRadius: 14,
        paddingVertical: 10,
        paddingHorizontal: 12,
    },
    actionIcon: {
        width: 42,
        height: 42,
        borderRadius: 21,
        alignItems: 'center',
        justifyContent: 'center',
    },
    actionTitle: {
        color: DS.text,
        fontSize: 15,
        fontWeight: '700',
    },
    actionBody: {
        color: DS.textMid,
        fontSize: 13,
        lineHeight: 18,
    },
    actionDanger: {
        flexDirection: 'row',
        gap: 8,
        alignItems: 'flex-start',
        paddingHorizontal: 2,
    },
    actionDangerText: {
        flex: 1,
        color: DS.textMuted,
        fontSize: 12,
        lineHeight: 17,
    },
    introWrap: {
        flex: 1,
        width: '100%',
    },
    introHeading: {
        marginTop: 32,
        marginBottom: 24,
        alignItems: 'center',
    },
    introTitle: {
        color: DS.text,
        fontSize: 28,
        lineHeight: 34,
        fontWeight: '700',
        textAlign: 'center',
        letterSpacing: -0.6,
        marginBottom: 10,
    },
    introBody: {
        color: DS.textMid,
        fontSize: 15,
        lineHeight: 22,
        textAlign: 'center',
        maxWidth: 310,
    },
    samplePush: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
        backgroundColor: DS.surfaceVar,
        borderRadius: 14,
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginBottom: 12,
        shadowColor: '#000',
        shadowOpacity: 0.35,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 8 },
        elevation: 8,
    },
    samplePushIcon: {
        width: 28,
        height: 28,
        borderRadius: 7,
        backgroundColor: DS.amber,
        alignItems: 'center',
        justifyContent: 'center',
    },
    samplePushText: {
        flex: 1,
        minWidth: 0,
    },
    samplePushTop: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: 8,
    },
    samplePushTitle: {
        flexShrink: 1,
        color: DS.text,
        fontSize: 13,
        fontWeight: '700',
    },
    samplePushTime: {
        color: DS.textMuted,
        fontSize: 11,
    },
    samplePushBody: {
        color: DS.textMid,
        fontSize: 13,
        lineHeight: 18,
    },
    zoneIntroList: {
        backgroundColor: DS.surface,
        borderWidth: 1,
        borderColor: DS.border,
        borderRadius: 14,
    },
    zoneIntroRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 12,
        paddingHorizontal: 14,
    },
    zoneIntroIcon: {
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    zoneIntroText: {
        flex: 1,
        minWidth: 0,
    },
    zoneIntroNameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    zoneIntroName: {
        color: DS.text,
        fontSize: 15,
        fontWeight: '600',
    },
    youBadge: {
        color: DS.amber,
        backgroundColor: 'rgba(251,191,36,0.15)',
        fontSize: 10,
        fontWeight: '700',
        letterSpacing: 0.4,
        paddingHorizontal: 6,
        paddingVertical: 1,
        borderRadius: 5,
        overflow: 'hidden',
    },
    zoneIntroPlace: {
        color: DS.textMuted,
        fontSize: 13,
    },
    zoneIntroDivider: {
        height: 1,
        backgroundColor: DS.border,
        marginHorizontal: 14,
    },
    // Цвета WhatsApp (темная тема): узнаваемость важнее палитры бренда.
    chat: {
        backgroundColor: '#0B141A',
        borderRadius: 16,
        borderWidth: 1,
        borderColor: DS.border,
        paddingVertical: 16,
        paddingHorizontal: 14,
        gap: 14,
    },
    chatHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    chatAvatar: {
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: '#7C4A6B',
        alignItems: 'center',
        justifyContent: 'center',
    },
    chatAvatarText: {
        color: '#fff',
        fontSize: 13,
        fontWeight: '700',
    },
    chatName: {
        color: DS.text,
        fontSize: 14,
        fontWeight: '600',
    },
    chatStatus: {
        color: '#8696A0',
        fontSize: 11,
    },
    bubbleOut: {
        alignSelf: 'flex-end',
        maxWidth: 280,
        backgroundColor: '#005C4B',
        borderRadius: 10,
        borderTopRightRadius: 2,
        paddingVertical: 8,
        paddingHorizontal: 10,
        gap: 6,
    },
    bubbleIn: {
        alignSelf: 'flex-start',
        maxWidth: 230,
        backgroundColor: '#202C33',
        borderRadius: 10,
        borderTopLeftRadius: 2,
        paddingVertical: 8,
        paddingHorizontal: 10,
        gap: 3,
    },
    bubbleText: {
        color: '#E9EDEF',
        fontSize: 13,
        lineHeight: 18,
    },
    bubbleCard: {
        backgroundColor: 'rgba(0,0,0,0.22)',
        borderRadius: 6,
        borderLeftWidth: 3,
        borderLeftColor: DS.amber,
        paddingVertical: 6,
        paddingHorizontal: 8,
        gap: 1,
    },
    bubbleCardTitle: {
        color: DS.amber,
        fontSize: 12,
        fontWeight: '700',
    },
    bubbleCardBody: {
        color: '#D1D7DB',
        fontSize: 12,
    },
    bubbleCardLink: {
        color: '#53BDEB',
        fontSize: 12,
    },
    bubbleMeta: {
        alignSelf: 'flex-end',
        color: 'rgba(233,237,239,0.6)',
        fontSize: 10,
    },
    shareSample: {
        marginTop: 16,
    },
    placesWrap: {
        flex: 1,
        width: '100%',
    },
    placesScroll: {
        paddingTop: 8,
        paddingBottom: 16,
    },
    andeAvatar: {
        backgroundColor: DS.blue,
    },
    andeBubble: {
        alignSelf: 'stretch',
        maxWidth: undefined,
    },
    andeNis: {
        color: DS.amber,
        fontWeight: '800',
    },
    andeLabel: {
        marginTop: 20,
    },
    andeHint: {
        color: DS.textMid,
        fontSize: 13,
        lineHeight: 19,
        marginBottom: 10,
    },
    placesLabel: {
        color: DS.textMuted,
        fontSize: 11,
        fontWeight: '800',
        letterSpacing: 0.8,
        marginBottom: 8,
        marginTop: 4,
    },
    placesCard: {
        borderRadius: 12,
        overflow: 'hidden',
        backgroundColor: DS.surface,
        borderWidth: 1,
        borderColor: DS.border,
        marginBottom: 16,
    },
    zoneRow: {
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 16,
    },
    zoneText: {
        flex: 1,
        color: DS.text,
        fontSize: 15,
    },
    zoneChange: {
        color: DS.amber,
        fontSize: 13,
        fontWeight: '700',
    },
    container: {
        flex: 1,
        backgroundColor: DS.bg,
        paddingHorizontal: 24,
    },
    dots: {
        flexDirection: 'row',
        alignSelf: 'center',
        gap: 8,
        paddingTop: 4,
    },
    dot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: DS.surfaceVar,
    },
    dotActive: {
        width: 20,
        backgroundColor: DS.amber,
    },
    slide: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'center',
        paddingBottom: 24,
    },
    iconCircle: {
        width: 96,
        height: 96,
        borderRadius: 48,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 36,
    },
    title: {
        color: DS.text,
        fontSize: 28,
        lineHeight: 36,
        fontWeight: '800',
        textAlign: 'center',
        marginBottom: 10,
        letterSpacing: -0.6,
    },
    body: {
        color: DS.textMid,
        fontSize: 14,
        lineHeight: 20,
        textAlign: 'center',
        maxWidth: 310,
    },
    legendList: {
        width: '100%',
    },
    legendRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        backgroundColor: DS.surface,
        borderWidth: 1,
        borderColor: DS.border,
        borderRadius: 14,
        padding: 14,
        marginBottom: 10,
    },
    pinWrap: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    pulseOuter: {
        position: 'absolute',
        width: 42,
        height: 42,
        borderRadius: 21,
        opacity: 0.1,
    },
    pulseInner: {
        position: 'absolute',
        width: 32,
        height: 32,
        borderRadius: 16,
        opacity: 0.18,
    },
    pinBody: {
        width: 28,
        height: 28,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: 'rgba(0,0,0,0.35)',
        alignItems: 'center',
        justifyContent: 'center',
    },
    legendText: {
        flex: 1,
        minWidth: 0,
    },
    legendHeader: {
        flexDirection: 'row',
        alignItems: 'baseline',
        gap: 8,
        marginBottom: 2,
    },
    legendTerm: {
        color: DS.text,
        fontSize: 16,
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    legendBadge: {
        fontSize: 11,
        fontWeight: '600',
        letterSpacing: 0.4,
    },
    legendBody: {
        color: DS.textMid,
        fontSize: 13,
        lineHeight: 18,
    },
    footer: {
        gap: 12,
    },
    skip: {
        minHeight: 28,
        alignItems: 'center',
        justifyContent: 'center',
    },
    skipText: {
        color: DS.textMuted,
        fontSize: 14,
    },
    skipPlaceholder: {
        height: 28,
    },
});
