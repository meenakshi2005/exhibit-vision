import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as Linking from 'expo-linking';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getApiUrl, request, SaveBrandCard, SavedBrandNotesUpdate } from './api';

type VisitBrand = {
  key: string;
  stall: string;
  stallCode: string;
  stallId: number | null;
  brandId: number | null;
  brandName: string | null;
  brandCode: string | null;
};

type SavedBrand = {
  brandId: number;
  name: string;
  code: string | null;
  industry: string | null;
  contactName: string | null;
  contactRole: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  companyName: string | null;
  stallName: string | null;
  stallCode: string | null;
  venueName: string | null;
  notes: string;
};

export default function CustomerWalletScreen({
  accessToken,
  visits,
  onCountChange,
}: {
  accessToken: string;
  visits: VisitBrand[];
  onCountChange: (count: number) => void;
}) {
  const [brands, setBrands] = useState<SavedBrand[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [busyBrandId, setBusyBrandId] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [editingBrand, setEditingBrand] = useState<SavedBrand | null>(null);
  const [editNotes, setEditNotes] = useState('');

  const loadBrands = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    setError('');
    try {
      const response = await request<unknown>('/api/v1/customers/me/saved-brands', accessToken);
      const savedBrands = readSavedBrands(response);
      setBrands(savedBrands);
      onCountChange(savedBrands.length);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load saved brands.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [accessToken, onCountChange]);

  useEffect(() => {
    const timer = setTimeout(() => void loadBrands(), 0);
    return () => clearTimeout(timer);
  }, [loadBrands]);

  const saveBrand = async (visit: VisitBrand) => {
    if (visit.brandId === null) return;
    setSavingId(visit.brandId);
    setError('');
    try {
      const stallQuery = visit.stallId === null ? '' : `?stall_id=${visit.stallId}`;
      const body: SaveBrandCard = { saved_source: 'visited_stall' };
      await request<unknown>(
        `/api/v1/customers/me/saved-brands/${visit.brandId}${stallQuery}`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify(body),
        },
      );
      await loadBrands();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this brand.');
    } finally {
      setSavingId(null);
    }
  };

  const saveNotes = async () => {
    if (!editingBrand) return;
    setBusyBrandId(editingBrand.brandId);
    setError('');
    try {
      const body: SavedBrandNotesUpdate = { notes: editNotes.trim() || null };
      await request<unknown>(
        `/api/v1/customers/me/saved-brands/${editingBrand.brandId}/notes`,
        accessToken,
        {
          method: 'PUT',
          body: JSON.stringify(body),
        },
      );
      setEditingBrand(null);
      await loadBrands();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your notes.');
    } finally {
      setBusyBrandId(null);
    }
  };

  const removeBrand = (brand: SavedBrand) => {
    Alert.alert('Remove saved brand?', `${brand.name} will be removed from your digital pocket.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          setBusyBrandId(brand.brandId);
          setError('');
          void request<unknown>(`/api/v1/customers/me/saved-brands/${brand.brandId}`, accessToken, {
            method: 'DELETE',
          }).then(() => loadBrands())
            .catch((removeError: unknown) => {
              setError(removeError instanceof Error ? removeError.message : 'Could not remove this brand.');
            })
            .finally(() => setBusyBrandId(null));
        },
      },
    ]);
  };

  const downloadVCard = async (brand: SavedBrand) => {
    setBusyBrandId(brand.brandId);
    setError('');
    try {
      const response = await fetch(
        `${getApiUrl()}/api/v1/customers/me/saved-brands/${brand.brandId}/vcard`,
        { headers: { Authorization: `Bearer ${accessToken}` } },
      );
      const content = await response.text();
      if (!response.ok) throw new Error(readErrorMessage(content, response.status));
      const vcard = readVCardContent(content);
      if (!/^BEGIN:VCARD/m.test(vcard)) throw new Error('The server returned an invalid contact card.');

      const filename = `${fileSlug(brand.name)}-${brand.brandId}.vcf`;
      if (Platform.OS === 'web') {
        const fileUrl = URL.createObjectURL(new Blob([vcard], { type: 'text/vcard;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = fileUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
      } else {
        const file = new File(Paths.cache, filename);
        file.create({ overwrite: true });
        await file.write(vcard);
        if (!await Sharing.isAvailableAsync()) {
          throw new Error('File sharing is not available on this device.');
        }
        await Sharing.shareAsync(file.uri, {
          dialogTitle: `Share ${brand.name}'s contact`,
          mimeType: 'text/vcard',
          UTI: 'public.vcard',
        });
      }
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Could not download this contact card.');
    } finally {
      setBusyBrandId(null);
    }
  };

  const sharePublicVCard = async (visit: VisitBrand, type: 'brand' | 'stall') => {
    const code = type === 'brand' ? visit.brandCode : visit.stallCode;
    if (!code) return;
    const url = `${getApiUrl()}/api/v1/customers/cards/${type}/${encodeURIComponent(code)}/vcard`;
    try {
      await Share.share({ title: `${type === 'brand' ? visit.brandName ?? visit.stall : visit.stall} contact card`, message: url });
    } catch (shareError) {
      setError(shareError instanceof Error ? shareError.message : 'Could not share this contact card.');
    }
  };

  const shareWhatsApp = async (brand: SavedBrand) => {
    const phone = brand.contactPhone?.replace(/\D/g, '');
    const cardUrl = brand.code
      ? `${getApiUrl()}/api/v1/customers/cards/brand/${encodeURIComponent(brand.code)}/vcard`
      : '';
    const message = `I saved ${brand.name}'s contact card${cardUrl ? `: ${cardUrl}` : ''}`;
    const url = phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
      : cardUrl
        ? `https://wa.me/?text=${encodeURIComponent(message)}`
        : '';
    if (!url) {
      setError('A contact number or public brand card is needed to share on WhatsApp.');
      return;
    }

    try {
      await Linking.openURL(url);
    } catch (shareError) {
      setError(shareError instanceof Error ? shareError.message : 'Could not open WhatsApp.');
    }
  };

  const openContactAction = async (label: string, url: string) => {
    try {
      await Linking.openURL(url);
    } catch (linkError) {
      setError(linkError instanceof Error ? linkError.message : `Could not open ${label}.`);
    }
  };

  return (
    <View style={styles.root}>
      <View style={styles.heading}>
        <View style={styles.headingTitle}>
          {/* <Text style={styles.bookmark}>▯</Text> */}
          <View style={styles.headingCopy}>
            <Text style={styles.title}>Digital Visiting Card Pocket</Text>
            <Text style={styles.subtitle}>Brands and exhibitors collected during your visit. Download vCards directly into your mobile contacts.</Text>
          </View>
        </View>
        <View style={styles.headingActions}>
          <View style={styles.countBadge}>
            {refreshing
              ? <ActivityIndicator size="small" color="#47D7A6" />
              : <Text style={styles.countText}>{brands.length} Brand Card{brands.length === 1 ? '' : 's'} Collected</Text>}
          </View>
          {/* <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh saved cards"
            disabled={refreshing}
            onPress={() => void loadBrands(true)}
            style={[styles.refreshButton, refreshing && styles.disabled]}
          >
            <Text style={styles.refreshText}>↻</Text>
          </Pressable> */}
        </View>
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {loading ? (
        <View style={styles.loading}><ActivityIndicator color="#48D5A5" /><Text style={styles.muted}>Loading saved cards…</Text></View>
      ) : brands.length ? brands.map((brand) => (
        <View key={brand.brandId} style={styles.card}>
          <View style={styles.brandHeader}>
            <View style={styles.brandMark}>
              <Text style={styles.brandInitials}>{getInitials(brand.name)}</Text>
            </View>
            <View style={styles.brandIdentity}>
              <Text numberOfLines={1} style={styles.brandName}>{brand.name}</Text>
              <View style={styles.brandMeta}>
                {brand.industry ? <Text numberOfLines={1} style={styles.industryChip}>{brand.industry}</Text> : null}
                {brand.code ? <Text numberOfLines={1} style={styles.brandCode}>{brand.code}</Text> : null}
              </View>
            </View>
            <View style={styles.savedBadge}><Text style={styles.savedBadgeText}>✓ Saved</Text></View>
          </View>
          {brand.stallName || brand.stallCode || brand.venueName || brand.companyName || brand.contactRole || brand.contactName ? (
            <View style={styles.detailsBox}>
              {brand.stallName || brand.stallCode || brand.venueName ? (
                <Text style={styles.detailText}>
                  <Text style={styles.detailLabel}>Booth: </Text>
                  {[brand.stallCode, brand.stallName ? `(${brand.stallName})` : null, brand.venueName].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
              {brand.companyName || brand.contactRole || brand.contactName ? (
                <Text style={styles.detailText}>
                  <Text style={styles.detailLabel}>Company: </Text>
                  {brand.companyName || brand.name}
                  {brand.contactRole || brand.contactName ? ` (Rep: ${brand.contactRole || brand.contactName})` : ''}
                </Text>
              ) : null}
            </View>
          ) : null}
          <View style={styles.cardActions}>
            <Pressable
              accessibilityRole="button"
              disabled={busyBrandId === brand.brandId}
              onPress={() => void downloadVCard(brand)}
              style={[styles.vcardButton, busyBrandId === brand.brandId && styles.disabled]}
            >
              <Text style={styles.buttonText}>{busyBrandId === brand.brandId ? 'Working…' : '↓  Save to Contacts (.vcf)'}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busyBrandId === brand.brandId}
              onPress={() => void shareWhatsApp(brand)}
              style={[styles.whatsappButton, busyBrandId === brand.brandId && styles.disabled]}
            >
              <Text style={styles.buttonText}>▢  WhatsApp</Text>
            </Pressable>
          </View>
          <View style={styles.contactActions}>
            {brand.contactPhone ? (
              <Pressable accessibilityRole="button" onPress={() => void openContactAction('phone', `tel:${brand.contactPhone}`)} style={styles.contactAction}>
                <Text style={styles.contactActionText}>☎  Call</Text>
              </Pressable>
            ) : null}
            {brand.contactEmail ? (
              <Pressable accessibilityRole="button" onPress={() => void openContactAction('email', `mailto:${brand.contactEmail}`)} style={styles.contactAction}>
                <Text style={styles.contactActionText}>✉  Email</Text>
              </Pressable>
            ) : null}
            {brand.website ? (
              <Pressable accessibilityRole="button" onPress={() => void openContactAction('website', normalizeWebsite(brand.website))} style={styles.contactAction}>
                <Text style={styles.contactActionText}>◎  Website</Text>
              </Pressable>
            ) : null}
            <View style={styles.contactSpacer} />
            <Pressable
              accessibilityRole="button"
              disabled={busyBrandId === brand.brandId}
              onPress={() => { setEditingBrand(brand); setEditNotes(brand.notes); }}
              style={styles.noteAction}
            >
              <Text style={styles.noteActionText}>{brand.notes ? 'Edit Note' : '+ Note'}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Remove ${brand.name} from saved cards`}
              disabled={busyBrandId === brand.brandId}
              onPress={() => removeBrand(brand)}
              style={styles.deleteAction}
            >
              <Text style={styles.deleteActionText}>⌫</Text>
            </Pressable>
          </View>
          {brand.notes ? <Text style={styles.notes}>{brand.notes}</Text> : null}
        </View>
      )) : (
        <Text style={styles.empty}>{error ? 'Saved cards are unavailable.' : 'Save a brand from your visits to keep its card here.'}</Text>
      )}
      {visits.some((visit) => visit.brandId !== null || visit.brandCode || visit.stallCode) ? (
        <View style={styles.suggestions}>
          <Text style={styles.sectionTitle}>Cards from your visits</Text>
          {visits.map((visit) => {
            const brandId = visit.brandId;
            if (brandId === null && !visit.brandCode && !visit.stallCode) return null;
            const alreadySaved = brandId !== null && brands.some((brand) => brand.brandId === brandId);
            return (
              <View key={visit.key} style={styles.suggestionRow}>
                <View style={styles.brandCopy}>
                  <Text numberOfLines={1} style={styles.brandName}>{visit.brandName ?? visit.stall}</Text>
                  <Text style={styles.muted}>{visit.stallCode || visit.stall}</Text>
                </View>
                {brandId !== null ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={alreadySaved || savingId === brandId}
                    onPress={() => void saveBrand(visit)}
                    style={[styles.smallButton, (alreadySaved || savingId === brandId) && styles.disabled]}
                  >
                    <Text style={styles.smallButtonText}>
                      {alreadySaved ? 'Saved' : savingId === brandId ? 'Saving…' : 'Save'}
                    </Text>
                  </Pressable>
                ) : null}
                {visit.brandCode ? (
                  <Pressable accessibilityRole="button" onPress={() => void sharePublicVCard(visit, 'brand')} style={styles.smallButton}>
                    <Text style={styles.smallButtonText}>Brand vCard</Text>
                  </Pressable>
                ) : null}
                {visit.stallCode ? (
                  <Pressable accessibilityRole="button" onPress={() => void sharePublicVCard(visit, 'stall')} style={styles.smallButton}>
                    <Text style={styles.smallButtonText}>Stall vCard</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          })}
        </View>
      ) : null}
      <Modal
        animationType="slide"
        onRequestClose={() => setEditingBrand(null)}
        transparent
        visible={editingBrand !== null}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Notes for {editingBrand?.name}</Text>
            <TextInput
              accessibilityLabel="Personal notes"
              editable={busyBrandId === null}
              multiline
              onChangeText={setEditNotes}
              placeholder="Add a reminder or meeting note"
              style={styles.notesInput}
              value={editNotes}
            />
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.actions}>
              <Pressable
                disabled={busyBrandId !== null}
                onPress={() => setEditingBrand(null)}
                style={styles.secondaryButton}
              >
                <Text style={styles.secondaryButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={busyBrandId !== null}
                onPress={() => void saveNotes()}
                style={[styles.primaryButton, busyBrandId !== null && styles.disabled]}
              >
                <Text style={styles.primaryButtonText}>{busyBrandId !== null ? 'Saving…' : 'Save notes'}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function readSavedBrands(value: unknown, depth = 0): SavedBrand[] {
  if (Array.isArray(value)) {
    return value.map(normalizeSavedBrand).filter((brand): brand is SavedBrand => brand !== null);
  }
  if (!isRecord(value) || depth >= 4) {
    throw new Error('The server returned saved brands in an unexpected format.');
  }

  for (const key of ['saved_brands', 'saved_cards', 'items', 'results', 'brands', 'data']) {
    if (key in value) return readSavedBrands(value[key], depth + 1);
  }
  throw new Error('The server returned saved brands in an unexpected format.');
}

function normalizeSavedBrand(value: unknown): SavedBrand | null {
  if (!isRecord(value)) return null;
  const brand = nestedRecord(value, ['brand', 'brand_profile', 'brand_details']);
  const stall = nestedRecord(value, ['stall', 'shop']);
  const brandId = getNumber(value, ['brand_id']) ?? getNumber(brand, ['id', 'brand_id']);
  if (brandId === null) return null;
  return {
    brandId,
    name: getString(value, ['brand_name', 'name', 'company_name']) ?? getString(brand, ['name', 'brand_name', 'company_name']) ?? 'Saved brand',
    code: getString(value, ['brand_code', 'code']) ?? getString(brand, ['brand_code', 'code']),
    industry: getString(value, ['industry']) ?? getString(brand, ['industry']),
    contactName: getString(value, ['contact_person', 'representative_name', 'contact_name']) ?? getString(brand, ['contact_person', 'representative_name', 'contact_name']),
    contactRole: getString(value, ['contact_designation', 'representative_title', 'designation', 'position']) ?? getString(brand, ['contact_designation', 'representative_title', 'designation', 'position']),
    contactEmail: getString(value, ['contact_email', 'email']) ?? getString(brand, ['contact_email', 'email']),
    contactPhone: getString(value, ['contact_phone', 'phone']) ?? getString(brand, ['contact_phone', 'phone']),
    website: getString(value, ['website']) ?? getString(brand, ['website']),
    companyName: getString(value, ['company_name', 'organizer_name']) ?? getString(brand, ['company_name', 'organizer_name']),
    stallName: getString(value, ['stall_name', 'shop_name']) ?? getString(stall, ['name', 'stall_name', 'shop_name']),
    stallCode: getString(value, ['stall_code', 'shop_code']) ?? getString(stall, ['stall_code', 'shop_code']),
    venueName: getString(value, ['venue_name', 'hall_name', 'location']) ?? getString(stall, ['venue_name', 'hall_name', 'location']),
    notes: getString(value, ['notes']) ?? '',
  };
}

function nestedRecord(value: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  for (const key of keys) {
    if (isRecord(value[key])) return value[key];
  }
  return {};
}

function getString(value: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === 'string') return candidate;
  }
  return null;
}

function getNumber(value: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === 'number' && Number.isInteger(candidate)) return candidate;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fileSlug(value: string): string {
  return value.trim().replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'brand-contact';
}

function getInitials(value: string): string {
  return value.trim().split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join('').toUpperCase() || 'B';
}

function normalizeWebsite(value: string | null): string {
  if (!value) return '';
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

function readErrorMessage(body: string, status: number): string {
  try {
    const payload: unknown = JSON.parse(body);
    if (isRecord(payload) && typeof payload.detail === 'string') return payload.detail;
    if (isRecord(payload) && Array.isArray(payload.detail)) {
      return payload.detail.map((entry) => (
        isRecord(entry) && typeof entry.msg === 'string' ? entry.msg : 'Invalid request'
      )).join('\n');
    }
  } catch {
    if (body) return body;
  }
  return `Request failed (${status})`;
}

function readVCardContent(body: string): string {
  try {
    const payload: unknown = JSON.parse(body);
    if (typeof payload === 'string') return payload;
    if (isRecord(payload) && typeof payload.vcard === 'string') return payload.vcard;
  } catch {
    return body;
  }
  return body;
}

const styles = StyleSheet.create({
  root: { marginTop: 13, gap: 12, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 18, padding: 16 },
  heading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  headingTitle: { flex: 1, flexDirection: 'row', gap: 10, minWidth: 180 },
  bookmark: { color: '#5744E8', fontSize: 21, lineHeight: 24, fontWeight: '700' },
  headingCopy: { flex: 1 },
  headingActions: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  title: { color: '#15221E', fontSize: 16, fontWeight: '800' },
  subtitle: { color: '#718078', fontSize: 10, lineHeight: 15, marginTop: 3 },
  countBadge: { minHeight: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#CDE8D9', backgroundColor: '#E8F4EE', borderRadius: 15, paddingHorizontal: 11 },
  countText: { color: '#176B52', fontSize: 10, fontWeight: '700' },
  refreshButton: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#F5F7F4' },
  refreshText: { color: '#718078', fontSize: 17, fontWeight: '700' },
  error: { color: '#9F423A', backgroundColor: '#FFF2EF', borderRadius: 8, padding: 9, fontSize: 11 },
  sectionTitle: { color: '#176B52', fontSize: 11, fontWeight: '800', letterSpacing: 0.5, marginTop: 2 },
  suggestions: { gap: 7, borderTopWidth: 1, borderTopColor: '#E6EBE7', paddingTop: 12 },
  suggestionRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7, backgroundColor: '#F8FAF9', borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 10, padding: 9 },
  brandCopy: { flex: 1, minWidth: 90 },
  brandName: { color: '#15221E', fontSize: 13, fontWeight: '700' },
  muted: { color: '#718078', fontSize: 10, marginTop: 3 },
  smallButton: { minHeight: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#F0EDFF', paddingHorizontal: 9 },
  smallButtonText: { color: '#5744E8', fontSize: 9, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  loading: { alignItems: 'center', padding: 16, gap: 7 },
  empty: { color: '#718078', fontSize: 11, lineHeight: 17, padding: 13, textAlign: 'center', backgroundColor: '#F8FAF9', borderRadius: 10 },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DCD7F7', borderRadius: 15, padding: 14, gap: 10 },
  brandHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brandMark: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: '#E6EBE7', backgroundColor: '#F5F7F4' },
  brandInitials: { color: '#5744E8', fontSize: 16, fontWeight: '800' },
  brandIdentity: { flex: 1, minWidth: 90, gap: 4 },
  brandMeta: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  industryChip: { maxWidth: 150, color: '#52635A', fontSize: 9, backgroundColor: '#F0F3F1', borderWidth: 1, borderColor: '#E0E7E2', borderRadius: 12, paddingHorizontal: 9, paddingVertical: 3 },
  brandCode: { color: '#718078', fontSize: 10 },
  savedBadge: { borderWidth: 1, borderColor: '#DCD4FF', backgroundColor: '#F2EFFF', borderRadius: 14, paddingHorizontal: 9, paddingVertical: 4 },
  savedBadgeText: { color: '#5744E8', fontSize: 9, fontWeight: '700' },
  detailsBox: { gap: 5, borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 11, backgroundColor: '#F8FAF9', paddingHorizontal: 11, paddingVertical: 9 },
  detailText: { color: '#15221E', fontSize: 10, lineHeight: 15 },
  detailLabel: { color: '#718078' },
  cardActions: { flexDirection: 'row', gap: 8, borderTopWidth: 1, borderTopColor: '#E6EBE7', paddingTop: 11 },
  vcardButton: { flex: 1, minWidth: 150, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#5744E8', paddingHorizontal: 10 },
  whatsappButton: { flex: 1, minWidth: 120, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#079D73', paddingHorizontal: 10 },
  buttonText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700', textAlign: 'center' },
  contactActions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, minHeight: 22 },
  contactAction: { paddingVertical: 2 },
  contactActionText: { color: '#52635A', fontSize: 10 },
  contactSpacer: { flex: 1 },
  noteAction: { paddingHorizontal: 5, paddingVertical: 3 },
  noteActionText: { color: '#52635A', fontSize: 10 },
  deleteAction: { width: 25, height: 25, alignItems: 'center', justifyContent: 'center' },
  deleteActionText: { color: '#9F423A', fontSize: 17 },
  notes: { color: '#52635A', fontSize: 10, lineHeight: 15, borderTopWidth: 1, borderTopColor: '#E6EBE7', paddingTop: 8 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  primaryButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#5744E8', paddingHorizontal: 13 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  secondaryButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#E8F4EE', paddingHorizontal: 13 },
  secondaryButtonText: { color: '#176B52', fontSize: 10, fontWeight: '700' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(21,34,30,0.45)' },
  modalCard: { backgroundColor: '#FFFFFF', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 28 },
  modalTitle: { color: '#15221E', fontSize: 17, fontWeight: '700' },
  notesInput: { minHeight: 110, textAlignVertical: 'top', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE5DF', borderRadius: 10, padding: 12, color: '#15221E', marginTop: 12, fontSize: 13 },
});
