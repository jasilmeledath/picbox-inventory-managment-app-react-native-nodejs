const Invoice = require('../models/Invoice');
const logger = require('../config/logger');

// Fields the client may set directly. Document type and numbers are not here:
// they change only through `convertInvoice`, so numbering stays consistent.
const EDITABLE_FIELDS = [
  'brand_type', 'customer_name', 'customer_phone', 'customer_address',
  'event_name', 'rented_items', 'total_amount', 'paid_amount', 'notes', 'date'
];

const toNumberOrNull = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

// Keep only what he typed; drop rows with no description. Never calculates.
const cleanItems = (items = []) =>
  items
    .filter((item) => item && String(item.name || '').trim())
    .map((item) => ({
      name: String(item.name).trim(),
      qty: item.qty == null ? '' : String(item.qty).trim(),
      rate: toNumberOrNull(item.rate),
      amount: toNumberOrNull(item.amount)
    }));

const pickEditable = (body) => {
  const data = {};
  EDITABLE_FIELDS.forEach((field) => {
    if (body[field] !== undefined) data[field] = body[field];
  });
  if (data.rented_items !== undefined) data.rented_items = cleanItems(data.rented_items);
  if (data.total_amount !== undefined) data.total_amount = toNumberOrNull(data.total_amount);
  if (data.paid_amount !== undefined) data.paid_amount = toNumberOrNull(data.paid_amount) || 0;
  return data;
};

const sendError = (res, status, message, error) =>
  res.status(status).json({ success: false, message, ...(error && { error: error.message }) });

/**
 * @desc    Create a quotation, estimate or invoice
 * @route   POST /api/invoices
 */
exports.createInvoice = async (req, res) => {
  try {
    const status = Invoice.DOC_TYPES.includes(req.body.status) ? req.body.status : 'quotation';
    const invoice = new Invoice({ ...pickEditable(req.body), status });
    await invoice.save();
    logger.info(`Created ${status} ${invoice.doc_number} for ${invoice.customer_name}`);
    res.status(201).json({ success: true, message: 'Saved', data: invoice });
  } catch (error) {
    logger.error('Create invoice error:', error);
    sendError(res, error.name === 'ValidationError' ? 400 : 500, 'Error creating document', error);
  }
};

/**
 * @desc    List documents
 * @route   GET /api/invoices?status=&brand_type=&search=&page=&limit=
 */
exports.getInvoices = async (req, res) => {
  try {
    const { page = 1, limit = 50, brand_type, status, search } = req.query;
    const query = {};
    if (brand_type) query.brand_type = brand_type;
    if (status) query.status = status;
    if (search) {
      const rx = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
      query.$or = [{ customer_name: rx }, { event_name: rx }, { doc_number: rx }];
    }

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);

    const [invoices, count] = await Promise.all([
      Invoice.find(query).sort({ date: -1, createdAt: -1 })
        .limit(limitNum).skip((pageNum - 1) * limitNum).lean(),
      Invoice.countDocuments(query)
    ]);

    res.json({
      success: true,
      data: invoices,
      pagination: { total: count, page: pageNum, pages: Math.ceil(count / limitNum) }
    });
  } catch (error) {
    logger.error('Get invoices error:', error);
    sendError(res, 500, 'Error fetching documents', error);
  }
};

/**
 * @desc    Get one document
 * @route   GET /api/invoices/:id
 */
exports.getInvoice = async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return sendError(res, 404, 'Document not found');
    res.json({ success: true, data: invoice });
  } catch (error) {
    logger.error('Get invoice error:', error);
    sendError(res, 500, 'Error fetching document', error);
  }
};

/**
 * @desc    Edit a document (anything except its type and number)
 * @route   PATCH /api/invoices/:id
 */
exports.updateInvoice = async (req, res) => {
  try {
    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return sendError(res, 404, 'Document not found');

    Object.assign(invoice, pickEditable(req.body));
    if (req.body.rented_items !== undefined) {
      // Edited with the new form: legacy auto-calculated totals no longer apply
      invoice.subtotal = undefined;
      invoice.discount = undefined;
      invoice.discount_percentage = undefined;
    }
    await invoice.save();

    logger.info(`Updated ${invoice.doc_number || invoice.invoice_number}`);
    res.json({ success: true, message: 'Saved', data: invoice });
  } catch (error) {
    logger.error('Update invoice error:', error);
    sendError(res, error.name === 'ValidationError' ? 400 : 500, 'Error updating document', error);
  }
};

/**
 * @desc    Turn a quotation into an estimate, or either into a final invoice.
 *          The document gets a new number of its new type and remembers the
 *          old one as its reference. The date moves to today.
 * @route   POST /api/invoices/:id/convert  { to: 'estimate' | 'final' }
 */
exports.convertInvoice = async (req, res) => {
  try {
    const { to } = req.body;
    const order = { quotation: 0, draft: 1, estimate: 1, final: 2 };
    if (!['estimate', 'final'].includes(to)) {
      return sendError(res, 400, "Can only convert to 'estimate' or 'final'");
    }

    const invoice = await Invoice.findById(req.params.id);
    if (!invoice) return sendError(res, 404, 'Document not found');
    if (order[invoice.status] >= order[to]) {
      return sendError(res, 400, `This document is already ${invoice.status === 'final' ? 'an invoice' : `an ${invoice.status}`}`);
    }

    invoice.reference_number = invoice.doc_number || `#${invoice.invoice_number}`;
    invoice.status = to;
    invoice.doc_number = await Invoice.nextDocNumber(to);
    invoice.date = new Date();
    await invoice.save();

    logger.info(`Converted ${invoice.reference_number} -> ${invoice.doc_number}`);
    res.json({ success: true, message: 'Converted', data: invoice });
  } catch (error) {
    logger.error('Convert invoice error:', error);
    sendError(res, 500, 'Error converting document', error);
  }
};

/**
 * @desc    Delete a document
 * @route   DELETE /api/invoices/:id
 */
exports.deleteInvoice = async (req, res) => {
  try {
    const invoice = await Invoice.findByIdAndDelete(req.params.id);
    if (!invoice) return sendError(res, 404, 'Document not found');
    logger.info(`Deleted ${invoice.doc_number || invoice.invoice_number}`);
    res.json({ success: true, message: 'Deleted' });
  } catch (error) {
    logger.error('Delete invoice error:', error);
    sendError(res, 500, 'Error deleting document', error);
  }
};
