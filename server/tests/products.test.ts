import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

describe('products', () => {
  beforeEach(resetDb);

  it('creates a product with its bag weight in kg and rate in paise', async () => {
    const res = await request(app).post('/api/products').send({
      company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, lastRate: 1420,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ bagWeightKg: 25, lastRate: 142000, active: true });
  });

  it('rejects a duplicate company + name + size', async () => {
    const body = { company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25 };
    await request(app).post('/api/products').send(body);
    const dup = await request(app).post('/api/products').send(body);
    expect(dup.status).toBe(409);
  });

  it('lists active products only by default', async () => {
    const created = await request(app).post('/api/products')
      .send({ company: 'CP', name: 'Old', size: '2mm', bagWeightKg: 25 });
    await request(app).patch(`/api/products/${created.body.id}`).send({ active: false });
    expect((await request(app).get('/api/products')).body).toHaveLength(0);
    expect((await request(app).get('/api/products?all=true')).body).toHaveLength(1);
  });
});

describe('settings', () => {
  beforeEach(resetDb);

  it('returns defaults when nothing is stored', async () => {
    const res = await request(app).get('/api/settings');
    expect(res.body).toMatchObject({ language: 'te', theme: 'light' });
  });

  it('stores and reads back a change', async () => {
    await request(app).put('/api/settings').send({ language: 'en', shopName: 'Sri Feeds' });
    const res = await request(app).get('/api/settings');
    expect(res.body).toMatchObject({ language: 'en', shopName: 'Sri Feeds' });
  });
});
