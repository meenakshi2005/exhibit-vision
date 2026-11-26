import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Exhibition, MasterStall, request, Session, ShopWithDetails } from './api';
import ExhibitionPicker from './ExhibitionPicker';

export default function StallsScreen({
  session,
  exhibitions,
  selectedExhibitionId,
  onSelectExhibition,
  onManage,
  onManageOwners,
  onAddStall,
}: {
  session: Session;
  exhibitions: Exhibition[];
  selectedExhibitionId: number | null;
  onSelectExhibition: (exhibitionId: number | null) => void;
  onManage: () => void;
  onManageOwners: () => void;
  onAddStall: () => void;
}) {
  const [shops, setShops] = useState<ShopWithDetails[]>([]);
  const [masterStalls, setMasterStalls] = useState<MasterStall[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const isSuperadmin = session.role === 'superadmin';

  const loadShops = useCallback(async (showRefreshIndicator = false) => {
    if (showRefreshIndicator) setRefreshing(true);
    setLoading(true);
    if (!showRefreshIndicator) {
      if (isSuperadmin) setMasterStalls([]);
      else setShops([]);
    }
    setError('');
    try {
      if (isSuperadmin) {
        const query = selectedExhibitionId === null ? '' : `?exhibition_id=${selectedExhibitionId}`;
        setMasterStalls(await request<MasterStall[]>(`/api/v1/master/stalls${query}`, session.access_token));
        setShops([]);
      } else {
        setShops(await request<ShopWithDetails[]>('/api/v1/shops', session.access_token));
        setMasterStalls([]);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load stalls.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isSuperadmin, selectedExhibitionId, session.access_token]);

  useEffect(() => {
    const timer = setTimeout(() => void loadShops(), 0);
    return () => clearTimeout(timer);
  }, [loadShops]);

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>VENUE OVERVIEW</Text>
          <Text style={styles.title}>Shops &amp; Stalls</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Manage shops and stalls"
          onPress={onManage}
          style={styles.manageButton}
        >
          <Text style={styles.manageButtonText}>Manage</Text>
        </Pressable>
      </View>
      {isSuperadmin ? (
        <ExhibitionPicker
          exhibitions={exhibitions}
          selectedId={selectedExhibitionId}
          onSelect={onSelectExhibition}
        />
      ) : null}
      {error ? (
        <View style={styles.errorCard}>
          <Text style={styles.errorTitle}>Could not load stalls</Text>
          <Text style={styles.errorText}>{error}</Text>
          <Pressable onPress={() => void loadShops(true)}><Text style={styles.retry}>Try again</Text></Pressable>
        </View>
      ) : null}
      {loading && !(isSuperadmin ? masterStalls.length : shops.length) ? (
        <View style={styles.loading}><ActivityIndicator color="#176B52" /><Text style={styles.muted}>Loading stalls…</Text></View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadShops(true)} tintColor="#176B52" />}
        >
          <Text style={styles.summary}>
            {isSuperadmin
              ? `${masterStalls.length} ${masterStalls.length === 1 ? 'stall' : 'stalls'}${selectedExhibitionId === null ? ' across all exhibitions' : ` in ${exhibitions.find((exhibition) => exhibition.id === selectedExhibitionId)?.name ?? 'selected exhibition'}`}`
              : `${shops.length} ${shops.length === 1 ? 'stall' : 'stalls'} in your venue`}
          </Text>
          {isSuperadmin ? (
            <View style={styles.quickActions}>
              <Pressable accessibilityRole="button" onPress={onManageOwners} style={styles.quickAction}>
                <Text style={styles.quickActionText}>Manage owners</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={onAddStall} style={[styles.quickAction, styles.addAction]}>
                <Text style={[styles.quickActionText, styles.addActionText]}>+ Add stall</Text>
              </Pressable>
            </View>
          ) : null}
          {isSuperadmin ? masterStalls.map((stall) => {
            const occupancy = stall.max_capacity > 0
              ? Math.max(0, Math.min(100, stall.current_occupancy / stall.max_capacity * 100))
              : 0;
            return (
              <View key={stall.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <View style={styles.cardName}>
                    <Text style={styles.shopName}>{stall.name}</Text>
                    <Text style={styles.shopMeta}>{stall.stall_code} · {stall.floor_zone}</Text>
                  </View>
                  <View style={styles.capacityPill}>
                    <Text style={styles.capacityText}>{Math.round(occupancy)}%</Text>
                  </View>
                </View>
                <View style={styles.occupancyRow}>
                  <Text style={styles.occupancyLabel}>OCCUPANCY</Text>
                  <Text style={styles.occupancyValue}>{stall.current_occupancy} / {stall.max_capacity}</Text>
                </View>
                <View style={styles.track}><View style={[styles.fill, { width: `${occupancy}%` }]} /></View>
                <View style={styles.metrics}>
                  <View style={styles.metric}>
                    <Text style={styles.metricValue}>{stall.total_entries}</Text>
                    <Text style={styles.metricLabel}>ENTRIES</Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={styles.metricValue}>{stall.total_exits}</Text>
                    <Text style={styles.metricLabel}>EXITS</Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={styles.metricValue}>{stall.unique_visitors_count}</Text>
                    <Text style={styles.metricLabel}>UNIQUE VISITORS</Text>
                  </View>
                </View>
                <Text style={styles.ownerLine}>
                  {stall.current_brand_name ? `Brand: ${stall.current_brand_name}` : `Hall: ${stall.hall_id ?? 'Not assigned'} · ${stall.is_active ? 'Active' : 'Inactive'}`}
                </Text>
              </View>
            );
          }) : shops.map((shop) => {
            const occupancy = shop.max_capacity > 0
              ? Math.max(0, Math.min(100, shop.current_occupancy / shop.max_capacity * 100))
              : 0;
            const onlineCameras = shop.cameras.filter((camera) => camera.status === 'ONLINE').length;
            return (
              <View key={shop.id} style={styles.card}>
                <View style={styles.cardHeader}>
                  <View style={styles.cardName}>
                    <Text style={styles.shopName}>{shop.name}</Text>
                    <Text style={styles.shopMeta}>{shop.stall_code} · {shop.floor_zone}</Text>
                  </View>
                  <View style={styles.capacityPill}>
                    <Text style={styles.capacityText}>{Math.round(occupancy)}%</Text>
                  </View>
                </View>
                <View style={styles.occupancyRow}>
                  <Text style={styles.occupancyLabel}>OCCUPANCY</Text>
                  <Text style={styles.occupancyValue}>{shop.current_occupancy} / {shop.max_capacity}</Text>
                </View>
                <View style={styles.track}><View style={[styles.fill, { width: `${occupancy}%` }]} /></View>
                <View style={styles.metrics}>
                  <View style={styles.metric}>
                    <Text style={styles.metricValue}>{shop.total_entries}</Text>
                    <Text style={styles.metricLabel}>ENTRIES</Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={styles.metricValue}>{shop.total_exits}</Text>
                    <Text style={styles.metricLabel}>EXITS</Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={styles.metricValue}>{onlineCameras}/{shop.cameras.length}</Text>
                    <Text style={styles.metricLabel}>CAMERAS ONLINE</Text>
                  </View>
                </View>
                <Text style={styles.ownerLine}>
                  {shop.owners.length ? `Owner${shop.owners.length > 1 ? 's' : ''}: ${shop.owners.map((owner) => owner.full_name).join(', ')}` : 'No stall owner assigned'}
                </Text>
              </View>
            );
          })}
          {!masterStalls.length && !error && isSuperadmin ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>{selectedExhibitionId === null ? 'No stalls yet' : 'No stalls in this exhibition'}</Text>
              <Text style={styles.muted}>
                {selectedExhibitionId === null
                  ? 'Create a stall to start monitoring venue traffic.'
                  : 'Assign stalls to this exhibition to see them here.'}
              </Text>
              <Pressable accessibilityRole="button" onPress={onAddStall} style={styles.createButton}>
                <Text style={styles.createButtonText}>Create a stall</Text>
              </Pressable>
            </View>
          ) : null}
          {!shops.length && !error && !isSuperadmin ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>No stall assigned yet</Text>
              <Text style={styles.muted}>Ask your venue administrator to assign a stall to your account.</Text>
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F5F7F4', paddingHorizontal: 20, paddingTop: 40 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 15 },
  headerCopy: { flex: 1 },
  eyebrow: { color: '#176B52', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: '#15221E', fontSize: 25, fontWeight: '700', marginTop: 3 },
  manageButton: { backgroundColor: '#E8F4EE', borderRadius: 10, paddingHorizontal: 13, paddingVertical: 9 },
  manageButtonText: { color: '#176B52', fontSize: 11, fontWeight: '700' },
  list: { paddingBottom: 24 },
  summary: { color: '#718078', fontSize: 12, marginBottom: 11 },
  quickActions: { flexDirection: 'row', gap: 9, marginBottom: 12 },
  quickAction: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: '#CDE5D7', backgroundColor: '#E8F4EE', paddingVertical: 11 },
  quickActionText: { color: '#176B52', fontSize: 11, fontWeight: '700' },
  addAction: { backgroundColor: '#176B52', borderColor: '#176B52' },
  addActionText: { color: '#FFFFFF' },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 16, padding: 15, marginBottom: 11 },
  cardHeader: { flexDirection: 'row', alignItems: 'center' },
  cardName: { flex: 1 },
  shopName: { color: '#15221E', fontSize: 15, fontWeight: '700' },
  shopMeta: { color: '#718078', fontSize: 11, marginTop: 4 },
  capacityPill: { backgroundColor: '#E8F4EE', borderRadius: 9, paddingHorizontal: 10, paddingVertical: 6 },
  capacityText: { color: '#176B52', fontSize: 11, fontWeight: '800' },
  occupancyRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 },
  occupancyLabel: { color: '#718078', fontSize: 9, fontWeight: '800', letterSpacing: 0.8 },
  occupancyValue: { color: '#15221E', fontSize: 11, fontWeight: '700' },
  track: { height: 6, backgroundColor: '#E8F4EE', borderRadius: 4, overflow: 'hidden', marginTop: 7 },
  fill: { height: 6, backgroundColor: '#176B52', borderRadius: 4 },
  metrics: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 },
  metric: { flex: 1 },
  metricValue: { color: '#15221E', fontSize: 15, fontWeight: '700' },
  metricLabel: { color: '#8B9890', fontSize: 8, fontWeight: '800', marginTop: 4 },
  ownerLine: { color: '#718078', fontSize: 10, borderTopWidth: 1, borderTopColor: '#EEF1EF', marginTop: 13, paddingTop: 10 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 9 },
  muted: { color: '#718078', fontSize: 12 },
  errorCard: { backgroundColor: '#FFF2EF', borderWidth: 1, borderColor: '#F1D4CE', borderRadius: 12, padding: 12, marginBottom: 10 },
  errorTitle: { color: '#9F423A', fontSize: 12, fontWeight: '700' },
  errorText: { color: '#8A5E59', fontSize: 11, marginTop: 4 },
  retry: { color: '#176B52', fontSize: 11, fontWeight: '700', marginTop: 8 },
  empty: { alignItems: 'center', padding: 24, backgroundColor: '#FFFFFF', borderRadius: 15, borderWidth: 1, borderColor: '#E6EBE7' },
  emptyTitle: { color: '#15221E', fontSize: 14, fontWeight: '700', marginBottom: 6 },
  createButton: { backgroundColor: '#176B52', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 10, marginTop: 14 },
  createButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
});
