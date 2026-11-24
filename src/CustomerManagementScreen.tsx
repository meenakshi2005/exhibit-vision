import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { apiAssetUrl, CustomerUpdate, request, Session } from './api';

type Customer = {
  id: number;
  fullName: string;
  email: string;
  active: boolean;
  verified: boolean;
  photo: string | null;
};

export default function CustomerManagementScreen({ session }: { session: Session }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Customer | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const loadCustomers = useCallback(async (showRefreshIndicator = false) => {
    if (showRefreshIndicator) setRefreshing(true);
    setError('');
    try {
      setCustomers(readCustomers(await request<unknown>('/api/v1/customers', session.access_token)));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load customer accounts.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [session.access_token]);

  useEffect(() => {
    const timer = setTimeout(() => void loadCustomers(), 0);
    return () => clearTimeout(timer);
  }, [loadCustomers]);

  const openEditor = (customer: Customer) => {
    setEditing(customer);
    setFullName(customer.fullName);
    setEmail(customer.email);
    setPassword('');
    setActive(customer.active);
    setFormError('');
  };

  const closeEditor = () => {
    if (saving) return;
    setEditing(null);
    setFormError('');
  };

  const updateCustomer = async () => {
    if (!editing) return;
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    if (!trimmedName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setFormError('Enter a full name and valid email address.');
      return;
    }

    const body: CustomerUpdate = {
      full_name: trimmedName,
      email: trimmedEmail,
      is_active: active,
    };
    if (password) body.password = password;

    setSaving(true);
    setFormError('');
    try {
      await request<unknown>(`/api/v1/customers/${editing.id}`, session.access_token, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setEditing(null);
      await loadCustomers();
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : 'Could not update this customer.');
    } finally {
      setSaving(false);
    }
  };

  const deleteCustomer = (customer: Customer) => {
    Alert.alert('Delete customer account?', `${customer.fullName}'s account and biometric profile will be deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setError('');
          void request<void>(`/api/v1/customers/${customer.id}`, session.access_token, {
            method: 'DELETE',
          }).then(() => loadCustomers())
            .catch((deleteError: unknown) => {
              setError(deleteError instanceof Error ? deleteError.message : 'Could not delete this customer.');
            });
        },
      },
    ]);
  };

  const renderCustomer = ({ item }: { item: Customer }) => (
    <View style={styles.card}>
      <View style={styles.identity}>
        {item.photo ? (
          <Image source={{ uri: apiAssetUrl(item.photo) }} style={styles.photo} />
        ) : (
          <View style={[styles.photo, styles.photoFallback]}>
            <Text style={styles.photoInitial}>{item.fullName.slice(0, 1).toUpperCase() || 'C'}</Text>
          </View>
        )}
        <View style={styles.details}>
          <Text numberOfLines={1} style={styles.name}>{item.fullName}</Text>
          <Text numberOfLines={1} style={styles.muted}>{item.email}</Text>
          <Text style={styles.status}>
            {item.active ? 'Active' : 'Inactive'} · {item.verified ? 'Face verified' : 'Verification pending'}
          </Text>
        </View>
      </View>
      <View style={styles.actions}>
        <Pressable accessibilityRole="button" onPress={() => openEditor(item)} style={styles.editButton}>
          <Text style={styles.editText}>Edit</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => deleteCustomer(item)} style={styles.deleteButton}>
          <Text style={styles.deleteText}>Delete</Text>
        </Pressable>
      </View>
    </View>
  );

  return (
    <View style={styles.root}>
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      {loading ? (
        <View style={styles.loading}><ActivityIndicator color="#176B52" /><Text style={styles.muted}>Loading customer accounts…</Text></View>
      ) : (
        <FlatList
          data={customers}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderCustomer}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadCustomers(true)} tintColor="#176B52" />}
          ListEmptyComponent={<Text style={styles.empty}>{error ? 'Customer accounts are unavailable.' : 'No registered customers yet.'}</Text>}
        />
      )}
      <Modal animationType="slide" onRequestClose={closeEditor} transparent visible={editing !== null}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Edit customer</Text>
            <Text style={styles.label}>Full name</Text>
            <TextInput autoCapitalize="words" editable={!saving} onChangeText={setFullName} style={styles.input} value={fullName} />
            <Text style={styles.label}>Email address</Text>
            <TextInput autoCapitalize="none" editable={!saving} keyboardType="email-address" onChangeText={setEmail} style={styles.input} value={email} />
            <Text style={styles.label}>New password (optional)</Text>
            <TextInput autoCapitalize="none" editable={!saving} onChangeText={setPassword} secureTextEntry style={styles.input} value={password} />
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{ checked: active }}
              disabled={saving}
              onPress={() => setActive((value) => !value)}
              style={[styles.statusToggle, active && styles.statusToggleActive]}
            >
              <Text style={[styles.statusToggleText, active && styles.statusToggleTextActive]}>
                {active ? 'Account active' : 'Account inactive'}
              </Text>
            </Pressable>
            {formError ? <Text accessibilityRole="alert" style={styles.error}>{formError}</Text> : null}
            <View style={styles.modalActions}>
              <Pressable disabled={saving} onPress={closeEditor} style={styles.cancelButton}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={saving}
                onPress={() => void updateCustomer()}
                style={[styles.saveButton, saving && styles.disabled]}
              >
                {saving
                  ? <ActivityIndicator size="small" color="#FFFFFF" />
                  : <Text style={styles.saveText}>Save changes</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function readCustomers(value: unknown, depth = 0): Customer[] {
  if (Array.isArray(value)) {
    return value.map(normalizeCustomer).filter((customer): customer is Customer => customer !== null);
  }
  if (!isRecord(value) || depth >= 4) {
    throw new Error('The server returned customer accounts in an unexpected format.');
  }
  for (const key of ['customers', 'items', 'results', 'data']) {
    if (key in value) return readCustomers(value[key], depth + 1);
  }
  throw new Error('The server returned customer accounts in an unexpected format.');
}

function normalizeCustomer(value: unknown): Customer | null {
  if (!isRecord(value)) return null;
  const id = getNumber(value, ['id', 'customer_id', 'user_id']);
  if (id === null) return null;
  const fullName = getString(value, ['full_name', 'name']) ?? 'Customer';
  return {
    id,
    fullName,
    email: getString(value, ['email']) ?? '',
    active: getBoolean(value, ['is_active', 'active']) ?? true,
    verified: getBoolean(value, ['face_verified', 'is_face_verified', 'verified']) ?? false,
    photo: getString(value, ['profile_photo', 'profile_photo_url', 'photo_url']),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function getBoolean(value: Record<string, unknown>, keys: string[]): boolean | null {
  for (const key of keys) {
    const candidate = value[key];
    if (typeof candidate === 'boolean') return candidate;
  }
  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F5F7F4' },
  list: { paddingBottom: 22 },
  card: { backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 14, padding: 13, marginBottom: 10 },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  photo: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#E8F4EE' },
  photoFallback: { alignItems: 'center', justifyContent: 'center' },
  photoInitial: { color: '#176B52', fontSize: 18, fontWeight: '800' },
  details: { flex: 1 },
  name: { color: '#15221E', fontSize: 13, fontWeight: '700' },
  muted: { color: '#718078', fontSize: 10, marginTop: 4 },
  status: { color: '#176B52', fontSize: 9, fontWeight: '700', marginTop: 5 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 10 },
  editButton: { minHeight: 34, justifyContent: 'center', borderRadius: 8, backgroundColor: '#E8F4EE', paddingHorizontal: 13 },
  editText: { color: '#176B52', fontSize: 10, fontWeight: '700' },
  deleteButton: { minHeight: 34, justifyContent: 'center', borderRadius: 8, backgroundColor: '#FFF2EF', paddingHorizontal: 13 },
  deleteText: { color: '#9F423A', fontSize: 10, fontWeight: '700' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  empty: { color: '#718078', fontSize: 11, padding: 22, textAlign: 'center' },
  error: { color: '#9F423A', backgroundColor: '#FFF2EF', borderRadius: 9, padding: 9, marginBottom: 9, fontSize: 10 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.42)' },
  modalCard: { backgroundColor: '#F5F7F4', borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 28 },
  modalTitle: { color: '#15221E', fontSize: 20, fontWeight: '700' },
  label: { color: '#52635A', fontSize: 11, fontWeight: '700', marginTop: 13, marginBottom: 6 },
  input: { minHeight: 43, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE5DF', borderRadius: 10, paddingHorizontal: 11, color: '#15221E', fontSize: 13 },
  statusToggle: { minHeight: 40, justifyContent: 'center', alignItems: 'center', borderRadius: 9, backgroundColor: '#EEF1EF', marginTop: 12 },
  statusToggleActive: { backgroundColor: '#E8F4EE' },
  statusToggleText: { color: '#718078', fontSize: 11, fontWeight: '700' },
  statusToggleTextActive: { color: '#176B52' },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 9, marginTop: 16 },
  cancelButton: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 9, backgroundColor: '#EEF1EF' },
  cancelText: { color: '#52635A', fontSize: 11, fontWeight: '700' },
  saveButton: { minWidth: 118, minHeight: 42, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: 9, backgroundColor: '#176B52' },
  saveText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  disabled: { opacity: 0.55 },
});
