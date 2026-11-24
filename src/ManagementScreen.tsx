import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Camera,
  CameraConfig,
  CameraCreate,
  HealthStatus,
  request,
  Session,
  ShopCreate,
  ShopWithDetails,
  ShopUpdate,
  User,
  UserCreate,
  UserRole,
  UserUpdate,
} from './api';
import CustomerManagementScreen from './CustomerManagementScreen';

export type ManagementSection = 'shops' | 'users' | 'cameras' | 'customers';
type Section = ManagementSection;
type FormKind = Exclude<ManagementSection, 'customers'>;

const sections: { id: Section; label: string }[] = [
  { id: 'shops', label: 'Stalls' },
  { id: 'users', label: 'Users' },
  { id: 'cameras', label: 'Cameras' },
  { id: 'customers', label: 'Customers' },
];

export default function ManagementScreen({
  session,
  onClose,
  initialSection = 'shops',
  ownersOnly = false,
  openCreateOnMount = false,
}: {
  session: Session;
  onClose: () => void;
  initialSection?: ManagementSection;
  ownersOnly?: boolean;
  openCreateOnMount?: boolean;
}) {
  const [section, setSection] = useState<Section>(initialSection);
  const [shops, setShops] = useState<ShopWithDetails[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadingForm, setLoadingForm] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');
  const [formKind, setFormKind] = useState<FormKind | null>(
    openCreateOnMount && initialSection !== 'customers' ? initialSection : null,
  );
  const [editingId, setEditingId] = useState<number | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [shopDropdownVisible, setShopDropdownVisible] = useState(false);
  const [autoCreateCameras, setAutoCreateCameras] = useState(true);
  const [activeUser, setActiveUser] = useState(true);
  const [checkingHealth, setCheckingHealth] = useState(false);

  const loadData = useCallback(async (target: Section = section) => {
    if (target === 'customers') return;
    setLoading(true);
    setError('');
    try {
      if (target === 'shops') {
        setShops(await request<ShopWithDetails[]>('/api/v1/shops', session.access_token));
      } else if (target === 'users') {
        const [result, shopList] = await Promise.all([
          request<User[]>(ownersOnly ? '/api/v1/users?role=admin' : '/api/v1/users', session.access_token),
          request<ShopWithDetails[]>('/api/v1/shops', session.access_token),
        ]);
        setUsers(result);
        setShops(shopList);
      } else if (target === 'cameras') {
        const [result, shopList] = await Promise.all([
          request<Camera[]>('/api/v1/cameras', session.access_token),
          request<ShopWithDetails[]>('/api/v1/shops', session.access_token),
        ]);
        setCameras(result);
        setShops(shopList);
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load management data.');
    } finally {
      setLoading(false);
    }
  }, [ownersOnly, section, session.access_token]);

  useEffect(() => {
    const timer = setTimeout(() => void loadData(), 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  const isSuperadmin = session.role === 'superadmin';
  const closeForm = () => {
    setFormKind(null);
    setEditingId(null);
    setFields({});
    setFormError('');
    setShopDropdownVisible(false);
  };
  const setField = (name: string, value: string) => setFields((current) => ({ ...current, [name]: value }));

  const openForm = async (kind: FormKind, id?: number) => {
    setError('');
    setFormError('');
    setEditingId(id ?? null);
    setFormKind(kind);
    setFields({});
    setShopDropdownVisible(false);
    setAutoCreateCameras(true);
    setActiveUser(true);
    if (id === undefined) return;
    setLoadingForm(true);
    try {
      if (kind === 'shops') {
        const shop = await request<ShopWithDetails>(`/api/v1/shops/${id}`, session.access_token);
        setFields({
          name: shop.name,
          stall_code: shop.stall_code,
          description: shop.description ?? '',
          floor_zone: shop.floor_zone,
          max_capacity: String(shop.max_capacity),
        });
      } else if (kind === 'users') {
        const user = await request<User>(`/api/v1/users/${id}`, session.access_token);
        setFields({
          email: user.email,
          full_name: user.full_name,
          role: user.role,
          shop_id: user.shop_id === null ? '' : String(user.shop_id),
        });
        setActiveUser(user.is_active);
      } else {
        const camera = await request<Camera>(`/api/v1/cameras/${id}`, session.access_token);
        setFields({
          name: camera.name,
          camera_type: camera.camera_type,
          shop_id: String(camera.shop_id),
          device_uid: camera.device_uid ?? '',
          status: camera.status,
        });
      }
    } catch (loadError) {
      setFormKind(null);
      setError(loadError instanceof Error ? loadError.message : 'Unable to load this record.');
    } finally {
      setLoadingForm(false);
    }
  };

  const saveForm = async () => {
    if (!formKind) return;
    setSaving(true);
    setFormError('');
    try {
      if (formKind === 'shops') {
        const name = fields.name?.trim();
        const stallCode = fields.stall_code?.trim();
        const capacity = Number(fields.max_capacity || '50');
        if (!name || !stallCode || !Number.isInteger(capacity) || capacity < 0) {
          throw new Error('Enter a stall name, stall code, and valid capacity.');
        }
        if (editingId === null) {
          const body: ShopCreate = {
            name,
            stall_code: stallCode,
            description: fields.description?.trim() || null,
            floor_zone: fields.floor_zone?.trim() || 'Main Hall',
            max_capacity: capacity,
            auto_create_cameras: autoCreateCameras,
          };
          await request<ShopWithDetails>('/api/v1/shops', session.access_token, { method: 'POST', body: JSON.stringify(body) });
        } else {
          const body: ShopUpdate = {
            name,
            stall_code: stallCode,
            description: fields.description?.trim() || null,
            floor_zone: fields.floor_zone?.trim() || 'Main Hall',
            max_capacity: capacity,
          };
          await request<ShopWithDetails>(`/api/v1/shops/${editingId}`, session.access_token, { method: 'PUT', body: JSON.stringify(body) });
        }
      } else if (formKind === 'users') {
        const email = fields.email?.trim();
        const fullName = fields.full_name?.trim();
        const password = fields.password ?? '';
        const shopId = fields.shop_id?.trim() ? Number(fields.shop_id) : null;
        if (!email || !fullName || (editingId === null && !password)) {
          throw new Error('Email, full name, and a password for new users are required.');
        }
        if (shopId !== null && (!Number.isInteger(shopId) || shopId < 1)) {
          throw new Error('Enter a valid stall ID or leave it blank.');
        }
        if (editingId === null) {
          const body: UserCreate = {
            email,
            full_name: fullName,
            password,
            role: ownersOnly ? 'admin' : (fields.role as UserRole | undefined) ?? 'admin',
            is_active: activeUser,
            shop_id: shopId,
          };
          await request<User>('/api/v1/users', session.access_token, { method: 'POST', body: JSON.stringify(body) });
        } else {
          const body: UserUpdate = {
            email,
            full_name: fullName,
            role: ownersOnly ? 'admin' : (fields.role as UserRole | undefined) ?? 'admin',
            is_active: activeUser,
            shop_id: shopId,
          };
          if (password) body.password = password;
          await request<User>(`/api/v1/users/${editingId}`, session.access_token, { method: 'PUT', body: JSON.stringify(body) });
        }
      } else {
        const name = fields.name?.trim();
        const shopId = Number(fields.shop_id);
        if (!name || !Number.isInteger(shopId) || shopId < 1) {
          throw new Error('Enter a camera name and valid stall ID.');
        }
        const cameraType = fields.camera_type === 'EXIT' ? 'EXIT' : 'ENTRY';
        if (editingId === null) {
          const body: CameraCreate = {
            name,
            camera_type: cameraType,
            shop_id: shopId,
            device_uid: fields.device_uid?.trim() || null,
          };
          await request<Camera>('/api/v1/cameras', session.access_token, { method: 'POST', body: JSON.stringify(body) });
        } else {
          await request<Camera>(`/api/v1/cameras/${editingId}`, session.access_token, {
            method: 'PUT',
            body: JSON.stringify({
              name,
              camera_type: cameraType,
              device_uid: fields.device_uid?.trim() || null,
              status: fields.status,
            }),
          });
        }
      }
      closeForm();
      await loadData();
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : 'Could not save changes.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (kind: 'shops' | 'users' | 'cameras', id: number, label: string) => {
    Alert.alert(`Delete ${label}?`, 'This action cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const endpoint = kind === 'shops' ? 'shops' : kind;
          void request<void>(`/api/v1/${endpoint}/${id}`, session.access_token, { method: 'DELETE' })
            .then(() => loadData())
            .catch((deleteError: unknown) => setError(deleteError instanceof Error ? deleteError.message : 'Could not delete this record.'));
        },
      },
    ]);
  };

  const provisionCameras = (shop: ShopWithDetails) => {
    Alert.alert('Provision default cameras?', `Create any missing entry and exit cameras for ${shop.name}.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Provision',
        onPress: () => {
          void request<ShopWithDetails>(`/api/v1/shops/${shop.id}/provision-default-cameras`, session.access_token, { method: 'POST' })
            .then(() => loadData())
            .catch((provisionError: unknown) => setError(provisionError instanceof Error ? provisionError.message : 'Could not provision cameras.'));
        },
      },
    ]);
  };

  const exportShop = async (shop: ShopWithDetails) => {
    try {
      const csv = await request<string>(`/api/v1/analytics/shops/${shop.id}/export`, session.access_token);
      await Share.share({ title: `${shop.stall_code} traffic export`, message: csv });
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Could not export shop traffic.');
    }
  };

  const cameraConfig = async (cameraId: number, regenerate: boolean) => {
    try {
      if (regenerate) {
        await request<Camera>(`/api/v1/cameras/${cameraId}/regenerate-token`, session.access_token, { method: 'POST' });
      }
      const config = await request<CameraConfig>(`/api/v1/cameras/${cameraId}/config`, session.access_token);
      await Share.share({ title: `${config.camera_name} configuration`, message: config.suggested_esp32_snippet });
    } catch (configError) {
      setError(configError instanceof Error ? configError.message : 'Could not load camera configuration.');
    }
  };

  const checkHealth = async () => {
    setCheckingHealth(true);
    try {
      const result = await request<HealthStatus>('/health');
      Alert.alert('API connection', `${result.status} · ${result.app} · v${result.version}`);
    } catch (healthError) {
      Alert.alert('API unavailable', healthError instanceof Error ? healthError.message : 'Could not reach the API.');
    } finally {
      setCheckingHealth(false);
    }
  };

  const renderShop = (shop: ShopWithDetails) => (
    <View key={shop.id} style={styles.card}>
      <Text style={styles.cardTitle}>{shop.name}</Text>
      <Text style={styles.muted}>{shop.stall_code} · {shop.floor_zone} · Capacity {shop.max_capacity}</Text>
      <Text style={styles.muted}>Owners: {shop.owners.map((owner) => owner.full_name).join(', ') || 'None'}</Text>
      <View style={styles.actions}>
        <Action label="Edit" onPress={() => void openForm('shops', shop.id)} />
        {isSuperadmin ? <Action label="Export CSV" onPress={() => void exportShop(shop)} /> : null}
        {isSuperadmin ? <Action label="Provision cameras" onPress={() => provisionCameras(shop)} /> : null}
        {isSuperadmin ? <Action label="Delete" danger onPress={() => confirmDelete('shops', shop.id, shop.name)} /> : null}
      </View>
    </View>
  );

  const renderUser = (user: User) => (
    <View key={user.id} style={styles.card}>
      <Text style={styles.cardTitle}>{user.full_name}</Text>
      <Text style={styles.muted}>{user.email} · {user.role} · {user.is_active ? 'Active' : 'Inactive'}</Text>
      <Text style={styles.muted}>Stall: {shops.find((shop) => shop.id === user.shop_id)?.name ?? (user.shop_id ? `#${user.shop_id}` : 'None')}</Text>
      <View style={styles.actions}>
        <Action label="Edit" onPress={() => void openForm('users', user.id)} />
        <Action label="Delete" danger onPress={() => confirmDelete('users', user.id, user.full_name)} />
      </View>
    </View>
  );

  const renderCamera = (camera: Camera) => (
    <View key={camera.id} style={styles.card}>
      <Text style={styles.cardTitle}>{camera.name}</Text>
      <Text style={styles.muted}>{camera.camera_type} · {camera.status} · {shops.find((shop) => shop.id === camera.shop_id)?.name ?? `Stall #${camera.shop_id}`}</Text>
      <Text style={styles.muted}>Device: {camera.device_uid || 'Not set'} · Last seen: {camera.last_seen ? new Date(camera.last_seen).toLocaleString() : 'Never'}</Text>
      <View style={styles.actions}>
        {isSuperadmin ? <Action label="Edit" onPress={() => void openForm('cameras', camera.id)} /> : null}
        {isSuperadmin ? <Action label="ESP32 config" onPress={() => void cameraConfig(camera.id, false)} /> : null}
        {isSuperadmin ? <Action label="Regenerate token" onPress={() => {
          Alert.alert('Regenerate camera token?', 'The existing device token will stop working.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Regenerate', style: 'destructive', onPress: () => void cameraConfig(camera.id, true) },
          ]);
        }} /> : null}
        {isSuperadmin ? <Action label="Delete" danger onPress={() => confirmDelete('cameras', camera.id, camera.name)} /> : null}
      </View>
    </View>
  );

  const formTitle = `${editingId === null ? 'Add' : 'Edit'} ${formKind === 'shops' ? 'stall' : formKind === 'users' ? ownersOnly ? 'owner' : 'user' : 'camera'}`;
  const selectedShop = shops.find((shop) => shop.id === Number(fields.shop_id));
  const field = (name: string, label: string, options: { keyboardType?: 'default' | 'numeric' | 'email-address'; secureTextEntry?: boolean; optional?: boolean } = {}) => (
    <View key={name} style={styles.fieldGroup}>
      <Text style={styles.fieldLabel}>{label}{options.optional ? ' (optional)' : ''}</Text>
      <TextInput
        autoCapitalize={name === 'email' || name === 'password' ? 'none' : 'sentences'}
        keyboardType={options.keyboardType ?? 'default'}
        onChangeText={(value) => setField(name, value)}
        placeholder={label}
        secureTextEntry={options.secureTextEntry}
        style={styles.input}
        value={fields[name] ?? ''}
      />
    </View>
  );

  return (
    <View style={styles.root}>
      <View style={styles.header}>
        <View style={styles.headerText}>
          <Text style={styles.eyebrow}>EXHIBITVISION</Text>
          <Text style={styles.title}>Management</Text>
        </View>
        <Action label="Close" onPress={onClose} />
      </View>
      <View style={styles.sectionRow}>
        {sections.map((item) => {
          const visible = ownersOnly
            ? item.id === 'users'
            : item.id === 'shops' || isSuperadmin;
          if (!visible) return null;
          return (
            <Pressable
              key={item.id}
              onPress={() => { setError(''); setSection(item.id); }}
              style={[styles.sectionButton, section === item.id && styles.sectionButtonActive]}
            >
              <Text style={[styles.sectionText, section === item.id && styles.sectionTextActive]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.toolbar}>
        <Text style={styles.sectionTitle}>
          {section === 'shops' ? 'Stalls' : section === 'users' ? ownersOnly ? 'Owners' : 'Users' : section === 'customers' ? 'Customer accounts' : 'Cameras'}
        </Text>
        <View style={styles.actions}>
          {!ownersOnly ? <Action label={checkingHealth ? 'Checking…' : 'API status'} disabled={checkingHealth} onPress={() => void checkHealth()} /> : null}
          {isSuperadmin && section !== 'customers' ? (
            <Action
              label={`Add ${section === 'shops' ? 'stall' : section === 'users' ? ownersOnly ? 'owner' : 'user' : 'camera'}`}
              onPress={() => void openForm(section)}
            />
          ) : null}
        </View>
      </View>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {section === 'customers' ? (
        <CustomerManagementScreen session={session} />
      ) : loading ? (
        <View style={styles.loading}><ActivityIndicator color="#176B52" /><Text style={styles.muted}>Loading…</Text></View>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {section === 'shops' ? shops.map(renderShop) : null}
          {section === 'users' ? users.map(renderUser) : null}
          {section === 'cameras' ? cameras.map(renderCamera) : null}
          {((section === 'shops' && shops.length === 0) || (section === 'users' && users.length === 0) || (section === 'cameras' && cameras.length === 0)) && !error ? (
            <Text style={styles.muted}>Nothing to show yet.</Text>
          ) : null}
        </ScrollView>
      )}
      <Modal animationType="slide" onRequestClose={closeForm} transparent visible={formKind !== null}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.title}>{formTitle}</Text>
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.formScroll}>
              {formKind === 'shops' ? (
                <>
                  {field('name', 'Stall name')}
                  {field('stall_code', 'Stall code')}
                  {field('description', 'Description', { optional: true })}
                  {field('floor_zone', 'Floor / zone')}
                  {field('max_capacity', 'Maximum capacity', { keyboardType: 'numeric' })}
                  {editingId === null ? (
                    <Toggle label="Create default entry and exit cameras" value={autoCreateCameras} onChange={setAutoCreateCameras} />
                  ) : null}
                </>
              ) : null}
              {formKind === 'users' ? (
                <>
                  {field('full_name', 'Full name')}
                  {field('email', 'Email address', { keyboardType: 'email-address' })}
                  {field('password', editingId === null ? 'Password' : 'New password', { secureTextEntry: true, optional: editingId !== null })}
                  {!ownersOnly ? (
                    <>
                      <Text style={styles.fieldLabel}>Role</Text>
                      <View style={styles.actions}>
                        <Action label="Stall owner" active={(fields.role ?? 'admin') === 'admin'} onPress={() => setField('role', 'admin')} />
                        <Action label="Superadmin" active={fields.role === 'superadmin'} onPress={() => setField('role', 'superadmin')} />
                      </View>
                    </>
                  ) : null}
                  <Text style={styles.fieldLabel}>Stall assignment (optional)</Text>
                  <Pressable
                    accessibilityLabel="Choose a stall for this user"
                    accessibilityRole="button"
                    onPress={() => setShopDropdownVisible((visible) => !visible)}
                    style={styles.dropdownTrigger}
                  >
                    <Text numberOfLines={1} style={styles.dropdownValue}>
                      {fields.shop_id
                        ? selectedShop ? `${selectedShop.name} · ${selectedShop.stall_code}` : `Stall #${fields.shop_id}`
                        : 'No stall assigned'}
                    </Text>
                    <Text style={styles.dropdownArrow}>{shopDropdownVisible ? '⌃' : '⌄'}</Text>
                  </Pressable>
                  {shopDropdownVisible ? (
                    <View style={styles.dropdownMenu}>
                      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.dropdownList}>
                        <Pressable
                          onPress={() => {
                            setField('shop_id', '');
                            setShopDropdownVisible(false);
                          }}
                          style={styles.dropdownOption}
                        >
                          <Text style={styles.dropdownOptionText}>No stall assigned</Text>
                        </Pressable>
                        {shops.map((shop) => (
                          <Pressable
                            key={shop.id}
                            onPress={() => {
                              setField('shop_id', String(shop.id));
                              setShopDropdownVisible(false);
                            }}
                            style={styles.dropdownOption}
                          >
                            <Text numberOfLines={1} style={styles.dropdownOptionText}>
                              {shop.name} · {shop.stall_code} · #{shop.id}
                            </Text>
                          </Pressable>
                        ))}
                        {!shops.length ? <Text style={styles.helper}>No stalls available.</Text> : null}
                      </ScrollView>
                    </View>
                  ) : null}
                  <Toggle label="Account active" value={activeUser} onChange={setActiveUser} />
                </>
              ) : null}
              {formKind === 'cameras' ? (
                <>
                  {field('name', 'Camera name')}
                  <Text style={styles.fieldLabel}>Camera direction</Text>
                  <View style={styles.actions}>
                    <Action label="Entry" active={(fields.camera_type ?? 'ENTRY') === 'ENTRY'} onPress={() => setField('camera_type', 'ENTRY')} />
                    <Action label="Exit" active={fields.camera_type === 'EXIT'} onPress={() => setField('camera_type', 'EXIT')} />
                  </View>
                  {field('shop_id', 'Stall ID', { keyboardType: 'numeric' })}
                  {field('device_uid', 'Device UID', { optional: true })}
                  {editingId !== null ? (
                    <>
                      <Text style={styles.fieldLabel}>Status</Text>
                      <View style={styles.actions}>
                        {(['ONLINE', 'OFFLINE', 'ERROR'] as const).map((status) => (
                          <Action key={status} label={status} active={(fields.status ?? 'OFFLINE') === status} onPress={() => setField('status', status)} />
                        ))}
                      </View>
                    </>
                  ) : null}
                  <Text style={styles.helper}>Available stalls: {shops.map((shop) => `${shop.id} ${shop.stall_code}`).join(' · ') || 'none'}</Text>
                </>
              ) : null}
            </ScrollView>
            {formError ? <Text style={styles.error}>{formError}</Text> : null}
            <View style={styles.modalActions}>
              <Action label="Cancel" onPress={closeForm} />
              <Action label={loadingForm ? 'Loading…' : saving ? 'Saving…' : 'Save'} disabled={saving || loadingForm} active onPress={() => void saveForm()} />
            </View>
            {saving || loadingForm ? <ActivityIndicator color="#176B52" style={styles.saving} /> : null}
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Action({
  label,
  onPress,
  active = false,
  danger = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  active?: boolean;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable disabled={disabled} onPress={onPress} style={[styles.action, active && styles.actionActive, danger && styles.actionDanger, disabled && styles.disabled]}>
      <Text style={[styles.actionText, active && styles.actionTextActive, danger && styles.actionTextDanger]}>{label}</Text>
    </Pressable>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  return <Action label={`${value ? '✓' : '○'} ${label}`} active={value} onPress={() => onChange(!value)} />;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F5F7F4', paddingHorizontal: 18, paddingTop: 16 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 15 , marginTop:40},
  headerText: { flex: 1 },
  eyebrow: { color: '#176B52', fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: '#15221E', fontSize: 23, fontWeight: '700', marginTop: 3 },
  sectionRow: { flexDirection: 'row', gap: 8, marginBottom: 17 },
  sectionButton: { backgroundColor: '#E8F4EE', borderRadius: 9, paddingHorizontal: 14, paddingVertical: 9 },
  sectionButtonActive: { backgroundColor: '#176B52' },
  sectionText: { color: '#176B52', fontSize: 12, fontWeight: '700' },
  sectionTextActive: { color: '#FFFFFF' },
  toolbar: { marginBottom: 10 },
  sectionTitle: { color: '#15221E', fontSize: 17, fontWeight: '700', marginBottom: 8 },
  list: { paddingBottom: 22 },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 14, padding: 14, marginBottom: 10 },
  cardTitle: { color: '#15221E', fontSize: 14, fontWeight: '700', marginBottom: 4 },
  muted: { color: '#718078', fontSize: 11, lineHeight: 17, marginTop: 2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 10 },
  action: { borderWidth: 1, borderColor: '#DDE5DF', borderRadius: 9, paddingHorizontal: 10, paddingVertical: 8, alignItems: 'center', justifyContent: 'center' },
  actionActive: { backgroundColor: '#176B52', borderColor: '#176B52', },
  actionDanger: { borderColor: '#F1D4CE', backgroundColor: '#FFF2EF' },
  actionText: { color: '#52635A', fontSize: 10, fontWeight: '700' },
  actionTextActive: { color: '#FFFFFF' },
  actionTextDanger: { color: '#9F423A' },
  disabled: { opacity: 0.55 },
  error: { color: '#9F423A', backgroundColor: '#FFF2EF', borderRadius: 10, padding: 10, marginBottom: 10, fontSize: 12 },
  loading: { alignItems: 'center', justifyContent: 'center', padding: 28, gap: 8 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.42)' },
  modalCard: { maxHeight: '90%', backgroundColor: '#F5F7F4', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 28 },
  formScroll: { marginTop: 10 },
  fieldGroup: { marginBottom: 12 },
  fieldLabel: { color: '#52635A', fontSize: 11, fontWeight: '700', marginBottom: 6, marginTop: 8 },
  input: { backgroundColor: '#FFFFFF', color: '#15221E', borderWidth: 1, borderColor: '#DDE5DF', borderRadius: 10, minHeight: 44, paddingHorizontal: 12, fontSize: 13 },
  dropdownTrigger: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE5DF', borderRadius: 10, paddingHorizontal: 12 },
  dropdownValue: { flex: 1, color: '#15221E', fontSize: 13 },
  dropdownArrow: { color: '#176B52', fontSize: 16, marginLeft: 8 },
  dropdownMenu: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE5DF', borderRadius: 10, marginTop: 5, overflow: 'hidden' },
  dropdownList: { maxHeight: 180 },
  dropdownOption: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: '#EEF1EF' },
  dropdownOptionText: { color: '#15221E', fontSize: 12 },
  helper: { color: '#718078', fontSize: 10, marginTop: 20 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 9, marginTop: 14 },
  saving: { marginTop: 10 },
});
