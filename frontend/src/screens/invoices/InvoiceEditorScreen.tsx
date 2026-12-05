import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Alert } from '../../utils/dialog';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing } from '../../theme';
import DatePicker from '../../components/common/DatePicker';
import Button from '../../components/common/Button';
import {
  invoiceService, Brand, DocType, DOC_LABEL, InvoiceInput, displayNumber, Invoice,
} from '../../api/invoice.service';
import { InvoiceStackScreenProps } from '../../navigation/types';
import { formatMoney, parseAmount, amountToText } from '../../utils/money';
import { DOC_COLOR, errorMessage } from './shared';

/**
 * Create or edit a quotation / estimate / invoice.
 * Everything is typed by hand. Nothing is calculated except
 * "balance = total - paid", shown for information only.
 */

type Row = { key: string; name: string; qty: string; rate: string; amount: string };
type NewDocType = Exclude<DocType, 'draft'>;

let rowSeq = 0;
const emptyRow = (): Row => ({ key: `r${++rowSeq}`, name: '', qty: '', rate: '', amount: '' });

const isBadNumber = (text: string) => text.trim() !== '' && parseAmount(text) === null;

export default function InvoiceEditorScreen({ navigation, route }: InvoiceStackScreenProps<'InvoiceEditor'>) {
  const editingId = route.params?.id;
  const [loading, setLoading] = useState(!!editingId);
  const [saving, setSaving] = useState(false);
  const [existing, setExisting] = useState<Invoice | null>(null);

  const [docType, setDocType] = useState<NewDocType>(route.params?.type || 'quotation');
  const [brand, setBrand] = useState<Brand>('Picbox');
  const [date, setDate] = useState(new Date());
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [eventName, setEventName] = useState('');
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [total, setTotal] = useState('');
  const [paid, setPaid] = useState('');
  const [notes, setNotes] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const dirty = useRef(false);
  const saved = useRef(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      title: editingId
        ? `Edit ${existing ? displayNumber(existing) : ''}`
        : `New ${DOC_LABEL[docType]}`,
    });
  }, [navigation, editingId, existing, docType]);

  // Load the document being edited
  useEffect(() => {
    if (!editingId) return;
    invoiceService.getInvoice(editingId)
      .then((inv) => {
        setExisting(inv);
        setBrand(inv.brand_type);
        setDate(new Date(inv.date));
        setCustomerName(inv.customer_name);
        setCustomerPhone(inv.customer_phone || '');
        setCustomerAddress(inv.customer_address || '');
        setEventName(inv.event_name || '');
        setRows(inv.rented_items.length
          ? inv.rented_items.map((i) => ({
              key: `r${++rowSeq}`,
              name: i.name,
              qty: i.qty || '',
              rate: amountToText(i.rate),
              amount: amountToText(i.amount),
            }))
          : [emptyRow()]);
        setTotal(amountToText(inv.total_amount));
        setPaid(inv.paid_amount ? String(inv.paid_amount) : '');
        setNotes(inv.notes || '');
      })
      .catch((e) => {
        Alert.alert('Error', errorMessage(e, 'Could not load the document'));
        navigation.goBack();
      })
      .finally(() => setLoading(false));
  }, [editingId]);

  // Ask before throwing away typed work
  useEffect(() => navigation.addListener('beforeRemove', (e) => {
    if (!dirty.current || saved.current) return;
    e.preventDefault();
    Alert.alert('Discard changes?', 'What you typed will be lost.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
    ]);
  }), [navigation]);

  const touch = <T,>(setter: (v: T) => void) => (v: T) => { dirty.current = true; setter(v); };

  const updateRow = (key: string, field: keyof Row, value: string) => {
    dirty.current = true;
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  };
  const addRow = () => { dirty.current = true; setRows((rs) => [...rs, emptyRow()]); };
  const removeRow = (key: string) => {
    dirty.current = true;
    setRows((rs) => (rs.length === 1 ? [emptyRow()] : rs.filter((r) => r.key !== key)));
  };
  const moveRow = (index: number, delta: number) => {
    dirty.current = true;
    setRows((rs) => {
      const next = [...rs];
      const [row] = next.splice(index, 1);
      next.splice(index + delta, 0, row);
      return next;
    });
  };

  const totalNum = parseAmount(total);
  const paidNum = parseAmount(paid) || 0;
  const numberErrors =
    rows.some((r) => isBadNumber(r.rate) || isBadNumber(r.amount)) || isBadNumber(total) || isBadNumber(paid);

  const save = async () => {
    setShowErrors(true);
    if (!customerName.trim()) {
      Alert.alert('Customer name needed', 'Type the customer name before saving.');
      return;
    }
    if (numberErrors) {
      Alert.alert('Check the amounts', 'Some amount fields have something that is not a number.');
      return;
    }
    if (rows.some((r) => !r.name.trim() && (r.qty || r.rate || r.amount))) {
      Alert.alert('Item description missing', 'A row has numbers but no description. Add a description or clear the row.');
      return;
    }

    const input: InvoiceInput = {
      brand_type: brand,
      date: date.toISOString(),
      customer_name: customerName.trim(),
      customer_phone: customerPhone.trim(),
      customer_address: customerAddress.trim(),
      event_name: eventName.trim(),
      rented_items: rows
        .filter((r) => r.name.trim())
        .map((r) => ({
          name: r.name.trim(),
          qty: r.qty.trim(),
          rate: parseAmount(r.rate),
          amount: parseAmount(r.amount),
        })),
      total_amount: totalNum,
      paid_amount: paidNum,
      notes: notes.trim(),
    };

    setSaving(true);
    try {
      const result = editingId
        ? await invoiceService.updateInvoice(editingId, input)
        : await invoiceService.createInvoice({ ...input, status: docType });
      saved.current = true;
      if (editingId) navigation.goBack();
      else navigation.replace('InvoiceDetail', { id: result._id });
    } catch (e) {
      Alert.alert('Could not save', errorMessage(e, 'Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <ActivityIndicator style={{ marginTop: spacing.xl }} size="large" color={colors.primary} />;
  }

  const showPaid = (existing?.status ?? docType) === 'final' || paidNum > 0;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.container} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Document type: chosen once, later changed only by "Convert" */}
        {!editingId && (
          <Section title="Document">
            <Segmented
              options={(['quotation', 'estimate', 'final'] as NewDocType[]).map((t) => ({
                value: t, label: DOC_LABEL[t], color: DOC_COLOR[t],
              }))}
              value={docType}
              onChange={touch(setDocType)}
            />
          </Section>
        )}

        <Section title="Company">
          <Segmented
            options={[{ value: 'Picbox', label: 'Picbox' }, { value: 'Echo', label: 'Echo' }]}
            value={brand}
            onChange={touch(setBrand)}
          />
          <View style={{ height: spacing.md }} />
          <DatePicker label="Date" value={date} onChange={touch(setDate)} />
        </Section>

        <Section title="Customer">
          <Field
            label="Customer name *"
            value={customerName}
            onChangeText={touch(setCustomerName)}
            error={showErrors && !customerName.trim() ? 'Required' : undefined}
            autoCapitalize="words"
          />
          <Field label="Phone" value={customerPhone} onChangeText={touch(setCustomerPhone)} keyboardType="phone-pad" />
          <Field label="Address" value={customerAddress} onChangeText={touch(setCustomerAddress)} multiline />
          <Field label="Event / venue" value={eventName} onChangeText={touch(setEventName)} />
        </Section>

        <Section title="Items" hint="Fill in only what you want on the PDF. Qty, rate and amount are optional.">
          {rows.map((row, index) => (
            <View key={row.key} style={styles.row}>
              <View style={styles.rowHeader}>
                <Text style={styles.rowNumber}>{index + 1}</Text>
                <View style={styles.rowActions}>
                  {index > 0 && (
                    <IconButton icon="arrow-up" onPress={() => moveRow(index, -1)} />
                  )}
                  {index < rows.length - 1 && (
                    <IconButton icon="arrow-down" onPress={() => moveRow(index, 1)} />
                  )}
                  <IconButton icon="trash-outline" color={colors.error} onPress={() => removeRow(row.key)} />
                </View>
              </View>
              <TextInput
                style={[styles.input, styles.multiline]}
                placeholder="Description (e.g. JBL VRX932 line array speakers)"
                placeholderTextColor={colors.textSecondary}
                value={row.name}
                onChangeText={(v) => updateRow(row.key, 'name', v)}
                multiline
              />
              <View style={styles.rowNumbers}>
                <SmallField label="Qty" value={row.qty} placeholder="—" onChangeText={(v) => updateRow(row.key, 'qty', v)} />
                <SmallField
                  label="Rate ₹" value={row.rate} placeholder="—" keyboardType="decimal-pad"
                  error={showErrors && isBadNumber(row.rate)}
                  onChangeText={(v) => updateRow(row.key, 'rate', v)}
                />
                <SmallField
                  label="Amount ₹" value={row.amount} placeholder="—" keyboardType="decimal-pad"
                  error={showErrors && isBadNumber(row.amount)}
                  onChangeText={(v) => updateRow(row.key, 'amount', v)}
                />
              </View>
            </View>
          ))}
          <TouchableOpacity style={styles.addRow} onPress={addRow}>
            <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
            <Text style={styles.addRowText}>Add item</Text>
          </TouchableOpacity>
        </Section>

        <Section title="Amount">
          <Text style={styles.label}>Total ₹</Text>
          <TextInput
            style={[styles.input, styles.totalInput, showErrors && isBadNumber(total) && styles.inputError]}
            value={total}
            onChangeText={touch(setTotal)}
            placeholder="Type the total"
            placeholderTextColor={colors.textSecondary}
            keyboardType="decimal-pad"
          />
          {showPaid && (
            <>
              <Field
                label="Paid ₹" value={paid} onChangeText={touch(setPaid)} keyboardType="decimal-pad"
                placeholder="0" error={showErrors && isBadNumber(paid) ? 'Not a number' : undefined}
              />
              {totalNum !== null && (
                <View style={styles.balance}>
                  <Text style={styles.balanceLabel}>Balance</Text>
                  <Text style={[styles.balanceValue, totalNum - paidNum > 0 ? { color: colors.error } : { color: colors.success }]}>
                    {formatMoney(totalNum - paidNum)}
                  </Text>
                </View>
              )}
            </>
          )}
        </Section>

        <Section title="Notes & terms" hint="Printed at the bottom of the PDF.">
          <TextInput
            style={[styles.input, styles.multiline, { minHeight: 90 }]}
            value={notes}
            onChangeText={touch(setNotes)}
            placeholder="e.g. 50% advance to confirm booking. Transport extra."
            placeholderTextColor={colors.textSecondary}
            multiline
          />
        </Section>

        <Button title={saving ? 'Saving…' : 'Save'} onPress={save} loading={saving} disabled={saving} style={styles.saveButton} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

// ---- Small building blocks -------------------------------------------------

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {!!hint && <Text style={styles.hint}>{hint}</Text>}
      {children}
    </View>
  );
}

function Segmented<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string; color?: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((o) => {
        const active = o.value === value;
        const tint = o.color || colors.primary;
        return (
          <TouchableOpacity
            key={o.value}
            style={[styles.segment, active && { backgroundColor: tint, borderColor: tint }]}
            onPress={() => onChange(o.value)}
          >
            <Text style={[styles.segmentText, active && { color: '#fff' }]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Field({ label, error, multiline, ...props }: React.ComponentProps<typeof TextInput> & { label: string; error?: string }) {
  return (
    <View style={{ marginBottom: spacing.md }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, multiline && styles.multiline, error && styles.inputError]}
        placeholderTextColor={colors.textSecondary}
        multiline={multiline}
        {...props}
      />
      {!!error && <Text style={styles.errorText}>{error}</Text>}
    </View>
  );
}

function SmallField({ label, error, ...props }: React.ComponentProps<typeof TextInput> & { label: string; error?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={styles.smallLabel}>{label}</Text>
      <TextInput
        style={[styles.input, styles.smallInput, error && styles.inputError]}
        placeholderTextColor={colors.textLight}
        {...props}
      />
    </View>
  );
}

function IconButton({ icon, onPress, color = colors.textSecondary }: {
  icon: keyof typeof Ionicons.glyphMap; onPress: () => void; color?: string;
}) {
  return (
    <TouchableOpacity onPress={onPress} hitSlop={8} style={styles.iconButton}>
      <Ionicons name={icon} size={18} color={color} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.md, paddingBottom: spacing.xxl, maxWidth: 820, width: '100%', alignSelf: 'center' },
  section: {
    backgroundColor: colors.background, borderRadius: 12, padding: spacing.md,
    marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  sectionTitle: { fontSize: 13, fontWeight: '700', color: colors.primary, textTransform: 'uppercase', letterSpacing: 1, marginBottom: spacing.sm },
  hint: { fontSize: 13, color: colors.textSecondary, marginTop: -4, marginBottom: spacing.sm },
  label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: 6 },
  smallLabel: { fontSize: 12, fontWeight: '600', color: colors.textSecondary, marginBottom: 4 },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: 8, backgroundColor: colors.background,
    paddingHorizontal: spacing.md, paddingVertical: 10, fontSize: 16, color: colors.text, minHeight: 46,
  },
  multiline: { minHeight: 60, textAlignVertical: 'top' },
  smallInput: { paddingHorizontal: 10, textAlign: 'right' },
  inputError: { borderColor: colors.error },
  errorText: { fontSize: 13, color: colors.error, marginTop: 4 },
  segmented: { flexDirection: 'row', gap: spacing.sm },
  segment: {
    flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: 8,
    borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background,
  },
  segmentText: { fontSize: 15, fontWeight: '600', color: colors.text },
  row: {
    borderWidth: 1, borderColor: colors.divider, backgroundColor: colors.surface,
    borderRadius: 10, padding: spacing.sm, marginBottom: spacing.sm,
  },
  rowHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  rowNumber: { fontSize: 13, fontWeight: '700', color: colors.textSecondary, marginLeft: 4 },
  rowActions: { flexDirection: 'row', gap: 4 },
  iconButton: { padding: 4 },
  rowNumbers: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  addRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 12, borderRadius: 8, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.primary,
  },
  addRowText: { fontSize: 15, fontWeight: '600', color: colors.primary },
  totalInput: { fontSize: 22, fontWeight: '700', minHeight: 56, marginBottom: spacing.md },
  balance: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: spacing.xs },
  balanceLabel: { fontSize: 15, color: colors.textSecondary, fontWeight: '600' },
  balanceValue: { fontSize: 18, fontWeight: '700' },
  saveButton: { marginTop: spacing.sm },
});
