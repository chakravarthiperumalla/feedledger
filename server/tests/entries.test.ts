import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { splitAmount } from '../src/services/ledger.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

async function aCustomer() {
  const res = await request(app).post('/api/customers')
    .send({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
  return res.body;
}

async function aProduct(currentStock = 0) {
  return prisma.feedProduct.create({
    data: { company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, currentStock },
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

  it('treats a blank invoiceNo as absent and auto-issues one for a SALE', async () => {
    const customer = await aCustomer();

    const res = await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000, invoiceNo: '',
    });

    expect(res.status).toBe(201);
    expect(res.body.entry.invoiceNo).toMatch(/^FL-\d{4}-0001$/);
  });

  it('derives weightKg from bags x bagWeightKg on the explicit-amount path too', async () => {
    const customer = await aCustomer();
    const product = await aProduct();

    const res = await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE',
      amount: 5000, productId: product.id, bags: 40,
    });

    expect(res.status).toBe(201);
    expect(res.body.entry.weightKg).toBe(1000);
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

    await request(app).post('/api/entries').send(body);

    const dup = await request(app).post('/api/entries').send(body);
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE');

    const confirmed = await request(app).post('/api/entries').send({ ...body, confirmDuplicate: true });
    expect(confirmed.status).toBe(201);
    expect(await prisma.ledgerEntry.count()).toBe(2);
  });

  it('does not flag a duplicate against a voided entry or its reversal', async () => {
    const customer = await aCustomer();
    const body = { customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 };

    const original = await request(app).post('/api/entries').send(body);
    expect(original.status).toBe(201);
    const voided = await request(app).post(`/api/entries/${original.body.entry.id}/void`).send({});
    expect(voided.status).toBe(200);

    // Re-entering the same corrected amount right after voiding the mistake -- exactly
    // the moment the shopkeeper is already fixing an error -- must not trip the
    // duplicate guard. The original is voided and its reversal cancels it; neither is a
    // live entry any more.
    const retyped = await request(app).post('/api/entries').send(body);
    expect(retyped.status).toBe(201);
    expect(await prisma.ledgerEntry.count()).toBe(3);
  });

  it('rolls back a customer already written earlier in the same transaction when a later step fails', async () => {
    // productId is checked after the customer is created inside the transaction, so this
    // exercises a genuine mid-transaction failure (a real Prisma error, not a pre-transaction
    // zod validation failure) and proves the whole transaction -- including the customer
    // insert that already happened -- is rolled back together. nextInvoiceNo never runs here
    // (the product check fails first), so no counter row should exist at all.
    const res = await request(app).post('/api/entries').send({
      newCustomer: { nameTe: 'పరీక్ష రెండు', nameEn: 'Rollback Test' },
      date: '2026-08-02', type: 'SALE', productId: 999999, bags: 1, rate: 100,
    });

    expect(res.status).toBe(404);
    expect(await prisma.customer.count()).toBe(0);
    expect(await prisma.ledgerEntry.count()).toBe(0);
    expect(await prisma.counter.count()).toBe(0);
  });

  /**
   * The pricing rule, stated as tests. The feed master is product information only:
   * it holds no sale price, nothing writes one to it, and each sale keeps the rate it
   * was actually agreed at. These replace an earlier test that asserted the opposite
   * (the product remembering the last rate charged).
   */
  it('never writes a sale rate back onto the feed master', async () => {
    const customer = await aCustomer();
    const product = await aProduct();
    await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE',
      productId: product.id, bags: 10, rate: 1500,
    });
    const after = await prisma.feedProduct.findUnique({ where: { id: product.id } });
    expect(after).not.toHaveProperty('lastRate');
    expect(Object.keys(after!)).not.toContain('rate');
  });

  it('keeps each transaction rate independent for the same customer and feed', async () => {
    const customer = await aCustomer();
    const product = await aProduct();

    const today = await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE',
      productId: product.id, bags: 10, rate: 2450,
    });
    const tomorrow = await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-03', type: 'SALE',
      productId: product.id, bags: 10, rate: 2520,
    });

    expect(today.body.entry.rate).toBe(245000);
    expect(tomorrow.body.entry.rate).toBe(252000);
    // The earlier row must still read 2450 after the later one was saved -- the
    // application never rewrites a rate it has already recorded.
    const first = await prisma.ledgerEntry.findUnique({ where: { id: today.body.entry.id } });
    expect(first!.rate).toBe(245000);
  });

  it('takes sold bags out of stock, and puts them back when the sale is voided', async () => {
    const customer = await aCustomer();
    const product = await aProduct(100);

    const sale = await request(app).post('/api/entries').send({
      customerId: customer.id, date: '2026-08-02', type: 'SALE',
      productId: product.id, bags: 40, rate: 1420,
    });
    expect((await prisma.feedProduct.findUnique({ where: { id: product.id } }))!.currentStock).toBe(60);

    await request(app).post(`/api/entries/${sale.body.entry.id}/void`);
    expect((await prisma.feedProduct.findUnique({ where: { id: product.id } }))!.currentStock).toBe(100);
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

  it('refuses to void a reversal row', async () => {
    const customer = await aCustomer();
    const sale = await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 });
    const voided = await request(app).post(`/api/entries/${sale.body.entry.id}/void`).send({});
    const reversalId = voided.body.reversal.id;

    const res = await request(app).post(`/api/entries/${reversalId}/void`).send({});
    expect(res.status).toBe(400);

    const after = await prisma.customer.findUnique({ where: { id: customer.id } });
    expect(after!.currentBalance).toBe(0);
  });

  it('satisfies splitAmount(type, amount) === {debit, credit} for a sale, a payment, and a reversal', async () => {
    const customer = await aCustomer();
    const sale = await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 });
    const payment = await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'PAYMENT', amount: 2000 });
    const voided = await request(app).post(`/api/entries/${sale.body.entry.id}/void`).send({});

    const rows = [sale.body.entry, payment.body.entry, voided.body.reversal];
    for (const row of rows) {
      expect(splitAmount(row.type, row.amount)).toEqual({ debit: row.debit, credit: row.credit });
    }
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

  it('excludes voided rows and their reversals from the day totals, but keeps them listed', async () => {
    const customer = await aCustomer();
    const sale = await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'SALE', amount: 5000 });
    await request(app).post('/api/entries')
      .send({ customerId: customer.id, date: '2026-08-02', type: 'PAYMENT', amount: 2000 });
    await request(app).post(`/api/entries/${sale.body.entry.id}/void`).send({});

    const res = await request(app).get('/api/entries?date=2026-08-02');
    expect(res.body.entries).toHaveLength(3);
    expect(res.body.totals).toEqual({ sales: 0, collections: 200000 });
  });

  it('rejects a date query parameter that is not a single YYYY-MM-DD string', async () => {
    const repeated = await request(app).get('/api/entries?date=2026-08-02&date=2026-08-03');
    expect(repeated.status).toBe(400);

    const malformed = await request(app).get('/api/entries?date=02-08-2026');
    expect(malformed.status).toBe(400);
  });
});
