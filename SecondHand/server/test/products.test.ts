import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { app } from '../src/app.js';
import { User } from '../src/models/User.js';
import { SellerProfile } from '../src/models/SellerProfile.js';
import { Product } from '../src/models/Product.js';
import { ATLAS_TEST_DATABASE_NAME, connectAtlasTestDatabase } from '../src/db/testDatabase.js';

const apiPost = (path: string) => request(app).post(path).set('Origin', 'http://localhost:3000');
const productBody = { title: 'Pre-loved cotton shirt', description: 'A carefully worn cotton shirt in excellent shape.', category: 'womens', subcategory: 'tops', brand: 'GOSH Closet', size: 'M', condition: 'excellent', pricePaise: 125000, imageUrls: [], inventory: 1 };
beforeAll(async () => {
  await connectAtlasTestDatabase(process.env.MONGODB_TEST_URI, process.env.MONGODB_URI);
});
afterEach(async () => {
  if (mongoose.connection.name !== ATLAS_TEST_DATABASE_NAME) throw new Error('Refusing test cleanup outside gosh_marketplace_test');
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
});
afterAll(async () => { await mongoose.disconnect(); });

describe('marketplace product API', () => {
  it('preserves the same stored image URLs in public listing and detail responses', async () => {
    const seller = await makeSeller('image-contract-seller@example.com');
    const imageUrls = ['/api/v1/uploads/111111111111111111111111/11111111-1111-4111-8111-111111111111.jpg', 'https://images.example.test/listing.png'];
    const listing = await Product.create({ ...productBody, seller: seller.id, status: 'approved', imageUrls });

    const list = await request(app).get('/api/v1/products');
    const detail = await request(app).get(`/api/v1/products/${listing.id}`);
    expect(list.status).toBe(200);
    expect(detail.status).toBe(200);
    expect(list.body.products.find((item: { id: string }) => item.id === listing.id).imageUrls).toEqual(imageUrls);
    expect(detail.body.product.imageUrls).toEqual(imageUrls);
  });

  it('shows only approved available products, with pagination and filters', async () => {
    const seller = await makeSeller('public-seller@example.com');
    await Product.create([{ ...productBody, seller: seller.id, title: 'Blue cotton shirt', status: 'approved' }, { ...productBody, seller: seller.id, title: 'Black wool skirt', subcategory: 'skirts', pricePaise: 150000, status: 'approved' }, { ...productBody, seller: seller.id, status: 'pending_review' }, { ...productBody, seller: seller.id, title: 'Unavailable shirt', status: 'sold' }]);
    const first = await request(app).get('/api/v1/products?q=Blue&category=TOPS&size=m&condition=excellent&minPricePaise=100000&maxPricePaise=140000&limit=1&page=1');
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ total: 1, page: 1, limit: 1 });
    expect(first.body.products[0].title).toBe('Blue cotton shirt');
    expect(first.body.products[0]).not.toHaveProperty('status');
    const pageOne = await request(app).get('/api/v1/products?limit=1&page=1');
    const pageTwo = await request(app).get('/api/v1/products?limit=1&page=2');
    expect(pageOne.body.total).toBe(2); expect(pageTwo.body.total).toBe(2);
    expect(pageOne.body.products[0].id).not.toBe(pageTwo.body.products[0].id);
    const pendingDetail = await request(app).get(`/api/v1/products/${(await Product.findOne({ status: 'pending_review' }))!.id}`);
    expect(pendingDetail.status).toBe(404);
  });

  it('requires an active seller account and approved profile across public browse and detail, including reinstatement', async () => {
    const seller = await makeSeller('visibility-seller@example.com');
    const profile = await SellerProfile.findOne({ user: seller.id });
    const admin = await makeAdmin('visibility-admin@example.com');
    const approvedProduct = await Product.create({ ...productBody, seller: seller.id, title: 'Visibility Proof Jacket', status: 'approved' });
    const rejectedProduct = await Product.create({ ...productBody, seller: seller.id, title: 'Rejected Visibility Jacket', status: 'rejected' });
    const archivedProduct = await Product.create({ ...productBody, seller: seller.id, title: 'Archived Visibility Jacket', status: 'removed' });
    const pendingProduct = await Product.create({ ...productBody, seller: seller.id, title: 'Pending Visibility Jacket', status: 'pending_review' });

    const activeList = await request(app).get('/api/v1/products?category=womens&q=Visibility%20Proof');
    expect(activeList.status).toBe(200);
    expect(activeList.body).toMatchObject({ total: 1 });
    expect(activeList.body.products[0]).toMatchObject({
      id: approvedProduct.id,
      seller: seller.id,
      sellerDisplayName: 'Asha Closet',
      sellerVerified: true,
      sellerLocation: 'Pune, Maharashtra',
    });
    expect(activeList.body.products[0]).not.toHaveProperty('sellerEmail');
    expect(activeList.body.products[0]).not.toHaveProperty('sellerAddress');
    expect((await request(app).get(`/api/v1/products/${approvedProduct.id}`)).status).toBe(200);

    await User.updateOne({ _id: seller.id }, { $set: { status: 'suspended' } });
    expect((await request(app).get('/api/v1/products?q=Visibility%20Proof')).body.total).toBe(0);
    expect((await request(app).get('/api/v1/products?category=womens')).body.products).toHaveLength(0);
    expect((await request(app).get(`/api/v1/products/${approvedProduct.id}`)).status).toBe(404);
    await User.updateOne({ _id: seller.id }, { $set: { status: 'active' } });

    await SellerProfile.updateOne({ _id: profile!._id }, { $set: { status: 'pending' } });
    expect((await request(app).get('/api/v1/products?q=Visibility%20Proof')).body.total).toBe(0);
    expect((await request(app).get(`/api/v1/products/${approvedProduct.id}`)).status).toBe(404);
    await SellerProfile.updateOne({ _id: profile!._id }, { $set: { status: 'rejected' } });
    expect((await request(app).get('/api/v1/products?q=Visibility%20Proof')).body.total).toBe(0);
    await SellerProfile.updateOne({ _id: profile!._id }, { $set: { status: 'approved' } });

    const suspended = await apiPost(`/api/v1/admin/sellers/${profile!._id}/suspend`).set('Cookie', admin.cookie).send({ reason: 'Visibility regression test.' });
    expect(suspended.status).toBe(200);
    expect((await request(app).get('/api/v1/products?q=Visibility%20Proof')).body.total).toBe(0);
    expect((await request(app).get(`/api/v1/products/${approvedProduct.id}`)).status).toBe(404);

    const reinstated = await apiPost(`/api/v1/admin/sellers/${profile!._id}/reinstate`).set('Cookie', admin.cookie).send({});
    expect(reinstated.status).toBe(200);
    expect((await User.findById(seller.id))?.status).toBe('active');
    expect((await SellerProfile.findById(profile!._id))?.status).toBe('approved');
    expect((await request(app).get('/api/v1/products?q=Visibility%20Proof')).body.total).toBe(1);
    expect((await request(app).get(`/api/v1/products/${approvedProduct.id}`)).status).toBe(200);
    expect((await request(app).get(`/api/v1/products/${rejectedProduct.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/products/${archivedProduct.id}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/products/${pendingProduct.id}`)).status).toBe(404);
    expect((await Product.findById(rejectedProduct.id))?.status).toBe('rejected');
    expect((await Product.findById(archivedProduct.id))?.status).toBe('removed');
    expect((await Product.findById(pendingProduct.id))?.status).toBe('pending_review');
  });

  it('keeps seller suspension and reinstatement restricted to administrators', async () => {
    const seller = await makeSeller('visibility-auth-seller@example.com');
    const profile = await SellerProfile.findOne({ user: seller.id });
    const buyer = await register('visibility-auth-buyer@example.com');
    const admin = await makeAdmin('visibility-auth-admin@example.com');
    const suspendPath = `/api/v1/admin/sellers/${profile!._id}/suspend`;
    expect((await apiPost(suspendPath).send({ reason: 'Unauthorized attempt.' })).status).toBe(401);
    expect((await apiPost(suspendPath).set('Cookie', buyer.cookie).send({ reason: 'Unauthorized attempt.' })).status).toBe(403);
    expect((await User.findById(seller.id))?.status).toBe('active');
    expect((await SellerProfile.findById(profile!._id))?.status).toBe('approved');

    expect((await apiPost(suspendPath).set('Cookie', admin.cookie).send({ reason: 'Authorized suspension.' })).status).toBe(200);
    const reinstatePath = `/api/v1/admin/sellers/${profile!._id}/reinstate`;
    expect((await apiPost(reinstatePath).send({})).status).toBe(401);
    expect((await apiPost(reinstatePath).set('Cookie', buyer.cookie).send({})).status).toBe(403);
    expect((await User.findById(seller.id))?.status).toBe('suspended');
    expect((await SellerProfile.findById(profile!._id))?.status).toBe('suspended');
  });

  it('hides approved products while the seller account is deactivated or the profile is pending', async () => {
    const user = await register('deactivated-seller@example.com');
    await User.updateOne({ _id: user.id }, { $set: { role: 'seller' } });
    const profile = await SellerProfile.create({
      user: user.id,
      displayName: 'Deactivated Closet',
      legalName: 'Seller Rao',
      address: { line1: '12 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
      status: 'pending',
      agreementVersion: 'v1',
      agreementAcceptedAt: new Date(),
    });
    const product = await Product.create({ ...productBody, seller: user.id, title: 'Pending Seller Jacket', status: 'approved' });
    expect((await request(app).get('/api/v1/products?q=Pending%20Seller%20Jacket')).body.total).toBe(0);
    expect((await request(app).get(`/api/v1/products/${product.id}`)).status).toBe(404);

    await SellerProfile.updateOne({ _id: profile._id }, { $set: { status: 'approved' } });
    await User.updateOne({ _id: user.id }, { $set: { status: 'closed' } });
    expect((await request(app).get('/api/v1/products?q=Pending%20Seller%20Jacket')).body.total).toBe(0);
    expect((await request(app).get(`/api/v1/products/${product.id}`)).status).toBe(404);
  });

  it('allows approved sellers to create, list, update, and archive their own listings', async () => {
    const owner = await makeSeller('owner-products@example.com');
    const created = await apiPost('/api/v1/seller/products').set('Cookie', owner.cookie).send(productBody);
    expect(created.status).toBe(201);
    expect(created.body.product).toMatchObject({ seller: owner.id, status: 'pending_review', pricePaise: 125000, inventory: 1 });
    const visible = await request(app).get('/api/v1/products');
    expect(visible.body.products).toHaveLength(0);
    const list = await request(app).get('/api/v1/seller/products?status=pending_review').set('Cookie', owner.cookie);
    expect(list.status).toBe(200); expect(list.body.total).toBe(1);
    const changed = await request(app).patch(`/api/v1/seller/products/${created.body.product._id}`).set('Cookie', owner.cookie).set('Origin', 'http://localhost:3000').send({ title: 'Updated cotton shirt' });
    expect(changed.status).toBe(200); expect(changed.body.product.status).toBe('pending_review');
    const removed = await request(app).delete(`/api/v1/seller/products/${created.body.product._id}`).set('Cookie', owner.cookie).set('Origin', 'http://localhost:3000');
    expect(removed.status).toBe(204);
    expect((await Product.findById(created.body.product._id))?.status).toBe('removed');
  });

  it('rejects invalid listing prices and inventory, and enforces seller approval', async () => {
    const buyer = await register('ordinary-buyer@example.com');
    const invalidPrice = await apiPost('/api/v1/seller/products').set('Cookie', buyer.cookie).send({ ...productBody, pricePaise: 12.5 });
    expect(invalidPrice.status).toBe(403);
    const owner = await makeSeller('approved-products@example.com');
    const badPrice = await apiPost('/api/v1/seller/products').set('Cookie', owner.cookie).send({ ...productBody, pricePaise: 12.5 });
    const badInventory = await apiPost('/api/v1/seller/products').set('Cookie', owner.cookie).send({ ...productBody, inventory: 0 });
    expect(badPrice.status).toBe(400); expect(badInventory.status).toBe(400);
    const foreignImage = await apiPost('/api/v1/seller/products').set('Cookie', owner.cookie).send({ ...productBody, imageUrls: [`/api/v1/uploads/${buyer.id}/11111111-1111-4111-8111-111111111111.jpg`] });
    expect(foreignImage.status).toBe(400);
    const pending = await register('pending-products@example.com');
    await apiPost('/api/v1/seller/apply').set('Cookie', pending.cookie).send(applicationBody);
    await User.updateOne({ _id: pending.id }, { $set: { role: 'seller' } });
    const blocked = await apiPost('/api/v1/seller/products').set('Cookie', pending.cookie).send(productBody);
    expect(blocked.status).toBe(403);
  });

  it('enforces product ownership for edit, removal, and seller detail operations', async () => {
    const owner = await makeSeller('ownership-owner@example.com'); const other = await makeSeller('ownership-other@example.com');
    const product = await Product.create({ ...productBody, seller: owner.id, status: 'pending_review' });
    const update = await request(app).patch(`/api/v1/seller/products/${product.id}`).set('Cookie', other.cookie).set('Origin', 'http://localhost:3000').send({ title: 'Not yours' });
    const remove = await request(app).delete(`/api/v1/seller/products/${product.id}`).set('Cookie', other.cookie).set('Origin', 'http://localhost:3000');
    const detail = await request(app).get(`/api/v1/seller/products/${product.id}`).set('Cookie', other.cookie);
    expect(update.status).toBe(403); expect(remove.status).toBe(403); expect(detail.status).toBe(403);
    expect((await Product.findById(product.id))?.title).toBe(productBody.title);
  });

  it('protects moderation and records admin approval and rejection reasons', async () => {
    const seller = await makeSeller('moderation-seller@example.com');
    const first = await Product.create({ ...productBody, seller: seller.id, status: 'pending_review' });
    const second = await Product.create({ ...productBody, seller: seller.id, title: 'Another careful shirt', status: 'pending_review' });
    const anonymous = await request(app).get('/api/v1/admin/products');
    const buyer = await register('moderation-buyer@example.com');
    const forbidden = await apiPost(`/api/v1/admin/products/${first.id}/approve`).set('Cookie', buyer.cookie).send({});
    expect(anonymous.status).toBe(401); expect(forbidden.status).toBe(403);
    const admin = await makeAdmin('products-admin@example.com');
    const pending = await request(app).get('/api/v1/admin/products').set('Cookie', admin.cookie);
    expect(pending.status).toBe(200); expect(pending.body.total).toBe(2);
    const approved = await apiPost(`/api/v1/admin/products/${first.id}/approve`).set('Cookie', admin.cookie).send({ reason: 'The photos and listing details meet the marketplace standards.' });
    const rejected = await apiPost(`/api/v1/admin/products/${second.id}/reject`).set('Cookie', admin.cookie).send({ reason: 'Please add a clear photo of the label.' });
    expect(approved.status).toBe(200); expect(approved.body.product).toMatchObject({ status: 'approved', moderationReason: 'The photos and listing details meet the marketplace standards.' });
    expect(rejected.status).toBe(200); expect(rejected.body.product).toMatchObject({ status: 'rejected', rejectionReason: 'Please add a clear photo of the label.' });
  });
});

const applicationBody = { displayName: 'Asha Closet', legalName: 'Asha Rao', address: { line1: '12 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' }, agreementAccepted: true };
async function register(email: string) {
  const response = await apiPost('/api/v1/auth/register').send({ name: 'Test User', email, password: 'secure-password-123' });
  if (response.status !== 201) throw new Error(`Test registration failed (${response.status}): ${JSON.stringify(response.body)}`);
  const cookieHeader = response.headers['set-cookie'];
  return { id: response.body.user.id as string, cookie: Array.isArray(cookieHeader) ? cookieHeader[0]! : cookieHeader as string };
}
async function makeSeller(email: string) {
  const account = await register(email);
  const application = await apiPost('/api/v1/seller/apply').set('Cookie', account.cookie).send(applicationBody);
  const admin = await makeAdmin(`${email.split('@')[0]}.admin@example.com`);
  const approved = await apiPost(`/api/v1/admin/sellers/${application.body.application._id}/approve`).set('Cookie', admin.cookie).send({});
  expect(approved.status).toBe(200);
  const renewed = await apiPost('/api/v1/auth/login').send({ email, password: 'secure-password-123' });
  const cookieHeader = renewed.headers['set-cookie'];
  return { id: account.id, cookie: Array.isArray(cookieHeader) ? cookieHeader[0]! : cookieHeader as string };
}
async function makeAdmin(email: string) {
  const passwordHash = await bcrypt.hash('secure-password-123', 4);
  const user = await User.create({ name: 'Test Admin', email, passwordHash, role: 'admin' });
  const response = await apiPost('/api/v1/auth/login').send({ email, password: 'secure-password-123' });
  const cookieHeader = response.headers['set-cookie'];
  return { id: user.id, cookie: Array.isArray(cookieHeader) ? cookieHeader[0]! : cookieHeader as string };
}
