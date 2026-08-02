import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { todayLocal } from '../src/routes/entries.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

async function customer(nameTe: string, nameEn: string, opening = 0) {
  const res = await request(app).post('/api/customers').send({
    nameTe, nameEn, openingBalance: opening, openingBalanceDate: '2026-08-01',
  });
  return res.body;
}

describe('GET /api/customers/:id/ledger', () => {
  beforeEach(resetDb);

  it('returns every row with the balance as it stood after it', async () => {
    const c = await customer('కిరణ్', 'Kiran', 1000);
    await request(app).post('/api/entries')
      .send({ customerId: c.id, date: '2026-08-02', type: 'SALE', amount: 5000 });
    await request(app).post('/api/entries')
      .send({ customerId: c.id, date: '2026-08-03', type: 'PAYMENT', amount: 2000 });

    const res = await request(app).get(`/api/customers/${c.id}/ledger`);
    expect(res.status).toBe(200);
    expect(res.body.customer.pageNumber).toBe(1);
    expect(res.body.openingBalance).toBe(100000);
    expect(res.body.rows.map((r: any) => r.runningBalance)).toEqual([600000, 400000]);
    expect(res.body.closingBalance).toBe(400000);
  });

  it('404s for an unknown customer', async () => {
    expect((await request(app).get('/api/customers/9999/ledger')).status).toBe(404);
  });
});

describe('GET /api/index', () => {
  beforeEach(resetDb);

  it('groups customers into Telugu sections in book order', async () => {
    await customer('కమల', 'Kamala');
    await customer('కిరణ్', 'Kiran');
    await customer('రాము', 'Ramu');

    const res = await request(app).get('/api/index?script=te');
    const filled = res.body.sections.filter((s: any) => s.customers.length > 0);
    expect(filled.map((s: any) => s.section)).toEqual(['క', 'ర']);
    expect(filled[0].customers.map((c: any) => c.nameTe)).toEqual(['కమల', 'కిరణ్']);
    expect(filled[0].customers[0]).toHaveProperty('pageNumber');
    expect(filled[0].customers[0]).toHaveProperty('currentBalance');
  });

  it('returns all 34 Telugu sections even when empty, for the ladder', async () => {
    const res = await request(app).get('/api/index?script=te');
    expect(res.body.sections).toHaveLength(34);
  });

  it('groups into A-Z sections for English', async () => {
    await customer('కమల', 'Kamala');
    const res = await request(app).get('/api/index?script=en');
    expect(res.body.sections).toHaveLength(27);
    expect(res.body.sections.find((s: any) => s.section === 'K').customers).toHaveLength(1);
  });
});

describe('GET /api/search', () => {
  beforeEach(resetDb);

  it('finds customers by village and entries by invoice number', async () => {
    const c = await customer('కిరణ్', 'Kiran');
    await request(app).patch(`/api/customers/${c.id}`).send({ village: 'Bhimavaram' });
    const sale = await request(app).post('/api/entries')
      .send({ customerId: c.id, date: '2026-08-02', type: 'SALE', amount: 5000 });

    const byVillage = await request(app).get('/api/search?q=Bhima');
    expect(byVillage.body.customers).toHaveLength(1);

    const byInvoice = await request(app).get(`/api/search?q=${sale.body.entry.invoiceNo}`);
    expect(byInvoice.body.entries).toHaveLength(1);
  });
});

describe('GET /api/dashboard', () => {
  beforeEach(resetDb);

  it("reports today's sales, collections and total outstanding", async () => {
    // Must match how the dashboard decides "today": the LOCAL calendar date, not the
    // UTC one. Using toISOString() here made this test fail between midnight and
    // 05:30 IST, when UTC is still on the previous day.
    const today = todayLocal();
    const a = await customer('కిరణ్', 'Kiran');
    const b = await customer('రాము', 'Ramu');
    await request(app).post('/api/entries')
      .send({ customerId: a.id, date: today, type: 'SALE', amount: 5000 });
    await request(app).post('/api/entries')
      .send({ customerId: a.id, date: today, type: 'PAYMENT', amount: 2000 });
    await request(app).post('/api/entries')
      .send({ customerId: b.id, date: today, type: 'SALE', amount: 1000 });

    const res = await request(app).get('/api/dashboard');
    expect(res.body.today).toEqual({ sales: 600000, collections: 200000 });
    expect(res.body.outstanding).toBe(400000);
    expect(res.body.customerCount).toBe(2);
    expect(res.body.topCustomers[0].nameEn).toBe('Kiran');
    expect(res.body.recent).toHaveLength(3);
    expect(res.body.monthly).toHaveLength(12);
  });
});
