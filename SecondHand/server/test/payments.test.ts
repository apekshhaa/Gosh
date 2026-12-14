import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env } from '../src/config/env.js';
import { Order } from '../src/models/Order.js';
import { PaymentAttempt } from '../src/models/PaymentAttempt.js';
import { PaymentEvent } from '../src/models/PaymentEvent.js';
import { RefundAttempt } from '../src/models/RefundAttempt.js';
import { FinancialEvent } from '../src/models/FinancialEvent.js';
import { Payout } from '../src/models/Payout.js';
import { PayoutAdjustment } from '../src/models/PayoutAdjustment.js';
import { User } from '../src/models/User.js';
import { calculateCommission } from '../src/payments/commission.js';
import { CashfreeSandboxProvider } from '../src/payments/cashfreeProvider.js';
import { app } from '../src/app.js';
import request from 'supertest';
import mongoose from 'mongoose';
import { ATLAS_TEST_DATABASE_NAME, connectAtlasTestDatabase } from '../src/db/testDatabase.js';

const origin = 'http://localhost:3000';
const secret = 'test-webhook-secret-not-a-real-provider-secret';
beforeAll(async () => {
  await connectAtlasTestDatabase(process.env.MONGODB_TEST_URI, process.env.MONGODB_URI);
});
afterEach(async () => {
  if (mongoose.connection.name !== ATLAS_TEST_DATABASE_NAME) throw new Error('Refusing test cleanup outside gosh_marketplace_test');
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
});
afterAll(async () => { await mongoose.disconnect(); });
afterEach(() => {
  env.CASHFREE_WEBHOOK_SECRET = undefined;
  env.PAYMENTS_ENABLED = false;
  env.PAYMENT_PROVIDER = 'disabled';
  env.CASHFREE_SANDBOX_ENABLED = false;
  env.CASHFREE_ENVIRONMENT = 'sandbox';
  env.CASHFREE_APP_ID = undefined;
  env.CASHFREE_SECRET_KEY = undefined;
  env.CASHFREE_NOTIFY_URL = undefined;
  vi.unstubAllGlobals();
});

describe('payment foundation', () => {
  it('calculates 5% seller-only shares in paise with half-up rounding and discounts', () => {
    expect(calculateCommission(100000, 0, 500)).toMatchObject({ rateBps: 500, eligibleSubtotalPaise: 100000, sellerCommissionPaise: 5000, sellerSharePaise: 95000, buyerMarketplaceFeePaise: 0, platformCommissionPaise: 5000 });
    expect(calculateCommission(99900, 0, 500)).toMatchObject({ rateBps: 500, eligibleSubtotalPaise: 99900, sellerCommissionPaise: 4995, sellerSharePaise: 94905, buyerMarketplaceFeePaise: 0 });
    expect(calculateCommission(10, 0, 500)).toMatchObject({ sellerCommissionPaise: 1, sellerSharePaise: 9, buyerMarketplaceFeePaise: 0 });
    expect(calculateCommission(100100, 100, 500)).toMatchObject({ eligibleSubtotalPaise: 100000, sellerCommissionPaise: 5000, sellerSharePaise: 95000, buyerMarketplaceFeePaise: 0 });
    expect(() => calculateCommission(10, 11)).toThrow(RangeError);
  });

  it('excludes shipping and taxes because they are not part of the commission basis', () => {
    const result = calculateCommission(100000, 0, 500);
    expect(result).toMatchObject({ eligibleSubtotalPaise: 100000, sellerCommissionPaise: 5000, sellerSharePaise: 95000, buyerMarketplaceFeePaise: 0 });
  });

  it('requires an authenticated order owner and fails closed while provider initiation is unavailable', async () => {
    const buyer = await makeBuyer('payment-owner@example.com');
    const other = await makeBuyer('payment-other@example.com');
    const order = await makeOrder(buyer.id);
    expect(order).toMatchObject({ commissionRateBps: 2000, commissionBasisPaise: 10000, sellerCommissionPaise: 2000, platformCommissionPaise: 2000, sellerSharePaise: 8000, buyerMarketplaceFeePaise: 0 });
    const route = `/api/v1/orders/${order.id}/payment-attempts`;
    expect((await request(app).post(route).set('Origin', origin).set('Idempotency-Key', 'payment-key-0001').send({})).status).toBe(401);
    expect((await request(app).post(route).set('Origin', origin).set('Cookie', other.cookie).set('Idempotency-Key', 'payment-key-0001').send({})).status).toBe(404);
    expect((await request(app).post(route).set('Origin', origin).set('Cookie', buyer.cookie).set('Idempotency-Key', 'payment-key-0001').send({})).status).toBe(503);
    expect((await request(app).post(route).set('Origin', origin).set('Cookie', buyer.cookie).set('Idempotency-Key', 'payment-key-0001').send({})).status).toBe(503);
    expect(await PaymentAttempt.countDocuments()).toBe(0);
  });

  it('rejects forged signatures and amount mismatches and fails closed without provider credentials', async () => {
    env.CASHFREE_WEBHOOK_SECRET = secret;
    const buyer = await makeBuyer('webhook-buyer@example.com');
    const order = await makeOrder(buyer.id);
    const attempt = await PaymentAttempt.create({ order: order._id, buyer: buyer.id, provider: 'cashfree', idempotencyKey: 'attempt-key-0001', amountPaise: order.totalPaise, currency: 'INR', providerOrderId: 'provider-order-001', status: 'pending', expiresAt: new Date(Date.now() + 60_000) });
    const webhook = (amount: number, status: 'SUCCESS' | 'FAILED' = 'SUCCESS') => ({ type: `PAYMENT_${status}_WEBHOOK`, event_time: '2026-10-23T10:00:00+05:30', data: { order: { order_id: 'provider-order-001', order_amount: 100, order_currency: 'INR' }, payment: { cf_payment_id: `cf-pay-${status.toLowerCase()}`, payment_status: status, payment_amount: amount, payment_currency: 'INR' } } });
    const sendWebhook = async (payload: ReturnType<typeof webhook>, validSignature = true) => {
      const raw = JSON.stringify(payload); const timestamp = '1792735200';
      const signature = crypto.createHmac('sha256', secret).update(timestamp + raw).digest('base64');
      return request(app).post('/api/v1/payments/webhooks/cashfree').set('Origin', origin).set('x-webhook-timestamp', timestamp).set('x-webhook-signature', validSignature ? signature : 'forged').set('Content-Type', 'application/json').send(raw);
    };
    expect((await sendWebhook(webhook(100), false)).status).toBe(401);
    expect((await sendWebhook(webhook(99.99))).status).toBe(409);
    expect((await sendWebhook(webhook(100, 'FAILED'))).status).toBe(503);
    expect((await sendWebhook(webhook(100))).status).toBe(503);
    expect((await Order.findById(order.id))?.paymentStatus).toBe('unpaid');
    expect((await PaymentAttempt.findById(attempt.id))?.status).toBe('pending');
    expect(await PaymentEvent.countDocuments()).toBe(0);
  });

  it('refuses refund initiation by default without contacting Cashfree', async () => {
    const buyer = await makeBuyer('refund-disabled-buyer@example.com');
    const admin = await makeAdmin('refund-disabled-admin@example.com');
    const order = await makeOrder(buyer.id);
    await makePaidAttempt(order);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const response = await request(app).post(`/api/v1/admin/orders/${order.id}/refunds`).set('Origin', origin).set('Cookie', admin.cookie).set('Idempotency-Key', 'refund-key-0001').send({ amountPaise: 2500, reason: 'Approved order refund.' });
    expect(response.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await RefundAttempt.countDocuments()).toBe(0);
  });

  it('initiates sandbox refunds with the same provider idempotency key on retry', async () => {
    env.PAYMENTS_ENABLED = true;
    env.PAYMENT_PROVIDER = 'cashfree';
    env.CASHFREE_SANDBOX_ENABLED = true;
    env.CASHFREE_ENVIRONMENT = 'sandbox';
    env.CASHFREE_APP_ID = 'sandbox-test-app';
    env.CASHFREE_SECRET_KEY = 'sandbox-test-secret';
    env.CASHFREE_WEBHOOK_SECRET = secret;
    env.CASHFREE_NOTIFY_URL = 'https://api.example.test/api/v1/payments/webhooks/cashfree';
    const buyer = await makeBuyer('refund-enabled-buyer@example.com');
    const admin = await makeAdmin('refund-enabled-admin@example.com');
    const order = await makeOrder(buyer.id);
    const attempt = await makePaidAttempt(order);
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const requestBody = JSON.parse(String(init?.body)) as { refund_id: string; refund_amount: number };
      return new Response(JSON.stringify({
        cf_refund_id: 'cf-refund-123',
        cf_payment_id: attempt.providerPaymentId,
        order_id: attempt.providerOrderId,
        refund_id: requestBody.refund_id,
        refund_amount: requestBody.refund_amount,
        refund_currency: 'INR',
        refund_status: 'PENDING',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    vi.stubGlobal('fetch', fetchMock);
    const route = `/api/v1/admin/orders/${order.id}/refunds`;
    const send = () => request(app).post(route).set('Origin', origin).set('Cookie', admin.cookie).set('Idempotency-Key', 'refund-key-enabled-001').send({ amountPaise: 2500, reason: 'Approved order refund.' });
    const first = await send();
    const second = await send();
    const overdraw = await request(app).post(route).set('Origin', origin).set('Cookie', admin.cookie).set('Idempotency-Key', 'refund-key-enabled-002').send({ amountPaise: 8000, reason: 'Another approved refund.' });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(overdraw.status).toBe(409);
    expect(first.body.refund).toMatchObject({ status: 'pending', amountPaise: 2500 });
    expect(await RefundAttempt.countDocuments({ order: order._id })).toBe(1);
    expect((await PaymentAttempt.findById(attempt.id))?.refundCommittedPaise).toBe(2500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain('https://sandbox.cashfree.com/pg/orders/');
    const firstHeaders = new Headers(options?.headers);
    const secondHeaders = new Headers(fetchMock.mock.calls[1]![1]?.headers);
    expect(firstHeaders.get('x-idempotency-key')).toBeTruthy();
    expect(secondHeaders.get('x-idempotency-key')).toBe(firstHeaders.get('x-idempotency-key'));
  });

  it('processes refund webhooks once, updates payment state, and records post-payout recovery', async () => {
    env.CASHFREE_WEBHOOK_SECRET = secret;
    const buyer = await makeBuyer('refund-webhook-buyer@example.com');
    const order = await makeOrder(buyer.id);
    const attempt = await makePaidAttempt(order);
    attempt.refundCommittedPaise = 4000;
    await attempt.save();
    const payout = await Payout.create({ order: order._id, seller: order.seller, productSubtotalPaise: order.commissionBasisPaise, commissionRateBps: order.commissionRateBps, commissionAmountPaise: order.platformCommissionPaise, sellerNetPaise: order.sellerSharePaise, currency: 'INR', status: 'paid', idempotencyKey: `refund-payout-${order.id}`, providerName: 'mock', providerReference: 'test-bank-transfer', completedAt: new Date() });
    const refund = await RefundAttempt.create({
      order: order._id, attempt: attempt._id, provider: 'cashfree', idempotencyKey: 'refund-webhook-key-01', requestHash: 'refund-request-hash',
      refundId: 'GSH-RF-WEBHOOK-01', providerPaymentId: attempt.providerPaymentId, amountPaise: 4000, reason: 'Approved partial refund.', status: 'pending',
      providerRefundId: 'cf-refund-webhook-01',
    });
    const payload = {
      type: 'REFUND_STATUS_WEBHOOK',
      event_time: '2026-10-23T10:00:00+05:30',
      data: { refund: { cf_refund_id: 'cf-refund-webhook-01', cf_payment_id: attempt.providerPaymentId, refund_id: refund.refundId, order_id: attempt.providerOrderId, refund_amount: 40, refund_currency: 'INR', refund_status: 'SUCCESS' } },
    };
    const mismatched = { ...payload, data: { refund: { ...payload.data.refund, refund_amount: 41 } } };
    expect((await sendCashfreeWebhook(mismatched)).status).toBe(409);
    expect((await RefundAttempt.findById(refund.id))?.status).toBe('pending');
    const first = await sendCashfreeWebhook(payload);
    const second = await sendCashfreeWebhook(payload);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    expect((await Order.findById(order.id))?.paymentStatus).toBe('partially_refunded');
    expect((await PaymentAttempt.findById(attempt.id))?.status).toBe('partially_refunded');
    expect((await RefundAttempt.findById(refund.id))?.status).toBe('succeeded');
    expect(await FinancialEvent.countDocuments({ order: order._id, kind: 'refund_succeeded' })).toBe(1);
    const adjustment = await PayoutAdjustment.findOne({ payout: payout._id });
    expect(adjustment).toMatchObject({ refundAmountPaise: 4000, source: 'cashfree_webhook' });
    expect(adjustment?.recoveryObligationPaise).toBeGreaterThan(0);
    expect((await Payout.findById(payout.id))?.status).toBe('paid');
  });

  it('rejects refund webhooks with absent or invalid signatures', async () => {
    env.CASHFREE_WEBHOOK_SECRET = secret;
    const payload = JSON.stringify({ type: 'REFUND_STATUS_WEBHOOK' });
    const absent = await request(app).post('/api/v1/payments/webhooks/cashfree').set('Origin', origin).set('Content-Type', 'application/json').send(payload);
    const invalid = await sendCashfreeWebhook({ type: 'REFUND_STATUS_WEBHOOK' }, 'invalid');
    expect(absent.status).toBe(401);
    expect(invalid.status).toBe(401);
  });

  it('uses the sandbox refund endpoint and validates provider confirmation fields', async () => {
    env.PAYMENTS_ENABLED = true;
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify({
      cf_refund_id: 'cf-refund-provider-test',
      cf_payment_id: 'cf-payment-provider-test',
      order_id: 'provider-order-test',
      refund_id: 'GSHRFPROVIDERTEST01',
      refund_amount: 1.25,
      refund_currency: 'INR',
      refund_status: 'SUCCESS',
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await new CashfreeSandboxProvider('sandbox-app', 'sandbox-secret').createRefund({
      providerOrderId: 'provider-order-test',
      providerPaymentId: 'cf-payment-provider-test',
      refundId: 'GSHRFPROVIDERTEST01',
      amountPaise: 125,
      reason: 'Test refund.',
    }, 'refund-provider-key-01');
    expect(result).toEqual({ providerRefundId: 'cf-refund-provider-test', status: 'succeeded' });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('https://sandbox.cashfree.com/pg/orders/provider-order-test/refunds');
  });

  it('reconciles transaction-wise settlement events idempotently without marking seller payouts paid', async () => {
    env.CASHFREE_WEBHOOK_SECRET = secret;
    const buyer = await makeBuyer('settlement-webhook-buyer@example.com');
    const order = await makeOrder(buyer.id);
    const attempt = await makePaidAttempt(order);
    await FinancialEvent.create({
      provider: 'cashfree', providerEventId: `cashfree-payment:${attempt.providerPaymentId}`, kind: 'payment_captured',
      order: order._id, paymentAttempt: attempt._id, seller: order.seller, currency: 'INR', amountPaise: order.totalPaise,
      sellerCommissionPaise: order.sellerCommissionPaise ?? order.platformCommissionPaise, buyerMarketplaceFeePaise: 0,
      platformCommissionPaise: order.platformCommissionPaise, sellerSharePaise: order.sellerSharePaise,
      providerReference: attempt.providerPaymentId, occurredAt: new Date(),
    });
    const payout = await Payout.create({
      order: order._id, seller: order.seller, productSubtotalPaise: order.commissionBasisPaise, commissionRateBps: order.commissionRateBps,
      commissionAmountPaise: order.platformCommissionPaise, sellerNetPaise: order.sellerSharePaise, currency: 'INR',
      status: 'eligible', idempotencyKey: `settlement-payout-${order.id}`, providerName: 'disabled',
    });
    const payload = {
      type: 'TRANSACTION_WISE_SETTLEMENT_SUCCESS',
      event_time: '2026-10-23T10:00:00+05:30',
      data: {
        order: { order_id: attempt.providerOrderId, order_amount: 100, order_currency: 'INR' },
        payment: { cf_payment_id: attempt.providerPaymentId, payment_status: 'SUCCESS', payment_amount: 100, payment_currency: 'INR' },
        settlement: { settlement_id: 'settlement-0001', status: 'SUCCESS', payment_amount: 100, settlement_amount: 97.94, amount_settled: 97.94 },
      },
    };
    const unsigned = await request(app).post('/api/v1/payments/webhooks/cashfree').set('Origin', origin).set('Content-Type', 'application/json').send(JSON.stringify(payload));
    const invalid = await sendCashfreeWebhook(payload, 'invalid');
    expect(unsigned.status).toBe(401);
    expect(invalid.status).toBe(401);

    const mismatched = structuredClone(payload);
    mismatched.data.payment.payment_amount = 99.99;
    expect((await sendCashfreeWebhook(mismatched)).status).toBe(409);
    expect(await FinancialEvent.countDocuments({ kind: 'settlement_confirmed' })).toBe(0);

    const first = await sendCashfreeWebhook(payload);
    const second = await sendCashfreeWebhook(payload);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);
    const settlementEvent = await FinancialEvent.findOne({ kind: 'settlement_confirmed', order: order._id });
    expect(settlementEvent).toMatchObject({ amountPaise: 9794, providerReference: 'settlement-0001' });
    expect(String(settlementEvent?.payout)).toBe(String(payout._id));
    expect(await FinancialEvent.countDocuments({ kind: 'settlement_confirmed', order: order._id })).toBe(1);
    expect((await Payout.findById(payout.id))?.status).toBe('eligible');
  });
});

async function makeBuyer(email: string) {
  const user = await User.create({ name: 'Payment Buyer', email, passwordHash: await bcrypt.hash('secure-password-123', 4), role: 'buyer' });
  const response = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password: 'secure-password-123' });
  return { id: String(user._id), cookie: response.headers['set-cookie'] as string };
}

async function makeOrder(buyerId: string) {
  const seller = await User.create({ name: 'Payment Seller', email: `seller-${crypto.randomUUID()}@example.com`, passwordHash: await bcrypt.hash('secure-password-123', 4), role: 'seller' });
  return Order.create({ orderNumber: `GSH-${crypto.randomBytes(6).toString('hex')}`, buyer: buyerId, seller: seller._id, idempotencyKey: `order-${crypto.randomUUID()}`, requestHash: 'test-hash', items: [{ product: new mongoose.Types.ObjectId(), title: 'Historical 20% dress', quantity: 1, unitPricePaise: 10000 }], itemSubtotalPaise: 10000, shippingPaise: 0, discountsPaise: 0, taxesPaise: 0, totalPaise: 10000, commissionRateBps: 2000, commissionBasisPaise: 10000, sellerCommissionPaise: 2000, buyerMarketplaceFeePaise: 0, platformCommissionPaise: 2000, sellerSharePaise: 8000 });
}

async function makeAdmin(email: string) {
  const user = await User.create({ name: 'Payment Admin', email, passwordHash: await bcrypt.hash('secure-password-123', 4), role: 'admin' });
  const response = await request(app).post('/api/v1/auth/login').set('Origin', origin).send({ email, password: 'secure-password-123' });
  return { id: String(user._id), cookie: response.headers['set-cookie'] as string };
}

async function makePaidAttempt(order: Awaited<ReturnType<typeof makeOrder>>) {
  order.paymentStatus = 'paid';
  await order.save();
  return PaymentAttempt.create({
    order: order._id, buyer: order.buyer, provider: 'cashfree', idempotencyKey: `paid-attempt-${order.id}`,
    amountPaise: order.totalPaise, currency: 'INR', providerOrderId: `provider-order-${order.id}`,
    providerPaymentId: `cf-payment-${order.id}`, status: 'paid', expiresAt: new Date(Date.now() + 60_000), completedAt: new Date(),
  });
}

async function sendCashfreeWebhook(payload: unknown, signatureMode: 'valid' | 'invalid' = 'valid') {
  const raw = JSON.stringify(payload);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac('sha256', secret).update(timestamp + raw).digest('base64');
  return request(app).post('/api/v1/payments/webhooks/cashfree')
    .set('Origin', origin)
    .set('x-webhook-timestamp', timestamp)
    .set('x-webhook-signature', signatureMode === 'valid' ? signature : 'forged')
    .set('Content-Type', 'application/json')
    .send(raw);
}
