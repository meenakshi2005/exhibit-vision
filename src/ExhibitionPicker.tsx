import { useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Exhibition } from './api';

export default function ExhibitionPicker({
  exhibitions,
  selectedId,
  onSelect,
}: {
  exhibitions: Exhibition[];
  selectedId: number | null;
  onSelect: (exhibitionId: number | null) => void;
}) {
  const [visible, setVisible] = useState(false);
  const selected = exhibitions.find((exhibition) => exhibition.id === selectedId);

  const choose = (exhibitionId: number | null) => {
    setVisible(false);
    onSelect(exhibitionId);
  };

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Choose exhibition filter"
        accessibilityState={{ expanded: visible }}
        onPress={() => setVisible(true)}
        style={styles.picker}
      >
        <Text style={styles.icon}>▱</Text>
        <View style={styles.copy}>
          <Text style={styles.eyebrow}>EXHIBITION</Text>
          <Text numberOfLines={1} style={styles.value}>
            {selected ? `${selected.name} (${selected.exhibition_id})` : 'All Exhibitions (Global Aggregate)'}
          </Text>
        </View>
        <Text style={styles.chevron}>⌄</Text>
      </Pressable>
      <Modal animationType="fade" onRequestClose={() => setVisible(false)} transparent visible={visible}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close exhibition selector"
          onPress={() => setVisible(false)}
          style={styles.backdrop}
        >
          <Pressable onPress={(event) => event.stopPropagation()} style={styles.modalCard}>
            <Text style={styles.modalTitle}>Select exhibition</Text>
            <Text style={styles.modalSubtitle}>Dashboard data updates to match your selection.</Text>
            <ScrollView style={styles.options}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ selected: selectedId === null }}
                onPress={() => choose(null)}
                style={[styles.option, selectedId === null && styles.optionSelected]}
              >
                <Text style={[styles.optionTitle, selectedId === null && styles.optionTitleSelected]}>All Exhibitions</Text>
                <Text style={styles.optionMeta}>Global aggregate</Text>
              </Pressable>
              {exhibitions.map((exhibition) => {
                const isSelected = selectedId === exhibition.id;
                return (
                  <Pressable
                    key={exhibition.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => choose(exhibition.id)}
                    style={[styles.option, isSelected && styles.optionSelected]}
                  >
                    <Text numberOfLines={1} style={[styles.optionTitle, isSelected && styles.optionTitleSelected]}>
                      {exhibition.name}
                    </Text>
                    <Text style={styles.optionMeta}>{exhibition.exhibition_id} · {exhibition.status}</Text>
                  </Pressable>
                );
              })}
              {!exhibitions.length ? <Text style={styles.empty}>No exhibitions available.</Text> : null}
            </ScrollView>
            <Pressable onPress={() => setVisible(false)} style={styles.closeButton}>
              <Text style={styles.closeText}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  picker: { minHeight: 52, flexDirection: 'row', alignItems: 'center', backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#DDE7E0', borderRadius: 13, paddingHorizontal: 13, marginTop: -10, marginBottom: 22 },
  icon: { color: '#176B52', fontSize: 22, fontWeight: '700', marginRight: 10 },
  copy: { flex: 1 },
  eyebrow: { color: '#718078', fontSize: 8, fontWeight: '800', letterSpacing: 0.9 },
  value: { color: '#15221E', fontSize: 12, fontWeight: '700', marginTop: 3 },
  chevron: { color: '#718078', fontSize: 18, marginLeft: 8 },
  backdrop: { flex: 1, justifyContent: 'center', backgroundColor: 'rgba(10,18,15,0.58)', paddingHorizontal: 20 },
  modalCard: { maxHeight: '78%', backgroundColor: '#FFFFFF', borderRadius: 18, padding: 18 },
  modalTitle: { color: '#15221E', fontSize: 18, fontWeight: '800' },
  modalSubtitle: { color: '#718078', fontSize: 11, marginTop: 5, marginBottom: 12 },
  options: { flexGrow: 0 },
  option: { borderWidth: 1, borderColor: '#E6EBE7', borderRadius: 11, backgroundColor: '#FAFCFA', paddingHorizontal: 12, paddingVertical: 11, marginBottom: 8 },
  optionSelected: { borderColor: '#176B52', backgroundColor: '#E8F4EE' },
  optionTitle: { color: '#15221E', fontSize: 12, fontWeight: '700' },
  optionTitleSelected: { color: '#104B3B' },
  optionMeta: { color: '#718078', fontSize: 10, marginTop: 4 },
  empty: { color: '#718078', fontSize: 12, textAlign: 'center', paddingVertical: 20 },
  closeButton: { minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: '#F5F7F4', marginTop: 4 },
  closeText: { color: '#104B3B', fontSize: 12, fontWeight: '700' },
});
