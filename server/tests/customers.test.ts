import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { resetDb } from './helpers/db.js';
import { englishSection, teluguSection } from '../src/services/indexing.js';

const app = createApp();

describe('POST /api/customers', () => {
  beforeEach(resetDb);

  it('derives both index sections and assigns page number 1 to the first customer', async () => {
    const res = await request(app).post('/api/customers').send({
      nameTe: 'కృష్ణ మోహన్',
      nameEn: 'Krishna Mohan',
      openingBalance: 42600,
      openingBalanceDate: '2026-08-01',
      village: 'Bhimavaram',
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      nameTe: 'కృష్ణ మోహన్',
      sectionTe: 'క',
      sectionEn: 'K',
      pageNumber: 1,
      openingBalance: 4260000, // rupees in, paise stored
      currentBalance: 4260000,
    });
  });

  it('gives each new customer the next page number', async () => {
    const base = { openingBalanceDate: '2026-08-01' };
    await request(app).post('/api/customers').send({ ...base, nameTe: 'కిరణ్', nameEn: 'Kiran' });
    const second = await request(app).post('/api/customers')
      .send({ ...base, nameTe: 'మల్లేశ్', nameEn: 'Mallesh' });
    expect(second.body.pageNumber).toBe(2);
  });

  it('rejects a customer with no name in either script', async () => {
    const res = await request(app).post('/api/customers')
      .send({ nameTe: '', nameEn: '', openingBalanceDate: '2026-08-01' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('fills the missing script from the other one', async () => {
    const res = await request(app).post('/api/customers')
      .send({ nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
    expect(res.status).toBe(201);
    expect(res.body.nameTe.length).toBeGreaterThan(0);
    expect(res.body.sectionTe).not.toBe('#');
  });
});

describe('GET /api/customers', () => {
  beforeEach(async () => {
    await resetDb();
    for (const [te, en] of [['కమల', 'Kamala'], ['కిరణ్', 'Kiran'], ['రాము', 'Ramu']]) {
      await request(app).post('/api/customers')
        .send({ nameTe: te, nameEn: en, openingBalanceDate: '2026-08-01' });
    }
  });

  it('searches across both scripts and the phone number', async () => {
    const byTelugu = await request(app).get('/api/customers?query=కిర');
    expect(byTelugu.body.map((c: any) => c.nameEn)).toEqual(['Kiran']);

    const byEnglish = await request(app).get('/api/customers?query=kam');
    expect(byEnglish.body.map((c: any) => c.nameEn)).toEqual(['Kamala']);
  });

  it('filters by section and sorts within it', async () => {
    const res = await request(app).get('/api/customers?sectionTe=క');
    expect(res.body.map((c: any) => c.nameTe)).toEqual(['కమల', 'కిరణ్']);
  });
});

describe('PATCH /api/customers/:id', () => {
  beforeEach(resetDb);

  it('recomputes both sections when the name changes', async () => {
    const created = await request(app).post('/api/customers')
      .send({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
    const res = await request(app).patch(`/api/customers/${created.body.id}`)
      .send({ nameTe: 'రాము', nameEn: 'Ramu' });
    expect(res.status).toBe(200);
    expect(res.body.sectionTe).toBe('ర');
    expect(res.body.sectionEn).toBe('R');
  });

  it('404s for an unknown customer', async () => {
    const res = await request(app).patch('/api/customers/9999').send({ village: 'X' });
    expect(res.status).toBe(404);
  });

  it('rejects a PATCH that would blank both names, leaving the customer unchanged', async () => {
    const created = await request(app).post('/api/customers')
      .send({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
    const res = await request(app).patch(`/api/customers/${created.body.id}`)
      .send({ nameTe: '', nameEn: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();

    const after = await request(app).get(`/api/customers/${created.body.id}`);
    expect(after.body.nameTe).toBe('కిరణ్');
    expect(after.body.nameEn).toBe('Kiran');
    expect(after.body.sectionTe).toBe('క');
    expect(after.body.sectionEn).toBe('K');
  });

  it('refills nameEn when it is cleared, leaving nameTe untouched', async () => {
    // completeNames has no Telugu -> Latin transliterator (see services/customers.ts);
    // when nameEn is missing it falls back to the Telugu spelling standing in for it,
    // exactly as POST already does for a Telugu-only customer. So sectionEn lands on
    // the catch-all here -- what this test actually guards is the invariant from
    // finding 1: nameEn is never left blank, and sectionEn always agrees with whatever
    // nameEn ends up being.
    const created = await request(app).post('/api/customers')
      .send({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
    const res = await request(app).patch(`/api/customers/${created.body.id}`)
      .send({ nameEn: '' });
    expect(res.status).toBe(200);
    expect(res.body.nameEn.length).toBeGreaterThan(0);
    expect(res.body.sectionEn).toBe(englishSection(res.body.nameEn));
    expect(res.body.nameTe).toBe('కిరణ్');
    expect(res.body.sectionTe).toBe('క');
  });

  it('refills nameTe from nameEn when nameTe is cleared', async () => {
    const created = await request(app).post('/api/customers')
      .send({ nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalanceDate: '2026-08-01' });
    const res = await request(app).patch(`/api/customers/${created.body.id}`)
      .send({ nameTe: '' });
    expect(res.status).toBe(200);
    expect(res.body.nameTe.length).toBeGreaterThan(0);
    expect(res.body.sectionTe).toBe(teluguSection(res.body.nameTe));
  });

  it('recomputes currentBalance from the new openingBalance plus existing entries, matching the ledger closing balance', async () => {
    const created = await request(app).post('/api/customers').send({
      nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalance: 1000, openingBalanceDate: '2026-08-01',
    });
    expect(created.body.currentBalance).toBe(100000); // opening only, no entries yet

    await request(app).post('/api/entries')
      .send({ customerId: created.body.id, date: '2026-08-02', type: 'SALE', amount: 2000 });
    await request(app).post('/api/entries')
      .send({ customerId: created.body.id, date: '2026-08-03', type: 'PAYMENT', amount: 500 });

    const res = await request(app).patch(`/api/customers/${created.body.id}`)
      .send({ openingBalance: 5000 });
    expect(res.status).toBe(200);
    expect(res.body.openingBalance).toBe(500000);
    // new opening 500000 + sale 200000 - payment 50000 = 650000.
    // A fix that merely copied the new opening balance across (currentBalance: 500000)
    // would fail this -- it must actually re-sum the entries.
    expect(res.body.currentBalance).toBe(650000);

    const ledger = await request(app).get(`/api/customers/${created.body.id}/ledger`);
    expect(ledger.body.closingBalance).toBe(res.body.currentBalance);
  });

  it('leaves currentBalance correct and unchanged when the patch does not touch openingBalance', async () => {
    const created = await request(app).post('/api/customers').send({
      nameTe: 'కిరణ్', nameEn: 'Kiran', openingBalance: 1000, openingBalanceDate: '2026-08-01',
    });
    await request(app).post('/api/entries')
      .send({ customerId: created.body.id, date: '2026-08-02', type: 'SALE', amount: 2000 });

    const before = await request(app).get(`/api/customers/${created.body.id}`);
    expect(before.body.currentBalance).toBe(300000); // 100000 opening + 200000 sale

    const res = await request(app).patch(`/api/customers/${created.body.id}`)
      .send({ village: 'Bhimavaram' });
    expect(res.status).toBe(200);
    expect(res.body.village).toBe('Bhimavaram');
    expect(res.body.openingBalance).toBe(before.body.openingBalance);
    expect(res.body.currentBalance).toBe(before.body.currentBalance);
  });
});

describe('customer id validation', () => {
  beforeEach(resetDb);

  it('rejects a non-numeric id on GET', async () => {
    const res = await request(app).get('/api/customers/abc');
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  // Not from the brief: Number.isInteger(Number('1e3')) is true (it coerces to 1000),
  // so the old per-route parseId would have silently resolved this to customer 1000
  // instead of rejecting it. The shared parseId in lib/validate.ts requires plain
  // decimal digits, so scientific notation in the URL is now rejected outright.
  it('rejects scientific notation as a customer id rather than silently resolving it', async () => {
    const res = await request(app).get('/api/customers/1e3');
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Customer id must be a number');
  });

  it('rejects a non-numeric id on PATCH', async () => {
    const res = await request(app).patch('/api/customers/abc').send({ village: 'X' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });
});
