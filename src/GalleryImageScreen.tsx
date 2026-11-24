import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { apiAssetUrl, GalleryImage, request, Session } from './api';

type RoleFilter = 'ALL' | 'ENTRY' | 'EXIT';

export default function GalleryImageScreen({
  session,
  refreshSignal,
}: {
  session: Session;
  refreshSignal: number;
}) {
  const [images, setImages] = useState<GalleryImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<RoleFilter>('ALL');
  const [search, setSearch] = useState('');
  const [selectionMode, setSelectionMode] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<GalleryImage | null>(null);
  const [deleting, setDeleting] = useState(false);
  const isSuperadmin = session.role === 'superadmin';

  const loadImages = useCallback(async (showSpinner = false) => {
    if (showSpinner) setRefreshing(true);
    setError('');
    try {
      setImages(await request<GalleryImage[]>('/api/v1/gallery/images'));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load gallery images.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const initialTimer = setTimeout(() => void loadImages(true), 0);
    const interval = autoRefresh ? setInterval(() => void loadImages(), 3000) : null;
    return () => {
      clearTimeout(initialTimer);
      if (interval) clearInterval(interval);
    };
  }, [autoRefresh, loadImages]);

  useEffect(() => {
    if (refreshSignal === 0) return;
    const timer = setTimeout(() => void loadImages(true), 0);
    return () => clearTimeout(timer);
  }, [refreshSignal, loadImages]);

  const visibleImages = useMemo(() => {
    const normalizedSearch = search.trim().toLowerCase();
    return images.filter((image) => {
      const role = image.role.toUpperCase();
      const roleMatches = filter === 'ALL'
        || (filter === 'ENTRY' && role === 'ENTRY')
        || (filter === 'EXIT' && role === 'EXIT');
      return roleMatches && (!normalizedSearch || image.filename.toLowerCase().includes(normalizedSearch));
    });
  }, [filter, images, search]);

  const toggleSelected = (filename: string) => {
    setSelected((current) => current.includes(filename)
      ? current.filter((item) => item !== filename)
      : [...current, filename]);
  };

  const deleteOne = async (image: GalleryImage) => {
    setDeleting(true);
    try {
      await request<void>(`/api/v1/gallery/images/${encodeURIComponent(image.filename)}`, session.access_token, { method: 'DELETE' });
      setPreview(null);
      setSelected((current) => current.filter((filename) => filename !== image.filename));
      await loadImages();
    } catch (deleteError) {
      Alert.alert('Could not delete image', deleteError instanceof Error ? deleteError.message : 'Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  const deleteSelected = () => {
    if (!selected.length) return;
    Alert.alert('Delete selected images?', `${selected.length} image${selected.length === 1 ? '' : 's'} will be permanently deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setDeleting(true);
          void request('/api/v1/gallery/images/batch-delete', session.access_token, {
            method: 'POST',
            body: JSON.stringify({ filenames: selected }),
          }).then(() => {
            setSelected([]);
            setSelectionMode(false);
            return loadImages();
          }).catch((deleteError: unknown) => {
            Alert.alert('Could not delete images', deleteError instanceof Error ? deleteError.message : 'Please try again.');
          }).finally(() => setDeleting(false));
        },
      },
    ]);
  };

  const deleteAll = () => {
    const count = images.filter((image) => filter === 'ALL' || image.role.toUpperCase() === filter).length;
    const roleQuery = filter === 'ALL' ? '' : `?role=${encodeURIComponent(filter)}`;
    Alert.alert('Delete gallery images?', `Delete ${filter === 'ALL' ? 'all' : 'all filtered'} images (${count})? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete all',
        style: 'destructive',
        onPress: () => {
          setDeleting(true);
          void request(`/api/v1/gallery/images${roleQuery}`, session.access_token, { method: 'DELETE' })
            .then(() => {
              setSelected([]);
              setSelectionMode(false);
              return loadImages();
            })
            .catch((deleteError: unknown) => {
              Alert.alert('Could not delete gallery images', deleteError instanceof Error ? deleteError.message : 'Please try again.');
            })
            .finally(() => setDeleting(false));
        },
      },
    ]);
  };

  const renderImage = ({ item }: { item: GalleryImage }) => {
    const selectedItem = selected.includes(item.filename);
    return (
      <Pressable
        onPress={() => selectionMode ? toggleSelected(item.filename) : setPreview(item)}
        style={[styles.tile, selectedItem && styles.tileSelected]}
      >
        <Image source={{ uri: apiAssetUrl(item.url) }} style={styles.thumbnail} resizeMode="cover" />
        {selectedItem ? <View style={styles.selectedBadge}><Text style={styles.selectedBadgeText}>✓</Text></View> : null}
        <Text numberOfLines={1} style={styles.filename}>{item.filename}</Text>
        <Text style={styles.meta}>{item.role} · {item.size_kb.toFixed(1)} KB</Text>
      </Pressable>
    );
  };

  const header = (
    <View>
      <View style={styles.actions}>
        <Pressable onPress={() => setAutoRefresh((value) => !value)} style={styles.action}>
          <Text style={styles.actionText}>{autoRefresh ? 'Auto-refresh on' : 'Auto-refresh off'}</Text>
        </Pressable>
        <Pressable onPress={() => void loadImages(true)} style={styles.action} disabled={refreshing}>
          <Text style={styles.actionText}>{refreshing ? 'Refreshing…' : 'Refresh'}</Text>
        </Pressable>
        {isSuperadmin ? (
          <Pressable onPress={() => { setSelectionMode((value) => !value); setSelected([]); }} style={styles.action}>
            <Text style={styles.actionText}>{selectionMode ? 'Cancel select' : 'Select'}</Text>
          </Pressable>
        ) : null}
      </View>
      <TextInput
        onChangeText={setSearch}
        placeholder="Search filenames"
        placeholderTextColor="#8B9890"
        style={styles.search}
        value={search}
      />
      <View style={styles.filters}>
        {([
          ['ALL', 'All'],
          ['ENTRY', 'Entry'],
          ['EXIT', 'Exit'],
        ] as [RoleFilter, string][]).map(([id, label]) => (
          <Pressable key={id} onPress={() => setFilter(id)} style={[styles.filterChip, filter === id && styles.filterChipActive]}>
            <Text style={[styles.filterText, filter === id && styles.filterTextActive]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {isSuperadmin && selectionMode ? (
        <View style={styles.actions}>
          <Pressable disabled={!selected.length || deleting} onPress={deleteSelected} style={[styles.action, styles.dangerAction, (!selected.length || deleting) && styles.disabled]}>
            <Text style={[styles.actionText, styles.dangerText]}>{deleting ? 'Deleting…' : `Delete selected (${selected.length})`}</Text>
          </Pressable>
          <Pressable disabled={deleting || visibleImages.length === 0 || search.trim().length > 0} onPress={deleteAll} style={[styles.action, styles.dangerAction, (deleting || visibleImages.length === 0 || search.trim().length > 0) && styles.disabled]}>
            <Text style={[styles.actionText, styles.dangerText]}>Delete role images</Text>
          </Pressable>
        </View>
      ) : null}
      {isSuperadmin && selectionMode && search.trim() ? (
        <Text style={styles.error}>Clear filename search before deleting role images; the API deletion is not limited by search text.</Text>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <FlatList
        data={visibleImages}
        keyExtractor={(item) => item.filename}
        renderItem={renderImage}
        numColumns={2}
        ListHeaderComponent={header}
        contentContainerStyle={styles.grid}
        columnWrapperStyle={styles.row}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void loadImages(true)} tintColor="#176B52" />}
        ListEmptyComponent={(
          <View style={styles.empty}>
            {loading ? <ActivityIndicator color="#176B52" /> : <Text style={styles.bodyText}>{error || 'No images match this filter.'}</Text>}
          </View>
        )}
      />
      <Modal visible={preview !== null} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
        <View style={styles.previewBackdrop}>
          {preview ? (
            <>
              <Image source={{ uri: apiAssetUrl(preview.url) }} style={styles.fullImage} resizeMode="contain" />
              <Text style={styles.previewCaption}>{preview.filename} · {preview.time_str}</Text>
              <View style={styles.actions}>
                {isSuperadmin ? <Pressable style={styles.action} onPress={() => { toggleSelected(preview.filename); setPreview(null); }}><Text style={styles.actionText}>Select</Text></Pressable> : null}
                {isSuperadmin ? <Pressable disabled={deleting} style={[styles.action, styles.dangerAction]} onPress={() => Alert.alert('Delete this image?', preview.filename, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => void deleteOne(preview) },
                ])}><Text style={[styles.actionText, styles.dangerText]}>{deleting ? 'Deleting…' : 'Delete'}</Text></Pressable> : null}
                <Pressable style={styles.action} onPress={() => setPreview(null)}><Text style={styles.actionText}>Close</Text></Pressable>
              </View>
            </>
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F5F7F4' },
  grid: { padding: 12, paddingBottom: 24 },
  row: { gap: 10 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 9 },
  action: { borderWidth: 1, borderColor: '#DDE5DF', backgroundColor: '#FFFFFF', paddingHorizontal: 10, paddingVertical: 8, borderRadius: 9 },
  actionText: { color: '#176B52', fontSize: 11, fontWeight: '700' },
  dangerAction: { borderColor: '#F1D4CE', backgroundColor: '#FFF2EF' },
  dangerText: { color: '#9F423A' },
  disabled: { opacity: 0.45 },
  search: { height: 42, borderRadius: 10, borderWidth: 1, borderColor: '#DDE5DF', backgroundColor: '#FFFFFF', color: '#15221E', paddingHorizontal: 12, marginBottom: 9 },
  filters: { flexDirection: 'row', gap: 7, marginBottom: 10 },
  filterChip: { borderRadius: 8, backgroundColor: '#FFFFFF', paddingHorizontal: 11, paddingVertical: 7, borderWidth: 1, borderColor: '#DDE5DF' },
  filterChipActive: { backgroundColor: '#E8F4EE', borderColor: '#CDE5D7' },
  filterText: { color: '#718078', fontSize: 10, fontWeight: '700' },
  filterTextActive: { color: '#176B52' },
  error: { color: '#9F423A', fontSize: 12, marginVertical: 8 },
  tile: { flex: 1, marginBottom: 10, borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 11, backgroundColor: '#FFFFFF', padding: 7 },
  tileSelected: { borderColor: '#176B52', borderWidth: 2 },
  thumbnail: { width: '100%', aspectRatio: 1, borderRadius: 7, backgroundColor: '#EEF2EF' },
  filename: { color: '#15221E', fontSize: 10, marginTop: 6 },
  meta: { color: '#718078', fontSize: 9, marginTop: 3 },
  selectedBadge: { position: 'absolute', top: 12, right: 12, width: 22, height: 22, borderRadius: 11, backgroundColor: '#176B52', alignItems: 'center', justifyContent: 'center' },
  selectedBadgeText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
  empty: { padding: 26, alignItems: 'center' },
  bodyText: { color: '#718078', textAlign: 'center', fontSize: 12 },
  previewBackdrop: { flex: 1, backgroundColor: 'rgba(245,247,244,0.98)', justifyContent: 'center', alignItems: 'center', padding: 18 },
  fullImage: { width: '100%', height: '72%' },
  previewCaption: { color: '#15221E', textAlign: 'center', fontSize: 11, marginVertical: 12 },
});
