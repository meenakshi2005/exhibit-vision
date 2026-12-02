import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Session, request } from './api';

type Offer = {
  id: number | null;
  brandId: number | null;
  brandName: string | null;
  brandCode: string | null;
  title: string;
  description: string | null;
  code: string | null;
  discountType: string;
  discountValue: string;
  terms: string | null;
  validUntil: string | null;
  isActive: boolean;
};

type CustomerDeal = Offer & {
  assignmentId: number | null;
  redeemed: boolean;
  assignedAt: string | null;
};

type EligibleCustomer = {
  id: number | null;
  name: string;
  email: string | null;
  brandSaved: boolean;
};

type OfferAssignment = {
  id: number | null;
  customerName: string;
  email: string | null;
  redeemed: boolean;
};

type OfferForm = {
  title: string;
  description: string;
  code: string;
  discountType: string;
  discountValue: string;
  terms: string;
  validUntil: string;
  brandId: string;
};

const EMPTY_FORM: OfferForm = {
  title: '',
  description: '',
  code: '',
  discountType: 'percentage',
  discountValue: '',
  terms: '',
  validUntil: '',
  brandId: '',
};

const DISCOUNT_TYPES = ['percentage', 'flat', 'freebie', 'vip_pass'];

export default function OffersScreen({ session }: { session: Session }) {
  const isCustomer = session.role === 'customer';
  const [offers, setOffers] = useState<Offer[]>([]);
  const [customerDeals, setCustomerDeals] = useState<CustomerDeal[]>([]);
  const [copiedDealKey, setCopiedDealKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editingOffer, setEditingOffer] = useState<Offer | null>(null);
  const [form, setForm] = useState<OfferForm>(EMPTY_FORM);
  const [assigningOffer, setAssigningOffer] = useState<Offer | null>(null);
  const [assignmentOffer, setAssignmentOffer] = useState<Offer | null>(null);
  const [assignments, setAssignments] = useState<OfferAssignment[]>([]);
  const [eligibleCustomers, setEligibleCustomers] = useState<EligibleCustomer[]>([]);
  const [eligibleLoading, setEligibleLoading] = useState(false);
  const [eligibleError, setEligibleError] = useState('');
  const [assignmentError, setAssignmentError] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [savedOnly, setSavedOnly] = useState(false);
  const [recipientMode, setRecipientMode] = useState<'selected' | 'saved' | 'all'>('selected');
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<number[]>([]);
  const [personalNote, setPersonalNote] = useState('');
  const [sendNotification, setSendNotification] = useState(true);

  const loadOffers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isCustomer) {
        const response = await request<unknown>('/api/v1/offers/me', session.access_token);
        const deals = readCustomerDeals(response);
        setCustomerDeals(deals);
      } else {
        const query = new URLSearchParams();
        if (session.role === 'superadmin' && session.brand_id !== null && session.brand_id !== undefined) {
          query.set('brand_id', String(session.brand_id));
        }
        const suffix = query.toString();
        const response = await request<unknown>(`/api/v1/offers/${suffix ? `?${suffix}` : ''}`, session.access_token);
        setOffers(readOffers(response));
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load offers.');
    } finally {
      setLoading(false);
    }
  }, [isCustomer, session.access_token, session.brand_id, session.role]);

  useEffect(() => {
    const timer = setTimeout(() => void loadOffers(), 0);
    return () => clearTimeout(timer);
  }, [loadOffers]);

  const updateForm = (key: keyof OfferForm, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const openCreateForm = () => {
    setEditingOffer(null);
    setForm(EMPTY_FORM);
    setError('');
    setFormOpen(true);
  };

  const openEditForm = (offer: Offer) => {
    setEditingOffer(offer);
    setForm({
      title: offer.title,
      description: offer.description ?? '',
      code: offer.code ?? '',
      discountType: offer.discountType,
      discountValue: offer.discountValue,
      terms: offer.terms ?? '',
      validUntil: offer.validUntil ? offer.validUntil.slice(0, 10) : '',
      brandId: offer.brandId ? String(offer.brandId) : '',
    });
    setError('');
    setFormOpen(true);
  };

  const saveOffer = async () => {
    if (busy) return;
    if (form.title.trim().length < 2 || !form.discountValue.trim()) {
      setError('Enter an offer title and discount value.');
      return;
    }
    let validUntil: string | null = null;
    if (form.validUntil.trim()) {
      const date = new Date(form.validUntil.trim());
      if (Number.isNaN(date.getTime())) {
        setError('Enter a valid expiry date, such as 2026-12-31.');
        return;
      }
      validUntil = date.toISOString();
    }
    const brandId = Number(form.brandId);
    if (!editingOffer && session.role === 'superadmin' && form.brandId.trim() && !Number.isInteger(brandId)) {
      setError('Brand ID must be a whole number.');
      return;
    }

    const body = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      offer_code: form.code.trim() || null,
      discount_type: form.discountType,
      discount_value: form.discountValue.trim(),
      terms: form.terms.trim() || null,
      valid_until: validUntil,
      ...(editingOffer ? {} : { is_active: true }),
      ...(!editingOffer && session.role === 'superadmin' && form.brandId.trim() ? { brand_id: brandId } : {}),
    };

    setBusy(true);
    setError('');
    try {
      if (editingOffer?.id !== null && editingOffer?.id !== undefined) {
        await request(`/api/v1/offers/${editingOffer.id}`, session.access_token, {
          method: 'PUT',
          body: JSON.stringify(body),
        });
      } else {
        await request('/api/v1/offers/', session.access_token, {
          method: 'POST',
          body: JSON.stringify(body),
        });
      }
      setFormOpen(false);
      setEditingOffer(null);
      await loadOffers();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save this offer.');
    } finally {
      setBusy(false);
    }
  };

  const updateOfferActive = async (offer: Offer) => {
    if (offer.id === null) return;
    setBusy(true);
    setError('');
    try {
      await request(`/api/v1/offers/${offer.id}`, session.access_token, {
        method: 'PUT',
        body: JSON.stringify({ is_active: !offer.isActive }),
      });
      await loadOffers();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : 'Could not update this offer.');
    } finally {
      setBusy(false);
    }
  };

  const deleteOffer = (offer: Offer) => {
    if (offer.id === null) return;
    Alert.alert('Delete offer?', `“${offer.title}” will be permanently deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void (async () => {
            setBusy(true);
            setError('');
            try {
              await request(`/api/v1/offers/${offer.id}`, session.access_token, { method: 'DELETE' });
              await loadOffers();
            } catch (deleteError) {
              setError(deleteError instanceof Error ? deleteError.message : 'Could not delete this offer.');
            } finally {
              setBusy(false);
            }
          })();
        },
      },
    ]);
  };

  const loadEligibleCustomers = async (
    offer: Offer,
    search = customerSearch,
    filterSaved = savedOnly,
  ) => {
    setEligibleLoading(true);
    setEligibleError('');
    try {
      const query = new URLSearchParams();
      if (offer.brandId ?? session.brand_id) query.set('brand_id', String(offer.brandId ?? session.brand_id));
      if (search.trim()) query.set('search', search.trim());
      if (filterSaved) query.set('saved_only', 'true');
      const suffix = query.toString();
      const response = await request<unknown>(
        `/api/v1/offers/eligible-customers${suffix ? `?${suffix}` : ''}`,
        session.access_token,
      );
      setEligibleCustomers(readEligibleCustomers(response));
    } catch (loadError) {
      setEligibleError(loadError instanceof Error ? loadError.message : 'Could not load eligible customers.');
    } finally {
      setEligibleLoading(false);
    }
  };

  const openAssignment = async (offer: Offer) => {
    setAssigningOffer(offer);
    setRecipientMode('selected');
    setSelectedCustomerIds([]);
    setCustomerSearch('');
    setSavedOnly(false);
    setPersonalNote('');
    setSendNotification(true);
    setAssignmentError('');
    await loadEligibleCustomers(offer, '', false);
  };

  const assignOffer = async () => {
    if (!assigningOffer?.id || busy) return;
    if (recipientMode === 'selected' && selectedCustomerIds.length === 0) {
      setAssignmentError('Select at least one customer, or choose another recipient group.');
      return;
    }
    setBusy(true);
    setAssignmentError('');
    try {
      await request(`/api/v1/offers/${assigningOffer.id}/assign`, session.access_token, {
        method: 'POST',
        body: JSON.stringify({
          customer_ids: recipientMode === 'selected' ? selectedCustomerIds : [],
          assign_to_saved_leads: recipientMode === 'saved',
          assign_to_all: recipientMode === 'all',
          personal_note: personalNote.trim() || null,
          send_notification: sendNotification,
        }),
      });
      setAssigningOffer(null);
      Alert.alert('Offer assigned', 'The selected customers have been assigned this offer.');
    } catch (assignError) {
      setAssignmentError(assignError instanceof Error ? assignError.message : 'Could not assign this offer.');
    } finally {
      setBusy(false);
    }
  };

  const loadAssignments = async (offer: Offer) => {
    if (offer.id === null) return;
    setAssignmentOffer(offer);
    setAssignments([]);
    setAssignmentError('');
    setEligibleLoading(true);
    try {
      const response = await request<unknown>(
        `/api/v1/offers/${offer.id}/assignments`,
        session.access_token,
      );
      setAssignments(readAssignments(response));
    } catch (loadError) {
      setAssignmentError(loadError instanceof Error ? loadError.message : 'Could not load offer assignments.');
    } finally {
      setEligibleLoading(false);
    }
  };

  const removeAssignment = async (assignmentId: number) => {
    setBusy(true);
    setAssignmentError('');
    try {
      await request(`/api/v1/offers/assignments/${assignmentId}`, session.access_token, { method: 'DELETE' });
      if (assignmentOffer) await loadAssignments(assignmentOffer);
    } catch (removeError) {
      setAssignmentError(removeError instanceof Error ? removeError.message : 'Could not remove this assignment.');
    } finally {
      setBusy(false);
    }
  };

  const toggleRedeemed = async (assignmentId: number, current: boolean) => {
    setBusy(true);
    setError('');
    try {
      await request(`/api/v1/offers/assignments/${assignmentId}/redeem`, session.access_token, { method: 'PATCH' });
      if (isCustomer) {
        setCustomerDeals((currentDeals) => currentDeals.map((deal) => (
          deal.assignmentId === assignmentId ? { ...deal, redeemed: !current } : deal
        )));
      } else if (assignmentOffer) {
        await loadAssignments(assignmentOffer);
      }
    } catch (redeemError) {
      const message = redeemError instanceof Error ? redeemError.message : 'Could not update redemption status.';
      if (isCustomer) setError(message);
      else setAssignmentError(message);
    } finally {
      setBusy(false);
    }
  };

  const toggleCustomer = (customerId: number) => {
    setSelectedCustomerIds((current) => (
      current.includes(customerId)
        ? current.filter((id) => id !== customerId)
        : [...current, customerId]
    ));
  };

  const copyOfferCode = async (code: string, dealKey: string) => {
    try {
      const Clipboard = await import('expo-clipboard');
      await Clipboard.setStringAsync(code);
      setCopiedDealKey(dealKey);
    } catch (copyError) {
      setError(
        copyError instanceof Error && copyError.message.includes('ExpoClipboard')
          ? 'Copying is not available in this installed app. Install a rebuilt version to copy offer codes.'
          : copyError instanceof Error
            ? copyError.message
            : 'Could not copy the offer code.',
      );
    }
  };

  const screenContent = (
    <>
      <View style={isCustomer ? styles.customerDealsHeading : styles.header}>
        <View style={styles.headerCopy}>
          {!isCustomer ? <Text style={styles.eyebrow}>BRAND OFFERS & CUSTOMER DEALS</Text> : null}
          <Text style={isCustomer ? styles.customerDealsTitle : styles.title}>
            {isCustomer ? '♧  Exclusive Brand Offers & Deals' : 'Offers & customer deals'}
          </Text>
          <Text style={isCustomer ? styles.customerDealsSubtitle : styles.subtitle}>
            {isCustomer
              ? 'Personalized discounts and VIP passes assigned to you by exhibitors. Show the promo code at the brand booth to redeem.'
              : 'Create brand offers and send exclusive deals to saved customers or attendees.'}
          </Text>
        </View>
        {!isCustomer ? (
          <ActionButton label="+ Create offer" onPress={openCreateForm} />
        ) : null}
      </View>

      {error ? (
        <Text accessibilityRole="alert" style={isCustomer ? styles.customerDealsError : styles.error}>
          {error}
        </Text>
      ) : null}
      {loading && (isCustomer ? customerDeals.length === 0 : offers.length === 0) ? (
        <View style={[styles.centered, isCustomer && styles.customerDealsLoading]}>
          <ActivityIndicator color={isCustomer ? '#F7A600' : '#176B52'} />
          <Text style={isCustomer ? styles.customerDealsSubtitle : styles.muted}>Loading offers…</Text>
        </View>
      ) : isCustomer ? (
        customerDeals.length ? (
          <View style={styles.customerDealGrid}>
            {customerDeals.map((deal, index) => {
              const dealKey = `${deal.assignmentId ?? deal.id ?? index}-${index}`;
              return (
                <CustomerDealCard
                  key={dealKey}
                  deal={deal}
                  copied={copiedDealKey === dealKey}
                  onCopy={() => void copyOfferCode(deal.code ?? '', dealKey)}
                />
              );
            })}
          </View>
        ) : (
          <View style={styles.customerDealsEmpty}>
            <Text style={styles.customerDealsEmptyTitle}>No exclusive offers yet</Text>
            <Text style={styles.customerDealsSubtitle}>Offers shared with you by exhibitors will appear here.</Text>
          </View>
        )
      ) : (
        <>
          {formOpen ? (
            <OfferFormCard
              form={form}
              editing={editingOffer !== null}
              isSuperadmin={session.role === 'superadmin'}
              busy={busy}
              error={error}
              onChange={updateForm}
              onSave={() => void saveOffer()}
              onCancel={() => {
                setFormOpen(false);
                setEditingOffer(null);
                setError('');
              }}
            />
          ) : null}
          {offers.length ? (
            <View style={styles.offerList}>
              {offers.map((offer, index) => (
                <ManagerOfferCard
                  key={`${offer.id ?? offer.title}-${index}`}
                  offer={offer}
                  busy={busy}
                  onAssign={() => void openAssignment(offer)}
                  onAssignments={() => void loadAssignments(offer)}
                  onEdit={() => openEditForm(offer)}
                  onToggle={() => void updateOfferActive(offer)}
                  onDelete={() => deleteOffer(offer)}
                />
              ))}
            </View>
          ) : !formOpen ? (
            <EmptyState title="No offers yet" detail="Create your first brand offer to share a deal with customers." />
          ) : null}
        </>
      )}

      <Modal visible={assigningOffer !== null} transparent animationType="slide" onRequestClose={() => setAssigningOffer(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View style={styles.modalHeading}>
                  <Text style={styles.modalTitle}>Assign offer</Text>
                  <Text style={styles.muted}>{assigningOffer?.title}</Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => setAssigningOffer(null)}>
                  <Text style={styles.closeText}>Close</Text>
                </Pressable>
              </View>
              <Text style={styles.fieldLabel}>SEND TO</Text>
              <View style={styles.modeRow}>
                <ModeButton label="Selected customers" selected={recipientMode === 'selected'} onPress={() => setRecipientMode('selected')} />
                <ModeButton label="Saved leads" selected={recipientMode === 'saved'} onPress={() => setRecipientMode('saved')} />
                <ModeButton label="All customers" selected={recipientMode === 'all'} onPress={() => setRecipientMode('all')} />
              </View>
              {recipientMode === 'selected' ? (
                <>
                  <View style={styles.searchRow}>
                    <TextInput
                      onChangeText={setCustomerSearch}
                      placeholder="Search name or email"
                      placeholderTextColor="#839089"
                      style={[styles.input, styles.searchInput]}
                      value={customerSearch}
                    />
                    <ActionButton label="Search" onPress={() => assigningOffer && void loadEligibleCustomers(assigningOffer)} />
                  </View>
                  <Pressable onPress={() => {
                    const next = !savedOnly;
                    setSavedOnly(next);
                    if (assigningOffer) void loadEligibleCustomers(assigningOffer, customerSearch, next);
                  }} style={styles.savedFilter}>
                    <Text style={styles.savedFilterCheck}>{savedOnly ? '✓' : '○'}</Text>
                    <Text style={styles.savedFilterText}>Only customers who saved or visited this brand</Text>
                  </Pressable>
                  {eligibleError ? <Text style={styles.error}>{eligibleError}</Text> : null}
                  {eligibleLoading ? (
                    <View style={styles.inlineLoading}><ActivityIndicator color="#176B52" /><Text style={styles.muted}>Loading eligible customers…</Text></View>
                  ) : eligibleCustomers.length ? eligibleCustomers.map((customer, index) => (
                    <Pressable
                      key={`${customer.id ?? customer.email ?? index}`}
                      disabled={customer.id === null}
                      onPress={() => customer.id !== null && toggleCustomer(customer.id)}
                      style={styles.customerOption}
                    >
                      <Text style={styles.customerOptionCheck}>
                        {customer.id !== null && selectedCustomerIds.includes(customer.id) ? '✓' : '○'}
                      </Text>
                      <View style={styles.customerOptionCopy}>
                        <Text style={styles.customerOptionName}>{customer.name}</Text>
                        <Text style={styles.customerOptionEmail}>{customer.email ?? 'No email available'}</Text>
                      </View>
                      {customer.brandSaved ? <Text style={styles.savedPill}>SAVED</Text> : null}
                    </Pressable>
                  )) : !eligibleLoading && !eligibleError ? (
                    <Text style={styles.emptyInline}>No eligible customers matched.</Text>
                  ) : null}
                </>
              ) : (
                <Text style={styles.helperText}>
                  {recipientMode === 'saved'
                    ? 'This offer will be assigned to customers who saved or visited your brand.'
                    : 'This offer will be assigned to all registered customers.'}
                </Text>
              )}
              <TextInput
                onChangeText={setPersonalNote}
                placeholder="Optional personal note"
                placeholderTextColor="#839089"
                style={[styles.input, styles.noteInput]}
                value={personalNote}
              />
              <Pressable onPress={() => setSendNotification((current) => !current)} style={styles.savedFilter}>
                <Text style={styles.savedFilterCheck}>{sendNotification ? '✓' : '○'}</Text>
                <Text style={styles.savedFilterText}>Send customer notification</Text>
              </Pressable>
              {assignmentError ? <Text accessibilityRole="alert" style={styles.error}>{assignmentError}</Text> : null}
              <ActionButton label={busy ? 'Assigning…' : 'Assign offer'} disabled={busy} onPress={() => void assignOffer()} />
            </ScrollView>
          </View>
        </View>
      </Modal>

      <Modal visible={assignmentOffer !== null} transparent animationType="slide" onRequestClose={() => setAssignmentOffer(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <ScrollView contentContainerStyle={styles.modalContent}>
              <View style={styles.modalHeader}>
                <View style={styles.modalHeading}>
                  <Text style={styles.modalTitle}>Offer assignments</Text>
                  <Text style={styles.muted}>{assignmentOffer?.title}</Text>
                </View>
                <Pressable accessibilityRole="button" onPress={() => setAssignmentOffer(null)}>
                  <Text style={styles.closeText}>Close</Text>
                </Pressable>
              </View>
              {eligibleLoading ? (
                <View style={styles.inlineLoading}><ActivityIndicator color="#176B52" /><Text style={styles.muted}>Loading assignments…</Text></View>
              ) : assignments.length ? assignments.map((assignment, index) => (
                <View key={`${assignment.id ?? assignment.email ?? index}`} style={styles.assignmentRow}>
                  <View style={styles.customerOptionCopy}>
                    <Text style={styles.customerOptionName}>{assignment.customerName}</Text>
                    <Text style={styles.customerOptionEmail}>{assignment.email ?? 'No email available'}</Text>
                  </View>
                  <Text style={[styles.statusPill, assignment.redeemed && styles.redeemedPill]}>
                    {assignment.redeemed ? 'REDEEMED' : 'ASSIGNED'}
                  </Text>
                  {assignment.id !== null ? (
                    <Pressable
                      disabled={busy}
                      onPress={() => void toggleRedeemed(assignment.id as number, assignment.redeemed)}
                    >
                      <Text style={styles.assignmentAction}>{assignment.redeemed ? 'Undo' : 'Redeem'}</Text>
                    </Pressable>
                  ) : null}
                  {assignment.id !== null ? (
                    <Pressable disabled={busy} onPress={() => void removeAssignment(assignment.id as number)}>
                      <Text style={styles.removeText}>Remove</Text>
                    </Pressable>
                  ) : null}
                </View>
              )) : !assignmentError ? (
                <Text style={styles.emptyInline}>No customers have been assigned this offer.</Text>
              ) : null}
              {assignmentError ? <Text accessibilityRole="alert" style={styles.error}>{assignmentError}</Text> : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );

  return (
    <ScrollView
      contentContainerStyle={isCustomer ? styles.customerPage : styles.page}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void loadOffers()} tintColor={isCustomer ? '#F7A600' : '#176B52'} />}
    >
      {screenContent}
    </ScrollView>
  );
}

function OfferFormCard({
  form,
  editing,
  isSuperadmin,
  busy,
  error,
  onChange,
  onSave,
  onCancel,
}: {
  form: OfferForm;
  editing: boolean;
  isSuperadmin: boolean;
  busy: boolean;
  error: string;
  onChange: (key: keyof OfferForm, value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  return (
    <View style={styles.formCard}>
      <View style={styles.modalHeader}>
        <Text style={styles.cardTitle}>{editing ? 'Edit offer' : 'Create an offer'}</Text>
        <Pressable accessibilityRole="button" onPress={onCancel}><Text style={styles.closeText}>Cancel</Text></Pressable>
      </View>
      <TextInput onChangeText={(value) => onChange('title', value)} placeholder="Offer title *" placeholderTextColor="#839089" style={styles.input} value={form.title} />
      <TextInput
        onChangeText={(value) => onChange('description', value)}
        placeholder="Description"
        placeholderTextColor="#839089"
        style={[styles.input, styles.multilineInput]}
        value={form.description}
        multiline
      />
      <View style={styles.formRow}>
        <TextInput onChangeText={(value) => onChange('discountValue', value)} placeholder="Discount value * (e.g. 20% OFF)" placeholderTextColor="#839089" style={[styles.input, styles.formHalf]} value={form.discountValue} />
        <TextInput onChangeText={(value) => onChange('code', value)} placeholder="Offer code" placeholderTextColor="#839089" style={[styles.input, styles.formHalf]} value={form.code} />
      </View>
      <Text style={styles.fieldLabel}>DISCOUNT TYPE</Text>
      <View style={styles.modeRow}>
        {DISCOUNT_TYPES.map((type) => (
          <ModeButton key={type} label={type.replace('_', ' ')} selected={form.discountType === type} onPress={() => onChange('discountType', type)} />
        ))}
      </View>
      <TextInput onChangeText={(value) => onChange('terms', value)} placeholder="Terms and conditions" placeholderTextColor="#839089" style={styles.input} value={form.terms} />
      <TextInput onChangeText={(value) => onChange('validUntil', value)} placeholder="Valid until (YYYY-MM-DD, optional)" placeholderTextColor="#839089" style={styles.input} value={form.validUntil} />
      {isSuperadmin && !editing ? (
        <TextInput
          keyboardType="number-pad"
          onChangeText={(value) => onChange('brandId', value)}
          placeholder="Brand ID (optional)"
          placeholderTextColor="#839089"
          style={styles.input}
          value={form.brandId}
        />
      ) : null}
      {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
      <View style={styles.formActions}>
        <ActionButton label={busy ? 'Saving…' : editing ? 'Save changes' : 'Create offer'} disabled={busy} onPress={onSave} />
        <SecondaryButton label="Cancel" onPress={onCancel} />
      </View>
    </View>
  );
}

function ManagerOfferCard({
  offer,
  busy,
  onAssign,
  onAssignments,
  onEdit,
  onToggle,
  onDelete,
}: {
  offer: Offer;
  busy: boolean;
  onAssign: () => void;
  onAssignments: () => void;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <View style={styles.offerCard}>
      <View style={styles.offerTop}>
        <View style={styles.offerCopy}>
          <Text style={styles.offerTitle}>{offer.title}</Text>
          <Text style={styles.offerValue}>{offer.discountValue}</Text>
        </View>
        <Text style={[styles.statusPill, offer.isActive ? styles.activePill : styles.inactivePill]}>
          {offer.isActive ? 'ACTIVE' : 'INACTIVE'}
        </Text>
      </View>
      {offer.description ? <Text style={styles.offerDescription}>{offer.description}</Text> : null}
      <View style={styles.offerDetails}>
        <DetailChip label="TYPE" value={offer.discountType.replace('_', ' ')} />
        {offer.code ? <DetailChip label="CODE" value={offer.code} /> : null}
        {offer.validUntil ? <DetailChip label="EXPIRES" value={formatDate(offer.validUntil)} /> : null}
      </View>
      {offer.terms ? <Text style={styles.terms}>Terms: {offer.terms}</Text> : null}
      <View style={styles.actionWrap}>
        <ActionButton label="Assign customers" onPress={onAssign} />
        <SecondaryButton label="Recipients" onPress={onAssignments} />
        <SecondaryButton label="Edit" onPress={onEdit} />
        <SecondaryButton label={offer.isActive ? 'Deactivate' : 'Activate'} disabled={busy} onPress={onToggle} />
        <SecondaryButton label="Delete" destructive disabled={busy} onPress={onDelete} />
      </View>
    </View>
  );
}

function CustomerDealCard({
  deal,
  copied,
  onCopy,
}: {
  deal: CustomerDeal;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <View style={styles.customerDealCard}>
      <View style={styles.customerDealAccent} />
      <View style={styles.customerDealContent}>
        <View style={styles.customerDealBrandRow}>
          <Text style={styles.customerDealBrand}>
            {deal.brandName ?? 'Exclusive Brand Offer'}{deal.brandCode ? ` (${deal.brandCode})` : ''}
          </Text>
          <Text style={[styles.customerDealStatus, deal.redeemed && styles.customerDealStatusRedeemed]}>
            {deal.redeemed ? 'REDEEMED' : 'AVAILABLE'}
          </Text>
        </View>
        <View style={styles.offerTop}>
          <View style={styles.offerCopy}>
            <Text style={styles.customerDealValue}>✦  {deal.discountValue || deal.discountType}</Text>
            <Text style={styles.customerDealTitle}>{deal.title}</Text>
          </View>
        </View>
        {deal.description ? <Text style={styles.customerDealDescription}>{deal.description}</Text> : null}
        {deal.code ? (
          <View style={styles.customerPromoCode}>
            <View style={styles.customerPromoCopy}>
              <Text style={styles.customerPromoLabel}>PRESENT PROMO CODE</Text>
              <Text selectable style={styles.customerPromoValue}>{deal.code}</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Copy promo code ${deal.code}`}
              onPress={onCopy}
              style={styles.customerCopyButton}
            >
              <Text style={styles.customerCopyButtonText}>{copied ? '✓ Copied' : '▢ Copy Code'}</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={styles.customerNoCode}>No promo code is needed for this offer.</Text>
        )}
        {deal.terms ? <Text style={styles.customerDealTerms}>Terms: {deal.terms}</Text> : null}
          <View style={styles.customerDealDates}>
            <Text style={styles.customerDealDateText}>
              Assigned: {deal.assignedAt ? formatDateTime(deal.assignedAt) : '—'}
            </Text>
            <Text style={styles.customerDealDateText}>
              Valid till: {deal.validUntil ? formatDateTime(deal.validUntil) : 'No expiry'}
            </Text>
          </View>
      </View>
    </View>
  );
}

function DetailChip({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailChip}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text numberOfLines={1} style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function ModeButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.modeButton, selected && styles.modeButtonSelected]}
    >
      <Text style={[styles.modeText, selected && styles.modeTextSelected]}>{label}</Text>
    </Pressable>
  );
}

function ActionButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.primaryButton, disabled && styles.disabled]}>
      <Text style={styles.primaryButtonText}>{label}</Text>
    </Pressable>
  );
}

function SecondaryButton({
  label,
  onPress,
  disabled = false,
  destructive = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.secondaryButton, destructive && styles.destructiveButton, disabled && styles.disabled]}>
      <Text style={[styles.secondaryButtonText, destructive && styles.destructiveText]}>{label}</Text>
    </Pressable>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return (
    <View style={styles.emptyState}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.muted}>{detail}</Text>
    </View>
  );
}

function readOffers(value: unknown): Offer[] {
  return readRecords(value, ['offers', 'items', 'results', 'records', 'data']).map((record) => normalizeOffer(record));
}

function readCustomerDeals(value: unknown): CustomerDeal[] {
  return readRecords(value, ['assigned_offers', 'offers', 'assignments', 'items', 'results', 'records', 'data'])
    .map((record) => {
      const nested = nestedRecord(record, ['offer', 'deal', 'offer_details']);
      const offer = normalizeOffer(record, nested);
      return {
        ...offer,
        assignmentId: getNumber(record, ['assignment_id', 'assignmentId', 'id']),
        redeemed: getBoolean(record, ['is_redeemed', 'redeemed', 'is_used']) ?? false,
        assignedAt: getText(record, ['assigned_at', 'assigned_on', 'created_at']),
      };
    });
}

function readEligibleCustomers(value: unknown): EligibleCustomer[] {
  return readRecords(value, ['customers', 'eligible_customers', 'items', 'results', 'records', 'data'])
    .map((record) => ({
      id: getNumber(record, ['customer_id', 'user_id', 'id']),
      name: getText(record, ['full_name', 'customer_name', 'name']) ?? 'Customer',
      email: getText(record, ['email', 'contact_email']),
      brandSaved: getBoolean(record, ['saved_brand', 'has_saved_brand', 'is_saved', 'visited_brand']) ?? false,
    }));
}

function readAssignments(value: unknown): OfferAssignment[] {
  return readRecords(value, ['assignments', 'customers', 'items', 'results', 'records', 'data'])
    .map((record) => {
      const customer = nestedRecord(record, ['customer', 'user', 'attendee']);
      return {
        id: getNumber(record, ['assignment_id', 'id']),
        customerName: getText(record, ['customer_name', 'full_name', 'name'])
          ?? getText(customer, ['full_name', 'name'])
          ?? 'Customer',
        email: getText(record, ['email', 'customer_email'])
          ?? getText(customer, ['email']),
        redeemed: getBoolean(record, ['is_redeemed', 'redeemed', 'is_used']) ?? false,
      };
    });
}

function readRecords(value: unknown, keys: string[], depth = 0): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.filter(isRecord);
  if (!isRecord(value) || depth >= 5) throw new Error('The offers API returned an unexpected response.');
  for (const key of keys) {
    if (key in value) return readRecords(value[key], keys, depth + 1);
  }
  if (['id', 'offer_id', 'assignment_id', 'customer_id'].some((key) => key in value)) return [value];
  throw new Error('The offers API response did not contain a list.');
}

function normalizeOffer(record: Record<string, unknown>, nested: Record<string, unknown> = {}): Offer {
  const recordBrand = nestedRecord(record, ['brand', 'brand_details']);
  const nestedBrand = nestedRecord(nested, ['brand', 'brand_details']);
  return {
    id: getNumber(record, ['offer_id', 'id']) ?? getNumber(nested, ['offer_id', 'id']),
    brandId: getNumber(record, ['brand_id']) ?? getNumber(nested, ['brand_id']),
    brandName: getText(record, ['brand_name', 'company_name'])
      ?? getText(nested, ['brand_name', 'company_name'])
      ?? getText(recordBrand, ['brand_name', 'company_name', 'name'])
      ?? getText(nestedBrand, ['brand_name', 'company_name', 'name']),
    brandCode: getText(record, ['brand_code', 'brand_identifier'])
      ?? getText(nested, ['brand_code', 'brand_identifier'])
      ?? getText(recordBrand, ['brand_code', 'brand_identifier', 'code'])
      ?? getText(nestedBrand, ['brand_code', 'brand_identifier', 'code']),
    title: getText(record, ['title', 'offer_title']) ?? getText(nested, ['title', 'offer_title']) ?? 'Offer',
    description: getText(record, ['description']) ?? getText(nested, ['description']),
    code: getText(record, ['offer_code', 'code']) ?? getText(nested, ['offer_code', 'code']),
    discountType: getText(record, ['discount_type']) ?? getText(nested, ['discount_type']) ?? 'offer',
    discountValue: getText(record, ['discount_value', 'value']) ?? getText(nested, ['discount_value', 'value']) ?? '',
    terms: getText(record, ['terms']) ?? getText(nested, ['terms']),
    validUntil: getText(record, ['valid_until', 'expires_at']) ?? getText(nested, ['valid_until', 'expires_at']),
    isActive: getBoolean(record, ['is_active', 'active']) ?? getBoolean(nested, ['is_active', 'active']) ?? true,
  };
}

function nestedRecord(record: Record<string, unknown>, keys: string[]): Record<string, unknown> {
  for (const key of keys) if (isRecord(record[key])) return record[key];
  return {};
}

function getText(record: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  }
  return null;
}

function getNumber(record: Record<string, unknown>, keys: string[]): number | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'number' && Number.isInteger(value)) return value;
    if (typeof value === 'string' && value.trim() && Number.isInteger(Number(value))) return Number(value);
  }
  return null;
}

function getBoolean(record: Record<string, unknown>, keys: string[]): boolean | null {
  for (const key of keys) {
    if (typeof record[key] === 'boolean') return record[key];
    if (record[key] === 0 || record[key] === 1) return record[key] === 1;
    if (record[key] === 'true') return true;
    if (record[key] === 'false') return false;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString();
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, width: '100%', maxWidth: 1100, alignSelf: 'center', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 28, gap: 14, backgroundColor: '#F5F7F4' },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderWidth: 1, borderColor: '#E1E9E3', borderRadius: 16, backgroundColor: '#FFFFFF', padding: 16 },
  headerCopy: { flex: 1, minWidth: 230, gap: 5 },
  customerPage: { flexGrow: 1, width: '100%', maxWidth: 1100, alignSelf: 'center', paddingHorizontal: 18, paddingTop: 16, paddingBottom: 28, gap: 16, backgroundColor: '#F5F7F4' },
  customerDealsHeading: { gap: 5 },
  customerDealsTitle: { color: '#15221E', fontSize: 20, fontWeight: '800' },
  customerDealsSubtitle: { color: '#718078', fontSize: 12, lineHeight: 18 },
  customerDealsError: { color: '#A8433C', borderRadius: 9, backgroundColor: '#FFF2EF', padding: 10, fontSize: 11 },
  customerDealsLoading: { minHeight: 130 },
  customerDealsEmpty: { minHeight: 130, alignItems: 'center', justifyContent: 'center', gap: 7, borderWidth: 1, borderColor: '#E1E9E3', borderRadius: 14, backgroundColor: '#FFFFFF', padding: 18 },
  customerDealsEmptyTitle: { color: '#15221E', fontSize: 16, fontWeight: '800' },
  customerDealGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  customerDealCard: { flexGrow: 1, flexBasis: 420, minWidth: 260, maxWidth: 550, overflow: 'hidden', borderWidth: 1, borderColor: '#E1E9E3', borderRadius: 20, backgroundColor: '#FFFFFF' },
  customerDealAccent: { height: 5, backgroundColor: '#DC8A45' },
  customerDealContent: { flex: 1, gap: 12, padding: 16 },
  customerDealBrandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  customerDealBrand: { overflow: 'hidden', borderWidth: 1, borderColor: '#BFE6D2', borderRadius: 14, backgroundColor: '#E8F4EE', color: '#176B52', paddingHorizontal: 11, paddingVertical: 5, fontSize: 11, fontWeight: '800' },
  customerDealStatus: { overflow: 'hidden', borderWidth: 1, borderColor: '#BFE6D2', borderRadius: 13, backgroundColor: '#E8F4EE', color: '#176B52', paddingHorizontal: 10, paddingVertical: 5, fontSize: 9, fontWeight: '800' },
  customerDealStatusRedeemed: { borderColor: '#E6EBE7', backgroundColor: '#EEF1EF', color: '#718078' },
  customerDealValue: { alignSelf: 'flex-start', borderWidth: 1, borderColor: '#F1D3A5', borderRadius: 13, backgroundColor: '#FFF5E8', color: '#B46A14', paddingHorizontal: 12, paddingVertical: 7, fontSize: 17, fontWeight: '900' },
  customerDealTitle: { color: '#15221E', fontSize: 17, fontWeight: '800' },
  customerDealDescription: { color: '#59665F', fontSize: 12, lineHeight: 18 },
  customerPromoCode: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: '#E5C28E', borderRadius: 15, backgroundColor: '#FAFCFA', padding: 12 },
  customerPromoCopy: { flex: 1, gap: 4 },
  customerPromoLabel: { color: '#718078', fontSize: 8, fontWeight: '700', letterSpacing: 0.6 },
  customerPromoValue: { color: '#176B52', fontSize: 17, fontWeight: '900' },
  customerCopyButton: { minHeight: 38, justifyContent: 'center', borderWidth: 1, borderColor: '#176B52', borderRadius: 10, backgroundColor: '#176B52', paddingHorizontal: 12 },
  customerCopyButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  customerNoCode: { color: '#718078', fontSize: 11 },
  customerDealTerms: { color: '#718078', fontSize: 10, fontStyle: 'italic', lineHeight: 15 },
  customerDealDates: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, borderTopWidth: 1, borderTopColor: '#E6EBE7', paddingTop: 10 },
  customerDealDateText: { flex: 1, minWidth: 150, color: '#718078', fontSize: 10, lineHeight: 15 },
  eyebrow: { color: '#176B52', fontSize: 9, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#15221E', fontSize: 22, fontWeight: '800' },
  subtitle: { color: '#718078', fontSize: 12, lineHeight: 17 },
  offerList: { gap: 12 },
  offerCard: { gap: 11, borderWidth: 1, borderColor: '#E1E9E3', borderRadius: 15, backgroundColor: '#FFFFFF', padding: 15 },
  offerTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  offerCopy: { flex: 1, gap: 4 },
  offerTitle: { color: '#15221E', fontSize: 15, fontWeight: '800' },
  offerValue: { color: '#176B52', fontSize: 18, fontWeight: '800' },
  offerDescription: { color: '#59665F', fontSize: 12, lineHeight: 17 },
  offerDetails: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  detailChip: { minWidth: 90, maxWidth: '100%', gap: 3, borderRadius: 9, backgroundColor: '#F3F7F4', paddingHorizontal: 9, paddingVertical: 7 },
  detailLabel: { color: '#8B9890', fontSize: 8, fontWeight: '800', letterSpacing: 0.6 },
  detailValue: { color: '#34433B', fontSize: 10, fontWeight: '700' },
  terms: { color: '#718078', fontSize: 10, lineHeight: 15 },
  statusPill: { overflow: 'hidden', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 5, color: '#176B52', backgroundColor: '#E8F4EE', fontSize: 8, fontWeight: '800' },
  activePill: { color: '#176B52', backgroundColor: '#E8F4EE' },
  inactivePill: { color: '#718078', backgroundColor: '#EEF1EF' },
  redeemedPill: { color: '#6B5A1D', backgroundColor: '#FFF5D9' },
  actionWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  primaryButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#176B52', paddingHorizontal: 12 },
  primaryButtonText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  secondaryButton: { minHeight: 36, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#D5E2D9', borderRadius: 9, backgroundColor: '#FFFFFF', paddingHorizontal: 10 },
  secondaryButtonText: { color: '#34433B', fontSize: 10, fontWeight: '700' },
  destructiveButton: { borderColor: '#E8C9C4', backgroundColor: '#FFF8F7' },
  destructiveText: { color: '#A8433C' },
  disabled: { opacity: 0.55 },
  formCard: { gap: 11, borderWidth: 1, borderColor: '#C9DED0', borderRadius: 15, backgroundColor: '#FFFFFF', padding: 15 },
  cardTitle: { color: '#15221E', fontSize: 16, fontWeight: '800' },
  input: { minHeight: 42, borderWidth: 1, borderColor: '#D9E2DC', borderRadius: 9, backgroundColor: '#FFFFFF', color: '#15221E', paddingHorizontal: 11, paddingVertical: 9, fontSize: 12 },
  multilineInput: { minHeight: 70, textAlignVertical: 'top' },
  formRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  formHalf: { flex: 1, minWidth: 180 },
  fieldLabel: { color: '#718078', fontSize: 9, fontWeight: '800', letterSpacing: 0.7 },
  modeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  modeButton: { minHeight: 34, justifyContent: 'center', borderWidth: 1, borderColor: '#D9E2DC', borderRadius: 9, backgroundColor: '#FFFFFF', paddingHorizontal: 9 },
  modeButtonSelected: { borderColor: '#176B52', backgroundColor: '#E8F4EE' },
  modeText: { color: '#59665F', fontSize: 9, fontWeight: '700', textTransform: 'capitalize' },
  modeTextSelected: { color: '#104B3B' },
  formActions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  error: { color: '#A8433C', borderRadius: 9, backgroundColor: '#FFF2EF', padding: 10, fontSize: 11 },
  centered: { minHeight: 160, alignItems: 'center', justifyContent: 'center', gap: 9 },
  muted: { color: '#718078', fontSize: 11, lineHeight: 16 },
  emptyState: { minHeight: 140, alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: '#E1E9E3', borderRadius: 15, backgroundColor: '#FFFFFF', padding: 20 },
  emptyTitle: { color: '#15221E', fontSize: 15, fontWeight: '800' },
  modalBackdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(20,32,26,0.42)', padding: 14 },
  modalCard: { width: '100%', maxWidth: 600, maxHeight: '92%', borderRadius: 16, backgroundColor: '#F5F7F4', overflow: 'hidden' },
  modalContent: { gap: 11, padding: 15 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  modalHeading: { flex: 1, gap: 3 },
  modalTitle: { color: '#15221E', fontSize: 18, fontWeight: '800' },
  closeText: { color: '#176B52', fontSize: 11, fontWeight: '800', padding: 6 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  searchInput: { flex: 1 },
  savedFilter: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 8 },
  savedFilterCheck: { color: '#176B52', fontSize: 16, fontWeight: '800' },
  savedFilterText: { flex: 1, color: '#34433B', fontSize: 10 },
  helperText: { color: '#59665F', fontSize: 11, lineHeight: 16, borderRadius: 9, backgroundColor: '#E8F4EE', padding: 11 },
  inlineLoading: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  emptyInline: { color: '#718078', fontSize: 11, paddingVertical: 16, textAlign: 'center' },
  customerOption: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: '#E6EBE7', paddingVertical: 7 },
  customerOptionCheck: { width: 23, color: '#176B52', fontSize: 17, fontWeight: '800', textAlign: 'center' },
  customerOptionCopy: { flex: 1, gap: 3 },
  customerOptionName: { color: '#15221E', fontSize: 11, fontWeight: '700' },
  customerOptionEmail: { color: '#718078', fontSize: 9 },
  savedPill: { color: '#176B52', backgroundColor: '#E8F4EE', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 4, fontSize: 7, fontWeight: '800' },
  noteInput: { minHeight: 38 },
  assignmentRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 8, borderTopWidth: 1, borderTopColor: '#E6EBE7', paddingVertical: 8 },
  removeText: { color: '#A8433C', fontSize: 9, fontWeight: '700' },
  assignmentAction: { color: '#176B52', fontSize: 9, fontWeight: '700' },
});
