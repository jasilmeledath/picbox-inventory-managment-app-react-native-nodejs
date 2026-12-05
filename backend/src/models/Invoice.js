const mongoose = require('mongoose');
const Counter = require('./Counter');

/**
 * A billing document: a quotation, an estimate, or a final invoice.
 *
 * Nothing on a line item is calculated. The owner types whatever he wants
 * (description, and optionally qty / rate / amount) and types the total
 * himself. The only derived value is pending_amount = total - paid.
 *
 * `status` is the document type. 'draft' only exists on legacy records.
 */
const DOC_TYPES = ['quotation', 'estimate', 'final'];
const LEGACY_TYPES = ['draft'];
const DOC_PREFIX = { quotation: 'QT', estimate: 'EST', final: 'INV' };

const itemSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Item description is required'],
    trim: true
  },
  // Free text so he can type "2", "2 nos", "3 days", or leave it empty
  qty: { type: String, trim: true, default: '' },
  rate: { type: Number, default: null, min: [0, 'Rate cannot be negative'] },
  amount: { type: Number, default: null, min: [0, 'Amount cannot be negative'] },
  // Legacy link to the removed inventory module; kept so old records load
  product_id: { type: mongoose.Schema.Types.ObjectId }
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
  // Internal unique sequence (shared across all document types, legacy)
  invoice_number: { type: Number, unique: true },
  // Human-facing number, per document type: QT-0001, EST-0001, INV-0001
  doc_number: { type: String, trim: true },
  // Number of the quotation/estimate this document was converted from
  reference_number: { type: String, trim: true },
  status: {
    type: String,
    enum: [...DOC_TYPES, ...LEGACY_TYPES],
    default: 'quotation'
  },
  brand_type: {
    type: String,
    enum: ['Picbox', 'Echo'],
    required: [true, 'Brand type is required']
  },
  customer_name: {
    type: String,
    required: [true, 'Customer name is required'],
    trim: true
  },
  customer_phone: { type: String, trim: true },
  customer_address: { type: String, trim: true },
  event_name: { type: String, trim: true },
  rented_items: [itemSchema],
  total_amount: {
    type: Number,
    default: null,
    min: [0, 'Total amount cannot be negative']
  },
  paid_amount: {
    type: Number,
    default: 0,
    min: [0, 'Paid amount cannot be negative']
  },
  pending_amount: { type: Number, default: 0 },
  notes: { type: String, trim: true },
  date: { type: Date, default: Date.now },

  // Legacy fields from the auto-calculating version; read-only now
  subtotal: Number,
  discount: Number,
  discount_percentage: Number
}, {
  timestamps: true
});

invoiceSchema.pre('save', async function (next) {
  try {
    const total = this.total_amount == null ? 0 : this.total_amount;
    this.pending_amount = total - (this.paid_amount || 0);

    if (this.isNew && !this.invoice_number) {
      this.invoice_number = await Counter.getNextSequence('invoice');
    }
    if (this.isNew && !this.doc_number && DOC_TYPES.includes(this.status)) {
      this.doc_number = await nextDocNumber(this.status);
    }
    next();
  } catch (error) {
    next(error);
  }
});

/**
 * Next human-facing number for a document type.
 * Final invoices continue after the highest number issued by the old system
 * (records without a doc_number), so no number a customer has seen is reused.
 */
async function nextDocNumber(type) {
  const counterId = `doc_${type}`;
  if (type === 'final') {
    const exists = await Counter.exists({ _id: counterId });
    if (!exists) {
      const last = await mongoose.model('Invoice')
        .findOne({ invoice_number: { $ne: null }, doc_number: { $exists: false } })
        .sort({ invoice_number: -1 })
        .select('invoice_number')
        .lean();
      await Counter.updateOne(
        { _id: counterId },
        { $max: { seq: last ? last.invoice_number : 0 } },
        { upsert: true }
      );
    }
  }
  const seq = await Counter.getNextSequence(counterId);
  return `${DOC_PREFIX[type]}-${String(seq).padStart(4, '0')}`;
}

invoiceSchema.statics.nextDocNumber = nextDocNumber;
invoiceSchema.statics.DOC_TYPES = DOC_TYPES;

invoiceSchema.index({ date: -1 });
invoiceSchema.index({ brand_type: 1 });
invoiceSchema.index({ status: 1 });
invoiceSchema.index({ customer_name: 'text' });

module.exports = mongoose.model('Invoice', invoiceSchema);
