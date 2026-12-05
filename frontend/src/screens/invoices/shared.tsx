import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { DocType, DOC_LABEL, Brand } from '../../api/invoice.service';
import { companyCredentialService, CompanyCredential } from '../../api/companyCredential.service';

export const DOC_COLOR: Record<DocType, string> = {
  quotation: '#8E44AD',
  estimate: '#2980B9',
  final: '#27AE60',
  draft: '#7F8C8D',
};

export function DocBadge({ type }: { type: DocType }) {
  return (
    <View style={[styles.badge, { backgroundColor: DOC_COLOR[type] + '1A' }]}>
      <Text style={[styles.badgeText, { color: DOC_COLOR[type] }]}>{DOC_LABEL[type]}</Text>
    </View>
  );
}

export const formatDisplayDate = (iso: string) => {
  const d = new Date(iso);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
};

/** Company letterhead details for a brand, or null if not set up yet. */
export async function loadCompany(brand: Brand): Promise<CompanyCredential | null> {
  try {
    return await companyCredentialService.getCompanyCredentialByName(brand);
  } catch {
    return null;
  }
}

/** Readable message from an API error (axios or the client's own shape). */
export function errorMessage(error: any, fallback: string): string {
  const data = error?.response?.data || error;
  if (data?.errors?.length) return data.errors.map((e: any) => e.message || e.msg).join('\n');
  return data?.message || error?.message || fallback;
}

const styles = StyleSheet.create({
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, alignSelf: 'flex-start' },
  badgeText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' },
});
