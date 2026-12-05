import { getApiClient, ApiResponse } from './client';

export type Brand = 'Picbox' | 'Echo';
/** Document type. 'draft' only exists on records from the old app. */
export type DocType = 'quotation' | 'estimate' | 'final' | 'draft';

export interface InvoiceItem {
  name: string;
  qty: string;
  rate: number | null;
  amount: number | null;
}

export interface Invoice {
  _id: string;
  invoice_number: number;
  doc_number?: string;
  reference_number?: string;
  status: DocType;
  brand_type: Brand;
  customer_name: string;
  customer_phone?: string;
  customer_address?: string;
  event_name?: string;
  rented_items: InvoiceItem[];
  total_amount: number | null;
  paid_amount: number;
  pending_amount: number;
  notes?: string;
  date: string;
  // Present only on records created by the old auto-calculating app
  subtotal?: number;
  discount?: number;
  discount_percentage?: number;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceInput {
  status?: Exclude<DocType, 'draft'>;
  brand_type: Brand;
  customer_name: string;
  customer_phone?: string;
  customer_address?: string;
  event_name?: string;
  rented_items: InvoiceItem[];
  total_amount: number | null;
  paid_amount: number;
  notes?: string;
  date: string;
}

export const DOC_LABEL: Record<DocType, string> = {
  quotation: 'Quotation',
  estimate: 'Estimate',
  final: 'Invoice',
  draft: 'Draft',
};

/** The number shown to people. Old records have no doc_number. */
export const displayNumber = (inv: Pick<Invoice, 'doc_number' | 'invoice_number'>) =>
  inv.doc_number || `#${inv.invoice_number}`;

export const invoiceService = {
  async getInvoices(params?: {
    status?: DocType;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<Invoice[]> {
    const { data } = await getApiClient().get<ApiResponse<Invoice[]>>('/invoices', { params });
    return data.data;
  },

  async getInvoice(id: string): Promise<Invoice> {
    const { data } = await getApiClient().get<ApiResponse<Invoice>>(`/invoices/${id}`);
    return data.data;
  },

  async createInvoice(input: InvoiceInput): Promise<Invoice> {
    const { data } = await getApiClient().post<ApiResponse<Invoice>>('/invoices', input);
    return data.data;
  },

  async updateInvoice(id: string, input: Partial<InvoiceInput>): Promise<Invoice> {
    const { data } = await getApiClient().patch<ApiResponse<Invoice>>(`/invoices/${id}`, input);
    return data.data;
  },

  async convertInvoice(id: string, to: 'estimate' | 'final'): Promise<Invoice> {
    const { data } = await getApiClient().post<ApiResponse<Invoice>>(`/invoices/${id}/convert`, { to });
    return data.data;
  },

  async deleteInvoice(id: string): Promise<void> {
    await getApiClient().delete(`/invoices/${id}`);
  },
};
