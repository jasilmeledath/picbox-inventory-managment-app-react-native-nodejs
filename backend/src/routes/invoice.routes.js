const express = require('express');
const router = express.Router();
const { body } = require('express-validator');
const invoiceController = require('../controllers/invoice.controller');
const { authenticate } = require('../middleware/auth');
const validate = require('../middleware/validate');

router.use(authenticate);

// Amounts are optional: an empty value means "not typed"
const optionalAmount = (field) =>
  body(field).optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage(`${field} must be a positive number`);

const documentRules = [
  body('brand_type').optional().isIn(['Picbox', 'Echo']).withMessage('Brand type must be Picbox or Echo'),
  body('customer_name').optional().trim().notEmpty().withMessage('Customer name is required'),
  body('rented_items').optional().isArray().withMessage('Items must be a list'),
  body('rented_items.*.rate').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('Rate must be a positive number'),
  body('rented_items.*.amount').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('Amount must be a positive number'),
  optionalAmount('total_amount'),
  optionalAmount('paid_amount'),
  body('date').optional().isISO8601().withMessage('Invalid date')
];

router.post(
  '/',
  [
    body('brand_type').exists().withMessage('Brand type is required'),
    body('customer_name').exists().withMessage('Customer name is required'),
    body('status').optional().isIn(['quotation', 'estimate', 'final', 'draft']),
    ...documentRules
  ],
  validate,
  invoiceController.createInvoice
);

router.get('/', invoiceController.getInvoices);
router.post('/:id/convert', invoiceController.convertInvoice);
router.get('/:id', invoiceController.getInvoice);
router.patch('/:id', documentRules, validate, invoiceController.updateInvoice);
router.delete('/:id', invoiceController.deleteInvoice);

module.exports = router;
