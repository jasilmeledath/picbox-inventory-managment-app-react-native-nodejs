import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, RefreshControl, ActivityIndicator,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, shadows } from '../../theme';
import { invoiceService, Invoice, DocType, displayNumber } from '../../api/invoice.service';
import { InvoiceStackScreenProps } from '../../navigation/types';
import { formatMoney } from '../../utils/money';
import { DocBadge, formatDisplayDate, errorMessage } from './shared';

type Filter = 'all' | 'quotation' | 'estimate' | 'final';
const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'quotation', label: 'Quotations' },
  { key: 'estimate', label: 'Estimates' },
  { key: 'final', label: 'Invoices' },
];

export default function InvoiceListScreen({ navigation }: InvoiceStackScreenProps<'InvoiceList'>) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  // load() reads the latest filter/search from refs so it never changes
  // identity; otherwise the focus effect would refire on every keystroke.
  const query = useRef({ filter, search });
  query.current = { filter, search };
  const mounted = useRef(false);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    const { filter: f, search: q } = query.current;
    try {
      const data = await invoiceService.getInvoices({
        status: f === 'all' ? undefined : (f as DocType),
        search: q.trim() || undefined,
        limit: 200,
      });
      if (id === requestId.current) {
        setInvoices(data);
        setError(null);
      }
    } catch (e) {
      if (id === requestId.current) setError(errorMessage(e, 'Could not load documents'));
    } finally {
      if (id === requestId.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  // Reload when the screen opens or we come back from editor/detail
  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Filter change: reload now. Typing: reload after a short pause.
  useEffect(() => {
    if (mounted.current) load();
  }, [filter]);
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return; }
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [search]);

  const newDocument = () =>
    navigation.navigate('InvoiceEditor', { type: filter === 'all' ? 'quotation' : filter });

  const renderItem = ({ item }: { item: Invoice }) => {
    const hasTotal = item.total_amount !== null && item.total_amount !== undefined;
    const isInvoice = item.status === 'final';
    return (
      <TouchableOpacity
        style={styles.card}
        activeOpacity={0.7}
        onPress={() => navigation.navigate('InvoiceDetail', { id: item._id })}
      >
        <View style={styles.cardTop}>
          <View style={styles.cardTitleRow}>
            <Text style={styles.number}>{displayNumber(item)}</Text>
            <DocBadge type={item.status} />
          </View>
          <Text style={styles.date}>{formatDisplayDate(item.date)}</Text>
        </View>
        <Text style={styles.customer} numberOfLines={1}>{item.customer_name}</Text>
        {!!item.event_name && <Text style={styles.event} numberOfLines={1}>{item.event_name}</Text>}
        <View style={styles.cardBottom}>
          <Text style={styles.brand}>{item.brand_type}</Text>
          <View style={styles.amounts}>
            {isInvoice && hasTotal && (
              item.pending_amount > 0
                ? <Text style={styles.due}>Due {formatMoney(item.pending_amount)}</Text>
                : <Text style={styles.paid}>Paid</Text>
            )}
            <Text style={styles.total}>{hasTotal ? formatMoney(item.total_amount) : '—'}</Text>
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.textSecondary} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search customer, event or number"
            placeholderTextColor={colors.textSecondary}
            value={search}
            onChangeText={setSearch}
            returnKeyType="search"
          />
          {!!search && (
            <TouchableOpacity onPress={() => setSearch('')} hitSlop={10}>
              <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>
        <View style={styles.filters}>
          {FILTERS.map((f) => (
            <TouchableOpacity
              key={f.key}
              style={[styles.filter, filter === f.key && styles.filterActive]}
              onPress={() => { setLoading(true); setFilter(f.key); }}
            >
              <Text style={[styles.filterText, filter === f.key && styles.filterTextActive]}>{f.label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {loading && !refreshing ? (
        <ActivityIndicator style={{ marginTop: spacing.xl }} size="large" color={colors.primary} />
      ) : (
        <FlatList
          data={invoices}
          keyExtractor={(i) => i._id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name={error ? 'cloud-offline-outline' : 'document-text-outline'} size={56} color={colors.textLight} />
              <Text style={styles.emptyTitle}>{error ? 'Could not load' : 'Nothing here yet'}</Text>
              <Text style={styles.emptyText}>{error || 'Tap New to create a quotation, estimate or invoice.'}</Text>
            </View>
          }
        />
      )}

      <TouchableOpacity style={styles.fab} onPress={newDocument} activeOpacity={0.85}>
        <Ionicons name="add" size={26} color="#fff" />
        <Text style={styles.fabText}>New</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  toolbar: { padding: spacing.md, paddingBottom: spacing.sm, backgroundColor: colors.background, maxWidth: 900, width: '100%', alignSelf: 'center' },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.surface, borderRadius: 10, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: spacing.md, height: 44,
  },
  searchInput: { flex: 1, fontSize: 15, color: colors.text },
  filters: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm, flexWrap: 'wrap' },
  filter: {
    paddingHorizontal: 14, paddingVertical: 7, borderRadius: 18,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background,
  },
  filterActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { fontSize: 13, fontWeight: '600', color: colors.textSecondary },
  filterTextActive: { color: '#fff' },
  list: { padding: spacing.md, paddingTop: spacing.xs, paddingBottom: 100, maxWidth: 900, width: '100%', alignSelf: 'center' },
  card: {
    backgroundColor: colors.background, borderRadius: 12, padding: spacing.md, marginBottom: spacing.sm,
    borderWidth: 1, borderColor: colors.border, ...shadows.small,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  number: { fontSize: 15, fontWeight: '700', color: colors.text },
  date: { fontSize: 13, color: colors.textSecondary },
  customer: { fontSize: 17, fontWeight: '600', color: colors.text, marginTop: spacing.sm },
  event: { fontSize: 14, color: colors.textSecondary, marginTop: 2 },
  cardBottom: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginTop: spacing.sm },
  brand: { fontSize: 12, color: colors.textSecondary, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  amounts: { alignItems: 'flex-end' },
  total: { fontSize: 18, fontWeight: '700', color: colors.text },
  due: { fontSize: 12, fontWeight: '700', color: colors.error },
  paid: { fontSize: 12, fontWeight: '700', color: colors.success },
  empty: { alignItems: 'center', marginTop: 80, paddingHorizontal: spacing.xl },
  emptyTitle: { fontSize: 18, fontWeight: '600', color: colors.text, marginTop: spacing.md },
  emptyText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.xs },
  fab: {
    position: 'absolute', right: spacing.lg, bottom: spacing.lg,
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: colors.accent, borderRadius: 28, paddingHorizontal: 20, height: 56, ...shadows.medium,
  },
  fabText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
