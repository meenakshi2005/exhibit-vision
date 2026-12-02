import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { getApiUrl, request, Session } from './api';

export type SavedCustomer = {
  id: string;
  visitorId: string | null;
  fullName: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  attendeeType: string | null;
  source: string;
  brandId: number | null;
  brandName: string | null;
  brandCode: string | null;
  stallId: number | null;
  stallName: string | null;
  stallCode: string | null;
  dwell: string | null;
  notes: string | null;
  savedAt: string | null;
};

type SourceFilter = 'all' | 'ai' | 'digital';
type ViewMode = 'cards' | 'list';

export default function SavedCustomerCardsScreen({ session }: { session: Session }) {
  const [customers, setCustomers] = useState<SavedCustomer[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [viewMode, setViewMode] = useState<ViewMode>('cards');

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      let path: string;
      if (session.role === 'superadmin' || session.role === 'brand_owner') {
        path = session.brand_id !== null && session.brand_id !== undefined && session.role === 'brand_owner'
          ? `/api/v1/master/saved-brand-customers?brand_id=${session.brand_id}`
          : '/api/v1/master/saved-brand-customers';
      } else if (session.brand_id !== null && session.brand_id !== undefined) {
        path = `/api/v1/master/brands/${session.brand_id}/saved-customers`;
      } else if (session.shop_id !== null && session.shop_id !== undefined) {
        path = `/api/v1/master/saved-brand-customers?stall_id=${session.shop_id}`;
      } else {
        path = '/api/v1/master/saved-brand-customers';
      }

      const response = await request<unknown>(path, session.access_token);
      setCustomers(readSavedCustomers(response));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load saved customer cards.');
    } finally {
      setLoading(false);
    }
  }, [session.access_token, session.brand_id, session.role, session.shop_id]);

  useEffect(() => {
    const timer = setTimeout(() => void loadCustomers(), 0);
    return () => clearTimeout(timer);
  }, [loadCustomers]);

  const visibleCustomers = useMemo(() => {
    const query = search.trim().toLowerCase();
    return customers.filter((customer) => {
      const matchesSource = sourceFilter === 'all'
        || (sourceFilter === 'ai' ? isCameraCheckIn(customer.source) : !isCameraCheckIn(customer.source));
      const searchable = [
        customer.fullName,
        customer.visitorId,
        customer.email,
        customer.phone,
        customer.company,
        customer.brandName,
        customer.stallName,
        customer.stallCode,
      ].filter((value): value is string => value !== null).join(' ').toLowerCase();
      return matchesSource && (!query || searchable.includes(query));
    });
  }, [customers, search, sourceFilter]);

  const uniqueAttendees = new Set(customers.map((customer) => (
    customer.visitorId ?? customer.email?.toLowerCase() ?? customer.id
  ))).size;
  const cameraCheckIns = customers.filter((customer) => isCameraCheckIn(customer.source)).length;
  const digitalCards = customers.length - cameraCheckIns;
  const brandName = customers.find((customer) => customer.brandName)?.brandName
    ?? (session.brand_id ? `Brand #${session.brand_id}` : 'All brands');
  const brandCode = customers.find((customer) => customer.brandCode)?.brandCode;

  const exportCsv = async () => {
    setExporting(true);
    setError('');
    try {
      const params = new URLSearchParams({ export_csv: 'true' });
      if (session.brand_id !== null && session.brand_id !== undefined) {
        params.set('brand_id', String(session.brand_id));
      } else if (session.shop_id !== null && session.shop_id !== undefined) {
        params.set('stall_id', String(session.shop_id));
      }
      const response = await fetch(
        `${getApiUrl()}/api/v1/master/saved-brand-customers?${params.toString()}`,
        { headers: { Authorization: `Bearer ${session.access_token}` } },
      );
      const content = await response.text();
      if (!response.ok) throw new Error(readErrorMessage(content, response.status));

      const fileUrl = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = fileUrl;
      link.download = 'saved-customer-leads.csv';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(fileUrl), 1000);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Could not export saved customer leads.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <View style={styles.breadcrumb}>
            <Text style={styles.breadcrumbLabel}>STALL BRAND VISITOR DIRECTORY</Text>
            <Text style={styles.breadcrumbDivider}>·</Text>
            <Text numberOfLines={1} style={styles.breadcrumbBrand}>
              {brandName}{brandCode ? ` (${brandCode})` : ''}
            </Text>
          </View>
          <Text style={styles.title}>Customers Who Saved {brandName}</Text>
          <Text style={styles.subtitle}>Verified attendees who saved your brand card or checked in at a booth.</Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Refresh saved customer cards"
            disabled={loading}
            onPress={() => void loadCustomers()}
            style={[styles.refreshButton, loading && styles.disabled]}
          >
            <Text style={styles.refreshText}>↻</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Export saved customer leads as CSV"
            disabled={exporting || loading}
            onPress={() => void exportCsv()}
            style={[styles.exportButton, (exporting || loading) && styles.disabled]}
          >
            <Text style={styles.exportText}>{exporting ? 'Exporting…' : '↓  Export CSV Leads'}</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.metrics}>
        <MetricCard label="TOTAL SAVED LEADS" value={customers.length} note="Visiting cards collected" tone="blue" />
        <MetricCard label="UNIQUE ATTENDEES" value={uniqueAttendees} note="Distinct visitor profiles" tone="green" />
        <MetricCard label="AI CAMERA CHECK-INS" value={cameraCheckIns} note="Auto-saved upon booth visit" tone="cyan" />
        <MetricCard label="DIGITAL CARDS & QR" value={digitalCards} note="Manual bookmarks and scans" tone="amber" />
      </View>

      <View style={styles.privacyBanner}>
        <Text style={styles.privacyIcon}>◇</Text>
        <View style={styles.privacyCopy}>
          <Text style={styles.privacyTitle}>Biometric Face Data Protection</Text>
          <Text style={styles.privacyText}>
            Facial embeddings and raw camera images are excluded. This list contains verified contact details and visit information only.
          </Text>
        </View>
        <Text style={styles.privacyBadge}>PRIVACY SAFE</Text>
      </View>

      <View style={styles.toolbar}>
        <View style={styles.methodField}>
          <Text style={styles.methodLabel}>METHOD:</Text>
          <select
            aria-label="Filter customer cards by method"
            onChange={(event) => setSourceFilter(event.currentTarget.value as SourceFilter)}
            style={selectStyle}
            value={sourceFilter}
          >
            <option value="all">All Methods</option>
            <option value="ai">AI Check-in</option>
            <option value="digital">Digital Card & QR</option>
          </select>
        </View>
        <View style={styles.searchBox}>
          <Text style={styles.searchIcon}>⌕</Text>
          <TextInput
            accessibilityLabel="Search saved customers"
            onChangeText={setSearch}
            placeholder="Search attendee, email, company, notes..."
            placeholderTextColor="#718096"
            style={styles.searchInput}
            value={search}
          />
        </View>
        <View style={styles.viewToggle}>
          <ToggleButton label="▦ Cards" selected={viewMode === 'cards'} onPress={() => setViewMode('cards')} />
          <ToggleButton label="☷ List" selected={viewMode === 'list'} onPress={() => setViewMode('list')} />
        </View>
      </View>

      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {loading ? (
        <View style={styles.loading}>
          <ActivityIndicator color="#34D399" />
          <Text style={styles.emptyText}>Loading saved customer cards…</Text>
        </View>
      ) : visibleCustomers.length ? (
        <View style={styles.cardGrid}>
          {visibleCustomers.map((customer) => (
            <CustomerCard key={customer.id} customer={customer} list={viewMode === 'list'} />
          ))}
        </View>
      ) : (
        <View style={styles.empty}>
          <Text style={styles.emptyTitle}>{customers.length ? 'No matching customers' : 'No saved customer cards yet'}</Text>
          <Text style={styles.emptyText}>
            {customers.length
              ? 'Try another search or method filter.'
              : 'Saved brand cards and booth check-ins will appear here.'}
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

function MetricCard({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: number;
  note: string;
  tone: 'blue' | 'green' | 'cyan' | 'amber';
}) {
  return (
    <View style={[styles.metricCard, styles[`metricCard_${tone}`]]}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, styles[`metricValue_${tone}`]]}>{value}</Text>
      <Text style={styles.metricNote}>{note}</Text>
    </View>
  );
}

function ToggleButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.toggleButton, selected && styles.toggleButtonSelected]}
    >
      <Text style={[styles.toggleText, selected && styles.toggleTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function CustomerCard({ customer, list }: { customer: SavedCustomer; list: boolean }) {
  const initials = customer.fullName.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase();
  const aiCheckIn = isCameraCheckIn(customer.source);
  return (
    <View style={[styles.customerCard, list && styles.customerCardList]}>
      <View style={styles.customerHeader}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{initials || 'V'}</Text></View>
        <View style={styles.identity}>
          <Text numberOfLines={1} style={styles.customerName}>{customer.fullName}</Text>
          <Text style={styles.visitorId}>Visitor ID #{customer.visitorId ?? customer.id}</Text>
        </View>
        <Text style={[styles.sourceBadge, aiCheckIn ? styles.aiBadge : styles.digitalBadge]}>
          {aiCheckIn ? 'AI Check-in' : sourceLabel(customer.source)}
        </Text>
      </View>

      <View style={styles.contactBox}>
        <ContactLine icon="✉" value={customer.email ?? 'Email not shared'} />
        <ContactLine icon="♧" value={customer.phone ?? 'Phone not shared'} />
        <ContactLine icon="▤" value={customer.company ?? customer.attendeeType ?? 'Independent Attendee'} />
      </View>

      <View style={styles.customerMeta}>
        <MetaCell label="BRAND SAVED" value={customer.brandName ?? '—'} detail={customer.brandCode} />
        <MetaCell
          label="BOOTH & DWELL"
          value={customer.stallCode ?? customer.stallName ?? '—'}
          detail={customer.dwell ? `${customer.dwell} dwell` : customer.stallName}
        />
      </View>

      <View style={styles.cardFooter}>
        <Text style={styles.savedAt}>{formatDate(customer.savedAt)}</Text>
        <Text style={styles.cardSource}>{sourceLabel(customer.source)}</Text>
      </View>
    </View>
  );
}

function ContactLine({ icon, value }: { icon: string; value: string }) {
  return (
    <View style={styles.contactLine}>
      <Text style={styles.contactIcon}>{icon}</Text>
      <Text numberOfLines={1} style={styles.contactText}>{value}</Text>
    </View>
  );
}

function MetaCell({ label, value, detail }: { label: string; value: string; detail: string | null }) {
  return (
    <View style={styles.metaCell}>
      <Text style={styles.metaLabel}>{label}</Text>
      <Text numberOfLines={1} style={styles.metaValue}>{value}</Text>
      {detail ? <Text numberOfLines={1} style={styles.metaDetail}>{detail}</Text> : null}
    </View>
  );
}

export function readSavedCustomers(value: unknown, depth = 0): SavedCustomer[] {
  if (Array.isArray(value)) {
    return value.map(normalizeSavedCustomer).filter((customer): customer is SavedCustomer => customer !== null);
  }
  if (!isRecord(value) || depth >= 4) {
    throw new Error('The saved customer response had an unexpected format.');
  }
  const wrapperKeys = [
    'saved_brand_customers',
    'saved_customers',
    'brand_customers',
    'customers',
    'leads',
    'saved_cards',
    'cards',
    'items',
    'results',
    'records',
    'entries',
    'rows',
    'list',
    'visits',
    'data',
  ];
  for (const key of wrapperKeys) {
    if (key in value && value[key] !== undefined && value[key] !== null) {
      return readSavedCustomers(value[key], depth + 1);
    }
  }
  const firstArray = Object.values(value).find(Array.isArray);
  if (Array.isArray(firstArray)) {
    return readSavedCustomers(firstArray, depth + 1);
  }
  const customer = normalizeSavedCustomer(value);
  if (customer) return [customer];
  const count = getNum(value, ['total', 'count', 'total_count', 'total_saved']);
  if (Object.keys(value).length === 0 || count === 0) return [];
  throw new Error('The saved customer response did not contain a customer list.');
}

function normalizeSavedCustomer(value: unknown): SavedCustomer | null {
  if (!isRecord(value)) return null;
  const attendee = nestedRecord(value, ['customer', 'visitor', 'attendee', 'user', 'lead']);
  const brand = nestedRecord(value, ['brand', 'brand_profile', 'brand_details']);
  const stall = nestedRecord(value, ['stall', 'shop', 'booth']);

  const hasCustomerSignal =
    Object.keys(attendee).length > 0
    || [
      'full_name', 'customer_name', 'visitor_name', 'attendee_name', 'user_name', 'name',
      'email', 'contact_email', 'customer_email', 'visitor_email', 'user_email',
      'phone', 'contact_phone', 'phone_number', 'mobile', 'mobile_number', 'customer_phone', 'visitor_phone',
      'visitor_id', 'customer_id', 'user_id', 'attendee_id', 'saved_customer_id', 'lead_id',
      'saved_at', 'saved_source',
    ].some((key) => value[key] !== undefined && value[key] !== null && value[key] !== '');
  if (!hasCustomerSignal) return null;

  const visitorId = getText(value, ['visitor_id', 'customer_id', 'user_id', 'attendee_id'])
    ?? getText(attendee, ['visitor_id', 'customer_id', 'user_id', 'id']);
  const email = getText(value, ['email', 'contact_email', 'customer_email', 'visitor_email', 'user_email'])
    ?? getText(attendee, ['email', 'contact_email', 'customer_email', 'visitor_email']);
  const phone = getText(value, ['phone', 'contact_phone', 'phone_number', 'mobile', 'mobile_number', 'customer_phone', 'visitor_phone'])
    ?? getText(attendee, ['phone', 'contact_phone', 'phone_number', 'mobile', 'mobile_number']);
  const fullName = getText(value, ['full_name', 'customer_name', 'visitor_name', 'attendee_name', 'user_name', 'name'])
    ?? getText(attendee, ['full_name', 'name', 'customer_name', 'visitor_name'])
    ?? (email ? email.split('@')[0] : null)
    ?? 'Attendee';
  const source = getText(value, ['saved_source', 'source', 'method', 'checkin_source', 'source_type', 'origin']) ?? '';
  const brandId = getNum(value, ['brand_id']) ?? getNum(brand, ['id', 'brand_id']);
  const brandName = getText(value, ['brand_name'])
    ?? (typeof value.brand === 'string' && value.brand.trim() ? value.brand.trim() : null)
    ?? getText(brand, ['name', 'brand_name', 'company_name'])
    ?? getText(stall, ['current_brand_name', 'brand_name']);
  const brandCode = getText(value, ['brand_code'])
    ?? getText(brand, ['brand_code', 'code']);
  const stallId = getNum(value, ['stall_id', 'shop_id']) ?? getNum(stall, ['id', 'stall_id', 'shop_id']);
  const stallCode = getText(value, ['stall_code', 'shop_code', 'booth_code'])
    ?? getText(stall, ['stall_code', 'shop_code', 'booth_code']);
  const stallName = getText(value, ['stall_name', 'shop_name', 'booth_name'])
    ?? getText(stall, ['name', 'stall_name', 'shop_name', 'booth_name']);
  const id = getText(value, ['id', 'saved_customer_id', 'lead_id'])
    ?? visitorId
    ?? email?.toLowerCase()
    ?? `${fullName}-${stallCode ?? brandCode ?? 'lead'}`;
  return {
    id,
    visitorId,
    fullName,
    email,
    phone,
    company: getText(value, ['company_name', 'company', 'organization', 'employer', 'customer_company'])
      ?? getText(attendee, ['company_name', 'company', 'organization', 'employer']),
    attendeeType: getText(value, ['designation', 'job_title', 'title', 'attendee_type', 'visitor_type', 'role'])
      ?? getText(attendee, ['designation', 'job_title', 'title', 'attendee_type', 'visitor_type', 'role']),
    source,
    brandId,
    brandName,
    brandCode,
    stallId,
    stallName,
    stallCode,
    dwell: getText(value, ['dwell_time', 'dwell_duration', 'dwell_minutes', 'duration_minutes', 'dwell']),
    notes: getText(value, ['notes', 'note', 'remarks', 'comment']),
    savedAt: getText(value, ['saved_at', 'created_at', 'updated_at', 'timestamp', 'checkin_at', 'check_in_at', 'visited_at', 'visit_time']),
  };
}

function getNum(value: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return candidate;
    if (typeof candidate === 'string' && candidate.trim() && Number.isFinite(Number(candidate))) {
      return Number(candidate);
    }
  }
  return null;
}

function nestedRecord(value: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  for (const key of keys) {
    if (isRecord(value[key])) return value[key];
  }
  return {};
}

function getText(value: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
    if (typeof candidate === 'number' && Number.isFinite(candidate)) return String(candidate);
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCameraCheckIn(source: string): boolean {
  return /(ai|camera|edge|check[\s_-]?in|booth[\s_-]?visit)/i.test(source)
    && !/manual/i.test(source);
}

function sourceLabel(source: string): string {
  if (isCameraCheckIn(source)) return 'AI Check-in';
  if (/qr/i.test(source)) return 'QR';
  return 'Digital Card';
}

function formatDate(value: string | null): string {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function readErrorMessage(body: string, status: number): string {
  try {
    const payload: unknown = JSON.parse(body);
    if (isRecord(payload) && typeof payload.detail === 'string') return payload.detail;
  } catch {
    if (body.trim()) return body;
  }
  return `Request failed (${status}).`;
}

const selectStyle = {
  height: 36,
  minWidth: 150,
  border: '1px solid #334155',
  borderRadius: 9,
  backgroundColor: '#0B1220',
  color: '#CBD5E1',
  padding: '0 10px',
  fontSize: 11,
};

const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 1600, alignSelf: 'center', paddingHorizontal: 28, paddingTop: 22, paddingBottom: 32, gap: 18, backgroundColor: '#080D19' },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 18, minHeight: 105, borderWidth: 1, borderColor: '#1E293B', borderRadius: 18, backgroundColor: '#0B1220', padding: 20 },
  headerCopy: { flex: 1, minWidth: 260, gap: 7 },
  breadcrumb: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  breadcrumbLabel: { color: '#A5B4FC', fontSize: 9, fontWeight: '800', letterSpacing: 0.6, backgroundColor: '#171A3C', borderRadius: 8, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 5 },
  breadcrumbDivider: { color: '#64748B', fontSize: 13 },
  breadcrumbBrand: { color: '#34D399', fontSize: 10, fontWeight: '700' },
  title: { color: '#F8FAFC', fontSize: 22, lineHeight: 28, fontWeight: '800' },
  subtitle: { color: '#94A3B8', fontSize: 12, lineHeight: 17 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  refreshButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#263449', borderRadius: 11, backgroundColor: '#101827' },
  refreshText: { color: '#CBD5E1', fontSize: 21, lineHeight: 25 },
  exportButton: { minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#4F46E5', paddingHorizontal: 13 },
  exportText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  disabled: { opacity: 0.55 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  metricCard: { flexGrow: 1, flexBasis: 205, minWidth: 170, minHeight: 118, borderWidth: 1, borderColor: '#1E293B', borderTopWidth: 2, borderRadius: 14, backgroundColor: '#0B1220', padding: 16 },
  metricCard_blue: { borderTopColor: '#6366F1' },
  metricCard_green: { borderTopColor: '#10B981' },
  metricCard_cyan: { borderTopColor: '#0EA5E9' },
  metricCard_amber: { borderTopColor: '#F59E0B' },
  metricLabel: { color: '#94A3B8', fontSize: 9, fontWeight: '800', letterSpacing: 0.6 },
  metricValue: { fontSize: 25, fontWeight: '800', marginTop: 9 },
  metricValue_blue: { color: '#F8FAFC' },
  metricValue_green: { color: '#34D399' },
  metricValue_cyan: { color: '#38BDF8' },
  metricValue_amber: { color: '#FBBF24' },
  metricNote: { color: '#8492A6', fontSize: 10, marginTop: 4 },
  privacyBanner: { flexDirection: 'row', alignItems: 'center', gap: 11, borderWidth: 1, borderColor: '#252858', borderRadius: 13, backgroundColor: '#11142B', padding: 12 },
  privacyIcon: { color: '#A5B4FC', fontSize: 20, fontWeight: '800' },
  privacyCopy: { flex: 1, gap: 3 },
  privacyTitle: { color: '#C7D2FE', fontSize: 10, fontWeight: '800' },
  privacyText: { color: '#9AA8C0', fontSize: 9, lineHeight: 14 },
  privacyBadge: { color: '#A5B4FC', fontSize: 8, fontWeight: '800', borderWidth: 1, borderColor: '#353A78', borderRadius: 7, paddingHorizontal: 7, paddingVertical: 5 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#1E293B', borderRadius: 12, backgroundColor: '#0B1220', padding: 11 },
  methodField: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  methodLabel: { color: '#94A3B8', fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  searchBox: { flex: 1, minWidth: 220, height: 36, flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderColor: '#334155', borderRadius: 9, backgroundColor: '#080D19', paddingHorizontal: 10 },
  searchIcon: { color: '#94A3B8', fontSize: 16 },
  searchInput: { flex: 1, color: '#E2E8F0', fontSize: 11 },
  viewToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, padding: 3, borderWidth: 1, borderColor: '#334155', borderRadius: 9, backgroundColor: '#080D19' },
  toggleButton: { minHeight: 28, justifyContent: 'center', borderRadius: 7, paddingHorizontal: 9 },
  toggleButtonSelected: { backgroundColor: '#4F46E5' },
  toggleText: { color: '#94A3B8', fontSize: 10, fontWeight: '700' },
  toggleTextSelected: { color: '#FFFFFF' },
  error: { color: '#FCA5A5', borderWidth: 1, borderColor: '#67303A', borderRadius: 10, backgroundColor: '#2A171D', padding: 12, fontSize: 12 },
  loading: { minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 10 },
  empty: { minHeight: 180, alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, borderColor: '#1E293B', borderRadius: 14, backgroundColor: '#0B1220', padding: 24 },
  emptyTitle: { color: '#E2E8F0', fontSize: 15, fontWeight: '800' },
  emptyText: { color: '#94A3B8', fontSize: 11, textAlign: 'center' },
  cardGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  customerCard: { flexGrow: 1, flexBasis: 330, minWidth: 280, borderTopWidth: 3, borderTopColor: '#10B981', borderWidth: 1, borderColor: '#1E293B', borderRadius: 14, backgroundColor: '#0B1220', padding: 14 },
  customerCardList: { flexBasis: '100%' },
  customerHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#5B4BEE' },
  avatarText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  identity: { flex: 1, minWidth: 0 },
  customerName: { color: '#F8FAFC', fontSize: 13, fontWeight: '800' },
  visitorId: { color: '#8290A5', fontSize: 9, fontFamily: 'monospace', marginTop: 4 },
  sourceBadge: { overflow: 'hidden', borderWidth: 1, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5, fontSize: 8, fontWeight: '800' },
  aiBadge: { color: '#34D399', borderColor: '#126B55', backgroundColor: '#0C2827' },
  digitalBadge: { color: '#A5B4FC', borderColor: '#353A78', backgroundColor: '#171A3C' },
  contactBox: { gap: 1, borderWidth: 1, borderColor: '#202B3C', borderRadius: 10, backgroundColor: '#070C18', paddingHorizontal: 9, paddingVertical: 7, marginTop: 11 },
  contactLine: { minHeight: 27, flexDirection: 'row', alignItems: 'center', gap: 8 },
  contactIcon: { width: 14, color: '#818CF8', fontSize: 11, textAlign: 'center' },
  contactText: { flex: 1, color: '#CBD5E1', fontSize: 9 },
  customerMeta: { flexDirection: 'row', gap: 8, marginTop: 10 },
  metaCell: { flex: 1, minWidth: 0, borderWidth: 1, borderColor: '#202B3C', borderRadius: 9, backgroundColor: '#101827', padding: 8 },
  metaLabel: { color: '#8290A5', fontSize: 7, fontWeight: '800', letterSpacing: 0.5 },
  metaValue: { color: '#E2E8F0', fontSize: 9, fontWeight: '700', marginTop: 5 },
  metaDetail: { color: '#34D399', fontSize: 7, fontWeight: '700', marginTop: 3 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, borderTopWidth: 1, borderTopColor: '#202B3C', paddingTop: 9, marginTop: 10 },
  savedAt: { color: '#8290A5', fontSize: 8 },
  cardSource: { color: '#A5B4FC', fontSize: 8, fontWeight: '700' },
});
