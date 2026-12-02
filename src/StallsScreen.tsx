import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Camera,
  Exhibition,
  MasterStall,
  request,
  Session,
  ShopWithDetails,
  isStallOwnerRole,
} from './api';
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
  const [allCameras, setAllCameras] = useState<Camera[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [actingShopId, setActingShopId] = useState<number | null>(null);
  const [provisioningShopId, setProvisioningShopId] = useState<number | null>(null);

  const isSuperadmin = session.role === 'superadmin';

  const loadShops = useCallback(async (showRefreshIndicator = false) => {
    if (showRefreshIndicator) setRefreshing(true);
    setLoading(true);
    if (!showRefreshIndicator) {
      setMasterStalls([]);
      setShops([]);
    }
    setError('');
    try {
      // 1. Fetch cameras
      try {
        const cams = await request<Camera[]>('/api/v1/cameras', session.access_token);
        setAllCameras(cams);
      } catch {
        setAllCameras([]);
      }

      // 2. Fetch stalls
      if (isSuperadmin) {
        const query = selectedExhibitionId === null ? '' : `?exhibition_id=${selectedExhibitionId}`;
        setMasterStalls(await request<MasterStall[]>(`/api/v1/master/stalls${query}`, session.access_token));
        setShops([]);
      } else {
        let fetchedShops: ShopWithDetails[] = [];
        try {
          fetchedShops = await request<ShopWithDetails[]>('/api/v1/shops', session.access_token);
        } catch {
          fetchedShops = [];
        }

        let masterList: MasterStall[] = [];
        try {
          masterList = await request<MasterStall[]>('/api/v1/master/stalls', session.access_token);
        } catch {
          masterList = [];
        }

        if (fetchedShops.length > 0) {
          setShops(fetchedShops);
          setMasterStalls([]);
        } else if (masterList.length > 0) {
          const filtered = session.brand_id
            ? masterList.filter((s) => s.current_brand_id === session.brand_id)
            : session.shop_id
              ? masterList.filter((s) => s.id === session.shop_id)
              : masterList;
          setMasterStalls(filtered.length > 0 ? filtered : masterList);
          setShops([]);
        } else {
          setShops([]);
          setMasterStalls([]);
        }
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load stalls.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isSuperadmin, selectedExhibitionId, session.access_token, session.brand_id, session.shop_id]);

  useEffect(() => {
    const timer = setTimeout(() => void loadShops(), 0);
    return () => clearTimeout(timer);
  }, [loadShops]);

  const handleProvisionCameras = async (shopId: number, stallName: string) => {
    if (provisioningShopId !== null) return;
    setProvisioningShopId(shopId);
    try {
      await request<unknown>(`/api/v1/shops/${shopId}/provision-default-cameras`, session.access_token, {
        method: 'POST',
      });
      Alert.alert('Cameras Provisioned', `Default Entry and Exit cameras have been configured for ${stallName}.`);
      await loadShops(true);
    } catch (err) {
      Alert.alert('Provisioning Failed', err instanceof Error ? err.message : 'Could not provision cameras for this stall.');
    } finally {
      setProvisioningShopId(null);
    }
  };

  const submitManualEvent = async (shopId: number, eventType: 'ENTRY' | 'EXIT') => {
    if (actingShopId !== null) return;
    setActingShopId(shopId);
    try {
      await request<unknown>(`/api/v1/ingest/shops/${shopId}/manual-event`, session.access_token, {
        method: 'POST',
        body: JSON.stringify({ event_type: eventType, count: 1, notes: 'Manual count from mobile app' }),
      });
      await loadShops(true);
    } catch (actionError) {
      Alert.alert('Action failed', actionError instanceof Error ? actionError.message : 'Could not record manual count.');
    } finally {
      setActingShopId(null);
    }
  };

  const confirmManualEvent = (shopId: number, eventType: 'ENTRY' | 'EXIT') => {
    const eventLabel = eventType === 'ENTRY' ? 'entry' : 'exit';
    Alert.alert(`Record manual ${eventLabel}?`, `Add one ${eventLabel} to this stall's live count.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Record', onPress: () => void submitManualEvent(shopId, eventType) },
    ]);
  };

  const getCamerasForStall = (stallId: number, embeddedCameras?: Camera[]) => {
    const matched = allCameras.filter((c) => c.shop_id === stallId);
    if (matched.length > 0) return matched;
    return embeddedCameras ?? [];
  };

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>{isSuperadmin ? 'VENUE OVERVIEW' : 'STALL DASHBOARD'}</Text>
          <Text style={styles.title}>{isSuperadmin ? 'Shops & Stalls' : 'My Stall'}</Text>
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
      {loading && !masterStalls.length && !shops.length ? (
        <View style={styles.loading}><ActivityIndicator color="#176B52" /><Text style={styles.muted}>Loading stalls…</Text></View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadShops(true)} tintColor="#176B52" />}
        >
          <Text style={styles.summary}>
            {isSuperadmin
              ? `${masterStalls.length} ${masterStalls.length === 1 ? 'stall' : 'stalls'}${selectedExhibitionId === null ? ' across all exhibitions' : ` in ${exhibitions.find((exhibition) => exhibition.id === selectedExhibitionId)?.name ?? 'selected exhibition'}`}`
              : `${masterStalls.length || shops.length} ${(masterStalls.length || shops.length) === 1 ? 'stall' : 'stalls'} assigned to your account`}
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

          {masterStalls.length > 0 ? masterStalls.map((stall) => {
            const occupancy = stall.max_capacity > 0
              ? Math.max(0, Math.min(100, (stall.current_occupancy / stall.max_capacity) * 100))
              : 0;
            const stallCameras = getCamerasForStall(stall.id);
            const onlineCameras = stallCameras.filter((c) => c.status === 'ONLINE').length;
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
                    <Text style={styles.metricValue}>{onlineCameras}/{stallCameras.length}</Text>
                    <Text style={styles.metricLabel}>CAMERAS ONLINE</Text>
                  </View>
                </View>
                <Text style={styles.ownerLine}>
                  {stall.current_brand_name ? `Brand: ${stall.current_brand_name}` : `Hall: ${stall.hall_id ?? 'Not assigned'} · ${stall.is_active ? 'Active' : 'Inactive'}`}
                </Text>

                {/* PROVIDED CAMERAS LIST */}
                <StallCamerasSection
                  cameras={stallCameras}
                  stallId={stall.id}
                  stallName={stall.name}
                  provisioning={provisioningShopId === stall.id}
                  onProvision={handleProvisionCameras}
                />

                {!isSuperadmin ? (
                  <View style={styles.shopActions}>
                    <Pressable
                      accessibilityLabel={`Record one entry for ${stall.name}`}
                      accessibilityRole="button"
                      disabled={actingShopId !== null}
                      onPress={() => confirmManualEvent(stall.id, 'ENTRY')}
                      style={[styles.shopAction, styles.shopEntryAction, actingShopId !== null && styles.shopActionDisabled]}
                    >
                      <Text style={[styles.shopActionText, styles.shopEntryActionText]}>
                        {actingShopId === stall.id ? 'Saving…' : '+1 Entry'}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel={`Record one exit for ${stall.name}`}
                      accessibilityRole="button"
                      disabled={actingShopId !== null}
                      onPress={() => confirmManualEvent(stall.id, 'EXIT')}
                      style={[styles.shopAction, styles.shopExitAction, actingShopId !== null && styles.shopActionDisabled]}
                    >
                      <Text style={[styles.shopActionText, styles.shopExitActionText]}>−1 Exit</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          }) : shops.map((shop) => {
            const occupancy = shop.max_capacity > 0
              ? Math.max(0, Math.min(100, (shop.current_occupancy / shop.max_capacity) * 100))
              : 0;
            const stallCameras = getCamerasForStall(shop.id, shop.cameras);
            const onlineCameras = stallCameras.filter((c) => c.status === 'ONLINE').length;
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
                    <Text style={styles.metricValue}>{onlineCameras}/{stallCameras.length}</Text>
                    <Text style={styles.metricLabel}>CAMERAS ONLINE</Text>
                  </View>
                </View>
                <Text style={styles.ownerLine}>
                  {shop.owners?.length ? `Stall admin${shop.owners.length > 1 ? 's' : ''}: ${shop.owners.map((owner) => owner.full_name).join(', ')}` : 'No stall admin assigned'}
                </Text>

                {/* PROVIDED CAMERAS LIST */}
                <StallCamerasSection
                  cameras={stallCameras}
                  stallId={shop.id}
                  stallName={shop.name}
                  provisioning={provisioningShopId === shop.id}
                  onProvision={handleProvisionCameras}
                />

                {!isSuperadmin ? (
                  <View style={styles.shopActions}>
                    <Pressable
                      accessibilityLabel={`Record one entry for ${shop.name}`}
                      accessibilityRole="button"
                      disabled={actingShopId !== null}
                      onPress={() => confirmManualEvent(shop.id, 'ENTRY')}
                      style={[styles.shopAction, styles.shopEntryAction, actingShopId !== null && styles.shopActionDisabled]}
                    >
                      <Text style={[styles.shopActionText, styles.shopEntryActionText]}>
                        {actingShopId === shop.id ? 'Saving…' : '+1 Entry'}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel={`Record one exit for ${shop.name}`}
                      accessibilityRole="button"
                      disabled={actingShopId !== null}
                      onPress={() => confirmManualEvent(shop.id, 'EXIT')}
                      style={[styles.shopAction, styles.shopExitAction, actingShopId !== null && styles.shopActionDisabled]}
                    >
                      <Text style={[styles.shopActionText, styles.shopExitActionText]}>−1 Exit</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}

          {!masterStalls.length && !shops.length && !error ? (
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>
                {isSuperadmin
                  ? (selectedExhibitionId === null ? 'No stalls yet' : 'No stalls in this exhibition')
                  : 'No stall assigned yet'}
              </Text>
              <Text style={styles.muted}>
                {isSuperadmin
                  ? (selectedExhibitionId === null ? 'Create a stall to start monitoring venue traffic.' : 'Assign stalls to this exhibition to see them here.')
                  : 'Ask your venue administrator to link your account to a stall.'}
              </Text>
              {isSuperadmin ? (
                <Pressable accessibilityRole="button" onPress={onAddStall} style={styles.createButton}>
                  <Text style={styles.createButtonText}>Create a stall</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      )}
    </View>
  );
}

function StallCamerasSection({
  cameras,
  stallId,
  stallName,
  provisioning,
  onProvision,
}: {
  cameras: Camera[];
  stallId: number;
  stallName: string;
  provisioning: boolean;
  onProvision: (stallId: number, stallName: string) => void;
}) {
  return (
    <View style={styles.camerasSection}>
      <View style={styles.camerasSectionHeader}>
        <View style={styles.camerasHeaderLeft}>
          <Text style={styles.camerasSectionTitle}>PROVIDED CAMERAS</Text>
          <View style={styles.camerasCountBadge}>
            <Text style={styles.camerasCountBadgeText}>
              {cameras.length} {cameras.length === 1 ? 'DEVICE' : 'DEVICES'}
            </Text>
          </View>
        </View>
        {cameras.length < 2 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Provision default cameras for ${stallName}`}
            disabled={provisioning}
            onPress={() => onProvision(stallId, stallName)}
            style={[styles.provisionBtn, provisioning && styles.shopActionDisabled]}
          >
            <Text style={styles.provisionBtnText}>
              {provisioning ? 'Provisioning…' : '+ Provision Cameras'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      {cameras.length > 0 ? (
        <View style={styles.cameraList}>
          {cameras.map((camera) => {
            const isOnline = camera.status === 'ONLINE';
            const isEntry = camera.camera_type === 'ENTRY';
            const lastSeenText = camera.last_seen
              ? new Date(camera.last_seen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : 'Never pinged';
            return (
              <View key={camera.id} style={styles.cameraItem}>
                <View style={styles.cameraItemHeader}>
                  <View style={[styles.cameraTypePill, isEntry ? styles.cameraTypeEntry : styles.cameraTypeExit]}>
                    <Text style={[styles.cameraTypePillText, isEntry ? styles.cameraTypeEntryText : styles.cameraTypeExitText]}>
                      {camera.camera_type}
                    </Text>
                  </View>
                  <Text numberOfLines={1} style={styles.cameraItemName}>{camera.name}</Text>
                  <View style={styles.cameraStatusGroup}>
                    <View style={[styles.cameraDot, !isOnline && styles.cameraDotOffline]} />
                    <Text style={[styles.cameraStatusLabel, !isOnline && styles.cameraStatusOffline]}>
                      {camera.status}
                    </Text>
                  </View>
                </View>
                <View style={styles.cameraDetailsRow}>
                  <Text style={styles.cameraDetailText}>
                    IP: <Text style={styles.cameraDetailValue}>{camera.ip_address || 'Not assigned'}</Text>
                  </Text>
                  <Text style={styles.cameraDetailText}>
                    Heartbeat: <Text style={styles.cameraDetailValue}>{lastSeenText}</Text>
                  </Text>
                </View>
              </View>
            );
          })}
        </View>
      ) : (
        <View style={styles.noCamerasRow}>
          <Text style={styles.noCamerasText}>No cameras provided for this stall yet.</Text>
          <Pressable
            accessibilityRole="button"
            disabled={provisioning}
            onPress={() => onProvision(stallId, stallName)}
            style={[styles.provisionInlineBtn, provisioning && styles.shopActionDisabled]}
          >
            <Text style={styles.provisionInlineBtnText}>
              {provisioning ? 'Configuring ESP32-CAMs…' : '⚡ Provision Default Cameras (Entry & Exit)'}
            </Text>
          </Pressable>
        </View>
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
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 16, padding: 15, marginBottom: 13 },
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
  shopActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  shopAction: { minHeight: 36, flexGrow: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 1, paddingHorizontal: 9 },
  shopEntryAction: { backgroundColor: '#E8F4EE', borderColor: '#CDE5D7' },
  shopExitAction: { backgroundColor: '#FFF2EF', borderColor: '#F1D4CE' },
  shopActionText: { fontSize: 10, fontWeight: '800' },
  shopEntryActionText: { color: '#176B52' },
  shopExitActionText: { color: '#9F423A' },
  shopActionDisabled: { opacity: 0.55 },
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

  /* Provided Cameras Styling */
  camerasSection: { marginTop: 12, borderTopWidth: 1, borderTopColor: '#EEF1EF', paddingTop: 10 },
  camerasSectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  camerasHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  camerasSectionTitle: { color: '#52635A', fontSize: 9.5, fontWeight: '800', letterSpacing: 0.8 },
  camerasCountBadge: { backgroundColor: '#E8F4EE', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  camerasCountBadgeText: { color: '#176B52', fontSize: 8.5, fontWeight: '800' },
  provisionBtn: { backgroundColor: '#E8F4EE', borderWidth: 1, borderColor: '#B9DCC9', borderRadius: 7, paddingHorizontal: 8, paddingVertical: 4 },
  provisionBtnText: { color: '#176B52', fontSize: 9.5, fontWeight: '700' },
  cameraList: { gap: 6 },
  cameraItem: { backgroundColor: '#F8FAF9', borderWidth: 1, borderColor: '#E9EFEA', borderRadius: 10, padding: 9 },
  cameraItemHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cameraTypePill: { paddingHorizontal: 6, paddingVertical: 2.5, borderRadius: 5 },
  cameraTypeEntry: { backgroundColor: '#DEF7EC' },
  cameraTypeExit: { backgroundColor: '#FEF08A' },
  cameraTypePillText: { fontSize: 8.5, fontWeight: '800' },
  cameraTypeEntryText: { color: '#03543F' },
  cameraTypeExitText: { color: '#713F12' },
  cameraItemName: { flex: 1, color: '#15221E', fontSize: 12, fontWeight: '700' },
  cameraStatusGroup: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cameraDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#10B981' },
  cameraDotOffline: { backgroundColor: '#DC8A45' },
  cameraStatusLabel: { color: '#10B981', fontSize: 9, fontWeight: '800' },
  cameraStatusOffline: { color: '#DC8A45' },
  cameraDetailsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 5 },
  cameraDetailText: { color: '#8B9890', fontSize: 9.5 },
  cameraDetailValue: { color: '#3A4740', fontWeight: '600' },
  noCamerasRow: { paddingVertical: 8, gap: 6 },
  noCamerasText: { color: '#8B9890', fontSize: 10.5, fontStyle: 'italic' },
  provisionInlineBtn: { alignSelf: 'flex-start', backgroundColor: '#E8F4EE', borderWidth: 1, borderColor: '#B9DCC9', borderRadius: 8, paddingHorizontal: 11, paddingVertical: 7, marginTop: 4 },
  provisionInlineBtnText: { color: '#176B52', fontSize: 10.5, fontWeight: '700' },
});
