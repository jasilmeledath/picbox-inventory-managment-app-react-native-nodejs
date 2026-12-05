import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import { Asset } from 'expo-asset';
import qrcode from 'qrcode-generator';
import { Invoice, InvoiceItem, DOC_LABEL, displayNumber } from '../api/invoice.service';
import { CompanyCredential } from '../api/companyCredential.service';
import { formatMoney, amountInWords } from './money';

/**
 * Builds the quotation / estimate / invoice PDF on the phone with expo-print.
 * Nothing is calculated here either: every figure is what the owner typed.
 * Columns he never filled in (e.g. Rate) are left out of the table.
 */

// Trimmed, PDF-sized copies of the originals in assets/logos
const BUNDLED_LOGOS = {
  Picbox: require('../../assets/pdf/picbox-logo.png'),
  Echo: require('../../assets/pdf/echo-logo.png'),
};
const SIGNATURE = require('../../assets/pdf/signature.png');

// Ink = headings and table header; accent = thin rules. Matched to each logo.
const BRAND_THEME = {
  Picbox: { ink: '#2A1B5C', accent: '#6426EB', logoHeight: 58 }, // wide logo
  Echo: { ink: '#1F2933', accent: '#F5C90A', logoHeight: 96 }, // tall logo
};

const escape = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const multiline = (value?: string) => escape(value).replace(/\n/g, '<br/>');

const formatDate = (iso: string) => {
  const d = new Date(iso);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${String(d.getDate()).padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`;
};

const isLegacy = (inv: Invoice) => inv.subtotal !== undefined && inv.subtotal !== null;

/** Old records stored qty and rate only; their amount was qty x rate. */
function itemAmount(item: InvoiceItem, legacy: boolean): number | null {
  if (item.amount !== null && item.amount !== undefined) return item.amount;
  if (legacy && item.rate !== null && item.rate !== undefined) {
    const qty = Number(item.qty);
    if (Number.isFinite(qty)) return qty * item.rate;
  }
  return null;
}

/** A bundled PNG as a data URI, so the print view needs no extra request. */
async function assetDataUri(module: number): Promise<string | null> {
  try {
    const asset = Asset.fromModule(module);
    if (Platform.OS === 'web') {
      // Inline it so the print frame needs no extra request
      const blob = await (await fetch(asset.uri)).blob();
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    }
    await asset.downloadAsync();
    if (!asset.localUri) return null;
    const base64 = await FileSystem.readAsStringAsync(asset.localUri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return `data:image/png;base64,${base64}`;
  } catch {
    return null;
  }
}

function upiQrSvg(upiId: string, payee: string, amount: number | null) {
  const params = [`pa=${encodeURIComponent(upiId)}`, `pn=${encodeURIComponent(payee)}`, 'cu=INR'];
  if (amount && amount > 0) params.push(`am=${amount.toFixed(2)}`);
  const qr = qrcode(0, 'M');
  qr.addData(`upi://pay?${params.join('&')}`);
  qr.make();
  return qr.createSvgTag({ cellSize: 3, margin: 0 });
}

export async function buildInvoiceHtml(inv: Invoice, company: CompanyCredential | null): Promise<string> {
  const legacy = isLegacy(inv);
  const docType = inv.status === 'draft' ? 'estimate' : inv.status;
  const title = DOC_LABEL[docType].toUpperCase();
  const [logo, signature] = await Promise.all([
    assetDataUri(BUNDLED_LOGOS[inv.brand_type] ?? BUNDLED_LOGOS.Picbox),
    assetDataUri(SIGNATURE),
  ]);
  const companyName = company?.display_name || inv.brand_type;
  const theme = BRAND_THEME[inv.brand_type] || BRAND_THEME.Picbox;

  // ---- Items: drop columns nobody filled in
  const items = inv.rented_items.map((item) => ({ ...item, amountShown: itemAmount(item, legacy) }));
  const showQty = items.some((i) => i.qty);
  const showRate = items.some((i) => i.rate !== null && i.rate !== undefined);
  const showAmount = items.some((i) => i.amountShown !== null);

  const rows = items.map((item, index) => `
    <tr>
      <td class="c-num">${index + 1}</td>
      <td class="c-desc">${multiline(item.name)}</td>
      ${showQty ? `<td class="c-qty">${escape(item.qty)}</td>` : ''}
      ${showRate ? `<td class="c-money">${formatMoney(item.rate)}</td>` : ''}
      ${showAmount ? `<td class="c-money">${formatMoney(item.amountShown)}</td>` : ''}
    </tr>`).join('');

  // ---- Totals: only what he typed
  const hasTotal = inv.total_amount !== null && inv.total_amount !== undefined;
  const paid = inv.paid_amount || 0;
  const balance = hasTotal ? (inv.total_amount as number) - paid : null;
  const legacyDiscount = legacy && inv.discount ? inv.discount : 0;

  const totals = hasTotal ? `
    <table class="totals">
      ${legacyDiscount ? `
        <tr><td>Subtotal</td><td>${formatMoney(inv.subtotal)}</td></tr>
        <tr><td>Discount${inv.discount_percentage ? ` (${inv.discount_percentage}%)` : ''}</td><td>- ${formatMoney(legacyDiscount)}</td></tr>` : ''}
      <tr class="grand"><td>Total</td><td>${formatMoney(inv.total_amount)}</td></tr>
      ${paid > 0 ? `
        <tr><td>Paid</td><td>${formatMoney(paid)}</td></tr>
        <tr class="due"><td>Balance Due</td><td>${formatMoney(balance)}</td></tr>` : ''}
    </table>` : '';

  const words = hasTotal ? `
    <div class="words"><span class="label">Amount in words</span>${amountInWords(inv.total_amount as number)}</div>` : '';

  // ---- Company block
  const addr = company?.address;
  const addressLines = addr
    ? [addr.line1, addr.line2, [addr.city, addr.state].filter(Boolean).join(', ') + (addr.pincode ? ` - ${addr.pincode}` : '')]
        .filter(Boolean).map(escape).join('<br/>')
    : '';
  const contactLine = company
    ? [company.contact?.primary_phone, company.contact?.alternate_phone, company.contact?.email]
        .filter(Boolean).map(escape).join(' &nbsp;·&nbsp; ')
    : '';
  const gstin = company?.tax_details?.gstin;

  // ---- Payment details: on estimates and invoices, not quotations
  const bank = company?.bank_details;
  const upi = company?.upi_details;
  const hasBank = !!(bank?.account_number);
  const hasUpi = !!(upi?.upi_id);
  const showPayment = docType !== 'quotation' && (hasBank || hasUpi);
  const qr = docType === 'final' && hasUpi
    ? upiQrSvg(upi!.upi_id!, upi!.payee_name || companyName, balance && balance > 0 ? balance : null)
    : '';

  const payment = showPayment ? `
    <div class="block payment">
      <div class="block-title">Payment Details</div>
      <div class="payment-row">
        <table class="kv">
          ${hasBank ? `
            ${bank!.account_name ? `<tr><td>Account Name</td><td>${escape(bank!.account_name)}</td></tr>` : ''}
            <tr><td>Account No.</td><td>${escape(bank!.account_number)}</td></tr>
            ${bank!.ifsc_code ? `<tr><td>IFSC</td><td>${escape(bank!.ifsc_code)}</td></tr>` : ''}
            ${bank!.bank_name ? `<tr><td>Bank</td><td>${escape(bank!.bank_name)}${bank!.branch ? `, ${escape(bank!.branch)}` : ''}</td></tr>` : ''}` : ''}
          ${hasUpi ? `<tr><td>UPI</td><td>${escape(upi!.upi_id)}</td></tr>` : ''}
          ${upi?.google_pay_number ? `<tr><td>GPay</td><td>${escape(upi.google_pay_number)}</td></tr>` : ''}
        </table>
        ${qr ? `<div class="qr">${qr}<div>Scan to pay</div></div>` : ''}
      </div>
    </div>` : '';

  const notes = inv.notes ? `
    <div class="block">
      <div class="block-title">Notes &amp; Terms</div>
      <div class="notes">${multiline(inv.notes)}</div>
    </div>` : '';

  const billTo = [
    `<div class="party-name">${escape(inv.customer_name)}</div>`,
    inv.customer_address ? `<div>${multiline(inv.customer_address)}</div>` : '',
    inv.customer_phone ? `<div>${escape(inv.customer_phone)}</div>` : '',
  ].join('');

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/>
<style>
  :root { --ink: ${theme.ink}; --accent: ${theme.accent}; }
  @page { size: A4; margin: 14mm 14mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #1f2933; font-size: 11px; line-height: 1.45; }
  .accent { height: 5px; background: var(--ink); border-bottom: 2px solid var(--accent); margin-bottom: 18px; }
  .header { display: flex; justify-content: space-between; align-items: flex-start; }
  .brand { max-width: 60%; }
  .brand img { max-height: ${theme.logoHeight}px; max-width: 240px; margin-bottom: 8px; display: block; }
  .company-name { font-size: 17px; font-weight: 700; color: var(--ink); margin-bottom: 4px; }
  .muted { color: #616e7c; }
  .doc { text-align: right; }
  .doc-title { font-size: 26px; font-weight: 300; letter-spacing: 5px; color: var(--ink); margin-bottom: 10px; }
  .meta { margin-left: auto; border-collapse: collapse; }
  .meta td { padding: 2px 0 2px 14px; }
  .meta td:first-child { color: #616e7c; text-transform: uppercase; font-size: 9px; letter-spacing: 1px; }
  .meta td:last-child { font-weight: 600; text-align: right; }
  .parties { display: flex; gap: 24px; margin: 22px 0 18px; padding: 12px 0; border-top: 1px solid #e4e7eb; border-bottom: 1px solid #e4e7eb; }
  .parties > div { flex: 1; }
  .label { display: block; font-size: 9px; text-transform: uppercase; letter-spacing: 1.2px; color: #9aa5b1; margin-bottom: 4px; }
  .party-name { font-size: 13px; font-weight: 700; }
  table.items { width: 100%; border-collapse: collapse; }
  .items th { background: var(--ink); color: #fff; font-size: 9px; text-transform: uppercase; letter-spacing: 1px; font-weight: 600; padding: 8px 10px; text-align: left; }
  .items td { padding: 9px 10px; border-bottom: 1px solid #e4e7eb; vertical-align: top; }
  .items tr:nth-child(even) td { background: #f8f9fa; }
  .items tr { page-break-inside: avoid; }
  .c-num { width: 28px; color: #9aa5b1; }
  .c-qty { width: 80px; text-align: center !important; }
  .c-money { width: 110px; text-align: right !important; white-space: nowrap; }
  .summary { display: flex; justify-content: space-between; align-items: flex-start; gap: 24px; margin-top: 14px; page-break-inside: avoid; }
  .words { flex: 1; font-style: italic; color: #3e4c59; padding-top: 6px; }
  .words .label { font-style: normal; }
  table.totals { width: 250px; border-collapse: collapse; }
  .totals td { padding: 6px 10px; }
  .totals td:last-child { text-align: right; white-space: nowrap; }
  .totals .grand td { background: var(--ink); color: #fff; font-size: 14px; font-weight: 700; }
  .totals .due td { font-weight: 700; color: #c0392b; border-top: 1px solid #e4e7eb; }
  .block { margin-top: 22px; page-break-inside: avoid; }
  .block-title { font-size: 9px; text-transform: uppercase; letter-spacing: 1.2px; color: var(--ink); font-weight: 700; padding-bottom: 5px; margin-bottom: 8px; border-bottom: 2px solid var(--accent); display: inline-block; }
  .payment-row { display: flex; justify-content: space-between; align-items: flex-start; }
  .kv td { padding: 2px 16px 2px 0; }
  .kv td:first-child { color: #616e7c; }
  .kv td:last-child { font-weight: 600; }
  .qr { text-align: center; font-size: 9px; color: #616e7c; }
  .qr svg { width: 96px; height: 96px; display: block; margin-bottom: 4px; }
  .notes { color: #3e4c59; }
  .closing { display: flex; justify-content: space-between; align-items: flex-end; gap: 32px; margin-top: 22px; page-break-inside: avoid; }
  .closing .block { margin-top: 0; flex: 1; }
  .sign { text-align: center; min-width: 200px; margin-left: auto; }
  .sign img { display: block; height: 60px; margin: 4px auto 0; }
  .sign .line { border-top: 1px solid #9aa5b1; margin-top: 36px; padding-top: 5px; color: #616e7c; font-size: 10px; }
  .sign img + .line { margin-top: 0; }
  .footer { margin-top: 22px; text-align: center; color: #9aa5b1; font-size: 9px; }
  .footer strong { color: var(--ink); font-size: 11px; display: block; margin-bottom: 2px; }
</style></head>
<body>
  <div class="accent"></div>
  <div class="header">
    <div class="brand">
      ${logo ? `<img src="${logo}"/>` : ''}
      <div class="company-name">${escape(companyName)}</div>
      ${addressLines ? `<div class="muted">${addressLines}</div>` : ''}
      ${contactLine ? `<div class="muted">${contactLine}</div>` : ''}
      ${gstin ? `<div class="muted">GSTIN: <strong>${escape(gstin)}</strong></div>` : ''}
    </div>
    <div class="doc">
      <div class="doc-title">${title}</div>
      <table class="meta">
        <tr><td>No.</td><td>${escape(displayNumber(inv))}</td></tr>
        <tr><td>Date</td><td>${formatDate(inv.date)}</td></tr>
        ${inv.reference_number ? `<tr><td>Ref.</td><td>${escape(inv.reference_number)}</td></tr>` : ''}
      </table>
    </div>
  </div>

  <div class="parties">
    <div><span class="label">${docType === 'final' ? 'Bill To' : 'Prepared For'}</span>${billTo}</div>
    ${inv.event_name ? `<div><span class="label">Event</span><div class="party-name">${escape(inv.event_name)}</div></div>` : ''}
  </div>

  ${items.length ? `
  <table class="items">
    <thead><tr>
      <th class="c-num">#</th>
      <th>Description</th>
      ${showQty ? '<th class="c-qty">Qty</th>' : ''}
      ${showRate ? '<th class="c-money">Rate</th>' : ''}
      ${showAmount ? '<th class="c-money">Amount</th>' : ''}
    </tr></thead>
    <tbody>${rows}</tbody>
  </table>` : ''}

  ${totals || words ? `<div class="summary">${words || '<div></div>'}${totals}</div>` : ''}

  ${payment}

  <div class="closing">
    ${notes}
    <div class="sign">
      <div>For <strong>${escape(companyName)}</strong></div>
      ${signature ? `<img src="${signature}" alt="Signature"/>` : ''}
      <div class="line">Authorised Signatory</div>
    </div>
  </div>

  <div class="footer">
    <strong>Thank you for your business</strong>
    This is a computer-generated ${DOC_LABEL[docType].toLowerCase()}.
  </div>
</body></html>`;
}

const fileName = (inv: Invoice) => {
  const docType = inv.status === 'draft' ? 'estimate' : inv.status;
  const safe = (s: string) => s.replace(/[^a-zA-Z0-9-]+/g, '_').replace(/^_|_$/g, '');
  return `${DOC_LABEL[docType]}_${safe(displayNumber(inv))}_${safe(inv.customer_name)}.pdf`;
};

/**
 * Browser: print the document from a hidden frame. The browser's print
 * dialog offers "Save as PDF". The frame avoids popup blockers.
 */
function printHtmlInBrowser(html: string, title: string) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  document.body.appendChild(frame);
  const doc = frame.contentWindow!.document;
  doc.open();
  // The <title> becomes the suggested file name when saving as PDF
  doc.write(html.replace('<head>', `<head><title>${escape(title)}</title>`));
  doc.close();
  const print = () => {
    frame.contentWindow!.focus();
    frame.contentWindow!.print();
    setTimeout(() => frame.remove(), 60000);
  };
  // Wait for the logo image before printing
  const images = Array.from(doc.images);
  Promise.all(images.map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))))
    .then(() => setTimeout(print, 100));
}

/** Create the PDF and open the share sheet (WhatsApp, email, Drive...). */
export async function shareInvoicePdf(inv: Invoice, company: CompanyCredential | null) {
  const html = await buildInvoiceHtml(inv, company);
  if (Platform.OS === 'web') {
    printHtmlInBrowser(html, fileName(inv).replace(/\.pdf$/, ''));
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  const target = `${FileSystem.cacheDirectory}${fileName(inv)}`;
  await FileSystem.deleteAsync(target, { idempotent: true });
  await FileSystem.moveAsync({ from: uri, to: target });

  if (!(await Sharing.isAvailableAsync())) {
    throw new Error('Sharing is not available on this device');
  }
  await Sharing.shareAsync(target, {
    mimeType: 'application/pdf',
    UTI: 'com.adobe.pdf',
    dialogTitle: fileName(inv),
  });
}

/** Open the system print dialog, which doubles as a full-page preview. */
export async function printInvoice(inv: Invoice, company: CompanyCredential | null) {
  const html = await buildInvoiceHtml(inv, company);
  if (Platform.OS === 'web') {
    printHtmlInBrowser(html, fileName(inv).replace(/\.pdf$/, ''));
    return;
  }
  await Print.printAsync({ html });
}
