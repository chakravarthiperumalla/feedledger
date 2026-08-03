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

  // rateBasis: PER_TON is stored in the schema but resolveAmount (services/entries.ts)
  // always prices bags x rate -- a PER_TON product would be priced ~25-40x wrong. Until
  // amount calculation actually honours the basis, the API must never let anything set
  // it to anything but PER_BAG. See the comment on productInput in routes/products.ts.
  it('ignores a client-supplied rateBasis on create and always stores PER_BAG', async () => {
    const res = await request(app).post('/api/products').send({
      company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, rateBasis: 'PER_TON',
    });
    expect(res.status).toBe(201);
    expect(res.body.rateBasis).toBe('PER_BAG');
  });

  it('ignores a client-supplied rateBasis on patch and leaves it at PER_BAG', async () => {
    const created = await request(app).post('/api/products')
      .send({ company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25 });
    const res = await request(app).patch(`/api/products/${created.body.id}`).send({ rateBasis: 'PER_TON' });
    expect(res.status).toBe(200);
    expect(res.body.rateBasis).toBe('PER_BAG');
  });

  it('rejects a non-numeric product id', async () => {
    const res = await request(app).patch('/api/products/1e3').send({ active: false });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Product id must be a number');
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
