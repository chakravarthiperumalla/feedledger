import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

async function aCustomer() {
  const res = await request(app).post('/api/customers')
    .send({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
  return res.body;
}

async function aProduct() {
  return prisma.feedProduct.create({
    data: { company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, lastRate: 142000 },
  });
}

describe('POST /api/entries', () => {
  beforeEach(resetDb);

  it('saves a sale, computes the amount, and raises the balance', async () => {
    const customer = await aCustomer();
    const product = await aProduct();

    const res = await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE',
      productId: product.id, bags: 40, rate: 1420,
    });

    expect(res.status).toBe(201);
    expect(res.body.entry).toMatchObject({
      amount: 5680000, debit: 5680000, credit: 0, weightKg: 1000,
    });
    expect(res.body.entry.invoiceNo).toMatch(/^FL-\d{4}-0001$/);
    expect(res.body.customer.currentBalance).toBe(5680000);
  });

  it('saves a payment and lowers the balance', async () => {
    const customer = await aCustomer();
    await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 10000,
    });
    const res = await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-03', type: 'PAYMENT',
      amount: 4000, paymentMode: 'UPI',
    });

    expect(res.body.entry).toMatchObject({ debit: 0, credit: 400000 });
    expect(res.body.customer.currentBalance).toBe(600000);
  });

  it('creates the customer when the name does not match one', async () => {
    const res = await request(app).post('/api/entries').send({
      newCustomer: { nameTe: 'కొత్త రైతు', nameEn: 'Kotha Raithu' },
      date: '2026-08-02', type: 'SALE', amount: 5000,
    });

    expect(res.status).toBe(201);
    expect(res.body.customer).toMatchObject({ nameEn: 'Kotha Raithu', pageNumber: 1, sectionTe: 'క' });
    expect(res.body.customer.currentBalance).toBe(500000);
    expect(await prisma.customer.count()).toBe(1);
  });

  it('writes nothing at all when the entry is invalid', async () => {
    const before = await prisma.counter.findUnique({ where: { key: 'invoice-2026' } });
    const res = await request(app).post('/api/entries').send({
      newCustomer: { nameTe: 'పరీక్ష', nameEn: 'Pariksha' },
      date: 'not-a-date', type: 'SALE', amount: 5000,
    });

    expect(res.status).toBe(400);
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.ledgerEntry.count()).toBe(0);
    expect(await prisma.counter.findUnique({ where: { key: 'invoice-2026' } })).toEqual(before);
  });

  it('warns on a same-day duplicate but still saves when confirmed', async () => {
    const customer = await aCustomer();
    const body = { customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 };

    const first = await request(app).post('/api/entries').send(body);
    expect(first.body.warning).toBeUndefined();

    const dup = await request(app).post('/api/entries').send(body);
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE');

    const confirmed = await request(app).post('/api/entries').send({ ...body, confirmDuplicate: true });
    expect(confirmed.status).toBe(201);
    expect(await prisma.ledgerEntry.count()).toBe(2);
  });

  it('rolls back a customer already written earlier in the same transaction when a later step fails', async () => {
    // productId is checked after the customer is created inside the transaction, so this
    // exercises a genuine mid-transaction failure (a real Prisma error, not a pre-transaction
    // zod validation failure) and proves the whole transaction -- including the customer
    // insert that already happened -- is rolled back together.
    const before = await prisma.counter.findUnique({ where: { key: 'invoice-2026' } });
    const res = await request(app).post('/api/entries').send({
      newCustomer: { nameTe: 'పరీక్ష రెండు', nameEn: 'Rollback Test' },
      date: '2026-08-02', type: 'SALE', productId: 999999, bags: 1, rate: 100,
    });

    expect(res.status).toBe(404);
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.ledgerEntry.count()).toBe(0);
    expect(await prisma.counter.findUnique({ where: { key: 'invoice-2026' } })).toEqual(before);
  });

  it('remembers the rate on the product for next time', async () => {
    const customer = await aCustomer();
    const product = await aProduct();
    await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE',
      productId: product.id, bags: 10, rate: 1500,
    });
    const after = await prisma.feedProduct.findUnique({ where: { id: product.id } });
    expect(after!.lastRate).toBe(150000);
  });
});

describe('POST /api/entries/:id/void', () => {
  beforeEach(resetDb);

  it('marks the original and appends a cancelling reversal', async () => {
    const customer = await aCustomer();
    const sale = await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 });

    const res = await request(app).post(`/api/entries/${sale.body.entry.id}/void`).send({});
    expect(res.status).toBe(200);
    expect(res.body.original.voidedAt).toBeTruthy();
    expect(res.body.reversal).toMatchObject({ credit: 500000, reversalOfId: sale.body.entry.id });

    const after = await prisma.customer.findUnique({ where: { id: customer.id } });
    expect(after!.currentBalance).toBe(0);
  });

  it('refuses to void the same entry twice', async () => {
    const customer = await aCustomer();
    const sale = await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 });
    await request(app).post(`/api/entries/${sale.body.entry.id}/void`).send({});
    const again = await request(app).post(`/api/entries/${sale.body.entry.id}/void`).send({});
    expect(again.status).toBe(400);
  });
});

describe('GET /api/entries', () => {
  beforeEach(resetDb);

  it("returns one day's sheet with day totals", async () => {
    const customer = await aCustomer();
    await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 });
    await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'PAYMENT', amount: 2000 });
    await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-03', type: 'SALE', amount: 900 });

    const res = await request(app).get('/api/entries?date=2026-08-02');
    expect(res.body.entries).toHaveLength(2);
    expect(res.body.totals).toEqual({ sales: 500000, collections: 200000 });
    expect(res.body.entries[0].customer.nameTe).toBe('కిరణ్');
  });
});
