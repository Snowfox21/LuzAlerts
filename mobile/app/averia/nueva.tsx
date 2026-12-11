import React, { useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator, Alert, Image, KeyboardAvoidingView, Linking, Platform, ScrollView, StyleSheet, Text,
    TextInput, TouchableOpacity, View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as Sharing from 'expo-sharing';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    AlertTriangle, ArrowLeft, Camera, Check, Clock3, Copy, MapPin, MessageCircle, Phone, Shield, TreeDeciduous, X, Zap,
} from 'lucide-react-native';
import { DS } from '../../src/components/DesignSystem';
import { getOrCreateDeviceId } from '../../src/utils/device';
import { reverseGeocode } from '../../src/utils/reverseGeocode';
import { DangerNote } from '../../src/hazards/DangerNote';
import { CameraCapture, Fix } from '../../src/hazards/CameraCapture';
import {
    CATEGORIES, categoryLabel, categorySub, createHazard, HazardCategory, hazardErrorMessage, HAZARD_BG, HAZARD_COLOR, isTreeCategory,
} from '../../src/hazards/api';
import { buildMuniMessage, isAsuncion, MUNI_WHATSAPP_DISPLAY, muniWhatsAppUrl } from '../../src/hazards/municipalidad';
import { EXAMPLES } from '../../src/hazards/examples';
import { currentLanguage, useTranslation } from '../../src/i18n';

/**
 * «Veo una avería» (docs/design/averia.md): ¿qué ves? → cámara → revisar →
 * enviado. La foto solo se saca con la cámara de la app, con la ubicación de
 * ese momento.
 */
type Step = 'category' | 'camera' | 'review' | 'sent';


export default function NewHazardScreen() {
    const { t } = useTranslation();
    const router = useRouter();
    const { top, bottom } = useSafeAreaInsets();
    const [step, setStep] = useState<Step>('category');
    const [category, setCategory] = useState<HazardCategory>('cable');
    const [photo, setPhoto] = useState<{ uri: string; takenAt: Date } | null>(null);
    const [fix, setFix] = useState<Fix | null>(null);
    const [place, setPlace] = useState<{ street: string | null; barrio: string | null; city: string | null } | null>(null);
    const [comment, setComment] = useState('');
    const [sending, setSending] = useState(false);

    const back = () => {
        if (step === 'camera') setStep('category');
        else if (step === 'review') setStep('camera');
        else router.back();
    };

    const address = place ? [place.street, place.barrio, place.city].filter(Boolean).join(', ') || null : null;

    const send = async () => {
        if (!photo || !fix || sending) return;
        setSending(true);
        try {
            await createHazard({
                deviceId: await getOrCreateDeviceId(),
                category, latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy,
                takenAt: photo.takenAt, comment, photoUri: photo.uri,
            });
            setStep('sent');
        } catch (e) {
            Alert.alert(t('newHazard.sendFailed'), hazardErrorMessage(e));
        } finally {
            setSending(false);
        }
    };

    if (step === 'camera') {
        return (
            <>
                <Stack.Screen options={{ headerShown: false }} />
                <CameraCapture
                    category={category}
                    onClose={back}
                    onTaken={async (uri, at, f) => {
                        setPhoto({ uri, takenAt: at });
                        setFix(f);
                        setStep('review');
                        try {
                            const geo = await reverseGeocode(f.latitude, f.longitude);
                            setPlace({ street: geo?.street ?? null, barrio: geo?.district ?? null, city: geo?.city ?? null });
                        } catch {
                            setPlace(null);
                        }
                    }}
                />
            </>
        );
    }

    return (
        <KeyboardAvoidingView style={[styles.screen, { paddingTop: top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <Stack.Screen options={{ headerShown: false }} />
            {step !== 'sent' && (
                <View style={styles.header}>
                    <TouchableOpacity onPress={back} style={styles.headerBtn} accessibilityLabel={t('common.back')}><ArrowLeft size={22} color={DS.text} /></TouchableOpacity>
                    <Text style={styles.headerTitle}>{step === 'review' ? t('newHazard.titleReview') : t('newHazard.title')}</Text>
                </View>
            )}
            <ScrollView contentContainerStyle={[styles.body, { paddingBottom: bottom + 16 }]} keyboardShouldPersistTaps="handled">
                {step === 'category' && (
                    <>
                        <DangerNote compact />
                        <Text style={styles.h2}>{t('newHazard.whatDoYouSee')}</Text>
                        <View style={styles.card}>
                            {CATEGORIES.map((c, i) => {
                                const on = c.id === category;
                                const sub = categorySub(c.id);
                                return (
                                    <TouchableOpacity key={c.id} onPress={() => setCategory(c.id)} activeOpacity={0.8}
                                        style={[styles.catRow, on && styles.catRowOn, i < CATEGORIES.length - 1 && styles.catDivider]}
                                        accessibilityRole="radio" accessibilityState={{ checked: on }}>
                                        <View style={styles.catText}>
                                            <Text style={[styles.catLabel, on && styles.catLabelOn]}>{categoryLabel(c.id)}</Text>
                                            {sub ? <Text style={styles.catSub}>{sub}</Text> : null}
                                        </View>
                                        <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>
                        <View style={styles.example}>
                            <View>
                                <Image source={isTreeCategory(category) ? EXAMPLES.tree : EXAMPLES.cable} style={styles.exampleImg} />
                                <Text style={styles.exampleTag}>{t('newHazard.exampleTag')}</Text>
                            </View>
                            <View style={{ flex: 1, gap: 3 }}>
                                <Text style={styles.exampleTitle}>{t('newHazard.exampleTitle')}</Text>
                                <Text style={styles.exampleText}>
                                    {isTreeCategory(category)
                                        ? t('newHazard.exampleTree')
                                        : t('newHazard.exampleCable')}
                                </Text>
                            </View>
                        </View>
                        <PrimaryButton icon={<Camera size={19} color={DS.ink} />} label={t('camera.shoot')} onPress={() => setStep('camera')} />
                        <Text style={styles.note}>{t('newHazard.inAppCamera')}</Text>
                    </>
                )}

                {step === 'review' && photo && fix && (
                    <>
                        <View>
                            <Image source={{ uri: photo.uri }} style={styles.reviewImg} />
                            <View style={styles.blurBadge}><Shield size={12} color={DS.textMid} /><Text style={styles.blurBadgeText}>{t('newHazard.blurBadge')}</Text></View>
                        </View>
                        <View style={styles.card}>
                            <InfoRow icon={<Zap size={18} color={HAZARD_COLOR} />} label={categoryLabel(category)} action={t('common.change')} onAction={() => setStep('category')} />
                            <InfoRow icon={<MapPin size={18} color={DS.amber} />} label={address ?? t('newHazard.photoLocation')} sub={fix.accuracy != null ? `±${Math.round(fix.accuracy)} m` : undefined} />
                            <InfoRow icon={<Clock3 size={18} color={DS.textMuted} />} label={t('newHazard.freshPhoto')} last />
                        </View>
                        <TextInput
                            value={comment}
                            onChangeText={text => setComment(text.slice(0, 280))}
                            placeholder={t('newHazard.commentPlaceholder')}
                            placeholderTextColor={DS.textMuted}
                            style={styles.input}
                            multiline
                        />
                        <View style={styles.privacy}><Shield size={15} color={DS.textMuted} /><Text style={styles.privacyText}>{t('newHazard.privacy')}</Text></View>
                        <PrimaryButton label={sending ? t('newHazard.sending') : t('newHazard.submit')} onPress={send} disabled={sending} loading={sending} />
                        <SecondaryButton icon={<Camera size={17} color={DS.textMid} />} label={t('newHazard.retake')} onPress={() => setStep('camera')} />
                    </>
                )}

                {step === 'sent' && photo && fix && (
                    <SentStep
                        category={category}
                        photoUri={photo.uri}
                        takenAt={photo.takenAt}
                        fix={fix}
                        address={address}
                        city={place?.city ?? null}
                        onDone={() => router.back()}
                    />
                )}
            </ScrollView>
        </KeyboardAvoidingView>
    );
}

function SentStep({ category, photoUri, takenAt, fix, address, city, onDone }: {
    category: HazardCategory;
    photoUri: string;
    takenAt: Date;
    fix: Fix;
    address: string | null;
    city: string | null;
    onDone: () => void;
}) {
    const [copied, setCopied] = useState(false);
    const { t } = useTranslation();
    const muni = category === 'arbol_calle' && isAsuncion(city);
    const message = buildMuniMessage({ address, latitude: fix.latitude, longitude: fix.longitude, takenAt });

    const copy = async () => {
        await Clipboard.setStringAsync(message);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
    };
    // wa.me no adjunta archivos: se abre el chat con el mensaje y la foto se
    // comparte aparte (en la PWA, Web Share manda foto y texto juntos).
    const sendWhatsApp = async () => {
        if (Platform.OS === 'web' && typeof navigator !== 'undefined' && 'canShare' in navigator) {
            try {
                const blob = await (await fetch(photoUri)).blob();
                const file = new File([blob], 'arbol-caido.jpg', { type: 'image/jpeg' });
                if (navigator.canShare({ files: [file] })) {
                    await navigator.share({ files: [file], text: message });
                    return;
                }
            } catch { /* cae al enlace */ }
        }
        await Clipboard.setStringAsync(message);
        Linking.openURL(muniWhatsAppUrl(message)).catch(() => {});
    };
    const sharePhoto = async () => {
        if (await Sharing.isAvailableAsync()) {
            await Sharing.shareAsync(photoUri, { mimeType: 'image/jpeg', dialogTitle: t('newHazard.sharePhotoTitle') });
        }
    };

    return (
        <View style={{ gap: 14 }}>
            <View style={[styles.sentHead, !muni && styles.sentHeadCentered]}>
                <View style={[styles.sentIcon, muni && styles.sentIconSmall]}><Clock3 size={muni ? 24 : 46} color={HAZARD_COLOR} /></View>
                <View style={muni ? { flex: 1 } : { alignItems: 'center' }}>
                    <Text style={[styles.sentTitle, !muni && { textAlign: 'center' }]}>{t('newHazard.receivedTitle')}</Text>
                    <Text style={[styles.sentText, !muni && { textAlign: 'center', maxWidth: 310 }]}>
                        {muni ? t('newHazard.receivedMuni') : t('newHazard.received')}
                    </Text>
                </View>
            </View>
            {muni ? (
                <>
                    <Text style={styles.muniLead}>{t('newHazard.muniLead')}</Text>
                    <View style={styles.muniCard}>
                        <View style={styles.muniHead}>
                            <View style={styles.muniIcon}><TreeDeciduous size={18} color="#4ADE80" /></View>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.muniTitle}>{t('newHazard.muniTitle')}</Text>
                                <Text style={styles.muniSub}>{t('newHazard.muniSub', { phone: MUNI_WHATSAPP_DISPLAY })}</Text>
                            </View>
                        </View>
                        <View style={styles.muniPreview}>
                            <Image source={{ uri: photoUri }} style={styles.muniThumb} />
                            <Text style={styles.muniMsg} numberOfLines={7}>{message}</Text>
                        </View>
                        <TouchableOpacity style={styles.waBtn} onPress={sendWhatsApp} activeOpacity={0.85}>
                            <MessageCircle size={18} color="#25D366" />
                            <Text style={styles.waText}>{t('newHazard.sendWhatsApp')}</Text>
                        </TouchableOpacity>
                        {Platform.OS !== 'web' && (
                            <TouchableOpacity style={styles.smallBtn} onPress={sharePhoto} activeOpacity={0.85}>
                                <Camera size={15} color={DS.textMid} />
                                <Text style={styles.smallBtnText}>{t('newHazard.sharePhoto')}</Text>
                            </TouchableOpacity>
                        )}
                        <TouchableOpacity style={styles.smallBtn} onPress={copy} activeOpacity={0.85}>
                            {copied ? <Check size={15} color={DS.greenLight} /> : <Copy size={15} color={DS.textMid} />}
                            <Text style={[styles.smallBtnText, copied && { color: DS.greenLight }]}>{copied ? t('newHazard.copied') : t('newHazard.copyMessage')}</Text>
                        </TouchableOpacity>
                        <Text style={styles.muniFoot}>
                            {Platform.OS !== 'web' ? t('newHazard.muniFootNative') : ''}
                            {t('newHazard.muniFoot')}
                            {currentLanguage() !== 'es' ? ` ${t('newHazard.muniMessageNote')}` : ''}
                        </Text>
                    </View>
                </>
            ) : (
                <DangerNote compact />
            )}
            <PrimaryButton label={t('common.done')} onPress={onDone} />
            {!muni && <SecondaryButton icon={<Phone size={17} color={DS.textMid} />} label={t('common.call160')} onPress={() => Linking.openURL('tel:160').catch(() => {})} />}
        </View>
    );
}

function InfoRow({ icon, label, sub, action, onAction, last }: {
    icon: React.ReactNode; label: string; sub?: string; action?: string; onAction?: () => void; last?: boolean;
}) {
    return (
        <View style={[styles.infoRow, !last && styles.catDivider]}>
            {icon}
            <View style={{ flex: 1 }}>
                <Text style={styles.infoLabel}>{label}</Text>
                {sub ? <Text style={styles.infoSub}>{sub}</Text> : null}
            </View>
            {action ? <Text style={styles.infoAction} onPress={onAction}>{action}</Text> : null}
        </View>
    );
}

function PrimaryButton({ label, onPress, icon, disabled, loading }: {
    label: string; onPress: () => void; icon?: React.ReactNode; disabled?: boolean; loading?: boolean;
}) {
    return (
        <TouchableOpacity style={[styles.primary, disabled && { opacity: 0.6 }]} onPress={onPress} disabled={disabled} activeOpacity={0.85}>
            {loading ? <ActivityIndicator color={DS.ink} /> : icon}
            <Text style={styles.primaryText}>{label}</Text>
        </TouchableOpacity>
    );
}

function SecondaryButton({ label, onPress, icon }: { label: string; onPress: () => void; icon?: React.ReactNode }) {
    return (
        <TouchableOpacity style={styles.secondary} onPress={onPress} activeOpacity={0.85}>
            {icon}
            <Text style={styles.secondaryText}>{label}</Text>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: DS.bg },
    center: { alignItems: 'center', gap: 14, paddingHorizontal: 24 },
    header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 4 },
    headerBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { color: DS.text, fontSize: 19, fontWeight: '600' },
    body: { paddingHorizontal: 16, gap: 12, maxWidth: 560, width: '100%', alignSelf: 'center' },
    h2: { color: DS.text, fontSize: 20, fontWeight: '800', marginTop: 4 },
    card: { backgroundColor: DS.surface, borderRadius: 14, overflow: 'hidden' },
    catRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, paddingHorizontal: 14 },
    catRowOn: { backgroundColor: HAZARD_BG },
    catDivider: { borderBottomWidth: 1, borderBottomColor: DS.border },
    catText: { flex: 1 },
    catLabel: { color: DS.text, fontSize: 15, fontWeight: '500' },
    catLabelOn: { fontWeight: '800' },
    catSub: { color: DS.textMuted, fontSize: 12, marginTop: 1 },
    radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: '#475569', alignItems: 'center', justifyContent: 'center' },
    radioOn: { borderColor: HAZARD_COLOR },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: HAZARD_COLOR },
    example: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: DS.surface, borderRadius: 12, padding: 10 },
    exampleImg: { width: 92, height: 68, borderRadius: 8 },
    exampleTag: { position: 'absolute', left: 4, top: 4, backgroundColor: 'rgba(15,23,42,0.85)', color: DS.textMid, fontSize: 9, fontWeight: '800', letterSpacing: 0.6, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden' },
    exampleTitle: { color: DS.text, fontSize: 13, fontWeight: '700' },
    exampleText: { color: DS.textMid, fontSize: 12, lineHeight: 16 },
    note: { color: DS.textMuted, fontSize: 12, lineHeight: 17, textAlign: 'center' },
    primary: { minHeight: 52, borderRadius: 12, backgroundColor: DS.amber, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'stretch' },
    primaryText: { color: DS.ink, fontSize: 16, fontWeight: '800' },
    secondary: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: DS.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, alignSelf: 'stretch' },
    secondaryText: { color: DS.text, fontSize: 15, fontWeight: '600' },
    reviewImg: { width: '100%', aspectRatio: 3 / 2, borderRadius: 12, backgroundColor: DS.surfaceVar },
    blurBadge: { position: 'absolute', left: 8, bottom: 8, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(15,23,42,0.82)', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 },
    blurBadgeText: { color: DS.textMid, fontSize: 11, fontWeight: '600' },
    infoRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, paddingHorizontal: 14 },
    infoLabel: { color: DS.text, fontSize: 14, fontWeight: '600' },
    infoSub: { color: DS.textMuted, fontSize: 12 },
    infoAction: { color: DS.amber, fontSize: 13, fontWeight: '600' },
    input: { minHeight: 48, maxHeight: 120, borderRadius: 10, borderWidth: 1, borderColor: DS.border, paddingHorizontal: 14, paddingVertical: 12, color: DS.text, fontSize: 14 },
    privacy: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
    privacyText: { flex: 1, color: DS.textMuted, fontSize: 12, lineHeight: 17 },
    sentHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 24 },
    sentHeadCentered: { flexDirection: 'column', paddingTop: 60 },
    sentIcon: { width: 96, height: 96, borderRadius: 48, backgroundColor: HAZARD_BG, alignItems: 'center', justifyContent: 'center' },
    sentIconSmall: { width: 48, height: 48, borderRadius: 24 },
    sentTitle: { color: DS.text, fontSize: 22, fontWeight: '800' },
    sentText: { color: DS.textMid, fontSize: 14, lineHeight: 20, marginTop: 4 },
    muniLead: { color: DS.text, fontSize: 14, lineHeight: 20 },
    muniCard: { backgroundColor: DS.surface, borderWidth: 1, borderColor: DS.border, borderRadius: 12, padding: 14, gap: 10 },
    muniHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    muniIcon: { width: 32, height: 32, borderRadius: 8, backgroundColor: 'rgba(37,211,102,0.14)', alignItems: 'center', justifyContent: 'center' },
    muniTitle: { color: DS.text, fontSize: 15, fontWeight: '800' },
    muniSub: { color: DS.textMuted, fontSize: 12 },
    muniPreview: { flexDirection: 'row', gap: 10, backgroundColor: DS.bg, borderRadius: 10, padding: 10 },
    muniThumb: { width: 64, height: 64, borderRadius: 8 },
    muniMsg: { flex: 1, color: DS.textMid, fontSize: 11.5, lineHeight: 16 },
    waBtn: { minHeight: 46, borderRadius: 10, backgroundColor: 'rgba(37,211,102,0.14)', borderWidth: 1, borderColor: 'rgba(37,211,102,0.5)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
    waText: { color: '#4ADE80', fontSize: 15, fontWeight: '800' },
    smallBtn: { minHeight: 40, borderRadius: 10, borderWidth: 1, borderColor: DS.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
    smallBtnText: { color: DS.text, fontSize: 14, fontWeight: '600' },
    muniFoot: { color: DS.textMuted, fontSize: 11, lineHeight: 15 },
});
