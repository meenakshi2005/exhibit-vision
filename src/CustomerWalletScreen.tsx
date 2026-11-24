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
  contactEmail: string | null;
  contactPhone: string | null;
  website: string | null;
  stallName: string | null;
  stallCode: string | null;
  notes: string;
};

export default function CustomerWalletScreen({
  accessToken,
  visits,
}: {
  accessToken: string;
  visits: VisitBrand[];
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
      setBrands(readSavedBrands(response));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load saved brands.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [accessToken]);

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

  return (
    <View style={styles.root}>
      <View style={styles.heading}>
        <View>
          <Text style={styles.title}>Digital pocket</Text>
          <Text style={styles.subtitle}>Saved brand cards and contact details</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={refreshing}
          onPress={() => void loadBrands(true)}
          style={[styles.refreshButton, refreshing && styles.disabled]}
        >
          {refreshing
            ? <ActivityIndicator size="small" color="#176B52" />
            : <Text style={styles.refreshText}>Refresh</Text>}
        </Pressable>
      </View>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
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
      <Text style={styles.sectionTitle}>Saved cards</Text>
      {loading ? (
        <View style={styles.loading}><ActivityIndicator color="#176B52" /><Text style={styles.muted}>Loading saved cards…</Text></View>
      ) : brands.length ? brands.map((brand) => (
        <View key={brand.brandId} style={styles.card}>
          <Text style={styles.brandName}>{brand.name}</Text>
          {brand.code || brand.industry ? (
            <Text style={styles.muted}>{[brand.code, brand.industry].filter(Boolean).join(' · ')}</Text>
          ) : null}
          {brand.stallName || brand.stallCode ? (
            <Text style={styles.muted}>Stall: {[brand.stallName, brand.stallCode].filter(Boolean).join(' · ')}</Text>
          ) : null}
          {brand.contactName ? <Text style={styles.muted}>Contact: {brand.contactName}</Text> : null}
          {brand.contactEmail ? <Text style={styles.muted}>{brand.contactEmail}</Text> : null}
          {brand.contactPhone ? <Text style={styles.muted}>{brand.contactPhone}</Text> : null}
          {brand.website ? <Text style={styles.muted}>{brand.website}</Text> : null}
          <Text style={styles.notes}>{brand.notes || 'No personal notes yet.'}</Text>
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              disabled={busyBrandId === brand.brandId}
              onPress={() => void downloadVCard(brand)}
              style={[styles.primaryButton, busyBrandId === brand.brandId && styles.disabled]}
            >
              <Text style={styles.primaryButtonText}>{busyBrandId === brand.brandId ? 'Working…' : 'Download vCard'}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busyBrandId === brand.brandId}
              onPress={() => { setEditingBrand(brand); setEditNotes(brand.notes); }}
              style={styles.secondaryButton}
            >
              <Text style={styles.secondaryButtonText}>Edit notes</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busyBrandId === brand.brandId}
              onPress={() => removeBrand(brand)}
              style={styles.removeButton}
            >
              <Text style={styles.removeButtonText}>Remove</Text>
            </Pressable>
          </View>
        </View>
      )) : (
        <Text style={styles.empty}>{error ? 'Saved cards are unavailable.' : 'Save a brand from your visits to keep its card here.'}</Text>
      )}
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
    code: getString(value, ['brand_code']) ?? getString(brand, ['brand_code']),
    industry: getString(value, ['industry']) ?? getString(brand, ['industry']),
    contactName: getString(value, ['contact_person', 'representative_name', 'contact_name']) ?? getString(brand, ['contact_person', 'representative_name', 'contact_name']),
    contactEmail: getString(value, ['contact_email', 'email']) ?? getString(brand, ['contact_email', 'email']),
    contactPhone: getString(value, ['contact_phone', 'phone']) ?? getString(brand, ['contact_phone', 'phone']),
    website: getString(value, ['website']) ?? getString(brand, ['website']),
    stallName: getString(value, ['stall_name', 'shop_name']) ?? getString(stall, ['name', 'stall_name', 'shop_name']),
    stallCode: getString(value, ['stall_code', 'shop_code']) ?? getString(stall, ['stall_code', 'shop_code']),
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
  root: { marginTop: 13, gap: 8 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  title: { color: '#15221E', fontSize: 16, fontWeight: '800' },
  subtitle: { color: '#718078', fontSize: 10, marginTop: 3 },
  sectionTitle: { color: '#176B52', fontSize: 10, fontWeight: '800', letterSpacing: 0.6, marginTop: 7 },
  refreshButton: { minWidth: 68, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#E8F4EE', paddingHorizontal: 10 },
  refreshText: { color: '#176B52', fontSize: 10, fontWeight: '700' },
  error: { color: '#9F423A', backgroundColor: '#FFF2EF', borderRadius: 8, padding: 8, fontSize: 10 },
  suggestions: { gap: 6 },
  suggestionRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, backgroundColor: '#FBFCFB', borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 10, padding: 9 },
  brandCopy: { flex: 1, minWidth: 90 },
  brandName: { color: '#15221E', fontSize: 12, fontWeight: '700' },
  muted: { color: '#718078', fontSize: 9, marginTop: 3 },
  smallButton: { minHeight: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#E8F4EE', paddingHorizontal: 9 },
  smallButtonText: { color: '#176B52', fontSize: 9, fontWeight: '700' },
  disabled: { opacity: 0.5 },
  loading: { alignItems: 'center', padding: 16, gap: 7 },
  empty: { color: '#718078', fontSize: 10, lineHeight: 16, padding: 12, textAlign: 'center', backgroundColor: '#FBFCFB', borderRadius: 10 },
  card: { backgroundColor: '#FBFCFB', borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 11, padding: 11, gap: 3 },
  notes: { color: '#52635A', fontSize: 10, lineHeight: 15, marginTop: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 6 },
  primaryButton: { minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#176B52', paddingHorizontal: 10 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 9, fontWeight: '700' },
  secondaryButton: { minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#E8F4EE', paddingHorizontal: 10 },
  secondaryButtonText: { color: '#176B52', fontSize: 9, fontWeight: '700' },
  removeButton: { minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: '#FFF2EF', paddingHorizontal: 10 },
  removeButtonText: { color: '#9F423A', fontSize: 9, fontWeight: '700' },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.42)' },
  modalCard: { backgroundColor: '#F5F7F4', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 20, paddingBottom: 28 },
  modalTitle: { color: '#15221E', fontSize: 17, fontWeight: '700' },
  notesInput: { minHeight: 110, textAlignVertical: 'top', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE5DF', borderRadius: 10, padding: 12, color: '#15221E', marginTop: 12, fontSize: 13 },
});
