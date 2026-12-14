import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { app } from '../src/app.js';
import { Product } from '../src/models/Product.js';
import { SellerProfile } from '../src/models/SellerProfile.js';
import { User } from '../src/models/User.js';
import { accountEmailTransport } from '../src/services/accountEmail.js';

let mongo: MongoMemoryReplSet;
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
});
beforeEach(() => { vi.spyOn(accountEmailTransport, 'send').mockResolvedValue(); });
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
});
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });

const apiPost = (path: string) => request(app).post(path).set('Origin', 'http://localhost:3000');

describe('seller listing image lifecycle', () => {
  it('creates multi-image listings with compatible image fields and removes only images no longer referenced', async () => {
    const seller = await createApprovedSeller();
    const imageUrls = [createLocalImageUrl(seller.id), createLocalImageUrl(seller.id), createLocalImageUrl(seller.id)];
    const created = await apiPost('/api/v1/seller/products')
      .set('Cookie', seller.cookie)
      .send({ ...listingInput, images: imageUrls });

    expect(created.status).toBe(201);
    expect(created.body.product).toMatchObject({
      images: imageUrls,
      imageUrls,
      imageUrl: imageUrls[0],
    });

    const stillReferenced = await request(app)
      .delete('/api/v1/seller/products/images')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', seller.cookie)
      .send({ imageUrls: [imageUrls[0]] });
    expect(stillReferenced.status).toBe(200);
    expect(stillReferenced.body).toEqual({ deleted: 0, stillInUse: 1 });

    const updated = await request(app)
      .patch(`/api/v1/seller/products/${created.body.product._id}`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', seller.cookie)
      .send({ images: imageUrls.slice(1) });
    expect(updated.status).toBe(200);
    expect(updated.body.product).toMatchObject({
      images: imageUrls.slice(1),
      imageUrls: imageUrls.slice(1),
      imageUrl: imageUrls[1],
    });

    const cleanup = await request(app)
      .delete('/api/v1/seller/products/images')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', seller.cookie)
      .send({ imageUrls: [imageUrls[0]] });
    expect(cleanup.status).toBe(200);
    expect(cleanup.body).toEqual({ deleted: 1, stillInUse: 0 });
  });

  it('accepts a legacy single imageUrl and rejects more than five photos', async () => {
    const seller = await createApprovedSeller();
    const legacyImage = createLocalImageUrl(seller.id);
    const legacy = await apiPost('/api/v1/seller/products')
      .set('Cookie', seller.cookie)
      .send({ ...listingInput, imageUrl: legacyImage });
    const tooMany = await apiPost('/api/v1/seller/products')
      .set('Cookie', seller.cookie)
      .send({ ...listingInput, images: Array.from({ length: 6 }, () => createLocalImageUrl(seller.id)) });

    expect(legacy.status).toBe(201);
    expect(legacy.body.product).toMatchObject({ images: [legacyImage], imageUrls: [legacyImage], imageUrl: legacyImage });
    expect(tooMany.status).toBe(400);
    expect(await Product.countDocuments({ seller: seller.id })).toBe(1);
  });
});

const listingInput = {
  title: 'Multi photo cotton dress',
  description: 'A carefully worn dress shown from several angles.',
  category: 'womens',
  subcategory: 'dresses',
  size: 'M',
  condition: 'excellent',
  pricePaise: 125000,
  inventory: 1,
};

async function createApprovedSeller() {
  const registered = await apiPost('/api/v1/auth/register').send({
    name: 'Image Test Seller',
    email: `image-seller-${randomUUID()}@example.test`,
    password: 'secure-password-123',
  });
  const userId = registered.body.user.id as string;
  await User.updateOne({ _id: userId }, { $set: { role: 'seller' } });
  await SellerProfile.create({
    user: userId,
    displayName: 'Image Test Closet',
    legalName: 'Image Test Seller',
    address: { line1: '12 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
    agreementVersion: 'test-v1',
    agreementAcceptedAt: new Date(),
    status: 'approved',
  });
  return { id: userId, cookie: registered.headers['set-cookie'] as string };
}

function createLocalImageUrl(ownerId: string) {
  return `/api/v1/uploads/${ownerId}/${randomUUID()}.jpg`;
}
