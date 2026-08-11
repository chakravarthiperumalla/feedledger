import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { splitPurchaseAmount, computeSupplierBalance } from '../src/services/ledger.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

async function aSupplier(openingBalance = 0) {
  const res = await request(app).post('/api/suppliers')
    .send({ name: 'Sri Feeds Mill', mobile: '9876500001', openingBalance });
  return res.body;
}

async function aProduct(currentStock = 0) {
  return prisma.feedProduct.create({
    data: { company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, currentStock },
  });
}

describe('splitPurchaseAmount', () => {
  // The mirror of the customer side: buying on credit is money the shop OWES, so it
  // lands in credit, while paying the supplier reduces that and lands in debit.
  it('books a purchase to credit and a payment to debit', () => {
    expect(splitPurchaseAmount('PURCHASE', 5000)).toEqual({ debit: 0, credit: 5000 });
    expect(splitPurchaseAmount('PAYMENT', 5000)).toEqual({ debit: 5000, credit: 0 });
  });

  it('flips the column on a negative amount, using its magnitude', () => {
    expect(splitPurchaseAmount('PURCHASE', -5000)).toEqual({ debit: 5000, credit: 0 });
    expect(splitPurchaseAmount('PAYMENT', -5000)).toEqual({ debit: 0, credit: 5000 });
  });

  it('counts credit up and debit down, opposite to the customer ledger', () => {
    const rows = [
      { id: 1, date: '2026-08-02', type: 'PURCHASE' as const, debit: 0, credit: 100000, voidedAt: null },
      { id: 2, date: '2026-08-03', type: 'PAYMENT' as const, debit: 40000, credit: 0, voidedAt: null },
    ];
    expect(computeSupplierBalance(0, rows)).toBe(60000);
  });
});

describe('POST /api/purchases', () => {
  beforeEach(resetDb);

  it('saves a purchase, computes the amount, and raises what the shop owes', async () => {
    const supplier = await aSupplier();
    const product = await aProduct();

    const res = await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE',
      invoiceNo: 'MILL-8891', productId: product.id, bags: 40, rate: 1300,
    });

    expect(res.status).toBe(201);
    expect(res.body.entry).toMatchObject({
      amount: 5200000, debit: 0, credit: 5200000, weightKg: 1000, invoiceNo: 'MILL-8891',
    });
    expect(res.body.supplier.currentBalance).toBe(5200000);
  });

  it('increases stock by the bags delivered', async () => {
    const supplier = await aSupplier();
    const product = await aProduct(10);

    await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE',
      productId: product.id, bags: 40, rate: 1300,
    });

    const after = await prisma.feedProduct.findUnique({ where: { id: product.id } });
    expect(after!.currentStock).toBe(50);
  });

  it('does not move stock when paying a supplier — no feed changes hands', async () => {
    const supplier = await aSupplier();
    const product = await aProduct(50);

    await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-02', type: 'PAYMENT',
      productId: product.id, amount: 10000, paymentMode: 'BANK',
    });

    const after = await prisma.feedProduct.findUnique({ where: { id: product.id } });
    expect(after!.currentStock).toBe(50);
  });

  it('lowers what the shop owes when a payment is recorded', async () => {
    const supplier = await aSupplier();
    await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE', amount: 100000,
    });
    const paid = await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-03', type: 'PAYMENT',
      amount: 40000, paymentMode: 'CASH',
    });
    // ₹1,00,000 bought on credit less ₹40,000 paid = ₹60,000 still owed, in paise.
    expect(paid.body.supplier.currentBalance).toBe(6000000);
  });

  it('keeps the purchase rate on the entry and never on the feed master', async () => {
    const supplier = await aSupplier();
    const product = await aProduct();
    const res = await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE',
      productId: product.id, bags: 10, rate: 1300,
    });
    expect(res.body.entry.rate).toBe(130000);
    const after = await prisma.feedProduct.findUnique({ where: { id: product.id } });
    expect(after).not.toHaveProperty('lastRate');
  });

  it('creates the supplier inline when a new name is typed', async () => {
    const res = await request(app).post('/api/purchases').send({
      newSupplier: { name: 'Godrej Depot' },
      date: '2026-08-02', type: 'PURCHASE', amount: 25000,
    });
    expect(res.status).toBe(201);
    expect(res.body.supplier.name).toBe('Godrej Depot');
    expect(await prisma.supplier.count()).toBe(1);
  });

  it('does not invent an invoice number — the mill’s own number is the one that matters', async () => {
    const supplier = await aSupplier();
    const res = await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE', amount: 25000,
    });
    expect(res.body.entry.invoiceNo).toBeNull();
    expect(await prisma.counter.count()).toBe(0);
  });

  it('rejects a purchase with no supplier', async () => {
    const res = await request(app).post('/api/purchases')
      .send({ date: '2026-08-02', type: 'PURCHASE', amount: 25000 });
    expect(res.status).toBe(400);
  });

  it('warns on a same-supplier same-amount same-day duplicate, and saves once confirmed', async () => {
    const supplier = await aSupplier();
    const body = { supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE', amount: 25000 };
    await request(app).post('/api/purchases').send(body);
    const dup = await request(app).post('/api/purchases').send(body);
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE');

    const confirmed = await request(app).post('/api/purchases')
      .send({ ...body, confirmDuplicate: true });
    expect(confirmed.status).toBe(201);
    expect(await prisma.purchaseEntry.count()).toBe(2);
  });

  it('rolls the whole transaction back when the product does not exist', async () => {
    const res = await request(app).post('/api/purchases').send({
      newSupplier: { name: 'Ghost Mill' },
      date: '2026-08-02', type: 'PURCHASE', productId: 999999, bags: 1, rate: 100,
    });
    expect(res.status).toBe(404);
    expect(await prisma.supplier.count()).toBe(0);
    expect(await prisma.purchaseEntry.count()).toBe(0);
  });
});

describe('POST /api/purchases/:id/void', () => {
  beforeEach(resetDb);

  it('cancels the entry, restores the balance and takes the bags back out of stock', async () => {
    const supplier = await aSupplier();
    const product = await aProduct(10);
    const purchase = await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE',
      productId: product.id, bags: 40, rate: 1300,
    });

    const res = await request(app).post(`/api/purchases/${purchase.body.entry.id}/void`);
    expect(res.status).toBe(200);
    expect(res.body.original.voidedAt).toBeTruthy();
    expect(res.body.reversal.reversalOfId).toBe(purchase.body.entry.id);

    const after = await prisma.feedProduct.findUnique({ where: { id: product.id } });
    expect(after!.currentStock).toBe(10);
    const supplierAfter = await prisma.supplier.findUnique({ where: { id: supplier.id } });
    expect(supplierAfter!.currentBalance).toBe(0);
  });

  it('refuses to void the same entry twice', async () => {
    const supplier = await aSupplier();
    const purchase = await request(app).post('/api/purchases')
      .send({ supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE', amount: 5000 });
    await request(app).post(`/api/purchases/${purchase.body.entry.id}/void`);
    const again = await request(app).post(`/api/purchases/${purchase.body.entry.id}/void`);
    expect(again.status).toBe(400);
  });
});

describe('GET /api/purchases', () => {
  beforeEach(resetDb);

  it('lists the day and totals purchases and payments separately', async () => {
    const supplier = await aSupplier();
    await request(app).post('/api/purchases')
      .send({ supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE', amount: 100000 });
    await request(app).post('/api/purchases')
      .send({ supplierId: supplier.id, date: '2026-08-02', type: 'PAYMENT', amount: 40000 });

    const res = await request(app).get('/api/purchases?date=2026-08-02');
    expect(res.body.entries).toHaveLength(2);
    expect(res.body.totals).toEqual({ purchases: 10000000, payments: 4000000 });
  });

  it('leaves a voided row and its reversal out of the totals but still shows them', async () => {
    const supplier = await aSupplier();
    const p = await request(app).post('/api/purchases')
      .send({ supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE', amount: 100000 });
    await request(app).post(`/api/purchases/${p.body.entry.id}/void`);

    const res = await request(app).get('/api/purchases?date=2026-08-02');
    expect(res.body.entries).toHaveLength(2);
    expect(res.body.totals).toEqual({ purchases: 0, payments: 0 });
  });
});

describe('supplier ledger and report', () => {
  beforeEach(resetDb);

  it('builds a statement with a running balance the shop owes', async () => {
    const supplier = await aSupplier(50000);
    await request(app).post('/api/purchases')
      .send({ supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE', amount: 100000 });
    await request(app).post('/api/purchases')
      .send({ supplierId: supplier.id, date: '2026-08-03', type: 'PAYMENT', amount: 40000 });

    const res = await request(app).get(`/api/suppliers/${supplier.id}/ledger`);
    expect(res.status).toBe(200);
    expect(res.body.openingBalance).toBe(5000000);
    expect(res.body.rows.map((r: { runningBalance: number }) => r.runningBalance))
      .toEqual([15000000, 11000000]);
    expect(res.body.closingBalance).toBe(11000000);
  });

  it('groups the purchase report by feed and totals it', async () => {
    const supplier = await aSupplier();
    const grower = await aProduct();
    const starter = await prisma.feedProduct.create({
      data: { company: 'CP', name: 'Starter', size: '2mm', bagWeightKg: 25 },
    });

    await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-02', type: 'PURCHASE',
      productId: grower.id, bags: 40, rate: 1300,
    });
    await request(app).post('/api/purchases').send({
      supplierId: supplier.id, date: '2026-08-03', type: 'PURCHASE',
      productId: starter.id, bags: 10, rate: 1400,
    });

    const res = await request(app).get('/api/reports/purchases?from=2026-08-01&to=2026-08-31');
    expect(res.status).toBe(200);
    expect(res.body.rows).toHaveLength(2);
    expect(res.body.rows[0]).toMatchObject({ label: 'CP Grower 3mm', bags: 40, amount: 5200000 });
    expect(res.body.totals).toMatchObject({ bags: 50, amount: 5200000 + 1400000 });
  });

  it('leaves supplier payments out of the purchase report', async () => {
    const supplier = await aSupplier();
    await request(app).post('/api/purchases')
      .send({ supplierId: supplier.id, date: '2026-08-02', type: 'PAYMENT', amount: 40000 });
    const res = await request(app).get('/api/reports/purchases?from=2026-08-01&to=2026-08-31');
    expect(res.body.rows).toHaveLength(0);
    expect(res.body.totals.amount).toBe(0);
  });
});
