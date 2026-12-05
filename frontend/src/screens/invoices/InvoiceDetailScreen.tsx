import React, { useCallback, useLayoutEffect, useState } from 'react';
import {
  Platform,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  TextInput,
} from 'react-native';
import { Alert } from '../../utils/dialog';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing } from '../../theme';
import { invoiceService, Invoice, DOC_LABEL, displayNumber } from '../../api/invoice.service';
import { InvoiceStackScreenProps } from '../../navigation/types';
import { formatMoney, parseAmount } from '../../utils/money';
import { shareInvoicePdf, printInvoice } from '../../utils/invoicePdf';
import { DocBadge, formatDisplayDate, loadCompany, errorMessage } from './shared';

export default function InvoiceDetailScreen({ navigation, route }: InvoiceStackScreenProps<'InvoiceDetail'>) {
  const { id } = route.params;
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [paidText, setPaidText] = useState('');

  const load = useCallback(() => {
    invoiceService.getInvoice(id)
      .then(setInvoice)
      .catch((e) => {
        Alert.alert('Error', errorMessage(e, 'Could not load the document'));
        navigation.goBack();
      });
  }, [id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  useLayoutEffect(() => {
    navigation.setOptions({
      title: invoice ? displayNumber(invoice) : '',
      headerRight: () => invoice ? (
        <TouchableOpacity onPress={() => navigation.navigate('InvoiceEditor', { id })} hitSlop={10}>
          <Ionicons name="create-outline" size={24} color="#fff" />
        </TouchableOpacity>
      ) : null,
    });
  }, [navigation, invoice]);

  if (!invoice) {
    return <ActivityIndicator style={{ marginTop: spacing.xl }} size="large" color={colors.primary} />;
  }

  const docType = invoice.status === 'draft' ? 'estimate' : invoice.status;
  const label = DOC_LABEL[docType];
  const hasTotal = invoice.total_amount !== null && invoice.total_amount !== undefined;
  const legacy = invoice.subtotal !== undefined && invoice.subtotal !== null;

  const run = async (key: string, task: () => Promise<void>) => {
    setBusy(key);
    try {
      await task();
    } catch (e) {
      Alert.alert('Something went wrong', errorMessage(e, 'Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  /** Generate the PDF; warn first if the letterhead details are missing. */
  const withCompany = (key: string, action: typeof shareInvoicePdf) => run(key, async () => {
    const company = await loadCompany(invoice.brand_type);
    if (!company) {
      const proceed = await new Promise<boolean>((resolve) =>
        Alert.alert(
          `${invoice.brand_type} details not set up`,
          'The PDF will have no address, phone or bank details. Add them in Settings → Company Details.',
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Continue anyway', onPress: () => resolve(true) },
          ],
        ));
      if (!proceed) return;
    }
    await action(invoice, company);
  });

  const convert = (to: 'estimate' | 'final') => {
    const target = DOC_LABEL[to];
    Alert.alert(
      `Convert to ${target}?`,
      `${displayNumber(invoice)} becomes a new ${target.toLowerCase()} with its own number and today's date. The old number is kept as a reference.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Convert',
          onPress: () => run(`convert-${to}`, async () => setInvoice(await invoiceService.convertInvoice(id, to))),
        },
      ],
    );
  };

  const remove = () =>
    Alert.alert(`Delete ${label.toLowerCase()}?`, `${displayNumber(invoice)} for ${invoice.customer_name} will be deleted permanently.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => run('delete', async () => {
          await invoiceService.deleteInvoice(id);
          navigation.goBack();
        }),
      },
    ]);

  const openPayment = () => {
    setPaidText(invoice.paid_amount ? String(invoice.paid_amount) : '');
    setPaymentOpen(true);
  };
  const savePayment = (value: number) => run('payment', async () => {
    setPaymentOpen(false);
    setInvoice(await invoiceService.updateInvoice(id, { paid_amount: value }));
  });

  const legacyAmount = (qty: string, rate: number | null) => {
    const n = Number(qty);
    return legacy && rate !== null && Number.isFinite(n) ? n * rate : null;
  };

  return (
    <View style={{ flex: 1 }}>
      <ScrollView style={styles.container} contentContainerStyle={styles.content}>
        {/* Summary */}
        <View style={styles.card}>
          <View style={styles.headRow}>
            <DocBadge type={invoice.status} />
            <Text style={styles.muted}>{formatDisplayDate(invoice.date)}</Text>
          </View>
          <Text style={styles.customer}>{invoice.customer_name}</Text>
          {!!invoice.event_name && <Text style={styles.muted}>{invoice.event_name}</Text>}
          {!!invoice.customer_phone && <Text style={styles.muted}>{invoice.customer_phone}</Text>}
          <View style={styles.metaRow}>
            <Meta label="Company" value={invoice.brand_type} />
            {!!invoice.reference_number && <Meta label="From" value={invoice.reference_number} />}
          </View>
        </View>

        {/* Items */}
        {invoice.rented_items.length > 0 && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Items</Text>
            {invoice.rented_items.map((item, i) => {
              const amount = item.amount ?? legacyAmount(item.qty, item.rate);
              const details = [item.qty && `Qty ${item.qty}`, item.rate !== null && `@ ${formatMoney(item.rate)}`]
                .filter(Boolean).join('  ');
              return (
                <View key={i} style={[styles.item, i > 0 && styles.itemBorder]}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemName}>{item.name}</Text>
                    {!!details && <Text style={styles.muted}>{details}</Text>}
                  </View>
                  {amount !== null && <Text style={styles.itemAmount}>{formatMoney(amount)}</Text>}
                </View>
              );
            })}
          </View>
        )}

        {/* Amounts */}
        <View style={styles.card}>
          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total</Text>
            <Text style={styles.totalValue}>{hasTotal ? formatMoney(invoice.total_amount) : 'Not entered'}</Text>
          </View>
          {(docType === 'final' || invoice.paid_amount > 0) && hasTotal && (
            <>
              <View style={styles.amountRow}>
                <Text style={styles.muted}>Paid</Text>
                <Text style={styles.amountValue}>{formatMoney(invoice.paid_amount || 0)}</Text>
              </View>
              <View style={styles.amountRow}>
                <Text style={styles.muted}>Balance</Text>
                <Text style={[styles.amountValue, { color: invoice.pending_amount > 0 ? colors.error : colors.success }]}>
                  {formatMoney(invoice.pending_amount)}
                </Text>
              </View>
              <TouchableOpacity style={styles.linkButton} onPress={openPayment} disabled={!!busy}>
                <Ionicons name="cash-outline" size={18} color={colors.primary} />
                <Text style={styles.linkText}>Record payment</Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        {!!invoice.notes && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Notes & terms</Text>
            <Text style={styles.notes}>{invoice.notes}</Text>
          </View>
        )}

        {/* Convert */}
        {docType !== 'final' && (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>Next step</Text>
            {docType === 'quotation' && (
              <Action icon="swap-horizontal" label="Convert to Estimate" busy={busy === 'convert-estimate'} onPress={() => convert('estimate')} />
            )}
            <Action icon="checkmark-done" label="Convert to Invoice" busy={busy === 'convert-final'} onPress={() => convert('final')} />
          </View>
        )}

        <TouchableOpacity style={styles.deleteButton} onPress={remove} disabled={!!busy}>
          <Ionicons name="trash-outline" size={18} color={colors.error} />
          <Text style={styles.deleteText}>Delete {label.toLowerCase()}</Text>
        </TouchableOpacity>
      </ScrollView>

      {/* PDF actions stay at the bottom */}
      <View style={styles.bottomBar}>
        {Platform.OS !== 'web' && (
        <TouchableOpacity
          style={[styles.barButton, styles.barSecondary]}
          onPress={() => withCompany('print', printInvoice)}
          disabled={!!busy}
        >
          {busy === 'print' ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="eye-outline" size={20} color={colors.primary} />}
          <Text style={styles.barSecondaryText}>Preview / Print</Text>
        </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.barButton, styles.barPrimary]}
          onPress={() => withCompany('share', shareInvoicePdf)}
          disabled={!!busy}
        >
          {busy === 'share'
            ? <ActivityIndicator color="#fff" />
            : <Ionicons name={Platform.OS === 'web' ? 'download-outline' : 'share-social-outline'} size={20} color="#fff" />}
          <Text style={styles.barPrimaryText}>{Platform.OS === 'web' ? 'Print / Save as PDF' : 'Share PDF'}</Text>
        </TouchableOpacity>
      </View>

      {/* Record payment */}
      <Modal visible={paymentOpen} transparent animationType="fade" onRequestClose={() => setPaymentOpen(false)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modal}>
            <Text style={styles.modalTitle}>Amount paid so far</Text>
            <Text style={styles.muted}>Total {formatMoney(invoice.total_amount)}</Text>
            <TextInput
              style={styles.modalInput}
              value={paidText}
              onChangeText={setPaidText}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={colors.textLight}
              autoFocus
            />
            {hasTotal && (
              <TouchableOpacity onPress={() => setPaidText(String(invoice.total_amount))}>
                <Text style={styles.linkText}>Fully paid</Text>
              </TouchableOpacity>
            )}
            <View style={styles.modalButtons}>
              <TouchableOpacity style={styles.modalButton} onPress={() => setPaymentOpen(false)}>
                <Text style={styles.barSecondaryText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalButton, styles.barPrimary]}
                onPress={() => {
                  const value = paidText.trim() === '' ? 0 : parseAmount(paidText);
                  if (value === null) {
                    Alert.alert('Not a number', 'Type the amount paid, e.g. 5000');
                    return;
                  }
                  savePayment(value);
                }}
              >
                <Text style={styles.barPrimaryText}>Save</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ marginRight: spacing.lg }}>
      <Text style={styles.metaLabel}>{label}</Text>
      <Text style={styles.metaValue}>{value}</Text>
    </View>
  );
}

function Action({ icon, label, onPress, busy }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; busy?: boolean;
}) {
  return (
    <TouchableOpacity style={styles.action} onPress={onPress} disabled={busy}>
      {busy ? <ActivityIndicator color={colors.primary} /> : <Ionicons name={icon} size={20} color={colors.primary} />}
      <Text style={styles.actionText}>{label}</Text>
      <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.surface },
  content: { padding: spacing.md, paddingBottom: spacing.xl, maxWidth: 820, width: '100%', alignSelf: 'center' },
  card: {
    backgroundColor: colors.background, borderRadius: 12, padding: spacing.md,
    marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border,
  },
  cardTitle: { fontSize: 13, fontWeight: '700', color: colors.primary, textTransform: 'uppercase', letterSpacing: 1, marginBottom: spacing.sm },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  customer: { fontSize: 22, fontWeight: '700', color: colors.text, marginTop: spacing.sm },
  muted: { fontSize: 14, color: colors.textSecondary },
  metaRow: { flexDirection: 'row', marginTop: spacing.md },
  metaLabel: { fontSize: 11, color: colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.8 },
  metaValue: { fontSize: 15, fontWeight: '600', color: colors.text, marginTop: 2 },
  item: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 10, gap: spacing.md },
  itemBorder: { borderTopWidth: 1, borderTopColor: colors.divider },
  itemName: { fontSize: 15, color: colors.text, fontWeight: '500' },
  itemAmount: { fontSize: 15, fontWeight: '600', color: colors.text },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  totalLabel: { fontSize: 16, fontWeight: '700', color: colors.text },
  totalValue: { fontSize: 24, fontWeight: '800', color: colors.text },
  amountRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm },
  amountValue: { fontSize: 16, fontWeight: '600', color: colors.text },
  linkButton: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: spacing.md },
  linkText: { fontSize: 15, fontWeight: '600', color: colors.primary, marginTop: spacing.xs },
  notes: { fontSize: 15, color: colors.text, lineHeight: 22 },
  action: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 12 },
  actionText: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.text },
  deleteButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: spacing.md },
  deleteText: { fontSize: 15, fontWeight: '600', color: colors.error },
  bottomBar: {
    flexDirection: 'row', gap: spacing.sm, padding: spacing.md,
    backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: colors.border,
  },
  barButton: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 50, borderRadius: 10 },
  barPrimary: { backgroundColor: colors.accent },
  barSecondary: { borderWidth: 1, borderColor: colors.primary },
  barPrimaryText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  barSecondaryText: { color: colors.primary, fontSize: 16, fontWeight: '600' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: spacing.lg },
  modal: { backgroundColor: colors.background, borderRadius: 14, padding: spacing.lg, maxWidth: 420, width: '100%', alignSelf: 'center' },
  modalTitle: { fontSize: 18, fontWeight: '700', color: colors.text, marginBottom: 4 },
  modalInput: {
    borderWidth: 1, borderColor: colors.border, borderRadius: 8, fontSize: 22, fontWeight: '700',
    paddingHorizontal: spacing.md, height: 56, marginTop: spacing.md, color: colors.text,
  },
  modalButtons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  modalButton: { flex: 1, height: 48, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
});
