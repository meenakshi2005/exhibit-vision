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
  Brand,
  Exhibition,
  Exhibitor,
  Hall,
  HealthStatus,
  MasterStall,
  request,
  Session,
  ShopCreate,
  ShopWithDetails,
  ShopUpdate,
  User,
  UserCreate,
  UserRole,
  UserUpdate,
  Venue,
} from './api';
import CustomerManagementScreen from './CustomerManagementScreen';

export type ManagementSection =
  | 'exhibitions'
  | 'venues'
  | 'halls'
  | 'master-stalls'
  | 'brands'
  | 'exhibitors'
  | 'shops'
  | 'users'
  | 'cameras'
  | 'customers';
type Section = ManagementSection;
type FormKind = Exclude<ManagementSection, 'customers'>;

const sections: { id: Section; label: string }[] = [
  { id: 'exhibitions', label: 'Exhibitions' },
  { id: 'venues', label: 'Venues' },
  { id: 'halls', label: 'Halls' },
  { id: 'master-stalls', label: 'Stalls' },
  { id: 'brands', label: 'Brands' },
  { id: 'exhibitors', label: 'Exhibitors' },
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
  const [exhibitions, setExhibitions] = useState<Exhibition[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [halls, setHalls] = useState<Hall[]>([]);
  const [masterStalls, setMasterStalls] = useState<MasterStall[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [exhibitors, setExhibitors] = useState<Exhibitor[]>([]);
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
      if (target === 'exhibitions') {
        setExhibitions(await request<Exhibition[]>('/api/v1/exhibitions/', session.access_token));
      } else if (target === 'venues') {
        setVenues(await request<Venue[]>('/api/v1/master/venues', session.access_token));
      } else if (target === 'halls') {
        setHalls(await request<Hall[]>('/api/v1/master/halls', session.access_token));
      } else if (target === 'master-stalls') {
        setMasterStalls(await request<MasterStall[]>('/api/v1/master/stalls', session.access_token));
      } else if (target === 'brands') {
        setBrands(await request<Brand[]>('/api/v1/master/brands', session.access_token));
      } else if (target === 'exhibitors') {
        setExhibitors(await request<Exhibitor[]>('/api/v1/master/exhibitors', session.access_token));
      } else if (target === 'shops') {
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
      if (kind === 'exhibitions') {
        const exhibition = await request<Exhibition>(`/api/v1/exhibitions/${id}`, session.access_token);
        setFields({
          exhibition_id: exhibition.exhibition_id,
          name: exhibition.name,
          venue_id: String(exhibition.venue_id),
          theme: exhibition.theme ?? '',
          description: exhibition.description ?? '',
          start_date: exhibition.start_date,
          end_date: exhibition.end_date,
          status: exhibition.status,
          banner_url: exhibition.banner_url ?? '',
          expected_visitors: String(exhibition.expected_visitors ?? 10000),
        });
        setActiveUser(exhibition.is_active);
      } else if (kind === 'venues') {
        const venue = await request<Venue>(`/api/v1/master/venues/${id}`, session.access_token);
        setFields({
          venue_code: venue.venue_code,
          name: venue.name,
          address: venue.address ?? '',
          city: venue.city,
          state: venue.state ?? '',
          country: venue.country,
          total_area_sqft: venue.total_area_sqft == null ? '' : String(venue.total_area_sqft),
          contact_person: venue.contact_person ?? '',
          contact_email: venue.contact_email ?? '',
          contact_phone: venue.contact_phone ?? '',
        });
        setActiveUser(venue.is_active);
      } else if (kind === 'halls') {
        const hall = await request<Hall>(`/api/v1/master/halls/${id}`, session.access_token);
        setFields({
          venue_id: String(hall.venue_id),
          hall_code: hall.hall_code,
          name: hall.name,
          floor_number: String(hall.floor_number),
          dimensions: hall.dimensions ?? '',
          max_capacity: String(hall.max_capacity),
        });
        setActiveUser(hall.is_active);
      } else if (kind === 'master-stalls') {
        const stall = await request<MasterStall>(`/api/v1/master/stalls/${id}`, session.access_token);
        setFields({
          stall_code: stall.stall_code,
          name: stall.name,
          hall_id: stall.hall_id == null ? '' : String(stall.hall_id),
          floor_zone: stall.floor_zone,
          dimensions: stall.dimensions ?? '',
          max_capacity: String(stall.max_capacity),
        });
        setActiveUser(stall.is_active);
      } else if (kind === 'brands') {
        const brand = await request<Brand>(`/api/v1/master/brands/${id}`, session.access_token);
        setFields({
          brand_code: brand.brand_code,
          name: brand.name,
          logo_url: brand.logo_url ?? '',
          industry: brand.industry ?? '',
          website: brand.website ?? '',
          contact_email: brand.contact_email ?? '',
          contact_phone: brand.contact_phone ?? '',
          description: brand.description ?? '',
        });
        setActiveUser(brand.is_active);
      } else if (kind === 'exhibitors') {
        const exhibitor = await request<Exhibitor>(`/api/v1/master/exhibitors/${id}`, session.access_token);
        setFields({
          exhibitor_code: exhibitor.exhibitor_code,
          company_name: exhibitor.company_name,
          contact_person: exhibitor.contact_person ?? '',
          email: exhibitor.email,
          phone: exhibitor.phone ?? '',
          address: exhibitor.address ?? '',
          city: exhibitor.city ?? '',
          country: exhibitor.country,
        });
        setActiveUser(exhibitor.is_active);
      } else if (kind === 'shops') {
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
      if (formKind === 'exhibitions') {
        const exhibitionId = fields.exhibition_id?.trim();
        const name = fields.name?.trim();
        const venueId = Number(fields.venue_id);
        if (!name || (editingId === null && !exhibitionId) || !Number.isInteger(venueId) || venueId < 1) {
          throw new Error('Exhibition name and a valid venue are required.');
        }
        if (!fields.start_date?.trim() || !fields.end_date?.trim()) {
          throw new Error('Start and end dates are required.');
        }
        const body = {
          ...(editingId === null ? { exhibition_id: exhibitionId } : {}),
          name,
          venue_id: venueId,
          theme: fields.theme?.trim() || null,
          description: fields.description?.trim() || null,
          start_date: fields.start_date.trim(),
          end_date: fields.end_date.trim(),
          status: fields.status || 'ACTIVE',
          banner_url: fields.banner_url?.trim() || null,
          expected_visitors: Number(fields.expected_visitors || '10000'),
          is_active: activeUser,
        };
        await request<Exhibition>(
          editingId === null ? '/api/v1/exhibitions/' : `/api/v1/exhibitions/${editingId}`,
          session.access_token,
          { method: editingId === null ? 'POST' : 'PUT', body: JSON.stringify(body) },
        );
      } else if (formKind === 'venues') {
        const venueCode = fields.venue_code?.trim();
        const name = fields.name?.trim();
        if (!venueCode || !name) throw new Error('Venue code and name are required.');
        const body = {
          venue_code: venueCode, name,
          address: fields.address?.trim() || null,
          city: fields.city?.trim() || 'New Delhi',
          state: fields.state?.trim() || null,
          country: fields.country?.trim() || 'India',
          total_area_sqft: fields.total_area_sqft?.trim() ? Number(fields.total_area_sqft) : 0,
          contact_person: fields.contact_person?.trim() || null,
          contact_email: fields.contact_email?.trim() || null,
          contact_phone: fields.contact_phone?.trim() || null,
          is_active: activeUser,
        };
        await request<Venue>(editingId === null ? '/api/v1/master/venues' : `/api/v1/master/venues/${editingId}`, session.access_token, { method: editingId === null ? 'POST' : 'PUT', body: JSON.stringify(body) });
      } else if (formKind === 'halls') {
        const venueId = Number(fields.venue_id);
        const hallCode = fields.hall_code?.trim();
        const name = fields.name?.trim();
        if (!Number.isInteger(venueId) || venueId < 1 || !hallCode || !name) throw new Error('Venue, hall code, and hall name are required.');
        const body = {
          venue_id: venueId, hall_code: hallCode, name,
          floor_number: Number(fields.floor_number || '1'),
          dimensions: fields.dimensions?.trim() || null,
          max_capacity: Number(fields.max_capacity || '1000'),
          is_active: activeUser,
        };
        await request<Hall>(editingId === null ? '/api/v1/master/halls' : `/api/v1/master/halls/${editingId}`, session.access_token, { method: editingId === null ? 'POST' : 'PUT', body: JSON.stringify(body) });
      } else if (formKind === 'master-stalls') {
        const stallCode = fields.stall_code?.trim();
        const name = fields.name?.trim();
        if (!stallCode || !name) throw new Error('Stall code and name are required.');
        const body = {
          stall_code: stallCode,
          name,
          hall_id: fields.hall_id?.trim() ? Number(fields.hall_id) : null,
          floor_zone: fields.floor_zone?.trim() || 'Main Hall',
          dimensions: fields.dimensions?.trim() || null,
          max_capacity: Number(fields.max_capacity || '50'),
          is_active: activeUser,
        };
        await request<MasterStall>(editingId === null ? '/api/v1/master/stalls' : `/api/v1/master/stalls/${editingId}`, session.access_token, { method: editingId === null ? 'POST' : 'PUT', body: JSON.stringify(body) });
      } else if (formKind === 'brands') {
        const brandCode = fields.brand_code?.trim();
        const name = fields.name?.trim();
        if (!brandCode || !name) throw new Error('Brand code and name are required.');
        const body = {
          brand_code: brandCode, name,
          logo_url: fields.logo_url?.trim() || null,
          industry: fields.industry?.trim() || null,
          website: fields.website?.trim() || null,
          contact_email: fields.contact_email?.trim() || null,
          contact_phone: fields.contact_phone?.trim() || null,
          description: fields.description?.trim() || null,
          is_active: activeUser,
        };
        await request<Brand>(editingId === null ? '/api/v1/master/brands' : `/api/v1/master/brands/${editingId}`, session.access_token, { method: editingId === null ? 'POST' : 'PUT', body: JSON.stringify(body) });
      } else if (formKind === 'exhibitors') {
        const exhibitorCode = fields.exhibitor_code?.trim();
        const companyName = fields.company_name?.trim();
        const email = fields.email?.trim();
        if (!exhibitorCode || !companyName || !email) throw new Error('Exhibitor code, company name, and email are required.');
        const body = {
          exhibitor_code: exhibitorCode,
          company_name: companyName,
          contact_person: fields.contact_person?.trim() || null,
          email,
          phone: fields.phone?.trim() || null,
          address: fields.address?.trim() || null,
          city: fields.city?.trim() || null,
          country: fields.country?.trim() || 'India',
          is_active: activeUser,
        };
        await request<Exhibitor>(editingId === null ? '/api/v1/master/exhibitors' : `/api/v1/master/exhibitors/${editingId}`, session.access_token, { method: editingId === null ? 'POST' : 'PUT', body: JSON.stringify(body) });
      } else if (formKind === 'shops') {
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

  const confirmDelete = (kind: Exclude<Section, 'customers'>, id: number, label: string) => {
    Alert.alert(`Delete ${label}?`, 'This action cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          const endpoint = kind === 'shops'
            ? '/api/v1/shops'
            : kind === 'users'
              ? '/api/v1/users'
              : kind === 'cameras'
                ? '/api/v1/cameras'
                : kind === 'exhibitions'
                  ? '/api/v1/exhibitions'
                  : `/api/v1/master/${kind === 'master-stalls' ? 'stalls' : kind}`;
          void request<void>(`${endpoint}/${id}`, session.access_token, { method: 'DELETE' })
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

  const cloneExhibition = (exhibition: Exhibition) => {
    Alert.prompt(
      'Clone exhibition',
      'Enter the new exhibition ID',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clone',
          onPress: (newExhibitionId) => {
            const exhibitionId = newExhibitionId?.trim();
            if (!exhibitionId) return;
            const suffix = Date.now();
            void request<Exhibition>(
              `/api/v1/exhibitions/${exhibition.id}/clone`,
              session.access_token,
              {
                method: 'POST',
                body: JSON.stringify({
                  new_exhibition_id: exhibitionId,
                  new_name: `${exhibition.name} Copy`,
                  start_date: exhibition.start_date,
                  end_date: exhibition.end_date,
                  venue_id: exhibition.venue_id,
                  theme: exhibition.theme,
                  description: exhibition.description,
                  copy_stalls: true,
                  copy_cameras: true,
                  initial_status: 'UPCOMING',
                }),
              },
            )
              .then(() => loadData())
              .catch((cloneError: unknown) => setError(cloneError instanceof Error ? cloneError.message : 'Could not clone exhibition.'));
            void suffix;
          },
        },
      ],
      'plain-text',
    );
  };

  const renderExhibition = (exhibition: Exhibition) => (
    <View key={exhibition.id} style={styles.card}>
      <Text style={styles.cardTitle}>{exhibition.name}</Text>
      <Text style={styles.muted}>{exhibition.exhibition_id} · {exhibition.status} · {exhibition.is_active ? 'Active' : 'Inactive'}</Text>
      <Text style={styles.muted}>{exhibition.venue_name || `Venue #${exhibition.venue_id}`} · {exhibition.total_stalls ?? 0} stalls · {exhibition.current_occupancy ?? 0} in venue</Text>
      <View style={styles.actions}>
        {isSuperadmin ? <Action label="Edit" onPress={() => void openForm('exhibitions', exhibition.id)} /> : null}
        {isSuperadmin ? <Action label="Clone" onPress={() => cloneExhibition(exhibition)} /> : null}
        {isSuperadmin ? <Action label="Delete" danger onPress={() => confirmDelete('exhibitions', exhibition.id, exhibition.name)} /> : null}
      </View>
    </View>
  );

  const renderVenue = (venue: Venue) => (
    <View key={venue.id} style={styles.card}>
      <Text style={styles.cardTitle}>{venue.name}</Text>
      <Text style={styles.muted}>{venue.venue_code} · {venue.city}, {venue.state || venue.country} · {venue.is_active ? 'Active' : 'Inactive'}</Text>
      <Text style={styles.muted}>{venue.address || 'No address'} · {venue.total_area_sqft || 0} sq ft</Text>
      <View style={styles.actions}>
        {isSuperadmin ? <Action label="Edit" onPress={() => void openForm('venues', venue.id)} /> : null}
        {isSuperadmin ? <Action label="Delete" danger onPress={() => confirmDelete('venues', venue.id, venue.name)} /> : null}
      </View>
    </View>
  );

  const renderHall = (hall: Hall) => (
    <View key={hall.id} style={styles.card}>
      <Text style={styles.cardTitle}>{hall.name}</Text>
      <Text style={styles.muted}>{hall.hall_code} · Floor {hall.floor_number} · Capacity {hall.max_capacity} · {hall.is_active ? 'Active' : 'Inactive'}</Text>
      <Text style={styles.muted}>Venue #{hall.venue_id} · {hall.dimensions || 'No dimensions'}</Text>
      <View style={styles.actions}>
        {isSuperadmin ? <Action label="Edit" onPress={() => void openForm('halls', hall.id)} /> : null}
        {isSuperadmin ? <Action label="Delete" danger onPress={() => confirmDelete('halls', hall.id, hall.name)} /> : null}
      </View>
    </View>
  );

  const renderMasterStall = (stall: MasterStall) => (
    <View key={stall.id} style={styles.card}>
      <Text style={styles.cardTitle}>{stall.name}</Text>
      <Text style={styles.muted}>{stall.stall_code} · {stall.floor_zone} · Capacity {stall.max_capacity} · {stall.is_active ? 'Active' : 'Inactive'}</Text>
      <Text style={styles.muted}>Occupancy {stall.current_occupancy} · Brand: {stall.current_brand_name || 'Unassigned'} · Hall #{stall.hall_id ?? '—'}</Text>
      <View style={styles.actions}>
        {isSuperadmin ? <Action label="Edit" onPress={() => void openForm('master-stalls', stall.id)} /> : null}
        {isSuperadmin ? <Action label="Delete" danger onPress={() => confirmDelete('master-stalls', stall.id, stall.name)} /> : null}
      </View>
    </View>
  );

  const renderBrand = (brand: Brand) => (
    <View key={brand.id} style={styles.card}>
      <Text style={styles.cardTitle}>{brand.name}</Text>
      <Text style={styles.muted}>{brand.brand_code} · {brand.industry || 'Industry not set'} · {brand.is_active ? 'Active' : 'Inactive'}</Text>
      <Text style={styles.muted}>{brand.contact_email || brand.website || 'No contact details'} · Allocations: {brand.total_allocations ?? 0}</Text>
      <View style={styles.actions}>
        {isSuperadmin ? <Action label="Edit" onPress={() => void openForm('brands', brand.id)} /> : null}
        {isSuperadmin ? <Action label="Delete" danger onPress={() => confirmDelete('brands', brand.id, brand.name)} /> : null}
      </View>
    </View>
  );

  const renderExhibitor = (exhibitor: Exhibitor) => (
    <View key={exhibitor.id} style={styles.card}>
      <Text style={styles.cardTitle}>{exhibitor.company_name}</Text>
      <Text style={styles.muted}>{exhibitor.exhibitor_code} · {exhibitor.email} · {exhibitor.is_active ? 'Active' : 'Inactive'}</Text>
      <Text style={styles.muted}>{exhibitor.contact_person || 'No contact person'} · {exhibitor.city || exhibitor.country}</Text>
      <View style={styles.actions}>
        {isSuperadmin ? <Action label="Edit" onPress={() => void openForm('exhibitors', exhibitor.id)} /> : null}
        {isSuperadmin ? <Action label="Delete" danger onPress={() => confirmDelete('exhibitors', exhibitor.id, exhibitor.company_name)} /> : null}
      </View>
    </View>
  );

  const renderShop = (shop: ShopWithDetails) => (
    <View key={shop.id} style={styles.card}>
      <Text style={styles.cardTitle}>{shop.name}</Text>
      <Text style={styles.muted}>{shop.stall_code} · {shop.floor_zone} · Capacity {shop.max_capacity}</Text>
      <Text style={styles.muted}>Stall admins: {shop.owners.map((owner) => owner.full_name).join(', ') || 'None'}</Text>
      <View style={styles.actions}>
        <Action label="Edit" onPress={() => void openForm('shops', shop.id)} />
        {(isSuperadmin || (session.role === 'admin' && session.shop_id === shop.id))
          ? <Action label="Export CSV" onPress={() => void exportShop(shop)} />
          : null}
        {isSuperadmin ? <Action label="Provision cameras" onPress={() => provisionCameras(shop)} /> : null}
        {isSuperadmin ? <Action label="Delete" danger onPress={() => confirmDelete('shops', shop.id, shop.name)} /> : null}
      </View>
    </View>
  );

  const renderUser = (user: User) => (
    <View key={user.id} style={styles.card}>
      <Text style={styles.cardTitle}>{user.full_name}</Text>
      <Text style={styles.muted}>
        {user.email} · {user.role === 'admin' ? 'Stall Admin' : user.role === 'superadmin' ? 'Superadmin' : 'Customer'} · {user.is_active ? 'Active' : 'Inactive'}
      </Text>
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

  const formTitle = `${editingId === null ? 'Add' : 'Edit'} ${
    formKind === 'exhibitions' ? 'exhibition'
      : formKind === 'venues' ? 'venue'
        : formKind === 'halls' ? 'hall'
          : formKind === 'master-stalls' ? 'stall'
            : formKind === 'brands' ? 'brand'
              : formKind === 'exhibitors' ? 'exhibitor'
                : formKind === 'shops' ? 'stall'
                  : formKind === 'users' ? ownersOnly ? 'owner' : 'user'
                    : 'camera'
  }`;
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
          {section === 'exhibitions' ? 'Exhibitions'
            : section === 'venues' ? 'Venues'
              : section === 'halls' ? 'Halls'
                : section === 'master-stalls' ? 'Stalls'
                  : section === 'brands' ? 'Brands'
                    : section === 'exhibitors' ? 'Exhibitors'
                      : section === 'shops' ? 'Stalls'
                        : section === 'users' ? ownersOnly ? 'Owners' : 'Users'
                          : section === 'customers' ? 'Customer accounts'
                            : 'Cameras'}
        </Text>
        <View style={styles.actions}>
          {!ownersOnly ? <Action label={checkingHealth ? 'Checking…' : 'API status'} disabled={checkingHealth} onPress={() => void checkHealth()} /> : null}
          {isSuperadmin && section !== 'customers' ? (
            <Action
              label={`Add ${
                section === 'exhibitions' ? 'exhibition'
                  : section === 'venues' ? 'venue'
                    : section === 'halls' ? 'hall'
                      : section === 'master-stalls' ? 'stall'
                        : section === 'brands' ? 'brand'
                          : section === 'exhibitors' ? 'exhibitor'
                            : section === 'shops' ? 'stall'
                              : section === 'users' ? ownersOnly ? 'owner' : 'user'
                                : 'camera'
              }`}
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
          {section === 'exhibitions' ? exhibitions.map(renderExhibition) : null}
          {section === 'venues' ? venues.map(renderVenue) : null}
          {section === 'halls' ? halls.map(renderHall) : null}
          {section === 'master-stalls' ? masterStalls.map(renderMasterStall) : null}
          {section === 'brands' ? brands.map(renderBrand) : null}
          {section === 'exhibitors' ? exhibitors.map(renderExhibitor) : null}
          {section === 'shops' ? shops.map(renderShop) : null}
          {section === 'users' ? users.map(renderUser) : null}
          {section === 'cameras' ? cameras.map(renderCamera) : null}
          {(
            (section === 'exhibitions' && exhibitions.length === 0)
            || (section === 'venues' && venues.length === 0)
            || (section === 'halls' && halls.length === 0)
            || (section === 'master-stalls' && masterStalls.length === 0)
            || (section === 'brands' && brands.length === 0)
            || (section === 'exhibitors' && exhibitors.length === 0)
            || (section === 'shops' && shops.length === 0)
            || (section === 'users' && users.length === 0)
            || (section === 'cameras' && cameras.length === 0)
          ) && !error ? (
            <Text style={styles.muted}>Nothing to show yet.</Text>
          ) : null}
        </ScrollView>
      )}
      <Modal animationType="slide" onRequestClose={closeForm} transparent visible={formKind !== null}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.title}>{formTitle}</Text>
            <ScrollView keyboardShouldPersistTaps="handled" style={styles.formScroll}>
              {formKind === 'exhibitions' ? (
                <>
                  {editingId === null ? field('exhibition_id', 'Exhibition ID') : null}
                  {field('name', 'Exhibition name')}
                  {field('venue_id', 'Venue ID', { keyboardType: 'numeric' })}
                  {field('theme', 'Theme', { optional: true })}
                  {field('description', 'Description', { optional: true })}
                  {field('start_date', 'Start date (ISO)', { optional: false })}
                  {field('end_date', 'End date (ISO)', { optional: false })}
                  {field('banner_url', 'Banner URL', { optional: true })}
                  {field('expected_visitors', 'Expected visitors', { keyboardType: 'numeric' })}
                  <Text style={styles.fieldLabel}>Status</Text>
                  <View style={styles.actions}>
                    {(['DRAFT', 'UPCOMING', 'ACTIVE', 'COMPLETED', 'ARCHIVED'] as const).map((status) => (
                      <Action key={status} label={status} active={(fields.status ?? 'ACTIVE') === status} onPress={() => setField('status', status)} />
                    ))}
                  </View>
                  <Toggle label="Exhibition active" value={activeUser} onChange={setActiveUser} />
                </>
              ) : null}
              {formKind === 'venues' ? (
                <>
                  {field('venue_code', 'Venue code')}
                  {field('name', 'Venue name')}
                  {field('address', 'Address', { optional: true })}
                  {field('city', 'City')}
                  {field('state', 'State', { optional: true })}
                  {field('country', 'Country')}
                  {field('total_area_sqft', 'Total area (sq ft)', { keyboardType: 'numeric', optional: true })}
                  {field('contact_person', 'Contact person', { optional: true })}
                  {field('contact_email', 'Contact email', { keyboardType: 'email-address', optional: true })}
                  {field('contact_phone', 'Contact phone', { optional: true })}
                  <Toggle label="Venue active" value={activeUser} onChange={setActiveUser} />
                </>
              ) : null}
              {formKind === 'halls' ? (
                <>
                  {field('venue_id', 'Venue ID', { keyboardType: 'numeric' })}
                  {field('hall_code', 'Hall code')}
                  {field('name', 'Hall name')}
                  {field('floor_number', 'Floor number', { keyboardType: 'numeric' })}
                  {field('dimensions', 'Dimensions', { optional: true })}
                  {field('max_capacity', 'Maximum capacity', { keyboardType: 'numeric' })}
                  <Toggle label="Hall active" value={activeUser} onChange={setActiveUser} />
                </>
              ) : null}
              {formKind === 'master-stalls' ? (
                <>
                  {field('stall_code', 'Stall code')}
                  {field('name', 'Stall name')}
                  {field('hall_id', 'Hall ID', { keyboardType: 'numeric', optional: true })}
                  {field('floor_zone', 'Floor / zone')}
                  {field('dimensions', 'Dimensions', { optional: true })}
                  {field('max_capacity', 'Maximum capacity', { keyboardType: 'numeric' })}
                  <Toggle label="Stall active" value={activeUser} onChange={setActiveUser} />
                </>
              ) : null}
              {formKind === 'brands' ? (
                <>
                  {field('brand_code', 'Brand code')}
                  {field('name', 'Brand name')}
                  {field('logo_url', 'Logo URL', { optional: true })}
                  {field('industry', 'Industry', { optional: true })}
                  {field('website', 'Website', { optional: true })}
                  {field('contact_email', 'Contact email', { keyboardType: 'email-address', optional: true })}
                  {field('contact_phone', 'Contact phone', { optional: true })}
                  {field('description', 'Description', { optional: true })}
                  <Toggle label="Brand active" value={activeUser} onChange={setActiveUser} />
                </>
              ) : null}
              {formKind === 'exhibitors' ? (
                <>
                  {field('exhibitor_code', 'Exhibitor code')}
                  {field('company_name', 'Company name')}
                  {field('contact_person', 'Contact person', { optional: true })}
                  {field('email', 'Email address', { keyboardType: 'email-address' })}
                  {field('phone', 'Phone', { optional: true })}
                  {field('address', 'Address', { optional: true })}
                  {field('city', 'City', { optional: true })}
                  {field('country', 'Country')}
                  <Toggle label="Exhibitor active" value={activeUser} onChange={setActiveUser} />
                </>
              ) : null}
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
                        <Action label="Stall Admin" active={(fields.role ?? 'admin') === 'admin'} onPress={() => setField('role', 'admin')} />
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
                  {(ownersOnly || (fields.role ?? 'admin') === 'admin') ? (
                    <Text style={styles.helper}>Stall admins can review traffic and occupancy for their assigned stall.</Text>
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
