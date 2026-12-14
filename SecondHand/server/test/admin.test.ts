import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { app } from '../src/app.js';
import { User } from '../src/models/User.js';
import { SellerProfile } from '../src/models/SellerProfile.js';
import { Product } from '../src/models/Product.js';
import { Order } from '../src/models/Order.js';
import { PaymentAttempt } from '../src/models/PaymentAttempt.js';
import { Shipment } from '../src/models/Shipment.js';
import { DeliveryVerification } from '../src/models/DeliveryVerification.js';
import { Payout } from '../src/models/Payout.js';
import { env } from '../src/config/env.js';
import { calculateCommission } from '../src/payments/commission.js';
import { getInventoryRecoveryWorkerHealth, startInventoryRecoveryWorker } from '../src/workers/inventoryRecovery.js';

let mongo: MongoMemoryReplSet;
let workerTimer: ReturnType<typeof setInterval> | undefined;
const originalPlatformFeePercent = env.PLATFORM_FEE_PERCENT;
beforeAll(async () => { env.PLATFORM_FEE_PERCENT = 5; mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); await mongoose.connect(mongo.getUri()); });
afterEach(async () => { await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({}))); });
afterAll(async () => { if (workerTimer) clearInterval(workerTimer); await mongoose.disconnect(); await mongo.stop(); env.PLATFORM_FEE_PERCENT = originalPlatformFeePercent; });

const post = (path: string) => request(app).post(path).set('Origin', 'http://localhost:3000');

describe('admin dashboard APIs', () => {
  it('exposes only the intended public payment contact and fee settings', async () => {
    const response = await request(app).get('/api/v1/config/public');
    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      whatsappNumber: env.PLATFORM_WHATSAPP_NUMBER ?? null,
      platformFeePercent: env.PLATFORM_FEE_PERCENT,
    });
    expect(JSON.stringify(response.body)).not.toMatch(/jwt_secret|supabase_service_role|smtp_password/i);
  });

  it('snapshots the configured 5% fee and seller payout on newly created orders', async () => {
    const buyer = await register('fee-snapshot-buyer@example.com');
    const seller = await approvedSeller('fee-snapshot-seller@example.com');
    const product = await Product.create({
      seller: seller.id,
      title: 'Fee snapshot dress',
      description: 'A dress used to verify the configured commission snapshot.',
      category: 'womens',
      size: 'M',
      condition: 'excellent',
      pricePaise: 24_505,
      imageUrls: ['/test-image.jpg'],
      inventory: 1,
      status: 'approved',
    });
    const previousFeePercent = env.PLATFORM_FEE_PERCENT;
    env.PLATFORM_FEE_PERCENT = 5;
    const response = await post('/api/v1/orders')
      .set('Cookie', buyer.cookie)
      .set('Idempotency-Key', 'fee-snapshot-order-001')
      .send({ items: [{ productId: product.id, quantity: 1 }] });
    env.PLATFORM_FEE_PERCENT = previousFeePercent;

    expect(response.status).toBe(201);
    expect(response.body.order).toMatchObject({
      totalPaise: 24_505,
      commissionRateBps: 500,
      platformFeePercent: 5,
      platformFeeAmountPaise: 1_225,
      sellerPayoutAmountPaise: 23_280,
      sellerPayoutStatus: 'pending',
    });
  });

  it('keeps liveness independent and readiness gated on database transactions and worker recovery', async () => {
    expect((await request(app).get('/api/v1/health')).status).toBe(200);
    const notReady = await request(app).get('/api/v1/health/ready');
    expect(notReady.status).toBe(503);
    expect(notReady.body).toMatchObject({ database: 'connected', transactions: 'supported', inventoryWorker: { started: false, healthy: false } });

    workerTimer = startInventoryRecoveryWorker(60_000);
    let ready;
    const deadline = Date.now() + 5000;
    do {
      ready = await request(app).get('/api/v1/health/ready');
      if (ready.status === 200) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    } while (Date.now() < deadline);
    expect(ready.status).toBe(200);
    expect(ready.body.inventoryWorker).toMatchObject({ started: true, running: false, healthy: true, lastResult: { examined: 0, released: 0, awaitingProvider: 0 } });
    expect(JSON.stringify(ready.body)).not.toMatch(/mongodb(?:\+srv)?:\/\/|password|secret|token/i);
    expect(getInventoryRecoveryWorkerHealth().healthy).toBe(true);
  });

  it('protects overview and users and excludes password/session secrets', async () => {
    const buyer = await register('dashboard-buyer@example.com');
    const admin = await makeAdmin('dashboard-admin@example.com');
    expect((await request(app).get('/api/v1/admin/overview')).status).toBe(401);
    expect((await request(app).get('/api/v1/admin/overview').set('Cookie', buyer.cookie)).status).toBe(403);
    const overview = await request(app).get('/api/v1/admin/overview').set('Cookie', admin.cookie);
    const users = await request(app).get('/api/v1/admin/users').set('Cookie', admin.cookie);
    expect(overview.status).toBe(200);
    expect(overview.body.paymentProvider).toBe('disabled');
    expect(overview.body.finance).toMatchObject({ commissionRateBps: 500, sellerShareRateBps: 9500, buyerMarketplaceFeePaise: 0 });
    expect(users.status).toBe(200);
    expect(users.body.users[0]).not.toHaveProperty('passwordHash');
    expect(users.body.users[0]).not.toHaveProperty('sessionVersion');
  });

  it('suspends and reinstates an approved seller and invalidates their session', async () => {
    const seller = await register('dashboard-seller@example.com');
    const profile = await SellerProfile.create({ user: seller.id, displayName: 'Dashboard Closet', legalName: 'Seller Rao', address: { line1: '12 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' }, status: 'approved', agreementVersion: 'v1', agreementAcceptedAt: new Date() });
    await User.updateOne({ _id: seller.id }, { $set: { role: 'seller' } });
    const admin = await makeAdmin('suspension-admin@example.com');
    const suspended = await post(`/api/v1/admin/sellers/${profile.id}/suspend`).set('Cookie', admin.cookie).send({ reason: 'Repeated listing policy violations.' });
    expect(suspended.status).toBe(200);
    expect((await User.findById(seller.id))?.status).toBe('suspended');
    expect((await request(app).get('/api/v1/users/me').set('Cookie', seller.cookie)).status).toBe(401);
    const reinstated = await post(`/api/v1/admin/sellers/${profile.id}/reinstate`).set('Cookie', admin.cookie).send({});
    expect(reinstated.status).toBe(200);
    expect((await User.findById(seller.id))?.status).toBe('active');
  });

  it('rolls back seller profile state if the corresponding account transition cannot commit', async () => {
    const seller = await register('dashboard-inconsistent-seller@example.com');
    const profile = await SellerProfile.create({ user: seller.id, displayName: 'Inconsistent Closet', legalName: 'Seller Rao', address: { line1: '12 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' }, status: 'approved', agreementVersion: 'v1', agreementAcceptedAt: new Date() });
    await User.updateOne({ _id: seller.id }, { $set: { role: 'seller', status: 'closed' } });
    const admin = await makeAdmin('inconsistent-suspension-admin@example.com');

    const suspended = await post(`/api/v1/admin/sellers/${profile.id}/suspend`).set('Cookie', admin.cookie).send({ reason: 'Suspension should roll back on inconsistent account state.' });
    expect(suspended.status).toBe(409);
    expect((await SellerProfile.findById(profile.id))?.status).toBe('approved');

    await SellerProfile.updateOne({ _id: profile.id }, { $set: { status: 'suspended' } });
    await User.updateOne({ _id: seller.id }, { $set: { status: 'active' } });
    const reinstated = await post(`/api/v1/admin/sellers/${profile.id}/reinstate`).set('Cookie', admin.cookie).send({});
    expect(reinstated.status).toBe(409);
    expect((await SellerProfile.findById(profile.id))?.status).toBe('suspended');
  });

  it('returns pending product moderation data only to admins', async () => {
    const seller = await register('dashboard-product-seller@example.com');
    await User.updateOne({ _id: seller.id }, { $set: { role: 'seller' } });
    await Product.create({ seller: seller.id, title: 'Review jacket', description: 'A carefully described review jacket.', category: 'womens', size: 'M', condition: 'excellent', pricePaise: 10000, status: 'pending_review' });
    const admin = await makeAdmin('moderation-dashboard-admin@example.com');
    const response = await request(app).get('/api/v1/admin/products?status=pending_review').set('Cookie', admin.cookie);
    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.products[0].title).toBe('Review jacket');
  });

  it('requires an admin to verify manual UPI payment and records the reference and evidence', async () => {
    const buyer = await register('manual-payment-buyer@example.com');
    const seller = await approvedSeller('manual-payment-seller@example.com');
    const admin = await makeAdmin('manual-payment-admin@example.com');
    const order = await createOrder(buyer.id, seller.id);
    const path = `/api/v1/admin/orders/${order.id}/payment/verify-manual`;

    expect((await post(path).send({ reference: 'UPI-REF-001', evidence: 'Matched bank statement entry.' })).status).toBe(401);
    expect((await post(path).set('Cookie', buyer.cookie).send({ reference: 'UPI-REF-001', evidence: 'Matched bank statement entry.' })).status).toBe(403);
    expect((await request(app).post(path).set('Cookie', admin.cookie).send({ reference: 'UPI-REF-001', evidence: 'Matched bank statement entry.' })).status).toBe(403);
    expect((await post(path).set('Cookie', admin.cookie).send({ reference: 'UPI-REF-001', evidence: 'no' })).status).toBe(400);

    const response = await post(path).set('Cookie', admin.cookie).send({ reference: 'UPI-REF-001', evidence: 'Matched bank statement entry.' });
    expect(response.status).toBe(200);
    expect(response.body.order).toMatchObject({
      paymentStatus: 'paid',
      manualPaymentReference: 'UPI-REF-001',
      manualPaymentVerifiedBy: admin.id,
      statusHistory: [expect.objectContaining({ action: 'admin_payment_verification', fromStatus: 'unpaid', toStatus: 'paid' })],
    });
    expect(response.body.order).not.toHaveProperty('manualPaymentEvidence');
    const stored = await Order.findById(order.id).select('+manualPaymentEvidence');
    expect(stored).toMatchObject({ paymentStatus: 'paid', manualPaymentEvidence: 'Matched bank statement entry.' });
    expect((await post(path).set('Cookie', admin.cookie).send({ reference: 'UPI-REF-001', evidence: 'Matched bank statement entry.' })).status).toBe(409);
  });

  it('blocks manual payment verification when a provider payment attempt already exists', async () => {
    const buyer = await register('manual-conflict-buyer@example.com');
    const seller = await approvedSeller('manual-conflict-seller@example.com');
    const admin = await makeAdmin('manual-conflict-admin@example.com');
    const order = await createOrder(buyer.id, seller.id);
    await PaymentAttempt.create({
      order: order.id,
      buyer: buyer.id,
      provider: 'cashfree',
      idempotencyKey: 'existing-provider-attempt-01',
      amountPaise: order.totalPaise,
      currency: 'INR',
      providerOrderId: `GSH-${new mongoose.Types.ObjectId()}`,
      status: 'failed',
      expiresAt: new Date(Date.now() + 60_000),
    });
    const response = await post(`/api/v1/admin/orders/${order.id}/payment/verify-manual`)
      .set('Cookie', admin.cookie)
      .send({ reference: 'UPI-REF-002', evidence: 'Matched bank statement entry.' });
    expect(response.status).toBe(409);
    expect((await Order.findById(order.id))?.paymentStatus).toBe('unpaid');
  });

  it('records a manual seller payout only after trusted delivery verification', async () => {
    const buyer = await register('manual-payout-buyer@example.com');
    const seller = await approvedSeller('manual-payout-seller@example.com');
    const admin = await makeAdmin('manual-payout-admin@example.com');
    const order = await createOrder(buyer.id, seller.id, 'delivered', 'paid');
    await Shipment.create({ order: order.id, seller: seller.id, courierName: 'Test Courier', trackingId: 'TRACK-SETTLED-001', shippedAt: new Date() });
    const path = `/api/v1/admin/orders/${order.id}/payout/settle`;
    const unverified = await post(path).set('Cookie', admin.cookie).send({ reference: 'UPI-OUT-001', evidence: 'Matched seller transfer confirmation.' });
    expect(unverified.status).toBe(409);
    await DeliveryVerification.create({
      order: order.id,
      status: 'verified',
      source: 'admin',
      trackingReference: 'TRACK-SETTLED-001',
      verifiedAt: new Date(),
      verifiedBy: admin.id,
      evidence: 'Test delivery verified.',
    });

    const response = await post(path).set('Cookie', admin.cookie).send({ reference: 'UPI-OUT-001', evidence: 'Matched seller transfer confirmation.' });
    expect(response.status).toBe(200);
    expect(response.body.order).toMatchObject({ sellerPayoutStatus: 'settled' });
    expect(response.body.order.sellerPayoutSettledAt).toBeTruthy();
    expect(response.body.payout).toMatchObject({ status: 'paid', providerName: 'manual_upi', providerReference: 'UPI-OUT-001' });
    const storedPayout = await Payout.findOne({ order: order.id }).select('+manualSettlementEvidence');
    expect(storedPayout).toMatchObject({ status: 'paid', providerName: 'manual_upi', manualSettlementEvidence: 'Matched seller transfer confirmation.' });
    expect((await post(path).set('Cookie', admin.cookie).send({ reference: 'UPI-OUT-001', evidence: 'Matched seller transfer confirmation.' })).status).toBe(409);
  });
});

async function register(email: string) {
  const response = await post('/api/v1/auth/register').send({ name: 'Dashboard User', email, password: 'secure-password-123' });
  return { id: response.body.user.id as string, cookie: response.headers['set-cookie'] as string };
}
async function makeAdmin(email: string) {
  const passwordHash = await bcrypt.hash('secure-password-123', 4);
  const user = await User.create({ name: 'Dashboard Admin', email, passwordHash, role: 'admin' });
  const response = await post('/api/v1/auth/login').send({ email, password: 'secure-password-123' });
  return { id: user.id, cookie: response.headers['set-cookie'] as string };
}
async function approvedSeller(email: string) {
  const seller = await register(email);
  await User.updateOne({ _id: seller.id }, { $set: { role: 'seller' } });
  await SellerProfile.create({
    user: seller.id,
    displayName: 'Settlement Closet',
    legalName: 'Seller Rao',
    address: { line1: '12 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
    status: 'approved',
    agreementVersion: 'v1',
    agreementAcceptedAt: new Date(),
  });
  return seller;
}
async function createOrder(buyerId: string, sellerId: string, status = 'pending_fulfillment', paymentStatus = 'unpaid') {
  const commission = calculateCommission(10_000);
  return Order.create({
    orderNumber: `GSH-${new mongoose.Types.ObjectId()}`,
    buyer: buyerId,
    seller: sellerId,
    idempotencyKey: `admin-test-${new mongoose.Types.ObjectId()}`,
    requestHash: 'admin-test-hash',
    items: [{ product: new mongoose.Types.ObjectId(), title: 'Test dress', quantity: 1, unitPricePaise: 10_000 }],
    itemSubtotalPaise: 10_000,
    shippingPaise: 0,
    discountsPaise: 0,
    taxesPaise: 0,
    totalPaise: 10_000,
    commissionRateBps: commission.rateBps,
    platformFeePercent: commission.rateBps / 100,
    platformFeeAmountPaise: commission.sellerCommissionPaise,
    sellerPayoutAmountPaise: 10_000 - commission.sellerCommissionPaise,
    sellerPayoutStatus: 'pending',
    commissionBasisPaise: commission.eligibleSubtotalPaise,
    sellerCommissionPaise: commission.sellerCommissionPaise,
    buyerMarketplaceFeePaise: 0,
    platformCommissionPaise: commission.sellerCommissionPaise,
    sellerSharePaise: commission.sellerSharePaise,
    paymentStatus,
    status,
    reservationExpiresAt: new Date(Date.now() + 60_000),
  });
}
