const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Invoice = require('../models/Invoice');
const Counter = require('../models/Counter');

process.env.JWT_SECRET = 'test-secret';

const app = express();
app.use(express.json());
app.use('/api/invoices', require('../routes/invoice.routes'));

let auth;
beforeEach(async () => {
  const user = await User.create({ email: 'owner@test.com', passwordHash: 'x'.repeat(60), name: 'Owner' });
  auth = { Authorization: `Bearer ${jwt.sign({ userId: user._id }, process.env.JWT_SECRET)}` };
});

const base = { brand_type: 'Picbox', customer_name: 'Rahul' };

describe('creating documents', () => {
  it('saves items exactly as typed and never calculates', async () => {
    const res = await request(app).post('/api/invoices').set(auth).send({
      ...base,
      status: 'final',
      rented_items: [
        { name: 'JBL VRX speaker', qty: '4 nos', rate: 1500, amount: 5000 },
        { name: 'Mixer', qty: '', rate: '', amount: '' },
        { name: 'Transport' }
      ],
      total_amount: 7000,
      paid_amount: 2000
    });

    expect(res.status).toBe(201);
    const doc = res.body.data;
    expect(doc.total_amount).toBe(7000);
    expect(doc.pending_amount).toBe(5000);
    expect(doc.rented_items).toEqual([
      { name: 'JBL VRX speaker', qty: '4 nos', rate: 1500, amount: 5000 },
      { name: 'Mixer', qty: '', rate: null, amount: null },
      { name: 'Transport', qty: '', rate: null, amount: null }
    ]);
  });

  it('allows a document with no amounts at all and drops blank rows', async () => {
    const res = await request(app).post('/api/invoices').set(auth).send({
      ...base,
      rented_items: [{ name: 'Sound system' }, { name: '   ', amount: 100 }]
    });
    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('quotation');
    expect(res.body.data.total_amount).toBeNull();
    expect(res.body.data.rented_items).toHaveLength(1);
  });

  it('requires customer name and brand', async () => {
    const res = await request(app).post('/api/invoices').set(auth).send({ brand_type: 'Picbox' });
    expect(res.status).toBe(400);
  });

  it('rejects negative amounts', async () => {
    const res = await request(app).post('/api/invoices').set(auth)
      .send({ ...base, total_amount: -5 });
    expect(res.status).toBe(400);
  });
});

describe('numbering', () => {
  it('numbers each document type separately', async () => {
    const q1 = await request(app).post('/api/invoices').set(auth).send({ ...base, status: 'quotation' });
    const q2 = await request(app).post('/api/invoices').set(auth).send({ ...base, status: 'quotation' });
    const e1 = await request(app).post('/api/invoices').set(auth).send({ ...base, status: 'estimate' });
    expect(q1.body.data.doc_number).toBe('QT-0001');
    expect(q2.body.data.doc_number).toBe('QT-0002');
    expect(e1.body.data.doc_number).toBe('EST-0001');
  });

  it('continues final invoice numbers after the highest legacy number', async () => {
    await Counter.create({ _id: 'invoice', seq: 41 });
    await Invoice.collection.insertOne({ invoice_number: 41, brand_type: 'Echo', customer_name: 'Old', status: 'final' });
    const res = await request(app).post('/api/invoices').set(auth).send({ ...base, status: 'final' });
    expect(res.body.data.doc_number).toBe('INV-0042');
  });
});

describe('converting', () => {
  it('turns a quotation into an invoice with a new number and a reference', async () => {
    const q = await request(app).post('/api/invoices').set(auth)
      .send({ ...base, status: 'quotation', total_amount: 10000 });
    const est = await request(app).post(`/api/invoices/${q.body.data._id}/convert`).set(auth).send({ to: 'estimate' });
    expect(est.body.data).toMatchObject({ status: 'estimate', doc_number: 'EST-0001', reference_number: 'QT-0001' });

    const inv = await request(app).post(`/api/invoices/${q.body.data._id}/convert`).set(auth).send({ to: 'final' });
    expect(inv.body.data).toMatchObject({ status: 'final', doc_number: 'INV-0001', reference_number: 'EST-0001', total_amount: 10000 });
  });

  it('refuses to convert backwards', async () => {
    const inv = await request(app).post('/api/invoices').set(auth).send({ ...base, status: 'final' });
    const res = await request(app).post(`/api/invoices/${inv.body.data._id}/convert`).set(auth).send({ to: 'estimate' });
    expect(res.status).toBe(400);
  });
});

describe('editing', () => {
  it('updates typed values and recomputes only pending', async () => {
    const created = await request(app).post('/api/invoices').set(auth)
      .send({ ...base, status: 'final', total_amount: 5000 });
    const res = await request(app).patch(`/api/invoices/${created.body.data._id}`).set(auth)
      .send({ paid_amount: 5000, status: 'quotation', doc_number: 'HACK' });
    expect(res.status).toBe(200);
    expect(res.body.data.pending_amount).toBe(0);
    expect(res.body.data.status).toBe('final');
    expect(res.body.data.doc_number).toBe('INV-0001');
  });

  it('still loads legacy records with numeric qty', async () => {
    const { insertedId } = await Invoice.collection.insertOne({
      invoice_number: 7, brand_type: 'Picbox', customer_name: 'Legacy', status: 'draft',
      rented_items: [{ name: 'Speaker', qty: 2, rate: 500 }], subtotal: 1000, total_amount: 1000
    });
    const res = await request(app).get(`/api/invoices/${insertedId}`).set(auth);
    expect(res.status).toBe(200);
    expect(res.body.data.rented_items[0].qty).toBe('2');
  });
});
