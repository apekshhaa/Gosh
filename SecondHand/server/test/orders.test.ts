import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { app } from '../src/app.js';
import { User } from '../src/models/User.js';
import { SellerProfile } from '../src/models/SellerProfile.js';
import { Product } from '../src/models/Product.js';
import { Order } from '../src/models/Order.js';
import { PaymentAttempt } from '../src/models/PaymentAttempt.js';
import { env } from '../src/config/env.js';
import { ATLAS_TEST_DATABASE_NAME, connectAtlasTestDatabase } from '../src/db/testDatabase.js';

const originalPlatformFeePercent = env.PLATFORM_FEE_PERCENT;
beforeAll(async () => {
  env.PLATFORM_FEE_PERCENT = 5;
  await connectAtlasTestDatabase(process.env.MONGODB_TEST_URI, process.env.MONGODB_URI);
});
afterEach(async () => {
  if (mongoose.connection.name !== ATLAS_TEST_DATABASE_NAME) throw new Error('Refusing test cleanup outside gosh_marketplace_test');
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
});
afterAll(async () => { await mongoose.disconnect(); env.PLATFORM_FEE_PERCENT = originalPlatformFeePercent; });

const post = (path: string) => request(app).post(path).set('Origin', 'http://localhost:3000');
const patch = (path: string) => request(app).patch(path).set('Origin', 'http://localhost:3000');
const listing = { title: 'Pre-loved wool jacket', description: 'A carefully worn wool jacket in excellent condition.', category: 'womens', size: 'M', condition: 'excellent', pricePaise: 245050, imageUrls: ['/image.jpg'], inventory: 1, status: 'approved' };

describe('orders and inventory', () => {
  it('creates server-priced unpaid orders, snapshots items, and makes identical retries idempotent', async () => {
    const buyer = await account('order-buyer@example.com'); const seller = await approvedSeller('order-seller@example.com');
    const product = await Product.create({ ...listing, seller: seller.id });
    const first = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'order-create-0001').send({ items: [{ productId: product.id, quantity: 1, selectedSize: 'M' }], totalPaise: 1 });
    expect(first.status).toBe(400); // Extra totals are rejected, never trusted.
    const deliveryAddress = { fullName: 'Order Buyer', phone: '9876543210', line1: '12 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001', country: 'IN' };
    const created = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'order-create-0001').send({ items: [{ productId: product.id, quantity: 1, selectedSize: 'M' }], deliveryAddress });
    const retry = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'order-create-0001').send({ items: [{ productId: product.id, quantity: 1, selectedSize: 'M' }], deliveryAddress });
    expect(created.status).toBe(201); expect(retry.status).toBe(200); expect(retry.body.replayed).toBe(true);
    expect(created.body.order).toMatchObject({ itemSubtotalPaise: 245050, totalPaise: 245050, paymentStatus: 'unpaid', status: 'pending_fulfillment', commissionRateBps: 500, platformFeePercent: 5, platformFeeAmountPaise: 12253, sellerPayoutAmountPaise: 232797, sellerPayoutStatus: 'pending', commissionBasisPaise: 245050, sellerCommissionPaise: 12253, platformCommissionPaise: 12253, sellerSharePaise: 232797, buyerMarketplaceFeePaise: 0 });
    expect(created.body.order.items[0]).toMatchObject({ title: listing.title, selectedSize: 'M', quantity: 1, unitPricePaise: 245050 });
    expect(created.body.order.deliveryAddress).toMatchObject(deliveryAddress);
    expect((await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'order-create-0001').send({ items: [{ productId: product.id, quantity: 1, selectedSize: 'M' }], deliveryAddress: { ...deliveryAddress, city: 'Mumbai' } })).status).toBe(409);
    expect(await Order.countDocuments()).toBe(1); expect((await Product.findById(product.id))?.inventory).toBe(0);
  });

  it('requires authentication and keeps buyer history and details private', async () => {
    const buyer = await account('private-order@example.com'); const other = await account('other-order@example.com'); const seller = await approvedSeller('private-seller@example.com');
    const product = await Product.create({ ...listing, seller: seller.id });
    const created = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'private-order-001').send({ items: [{ productId: product.id, quantity: 1 }] });
    expect((await request(app).get('/api/v1/orders/mine')).status).toBe(401);
    expect((await request(app).get('/api/v1/orders/mine').set('Cookie', other.cookie)).body.total).toBe(0);
    expect((await request(app).get(`/api/v1/orders/mine/${created.body.order._id}`).set('Cookie', other.cookie)).status).toBe(404);
  });

  it('rejects self-purchases, unavailable listings, and client price tampering', async () => {
    const buyer = await account('selfbuyer@example.com'); const seller = await approvedSeller('selfseller@example.com');
    const own = await Product.create({ ...listing, seller: buyer.id });
    const self = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'self-order-001').send({ items: [{ productId: own.id, quantity: 1 }] });
    expect(self.status).toBe(400);
    const unavailable = await Product.create({ ...listing, seller: seller.id, status: 'pending_review' });
    const hidden = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'hidden-order-001').send({ items: [{ productId: unavailable.id, quantity: 1 }] });
    expect(hidden.status).toBe(409);
    const tampered = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'tamper-order-001').send({ items: [{ productId: own.id, quantity: 1, pricePaise: 1 }] });
    expect(tampered.status).toBe(400);
  });

  it('rejects invalid quantities, mixed sellers, and suspended sellers without reserving inventory', async () => {
    const buyer = await account('invalid-order-buyer@example.com');
    const sellerOne = await approvedSeller('mixed-seller-one@example.com');
    const sellerTwo = await approvedSeller('mixed-seller-two@example.com');
    const first = await Product.create({ ...listing, seller: sellerOne.id });
    const second = await Product.create({ ...listing, seller: sellerTwo.id });

    const zeroQuantity = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'quantity-zero-001').send({ items: [{ productId: first.id, quantity: 0 }] });
    const tooMany = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'quantity-many-001').send({ items: [{ productId: first.id, quantity: 21 }] });
    const mixed = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'mixed-sellers-001').send({ items: [{ productId: first.id, quantity: 1 }, { productId: second.id, quantity: 1 }] });
    expect(zeroQuantity.status).toBe(400);
    expect(tooMany.status).toBe(400);
    expect(mixed.status).toBe(400);

    await SellerProfile.updateOne({ user: sellerOne.id }, { $set: { status: 'suspended' } });
    await User.updateOne({ _id: sellerOne.id }, { $set: { status: 'suspended' } });
    const suspended = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'suspended-seller-001').send({ items: [{ productId: first.id, quantity: 1 }] });
    expect(suspended.status).toBe(409);
    expect((await Product.findById(first.id))?.inventory).toBe(1);
    expect((await Product.findById(second.id))?.inventory).toBe(1);
    expect(await Order.countDocuments()).toBe(0);
  });

  it('rejects insufficient stock without creating an order or partially reserving stock', async () => {
    const buyer = await account('stock-buyer@example.com');
    const seller = await approvedSeller('stock-seller@example.com');
    const product = await Product.create({ ...listing, seller: seller.id, inventory: 2 });
    const response = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'insufficient-stock-001').send({ items: [{ productId: product.id, quantity: 3 }] });
    expect(response.status).toBe(409);
    expect((await Product.findById(product.id))?.inventory).toBe(2);
    expect(await Order.countDocuments()).toBe(0);
  });

  it('uses atomic conditional inventory updates under contention and enforces idempotency payloads', async () => {
    const one = await account('race-one@example.com'); const two = await account('race-two@example.com'); const seller = await approvedSeller('race-seller@example.com');
    const product = await Product.create({ ...listing, seller: seller.id });
    const buy = (buyer: typeof one, key: string) => post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', key).send({ items: [{ productId: product.id, quantity: 1 }] });
    const race = await Promise.all([buy(one, 'race-one-0001'), buy(two, 'race-two-0001')]);
    expect(race.map((response) => response.status).sort()).toEqual([201, 409]);
    expect((await Product.findById(product.id))?.inventory).toBe(0); expect(await Order.countDocuments()).toBe(1);
    const replayKey = race[0]!.status === 201 ? 'race-one-0001' : 'race-two-0001'; const winner = race[0]!.status === 201 ? one : two;
    expect((await buy(winner, replayKey)).status).toBe(200);
    expect((await post('/api/v1/orders').set('Cookie', winner.cookie).set('Idempotency-Key', replayKey).send({ items: [{ productId: product.id, quantity: 2 }] })).status).toBe(409);
    expect((await Product.findById(product.id))?.inventory).toBeGreaterThanOrEqual(0);
  });

  it('cancels unpaid reservations exactly once under concurrent retries and rejects expired or active-payment cancellation', async () => {
    const buyer = await account('cancel-buyer@example.com');
    const seller = await approvedSeller('cancel-seller@example.com');
    const product = await Product.create({ ...listing, seller: seller.id, inventory: 2 });
    const orderResponse = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'cancel-unpaid-001').send({ items: [{ productId: product.id, quantity: 1 }] });
    const orderId = orderResponse.body.order._id as string;
    expect((await Product.findById(product.id))?.inventory).toBe(1);

    const cancellations = await Promise.all([
      post(`/api/v1/orders/${orderId}/cancel`).set('Cookie', buyer.cookie).send({}),
      post(`/api/v1/orders/${orderId}/cancel`).set('Cookie', buyer.cookie).send({}),
    ]);
    expect(cancellations.map((response) => response.status)).toEqual([200, 200]);
    expect(cancellations.filter((response) => response.body.replayed === true)).toHaveLength(1);
    const cancelled = await Order.findById(orderId);
    expect(cancelled).toMatchObject({ status: 'cancelled', reservationReleaseReason: 'buyer_cancelled' });
    expect(cancelled?.inventoryReleasedAt).toBeInstanceOf(Date);
    expect((await Product.findById(product.id))?.inventory).toBe(2);
    await Order.updateOne({ _id: orderId }, { $set: { paymentStatus: 'paid' } });
    expect((await patch(`/api/v1/orders/seller/${orderId}/status`).set('Cookie', seller.cookie).send({ status: 'processing' })).status).toBe(409);
    const third = await post(`/api/v1/orders/${orderId}/cancel`).set('Cookie', buyer.cookie).send({});
    expect(third.status).toBe(200);
    expect(third.body.replayed).toBe(true);
    expect((await Product.findById(product.id))?.inventory).toBe(2);

    const expiredResponse = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'cancel-expired-001').send({ items: [{ productId: product.id, quantity: 1 }] });
    const expiredId = expiredResponse.body.order._id as string;
    await Order.updateOne({ _id: expiredId }, { $set: { reservationExpiresAt: new Date(Date.now() - 1) } });
    expect((await post(`/api/v1/orders/${expiredId}/cancel`).set('Cookie', buyer.cookie).send({})).status).toBe(409);
    expect((await Product.findById(product.id))?.inventory).toBe(1);

    const activeResponse = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'cancel-active-payment-001').send({ items: [{ productId: product.id, quantity: 1 }] });
    const activeId = activeResponse.body.order._id as string;
    const activeOrder = await Order.findById(activeId);
    await PaymentAttempt.create({ order: activeId, buyer: buyer.id, provider: 'cashfree', idempotencyKey: 'active-payment-001', amountPaise: activeOrder!.totalPaise, currency: 'INR', providerOrderId: 'active-payment-provider-order', status: 'pending', expiresAt: activeOrder!.reservationExpiresAt });
    expect((await post(`/api/v1/orders/${activeId}/cancel`).set('Cookie', buyer.cookie).send({})).status).toBe(409);
    expect((await Product.findById(product.id))?.inventory).toBe(0);
  });

  it('restricts seller and admin routes, checks seller ownership, validates transitions and audits admin oversight', async () => {
    const buyer = await account('fulfillment-buyer@example.com'); const seller = await approvedSeller('fulfillment-seller@example.com'); const other = await approvedSeller('other-fulfillment@example.com');
    const product = await Product.create({ ...listing, seller: seller.id });
    const created = await post('/api/v1/orders').set('Cookie', buyer.cookie).set('Idempotency-Key', 'fulfill-order-001').send({ items: [{ productId: product.id, quantity: 1 }] });
    const orderId = created.body.order._id;
    expect((await request(app).get('/api/v1/orders/admin')).status).toBe(401);
    expect((await request(app).get('/api/v1/orders/admin').set('Cookie', buyer.cookie)).status).toBe(403);
    expect((await request(app).get('/api/v1/orders/seller').set('Cookie', other.cookie)).body.total).toBe(0);
    expect((await patch(`/api/v1/orders/seller/${orderId}/status`).set('Cookie', other.cookie).send({ status: 'processing' })).status).toBe(404);
    expect((await patch(`/api/v1/orders/seller/${orderId}/status`).set('Cookie', seller.cookie).send({ status: 'delivered' })).status).toBe(400);
    expect((await patch(`/api/v1/orders/admin/${orderId}/status`).set('Cookie', (await makeAdmin('unpaid-admin@example.com')).cookie).send({ status: 'processing', reason: 'Attempt before payment verification.' })).status).toBe(409);
    await Order.updateOne({ _id: orderId }, { $set: { paymentStatus: 'paid' } }); // Simulate verified provider confirmation for fulfillment transition tests.
    expect((await patch(`/api/v1/orders/seller/${orderId}/status`).set('Cookie', seller.cookie).send({ status: 'processing', paymentStatus: 'refunded' })).status).toBe(400);
    expect((await patch(`/api/v1/orders/seller/${orderId}/status`).set('Cookie', seller.cookie).send({ status: 'processing' })).status).toBe(200);
    expect((await post(`/api/v1/orders/seller/${orderId}/shipment`).set('Cookie', other.cookie).send({ courierName: 'Free Courier', trackingId: 'TRACK-0001', shippedAt: new Date().toISOString() })).status).toBe(404);
    const shipment = await post(`/api/v1/orders/seller/${orderId}/shipment`).set('Cookie', seller.cookie).send({ courierName: 'Free Courier', trackingId: 'TRACK-0001', shippedAt: new Date().toISOString() });
    expect(shipment.status).toBe(201);
    expect(shipment.body.payoutTriggered).toBe(false);
    expect((await post(`/api/v1/orders/mine/${orderId}/delivery-confirmation`).set('Cookie', buyer.cookie).send({ trackingReference: 'TRACK-0001' })).status).toBe(200);
    const admin = await makeAdmin('order-admin@example.com');
    expect((await request(app).get('/api/v1/orders/admin').set('Cookie', admin.cookie)).body.total).toBe(1);
    const overseen = await patch(`/api/v1/orders/admin/${orderId}/status`).set('Cookie', admin.cookie).send({ status: 'processing', reason: 'Admin oversight.' });
    expect(overseen.status).toBe(409);
    expect((await request(app).get(`/api/v1/orders/mine/${orderId}/shipment`).set('Cookie', buyer.cookie)).body).toMatchObject({ verification: { status: 'unverified' }, buyerAcknowledgementNotTrustedVerification: true });
    expect((await Order.findById(orderId))?.paymentStatus).toBe('paid');
  });
});

async function account(email: string) { const passwordHash = await bcrypt.hash('secure-password-123', 4); const user = await User.create({ name: 'Test User', email, passwordHash, role: 'buyer' }); const login = await post('/api/v1/auth/login').send({ email, password: 'secure-password-123' }); return { id: user.id, cookie: login.headers['set-cookie'] as string }; }
async function approvedSeller(email: string) { const user = await User.create({ name: 'Seller User', email, passwordHash: await bcrypt.hash('secure-password-123', 4), role: 'seller' }); await SellerProfile.create({ user: user.id, displayName: 'Seller Closet', legalName: 'Seller Name', address: { line1: '1 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' }, agreementVersion: 'v1', agreementAcceptedAt: new Date(), status: 'approved' }); const login = await post('/api/v1/auth/login').send({ email, password: 'secure-password-123' }); return { id: user.id, cookie: login.headers['set-cookie'] as string }; }
async function makeAdmin(email: string) { const passwordHash = await bcrypt.hash('secure-password-123', 4); const user = await User.create({ name: 'Test Admin', email, passwordHash, role: 'admin' }); const login = await post('/api/v1/auth/login').send({ email, password: 'secure-password-123' }); return { id: user.id, cookie: login.headers['set-cookie'] as string }; }
