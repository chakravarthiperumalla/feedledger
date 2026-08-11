import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { resetDb } from './helpers/db.js';

const app = createApp();

describe('products', () => {
  beforeEach(resetDb);

  it('creates a product with its bag weight, unit, code and stock levels', async () => {
    const res = await request(app).post('/api/products').send({
      company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25,
      unit: 'BAG', productCode: 'CP-GRW-3', currentStock: 120, minimumStock: 20,
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      bagWeightKg: 25, unit: 'BAG', productCode: 'CP-GRW-3',
      currentStock: 120, minimumStock: 20, active: true,
    });
  });

  /**
   * The feed master holds product information only. It has no price column, and a client
   * still sending the old `lastRate` must not be able to create one -- the field is
   * stripped, so the stored product carries no price of any kind for a sale to inherit.
   */
  it('stores no sale price, and ignores a lastRate a stale client still posts', async () => {
    const res = await request(app).post('/api/products').send({
      company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, lastRate: 1420,
    });
    expect(res.status).toBe(201);
    expect(res.body).not.toHaveProperty('lastRate');
    expect(Object.keys(res.body).filter((k) => /rate|price/i.test(k))).toEqual(['rateBasis']);
  });

  it('rejects a duplicate product code', async () => {
    await request(app).post('/api/products')
      .send({ company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25, productCode: 'X1' });
    const dup = await request(app).post('/api/products')
      .send({ company: 'CP', name: 'Starter', size: '2mm', bagWeightKg: 25, productCode: 'X1' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE_CODE');
  });

  // The code column is UNIQUE, and SQLite treats two ''s as equal but every NULL as
  // distinct -- so a blank code must be stored as NULL or the second product left
  // without a code would collide with the first.
  it('lets more than one product be saved with no product code', async () => {
    const a = await request(app).post('/api/products')
      .send({ company: 'CP', name: 'Grower', size: '3mm', bagWeightKg: 25 });
    const b = await request(app).post('/api/products')
      .send({ company: 'CP', name: 'Starter', size: '2mm', bagWeightKg: 25 });
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(b.body.productCode).toBeNull();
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

  it('stores every key the client actually sends in one PUT (echoing the full GET payload back)', async () => {
    // Settings.tsx loads the whole settings object from GET, edits one field, and PUTs
    // the whole thing back -- so shopName/language/theme/fontScale/backupDir must all
    // round-trip together, not just the ones a test happens to touch individually.
    const res = await request(app).put('/api/settings').send({
      shopName: 'Sri Feeds', language: 'en', theme: 'dark', fontScale: '1.2', backupDir: 'D:\\Backups',
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      shopName: 'Sri Feeds', language: 'en', theme: 'dark', fontScale: '1.2', backupDir: 'D:\\Backups',
    });
  });

  // A JSON body of `null` used to reach `Object.entries(req.body)` directly and throw
  // a raw TypeError -- a 500 with a stack trace, not an AppError. Any invalid body
  // (null, an array, a string) must now come back as a normal 400.
  it('rejects a null body with a 400 instead of a 500', async () => {
    const res = await request(app).put('/api/settings').send('null');
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('rejects an unknown setting key', async () => {
    const res = await request(app).put('/api/settings').send({ isAdmin: 'true' });
    expect(res.status).toBe(400);
  });

  it('rejects a language other than the two supported ones', async () => {
    const res = await request(app).put('/api/settings').send({ language: 'fr' });
    expect(res.status).toBe(400);
  });

  it('rejects a theme outside light/dark', async () => {
    const res = await request(app).put('/api/settings').send({ theme: 'purple' });
    expect(res.status).toBe(400);
  });

  it('rejects a fontScale outside the range the Settings slider itself allows', async () => {
    const tooBig = await request(app).put('/api/settings').send({ fontScale: '9' });
    expect(tooBig.status).toBe(400);
    const tooSmall = await request(app).put('/api/settings').send({ fontScale: '0.1' });
    expect(tooSmall.status).toBe(400);
    const notANumber = await request(app).put('/api/settings').send({ fontScale: 'huge' });
    expect(notANumber.status).toBe(400);
  });

  it('accepts a fontScale within the advertised 0.8-1.6 range', async () => {
    const res = await request(app).put('/api/settings').send({ fontScale: '1.4' });
    expect(res.status).toBe(200);
    expect(res.body.fontScale).toBe('1.4');
  });
});
