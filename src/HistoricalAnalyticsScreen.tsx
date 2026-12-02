import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
  Platform,
  StyleSheet,
} from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Brand, Exhibition, getApiUrl, MasterStall, request, Session, ShopWithDetails } from './api';

type Period = 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'yearly' | 'all' | 'custom';

type ReportFilters = {
  period: Period;
  exhibitionId: string;
  brandId: string;
  startDate: string;
  endDate: string;
};

type TimelinePoint = {
  label: string;
  entries: number;
  exits: number;
};

type BrandRank = {
  name: string;
  footfall: number;
  stalls: number | null;
};

type StallRank = {
  code: string;
  name: string;
  brand: string | null;
  entries: number | null;
  exits: number | null;
  net: number | null;
  occupancy: number | null;
};

type HistoricalReport = {
  totalFootfall: number | null;
  totalDepartures: number | null;
  uniqueFaces: number | null;
  peakPeriod: string | null;
  peakArrivals: number | null;
  timeline: TimelinePoint[];
  brands: BrandRank[];
  stalls: StallRank[];
};

type HistoricalStall = Pick<ShopWithDetails, 'id' | 'name' | 'stall_code' | 'current_occupancy' | 'max_capacity'>;

const periods: { value: Period; label: string }[] = [
  { value: 'daily', label: 'Today (Daily Hourly)' },
  { value: 'weekly', label: 'Last 7 Days (Weekly)' },
  { value: 'monthly', label: 'Last 30 Days (Monthly)' },
  { value: 'quarterly', label: 'Last 90 Days (Quarterly)' },
  { value: 'yearly', label: 'Last 1 Year (Yearly)' },
  { value: 'custom', label: 'Custom Date Range' },
  { value: 'all', label: 'All Time' },
];

const defaultReportFilters: ReportFilters = {
  period: 'monthly',
  exhibitionId: '',
  brandId: '',
  startDate: '',
  endDate: '',
};

export default function HistoricalAnalyticsScreen({ session }: { session: Session }) {
  const [stalls, setStalls] = useState<HistoricalStall[]>([]);
  const [selectedStallId, setSelectedStallId] = useState('');
  const [exhibitions, setExhibitions] = useState<Exhibition[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [optionsError, setOptionsError] = useState('');
  const [report, setReport] = useState<HistoricalReport | null>(null);
  const [filters, setFilters] = useState<ReportFilters>(defaultReportFilters);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const [stallPickerVisible, setStallPickerVisible] = useState(false);
  const isWeb = Platform.OS === 'web';
  const selectedShop = stalls.find((item) => String(item.id) === selectedStallId) ?? null;

  const buildQuery = useCallback((stall: HistoricalStall, activeFilters: ReportFilters) => {
    const params = new URLSearchParams({
      stall_id: String(stall.id),
      period: activeFilters.period,
    });
    if (activeFilters.exhibitionId) params.set('exhibition_id', activeFilters.exhibitionId);
    if (activeFilters.brandId) params.set('brand_id', activeFilters.brandId);
    if (activeFilters.period === 'custom') {
      params.set('start_date', activeFilters.startDate.trim());
      params.set('end_date', activeFilters.endDate.trim());
    }
    return params.toString();
  }, []);

  const fetchReport = useCallback(async (stall: HistoricalStall, activeFilters: ReportFilters) => {
    const result = await request<unknown>(
      `/api/v1/analytics/historical?${buildQuery(stall, activeFilters)}`,
      session.access_token,
    );
    return readHistoricalReport(result);
  }, [buildQuery, session.access_token]);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      setLoading(true);
      setError('');
      try {
        let availableStalls: HistoricalStall[];
        let stallOptionsWarning = '';
        const [masterStallsResult, shopsResult] = await Promise.allSettled([
          request<MasterStall[]>('/api/v1/master/stalls', session.access_token),
          request<ShopWithDetails[]>('/api/v1/shops', session.access_token),
        ]);
        if (masterStallsResult.status === 'fulfilled' && masterStallsResult.value.length > 0) {
          availableStalls = masterStallsResult.value;
        } else if (shopsResult.status === 'fulfilled' && shopsResult.value.length > 0) {
          availableStalls = shopsResult.value;
          stallOptionsWarning = masterStallsResult.status === 'rejected'
            ? `Could not load the full stall list. Showing stalls available to your account. ${masterStallsResult.reason instanceof Error ? masterStallsResult.reason.message : ''}`
            : 'The full stall list is empty. Showing stalls available to your account.';
        } else if (masterStallsResult.status === 'fulfilled') {
          availableStalls = masterStallsResult.value;
        } else {
          const masterError = masterStallsResult.reason instanceof Error
            ? masterStallsResult.reason.message
            : 'Master stall request failed.';
          const shopsError = shopsResult.status === 'rejected' && shopsResult.reason instanceof Error
            ? shopsResult.reason.message
            : 'No shops are available.';
          throw new Error(`Could not load stalls. ${masterError} ${shopsError}`);
        }
        const initialStall = availableStalls.find((item) => item.id === session.shop_id)
          ?? availableStalls[0]
          ?? null;
        if (!active) return;
        setStalls(availableStalls);
        setSelectedStallId(initialStall ? String(initialStall.id) : '');
        if (!initialStall) {
          setReport(null);
          setError('No stalls are available for historical reporting.');
          return;
        }

        const [exhibitionResult, brandResult] = await Promise.allSettled([
          request<Exhibition[]>('/api/v1/exhibitions/', session.access_token),
          request<Brand[]>('/api/v1/master/brands', session.access_token),
        ]);
        if (!active) return;
        const optionErrors: string[] = stallOptionsWarning ? [stallOptionsWarning] : [];
        if (exhibitionResult.status === 'fulfilled') {
          setExhibitions(exhibitionResult.value);
        } else {
          optionErrors.push(exhibitionResult.reason instanceof Error
            ? exhibitionResult.reason.message
            : 'Could not load exhibitions.');
        }
        if (brandResult.status === 'fulfilled') {
          setBrands(brandResult.value);
        } else {
          optionErrors.push(brandResult.reason instanceof Error
            ? brandResult.reason.message
            : 'Could not load brands.');
        }
        setOptionsError(optionErrors.length ? `Some filter options are limited: ${optionErrors.join(' ')}` : '');

        const initialReport = await fetchReport(initialStall, defaultReportFilters);
        if (active) setReport(initialReport);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load historical analytics.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void initialize();
    return () => {
      active = false;
    };
  }, [fetchReport, session.access_token, session.shop_id]);

  const applyFilters = async () => {
    if (!selectedShop) return;
    if (filters.period === 'custom') {
      if (!isIsoDate(filters.startDate) || !isIsoDate(filters.endDate)) {
        setError('Enter both dates using YYYY-MM-DD for a custom report.');
        return;
      }
      if (filters.startDate > filters.endDate) {
        setError('The start date must be on or before the end date.');
        return;
      }
    }
    setLoading(true);
    setError('');
    try {
      setReport(await fetchReport(selectedShop, filters));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not apply historical filters.');
    } finally {
      setLoading(false);
    }
  };

  const exportCsv = async () => {
    if (!selectedShop) return;
    if (filters.period === 'custom' && (!isIsoDate(filters.startDate) || !isIsoDate(filters.endDate) || filters.startDate > filters.endDate)) {
      setError('Enter a valid custom date range before downloading the report.');
      return;
    }
    setExporting(true);
    setError('');
    try {
      const response = await fetch(
        `${getApiUrl()}/api/v1/analytics/historical/export-csv?${buildQuery(selectedShop, filters)}`,
        { headers: { Authorization: `Bearer ${session.access_token}` } },
      );
      const csv = await response.text();
      if (!response.ok) throw new Error(readErrorMessage(csv, response.status));
      const filename = `historical-${selectedShop.stall_code}-${filters.period}.csv`;
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        const file = new File(Paths.cache, filename);
        file.create({ overwrite: true });
        await file.write(csv);
        if (!await Sharing.isAvailableAsync()) {
          throw new Error('File sharing is not available on this device.');
        }
        await Sharing.shareAsync(file.uri, { dialogTitle: 'Share historical CSV report', mimeType: 'text/csv' });
      }
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Could not download the historical report.');
    } finally {
      setExporting(false);
    }
  };

  const updateFilters = (updates: Partial<ReportFilters>) => {
    setFilters((current) => ({ ...current, ...updates }));
  };
  return (
    <ScrollView contentContainerStyle={[styles.page, isWeb && styles.webPage]} keyboardShouldPersistTaps="handled">
      <View style={[styles.header, isWeb && styles.webHeader]}>
        <View style={[styles.headerCopy, isWeb && styles.webHeaderCopy]}>
          {!isWeb ? <Text style={styles.eyebrow}>STALL ADMIN · REPORTS</Text> : null}
          <Text style={[styles.title, isWeb && styles.webTitle]}>
            {isWeb ? 'Multi-Dimensional Historical Footfall Analytics' : 'Historical insights'}
          </Text>
          <Text style={[styles.subtitle, isWeb && styles.webSubtitle]}>
            {isWeb
              ? 'Filter across exhibitions, brands, stalls, and daily, weekly, monthly, quarterly, yearly, or custom dates'
              : 'Understand visitor traffic and stall performance over time.'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Export historical report as CSV"
          disabled={exporting || !selectedShop}
          onPress={() => void exportCsv()}
          style={[styles.exportButton, isWeb && styles.webExportButton, (exporting || !selectedShop) && styles.disabled]}
        >
          {exporting
            ? <ActivityIndicator size="small" color={isWeb ? '#34D399' : colors.green} />
            : <Text style={[styles.exportIcon, isWeb && styles.webExportText]}>↓</Text>}
          <Text style={[styles.exportText, isWeb && styles.webExportText]}>
            {exporting ? 'Preparing report…' : isWeb ? 'Download CSV Report' : 'Export CSV'}
          </Text>
        </Pressable>
      </View>

      {selectedShop && !isWeb ? (
        <View style={styles.assignedBanner}>
          <View style={styles.assignedIconWrap}><Text style={styles.assignedIcon}>▦</Text></View>
          <View style={styles.assignedCopy}>
            <Text style={styles.assignedLabel}>REPORTING STALL</Text>
            <Text numberOfLines={1} style={styles.assignedName}>{selectedShop.name}</Text>
            <Text style={styles.assignedCode}>{selectedShop.stall_code} · Selected for report</Text>
          </View>
          <View style={styles.assignedCheck}><Text style={styles.assignedCheckText}>✓</Text></View>
        </View>
      ) : null}

      <View style={[styles.filterCard, isWeb && styles.webFilterCard]}>
        {isWeb ? (
          <WebFilterPanel
            filters={filters}
            exhibitions={exhibitions}
            brands={brands}
            stalls={stalls}
            selectedStallId={selectedStallId}
            loading={loading}
            onChangeFilters={updateFilters}
            onChangeStall={setSelectedStallId}
            onApply={() => void applyFilters()}
          />
        ) : (
          <>
            <View style={styles.filterHeading}>
              <Text style={styles.filterTitle}>Report filters</Text>
              <Text style={styles.filterDescription}>Choose a period and narrow the results.</Text>
            </View>
            <Text style={styles.filterLabel}>TIME PERIOD</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.periodOptions}>
              {periods.map((period) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: filters.period === period.value }}
                  key={period.value}
                  onPress={() => updateFilters({ period: period.value })}
                  style={[styles.periodChip, filters.period === period.value && styles.periodChipSelected]}
                >
                  <Text style={[styles.periodText, filters.period === period.value && styles.periodTextSelected]}>
                    {period.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>

            {filters.period === 'custom' ? (
              <View style={styles.dateFields}>
                <TextInput
                  accessibilityLabel="Historical report start date"
                  onChangeText={(startDate) => updateFilters({ startDate })}
                  placeholder="Start date (YYYY-MM-DD)"
                  placeholderTextColor="#8B9690"
                  style={styles.dateInput}
                  value={filters.startDate}
                />
                <TextInput
                  accessibilityLabel="Historical report end date"
                  onChangeText={(endDate) => updateFilters({ endDate })}
                  placeholder="End date (YYYY-MM-DD)"
                  placeholderTextColor="#8B9690"
                  style={styles.dateInput}
                  value={filters.endDate}
                />
              </View>
            ) : null}

            <View style={styles.filterGroup}>
              <Text style={styles.filterLabel}>EXHIBITION</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterOptions}>
                <FilterChip label="All exhibitions" selected={!filters.exhibitionId} onPress={() => updateFilters({ exhibitionId: '' })} />
                {exhibitions.map((exhibition) => (
                  <FilterChip
                    key={exhibition.id}
                    label={exhibition.name}
                    selected={filters.exhibitionId === String(exhibition.id)}
                    onPress={() => updateFilters({ exhibitionId: String(exhibition.id) })}
                  />
                ))}
              </ScrollView>
            </View>

            <View style={styles.filterGroup}>
              <Text style={styles.filterLabel}>BRAND</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterOptions}>
                <FilterChip label="All brands" selected={!filters.brandId} onPress={() => updateFilters({ brandId: '' })} />
                {brands.map((brand) => (
                  <FilterChip
                    key={brand.id}
                    label={brand.name}
                    selected={filters.brandId === String(brand.id)}
                    onPress={() => updateFilters({ brandId: String(brand.id) })}
                  />
                ))}
              </ScrollView>
            </View>

            <View style={styles.mobileStallFilter}>
              <Text style={styles.filterLabel}>STALL FILTER</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Select stall for historical report"
                accessibilityState={{ expanded: stallPickerVisible }}
                disabled={stalls.length === 0}
                onPress={() => setStallPickerVisible(true)}
                style={[styles.mobileStallSelect, stalls.length === 0 && styles.disabled]}
              >
                <Text numberOfLines={1} style={styles.mobileStallSelectText}>
                  {selectedShop
                    ? `${selectedShop.name} (${selectedShop.stall_code})`
                    : loading ? 'Loading stalls…' : 'No stalls available'}
                </Text>
                <Text style={styles.mobileStallSelectArrow}>⌄</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Apply report filters"
                disabled={loading || !selectedShop}
                onPress={() => void applyFilters()}
                style={[styles.applyButton, (loading || !selectedShop) && styles.disabled]}
              >
                <Text style={styles.applyText}>{loading ? 'Loading…' : 'Apply filters'}</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>

      {!isWeb ? (
        <Modal
          animationType="fade"
          onRequestClose={() => setStallPickerVisible(false)}
          transparent
          visible={stallPickerVisible}
        >
          <View style={styles.stallPickerOverlay}>
            <Pressable
              accessibilityLabel="Close stall selector"
              onPress={() => setStallPickerVisible(false)}
              style={styles.stallPickerBackdrop}
            />
            <View style={styles.stallPickerSheet}>
              <View style={styles.stallPickerHeader}>
                <Text style={styles.stallPickerTitle}>Select a stall</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close stall selector"
                  onPress={() => setStallPickerVisible(false)}
                  style={styles.stallPickerClose}
                >
                  <Text style={styles.stallPickerCloseText}>Close</Text>
                </Pressable>
              </View>
              <FlatList
                data={stalls}
                keyExtractor={(stall) => String(stall.id)}
                style={styles.stallPickerList}
                renderItem={({ item }) => {
                  const selected = String(item.id) === selectedStallId;
                  return (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setSelectedStallId(String(item.id));
                        setStallPickerVisible(false);
                      }}
                      style={[styles.stallPickerOption, selected && styles.stallPickerOptionSelected]}
                    >
                      <Text style={[styles.stallPickerOptionName, selected && styles.stallPickerOptionNameSelected]}>
                        {item.name}
                      </Text>
                      <Text style={styles.stallPickerOptionCode}>{item.stall_code}</Text>
                    </Pressable>
                  );
                }}
              />
            </View>
          </View>
        </Modal>
      ) : null}

      {optionsError ? <Text style={[styles.optionsError, isWeb && styles.webOptionsError]}>{optionsError}</Text> : null}
      {error ? <Text accessibilityRole="alert" style={[styles.error, isWeb && styles.webError]}>{error}</Text> : null}

      {loading && !report ? (
        <View style={styles.loadingPanel}>
          <ActivityIndicator color={isWeb ? '#34D399' : colors.green} />
          <Text style={[styles.muted, isWeb && styles.webMuted]}>Loading historical analytics…</Text>
        </View>
      ) : report ? (
        <>
          <View style={styles.sectionHeading}>
            <View>
              <Text style={[styles.sectionTitle, isWeb && styles.webSectionTitle]}>
                {isWeb ? 'Historical summary' : 'At a glance'}
              </Text>
              <Text style={[styles.sectionSubtitle, isWeb && styles.webSectionSubtitle]}>
                {isWeb
                  ? `${selectedShop?.stall_code ?? 'Selected stall'} · ${periods.find((period) => period.value === filters.period)?.label ?? filters.period}`
                  : `Your stall · ${filters.period === 'all' ? 'All time' : filters.period}`}
              </Text>
            </View>
            {loading ? <ActivityIndicator size="small" color={isWeb ? '#34D399' : colors.green} /> : null}
          </View>
          <View style={[styles.metrics, isWeb && styles.webMetrics]}>
            <MetricCard web={isWeb} label={isWeb ? 'TOTAL FOOTFALL' : 'TOTAL ARRIVALS'} value={formatNumber(report.totalFootfall)} note="Visitors entering" />
            <MetricCard web={isWeb} label="TOTAL DEPARTURES" value={formatNumber(report.totalDepartures)} note="Visitors exiting" />
            <MetricCard web={isWeb} label={isWeb ? 'UNIQUE FACES RECOGNIZED' : 'UNIQUE FACES'} value={formatNumber(report.uniqueFaces)} note="Distinct visitors" accent />
            <MetricCard
              web={isWeb}
              label={isWeb ? 'PEAK TRAFFIC PERIOD' : 'PEAK TRAFFIC'}
              value={report.peakPeriod ?? '—'}
              note={report.peakArrivals === null ? 'Busiest period' : `${formatNumber(report.peakArrivals)} arrivals`}
            />
          </View>

          <View style={[styles.analyticsRow, isWeb && styles.webAnalyticsRow]}>
            <View style={[styles.panel, isWeb && styles.webPanel, styles.timelinePanel]}>
              <View style={styles.panelHeader}>
                <View style={styles.panelTitleCopy}>
                  <Text style={[styles.panelTitle, isWeb && styles.webPanelTitle]}>Visitor traffic</Text>
                  <Text style={[styles.panelSubtitle, isWeb && styles.webPanelSubtitle]}>Arrivals and departures by period</Text>
                </View>
                <Text style={[styles.panelMeta, isWeb && styles.webPanelMeta]}>{filters.period === 'all' ? 'ALL TIME' : filters.period.toUpperCase()}</Text>
              </View>
              {report.timeline.length
                ? <TimelineChart points={report.timeline} web={isWeb} />
                : <Text style={[styles.empty, isWeb && styles.webEmpty]}>No timeline data is available for this range.</Text>}
            </View>
            <View style={[styles.panel, isWeb && styles.webPanel, styles.leaderboardPanel]}>
              <View style={styles.panelTitleCopy}>
                <Text style={[styles.panelTitle, isWeb && styles.webPanelTitle]}>Top brands</Text>
                <Text style={[styles.panelSubtitle, isWeb && styles.webPanelSubtitle]}>Ranked by visitor traffic</Text>
              </View>
              {report.brands.length ? report.brands.slice(0, 6).map((brand, index) => (
                <View key={`${brand.name}-${index}`} style={[styles.brandRow, isWeb && styles.webBrandRow]}>
                  <Text style={styles.rank}>{String(index + 1).padStart(2, '0')}</Text>
                  <View style={styles.brandCopy}>
                    <Text numberOfLines={1} style={[styles.brandName, isWeb && styles.webBrandName]}>{brand.name}</Text>
                    <Text style={[styles.brandMeta, isWeb && styles.webBrandMeta]}>{brand.stalls === null ? 'Assigned stalls' : `${brand.stalls} stall${brand.stalls === 1 ? '' : 's'} allocated`}</Text>
                  </View>
                  <Text style={[styles.brandFootfall, isWeb && styles.webBrandFootfall]}>{formatNumber(brand.footfall)}</Text>
                </View>
              )) : <Text style={[styles.empty, isWeb && styles.webEmpty]}>No brand breakdown is available for this range.</Text>}
            </View>
          </View>

          <View style={[styles.panel, isWeb && styles.webPanel]}>
            <View style={styles.panelTitleCopy}>
              <Text style={[styles.panelTitle, isWeb && styles.webPanelTitle]}>Stall performance</Text>
              <Text style={[styles.panelSubtitle, isWeb && styles.webPanelSubtitle]}>
                {isWeb ? 'Traffic and capacity for the selected stall' : 'Traffic and capacity for your assigned stall'}
              </Text>
            </View>
            {report.stalls.length ? report.stalls.map((stall, index) => (
              <PerformanceCard key={`${stall.code}-${index}`} stall={stall} web={isWeb} />
            )) : (
              <PerformanceCard
                web={isWeb}
                stall={{
                  code: selectedShop?.stall_code ?? '—',
                  name: selectedShop?.name ?? 'Assigned stall',
                  brand: null,
                  entries: report.totalFootfall,
                  exits: report.totalDepartures,
                  net: null,
                  occupancy: selectedShop && selectedShop.max_capacity > 0
                    ? Math.round((selectedShop.current_occupancy / selectedShop.max_capacity) * 100)
                    : null,
                }}
              />
            )}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

type WebSelectOption = { value: string; label: string };

function WebFilterPanel({
  filters,
  exhibitions,
  brands,
  stalls,
  selectedStallId,
  loading,
  onChangeFilters,
  onChangeStall,
  onApply,
}: {
  filters: ReportFilters;
  exhibitions: Exhibition[];
  brands: Brand[];
  stalls: HistoricalStall[];
  selectedStallId: string;
  loading: boolean;
  onChangeFilters: (updates: Partial<ReportFilters>) => void;
  onChangeStall: (stallId: string) => void;
  onApply: () => void;
}) {
  return (
    <View style={styles.webFilterContent}>
      <View style={styles.webFilterFields}>
        <WebSelectField
          label="TIME AGGREGATION"
          value={filters.period}
          options={periods}
          onChange={(period) => {
            const selectedPeriod = periods.find((option) => option.value === period);
            if (selectedPeriod) onChangeFilters({ period: selectedPeriod.value });
          }}
        />
        <WebSelectField
          label="EXHIBITION FILTER"
          value={filters.exhibitionId}
          options={[
            { value: '', label: 'All Exhibitions' },
            ...exhibitions.map((exhibition) => ({ value: String(exhibition.id), label: exhibition.name })),
          ]}
          onChange={(exhibitionId) => onChangeFilters({ exhibitionId })}
        />
        <WebSelectField
          label="BRAND FILTER"
          value={filters.brandId}
          options={[
            { value: '', label: 'All Brands' },
            ...brands.map((brand) => ({ value: String(brand.id), label: brand.name })),
          ]}
          onChange={(brandId) => onChangeFilters({ brandId })}
        />
       
        {filters.period === 'custom' ? (
          <>
            <View style={styles.webField}>
              <Text style={styles.webFilterLabel}>START DATE</Text>
              <input
                aria-label="Historical report start date"
                onChange={(event) => onChangeFilters({ startDate: event.currentTarget.value })}
                style={webInputStyle}
                type="date"
                value={filters.startDate}
              />
            </View>
            <View style={styles.webField}>
              <Text style={styles.webFilterLabel}>END DATE</Text>
              <input
                aria-label="Historical report end date"
                onChange={(event) => onChangeFilters({ endDate: event.currentTarget.value })}
                style={webInputStyle}
                type="date"
                value={filters.endDate}
              />
            </View>
          </>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Apply report filters"
          disabled={loading || stalls.length === 0}
          onPress={onApply}
          style={[styles.webApplyButton, (loading || stalls.length === 0) && styles.disabled]}
        >
          <Text style={styles.webApplyText}>{loading ? 'Loading…' : 'Apply Filter'}</Text>
        </Pressable>
      </View>
    </View>
  );
}

function WebSelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: WebSelectOption[];
  onChange: (value: string) => void;
}) {
  return (
    <View style={styles.webField}>
      <Text style={styles.webFilterLabel}>{label}</Text>
      <select
        aria-label={label}
        onChange={(event) => onChange(event.currentTarget.value)}
        style={webInputStyle}
        value={value}
      >
        {options.map((option) => (
          <option key={option.value || 'all'} value={option.value}>{option.label}</option>
        ))}
      </select>
    </View>
  );
}

const webInputStyle = {
  boxSizing: 'border-box' as const,
  width: '100%',
  height: 44,
  border: '1px solid #334155',
  borderRadius: 12,
  backgroundColor: '#020817',
  color: '#F8FAFC',
  padding: '0 12px',
  fontSize: 14,
};

function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.filterChip, selected && styles.filterChipSelected]}
    >
      <Text numberOfLines={1} style={[styles.filterChipText, selected && styles.filterChipTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function MetricCard({
  label,
  value,
  note,
  accent = false,
  web = false,
}: {
  label: string;
  value: string;
  note: string;
  accent?: boolean;
  web?: boolean;
}) {
  return (
    <View style={[styles.metricCard, web && styles.webMetricCard, accent && styles.metricCardAccent, web && accent && styles.webMetricCardAccent]}>
      <Text style={[styles.metricLabel, web && styles.webMetricLabel]}>{label}</Text>
      <Text numberOfLines={2} style={[styles.metricValue, web && styles.webMetricValue, accent && styles.metricValueAccent, web && accent && styles.webMetricValueAccent]}>{value}</Text>
      <Text style={[styles.metricNote, web && styles.webMetricNote]}>{note}</Text>
    </View>
  );
}

function PerformanceCard({ stall, web = false }: { stall: StallRank; web?: boolean }) {
  return (
    <View style={[styles.stallCard, web && styles.webStallCard]}>
      <View style={styles.stallCardHeader}>
        <View style={styles.stallCodeBadge}><Text style={styles.stallCodeText}>{stall.code}</Text></View>
        <View style={styles.stallIdentity}>
          <Text numberOfLines={1} style={[styles.stallName, web && styles.webStallName]}>{stall.name}</Text>
          <Text numberOfLines={1} style={[styles.stallBrand, web && styles.webStallBrand]}>{stall.brand ?? 'Assigned stall'}</Text>
        </View>
      </View>
      <View style={styles.performanceMetrics}>
        <PerformanceValue web={web} label="ARRIVALS" value={formatNumber(stall.entries)} tone="entries" />
        <PerformanceValue web={web} label="DEPARTURES" value={formatNumber(stall.exits)} tone="exits" />
        <PerformanceValue web={web} label="NET TRAFFIC" value={formatNumber(stall.net)} tone="net" />
        <PerformanceValue web={web} label="OCCUPANCY" value={stall.occupancy === null ? '—' : `${stall.occupancy}%`} tone="occupancy" />
      </View>
    </View>
  );
}

function PerformanceValue({
  label,
  value,
  tone,
  web = false,
}: {
  label: string;
  value: string;
  tone: 'entries' | 'exits' | 'net' | 'occupancy';
  web?: boolean;
}) {
  const toneStyle = tone === 'entries'
    ? styles.performanceEntries
    : tone === 'exits'
      ? styles.performanceExits
      : tone === 'net'
        ? styles.performanceNet
        : styles.performanceOccupancy;
  return (
    <View style={styles.performanceMetric}>
      <Text style={[styles.performanceLabel, web && styles.webPerformanceLabel]}>{label}</Text>
      <Text style={[styles.performanceValue, toneStyle, web && tone === 'occupancy' && styles.webPerformanceOccupancy]}>{value}</Text>
    </View>
  );
}

function TimelineChart({ points, web = false }: { points: TimelinePoint[]; web?: boolean }) {
  const visiblePoints = points.slice(-8);
  const max = Math.max(1, ...visiblePoints.flatMap((point) => [point.entries, point.exits]));
  return (
    <View style={styles.chartWrap}>
      <View style={styles.legend}>
        <View style={[styles.legendSwatch, styles.entrySwatch]} /><Text style={[styles.legendText, web && styles.webLegendText]}>Visitor entries</Text>
        <View style={[styles.legendSwatch, styles.exitSwatch]} /><Text style={[styles.legendText, web && styles.webLegendText]}>Visitor exits</Text>
      </View>
      <View style={[styles.chartBars, web && styles.webChartBars]}>
        {visiblePoints.map((point, index) => (
          <View key={`${point.label}-${index}`} style={styles.chartColumn}>
            <View style={styles.barPair}>
              <View style={[styles.bar, styles.entryBar, { height: Math.max(point.entries ? 3 : 0, (point.entries / max) * 112) }]} />
              <View style={[styles.bar, styles.exitBar, { height: Math.max(point.exits ? 3 : 0, (point.exits / max) * 112) }]} />
            </View>
            <Text numberOfLines={1} style={[styles.chartLabel, web && styles.webChartLabel]}>{point.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function readHistoricalReport(value: unknown): HistoricalReport {
  const root = asRecord(value);
  if (!root) throw new Error('The historical analytics response was not an object.');
  const sources = [root];
  for (const key of ['data', 'result', 'analytics', 'summary', 'totals', 'metrics']) {
    const nested = asRecord(root[key]);
    if (nested) sources.push(nested);
  }
  const timeline = findArray(sources, ['aggregated_timeline', 'timeline', 'time_series', 'timeseries', 'daily_data', 'series'])
    .map(readTimelinePoint)
    .filter((point): point is TimelinePoint => point !== null);
  const brands = findArray(sources, ['brand_leaderboard', 'brand_rankings', 'brands'])
    .map(readBrandRank)
    .filter((brand): brand is BrandRank => brand !== null);
  const stalls = findArray(sources, ['stall_performance', 'stall_rankings', 'stalls'])
    .map(readStallRank)
    .filter((stall): stall is StallRank => stall !== null);
  const totalFootfall = findNumber(sources, ['total_footfall', 'total_entries', 'total_visitors', 'entries', 'arrivals']);
  const totalDepartures = findNumber(sources, ['total_departures', 'total_exits', 'exits', 'departures']);
  const uniqueFaces = findNumber(sources, ['unique_faces_recognized', 'unique_faces', 'unique_visitors', 'unique_visitors_count']);
  const peakPoint = [...timeline].sort((a, b) => b.entries - a.entries)[0];
  const peakPeriod = findString(sources, ['peak_traffic_period', 'peak_period', 'peak_date', 'peak_day', 'peak_hour'])
    ?? peakPoint?.label
    ?? null;
  const peakArrivals = findNumber(sources, ['peak_arrivals', 'peak_footfall', 'peak_count']) ?? peakPoint?.entries ?? null;
  if (
    totalFootfall === null &&
    totalDepartures === null &&
    uniqueFaces === null &&
    timeline.length === 0 &&
    brands.length === 0 &&
    stalls.length === 0
  ) {
    throw new Error('The historical analytics response did not contain any recognized report data.');
  }
  return { totalFootfall, totalDepartures, uniqueFaces, peakPeriod, peakArrivals, timeline, brands, stalls };
}

function readTimelinePoint(value: unknown): TimelinePoint | null {
  const record = asRecord(value);
  if (!record) return null;
  const entries = findNumber([record], ['entries', 'total_entries', 'arrivals', 'footfall']) ?? 0;
  const exits = findNumber([record], ['exits', 'total_exits', 'departures']) ?? 0;
  const label = findString([record], ['date', 'day', 'period', 'hour', 'label', 'timestamp', 'group']);
  return label === null ? null : { label: formatLabel(label), entries, exits };
}

function readBrandRank(value: unknown): BrandRank | null {
  const record = asRecord(value);
  if (!record) return null;
  const name = findString([record], ['brand_name', 'name', 'brand']);
  const footfall = findNumber([record], ['total_footfall', 'footfall', 'total_entries', 'entries']);
  if (name === null || footfall === null) return null;
  return { name, footfall, stalls: findNumber([record], ['stalls_allocated', 'stall_count', 'total_stalls']) };
}

function readStallRank(value: unknown): StallRank | null {
  const record = asRecord(value);
  if (!record) return null;
  const code = findString([record], ['stall_code', 'shop_code', 'code']) ?? 'Assigned stall';
  const name = findString([record], ['stall_name', 'shop_name', 'name']) ?? code;
  return {
    code,
    name,
    brand: findString([record], ['brand_name', 'brand']),
    entries: findNumber([record], ['entries', 'total_entries', 'arrivals']),
    exits: findNumber([record], ['exits', 'total_exits', 'departures']),
    net: findNumber([record], ['net_footfall', 'net', 'net_entries']),
    occupancy: findNumber([record], ['occupancy', 'occupancy_percentage', 'capacity_percentage']),
  };
}

function findArray(sources: Record<string, unknown>[], keys: string[]): unknown[] {
  for (const source of sources) {
    for (const key of keys) {
      if (Array.isArray(source[key])) return source[key] as unknown[];
    }
  }
  return [];
}

function findNumber(sources: Record<string, unknown>[], keys: string[]): number | null {
  for (const source of sources) {
    for (const key of keys) {
      const value = source[key];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
    }
  }
  return null;
}

function findString(sources: Record<string, unknown>[], keys: string[]): string | null {
  for (const source of sources) {
    for (const key of keys) {
      if (typeof source[key] === 'string' && source[key].trim()) return (source[key] as string).trim();
    }
  }
  return null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function formatNumber(value: number | null): string {
  return value === null ? '—' : new Intl.NumberFormat().format(value);
}

function formatLabel(value: string): string {
  const date = new Date(value);
  if (!Number.isNaN(date.getTime()) && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' }).format(date);
  }
  return value;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function readErrorMessage(body: string, status: number): string {
  try {
    const payload: unknown = JSON.parse(body);
    const record = asRecord(payload);
    if (record && typeof record.detail === 'string') return record.detail;
  } catch {
    if (body.trim()) return body;
  }
  return `Request failed (${status}).`;
}

const colors = {
  ink: '#15221E',
  muted: '#718078',
  green: '#176B52',
  greenDark: '#104B3B',
  mint: '#E8F4EE',
  canvas: '#F5F7F4',
  white: '#FFFFFF',
  line: '#E6EBE7',
  red: '#C45A50',
};

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 28, gap: 14, backgroundColor: colors.canvas },
  webPage: { width: '100%', maxWidth: 1600, alignSelf: 'center', minHeight: '100%', paddingHorizontal: 35, paddingTop: 30, paddingBottom: 36, gap: 16, backgroundColor: '#080D19' },
  header: { gap: 12 },
  webHeader: { minHeight: 116, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 20, padding: 24, borderWidth: 1, borderColor: '#223047', borderRadius: 19, backgroundColor: '#10192D' },
  headerCopy: { gap: 3 },
  webHeaderCopy: { flex: 1, minWidth: 220 },
  eyebrow: { color: colors.green, fontSize: 10, fontWeight: '800', letterSpacing: 1.1, marginBottom: 2 },
  title: { color: colors.ink, fontSize: 25, lineHeight: 31, fontWeight: '800' },
  webTitle: { color: '#F8FAFC', fontSize: 22, lineHeight: 29 },
  subtitle: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 1 },
  webSubtitle: { color: '#9BB0CB', fontSize: 13, lineHeight: 19 },
  exportButton: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 11, backgroundColor: colors.mint, borderWidth: 1, borderColor: '#CDE5D7', paddingHorizontal: 14 },
  webExportButton: { alignSelf: 'center', flexShrink: 0, borderColor: '#334155', backgroundColor: '#1E293B' },
  exportIcon: { color: colors.green, fontSize: 19, fontWeight: '800' },
  exportText: { color: colors.greenDark, fontSize: 13, fontWeight: '700' },
  webExportText: { color: '#34D399' },
  disabled: { opacity: 0.55 },
  assignedBanner: { flexDirection: 'row', alignItems: 'center', gap: 11, backgroundColor: colors.white, borderWidth: 1, borderColor: '#DCEBE1', borderRadius: 14, padding: 12 },
  assignedIconWrap: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.mint },
  assignedIcon: { color: colors.green, fontSize: 20 },
  assignedCopy: { flex: 1, minWidth: 0 },
  assignedLabel: { color: colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  assignedName: { color: colors.ink, fontSize: 14, fontWeight: '800', marginTop: 3 },
  assignedCode: { color: colors.muted, fontSize: 11, marginTop: 2 },
  assignedCheck: { width: 23, height: 23, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.mint },
  assignedCheckText: { color: colors.green, fontSize: 13, fontWeight: '800' },
  filterCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 16, padding: 14, gap: 12 },
  webFilterCard: { padding: 24, borderColor: '#223047', borderRadius: 19, backgroundColor: '#10192D' },
  webFilterContent: { gap: 14 },
  webFilterFields: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 14 },
  webField: { flexGrow: 1, flexBasis: 205, minWidth: 160, gap: 7 },
  webFilterLabel: { color: '#8FA7C5', fontSize: 12, fontWeight: '700', letterSpacing: 0.45 },
  webApplyButton: { flexGrow: 1, flexBasis: 190, minWidth: 170, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: '#059669', paddingHorizontal: 16 },
  webApplyText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  filterHeading: { gap: 3, marginBottom: 1 },
  filterTitle: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  filterDescription: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  filterLabel: { color: colors.muted, fontSize: 10, letterSpacing: 0.7, fontWeight: '800' },
  periodOptions: { gap: 7, paddingVertical: 2 },
  periodChip: { minHeight: 40, justifyContent: 'center', borderRadius: 11, backgroundColor: '#F1F4F2', paddingHorizontal: 13 },
  periodChipSelected: { backgroundColor: colors.green },
  periodText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  periodTextSelected: { color: colors.white },
  dateFields: { flexDirection: 'row', gap: 8 },
  dateInput: { flex: 1, minWidth: 0, minHeight: 46, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingHorizontal: 10, color: colors.ink, fontSize: 12 },
  filterGroup: { gap: 6 },
  filterOptions: { gap: 7, paddingVertical: 2 },
  filterChip: { maxWidth: 220, minHeight: 38, justifyContent: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: 10, backgroundColor: '#FBFCFB', paddingHorizontal: 11 },
  filterChipSelected: { backgroundColor: colors.mint, borderColor: '#B8DCC8' },
  filterChipText: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  filterChipTextSelected: { color: colors.greenDark, fontWeight: '800' },
  mobileStallFilter: { gap: 7, marginTop: 2 },
  mobileStallSelect: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderWidth: 1, borderColor: colors.line, borderRadius: 10, backgroundColor: '#FBFCFB', paddingHorizontal: 12 },
  mobileStallSelectText: { flex: 1, color: colors.greenDark, fontSize: 12, fontWeight: '700' },
  mobileStallSelectArrow: { color: colors.muted, fontSize: 19, fontWeight: '700' },
  stallPickerOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, backgroundColor: 'rgba(15, 23, 42, 0.52)' },
  stallPickerBackdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  stallPickerSheet: { width: '100%', maxWidth: 500, maxHeight: '75%', borderRadius: 16, backgroundColor: colors.white, padding: 16, overflow: 'hidden' },
  stallPickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  stallPickerTitle: { color: colors.ink, fontSize: 17, fontWeight: '800' },
  stallPickerClose: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 10 },
  stallPickerCloseText: { color: colors.green, fontSize: 13, fontWeight: '700' },
  stallPickerList: { maxHeight: 440 },
  stallPickerOption: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: colors.line, paddingHorizontal: 8 },
  stallPickerOptionSelected: { backgroundColor: colors.mint },
  stallPickerOptionName: { flex: 1, color: colors.ink, fontSize: 14, fontWeight: '600' },
  stallPickerOptionNameSelected: { color: colors.greenDark, fontWeight: '800' },
  stallPickerOptionCode: { color: colors.muted, fontSize: 12 },
  applyButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.green, paddingHorizontal: 14 },
  applyText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  optionsError: { color: '#855E2D', backgroundColor: '#FFF7E9', borderWidth: 1, borderColor: '#F1E0BD', borderRadius: 11, padding: 12, fontSize: 12, lineHeight: 18 },
  webOptionsError: { color: '#FBBF24', backgroundColor: '#2A2112', borderColor: '#6B4E1D' },
  error: { color: '#9F423A', backgroundColor: '#FFF2EF', borderWidth: 1, borderColor: '#F1D4CE', borderRadius: 11, padding: 12, fontSize: 12, lineHeight: 18 },
  webError: { color: '#FCA5A5', backgroundColor: '#2A171D', borderColor: '#67303A' },
  loadingPanel: { minHeight: 150, alignItems: 'center', justifyContent: 'center', gap: 10 },
  muted: { color: colors.muted, fontSize: 13 },
  webMuted: { color: '#9BB0CB' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  webSectionTitle: { color: '#F8FAFC', fontSize: 19 },
  sectionSubtitle: { color: colors.muted, fontSize: 12, marginTop: 3, textTransform: 'capitalize' },
  webSectionSubtitle: { color: '#9BB0CB', textTransform: 'none' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  webMetrics: { gap: 18 },
  metricCard: { flexGrow: 1, flexBasis: 130, minWidth: 130, minHeight: 112, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 13 },
  webMetricCard: { flexBasis: 230, minWidth: 190, minHeight: 150, padding: 22, borderColor: '#223047', borderRadius: 18, backgroundColor: '#10192D' },
  metricCardAccent: { backgroundColor: '#FFF9E8', borderColor: '#F0E3B7' },
  webMetricCardAccent: { backgroundColor: '#10192D', borderColor: '#223047' },
  metricLabel: { color: colors.muted, fontSize: 10, fontWeight: '800', letterSpacing: 0.55 },
  webMetricLabel: { color: '#8FA7C5', fontSize: 13, letterSpacing: 0.65 },
  metricValue: { color: colors.ink, fontSize: 25, lineHeight: 30, fontWeight: '800', marginTop: 7 },
  webMetricValue: { color: '#F8FAFC', fontSize: 34, lineHeight: 40, marginTop: 10 },
  metricValueAccent: { color: '#AE7910' },
  webMetricValueAccent: { color: '#FBBF24' },
  metricNote: { color: colors.muted, fontSize: 11, lineHeight: 15, marginTop: 4 },
  webMetricNote: { color: '#9BB0CB', fontSize: 12, marginTop: 8 },
  analyticsRow: { gap: 12 },
  webAnalyticsRow: { flexDirection: 'row', flexWrap: 'wrap' },
  panel: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 15, padding: 14 },
  webPanel: { flexGrow: 1, borderColor: '#223047', backgroundColor: '#10192D' },
  timelinePanel: { minHeight: 240 },
  leaderboardPanel: { minHeight: 140 },
  panelHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  panelTitleCopy: { flex: 1, gap: 3 },
  panelTitle: { color: colors.ink, fontSize: 16, fontWeight: '800' },
  webPanelTitle: { color: '#F8FAFC' },
  panelSubtitle: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  webPanelSubtitle: { color: '#9BB0CB' },
  panelMeta: { color: colors.greenDark, fontSize: 9, fontWeight: '800', letterSpacing: 0.5, backgroundColor: colors.mint, borderRadius: 8, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 5 },
  webPanelMeta: { color: '#34D399', backgroundColor: '#12352F' },
  chartWrap: { marginTop: 16 },
  legend: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 12 },
  legendSwatch: { width: 10, height: 8, borderRadius: 3 },
  entrySwatch: { backgroundColor: '#15956D' },
  exitSwatch: { backgroundColor: '#D9565E', marginLeft: 9 },
  legendText: { color: colors.muted, fontSize: 10 },
  webLegendText: { color: '#9BB0CB' },
  chartBars: { height: 150, flexDirection: 'row', alignItems: 'flex-end', borderBottomWidth: 1, borderBottomColor: colors.line },
  webChartBars: { borderBottomColor: '#334155' },
  chartColumn: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', minWidth: 20 },
  barPair: { height: 122, flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
  bar: { width: 9, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  entryBar: { backgroundColor: '#15956D' },
  exitBar: { backgroundColor: '#D9565E' },
  chartLabel: { maxWidth: '100%', color: colors.muted, fontSize: 9, marginTop: 6, marginBottom: 5 },
  webChartLabel: { color: '#9BB0CB' },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 58, borderWidth: 1, borderColor: colors.line, backgroundColor: '#FBFCFB', borderRadius: 11, paddingHorizontal: 11, marginTop: 9 },
  webBrandRow: { borderColor: '#223047', backgroundColor: '#0B1220' },
  rank: { minWidth: 29, height: 29, lineHeight: 29, borderRadius: 9, overflow: 'hidden', textAlign: 'center', color: '#A56E17', backgroundColor: '#FFF2D6', fontSize: 10, fontWeight: '800' },
  brandCopy: { flex: 1 },
  brandName: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  webBrandName: { color: '#F8FAFC' },
  brandMeta: { color: colors.muted, fontSize: 10, marginTop: 3 },
  webBrandMeta: { color: '#9BB0CB' },
  brandFootfall: { color: colors.green, fontSize: 13, fontWeight: '800' },
  webBrandFootfall: { color: '#34D399' },
  empty: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center', paddingVertical: 22 },
  webEmpty: { color: '#9BB0CB' },
  stallCard: { marginTop: 12, padding: 12, borderWidth: 1, borderColor: colors.line, borderRadius: 12, backgroundColor: '#FBFCFB' },
  webStallCard: { borderColor: '#223047', backgroundColor: '#0B1220' },
  stallCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  stallCodeBadge: { backgroundColor: colors.mint, borderRadius: 9, paddingHorizontal: 10, paddingVertical: 7 },
  stallCodeText: { color: colors.greenDark, fontSize: 11, fontWeight: '800' },
  stallIdentity: { flex: 1, minWidth: 0 },
  stallName: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  webStallName: { color: '#F8FAFC' },
  stallBrand: { color: colors.muted, fontSize: 11, marginTop: 3 },
  webStallBrand: { color: '#9BB0CB' },
  performanceMetrics: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, paddingTop: 12 },
  performanceMetric: { width: '50%', gap: 4 },
  performanceLabel: { color: colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 0.5 },
  webPerformanceLabel: { color: '#9BB0CB' },
  performanceValue: { fontSize: 16, fontWeight: '800' },
  performanceEntries: { color: colors.green },
  performanceExits: { color: colors.red },
  performanceNet: { color: '#A56E17' },
  performanceOccupancy: { color: colors.ink },
  webPerformanceOccupancy: { color: '#F8FAFC' },
});
