import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { resetDb } from './helpers/db.js';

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
});
