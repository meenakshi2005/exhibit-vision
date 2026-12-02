import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CameraView, useCameraPermissions } from 'expo-camera';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  Share,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { TextInputInstance } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { File, UploadType } from 'expo-file-system';
import type { ManagementSection } from './src/ManagementScreen';
import {
  ApiError,
  clearSession,
  apiAssetUrl,
  Exhibition,
  getApiUrl,
  isStallOwnerRole,
  MasterStall,
  readSession,
  request,
  Camera,
  CountEvent,
  Session,
  ShopAnalytics,
  ShopWithDetails,
  VenueAnalytics,
  writeSession,
} from './src/api';
import ManagementScreen from './src/ManagementScreen';
import GalleryImageScreen from './src/GalleryImageScreen';
import ExhibitionPicker from './src/ExhibitionPicker';
import StallsScreen from './src/StallsScreen';
import CustomerWalletScreen from './src/CustomerWalletScreen';
import SavedCustomerCardsScreen, { readSavedCustomers } from './src/SavedCustomerCardsScreen';
import type { SavedCustomer } from './src/SavedCustomerCardsScreen';
import HistoricalAnalyticsScreen from './src/HistoricalAnalyticsScreen';
import OffersScreen from './src/OffersScreen';

const colors = {
  ink: '#15221E',
  muted: '#718078',
  green: '#176B52',
  greenDark: '#104B3B',
  mint: '#E8F4EE',
  canvas: '#F5F7F4',
  white: '#FFFFFF',
  line: '#E6EBE7',
  orange: '#DC8A45',
  red: '#C45A50',
};

type DashboardData =
  | { kind: 'venue'; value: VenueAnalytics }
  | { kind: 'brand'; value: BrandOverviewDashboardData }
  | { kind: 'shop'; value: ShopAnalytics }
  | { kind: 'customer'; value: unknown; visits: unknown[] }
  | { kind: 'unassigned'; shops: ShopWithDetails[] };

type BrandOverviewRow = {
  brandId: number | null;
  name: string;
  totalStalls: number | null;
  totalCameras: number | null;
  totalVisitors: number | null;
  currentOccupancy: number | null;
};

type BrandOverviewDashboardData = {
  totalStalls: number | null;
  totalCameras: number | null;
  totalVisitors: number | null;
  currentOccupancy: number | null;
  brands: BrandOverviewRow[];
  brandOverviewError?: string | null;
  savedCustomers?: SavedCustomer[];
  savedCustomersError?: string | null;
};

type AppTab = 'home' | 'stalls' | 'historical' | 'savedCustomers' | 'offers' | 'gallery' | 'activity' | 'profile';

const PUSH_TOKEN_KEY = 'exhibitvision.pushToken';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

async function registerForPushNotificationsAsync(accessToken: string): Promise<string> {
  if (Platform.OS === 'web' || !Device.isDevice) {
    throw new Error('Push notifications require a physical iOS or Android device.');
  }

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#FFFFFF',
    });
  }

  const currentPermission = await Notifications.getPermissionsAsync();
  const permission = currentPermission.status === 'granted'
    ? currentPermission
    : await Notifications.requestPermissionsAsync();
  if (permission.status !== 'granted') {
    throw new Error('Notification permission was denied. Enable it in system settings to continue.');
  }

  const { data: token } = await Notifications.getDevicePushTokenAsync();
  console.log('FCM TOKEN:', token);
  await SecureStore.setItemAsync(PUSH_TOKEN_KEY, token);
  await request('/api/v1/notifications/devices/register', accessToken, {
    method: 'POST',
    body: JSON.stringify({
      token,
      platform: Platform.OS,
      device_name: Device.deviceName ?? 'Unknown device',
      app_version: Constants.expoConfig?.version ?? 'unknown',
    }),
  });
  return token;
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AppContent />
    </SafeAreaProvider>
  );
}

function AppContent() {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [company, setCompany] = useState('');
  const [designation, setDesignation] = useState('');
  const [profilePhotoUri, setProfilePhotoUri] = useState('');
  const [registrationVisible, setRegistrationVisible] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [loginError, setLoginError] = useState('');
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [exhibitions, setExhibitions] = useState<Exhibition[]>([]);
  const [selectedExhibitionId, setSelectedExhibitionId] = useState<number | null>(null);
  const selectedExhibitionIdRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [dashboardError, setDashboardError] = useState('');
  const [selectedTab, setSelectedTab] = useState<AppTab>('home');
  const [managementVisible, setManagementVisible] = useState(false);
  const [managementSection, setManagementSection] = useState<ManagementSection>('shops');
  const [managementOwnersOnly, setManagementOwnersOnly] = useState(false);
  const [managementCreateOnMount, setManagementCreateOnMount] = useState(false);

  selectedExhibitionIdRef.current = selectedExhibitionId;
  const accessToken = session?.access_token;

  const loadDashboard = useCallback(async (
    activeSession: Session,
    showSpinner = true,
    exhibitionId: number | null = selectedExhibitionIdRef.current,
  ) => {
    if (showSpinner) setLoading(true);
    setDashboardError('');
    try {
      if (activeSession.role === 'customer') {
        const [value, visitResponse] = await Promise.all([
          request<unknown>('/api/v1/customers/me', activeSession.access_token),
          request<unknown>('/api/v1/customers/me/visits', activeSession.access_token),
        ]);
        const visits = readCustomerVisits(visitResponse);
        setDashboard({ kind: 'customer', value, visits });
        return;
      }
      if (activeSession.role === 'brand_owner') {
        const [overviewResult, rawSavedResult] = await Promise.allSettled([
          request<unknown>('/api/v1/analytics/brand-overview', activeSession.access_token),
          request<unknown>('/api/v1/master/saved-brand-customers', activeSession.access_token),
        ]);

        let brandOverview: BrandOverviewDashboardData = {
          totalStalls: null,
          totalCameras: null,
          totalVisitors: null,
          currentOccupancy: null,
          brands: [],
        };
        if (overviewResult.status === 'fulfilled') {
          try {
            brandOverview = readBrandOverview(overviewResult.value);
          } catch (overviewError) {
            brandOverview.brandOverviewError = overviewError instanceof Error
              ? overviewError.message
              : 'Unable to parse brand overview.';
          }
        } else {
          brandOverview.brandOverviewError = overviewResult.reason instanceof Error
            ? overviewResult.reason.message
            : 'Unable to load brand overview.';
        }

        const ownedBrandIds = new Set<number>(
          brandOverview.brands
            .map((brand) => brand.brandId)
            .filter((id): id is number => id !== null),
        );
        if (activeSession.brand_id !== null && activeSession.brand_id !== undefined) {
          ownedBrandIds.add(activeSession.brand_id);
        }
        const ownedBrandNames = new Set<string>(
          brandOverview.brands
            .map((brand) => brand.name.trim().toLowerCase())
            .filter(Boolean),
        );

        let savedCustomers: SavedCustomer[] = [];
        let savedCustomersError: string | null = null;
        if (rawSavedResult.status === 'fulfilled') {
          try {
            const parsed = readSavedCustomers(rawSavedResult.value);
            if (ownedBrandIds.size > 0 || ownedBrandNames.size > 0) {
              savedCustomers = parsed.filter((customer) => {
                if (customer.brandId !== null) return ownedBrandIds.has(customer.brandId);
                if (customer.brandName) return ownedBrandNames.has(customer.brandName.trim().toLowerCase());
                return true;
              });
            } else {
              savedCustomers = parsed;
            }
          } catch (parseError) {
            savedCustomersError = parseError instanceof Error
              ? parseError.message
              : 'Unable to parse saved customer cards.';
          }
        } else {
          const fallbackBrandIds = [...ownedBrandIds];
          if (fallbackBrandIds.length > 0) {
            const perBrandResponses = await Promise.allSettled(
              fallbackBrandIds.map((brandId) =>
                request<unknown>(
                  `/api/v1/master/saved-brand-customers?brand_id=${brandId}`,
                  activeSession.access_token,
                ),
              ),
            );
            const merged: SavedCustomer[] = [];
            const seen = new Set<string>();
            for (const res of perBrandResponses) {
              if (res.status === 'fulfilled') {
                for (const item of readSavedCustomers(res.value)) {
                  const key = `${item.id}-${item.brandId ?? item.brandName ?? ''}-${item.savedAt ?? ''}`;
                  if (!seen.has(key)) {
                    seen.add(key);
                    merged.push(item);
                  }
                }
              }
            }
            if (perBrandResponses.some((res) => res.status === 'fulfilled')) {
              savedCustomers = merged;
            } else {
              savedCustomersError = rawSavedResult.reason instanceof Error
                ? rawSavedResult.reason.message
                : 'Unable to load saved customer cards.';
            }
          } else if (activeSession.shop_id !== null && activeSession.shop_id !== undefined) {
            try {
              const stallResponse = await request<unknown>(
                `/api/v1/master/saved-brand-customers?stall_id=${activeSession.shop_id}`,
                activeSession.access_token,
              );
              savedCustomers = readSavedCustomers(stallResponse);
            } catch (stallError) {
              savedCustomersError = stallError instanceof Error
                ? stallError.message
                : 'Unable to load saved customer cards.';
            }
          } else {
            savedCustomersError = rawSavedResult.reason instanceof Error
              ? rawSavedResult.reason.message
              : 'Unable to load saved customer cards.';
          }
        }

        setDashboard({
          kind: 'brand',
          value: {
            ...brandOverview,
            savedCustomers,
            savedCustomersError,
          },
        });
        return;
      }
      if (activeSession.role === 'superadmin') {
        const query = exhibitionId === null ? '' : `?exhibition_id=${exhibitionId}`;
        const result = await request<VenueAnalytics>(`/api/v1/analytics/venue${query}`, activeSession.access_token);
        setDashboard({ kind: 'venue', value: result });
        return;
      }

      let shops: ShopWithDetails[] = [];
      try {
        shops = await request<ShopWithDetails[]>('/api/v1/shops', activeSession.access_token);
      } catch {
        shops = [];
      }

      let assignedShopId = activeSession.shop_id ?? shops[0]?.id;

      if (!assignedShopId) {
        // Fallback: check master stalls if no shop found
        try {
          const masterStalls = await request<MasterStall[]>('/api/v1/master/stalls', activeSession.access_token);
          const matchedStall = (activeSession.brand_id
            ? masterStalls.find((s) => s.current_brand_id === activeSession.brand_id)
            : null) ?? (activeSession.shop_id ? masterStalls.find((s) => s.id === activeSession.shop_id) : null) ?? masterStalls[0];
          if (matchedStall) {
            assignedShopId = matchedStall.id;
          }
        } catch {
          // ignore
        }
      }

      if (assignedShopId === undefined) {
        setDashboard({ kind: 'unassigned', shops });
        return;
      }
      try {
        const result = await request<ShopAnalytics>(
          `/api/v1/analytics/shops/${assignedShopId}`,
          activeSession.access_token,
        );
        setDashboard({ kind: 'shop', value: result });
      } catch {
        const result = await request<ShopAnalytics>(
          `/api/v1/analytics/shop/${assignedShopId}`,
          activeSession.access_token,
        );
        setDashboard({ kind: 'shop', value: result });
      }
    } catch (error) {
      setDashboardError(error instanceof Error ? error.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!session || (session.role !== 'superadmin' && session.role !== 'customer')) {
      setExhibitions([]);
      setSelectedExhibitionId(null);
      return;
    }

    let active = true;
    const exhibitionPath = session.role === 'customer'
      ? '/api/v1/exhibitions/?status=ACTIVE&is_active=true'
      : '/api/v1/exhibitions/';
    void request<Exhibition[]>(exhibitionPath, session.access_token)
      .then((result) => {
        if (active) setExhibitions(result);
      })
      .catch((error: unknown) => {
        if (active) {
          setDashboardError(error instanceof Error ? error.message : 'Unable to load exhibitions.');
        }
      });

    return () => {
      active = false;
    };
  }, [session?.access_token, session?.role]);

  useEffect(() => {
    let active = true;
    const restore = async () => {
      try {
        const saved = await readSession();
        if (!active || !saved) return;
        let profile: {
          email: string;
          full_name: string;
          role: Session['role'];
          shop_id: number | null;
          brand_id?: number | null;
        };
        try {
          profile = await request('/api/v1/auth/me', saved.access_token);
        } catch (error) {
          if (error instanceof ApiError && error.status === 401) {
            await clearSession();
            return;
          }
          if (!active) return;
          setSession(saved);
          setDashboardError(error instanceof Error ? error.message : 'Unable to verify your saved session.');
          return;
        }
        const restored = { ...saved, ...profile };
        if (!active) return;
        setSession(restored);
        void loadDashboard(restored);
      } catch {
        await clearSession();
      } finally {
        if (active) setBooting(false);
      }
    };
    void restore();
    return () => {
      active = false;
    };
  }, [loadDashboard]);

  useEffect(() => {
    if (!accessToken || Platform.OS === 'web' || !Device.isDevice) return;

    let active = true;
    void registerForPushNotificationsAsync(accessToken).catch((error: unknown) => {
      if (active) {
        console.warn(
          '[ExhibitVision:notifications] Device registration failed',
          error instanceof Error ? error.message : error,
        );
      }
    });

    return () => {
      active = false;
    };
  }, [accessToken]);

  useEffect(() => {
    if (!session) return;
    const timer = setInterval(() => {
      void loadDashboard(session, false);
    }, 30000);
    return () => clearInterval(timer);
  }, [session, loadDashboard]);

  const signIn = async () => {
    if (!email.trim() || !password) {
      setLoginError('Enter your email address and password.');
      return;
    }
    setSigningIn(true);
    setLoginError('');
    const startedAt = Date.now();
    if (__DEV__) {
      console.info('[ExhibitVision:login] Attempt started');
    }
    try {
      const result = await request<Session>('/api/v1/auth/login', undefined, {
        method: 'POST',
        body: JSON.stringify({ email: email.trim(), password }),
      });
      if (__DEV__) {
        console.info('[ExhibitVision:login] Succeeded', {
          role: result.role,
          assignedToShop: result.shop_id !== null && result.shop_id !== undefined,
          durationMs: Date.now() - startedAt,
        });
      }
      await writeSession(result);
      setSession(result);
      setPassword('');
      await loadDashboard(result);
    } catch (error) {
      if (__DEV__) {
        console.warn('[ExhibitVision:login] Failed', {
          message: error instanceof Error ? error.message : 'Unknown error',
          durationMs: Date.now() - startedAt,
        });
      }
      setLoginError(error instanceof Error ? error.message : 'Could not sign in. Please try again.');
    } finally {
      setSigningIn(false);
    }
  };

  const registerCustomer = async () => {
    if (!fullName.trim() || !email.trim() || !password || !profilePhotoUri) {
      setLoginError('Enter your name, email, password, and selfie photo.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setLoginError('Enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setLoginError('Password must be at least 6 characters.');
      return;
    }
    setSigningIn(true);
    setLoginError('');
    try {
      let result: Session;
      if (Platform.OS === 'web') {
        const photoResponse = await fetch(profilePhotoUri);
        const photoBlob = await photoResponse.blob();
        const form = new FormData();
        form.append('full_name', fullName.trim());
        form.append('email', email.trim());
        form.append('password', password);
        if (phone.trim()) form.append('phone', phone.trim());
        if (company.trim()) form.append('company', company.trim());
        if (designation.trim()) form.append('designation', designation.trim());
        form.append('profile_photo', photoBlob, 'profile.jpg');
        result = await request<Session>('/api/v1/customers/register', undefined, {
          method: 'POST',
          body: form,
        });
      } else {
        const profilePhoto = new File(profilePhotoUri);
        const upload = profilePhoto.createUploadTask(`${getApiUrl()}/api/v1/customers/register`, {
          uploadType: UploadType.MULTIPART,
          httpMethod: 'POST',
          fieldName: 'profile_photo',
          mimeType: 'image/jpeg',
          parameters: {
            full_name: fullName.trim(),
            email: email.trim(),
            password,
            ...(phone.trim() ? { phone: phone.trim() } : {}),
            ...(company.trim() ? { company: company.trim() } : {}),
            ...(designation.trim() ? { designation: designation.trim() } : {}),
          },
        });
        const response = await upload.uploadAsync();
        let payload: unknown = response.body;
        if (response.body) {
          try {
            payload = JSON.parse(response.body);
          } catch {
            payload = response.body;
          }
        }
        if (response.status < 200 || response.status >= 300) {
          const detail = typeof payload === 'object' && payload !== null && 'detail' in payload
            ? (payload as { detail?: unknown }).detail
            : payload;
          throw new Error(typeof detail === 'string' ? detail : 'Could not register your account.');
        }
        if (typeof payload !== 'object' || payload === null) {
          throw new Error('The server returned an invalid registration response.');
        }
        result = payload as Session;
      }
      await writeSession(result);
      setSession(result);
      setRegistrationVisible(false);
      setPassword('');
      setFullName('');
      setPhone('');
      setCompany('');
      setDesignation('');
      setProfilePhotoUri('');
      await loadDashboard(result);
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Could not register your account.');
    } finally {
      setSigningIn(false);
    }
  };

  const signOut = async () => {
    if (session) {
      try {
        const pushToken = await SecureStore.getItemAsync(PUSH_TOKEN_KEY);
        if (pushToken) {
          await request('/api/v1/notifications/devices/unregister', session.access_token, {
            method: 'POST',
            body: JSON.stringify({ token: pushToken }),
          });
          await SecureStore.deleteItemAsync(PUSH_TOKEN_KEY);
        }
      } catch (unregisterError) {
        Alert.alert(
          'Push notifications',
          `Could not unregister this device before signing out. ${unregisterError instanceof Error ? unregisterError.message : 'Please try again later.'}`,
        );
      }
    }
    await clearSession();
    setSession(null);
    setDashboard(null);
    setDashboardError('');
    setSelectedTab('home');
    setManagementVisible(false);
    setRegistrationVisible(false);
    setFullName('');
    setPhone('');
    setCompany('');
    setDesignation('');
    setProfilePhotoUri('');
  };

  const deleteCustomerAccount = () => {
    if (!session || session.role !== 'customer') return;
    const deleteAccount = async () => {
      try {
        await request<void>('/api/v1/customers/me', session.access_token, { method: 'DELETE' });
      } catch (deleteError) {
        Alert.alert(
          'Could not delete account',
          deleteError instanceof Error ? deleteError.message : 'Please try again.',
        );
        return;
      }

      try {
        await signOut();
      } catch (signOutError) {
        Alert.alert(
          'Account deleted',
          signOutError instanceof Error
            ? `The account was deleted, but this device could not clear the saved session: ${signOutError.message}`
            : 'The account was deleted, but this device could not clear the saved session.',
        );
      }
    };

    Alert.alert(
      'Delete your account?',
      'Your customer account will be permanently deleted. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () => void deleteAccount(),
        },
      ],
    );
  };

  const showManagement = (section: ManagementSection, ownersOnly = false, createOnMount = false) => {
    setManagementSection(section);
    setManagementOwnersOnly(ownersOnly);
    setManagementCreateOnMount(createOnMount);
    setManagementVisible(true);
  };

  const selectExhibition = (exhibitionId: number | null) => {
    setSelectedExhibitionId(exhibitionId);
    setDashboard(null);
    if (session?.role === 'superadmin') {
      void loadDashboard(session, true, exhibitionId);
    }
  };

  const refresh = async () => {
    if (!session) return;
    setRefreshing(true);
    await loadDashboard(session, false);
  };

  const exportShopTraffic = async (shopId: number, stallCode: string) => {
    if (!session) return;
    try {
      const csv = await request<string>(`/api/v1/analytics/shops/${shopId}/export`, session.access_token);
      await Share.share({ title: `${stallCode} traffic export`, message: csv });
    } catch (error) {
      Alert.alert('Could not export traffic', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const today = useMemo(() => new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(new Date()), []);

  if (booting) {
    return <LoadingScreen />;
  }

  if (!session) {
    return (
      <LoginScreen
        email={email}
        password={password}
        fullName={fullName}
        phone={phone}
        company={company}
        designation={designation}
        profilePhotoUri={profilePhotoUri}
        registrationVisible={registrationVisible}
        error={loginError}
        loading={signingIn}
        onEmailChange={setEmail}
        onPasswordChange={setPassword}
        onFullNameChange={setFullName}
        onPhoneChange={setPhone}
        onCompanyChange={setCompany}
        onDesignationChange={setDesignation}
        onProfilePhotoChange={setProfilePhotoUri}
        onRegistrationVisibleChange={setRegistrationVisible}
        onSubmit={signIn}
        onRegister={registerCustomer}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <View style={styles.tabContent}>
        {selectedTab === 'offers' && (
          session.role === 'customer' || session.role === 'superadmin' || isStallOwnerRole(session.role)
        ) ? (
          <OffersScreen session={session} />
        ) : selectedTab === 'historical' && (
          (session.role === 'superadmin' && Platform.OS === 'web')
          || session.role === 'admin'
          || isStallOwnerRole(session.role)
        ) ? (
          <HistoricalAnalyticsScreen session={session} />
        ) : selectedTab === 'savedCustomers' && Platform.OS === 'web' && (
          session.role === 'superadmin' || isStallOwnerRole(session.role)
        ) ? (
          <SavedCustomerCardsScreen session={session} />
        ) : selectedTab === 'profile' ? (
          <ProfileScreen
            session={session}
            onLogout={() => void signOut()}
            onProfileUpdated={async (updates: Partial<Pick<Session, 'full_name' | 'email' | 'profile_photo'>>) => {
              const updatedSession = { ...session, ...updates };
              setSession(updatedSession);
              setDashboard((current) => current?.kind === 'customer'
                ? { ...current, value: { ...(isRecord(current.value) ? current.value : {}), ...updates } }
                : current);
              await writeSession(updatedSession);
            }}
          />
        ) : selectedTab === 'stalls' && !managementVisible ? (
          <StallsScreen
            session={session}
            exhibitions={exhibitions}
            selectedExhibitionId={selectedExhibitionId}
            onSelectExhibition={selectExhibition}
            onManage={() => showManagement(session.role === 'superadmin' ? 'exhibitions' : 'shops')}
            onManageOwners={() => showManagement('users', true)}
            onAddStall={() => showManagement(session.role === 'superadmin' ? 'master-stalls' : 'shops', false, true)}
          />
        ) : selectedTab === 'gallery' ? (
          <GalleryScreen session={session} onBack={() => setSelectedTab('home')} />
        ) : selectedTab === 'activity' ? (
          <RecentActivityScreen dashboard={dashboard} loading={loading} error={dashboardError} />
        ) : managementVisible ? (
          <ManagementScreen
            key={`${managementSection}-${managementOwnersOnly}-${managementCreateOnMount}`}
            session={session}
            onClose={() => setManagementVisible(false)}
            initialSection={managementSection}
            ownersOnly={managementOwnersOnly}
            openCreateOnMount={managementCreateOnMount}
          />
        ) : (
          <ScrollView
            contentContainerStyle={styles.page}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.green} />}
          >
            <View style={styles.header}>
              <View style={styles.brandLine}>
                <View style={styles.brandMark}><Text style={styles.brandGlyph}>E</Text></View>
                <Text style={styles.brandName}>EXHIBIT<Text style={styles.brandAccent}>VISION</Text></Text>
              </View>
              <View style={styles.headerActions}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setManagementVisible(true)}
                  
                >
                  {/* <Text style={styles.galleryButtonText}>Manage</Text> */}
                </Pressable>



                <Pressable
                  accessibilityRole="button"
                  onPress={() => setSelectedTab('gallery')}
            
                >
                  {/* <Text style={styles.galleryButtonIcon}>▧</Text>
                  <Text style={styles.galleryButtonText}>Gallery</Text> */}
                </Pressable>
                {/* <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Log out"
                  onPress={() => void signOut()}
                  style={styles.logoutButton}
                >
                  <Text style={styles.logoutButtonText}>Log out</Text>
                </Pressable> */}
              </View>
            </View>

            {session.role === 'superadmin' ? (
              <ExhibitionPicker
                exhibitions={exhibitions}
                selectedId={selectedExhibitionId}
                onSelect={selectExhibition}
              />
            ) : null}

            <View style={styles.greeting}>
              <Text style={styles.dateText}>{today.toUpperCase()}</Text>
              <Text style={styles.title}>Good to see you, {session.full_name.split(' ')[0]}.</Text>
              <Text style={styles.subtitle}>
                {session.role === 'customer'
                  ? 'Your exhibition pass and visit history.'
                  : session.role === 'superadmin'
                    ? 'Your venue at a glance.'
                    : session.role === 'brand_owner'
                      ? "Your brand's stall count and live footfall."
                    : 'Here is what is happening at your stall.'}
              </Text>
            </View>

            <View style={styles.liveLine}>
              <View style={styles.liveDot} />
              <Text style={styles.liveLabel}>{session.role === 'customer' ? 'CUSTOMER PASS' : 'LIVE OVERVIEW'}</Text>
              {/* <Text style={styles.pullHint}>Pull down to refresh</Text> */}
            </View>

            {dashboardError ? (
              <View style={styles.errorBanner}>
                <Text style={styles.errorTitle}>Could not refresh data</Text>
                <Text style={styles.errorText}>{dashboardError}</Text>
                <Pressable onPress={() => void loadDashboard(session)}><Text style={styles.retryText}>Try again</Text></Pressable>
              </View>
            ) : null}

            {loading && !dashboard ? (
              <View style={styles.loadingPanel}><ActivityIndicator color={colors.green} /><Text style={styles.muted}>Loading your analytics…</Text></View>
            ) : dashboard?.kind === 'venue' ? (
              <VenueDashboard
                analytics={dashboard.value}
                onAddStall={() => showManagement('master-stalls', false, true)}
              />
            ) : dashboard?.kind === 'brand' ? (
              <BrandOverviewDashboard overview={dashboard.value} />
            ) : dashboard?.kind === 'shop' ? (
              <ShopDashboard
                analytics={dashboard.value}
                onExport={() => exportShopTraffic(dashboard.value.shop_id, dashboard.value.stall_code)}
                onProvisionCameras={async (shopId: number) => {
                  try {
                    await request(`/api/v1/shops/${shopId}/provision-default-cameras`, session.access_token, {
                      method: 'POST',
                    });
                    Alert.alert('Cameras Provisioned', 'Default Entry and Exit cameras have been configured.');
                    await loadDashboard(session, false);
                  } catch (err) {
                    Alert.alert('Provisioning Failed', err instanceof Error ? err.message : 'Could not provision cameras.');
                  }
                }}
              />
            ) : dashboard?.kind === 'unassigned' ? (
              <View style={styles.emptyCard}>
                <Text style={styles.emptyTitle}>No stall assigned yet</Text>
                <Text style={styles.muted}>Your account is active, but it is not linked to a stall. Ask your venue administrator to assign one.</Text>
              </View>
            ) : dashboard?.kind === 'customer' ? (
              <CustomerProfileCard
                profile={dashboard.value}
                visits={dashboard.visits}
                exhibitions={exhibitions}
                accessToken={session.access_token}
                fallbackPhoto={session.profile_photo}
                refreshing={refreshing}
                onRefresh={() => void refresh()}
                onEditProfile={() => setSelectedTab('profile')}
                onSelectExhibition={async (exhibitionId) => {
                  await request<unknown>(
                    `/api/v1/customers/me/select-exhibition/${exhibitionId}`,
                    session.access_token,
                    { method: 'POST' },
                  );
                  await loadDashboard(session, false);
                }}
                onDeleteAccount={deleteCustomerAccount}
              />
            ) : null}

            <Text style={styles.footerText}>ExhibitVision · Customer traffic analytics</Text>
          </ScrollView>
        )}
      </View>
      <BottomTabBar
        selectedTab={selectedTab}
        role={session.role}
        onSelect={(tab) => {
          setSelectedTab(tab);
          setManagementVisible(false);
        }}
      />
    </SafeAreaView>
  );
}

function BottomTabBar({
  selectedTab,
  role,
  onSelect,
}: {
  selectedTab: AppTab;
  role: Session['role'];
  onSelect: (tab: AppTab) => void;
}) {
  const isOwner = isStallOwnerRole(role) || (role !== 'superadmin' && role !== 'customer');
  const tabs: { id: AppTab; label: string; icon: string }[] = [
    { id: 'home', label: 'Home', icon: '⌂' },
    ...(role === 'superadmin' ? [
      { id: 'stalls' as AppTab, label: 'Stalls', icon: '▦' },
      { id: 'offers' as AppTab, label: 'Offers', icon: '％' },
      { id: 'gallery' as AppTab, label: 'Gallery', icon: '▧' },
      ...(Platform.OS === 'web' ? [
        { id: 'historical' as AppTab, label: 'Historical', icon: '▥' },
        { id: 'savedCustomers' as AppTab, label: 'Saved Cards', icon: '▤' },
      ] : []),
    ] : isOwner ? [
      { id: 'stalls' as AppTab, label: 'Stall', icon: '▦' },
      { id: 'offers' as AppTab, label: 'Offers', icon: '％' },
      { id: 'historical' as AppTab, label: 'Historical', icon: '▥' },
      ...(Platform.OS === 'web' ? [
        { id: 'savedCustomers' as AppTab, label: 'Saved Cards', icon: '▤' },
      ] : []),
    ] : role === 'customer' ? [
      { id: 'offers' as AppTab, label: 'My Offers', icon: '🎁' },
    ] : []),
    { id: 'profile', label: 'Profile', icon: '◉' },
  ];

  return (
    <View style={styles.bottomTabBar}>
      {tabs.map((tab) => {
        const selected = selectedTab === tab.id;
        return (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onSelect(tab.id)}
            key={tab.id}
            style={styles.bottomTab}
          >
            <Text style={[styles.bottomTabIcon, selected && styles.bottomTabSelected]}>{tab.icon}</Text>
            <Text style={[styles.bottomTabLabel, selected && styles.bottomTabSelected]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function CustomerProfileCard({
  profile,
  visits,
  exhibitions,
  accessToken,
  fallbackPhoto,
  refreshing,
  onRefresh,
  onEditProfile,
  onSelectExhibition,
  onDeleteAccount,
}: {
  profile: unknown;
  visits: unknown[];
  exhibitions: Exhibition[];
  accessToken: string;
  fallbackPhoto?: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  onEditProfile: () => void;
  onSelectExhibition: (exhibitionId: number) => Promise<void>;
  onDeleteAccount: () => void;
}) {
  const data = isRecord(profile) ? profile : {};
  const name = typeof data.full_name === 'string' ? data.full_name : 'Customer';
  const email = typeof data.email === 'string' ? data.email : '';
  const verified = data.face_verified === true;
  const photoPath = typeof data.profile_photo === 'string'
    ? data.profile_photo
    : typeof data.profile_photo_url === 'string'
      ? data.profile_photo_url
      : typeof data.photo_url === 'string'
        ? data.photo_url
        : typeof data.image_url === 'string'
          ? data.image_url
          : fallbackPhoto;
  const visitRows = useMemo(() => buildCustomerVisitRows(visits), [visits]);
  const stallsVisited = getFirstNumber(data, ['stalls_visited', 'unique_stalls_visited', 'shops_visited', 'total_stalls_visited'])
    ?? visitRows.length;
  const totalCheckIns = getFirstNumber(data, ['total_check_ins', 'total_checkins', 'total_check_in_count', 'check_in_count', 'total_visits'])
    ?? visitRows.reduce((total, visit) => total + visit.checkInCount, 0);
  const registeredAt = formatCustomerTime(getFirstString(data, ['registered_at', 'registration_date', 'created_at']));
  const [customerSection, setCustomerSection] = useState<'cards' | 'footfall' | 'exhibitions'>('exhibitions');
  const [savedCardCount, setSavedCardCount] = useState(0);
  const [selectedExhibitionId, setSelectedExhibitionId] = useState<number | null>(
    getFirstNumber(data, ['selected_exhibition_id', 'exhibition_id']),
  );
  const [selectingExhibitionId, setSelectingExhibitionId] = useState<number | null>(null);
  const [exhibitionSelectionError, setExhibitionSelectionError] = useState('');
  const [exhibitionSelectionMessage, setExhibitionSelectionMessage] = useState('');
  const activeExhibitions = useMemo(
    () => exhibitions.filter((exhibition) => exhibition.is_active && exhibition.status === 'ACTIVE'),
    [exhibitions],
  );
  const selectedExhibition = activeExhibitions.find((exhibition) => exhibition.id === selectedExhibitionId) ?? null;
  const handleSavedCardCountChange = useCallback((count: number) => setSavedCardCount(count), []);
  const selectExhibition = async (exhibition: Exhibition) => {
    if (selectingExhibitionId !== null) return;
    setSelectingExhibitionId(exhibition.id);
    setExhibitionSelectionError('');
    setExhibitionSelectionMessage('');
    try {
      await onSelectExhibition(exhibition.id);
      setSelectedExhibitionId(exhibition.id);
      setExhibitionSelectionMessage(`${exhibition.name} selected. Your exhibition check-in has started.`);
    } catch (selectionError) {
      setExhibitionSelectionError(
        selectionError instanceof Error ? selectionError.message : 'Could not select this exhibition.',
      );
    } finally {
      setSelectingExhibitionId(null);
    }
  };

  return (
    <View style={styles.customerDashboard}>
        <View style={styles.customerProfileCard}>
          <View style={styles.customerProfileTop}>
          {photoPath ? (
            <Image
              resizeMode="contain"
              source={{ uri: apiAssetUrl(photoPath) }}
              style={styles.customerPhoto}
            />
          ) : (
            <View style={[styles.customerPhoto, styles.customerPhotoFallback]}>
              <Text style={styles.customerPhotoFallbackText}>{name.slice(0, 1).toUpperCase()}</Text>
            </View>
          )}
          <View style={styles.customerIdentity}>
            <View style={styles.customerNameRow}>
              <Text style={styles.customerName}>{name}</Text>
              <Text style={[styles.customerPassBadge, !verified && styles.customerPassBadgePending]}>
                {verified ? 'Verified Customer Pass' : 'Customer Pass'}
              </Text>
            </View>
            {email ? <Text style={styles.customerEmail}>{email}</Text> : null}
            {verified ? (
              <Text style={styles.customerBiometrics}>
                Biometrics active · ArcFace + AdaFace + FaceNet + MagFace
              </Text>
            ) : null}
            {registeredAt ? <Text style={styles.customerRegistered}>Registered: {registeredAt}</Text> : null}
          </View>
        </View>
        <View style={styles.customerProfileActions}>
          <Pressable accessibilityRole="button" onPress={onEditProfile} style={styles.customerEditProfileButton}>
            <Text style={styles.customerEditProfileText}>✎  Edit Profile</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={onDeleteAccount} style={styles.customerDeleteAccountButton}>
            <Text style={styles.customerDeleteAccountText}>▤  Delete Account</Text>
          </Pressable>
        </View>
        <View style={styles.customerStatsRow}>
          <View style={styles.customerStatCard}>
            <Text style={styles.customerStatLabel}>STALLS VISITED</Text>
            <Text style={styles.customerStatValue}>{stallsVisited}</Text>
          </View>
          <View style={styles.customerStatCard}>
            <Text style={styles.customerStatLabel}>TOTAL CHECK-INS</Text>
            <Text style={[styles.customerStatValue, styles.customerCheckInValue]}>{totalCheckIns}</Text>
          </View>
        </View>
        {selectedExhibition ? (
          <>
            <View style={styles.customerCheckedInBanner}>
              <Text style={styles.customerCheckedInText}>
                ✓  Checked into {selectedExhibition.name}. Your visitor pass and AI camera stall tracking are active.
              </Text>
            </View>
            <View style={styles.customerSelectedPass}>
              <View style={styles.customerSelectedPassInfo}>
                <View style={styles.customerSelectedPassMeta}>
                  <Text style={styles.customerSelectedPassBadge}>✓  SELECTED EXHIBITION PASS</Text>
                  <Text style={styles.customerSelectedPassCode}>Code: {selectedExhibition.exhibition_id}</Text>
                </View>
                <Text style={styles.customerSelectedPassName}>{selectedExhibition.name}</Text>
                <Text style={styles.customerSelectedPassDates}>
                  ▦  {formatExhibitionDate(selectedExhibition.start_date)} - {formatExhibitionDate(selectedExhibition.end_date)}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setCustomerSection('exhibitions')}
                style={styles.customerBrowseExhibitionsButton}
              >
                <Text style={styles.customerBrowseExhibitionsText}>▤  Browse / Select Exhibition</Text>
              </Pressable>
            </View>
          </>
        ) : null}
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.customerSectionTabs}
      >
        <CustomerDashboardTab
          icon="▤"
          label="My Saved Brand Cards"
          count={savedCardCount}
          selected={customerSection === 'cards'}
          onPress={() => setCustomerSection('cards')}
        />
        <CustomerDashboardTab
          icon="▦"
          label="My Stall Footfall History"
          count={visitRows.length}
          selected={customerSection === 'footfall'}
          onPress={() => setCustomerSection('footfall')}
        />
        <CustomerDashboardTab
          icon="▣"
          label="Available Exhibitions"
          count={activeExhibitions.length}
          selected={customerSection === 'exhibitions'}
          onPress={() => setCustomerSection('exhibitions')}
        />
      </ScrollView>

      <View style={customerSection === 'exhibitions' ? undefined : styles.customerSectionHidden}>
        <View style={styles.customerExhibitionPanel}>
          <View style={styles.customerExhibitionHeader}>
            <View style={styles.customerExhibitionHeadingCopy}>
              <Text style={styles.customerExhibitionTitle}>Available Exhibitions &amp; Expos</Text>
              <Text style={styles.customerExhibitionSubtitle}>
                Choose an exhibition to activate your pass, trigger check-in, and scope your visit footfall history.
              </Text>
            </View>
            <View style={styles.customerAvailableBadge}>
              <Text style={styles.customerAvailableBadgeText}>{activeExhibitions.length} Available</Text>
            </View>
          </View>
          {exhibitionSelectionError ? (
            <Text style={styles.customerExhibitionError}>{exhibitionSelectionError}</Text>
          ) : null}
          {exhibitionSelectionMessage ? (
            <Text style={styles.customerExhibitionSuccess}>{exhibitionSelectionMessage}</Text>
          ) : null}
          {activeExhibitions.length ? activeExhibitions.map((exhibition) => {
            const selected = selectedExhibitionId === exhibition.id;
            const selecting = selectingExhibitionId === exhibition.id;
            return (
              <View
                key={exhibition.id}
                style={[styles.customerExhibitionCard, selected && styles.customerExhibitionCardSelected]}
              >
                <View style={styles.customerExhibitionMetaRow}>
                  <Text style={styles.customerExhibitionCode}>{exhibition.exhibition_id}</Text>
                  <View style={[styles.customerExhibitionStatus, selected && styles.customerExhibitionStatusSelected]}>
                    <Text style={[styles.customerExhibitionStatusText, selected && styles.customerExhibitionStatusTextSelected]}>
                      {selected ? '✓  Active Pass' : 'ACTIVE'}
                    </Text>
                  </View>
                </View>
                <Text style={styles.customerExhibitionName}>{exhibition.name}</Text>
                {exhibition.venue_name ? (
                  <Text style={styles.customerExhibitionVenue}>{exhibition.venue_name}</Text>
                ) : null}
                <View style={styles.customerExhibitionDateRow}>
                  <Text style={styles.customerExhibitionCalendar}>▦</Text>
                  <Text style={styles.customerExhibitionDates}>
                    {formatExhibitionDate(exhibition.start_date)} - {formatExhibitionDate(exhibition.end_date)}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled: selected || selectingExhibitionId !== null }}
                  disabled={selected || selectingExhibitionId !== null}
                  onPress={() => void selectExhibition(exhibition)}
                  style={[
                    styles.customerExhibitionButton,
                    selected && styles.customerExhibitionButtonSelected,
                    selecting && styles.customerExhibitionButtonLoading,
                  ]}
                >
                  {selecting
                    ? <ActivityIndicator size="small" color={colors.white} />
                    : <Text style={[
                        styles.customerExhibitionButtonText,
                        selected && styles.customerExhibitionButtonTextSelected,
                      ]}>
                        {selected ? '✓  Pass Checked In & Active' : '▤  Select & Trigger Check-In'}
                      </Text>}
                </Pressable>
              </View>
            );
          }) : (
            <View style={styles.customerNoExhibitions}>
              <Text style={styles.customerNoExhibitionsText}>No active exhibitions are available to join right now.</Text>
            </View>
          )}
        </View>
      </View>

      <View style={customerSection === 'footfall' ? undefined : styles.customerSectionHidden}>
      <View style={styles.customerActivityCard}>
        <View style={styles.customerActivityHeader}>
          <View>
            <Text style={styles.customerActivityTitle}>My Exhibition Stalls &amp; Footfall History</Text>
            <Text style={styles.customerActivitySubtitle}>Stalls and pavilions you have entered during the exhibition</Text>
          </View>
          <View style={styles.customerActivityActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Refresh customer visits"
              disabled={refreshing}
              onPress={onRefresh}
              style={[styles.customerRefreshButton, refreshing && styles.customerActionDisabled]}
            >
              {refreshing
                ? <ActivityIndicator size="small" color={colors.green} />
                : <Text style={styles.customerRefreshText}>Refresh</Text>}
            </Pressable>
          </View>
        </View>
        <View style={styles.customerVisitHeading}>
          <Text style={styles.customerVisitHeadingText}>VISITED STALLS</Text>
          <Text style={styles.sectionMeta}>{visitRows.length} STALLS · {totalCheckIns} CHECK-INS</Text>
        </View>
        {visitRows.length ? visitRows.map((visit) => (
          <View key={visit.key} style={styles.customerVisitCard}>
            <View style={styles.customerVisitTopRow}>
              <View style={styles.customerVisitName}>
                <Text style={styles.customerVisitTitle}>{visit.stall}</Text>
                {visit.stallCode ? <Text style={styles.customerVisitCode}>{visit.stallCode}</Text> : null}
              </View>
              <Text style={styles.customerVisitCount}>
                {visit.checkInCount} {visit.checkInCount === 1 ? 'visit' : 'visits'}
              </Text>
            </View>
            {visit.brandName || visit.industry ? (
              <View style={styles.customerVisitBrandDetails}>
                {visit.brandName ? (
                  <Text style={styles.customerVisitBrandText}>
                    <Text style={styles.customerVisitBrandLabel}>Brand: </Text>{visit.brandName}
                  </Text>
                ) : null}
                {visit.industry ? <Text style={styles.customerVisitIndustry}>Industry: {visit.industry}</Text> : null}
              </View>
            ) : null}
            <View style={styles.customerVisitDetails}>
              <View style={styles.customerVisitTimes}>
                {visit.checkInCount > 1 ? (
                  <View style={styles.customerVisitTime}>
                    <Text style={styles.customerVisitLabel}>FIRST SEEN</Text>
                    <Text style={styles.customerVisitValue}>
                      {formatCustomerTime(visit.firstSeen) || '—'}
                    </Text>
                  </View>
                ) : null}
                <View style={styles.customerVisitTime}>
                  <Text style={styles.customerVisitLabel}>{visit.checkInCount > 1 ? 'LAST SEEN' : 'VISIT TIME'}</Text>
                  <Text style={styles.customerVisitValue}>
                    {formatCustomerTime(visit.checkInCount > 1 ? visit.lastSeen : visit.firstSeen || visit.lastSeen) || '—'}
                  </Text>
                </View>
              </View>
              {visit.snapshot ? (
                <Image
                  accessibilityLabel={`${visit.stall} camera snapshot`}
                  resizeMode="cover"
                  source={{ uri: apiAssetUrl(visit.snapshot) }}
                  style={styles.customerVisitSnapshot}
                />
              ) : null}
            </View>
          </View>
        )) : (
          <View style={styles.customerEmptyVisitState}>
            <Text style={styles.customerEmptyVisitIcon}>⌂</Text>
            <Text style={styles.customerEmptyVisitTitle}>No stall visits recorded yet</Text>
            <Text style={styles.customerEmptyVisitHint}>Walk past any exhibition stall camera to automatically record your check-in!</Text>
          </View>
        )}
      </View>
      </View>
      <View style={customerSection === 'cards' ? undefined : styles.customerSectionHidden}>
        <CustomerWalletScreen
          accessToken={accessToken}
          onCountChange={handleSavedCardCountChange}
          visits={visitRows}
        />
      </View>
    </View>
  );
}

function CustomerDashboardTab({
  icon,
  label,
  count,
  selected,
  onPress,
}: {
  icon: string;
  label: string;
  count: number;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.customerSectionTab,
        selected && styles.customerSectionTabActive,
      ]}
    >
      <Text style={[
        styles.customerSectionTabIcon,
        selected && styles.customerSectionTabTextActive,
      ]}>{icon}</Text>
      <Text style={[
        styles.customerSectionTabText,
        selected && styles.customerSectionTabTextActive,
      ]}>
        {label}
      </Text>
      <Text style={[
        styles.customerSectionTabCount,
        selected && styles.customerSectionTabCountActive,
      ]}>
        {count}
      </Text>
    </Pressable>
  );
}

type CustomerVisitRow = {
  key: string;
  stall: string;
  stallCode: string;
  checkInCount: number;
  firstSeen: string;
  lastSeen: string;
  snapshot: string | null;
  industry: string | null;
  stallId: number | null;
  brandId: number | null;
  brandName: string | null;
  brandCode: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getFirstString(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

function getFirstNumber(record: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function readBrandOverview(value: unknown): BrandOverviewDashboardData {
  const sources: Record<string, unknown>[] = [];
  let rows: unknown[] = [];
  let current: unknown = value;
  for (let depth = 0; depth < 4; depth += 1) {
    if (Array.isArray(current)) {
      rows = current;
      break;
    }
    if (!isRecord(current)) break;
    const record = current;
    sources.push(record);

    const rowList = ['brands', 'brand_overview', 'brand_metrics', 'items', 'results']
      .map((key) => record[key])
      .find(Array.isArray);
    if (Array.isArray(rowList)) {
      rows = rowList;
      break;
    }
    current = ['data', 'result', 'overview', 'summary']
      .map((key) => record[key])
      .find((item) => isRecord(item) || Array.isArray(item));
    if (current === undefined) break;
  }

  if (rows.length === 0) {
    const directRecord = [...sources].reverse().find((record) =>
      getFirstString(record, ['brand_name', 'name', 'brand']) !== null
      || getFirstNumber(record, ['total_stalls', 'stall_count', 'total_cameras', 'total_visitors']) !== null);
    if (directRecord) rows = [directRecord];
  }

  const brands = rows.filter(isRecord).map((record, index) => {
    const nestedBrand = isRecord(record.brand) ? record.brand : {};
    const stallDetails = ['stalls', 'shops', 'stall_details', 'stall_list']
      .map((key) => record[key])
      .find(Array.isArray);
    return {
      brandId: getFirstNumber(record, ['brand_id', 'id']) ?? getFirstNumber(nestedBrand, ['id', 'brand_id']),
      name: getFirstString(record, ['brand_name', 'name', 'brand'])
        ?? getFirstString(nestedBrand, ['name', 'brand_name'])
        ?? `Brand ${index + 1}`,
      totalStalls: getFirstNumber(record, ['total_stalls', 'stall_count', 'number_of_stalls'])
        ?? (Array.isArray(stallDetails) ? stallDetails.length : null),
      totalCameras: getFirstNumber(record, ['total_cameras', 'camera_count']),
      totalVisitors: getFirstNumber(record, ['total_visitors', 'unique_visitors', 'visitor_count']),
      currentOccupancy: getFirstNumber(record, ['current_occupancy', 'live_occupancy', 'total_occupancy']),
    };
  });
  const sumRows = (key: keyof Omit<BrandOverviewRow, 'name' | 'brandId'>): number | null => {
    const values = brands.map((brand) => brand[key]).filter((item): item is number => item !== null);
    return values.length ? values.reduce((total, item) => total + item, 0) : null;
  };
  const totalStalls = sources.map((record) => getFirstNumber(record, ['total_stalls', 'total_shops']))
    .find((item): item is number => item !== null) ?? sumRows('totalStalls');
  const totalCameras = sources.map((record) => getFirstNumber(record, ['total_cameras']))
    .find((item): item is number => item !== null) ?? sumRows('totalCameras');
  const totalVisitors = sources.map((record) => getFirstNumber(record, ['total_visitors', 'unique_visitors']))
    .find((item): item is number => item !== null) ?? sumRows('totalVisitors');
  const currentOccupancy = sources.map((record) => getFirstNumber(record, ['current_occupancy', 'live_occupancy']))
    .find((item): item is number => item !== null) ?? sumRows('currentOccupancy');

  if (totalStalls === null && brands.length === 0) {
    throw new Error('The brand overview response did not contain stall or brand data.');
  }
  return { totalStalls, totalCameras, totalVisitors, currentOccupancy, brands };
}

function readCustomerVisits(response: unknown, depth = 0): unknown[] {
  if (Array.isArray(response)) return response;
  if (!isRecord(response) || depth >= 4) {
    throw new Error('The server returned customer visits in an unexpected format.');
  }

  for (const key of ['visits', 'visit_history', 'history', 'items', 'results', 'records', 'checkins', 'check_ins', 'data']) {
    if (key in response) return readCustomerVisits(response[key], depth + 1);
  }

  throw new Error('The server returned customer visits in an unexpected format.');
}

function readProfileRecord(response: unknown): Record<string, unknown> {
  const profile = isRecord(response) && isRecord(response.data)
    ? response.data
    : isRecord(response) && isRecord(response.user)
      ? response.user
      : isRecord(response) && isRecord(response.profile)
        ? response.profile
        : response;
  if (!isRecord(profile)) throw new Error('The server returned an invalid profile response.');
  return profile;
}

async function uploadCustomerProfilePhoto(uri: string, accessToken: string): Promise<unknown> {
  if (Platform.OS === 'web') {
    const photoResponse = await fetch(uri);
    if (!photoResponse.ok) throw new Error('Could not read the captured profile photo.');
    const formData = new FormData();
    formData.append('profile_photo', await photoResponse.blob(), 'profile.jpg');
    return request<unknown>('/api/v1/customers/me', accessToken, {
      method: 'PATCH',
      body: formData,
    });
  }

  const photoFile = new File(uri);
  const response = await photoFile.createUploadTask(`${getApiUrl()}/api/v1/customers/me`, {
    uploadType: UploadType.MULTIPART,
    httpMethod: 'PATCH',
    fieldName: 'profile_photo',
    mimeType: 'image/jpeg',
    headers: { Authorization: `Bearer ${accessToken}` },
  }).uploadAsync();
  let payload: unknown = response.body;
  if (response.body) {
    try {
      payload = JSON.parse(response.body);
    } catch {
      payload = response.body;
    }
  }
  if (response.status < 200 || response.status >= 300) {
    const detail = isRecord(payload) ? payload.detail : null;
    const message = typeof detail === 'string'
      ? detail
      : Array.isArray(detail)
        ? detail.map((item) => isRecord(item) ? getFirstString(item, ['msg']) ?? 'Invalid request' : 'Invalid request').join('\n')
        : 'Could not update the customer profile photo.';
    throw new Error(message);
  }
  return payload;
}

function buildCustomerVisitRows(visits: unknown[]): CustomerVisitRow[] {
  const rows = new Map<string, CustomerVisitRow>();
  visits.forEach((value, index) => {
    const item = isRecord(value) ? value : {};
    const shop = isRecord(item.shop) ? item.shop : {};
    const stallRecord = isRecord(item.stall) ? item.stall : shop;
    const brand = [
      item.brand,
      item.brand_details,
      item.brand_info,
      item.brand_profile,
      stallRecord.brand,
      shop.brand,
    ].find(isRecord) ?? {};
    const stall = getFirstString(item, ['shop_name', 'stall_name', 'name'])
      ?? getFirstString(stallRecord, ['name', 'shop_name', 'stall_name'])
      ?? getFirstString(shop, ['name', 'shop_name', 'stall_name'])
      ?? `Stall visit ${index + 1}`;
    const stallCode = getFirstString(item, ['stall_code', 'shop_code'])
      ?? getFirstString(stallRecord, ['stall_code', 'shop_code'])
      ?? getFirstString(shop, ['stall_code', 'shop_code'])
      ?? '';
    const stallId = getFirstNumber(item, ['stall_id', 'shop_id'])
      ?? getFirstNumber(stallRecord, ['id', 'stall_id'])
      ?? getFirstNumber(shop, ['id', 'shop_id']);
    const brandId = getFirstNumber(item, ['brand_id'])
      ?? getFirstNumber(brand, ['id', 'brand_id']);
    const brandName = getFirstString(item, ['brand_name'])
      ?? getFirstString(brand, ['name', 'brand_name', 'company_name']);
    const brandCode = getFirstString(item, ['brand_code'])
      ?? getFirstString(brand, ['brand_code']);
    const industry = getFirstString(item, ['industry', 'brand_industry', 'category'])
      ?? getFirstString(brand, ['industry', 'category', 'sector'])
      ?? getFirstString(stallRecord, ['industry', 'category']);
    const groupKey = String(stallId ?? (stallCode || stall));
    const checkIn = isRecord(item.check_in) ? item.check_in : isRecord(item.checkin) ? item.checkin : {};
    const timeFields = ['visit_time', 'visit_datetime', 'visit_date', 'visited_at', 'check_in_at', 'checkin_at', 'check_in_time', 'checkin_time', 'check_in_timestamp', 'timestamp', 'created_at', 'createdAt'];
    const firstSeen = getFirstString(item, ['first_seen', 'first_seen_at', 'first_visit', ...timeFields])
      ?? getFirstString(checkIn, ['first_seen', 'first_seen_at', ...timeFields])
      ?? '';
    const lastSeen = getFirstString(item, ['last_seen', 'last_seen_at', 'last_visit', ...timeFields])
      ?? getFirstString(checkIn, ['last_seen', 'last_seen_at', ...timeFields])
      ?? '';
    const snapshot = getFirstString(item, ['camera_snapshot', 'snapshot_url', 'snapshot', 'image_url', 'photo_url']);
    const count = Math.max(0, getFirstNumber(item, ['checkin_count', 'check_in_count', 'visit_count', 'visits_count', 'total_check_ins', 'count']) ?? 1);
    const existing = rows.get(groupKey);
    if (!existing) {
      rows.set(groupKey, {
        key: groupKey,
        stall,
        stallCode,
        checkInCount: count,
        firstSeen,
        lastSeen,
        snapshot,
        industry,
        stallId,
        brandId,
        brandName,
        brandCode,
      });
      return;
    }

    existing.checkInCount += count;
    existing.firstSeen = chooseVisitTime(existing.firstSeen, firstSeen, 'earlier');
    existing.lastSeen = chooseVisitTime(existing.lastSeen, lastSeen, 'later');
    if (!existing.snapshot && snapshot) existing.snapshot = snapshot;
    if (existing.brandId === null) existing.brandId = brandId;
    existing.brandName = mergeVisitValues(existing.brandName, brandName);
    if (existing.brandCode === null) existing.brandCode = brandCode;
    existing.industry = mergeVisitValues(existing.industry, industry);
  });
  return [...rows.values()];
}

function mergeVisitValues(current: string | null, candidate: string | null): string | null {
  if (!candidate) return current;
  if (!current) return candidate;
  const values = current.split(' · ');
  return values.includes(candidate) ? current : `${current} · ${candidate}`;
}

function chooseVisitTime(current: string, candidate: string, direction: 'earlier' | 'later'): string {
  if (!current) return candidate;
  if (!candidate) return current;
  const currentTime = Date.parse(current);
  const candidateTime = Date.parse(candidate);
  if (!Number.isFinite(currentTime) || !Number.isFinite(candidateTime)) return current;
  return direction === 'earlier'
    ? candidateTime < currentTime ? candidate : current
    : candidateTime > currentTime ? candidate : current;
}

function formatCustomerTime(value: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
      timeZoneName: 'short',
    }).format(date);
}

function formatExhibitionDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat(undefined, { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

function RecentActivityScreen({
  dashboard,
  loading,
  error,
}: {
  dashboard: DashboardData | null;
  loading: boolean;
  error: string;
}) {
  const events = dashboard?.kind === 'shop' ? dashboard.value.recent_events : [];

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <View style={styles.activityHeader}>
        <Text style={styles.dateText}>LATEST UPDATES</Text>
        <Text style={styles.title}>Recent activity</Text>
        <Text style={styles.subtitle}>Visitor entries and exits for your stall.</Text>
      </View>
      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorTitle}>Could not load activity</Text>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : loading && !dashboard ? (
        <View style={styles.loadingPanel}><ActivityIndicator color={colors.green} /><Text style={styles.muted}>Loading activity…</Text></View>
      ) : dashboard?.kind === 'venue' ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>Activity not available</Text>
          <Text style={styles.muted}>Recent event details are available for stall accounts.</Text>
        </View>
      ) : dashboard?.kind === 'unassigned' ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyTitle}>No stall assigned yet</Text>
          <Text style={styles.muted}>Recent activity will appear once your account is linked to a stall.</Text>
        </View>
      ) : (
        <ActivityEventList events={events} />
      )}
    </ScrollView>
  );
}

function ActivityEventList({ events }: { events: CountEvent[] }) {
  return (
    <View style={styles.listCard}>
      {events.length ? events.map((event, index) => (
        <View key={event.id} style={[styles.eventRow, index > 0 && styles.rowBorder]}>
          <View style={[styles.eventMark, event.event_type === 'EXIT' && styles.eventMarkExit]}>
            <Text style={[styles.eventMarkText, event.event_type === 'EXIT' && styles.eventMarkTextExit]}>{event.event_type === 'ENTRY' ? '↑' : '↓'}</Text>
          </View>
          <View style={styles.shopInfo}>
            <Text style={styles.shopName}>{event.event_type === 'ENTRY' ? 'Visitor entry' : 'Visitor exit'}</Text>
            <Text style={styles.shopCode}>{new Date(event.timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</Text>
          </View>
          <Text style={styles.eventCount}>{event.count_delta > 0 ? '+' : ''}{event.count_delta}</Text>
        </View>
      )) : <Text style={styles.emptyInline}>No visitor events recorded today.</Text>}
    </View>
  );
}

function GalleryScreen({
  session,
  onBack,
}: {
  session: Session;
  onBack: () => void;
}) {
  const [showFullGallery, setShowFullGallery] = useState(false);
  const [galleryRefreshSignal, setGalleryRefreshSignal] = useState(0);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const loadCameras = useCallback(async (showRefreshIndicator = false) => {
    if (showRefreshIndicator) setRefreshing(true);
    setError('');
    try {
      const result = await request<Camera[]>('/api/v1/cameras', session.access_token);
      setCameras(result);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load camera status.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    if (showFullGallery) return;
    void loadCameras();
    const timer = setInterval(() => {
      void loadCameras();
    }, 5000);
    return () => clearInterval(timer);
  }, [loadCameras, showFullGallery]);

  return (
    <View style={styles.gallerySafeArea}>
      <View style={styles.galleryHeader}>
        <Pressable
          accessibilityLabel={showFullGallery ? 'Back to camera feeds' : 'Back to dashboard'}
          accessibilityRole="button"
          onPress={() => showFullGallery ? setShowFullGallery(false) : onBack()}
          style={styles.galleryBack}
        >
          <Text style={styles.galleryBackText}>‹</Text>
        </Pressable>
        <View style={styles.galleryHeading}>
          <Text style={styles.galleryTitle}>{showFullGallery ? 'All snapshots' : 'Camera feeds'}</Text>
          <Text style={styles.gallerySubtitle}>{showFullGallery ? 'Image gallery' : 'Live camera status & previews'}</Text>
        </View>
        {showFullGallery ? (
          <Pressable accessibilityRole="button" onPress={() => setGalleryRefreshSignal((value) => value + 1)} style={styles.galleryRefresh}>
            <Text style={styles.galleryRefreshText}>Refresh</Text>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => void loadCameras(true)} style={styles.galleryRefresh}>
            <Text style={styles.galleryRefreshText}>{refreshing ? 'Loading…' : 'Refresh'}</Text>
          </Pressable>
        )}
      </View>
      {showFullGallery ? (
        <GalleryImageScreen session={session} refreshSignal={galleryRefreshSignal} />
      ) : (
        <ScrollView contentContainerStyle={styles.cameraFeedList} refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void loadCameras(true)} tintColor={colors.green} />
        }>
          {loading ? (
            <View style={styles.cameraFeedMessage}><ActivityIndicator color={colors.green} /><Text style={styles.cameraFeedMuted}>Loading connected cameras…</Text></View>
          ) : error ? (
            <View style={styles.cameraFeedMessage}>
              <Text style={styles.cameraFeedError}>{error}</Text>
              <Pressable onPress={() => void loadCameras(true)}><Text style={styles.cameraFeedRetry}>Try again</Text></Pressable>
            </View>
          ) : cameras.length ? (
            cameras.map((camera) => <CameraFeedCard key={camera.id} camera={camera} />)
          ) : (
            <View style={styles.cameraFeedMessage}><Text style={styles.cameraFeedMuted}>No cameras are registered for this account.</Text></View>
          )}
          <Pressable onPress={() => { setError(''); setShowFullGallery(true); }} style={styles.allSnapshotsButton}>
            <Text style={styles.allSnapshotsText}>Browse all snapshots  →</Text>
          </Pressable>
        </ScrollView>
      )}
    </View>
  );
}

function CameraFeedCard({ camera }: { camera: Camera }) {
  const [imageError, setImageError] = useState(false);
  const imageUrl = camera.last_frame_path ? apiAssetUrl(camera.last_frame_path) : null;
  useEffect(() => setImageError(false), [imageUrl]);
  const lastSeen = camera.last_seen
    ? new Date(camera.last_seen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : 'No heartbeat yet';
  const online = camera.status === 'ONLINE';

  return (
    <View style={styles.cameraFeedCard}>
      <View style={styles.cameraFeedTitleRow}>
        <View style={[styles.cameraFeedDot, !online && styles.cameraFeedDotOffline]} />
        <Text numberOfLines={1} style={styles.cameraFeedName}>{camera.name}</Text>
        <View style={[styles.cameraFeedStatus, !online && styles.cameraFeedStatusOffline]}>
          <Text style={[styles.cameraFeedStatusText, !online && styles.cameraFeedStatusTextOffline]}>{camera.status}</Text>
        </View>
      </View>
      <Text style={styles.cameraFeedMeta}>IP Address: <Text style={styles.cameraFeedMetaValue}>{camera.ip_address || 'Not reported'}</Text></Text>
      <Text style={styles.cameraFeedMeta}>Last Heartbeat: <Text style={styles.cameraFeedMetaValue}>{lastSeen}</Text></Text>
      <View style={styles.cameraPreview}>
        <Text style={styles.cameraPreviewLabel}>LATEST CAPTURE PREVIEW</Text>
        {imageUrl && !imageError ? (
          <Image
            accessibilityLabel={`${camera.name} latest capture`}
            onError={() => setImageError(true)}
            resizeMode="cover"
            source={{ uri: imageUrl }}
            style={styles.cameraPreviewImage}
          />
        ) : (
          <View style={styles.cameraPreviewEmpty}>
            <Text style={styles.cameraFeedMuted}>{imageError ? 'Preview could not be loaded.' : 'Waiting for the first camera capture.'}</Text>
          </View>
        )}
      </View>
    </View>
  );
}

function LoadingScreen() {
  return (
    <SafeAreaView style={[styles.safeArea, styles.centered]}>
      <StatusBar style="dark" />
      <View style={styles.brandMark}><Text style={styles.brandGlyph}>E</Text></View>
      <ActivityIndicator color={colors.green} style={styles.bootSpinner} />
    </SafeAreaView>
  );
}

function LoginScreen(props: {
  email: string;
  password: string;
  fullName: string;
  phone: string;
  company: string;
  designation: string;
  profilePhotoUri: string;
  registrationVisible: boolean;
  error: string;
  loading: boolean;
  onEmailChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
  onFullNameChange: (value: string) => void;
  onPhoneChange: (value: string) => void;
  onCompanyChange: (value: string) => void;
  onDesignationChange: (value: string) => void;
  onProfilePhotoChange: (value: string) => void;
  onRegistrationVisibleChange: (visible: boolean) => void;
  onSubmit: () => void;
  onRegister: () => void;
}) {
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [registrationPasswordVisible, setRegistrationPasswordVisible] = useState(false);
  const [cameraVisible, setCameraVisible] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [capturingSelfie, setCapturingSelfie] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const passwordInput = useRef<TextInputInstance>(null);
  const cameraRef = useRef<CameraView>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const closeCamera = () => {
    setCameraVisible(false);
    setCameraReady(false);
  };

  const openCamera = async () => {
    try {
      const permission = cameraPermission?.granted
        ? cameraPermission
        : await requestCameraPermission();
      if (!permission.granted) {
        Alert.alert('Camera permission required', 'Allow camera access to capture your selfie.');
        return;
      }
      setCameraError('');
      setCameraReady(false);
      setCameraVisible(true);
    } catch (cameraPermissionError) {
      Alert.alert(
        'Camera unavailable',
        cameraPermissionError instanceof Error ? cameraPermissionError.message : 'Could not request camera access.',
      );
    }
  };

  const captureSelfie = async () => {
    if (!cameraRef.current || !cameraReady || capturingSelfie) return;
    setCapturingSelfie(true);
    try {
      const picture = await cameraRef.current.takePictureAsync({ quality: 1 });
      if (!picture.uri) throw new Error('The camera did not return an image.');
      const uri = Platform.OS === 'web' && !picture.uri.startsWith('data:')
        ? `data:image/jpeg;base64,${picture.uri}`
        : picture.uri;
      props.onProfilePhotoChange(uri);
      closeCamera();
    } catch (captureError) {
      Alert.alert(
        'Could not capture selfie',
        captureError instanceof Error ? captureError.message : 'Please try taking the photo again.',
      );
    } finally {
      setCapturingSelfie(false);
    }
  };

  return (
    <View style={loginStyles.root}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={loginStyles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={loginStyles.scroll}
          keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
          keyboardShouldPersistTaps="handled"
          bounces={false}
        >
          {/* ── Hero header ── */}
          <View style={loginStyles.hero}>
            <SafeAreaView>
              <View style={loginStyles.heroBrand}>
                <View style={loginStyles.heroMark}><Text style={loginStyles.heroGlyph}>E</Text></View>
                <Text style={loginStyles.heroAppName}>EXHIBIT<Text style={loginStyles.heroAppAccent}>VISION</Text></Text>
              </View>
              <Text style={loginStyles.heroTagline}>SMART VENUE INTELLIGENCE</Text>
              <Text style={loginStyles.heroHeadline}>Every visit{'\n'}counts.</Text>
              <Text style={loginStyles.heroSub}>Sign in to see your visitor traffic, occupancy and stall performance.</Text>
            </SafeAreaView>
            {/* decorative dots */}
            <View style={loginStyles.decoRow}>
              {[0.12, 0.18, 0.10, 0.22, 0.08, 0.15, 0.20].map((o, i) => (
                <View key={i} style={[loginStyles.decoDot, { opacity: o }]} />
              ))}
            </View>
          </View>

          {/* ── Form card ── */}
          <View style={loginStyles.formCard}>
            {/* Email */}
            <Text style={loginStyles.fieldLabel}>EMAIL ADDRESS</Text>
            <View style={loginStyles.inputWrap}>
              <Text style={loginStyles.inputIcon}>✉</Text>
              <TextInput
                autoCapitalize="none"
                autoComplete="username"
                keyboardType="email-address"
                onSubmitEditing={() => passwordInput.current?.focus()}
                onChangeText={props.onEmailChange}
                placeholder="you@company.com"
                placeholderTextColor="#A4AEA7"
                returnKeyType="next"
                style={loginStyles.inputField}
                textContentType="username"
                value={props.email}
              />
            </View>

            {/* Password */}
            <Text style={[loginStyles.fieldLabel, { marginTop: 18 }]}>PASSWORD</Text>
            <View style={loginStyles.inputWrap}>
              <Text style={loginStyles.inputIcon}>🔒</Text>
              <TextInput
                autoComplete="current-password"
                importantForAutofill="yes"
                onChangeText={props.onPasswordChange}
                onSubmitEditing={props.onSubmit}
                placeholder="Enter your password"
                placeholderTextColor="#A4AEA7"
                ref={passwordInput}
                returnKeyType="go"
                secureTextEntry={!passwordVisible}
                style={loginStyles.inputField}
                textContentType="password"
                value={props.password}
              />
              <Pressable
                accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => setPasswordVisible(!passwordVisible)}
                style={loginStyles.eyeBtn}
              >
                <EyeIcon visible={passwordVisible} />
              </Pressable>
            </View>

            {/* Error */}
            {props.error ? (
              <View style={loginStyles.errorBox}>
                <Text style={loginStyles.errorText}>⚠  {props.error}</Text>
              </View>
            ) : null}

            {/* Submit */}
            <Pressable
              disabled={props.loading || !props.email.trim() || !props.password}
              onPress={props.onSubmit}
              style={({ pressed }) => [
                loginStyles.submitBtn,
                (props.loading || !props.email.trim() || !props.password) && loginStyles.submitDisabled,
                pressed && loginStyles.submitPressed,
              ]}
            >
              {props.loading ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={loginStyles.submitText}>Sign in  →</Text>
              )}
            </Pressable>

            <Text style={loginStyles.visitorPrompt}>Visiting an exhibition or store?</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => props.onRegistrationVisibleChange(true)}
              style={loginStyles.visitorButton}
            >
              <Text style={loginStyles.visitorIcon}>👤</Text>
              <Text style={loginStyles.visitorButtonText}>Register as Customer (Visitor Pass)</Text>
            </Pressable>

            <View style={loginStyles.secureRow}>
              <Text style={loginStyles.lockIcon}>🛡️</Text>
              <Text style={loginStyles.secureNote}>Secure access for venue teams and stall owners</Text>
            </View>
          </View>

          {/* Footer */}
          <Text style={loginStyles.footer}>EXHIBITVISION · CUSTOMER COUNTING & ANALYTICS</Text>
        </ScrollView>
      </KeyboardAvoidingView>

      <Modal
        animationType="fade"
        onRequestClose={() => props.onRegistrationVisibleChange(false)}
        transparent
        visible={props.registrationVisible && !cameraVisible}
      >
        <View style={loginStyles.modalBackdrop}>
          <View style={loginStyles.registrationModal}>
            <View style={loginStyles.modalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={loginStyles.modalTitle}>Customer Registration &amp; Biometric Pass</Text>
                <Text style={loginStyles.modalSubtitle}>Deep face verification &amp; duplicate detection</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close customer registration"
                hitSlop={10}
                onPress={() => props.onRegistrationVisibleChange(false)}
                style={loginStyles.modalClose}
              >
                <Text style={loginStyles.modalCloseText}>×</Text>
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" style={loginStyles.modalForm}>
              <Text style={loginStyles.modalLabel}>Full Name</Text>
              <TextInput
                autoCapitalize="words"
                onChangeText={props.onFullNameChange}
                placeholder="e.g. John Doe"
                placeholderTextColor="#7E8B9D"
                style={loginStyles.modalInput}
                value={props.fullName}
              />

              <Text style={loginStyles.modalLabel}>Email Address</Text>
              <TextInput
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                onChangeText={props.onEmailChange}
                placeholder="e.g. john@example.com"
                placeholderTextColor="#7E8B9D"
                style={loginStyles.modalInput}
                textContentType="emailAddress"
                value={props.email}
              />

              <Text style={loginStyles.modalLabel}>Password</Text>
              <View style={loginStyles.modalPasswordWrap}>
                <TextInput
                  autoComplete="new-password"
                  onChangeText={props.onPasswordChange}
                  placeholder="At least 6 characters"
                  placeholderTextColor="#7E8B9D"
                  secureTextEntry={!registrationPasswordVisible}
                  style={[loginStyles.modalInput, loginStyles.modalPasswordInput]}
                  textContentType="newPassword"
                  value={props.password}
                />
                <Pressable
                  accessibilityLabel={registrationPasswordVisible ? 'Hide password' : 'Show password'}
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => setRegistrationPasswordVisible((visible) => !visible)}
                  style={loginStyles.modalPasswordToggle}
                >
                  <EyeIcon visible={registrationPasswordVisible} />
                </Pressable>
              </View>

              <Text style={loginStyles.modalLabel}>Phone (Optional)</Text>
              <TextInput
                autoComplete="tel"
                keyboardType="phone-pad"
                onChangeText={props.onPhoneChange}
                placeholder="Phone number"
                placeholderTextColor="#7E8B9D"
                style={loginStyles.modalInput}
                value={props.phone}
              />

              <Text style={loginStyles.modalLabel}>Company (Optional)</Text>
              <TextInput
                autoCapitalize="words"
                onChangeText={props.onCompanyChange}
                placeholder="Company name"
                placeholderTextColor="#7E8B9D"
                style={loginStyles.modalInput}
                value={props.company}
              />

              <Text style={loginStyles.modalLabel}>Designation (Optional)</Text>
              <TextInput
                autoCapitalize="words"
                onChangeText={props.onDesignationChange}
                placeholder="Job title"
                placeholderTextColor="#7E8B9D"
                style={loginStyles.modalInput}
                value={props.designation}
              />

              <Text style={loginStyles.modalLabel}>Profile Photo (Front Face for Biometric Matching)</Text>
              <View style={loginStyles.photoRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={props.profilePhotoUri ? 'Retake selfie' : 'Take selfie'}
                  accessibilityHint="Opens the front camera."
                  onPress={() => void openCamera()}
                  style={loginStyles.photoFrame}
                >
                  {props.profilePhotoUri ? (
                    <Image
                      resizeMode="contain"
                      source={{ uri: props.profilePhotoUri }}
                      style={loginStyles.modalPhotoPreview}
                    />
                  ) : (
                    <Text style={loginStyles.cameraIcon}>📷</Text>
                  )}
                </Pressable>
              </View>
              <Text style={loginStyles.biometricHint}>
                ArcFace, AdaFace, FaceNet &amp; MagFace verify your face and check for duplicate accounts.
              </Text>
            </ScrollView>

            {props.error ? <Text style={loginStyles.modalError}>{props.error}</Text> : null}

            <View style={loginStyles.modalActions}>
              <Pressable
                onPress={() => props.onRegistrationVisibleChange(false)}
                style={loginStyles.cancelButton}
              >
                <Text style={loginStyles.cancelButtonText}>Cancel</Text>
              </Pressable>
              <Pressable
                disabled={
                  props.loading ||
                  !props.fullName.trim() ||
                  !props.email.trim() ||
                  props.password.length < 6 ||
                  !props.profilePhotoUri
                }
                onPress={props.onRegister}
                style={[
                  loginStyles.verifyButton,
                  (props.loading ||
                    !props.fullName.trim() ||
                    !props.email.trim() ||
                    props.password.length < 6 ||
                    !props.profilePhotoUri) && loginStyles.verifyButtonDisabled,
                ]}
              >
                {props.loading ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={loginStyles.verifyButtonText}>🛡️ Verify Face &amp; Register Pass</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        animationType="slide"
        onRequestClose={closeCamera}
        statusBarTranslucent
        visible={cameraVisible}
      >
        <View style={loginStyles.cameraScreen}>
          {cameraVisible ? (
            <CameraView
              ref={cameraRef}
              style={loginStyles.cameraPreview}
              facing="front"
              mirror
              onCameraReady={() => setCameraReady(true)}
              onMountError={({ message }) => {
                setCameraReady(false);
                setCameraError(message);
              }}
            />
          ) : null}
          <SafeAreaView style={loginStyles.cameraOverlay}>
            <View style={loginStyles.cameraHeader}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel selfie capture"
                onPress={closeCamera}
                style={loginStyles.cameraCancel}
              >
                <Text style={loginStyles.cameraCancelText}>Cancel</Text>
              </Pressable>
              <Text style={loginStyles.cameraTitle}>Take your selfie</Text>
              <View style={loginStyles.cameraHeaderSpacer} />
            </View>
            <View style={loginStyles.cameraGuideArea}>
              <View pointerEvents="none" style={loginStyles.cameraFaceGuide} />
              <Text style={loginStyles.cameraInstruction}>Center your full face inside the frame</Text>
            </View>
            <View style={loginStyles.cameraControls}>
              {cameraError ? <Text style={loginStyles.cameraError}>{cameraError}</Text> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Capture selfie"
                disabled={!cameraReady || capturingSelfie}
                onPress={() => void captureSelfie()}
                style={[loginStyles.cameraShutter, (!cameraReady || capturingSelfie) && loginStyles.cameraShutterDisabled]}
              >
                {capturingSelfie ? (
                  <ActivityIndicator color={colors.green} />
                ) : (
                  <View style={loginStyles.cameraShutterInner} />
                )}
              </Pressable>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </View>
  );
}

const loginStyles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.green },
  flex: { flex: 1 },
  scroll: { flexGrow: 1 },

  /* ── Hero ── */
  hero: { backgroundColor: colors.green, paddingHorizontal: 28, paddingTop: 18, paddingBottom: 32, overflow: 'hidden' },
  heroBrand: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop:40},
  heroMark: { width: 36, height: 36, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  heroGlyph: { color: colors.white, fontSize: 21, fontWeight: '800', fontStyle: 'italic' },
  heroAppName: { color: colors.white, fontSize: 13, fontWeight: '800', letterSpacing: 1.15 },
  heroAppAccent: { fontWeight: '500', opacity: 0.8 },
  heroTagline: { color: '#A8DFC4', fontSize: 10, fontWeight: '800', letterSpacing: 1.6, marginTop: 30 },
  heroHeadline: { color: colors.white, fontSize: 40, lineHeight: 44, letterSpacing: -1.8, fontWeight: '700', marginTop: 10 },
  heroSub: { color: '#C3E8D3', fontSize: 14, lineHeight: 21, marginTop: 12, maxWidth: 290 },
  decoRow: { flexDirection: 'row', gap: 18, marginTop: 22, justifyContent: 'center' },
  decoDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.white },

  /* ── Form card ── */
  formCard: {
    flex: 1,
    backgroundColor: colors.canvas,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 26,
    paddingTop: 28,
    paddingBottom: 16,
    marginTop: -4,
  },
  visitorPrompt: { color: '#6F7D75', fontSize: 12, textAlign: 'center', marginTop: 18, marginBottom: 8 },
  visitorButton: { minHeight: 52, borderRadius: 12, borderWidth: 1, borderColor: '#8ABDE2', backgroundColor: '#DCEBFA', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  visitorIcon: { fontSize: 14 },
  visitorButtonText: { color: '#165D9C', fontSize: 12, fontWeight: '700' },

  /* ── Fields ── */
  fieldLabel: { color: '#65736A', fontSize: 10, fontWeight: '800', letterSpacing: 1.1, marginBottom: 8 },
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderRadius: 14,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: 14,
    gap: 10,
  },
  inputIcon: { fontSize: 15, opacity: 0.45 },
  inputField: { flex: 1, height: '100%', color: colors.ink, fontSize: 14 },
  eyeBtn: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },

  /* ── Error ── */
  errorBox: { backgroundColor: '#FFF2EF', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 14, marginTop: 12 },
  errorText: { color: '#9F423A', fontSize: 12 },

  /* ── Submit ── */
  submitBtn: {
    backgroundColor: colors.green,
    height: 54,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
    shadowColor: colors.green,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.28,
    shadowRadius: 12,
    elevation: 6,
  },
  submitDisabled: { opacity: 0.5 },
  submitPressed: { opacity: 1 },
  submitText: { color: colors.white, fontSize: 15, fontWeight: '700', letterSpacing: 0.3 },

  /* ── Secure note ── */
  secureRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, marginTop: 18 },
  lockIcon: { fontSize: 13 },
  secureNote: { color: '#8C9890', fontSize: 11 },

  /* ── Footer ── */
  footer: { color: '#A0AAA3', fontSize: 9, letterSpacing: 1, textAlign: 'center', paddingVertical: 14, backgroundColor: colors.canvas },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(21, 34, 30, 0.46)', justifyContent: 'center', padding: 14 },
  registrationModal: { width: '100%', maxHeight: '92%', borderRadius: 18, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE5DF', overflow: 'hidden', shadowColor: '#15221E', shadowOpacity: 0.16, shadowRadius: 18, elevation: 12 },
  modalHeader: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 18, paddingTop: 18, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#E6EBE7', backgroundColor: '#F7FAF8' },
  modalTitle: { color: '#15221E', fontSize: 16, fontWeight: '800' },
  modalSubtitle: { color: '#718078', fontSize: 11, marginTop: 5 },
  modalClose: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#E8F4EE', alignItems: 'center', justifyContent: 'center' },
  modalCloseText: { color: '#52635A', fontSize: 22, lineHeight: 24 },
  modalForm: { paddingHorizontal: 18, paddingTop: 12 },
  modalLabel: { color: '#52635A', fontSize: 11, fontWeight: '700', marginBottom: 7, marginTop: 10 },
  modalInput: { height: 48, borderRadius: 10, borderWidth: 1, borderColor: '#DDE5DF', backgroundColor: '#FFFFFF', color: '#15221E', paddingHorizontal: 12, fontSize: 13 },
  modalPasswordWrap: { position: 'relative', justifyContent: 'center' },
  modalPasswordInput: { paddingRight: 48 },
  modalPasswordToggle: { position: 'absolute', right: 4, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  photoFrame: { width: 96, height: 120, borderRadius: 10, borderWidth: 1, borderColor: '#DDE5DF', backgroundColor: '#F5F7F4', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  modalPhotoPreview: { width: 96, height: 120 },
  cameraIcon: { fontSize: 28, textAlign: 'center' },
  cameraScreen: { flex: 1, backgroundColor: '#07110E' },
  cameraPreview: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  cameraOverlay: { flex: 1, justifyContent: 'space-between', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 20 },
  cameraHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cameraCancel: { minWidth: 68, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 18, backgroundColor: 'rgba(0,0,0,0.42)' },
  cameraCancelText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600', textAlign: 'center' },
  cameraTitle: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  cameraHeaderSpacer: { width: 68 },
  cameraGuideArea: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  cameraFaceGuide: { width: 250, height: 330, maxWidth: '80%', borderWidth: 2, borderStyle: 'dashed', borderColor: '#FFFFFF', borderRadius: 125 },
  cameraInstruction: { color: '#FFFFFF', fontSize: 13, fontWeight: '600', marginTop: 20, textAlign: 'center', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 5 },
  cameraControls: { minHeight: 110, alignItems: 'center', justifyContent: 'center' },
  cameraError: { color: '#FFFFFF', fontSize: 12, textAlign: 'center', marginBottom: 12 },
  cameraShutter: { width: 78, height: 78, borderWidth: 5, borderColor: '#FFFFFF', borderRadius: 39, alignItems: 'center', justifyContent: 'center' },
  cameraShutterDisabled: { opacity: 0.55 },
  cameraShutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#FFFFFF' },
  biometricHint: { color: '#718078', fontSize: 10, lineHeight: 15, marginTop: 9, marginBottom: 4 },
  modalError: { color: '#9F423A', backgroundColor: '#FFF2EF', marginHorizontal: 18, marginTop: 8, borderRadius: 8, padding: 8, fontSize: 11 },
  modalActions: { flexDirection: 'row', gap: 10, paddingHorizontal: 18, paddingVertical: 14 },
  cancelButton: { flex: 0.7, height: 46, borderRadius: 10, backgroundColor: '#EEF2EF', alignItems: 'center', justifyContent: 'center' },
  cancelButtonText: { color: '#52635A', fontSize: 12, fontWeight: '700' },
  verifyButton: { flex: 1.3, height: 46, borderRadius: 10, backgroundColor: '#176B52', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  verifyButtonDisabled: { opacity: 0.45 },
  verifyButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800', textAlign: 'center' },
});

function EyeIcon({ visible }: { visible: boolean }) {
  return (
    <View style={styles.eyeIcon}>
      <View style={styles.eyeShape}>
        <View style={styles.eyePupil} />
      </View>
      {!visible ? <View style={styles.eyeSlash} /> : null}
    </View>
  );
}

function ProfileScreen({
  session,
  onLogout,
  onProfileUpdated,
}: {
  session: Session;
  onLogout: () => void;
  onProfileUpdated: (updates: Partial<Pick<Session, 'full_name' | 'email' | 'profile_photo'>>) => Promise<void>;
}) {
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [error, setError] = useState('');
  const [updateError, setUpdateError] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editFullName, setEditFullName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [photoPreviewUri, setPhotoPreviewUri] = useState<string | null>(null);
  const [cameraVisible, setCameraVisible] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [capturingPhoto, setCapturingPhoto] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [registeringNotifications, setRegisteringNotifications] = useState(false);
  const [notificationMessage, setNotificationMessage] = useState('');
  const [notificationError, setNotificationError] = useState('');
  const cameraRef = useRef<CameraView>(null);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  useEffect(() => {
    let active = true;
    void SecureStore.getItemAsync(PUSH_TOKEN_KEY)
      .then((token) => {
        if (active && token) setNotificationMessage('Notifications are enabled for this device.');
      })
      .catch((statusError: unknown) => {
        if (active) {
          setNotificationError(statusError instanceof Error
            ? statusError.message
            : 'Could not check notification registration.');
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const loadProfile = useCallback(async () => {
    setRefreshing(true);
    setError('');
    try {
      const profileEndpoint = session.role === 'customer' ? '/api/v1/customers/me' : '/api/v1/auth/me';
      const response = await request<unknown>(profileEndpoint, session.access_token);
      setProfile(readProfileRecord(response));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to load your profile.');
    } finally {
      setRefreshing(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const name = getFirstString(profile ?? {}, ['full_name', 'name']) ?? session.full_name;
  const email = getFirstString(profile ?? {}, ['email']) ?? session.email;
  const phone = getFirstString(profile ?? {}, ['phone', 'phone_number']) ?? '';
  const role = getFirstString(profile ?? {}, ['role']) ?? session.role;
  const normalizedRole = role.toLowerCase();
  const roleLabel = normalizedRole === 'admin'
    ? 'Stall Admin'
    : normalizedRole === 'superadmin'
      ? 'Superadmin'
      : normalizedRole === 'customer'
        ? 'Customer'
        : role.replace(/_/g, ' ');
  const photo = photoPreviewUri
    ?? getFirstString(profile ?? {}, ['profile_photo', 'profile_photo_url', 'photo_url', 'image_url'])
    ?? session.profile_photo
    ?? null;
  const photoSourceUri = photo
    ? /^(https?:|file:|content:|data:)/i.test(photo) ? photo : apiAssetUrl(photo)
    : null;
  const userId = getFirstNumber(profile ?? {}, ['id', 'user_id']) ?? session.user_id ?? null;
  const canEditProfile = session.role === 'customer' || session.role === 'superadmin';

  const enableNotifications = async () => {
    setRegisteringNotifications(true);
    setNotificationMessage('');
    setNotificationError('');
    try {
      await registerForPushNotificationsAsync(session.access_token);
      setNotificationMessage('Notifications are enabled for this device.');
    } catch (pushError) {
      setNotificationError(pushError instanceof Error
        ? pushError.message
        : 'Could not enable push notifications.');
    } finally {
      setRegisteringNotifications(false);
    }
  };

  const startEditing = () => {
    setEditFullName(name);
    setEditEmail(email);
    setEditPhone(phone);
    setEditPassword('');
    setUpdateError('');
    setEditing(true);
  };

  const saveProfile = async () => {
    const fullName = editFullName.trim();
    const nextEmail = editEmail.trim();
    if (!fullName || !nextEmail) {
      setUpdateError('Enter your full name and email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      setUpdateError('Enter a valid email address.');
      return;
    }
    if (!canEditProfile) {
      setUpdateError('Your account profile cannot be edited from this screen.');
      return;
    }
    if (session.role !== 'customer' && userId === null) {
      setUpdateError('Your account ID is missing, so the profile cannot be updated.');
      return;
    }

    setSaving(true);
    setUpdateError('');
    try {
      const endpoint = session.role === 'customer'
        ? '/api/v1/customers/me'
        : `/api/v1/users/${userId}`;
      const updates: { full_name: string; email: string; phone?: string | null; password?: string } = {
        full_name: fullName,
        email: nextEmail,
      };
      if (session.role === 'customer') updates.phone = editPhone.trim() || null;
      if (editPassword) updates.password = editPassword;
      await request<unknown>(endpoint, session.access_token, {
        method: session.role === 'customer' ? 'PATCH' : 'PUT',
        body: JSON.stringify(updates),
      });
      setProfile((current) => ({
        ...(current ?? {}),
        full_name: fullName,
        email: nextEmail,
        ...(session.role === 'customer' ? { phone: editPhone.trim() || null } : {}),
      }));
      setEditing(false);
      setEditPassword('');
      try {
        await onProfileUpdated({ full_name: fullName, email: nextEmail });
      } catch (sessionError) {
        setUpdateError(
          sessionError instanceof Error
            ? `Profile updated, but this device could not save the updated session: ${sessionError.message}`
            : 'Profile updated, but this device could not save the updated session.',
        );
      }
    } catch (saveError) {
      setUpdateError(saveError instanceof Error ? saveError.message : 'Unable to update your profile.');
    } finally {
      setSaving(false);
    }
  };

  const openPhotoCamera = async () => {
    try {
      const permission = cameraPermission?.granted
        ? cameraPermission
        : await requestCameraPermission();
      if (!permission.granted) {
        setUpdateError('Camera permission is required to update your profile photo.');
        return;
      }
      setUpdateError('');
      setCameraError('');
      setCameraReady(false);
      setCameraVisible(true);
    } catch (permissionError) {
      setUpdateError(permissionError instanceof Error ? permissionError.message : 'Could not open the camera.');
    }
  };

  const closePhotoCamera = () => {
    setCameraVisible(false);
    setCameraReady(false);
  };

  const captureAndUploadProfilePhoto = async () => {
    if (!cameraRef.current || !cameraReady || capturingPhoto) return;
    setCapturingPhoto(true);
    setCameraError('');
    try {
      const picture = await cameraRef.current.takePictureAsync({ quality: 1 });
      if (!picture.uri) throw new Error('The camera did not return an image.');
      const response = await uploadCustomerProfilePhoto(picture.uri, session.access_token);
      const responseProfile = isRecord(response) ? readProfileRecord(response) : null;
      let updatedProfile = responseProfile;
      let updatedPhoto = responseProfile
        ? getFirstString(responseProfile, ['profile_photo', 'profile_photo_url', 'photo_url', 'image_url'])
        : null;

      closePhotoCamera();
      setPhotoPreviewUri(picture.uri);
      setUpdateError('');
      if (!updatedPhoto) {
        try {
          updatedProfile = readProfileRecord(await request<unknown>('/api/v1/customers/me', session.access_token));
          updatedPhoto = getFirstString(updatedProfile, ['profile_photo', 'profile_photo_url', 'photo_url', 'image_url']);
        } catch (refreshError) {
          setUpdateError(
            refreshError instanceof Error
              ? `Photo uploaded, but the updated profile could not be loaded: ${refreshError.message}`
              : 'Photo uploaded, but the updated profile could not be loaded.',
          );
        }
      }

      if (updatedProfile) {
        setProfile((current) => ({ ...(current ?? {}), ...updatedProfile }));
      }
      if (updatedPhoto) {
        setPhotoPreviewUri(null);
        try {
          await onProfileUpdated({ profile_photo: updatedPhoto });
        } catch (sessionError) {
          setUpdateError(
            sessionError instanceof Error
              ? `Photo updated, but this device could not save the updated session: ${sessionError.message}`
              : 'Photo updated, but this device could not save the updated session.',
          );
        }
      }
    } catch (captureError) {
      setCameraError(captureError instanceof Error ? captureError.message : 'Could not update the profile photo.');
    } finally {
      setCapturingPhoto(false);
    }
  };

  return (
    <>
      <ScrollView
        contentContainerStyle={styles.profilePage}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadProfile()} tintColor={colors.green} />}
      >
      <View style={styles.profileHeader}>
        <Text style={styles.profileEyebrow}>ACCOUNT</Text>
        <Text style={styles.profileTitle}>My Profile</Text>
        <Text style={styles.profileSubtitle}>Manage your personal account details.</Text>
      </View>
      {error ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorTitle}>Could not refresh profile</Text>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}
      <View style={styles.profileCard}>
        <View style={styles.profileHero}>
          <View style={styles.profileAvatarWrap}>
            {photoSourceUri ? (
              <Image
                accessibilityLabel={`${name} profile photo`}
                resizeMode="cover"
                source={{ uri: photoSourceUri }}
                style={styles.profilePhoto}
              />
            ) : (
              <View style={[styles.profilePhoto, styles.profilePhotoFallback]}>
                <Text style={styles.profilePhotoInitial}>{name.slice(0, 1).toUpperCase()}</Text>
              </View>
            )}
          </View>
          <View style={styles.profileIdentity}>
            <Text style={styles.profileName}>{name}</Text>
            <Text style={styles.profileRole}>{roleLabel.toUpperCase()}</Text>
          </View>
          {session.role === 'customer' ? (
            <Pressable
              accessibilityRole="button"
              disabled={capturingPhoto}
              onPress={() => void openPhotoCamera()}
              style={[styles.profilePhotoUpdateButton, capturingPhoto && styles.customerActionDisabled]}
            >
              <Text style={styles.profilePhotoUpdateText}>
                {capturingPhoto ? 'Updating…' : photo ? 'Change photo' : 'Add photo'}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {editing ? (
          <View style={styles.profileDetails}>
            <View style={styles.profileField}>
              <Text style={styles.profileFieldLabel}>FULL NAME</Text>
              <TextInput
                autoCapitalize="words"
                editable={!saving}
                onChangeText={setEditFullName}
                style={styles.profileInput}
                value={editFullName}
              />
            </View>
            <View style={styles.profileField}>
              <Text style={styles.profileFieldLabel}>EMAIL ADDRESS</Text>
              <TextInput
                autoCapitalize="none"
                editable={!saving}
                keyboardType="email-address"
                onChangeText={setEditEmail}
                style={styles.profileInput}
                value={editEmail}
              />
            </View>
            {session.role === 'customer' ? (
              <View style={styles.profileField}>
                <Text style={styles.profileFieldLabel}>PHONE NUMBER (OPTIONAL)</Text>
                <TextInput
                  autoComplete="tel"
                  editable={!saving}
                  keyboardType="phone-pad"
                  onChangeText={setEditPhone}
                  style={styles.profileInput}
                  value={editPhone}
                />
              </View>
            ) : null}
            <View style={styles.profileField}>
              <Text style={styles.profileFieldLabel}>NEW PASSWORD (OPTIONAL)</Text>
              <TextInput
                autoCapitalize="none"
                editable={!saving}
                onChangeText={setEditPassword}
                secureTextEntry
                style={styles.profileInput}
                value={editPassword}
              />
            </View>
            <View style={styles.profileField}>
              <Text style={styles.profileFieldLabel}>ACCOUNT TYPE</Text>
              <Text style={styles.profileFieldValue}>{roleLabel}</Text>
            </View>
            <View style={styles.profileEditActions}>
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => { setEditing(false); setEditPassword(''); }}
                style={[styles.profileCancelButton, saving && styles.customerActionDisabled]}
              >
                <Text style={styles.profileCancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => void saveProfile()}
                style={[styles.profileSaveButton, saving && styles.customerActionDisabled]}
              >
                {saving
                  ? <ActivityIndicator size="small" color={colors.white} />
                  : <Text style={styles.profileSaveText}>Save changes</Text>}
              </Pressable>
            </View>
          </View>
        ) : (
          <>
            <View style={styles.profileDetails}>
              <View style={styles.profileField}>
                <Text style={styles.profileFieldLabel}>FULL NAME</Text>
                <Text style={styles.profileFieldValue}>{name}</Text>
              </View>
              <View style={styles.profileField}>
                <Text style={styles.profileFieldLabel}>EMAIL ADDRESS</Text>
                <Text style={styles.profileFieldValue}>{email}</Text>
              </View>
              {session.role === 'customer' ? (
                <View style={styles.profileField}>
                  <Text style={styles.profileFieldLabel}>PHONE NUMBER</Text>
                  <Text style={styles.profileFieldValue}>{phone || 'Not provided'}</Text>
                </View>
              ) : null}
              <View style={styles.profileField}>
                <Text style={styles.profileFieldLabel}>ACCOUNT TYPE</Text>
                <Text style={styles.profileFieldValue}>{roleLabel}</Text>
              </View>
            </View>
            {canEditProfile ? (
              <Pressable
                accessibilityRole="button"
                onPress={startEditing}
                style={styles.profileEditButton}
              >
                <Text style={styles.profileEditText}>Edit profile</Text>
              </Pressable>
            ) : (
              <Text style={styles.profileEditHint}>Contact your venue administrator to update your account.</Text>
            )}
          </>
        )}
      </View>
      <View style={styles.notificationCard}>
        <View style={styles.notificationCopy}>
          <Text style={styles.notificationTitle}>Push notifications</Text>
          <Text style={styles.notificationDescription}>Receive updates for this account on your device.</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          disabled={registeringNotifications}
          onPress={() => void enableNotifications()}
          style={[styles.notificationButton, registeringNotifications && styles.customerActionDisabled]}
        >
          {registeringNotifications
            ? <ActivityIndicator size="small" color={colors.white} />
            : <Text style={styles.notificationButtonText}>Enable</Text>}
        </Pressable>
        {notificationMessage ? <Text style={styles.notificationSuccess}>{notificationMessage}</Text> : null}
        {notificationError ? <Text accessibilityRole="alert" style={styles.notificationError}>{notificationError}</Text> : null}
      </View>
      {updateError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorTitle}>Could not update profile</Text>
          <Text style={styles.errorText}>{updateError}</Text>
        </View>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={onLogout}
        style={styles.profileLogoutButton}
      >
        <Text style={styles.profileLogoutText}>Log out</Text>
      </Pressable>
      </ScrollView>
      <Modal
        animationType="slide"
        onRequestClose={closePhotoCamera}
        statusBarTranslucent
        visible={cameraVisible}
      >
        <View style={loginStyles.cameraScreen}>
          {cameraVisible ? (
            <CameraView
              ref={cameraRef}
              style={loginStyles.cameraPreview}
              facing="front"
              mirror
              onCameraReady={() => setCameraReady(true)}
              onMountError={({ message }) => {
                setCameraReady(false);
                setCameraError(message);
              }}
            />
          ) : null}
          <SafeAreaView style={loginStyles.cameraOverlay}>
            <View style={loginStyles.cameraHeader}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel profile photo capture"
                onPress={closePhotoCamera}
                style={loginStyles.cameraCancel}
              >
                <Text style={loginStyles.cameraCancelText}>Cancel</Text>
              </Pressable>
              <Text style={loginStyles.cameraTitle}>Update profile photo</Text>
              <View style={loginStyles.cameraHeaderSpacer} />
            </View>
            <View style={loginStyles.cameraGuideArea}>
              <View pointerEvents="none" style={loginStyles.cameraFaceGuide} />
              <Text style={loginStyles.cameraInstruction}>Center your full face inside the frame</Text>
            </View>
            <View style={loginStyles.cameraControls}>
              {cameraError ? <Text style={loginStyles.cameraError}>{cameraError}</Text> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Capture profile photo"
                disabled={!cameraReady || capturingPhoto}
                onPress={() => void captureAndUploadProfilePhoto()}
                style={[loginStyles.cameraShutter, (!cameraReady || capturingPhoto) && loginStyles.cameraShutterDisabled]}
              >
                {capturingPhoto ? (
                  <ActivityIndicator color={colors.green} />
                ) : (
                  <View style={loginStyles.cameraShutterInner} />
                )}
              </Pressable>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
    </>
  );
}

function VenueDashboard({
  analytics,
  onAddStall,
}: {
  analytics: VenueAnalytics;
  onAddStall: () => void;
}) {
  return (
    <>
      <View style={styles.metricGrid}>
        <MetricCard label="IN VENUE NOW" value={analytics.current_venue_occupancy} note="visitors" accent />
        <MetricCard
          label="VISITS TODAY"
          value={analytics.total_venue_entries_today}
          note={`${analytics.total_venue_exits_today} exits · ${analytics.total_unique_visitors_today ?? 0} unique`}
        />
        <MetricCard label="ACTIVE STALLS" value={analytics.total_shops} note="across venue" />
        <MetricCard label="CAMERAS ONLINE" value={`${analytics.online_cameras}/${analytics.total_cameras}`} note={`${analytics.offline_cameras} offline`} />
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add booth or stall"
        onPress={onAddStall}
        style={styles.addStallButton}
      >
        <Text style={styles.addStallButtonText}>+ Add Booth / Stall</Text>
      </Pressable>
      <TrafficChart
        traffic={analytics.hourly_venue_traffic}
        title="Hourly Traffic Dynamics"
        subtitle="Hourly progression of visitor arrival and departure waves across all stalls"
        live
      />
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Busiest stalls</Text>
        <Text style={styles.sectionMeta}>TODAY</Text>
      </View>
      <View style={styles.listCard}>
        {analytics.busiest_shops.length ? analytics.busiest_shops.slice(0, 5).map((shop, index) => (
          <View key={shop.shop_id} style={[styles.shopRow, index > 0 && styles.rowBorder]}>
            <View style={styles.rankBadge}><Text style={styles.rankText}>{String(index + 1).padStart(2, '0')}</Text></View>
            <View style={styles.shopInfo}>
              <Text numberOfLines={1} style={styles.shopName}>{shop.name}</Text>
              <Text style={styles.shopCode}>{shop.stall_code} · {shop.total_entries} visits</Text>
            </View>
            <View style={styles.occupancyPill}><Text style={styles.occupancyText}>{Math.round(shop.capacity_percentage)}%</Text></View>
          </View>
        )) : <Text style={styles.emptyInline}>No stall activity recorded yet.</Text>}
      </View>
    </>
  );
}

function BrandOverviewDashboard({ overview }: { overview: BrandOverviewDashboardData }) {
  const savedCustomers = overview.savedCustomers ?? [];
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'ai' | 'digital'>('all');

  const isAiSource = (source: string) =>
    /(ai|camera|edge|check[\s_-]?in|booth[\s_-]?visit)/i.test(source) && !/manual/i.test(source);

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return savedCustomers.filter((customer) => {
      const matchesSource = sourceFilter === 'all'
        || (sourceFilter === 'ai' ? isAiSource(customer.source) : !isAiSource(customer.source));
      if (!matchesSource) return false;
      if (!q) return true;
      return [
        customer.fullName,
        customer.email,
        customer.phone,
        customer.company,
        customer.attendeeType,
        customer.brandName,
        customer.brandCode,
        customer.stallName,
        customer.stallCode,
        customer.notes,
        customer.visitorId,
      ]
        .filter((item): item is string => Boolean(item))
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [savedCustomers, searchQuery, sourceFilter]);

  return (
    <>
      <View style={styles.metricGrid}>
        <MetricCard
          label="ASSIGNED STALLS"
          value={overview.totalStalls ?? '—'}
          note="across your brand"
          accent
        />
        <MetricCard label="TOTAL CAMERAS" value={overview.totalCameras ?? '—'} note="assigned to your stalls" />
        <MetricCard label="TOTAL VISITORS" value={overview.totalVisitors ?? '—'} note="recognized across stalls" />
        <MetricCard label="LIVE OCCUPANCY" value={overview.currentOccupancy ?? '—'} note="visitors in your stalls" />
      </View>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Brand-wise stall overview</Text>
        <Text style={styles.sectionMeta}>{overview.brands.length} BRANDS</Text>
      </View>
      <View style={styles.listCard}>
        {overview.brandOverviewError ? (
          <Text style={styles.savedLeadError}>{overview.brandOverviewError}</Text>
        ) : overview.brands.length ? overview.brands.map((brand, index) => (
          <View key={`${brand.name}-${index}`} style={[styles.shopRow, index > 0 && styles.rowBorder]}>
            <View style={styles.rankBadge}><Text style={styles.rankText}>{String(index + 1).padStart(2, '0')}</Text></View>
            <View style={styles.shopInfo}>
              <Text numberOfLines={1} style={styles.shopName}>{brand.name}</Text>
              <Text style={styles.shopCode}>
                {brand.totalStalls ?? '—'} stalls · {brand.totalCameras ?? '—'} cameras · {brand.totalVisitors ?? '—'} visitors
              </Text>
            </View>
            <View style={styles.occupancyPill}>
              <Text style={styles.occupancyText}>{brand.currentOccupancy ?? '—'} inside</Text>
            </View>
          </View>
        )) : (
          <Text style={styles.emptyInline}>No assigned stalls were returned for this brand.</Text>
        )}
      </View>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Customers who saved my brands</Text>
        <Text style={styles.sectionMeta}>
          {overview.savedCustomersError ? 'UNAVAILABLE' : `${savedCustomers.length} SAVED`}
        </Text>
      </View>
      {savedCustomers.length > 0 ? (
        <View style={styles.savedLeadToolbar}>
          <TextInput
            accessibilityLabel="Search customers who saved my brands"
            onChangeText={setSearchQuery}
            placeholder="Search name, email, phone, company, brand..."
            placeholderTextColor="#8B9890"
            style={styles.savedLeadSearch}
            value={searchQuery}
          />
          <View style={styles.savedLeadFilters}>
            {([
              { id: 'all', label: `All (${savedCustomers.length})` },
              { id: 'digital', label: 'Saved Card' },
              { id: 'ai', label: 'AI Check-in' },
            ] as const).map((chip) => {
              const active = sourceFilter === chip.id;
              return (
                <Pressable
                  key={chip.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSourceFilter(chip.id)}
                  style={[styles.savedLeadFilterChip, active && styles.savedLeadFilterChipActive]}
                >
                  <Text style={[styles.savedLeadFilterText, active && styles.savedLeadFilterTextActive]}>
                    {chip.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      <View style={styles.listCard}>
        {overview.savedCustomersError ? (
          <Text style={styles.savedLeadError}>{overview.savedCustomersError}</Text>
        ) : filteredCustomers.length ? filteredCustomers.map((customer, index) => {
          const initials = customer.fullName.trim().split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase() || 'V';
          const companyRole = [customer.company, customer.attendeeType]
            .filter((value): value is string => Boolean(value))
            .join(' · ');
          const brandLabel = customer.brandName
            ? `${customer.brandName}${customer.brandCode ? ` (${customer.brandCode})` : ''}`
            : null;
          const stallLabel = customer.stallName ?? customer.stallCode;
          const location = [brandLabel, stallLabel]
            .filter((value): value is string => Boolean(value))
            .join(' · ');
          const sourceText = isAiSource(customer.source)
            ? 'AI Check-in'
            : customer.source
              ? customer.source.replace(/[_-]+/g, ' ')
              : 'Saved card';
          return (
            <View key={`${customer.id}-${index}`} style={[styles.savedLeadCard, index > 0 && styles.rowBorder]}>
              <View style={styles.savedLeadTop}>
                <View style={styles.rankBadge}>
                  <Text style={styles.rankText}>{initials}</Text>
                </View>
                <View style={styles.shopInfo}>
                  <Text numberOfLines={1} style={styles.savedLeadName}>{customer.fullName}</Text>
                  {companyRole ? (
                    <Text numberOfLines={1} style={styles.savedLeadCompany}>{companyRole}</Text>
                  ) : null}
                </View>
                <View style={styles.occupancyPill}>
                  <Text style={styles.occupancyText}>{sourceText}</Text>
                </View>
              </View>
              <View style={styles.savedLeadBody}>
                {customer.email ? (
                  <Text style={styles.savedLeadContact}>✉ {customer.email}</Text>
                ) : null}
                {customer.phone ? (
                  <Text style={styles.savedLeadContact}>☎ {customer.phone}</Text>
                ) : null}
                {!customer.email && !customer.phone ? (
                  <Text style={styles.savedLeadContact}>Contact details not shared</Text>
                ) : null}
                {location ? (
                  <Text style={styles.savedLeadDetails}>
                    {location}{customer.dwell ? ` · ${customer.dwell} dwell` : ''}
                  </Text>
                ) : null}
                {customer.notes ? (
                  <Text style={styles.savedLeadNotes}>Note: {customer.notes}</Text>
                ) : null}
                {(customer.visitorId || customer.savedAt) ? (
                  <Text style={styles.savedLeadDetails}>
                    {customer.visitorId ? `Visitor #${customer.visitorId}` : ''}
                    {customer.visitorId && customer.savedAt ? ' · ' : ''}
                    {customer.savedAt ? formatSavedLeadDate(customer.savedAt) : ''}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        }) : savedCustomers.length > 0 ? (
          <Text style={styles.emptyInline}>No saved customers match your current search or filter.</Text>
        ) : (
          <Text style={styles.emptyInline}>No customers have saved your brand cards yet.</Text>
        )}
      </View>
    </>
  );
}

function formatSavedLeadDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function ShopDashboard({
  analytics,
  onExport,
  onProvisionCameras,
}: {
  analytics: ShopAnalytics;
  onExport: () => Promise<void>;
  onProvisionCameras?: (shopId: number) => Promise<void>;
}) {
  const [exporting, setExporting] = useState(false);
  const [provisioning, setProvisioning] = useState(false);
  const occupancyPercent = analytics.max_capacity > 0
    ? Math.min(100, Math.max(0, analytics.capacity_percentage))
    : 0;
  const handleExport = async () => {
    setExporting(true);
    try {
      await onExport();
    } finally {
      setExporting(false);
    }
  };
  const handleProvision = async () => {
    if (!onProvisionCameras || provisioning) return;
    setProvisioning(true);
    try {
      await onProvisionCameras(analytics.shop_id);
    } finally {
      setProvisioning(false);
    }
  };
  return (
    <>
      <View style={styles.shopHero}>
        <View style={styles.shopHeroTop}>
          <View>
            <Text style={styles.heroEyebrow}>{analytics.stall_code} · {analytics.floor_zone}</Text>
            <Text style={styles.heroShopName}>{analytics.name}</Text>
          </View>
          <View style={styles.heroIcon}><Text style={styles.heroIconText}>⌂</Text></View>
        </View>
        <View style={styles.heroNumberRow}>
          <Text style={styles.heroNumber}>{analytics.current_occupancy}</Text>
          <Text style={styles.heroCapacity}> / {analytics.max_capacity} capacity</Text>
          <Text style={styles.heroPercent}>{Math.round(occupancyPercent)}%</Text>
        </View>
        <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${occupancyPercent}%` }]} /></View>
        <Text style={styles.heroCaption}>CURRENT OCCUPANCY</Text>
      </View>

      {analytics.max_capacity > 0 && analytics.current_occupancy >= analytics.max_capacity ? (
        <View accessibilityRole="alert" style={styles.capacityAlert}>
          <View style={styles.capacityAlertDot} />
          <View style={styles.capacityAlertCopy}>
            <Text style={styles.capacityAlertTitle}>Stall at capacity</Text>
            <Text style={styles.capacityAlertText}>
              Current occupancy has reached the configured limit of {analytics.max_capacity}.
            </Text>
          </View>
        </View>
      ) : null}

      <View style={styles.metricGrid}>
        <MetricCard
          label="ENTRIES TODAY"
          value={analytics.total_entries_today}
          note={`${analytics.unique_visitors_count ?? 0} unique visitors`}
        />
        <MetricCard label="EXITS TODAY" value={analytics.total_exits_today} note="tracked exits" />
      </View>

      <Pressable
        accessibilityRole="button"
        disabled={exporting}
        onPress={() => void handleExport()}
        style={[styles.shopExportButton, exporting && styles.customerActionDisabled]}
      >
        {exporting
          ? <ActivityIndicator size="small" color={colors.green} />
          : <Text style={styles.shopExportIcon}>↓</Text>}
        <Text style={styles.shopExportText}>{exporting ? 'Preparing CSV…' : 'Export stall traffic CSV'}</Text>
      </Pressable>

      <TrafficChart traffic={analytics.hourly_traffic} title="Traffic today" subtitle="Visitors by hour" />

      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Camera status</Text>
        <Text style={styles.sectionMeta}>{analytics.cameras.length} DEVICES</Text>
      </View>
      <View style={styles.listCard}>
        {analytics.cameras.length ? analytics.cameras.map((camera, index) => {
          const isOnline = camera.status === 'ONLINE';
          const lastSeenText = camera.last_seen
            ? new Date(camera.last_seen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
            : 'Never pinged';
          return (
            <View key={camera.id} style={[styles.cameraRow, index > 0 && styles.rowBorder]}>
              <View style={styles.cameraIcon}><Text style={styles.cameraIconText}>◉</Text></View>
              <View style={styles.shopInfo}>
                <Text style={styles.shopName}>{camera.name}</Text>
                <Text style={styles.shopCode}>
                  {camera.camera_type} CAMERA · IP: {camera.ip_address || 'Not assigned'} · Last ping: {lastSeenText}
                </Text>
              </View>
              <View style={styles.statusGroup}>
                <View style={[styles.statusDot, !isOnline && styles.statusDotOffline]} />
                <Text style={[styles.statusText, !isOnline && styles.statusOffline]}>{camera.status}</Text>
              </View>
            </View>
          );
        }) : (
          <View style={{ paddingVertical: 14, alignItems: 'center', gap: 8 }}>
            <Text style={styles.emptyInline}>No cameras registered for this stall.</Text>
            {onProvisionCameras ? (
              <Pressable
                accessibilityRole="button"
                disabled={provisioning}
                onPress={() => void handleProvision()}
                style={[styles.galleryRefresh, provisioning && styles.customerActionDisabled]}
              >
                <Text style={styles.galleryRefreshText}>
                  {provisioning ? 'Configuring…' : '⚡ Provision Default Cameras (Entry & Exit)'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        )}
      </View>

      {analytics.peak_hour ? <Text style={styles.peakNote}>Peak traffic is usually around {analytics.peak_hour}.</Text> : null}
    </>
  );
}

function MetricCard({ label, value, note, accent = false }: { label: string; value: number | string; note: string; accent?: boolean }) {
  return (
    <View style={[styles.metricCard, accent && styles.metricCardAccent]}>
      <Text style={[styles.metricLabel, accent && styles.metricLabelAccent]}>{label}</Text>
      <Text style={[styles.metricValue, accent && styles.metricValueAccent]}>{value}</Text>
      <Text style={[styles.metricNote, accent && styles.metricNoteAccent]}>{note}</Text>
    </View>
  );
}

function TrafficChart({
  traffic,
  title,
  subtitle,
  live = false,
}: {
  traffic: ShopAnalytics['hourly_traffic'];
  title: string;
  subtitle: string;
  live?: boolean;
}) {
  const [mode, setMode] = useState<'entries-exits' | 'net-flow'>('entries-exits');
  const hourlyPoints = Array.from({ length: 24 }, (_, hour) => ({ hour, entries: 0, exits: 0 }));
  traffic.forEach((point) => {
    const match = /^(\d{1,2})(?::\d{2})?(?::\d{2})?\s*(AM|PM)?$/i.exec(point.hour.trim());
    if (!match) return;
    let hour = Number(match[1]);
    if (match[2]) {
      if (hour < 1 || hour > 12) return;
      hour = hour % 12 + (match[2].toUpperCase() === 'PM' ? 12 : 0);
    }
    if (hour < 0 || hour > 23) return;
    hourlyPoints[hour].entries += point.entries;
    hourlyPoints[hour].exits += point.exits;
  });
  const netFlows = hourlyPoints.map((point) => point.entries - point.exits);
  const maxValue = Math.max(
    1,
    ...hourlyPoints.flatMap((point) => [point.entries, point.exits]),
    ...netFlows.map((flow) => Math.abs(flow)),
  );
  const middleTick = Math.ceil(maxValue / 2);
  const chartHasData = traffic.length > 0;
  return (
    <View style={styles.chartCard}>
      <View style={styles.chartHeading}>
        <View style={styles.chartHeadingText}>
          <Text style={styles.chartTitle}>{title}</Text>
          {live ? (
            <View style={styles.chartLiveBadge}>
              <View style={styles.chartLiveDot} />
              <Text style={styles.chartLiveText}>LIVE</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.chartSubtitle}>{subtitle}</Text>
      </View>
      {chartHasData ? (
        <>
          <View style={styles.chartModeSwitch}>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === 'entries-exits' }}
              onPress={() => setMode('entries-exits')}
              style={[styles.chartModeButton, mode === 'entries-exits' && styles.chartModeButtonActive]}
            >
              <Text style={[styles.chartModeText, mode === 'entries-exits' && styles.chartModeTextActive]}>Entries vs Exits</Text>
            </Pressable>
            <Pressable
              accessibilityRole="tab"
              accessibilityState={{ selected: mode === 'net-flow' }}
              onPress={() => setMode('net-flow')}
              style={[styles.chartModeButton, mode === 'net-flow' && styles.chartModeButtonActive]}
            >
              <Text style={[styles.chartModeText, mode === 'net-flow' && styles.chartModeTextActive]}>Net Flow Trend</Text>
            </Pressable>
          </View>
          <View style={styles.chartLegend}>
            {mode === 'entries-exits' ? (
              <>
                <View style={styles.legendItem}><View style={styles.legendEntry} /><Text style={styles.legendText}>Arrivals (Entries)</Text></View>
                <View style={styles.legendItem}><View style={styles.legendExit} /><Text style={styles.legendText}>Departures (Exits)</Text></View>
              </>
            ) : (
              <>
                <View style={styles.legendItem}><View style={styles.legendEntry} /><Text style={styles.legendText}>Positive net flow</Text></View>
                <View style={styles.legendItem}><View style={styles.legendExit} /><Text style={styles.legendText}>Negative net flow</Text></View>
              </>
            )}
          </View>
          <View style={styles.chartGraph}>
            <View style={styles.chartAxis}>
              <Text style={styles.chartAxisLabel}>{mode === 'net-flow' ? `+${maxValue}` : maxValue}</Text>
              <Text style={styles.chartAxisLabel}>{mode === 'net-flow' ? '0' : middleTick}</Text>
              <Text style={styles.chartAxisLabel}>{mode === 'net-flow' ? `−${maxValue}` : 0}</Text>
            </View>
            <View style={styles.chartPlot}>
              <View style={[styles.chartGridLine, styles.chartGridTop]} />
              <View style={[styles.chartGridLine, styles.chartGridMiddle]} />
              <View style={[styles.chartGridLine, styles.chartGridBottom]} />
              <View style={styles.chartBars}>
                {hourlyPoints.map((point) => {
                  const netFlow = netFlows[point.hour];
                  const netBarHeight = Math.abs(netFlow) / maxValue * 48;
                  return (
                    <View
                      accessibilityLabel={`${String(point.hour).padStart(2, '0')}:00: ${point.entries} arrivals, ${point.exits} departures, net flow ${netFlow}`}
                      key={point.hour}
                      style={styles.chartColumn}
                    >
                      {mode === 'entries-exits' ? (
                        <View style={styles.barPair}>
                          <View style={[styles.bar, styles.barEntry, { height: (point.entries / maxValue) * 112 }]} />
                          <View style={[styles.bar, styles.barExit, { height: (point.exits / maxValue) * 112 }]} />
                        </View>
                      ) : (
                        <View
                          style={[
                            styles.netFlowBar,
                            netFlow >= 0 ? styles.barEntry : styles.barExit,
                            { height: netBarHeight, top: netFlow >= 0 ? 56 - netBarHeight : 56 },
                          ]}
                        />
                      )}
                    </View>
                  );
                })}
              </View>
              <View style={styles.chartLabels}>
                {hourlyPoints.map((point) => {
                  const showLabel = point.hour % 3 === 0 || point.hour === 23;
                  return (
                    <Text key={point.hour} numberOfLines={1} style={styles.chartLabel}>
                      {showLabel ? String(point.hour).padStart(2, '0') : ''}
                    </Text>
                  );
                })}
              </View>
            </View>
          </View>
        </>
      ) : (
        <View style={styles.chartEmpty}><Text style={styles.muted}>Hourly traffic will appear as visitors arrive.</Text></View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: colors.canvas },
  tabContent: { flex: 1 },
  bottomTabBar: { minHeight: 62, flexDirection: 'row', backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.line },
  bottomTab: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 7, gap: 2 },
  bottomTabIcon: { color: colors.muted, fontSize: 21, lineHeight: 24 },
  bottomTabLabel: { color: colors.muted, fontSize: 10, fontWeight: '600' },
  bottomTabSelected: { color: colors.green, fontWeight: '800' },
  activityHeader: { marginTop: 40, marginBottom: 20 },
  page: { paddingHorizontal: 22, paddingBottom: 36 },
  profilePage: { flexGrow: 1, paddingHorizontal: 22, paddingTop: 24, paddingBottom: 32, gap: 14 },
  profileHeader: { marginBottom: 4 },
  profileEyebrow: { color: colors.green, fontSize: 10, fontWeight: '800', letterSpacing: 1.2, marginBottom: 5 },
  profileTitle: { color: colors.ink, fontSize: 26, lineHeight: 32, fontWeight: '800' },
  profileSubtitle: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 },
  profileCard: { backgroundColor: colors.white, borderRadius: 18, borderWidth: 1, borderColor: colors.line, padding: 16 },
  profileHero: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line, paddingBottom: 16 },
  profileAvatarWrap: { marginRight: 12 },
  profileIdentity: { flex: 1, minWidth: 0 },
  profilePhoto: { width: 74, height: 74, borderRadius: 37, backgroundColor: colors.mint, borderWidth: 2, borderColor: '#D5E9DD' },
  profilePhotoFallback: { alignItems: 'center', justifyContent: 'center' },
  profilePhotoInitial: { color: colors.greenDark, fontSize: 32, fontWeight: '800' },
  profilePhotoUpdateButton: { minHeight: 34, justifyContent: 'center', alignItems: 'center', borderRadius: 9, backgroundColor: colors.mint, paddingHorizontal: 9, marginLeft: 8 },
  profilePhotoUpdateText: { color: colors.green, fontSize: 10, fontWeight: '800' },
  profileName: { color: colors.ink, fontSize: 18, lineHeight: 23, fontWeight: '800' },
  profileRole: { alignSelf: 'flex-start', color: colors.green, backgroundColor: colors.mint, borderRadius: 12, fontSize: 9, fontWeight: '800', letterSpacing: 0.8, marginTop: 7, overflow: 'hidden', paddingHorizontal: 9, paddingVertical: 5 },
  profileDetails: { alignSelf: 'stretch', gap: 10, marginTop: 14 },
  profileField: { backgroundColor: colors.canvas, borderRadius: 11, paddingHorizontal: 13, paddingVertical: 12 },
  profileFieldLabel: { color: colors.muted, fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  profileFieldValue: { color: colors.ink, fontSize: 13, fontWeight: '600', marginTop: 5 },
  profileInput: { color: colors.ink, fontSize: 14, minHeight: 34, paddingVertical: 4 },
  profileEditButton: { alignSelf: 'stretch', minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.mint, marginTop: 16 },
  profileEditText: { color: colors.greenDark, fontSize: 12, fontWeight: '700' },
  profileEditHint: { alignSelf: 'stretch', color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 14, textAlign: 'center' },
  notificationCard: { gap: 11, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 15, padding: 14 },
  notificationCopy: { gap: 4 },
  notificationTitle: { color: colors.ink, fontSize: 14, fontWeight: '800' },
  notificationDescription: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  notificationButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.green, paddingHorizontal: 14 },
  notificationButtonText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  notificationSuccess: { color: colors.greenDark, fontSize: 12, lineHeight: 17 },
  notificationError: { color: '#9F423A', fontSize: 12, lineHeight: 17 },
  profileEditActions: { flexDirection: 'row', gap: 9, marginTop: 4 },
  profileCancelButton: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#EEF1EF' },
  profileCancelText: { color: colors.ink, fontSize: 12, fontWeight: '700' },
  profileSaveButton: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.green },
  profileSaveText: { color: colors.white, fontSize: 12, fontWeight: '700' },
  profileLogoutButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF2EF', borderWidth: 1, borderColor: '#F1D4CE', borderRadius: 11, paddingHorizontal: 14 },
  profileLogoutText: { color: '#9F423A', fontSize: 13, fontWeight: '700' },
  centered: { justifyContent: 'center', alignItems: 'center' },
  bootSpinner: { marginTop: 18 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 25 },
  brandLine: { flexDirection: 'row', alignItems: 'center', gap: 9 , marginTop:40 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop:40 },
  galleryButton: { height: 36, borderRadius: 11, backgroundColor: colors.mint, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, gap: 5 },
  galleryButtonIcon: { color: colors.green, fontSize: 16 },
  galleryButtonText: { color: colors.greenDark, fontSize: 11, fontWeight: '700' },
  brandMark: { width: 34, height: 34, borderRadius: 11, backgroundColor: colors.green, alignItems: 'center', justifyContent: 'center' },
  brandGlyph: { color: colors.white, fontSize: 20, fontWeight: '800', fontStyle: 'italic' },
  brandName: { color: colors.ink, fontSize: 13, fontWeight: '800', letterSpacing: 1.15 },
  brandAccent: { color: colors.green, fontWeight: '500' },
  logoutButton: { minHeight: 37, borderRadius: 10, backgroundColor: colors.mint, borderWidth: 1, borderColor: '#D5E9DD', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12 },
  logoutButtonText: { color: colors.greenDark, fontSize: 12, fontWeight: '700' },
  greeting: { marginBottom: 20 },
  dateText: { color: colors.green, fontSize: 10, fontWeight: '800', letterSpacing: 1.45, marginBottom: 8 },
  title: { color: colors.ink, fontSize: 27, lineHeight: 34, fontWeight: '700', letterSpacing: -0.8 },
  subtitle: { color: colors.muted, fontSize: 14, marginTop: 6 },
  liveLine: { height: 36, flexDirection: 'row', alignItems: 'center', marginBottom: 13, gap: 7 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#35A875' },
  liveLabel: { color: colors.greenDark, fontSize: 10, fontWeight: '800', letterSpacing: 1.2 },
  pullHint: { marginLeft: 'auto', color: '#929D96', fontSize: 11 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 11, marginBottom: 13 },
  metricCard: { width: '48%', flexGrow: 1, minHeight: 118, backgroundColor: colors.white, borderRadius: 15, padding: 15, borderWidth: 1, borderColor: colors.line },
  metricCardAccent: { backgroundColor: colors.green, borderColor: colors.green },
  metricLabel: { color: colors.muted, fontSize: 9, letterSpacing: 1, fontWeight: '800' },
  metricLabelAccent: { color: '#B9D7C8' },
  metricValue: { color: colors.ink, fontSize: 28, fontWeight: '700', letterSpacing: -0.9, marginTop: 10 },
  metricValueAccent: { color: colors.white },
  metricNote: { color: '#8B9890', fontSize: 11, marginTop: 3 },
  metricNoteAccent: { color: '#C5DFD0' },
  shopHero: { backgroundColor: colors.greenDark, borderRadius: 19, padding: 20, marginBottom: 13 },
  shopHeroTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  capacityAlert: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, backgroundColor: '#FFF4E8', borderWidth: 1, borderColor: '#F2D5B6', borderRadius: 12, padding: 12, marginBottom: 13 },
  capacityAlertDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.orange, marginTop: 4 },
  capacityAlertCopy: { flex: 1 },
  capacityAlertTitle: { color: '#96551F', fontSize: 12, fontWeight: '800' },
  capacityAlertText: { color: '#8A694B', fontSize: 11, lineHeight: 16, marginTop: 3 },
  shopExportButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 10, borderWidth: 1, borderColor: '#CDE5D7', backgroundColor: colors.mint, marginTop: -4, marginBottom: 14, paddingHorizontal: 12 },
  addStallButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: '#CDE5D7', backgroundColor: colors.mint, marginBottom: 14, paddingHorizontal: 14 },
  addStallButtonText: { color: colors.greenDark, fontSize: 13, fontWeight: '800' },
  shopExportIcon: { color: colors.green, fontSize: 17, fontWeight: '800' },
  shopExportText: { color: colors.greenDark, fontSize: 11, fontWeight: '800' },
  heroEyebrow: { color: '#B1D0C0', fontSize: 10, letterSpacing: 1, fontWeight: '700' },
  heroShopName: { color: colors.white, fontSize: 21, fontWeight: '700', marginTop: 6 },
  heroIcon: { width: 40, height: 40, borderRadius: 13, backgroundColor: 'rgba(255,255,255,0.12)', justifyContent: 'center', alignItems: 'center' },
  heroIconText: { color: colors.white, fontSize: 22 },
  heroNumberRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 23 },
  heroNumber: { color: colors.white, fontSize: 36, fontWeight: '700', letterSpacing: -1 },
  heroCapacity: { color: '#B9D1C4', fontSize: 12, marginLeft: 5 },
  heroPercent: { color: '#E8B278', fontSize: 14, fontWeight: '700', marginLeft: 'auto' },
  progressTrack: { height: 6, backgroundColor: 'rgba(255,255,255,0.16)', borderRadius: 5, marginTop: 10, overflow: 'hidden' },
  progressFill: { height: 6, backgroundColor: '#E7B16F', borderRadius: 5 },
  heroCaption: { color: '#AAC9B8', fontSize: 9, letterSpacing: 1.2, fontWeight: '700', marginTop: 9 },
  chartCard: { backgroundColor: colors.white, borderRadius: 19, padding: 16, marginBottom: 20, borderWidth: 1, borderColor: colors.line },
  chartHeading: { gap: 7 },
  chartHeadingText: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  chartTitle: { flex: 1, color: colors.ink, fontSize: 16, fontWeight: '800', letterSpacing: -0.2 },
  chartLiveBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 12, backgroundColor: colors.mint, paddingHorizontal: 8, paddingVertical: 5 },
  chartLiveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#2A9A75' },
  chartLiveText: { color: colors.green, fontSize: 8, fontWeight: '800', letterSpacing: 0.8 },
  chartSubtitle: { color: colors.muted, fontSize: 11, lineHeight: 16 },
  chartModeSwitch: { flexDirection: 'row', padding: 4, marginTop: 14, borderRadius: 12, backgroundColor: '#F1F5F2', borderWidth: 1, borderColor: colors.line },
  chartModeButton: { flex: 1, minHeight: 34, justifyContent: 'center', alignItems: 'center', borderRadius: 9, paddingHorizontal: 6 },
  chartModeButtonActive: { backgroundColor: colors.green },
  chartModeText: { color: colors.muted, fontSize: 10, fontWeight: '700', textAlign: 'center' },
  chartModeTextActive: { color: '#FFFFFF' },
  chartLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 14, marginBottom: 8 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendEntry: { width: 7, height: 7, borderRadius: 3, backgroundColor: colors.green },
  legendExit: { width: 7, height: 7, borderRadius: 3, backgroundColor: '#D96B62' },
  legendText: { color: colors.muted, fontSize: 9 },
  chartGraph: { flexDirection: 'row', marginTop: 3 },
  chartAxis: { width: 30, height: 112, justifyContent: 'space-between', paddingRight: 7 },
  chartAxisLabel: { color: '#8C9991', fontSize: 9, lineHeight: 11, textAlign: 'right' },
  chartPlot: { flex: 1, position: 'relative' },
  chartGridLine: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#E8EEEA' },
  chartGridTop: { top: 0 },
  chartGridMiddle: { top: 56 },
  chartGridBottom: { top: 111 },
  chartBars: { height: 112, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  chartColumn: { position: 'relative', flex: 1, height: 112, alignItems: 'center', justifyContent: 'flex-end' },
  barPair: { height: 112, flexDirection: 'row', alignItems: 'flex-end', gap: 1 },
  bar: { width: 5, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  netFlowBar: { position: 'absolute', width: 5, left: '50%', marginLeft: -2.5, borderRadius: 3 },
  barEntry: { backgroundColor: colors.green },
  barExit: { backgroundColor: '#D96B62' },
  chartLabels: { flexDirection: 'row', marginTop: 7 },
  chartLabel: { flex: 1, color: '#87938C', fontSize: 8, textAlign: 'center' },
  chartEmpty: { height: 105, justifyContent: 'center', alignItems: 'center' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, marginBottom: 10 },
  sectionTitle: { color: colors.ink, fontSize: 17, fontWeight: '700', letterSpacing: -0.25 },
  sectionMeta: { color: '#98A29C', fontSize: 9, letterSpacing: 1, fontWeight: '800' },
  listCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 15, paddingHorizontal: 14, marginBottom: 20 },
  shopRow: { flexDirection: 'row', alignItems: 'center', minHeight: 66, gap: 11 },
  rowBorder: { borderTopWidth: 1, borderTopColor: '#EEF1EF' },
  rankBadge: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#F1F5F2', justifyContent: 'center', alignItems: 'center' },
  rankText: { color: colors.green, fontWeight: '800', fontSize: 10 },
  shopInfo: { flex: 1 },
  shopName: { color: colors.ink, fontSize: 13, fontWeight: '600' },
  shopCode: { color: colors.muted, fontSize: 10, marginTop: 4, letterSpacing: 0.1 },
  savedLeadToolbar: { gap: 8, marginBottom: 10 },
  savedLeadSearch: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, color: colors.ink, fontSize: 12 },
  savedLeadFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  savedLeadFilterChip: { borderWidth: 1, borderColor: colors.line, backgroundColor: colors.white, borderRadius: 14, paddingHorizontal: 11, paddingVertical: 5 },
  savedLeadFilterChipActive: { borderColor: colors.green, backgroundColor: colors.mint },
  savedLeadFilterText: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  savedLeadFilterTextActive: { color: colors.green },
  savedLeadCard: { paddingVertical: 12, gap: 8 },
  savedLeadTop: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  savedLeadName: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  savedLeadCompany: { color: colors.green, fontSize: 10, fontWeight: '600', marginTop: 2 },
  savedLeadBody: { paddingLeft: 43, gap: 3 },
  savedLeadContact: { color: colors.ink, fontSize: 11 },
  savedLeadDetails: { color: '#7D8B83', fontSize: 10, marginTop: 1 },
  savedLeadNotes: { color: colors.muted, fontSize: 10, fontStyle: 'italic', marginTop: 2 },
  savedLeadError: { color: colors.red, fontSize: 12, paddingVertical: 16 },
  occupancyPill: { backgroundColor: colors.mint, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8 },
  occupancyText: { color: colors.green, fontSize: 10, fontWeight: '800' },
  cameraRow: { flexDirection: 'row', alignItems: 'center', minHeight: 65, gap: 11 },
  cameraIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: '#F1F5F2', alignItems: 'center', justifyContent: 'center' },
  cameraIconText: { color: colors.green, fontSize: 16 },
  statusGroup: { flexDirection: 'row', gap: 5, alignItems: 'center' },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#39A675' },
  statusDotOffline: { backgroundColor: colors.orange },
  statusText: { color: colors.green, fontSize: 9, fontWeight: '800' },
  statusOffline: { color: colors.orange },
  eventRow: { flexDirection: 'row', alignItems: 'center', minHeight: 62, gap: 11 },
  eventMark: { width: 31, height: 31, borderRadius: 10, backgroundColor: colors.mint, justifyContent: 'center', alignItems: 'center' },
  eventMarkExit: { backgroundColor: '#F6EEE5' },
  eventMarkText: { color: colors.green, fontSize: 17, fontWeight: '700' },
  eventMarkTextExit: { color: colors.orange },
  eventCount: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  peakNote: { color: colors.muted, fontSize: 11, marginTop: -7, marginBottom: 14 },
  emptyInline: { color: colors.muted, fontSize: 12, paddingVertical: 21, textAlign: 'center' },
  emptyCard: { padding: 20, backgroundColor: colors.white, borderRadius: 15, borderWidth: 1, borderColor: colors.line, marginTop: 4 },
  emptyTitle: { color: colors.ink, fontSize: 16, fontWeight: '700', marginBottom: 8 },
  customerDashboard: { gap: 13 },
  customerProfileCard: { backgroundColor: colors.white, borderRadius: 15, borderWidth: 1, borderColor: colors.line, padding: 15 },
  customerProfileTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  customerIdentity: { flex: 1 },
  customerNameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7 },
  customerName: { color: colors.ink, fontSize: 18, fontWeight: '800' },
  customerPassBadge: { color: colors.green, backgroundColor: colors.mint, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4, fontSize: 9, fontWeight: '800' },
  customerPassBadgePending: { color: colors.muted, backgroundColor: '#EEF1EF' },
  customerEmail: { color: colors.muted, fontSize: 11, marginTop: 5 },
  customerBiometrics: { color: colors.green, fontSize: 10, lineHeight: 15, marginTop: 8 },
  customerRegistered: { color: colors.muted, fontSize: 9, lineHeight: 14, marginTop: 4 },
  customerPhoto: { width: 68, height: 68, borderRadius: 16, backgroundColor: colors.mint, borderWidth: 2, borderColor: '#D5E9DD' },
  customerPhotoFallback: { alignItems: 'center', justifyContent: 'center' },
  customerPhotoFallbackText: { color: colors.greenDark, fontSize: 28, fontWeight: '800' },
  customerProfileActions: { flexDirection: 'row', gap: 9, marginTop: 13 },
  customerEditProfileButton: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#5744E8' },
  customerEditProfileText: { color: colors.white, fontSize: 10, fontWeight: '800' },
  customerDeleteAccountButton: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 9, borderWidth: 1, borderColor: '#F1D4CE', backgroundColor: '#FFF2EF' },
  customerDeleteAccountText: { color: '#9F423A', fontSize: 10, fontWeight: '800' },
  customerStatsRow: { flexDirection: 'row', gap: 9, marginTop: 14 },
  customerStatCard: { flex: 1, backgroundColor: colors.canvas, borderRadius: 10, paddingHorizontal: 11, paddingVertical: 10 },
  customerStatLabel: { color: colors.muted, fontSize: 8, letterSpacing: 0.6, fontWeight: '800' },
  customerStatValue: { color: colors.green, fontSize: 22, fontWeight: '800', marginTop: 5 },
  customerCheckInValue: { color: '#2A9A75' },
  customerCheckedInBanner: { backgroundColor: colors.mint, borderWidth: 1, borderColor: '#BFE6D2', borderRadius: 11, paddingHorizontal: 12, paddingVertical: 10 },
  customerCheckedInText: { color: colors.greenDark, fontSize: 9, lineHeight: 14, fontWeight: '600' },
  customerSelectedPass: { backgroundColor: '#F7F5FF', borderWidth: 1, borderColor: '#DCD4FF', borderRadius: 13, padding: 12, gap: 11 },
  customerSelectedPassInfo: { flex: 1 },
  customerSelectedPassMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  customerSelectedPassBadge: { color: colors.green, backgroundColor: colors.mint, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, fontSize: 7, fontWeight: '800' },
  customerSelectedPassCode: { color: colors.muted, fontSize: 8 },
  customerSelectedPassName: { color: colors.ink, fontSize: 14, fontWeight: '800', marginTop: 7 },
  customerSelectedPassDates: { color: colors.muted, fontSize: 9, marginTop: 5 },
  customerBrowseExhibitionsButton: { minHeight: 38, justifyContent: 'center', alignItems: 'center', borderRadius: 9, backgroundColor: '#5744E8', paddingHorizontal: 10 },
  customerBrowseExhibitionsText: { color: colors.white, fontSize: 9, fontWeight: '800', textAlign: 'center' },
  customerExhibitionPanel: { backgroundColor: colors.white, borderRadius: 15, borderWidth: 1, borderColor: colors.line, padding: 14 },
  customerExhibitionHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginBottom: 12 },
  customerExhibitionHeadingCopy: { flex: 1 },
  customerExhibitionTitle: { color: colors.ink, fontSize: 17, fontWeight: '800' },
  customerAvailableBadge: { borderWidth: 1, borderColor: '#B9EAF1', backgroundColor: '#EFFBFC', borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6 },
  customerAvailableBadgeText: { color: '#087F91', fontSize: 10, fontWeight: '700' },
  customerExhibitionSubtitle: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 4 },
  customerExhibitionCard: { backgroundColor: '#FBFCFE', borderWidth: 1, borderColor: colors.line, borderRadius: 13, padding: 13, marginTop: 10 },
  customerExhibitionCardSelected: { backgroundColor: '#F6F4FF', borderColor: '#6558F5' },
  customerExhibitionMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  customerExhibitionCode: { color: '#5744E8', backgroundColor: '#F2EFFF', borderWidth: 1, borderColor: '#DCD4FF', borderRadius: 5, paddingHorizontal: 8, paddingVertical: 4, fontSize: 9, fontWeight: '800' },
  customerExhibitionStatus: { backgroundColor: '#EEF2F5', borderRadius: 5, paddingHorizontal: 8, paddingVertical: 5 },
  customerExhibitionStatusSelected: { backgroundColor: colors.mint, borderWidth: 1, borderColor: '#BFE6D2', borderRadius: 12 },
  customerExhibitionStatusText: { color: colors.muted, fontSize: 8, fontWeight: '700' },
  customerExhibitionStatusTextSelected: { color: colors.green },
  customerExhibitionName: { color: colors.ink, fontSize: 15, fontWeight: '800' },
  customerExhibitionVenue: { color: colors.muted, fontSize: 10, marginTop: 4 },
  customerExhibitionDateRow: { flexDirection: 'row', alignItems: 'center', gap: 7, borderTopWidth: 1, borderTopColor: colors.line, marginTop: 10, paddingTop: 10 },
  customerExhibitionCalendar: { color: '#2A9A75', fontSize: 14 },
  customerExhibitionDates: { color: colors.muted, fontSize: 10 },
  customerExhibitionButton: { minHeight: 42, justifyContent: 'center', alignItems: 'center', borderRadius: 10, backgroundColor: '#5744E8', paddingHorizontal: 12, marginTop: 12 },
  customerExhibitionButtonSelected: { backgroundColor: colors.mint, borderWidth: 1, borderColor: '#BFE6D2' },
  customerExhibitionButtonLoading: { opacity: 0.75 },
  customerExhibitionButtonText: { color: colors.white, fontSize: 11, fontWeight: '800', textAlign: 'center' },
  customerExhibitionButtonTextSelected: { color: colors.greenDark },
  customerExhibitionSuccess: { color: colors.greenDark, backgroundColor: colors.mint, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 10, lineHeight: 15, marginBottom: 5 },
  customerExhibitionError: { color: '#9F423A', backgroundColor: '#FFF2EF', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 10, lineHeight: 15, marginBottom: 5 },
  customerNoExhibitions: { alignItems: 'center', borderWidth: 1, borderColor: colors.line, borderRadius: 12, marginTop: 10, padding: 16 },
  customerNoExhibitionsText: { color: colors.muted, fontSize: 11, textAlign: 'center' },
  customerSectionTabs: { gap: 9, paddingHorizontal: 9, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.white },
  customerSectionTab: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: 12, backgroundColor: '#EEF2F5', paddingHorizontal: 12 },
  customerSectionTabActive: { backgroundColor: '#5744E8' },
  customerSectionTabIcon: { color: colors.muted, fontSize: 14, fontWeight: '700' },
  customerSectionTabText: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  customerSectionTabTextActive: { color: colors.white },
  customerSectionTabCount: { color: '#5744E8', backgroundColor: '#E1DEFF', borderRadius: 10, minWidth: 19, textAlign: 'center', paddingHorizontal: 5, paddingVertical: 2, fontSize: 9, fontWeight: '800' },
  customerSectionTabCountActive: { color: colors.white, backgroundColor: '#4033C7' },
  customerSectionHidden: { display: 'none' },
  customerActivityCard: { backgroundColor: colors.white, borderRadius: 15, borderWidth: 1, borderColor: colors.line, padding: 14 },
  customerActivityHeader: { gap: 11, paddingBottom: 13, borderBottomWidth: 1, borderBottomColor: colors.line },
  customerActivityTitle: { color: colors.ink, fontSize: 16, lineHeight: 21, fontWeight: '800' },
  customerActivitySubtitle: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 4 },
  customerActivityActions: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8 },
  customerRefreshButton: { minWidth: 86, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#EEF2F5', paddingHorizontal: 12 },
  customerRefreshText: { color: colors.ink, fontSize: 11, fontWeight: '700' },
  customerActionDisabled: { opacity: 0.55 },
  customerVisitHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6, paddingTop: 13, paddingBottom: 9 },
  customerVisitHeadingText: { color: colors.greenDark, fontSize: 9, letterSpacing: 0.9, fontWeight: '800' },
  customerVisitCard: { borderWidth: 1, borderColor: colors.line, borderRadius: 11, padding: 11, marginTop: 8, backgroundColor: '#FBFCFB' },
  customerVisitTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  customerVisitName: { flex: 1 },
  customerVisitTitle: { color: colors.ink, fontSize: 13, fontWeight: '700' },
  customerVisitCode: { color: colors.muted, fontSize: 9, marginTop: 3 },
  customerVisitCount: { color: colors.green, backgroundColor: colors.mint, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5, fontSize: 9, fontWeight: '800' },
  customerVisitBrandDetails: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7, marginTop: 9 },
  customerVisitBrandText: { color: colors.ink, fontSize: 10 },
  customerVisitBrandLabel: { color: colors.muted },
  customerVisitIndustry: { color: '#52635A', backgroundColor: colors.mint, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4, fontSize: 9 },
  customerVisitDetails: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  customerVisitTimes: { flex: 1, flexDirection: 'row', gap: 8 },
  customerVisitTime: { flex: 1 },
  customerVisitLabel: { color: colors.muted, fontSize: 8, fontWeight: '800', letterSpacing: 0.5 },
  customerVisitValue: { color: colors.ink, fontSize: 9, lineHeight: 14, marginTop: 4 },
  customerVisitSnapshot: { width: 48, height: 48, borderRadius: 8, backgroundColor: colors.canvas },
  customerEmptyVisitState: { alignItems: 'center', justifyContent: 'center', minHeight: 150, borderWidth: 1, borderColor: colors.line, borderRadius: 12, backgroundColor: colors.canvas, marginTop: 8, padding: 18 },
  customerEmptyVisitIcon: { color: '#A8B1B8', fontSize: 35, lineHeight: 43, marginBottom: 4 },
  customerEmptyVisitTitle: { color: colors.ink, fontSize: 13, fontWeight: '700', textAlign: 'center' },
  customerEmptyVisitHint: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 6, textAlign: 'center' },
  muted: { color: colors.muted, fontSize: 12 },
  errorBanner: { backgroundColor: '#FFF2EF', borderColor: '#F1D4CE', borderWidth: 1, borderRadius: 13, padding: 14, marginBottom: 14 },
  errorTitle: { color: '#9F423A', fontSize: 13, fontWeight: '700', marginBottom: 4 },
  errorText: { color: '#8A5E59', fontSize: 12 },
  retryText: { color: colors.green, fontSize: 12, fontWeight: '700', marginTop: 9 },
  loadingPanel: { padding: 30, alignItems: 'center', gap: 10 },
  footerText: { color: '#A0AAA3', fontSize: 10, textAlign: 'center', letterSpacing: 0.25, paddingVertical: 10 },
  eyeIcon: { width: 20, height: 18, alignItems: 'center', justifyContent: 'center' },
  eyeShape: { width: 17, height: 11, borderWidth: 1.5, borderColor: colors.muted, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  eyePupil: { width: 4, height: 4, borderRadius: 2, backgroundColor: colors.muted },
  eyeSlash: { position: 'absolute', width: 22, height: 1.5, backgroundColor: colors.muted, transform: [{ rotate: '-42deg' }] },
  gallerySafeArea: { flex: 1, backgroundColor: colors.canvas },
  galleryHeader: { minHeight: 76, marginTop: 20, paddingHorizontal: 15, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.line, backgroundColor: colors.white },
  galleryBack: { width: 38, height: 40, alignItems: 'flex-start', justifyContent: 'center' },
  galleryBackText: { color: colors.green, fontSize: 34, lineHeight: 38 },
  galleryHeading: { flex: 1, marginLeft: 1 },
  galleryTitle: { color: colors.ink, fontSize: 18, fontWeight: '700' },
  gallerySubtitle: { color: colors.muted, fontSize: 12, marginTop: 4 },
  galleryRefresh: { paddingVertical: 9, paddingHorizontal: 11, borderRadius: 9, backgroundColor: colors.mint },
  galleryRefreshText: { color: colors.green, fontSize: 11, fontWeight: '700' },
  cameraFeedList: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 28 },
  cameraFeedCard: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line, borderRadius: 17, padding: 16, marginBottom: 16 },
  cameraFeedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 13 },
  cameraFeedDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#35A875' },
  cameraFeedDotOffline: { backgroundColor: colors.orange },
  cameraFeedName: { flex: 1, color: colors.ink, fontSize: 14, fontWeight: '700' },
  cameraFeedStatus: { borderWidth: 1, borderColor: '#CDE5D7', backgroundColor: colors.mint, borderRadius: 6, paddingVertical: 4, paddingHorizontal: 9 },
  cameraFeedStatusOffline: { borderColor: '#F1D9BC', backgroundColor: '#FFF5E9' },
  cameraFeedStatusText: { color: colors.green, fontSize: 10, fontWeight: '800' },
  cameraFeedStatusTextOffline: { color: '#A86528' },
  cameraFeedMeta: { color: colors.muted, fontSize: 12, marginBottom: 5 },
  cameraFeedMetaValue: { color: colors.ink, fontWeight: '600' },
  cameraPreview: { backgroundColor: '#F6F8F6', borderWidth: 1, borderColor: colors.line, borderRadius: 14, padding: 10, marginTop: 11 },
  cameraPreviewLabel: { color: colors.muted, textAlign: 'center', fontSize: 10, letterSpacing: 0.8, marginBottom: 8 },
  cameraPreviewImage: { width: '100%', height: 175, borderRadius: 9, backgroundColor: '#E8EEEA' },
  cameraPreviewEmpty: { height: 140, alignItems: 'center', justifyContent: 'center' },
  cameraFeedMuted: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  cameraFeedMessage: { minHeight: 150, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 18 },
  cameraFeedError: { color: colors.red, textAlign: 'center', fontSize: 13 },
  cameraFeedRetry: { color: colors.green, fontWeight: '700', fontSize: 12 },
  allSnapshotsButton: { height: 46, justifyContent: 'center', alignItems: 'center', borderRadius: 11, backgroundColor: colors.mint, marginTop: 2 },
  allSnapshotsText: { color: colors.green, fontSize: 12, fontWeight: '700' },
});
