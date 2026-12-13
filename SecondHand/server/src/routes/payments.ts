import { Router } from 'express';
import { z } from 'zod';
import { env } from '../config/env.js';
import { Order } from '../models/Order.js';
import { PaymentAttempt } from '../models/PaymentAttempt.js';
import { PaymentEvent } from '../models/PaymentEvent.js';
import { RefundAttempt } from '../models/RefundAttempt.js';
import { Payout } from '../models/Payout.js';
import { PayoutAdjustment } from '../models/PayoutAdjustment.js';
import { verifyCashfreeWebhook } from '../payments/cashfreeWebhook.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { paymentProviderUnavailable } from '../payments/provider.js';
import { CashfreeSandboxProvider } from '../payments/cashfreeProvider.js';
import { inTransaction } from '../orders/inventory.js';
import { FinancialEvent } from '../models/FinancialEvent.js';
import crypto from 'node:crypto';
import { Shipment } from '../models/Shipment.js';
import { DeliveryVerification } from '../models/DeliveryVerification.js';
import { ensurePayoutRecord } from '../payouts/ledger.js';
import { CourierWebhookEvent } from '../models/CourierWebhookEvent.js';

export const paymentsRouter = Router();
paymentsRouter.post('/webhooks/courier', asyncHandler(async (req, res) => {
  const rawBody = (req as typeof req & { rawBody?: Buffer }).rawBody;
  const timestamp = req.get('x-courier-timestamp') || '';
  const signature = req.get('x-courier-signature') || '';
  const secret = env.COURIER_WEBHOOK_SECRET;
  if (!secret || !rawBody) { res.status(401).json({ error: 'Courier webhook verification is unavailable' }); return; }
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds) || Math.abs(Date.now() - timestampSeconds * 1000) > 5 * 60 * 1000) {
    res.status(401).json({ error: 'Courier webhook timestamp is missing or outside the replay window' }); return;
  }
  const expected = crypto.createHmac('sha256', secret).update(timestamp + rawBody.toString('utf8')).digest('hex');
  let validSignature = false;
  try { validSignature = signature.length === expected.length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signature)); } catch { validSignature = false; }
  if (!validSignature) { res.status(401).json({ error: 'Invalid courier webhook signature' }); return; }
  let payload: unknown;
  try { payload = JSON.parse(rawBody.toString('utf8')); } catch { res.status(400).json({ error: 'Invalid courier webhook JSON' }); return; }
  const schema = z.object({
    orderId: z.string().regex(/^[a-f\d]{24}$/i),
    trackingId: z.string().trim().min(3).max(200),
    eventId: z.string().trim().min(8).max(200),
    deliveredAt: z.string().datetime({ offset: true }),
  }).strict();
  const event = schema.parse(payload);
  const duplicate = await CourierWebhookEvent.findOne({ eventId: event.eventId });
  if (duplicate) { res.status(200).json({ received: true, duplicate: true }); return; }
  try {
    const verification = await inTransaction(async (session) => {
      const recorded = await CourierWebhookEvent.findOne({ eventId: event.eventId }).session(session);
      if (recorded) return { duplicate: true, verification: null };
      const order = await Order.findById(event.orderId).session(session);
      if (!order) throw Object.assign(new Error('Order not found'), { status: 404 });
      if (order.paymentStatus !== 'paid') throw Object.assign(new Error('Only paid orders can be delivery verified'), { status: 409 });
      if (order.status === 'cancelled' || ['refunded', 'partially_refunded'].includes(order.paymentStatus) || order.disputeStatus === 'open') {
        throw Object.assign(new Error('Cancelled, refunded or disputed orders cannot be delivery verified'), { status: 409 });
      }
      const shipment = await Shipment.findOne({ order: order._id, trackingId: event.trackingId }).session(session);
      if (!shipment) throw Object.assign(new Error('Courier tracking reference does not match the shipment'), { status: 409 });
      await CourierWebhookEvent.create([{ eventId: event.eventId, order: order._id, trackingId: event.trackingId, deliveredAt: new Date(event.deliveredAt) }], { session });
      const existing = await DeliveryVerification.findOne({ order: order._id }).session(session);
      if (existing?.status === 'verified') return { duplicate: true, verification: existing };
      const result = await DeliveryVerification.findOneAndUpdate(
        { order: order._id },
        { $set: { status: 'verified', source: 'trusted_courier', trackingReference: event.trackingId, verifiedAt: new Date(event.deliveredAt), evidence: `courier-event:${event.eventId}` }, $push: { auditHistory: { action: 'courier_webhook', source: 'trusted_courier', trackingReference: event.trackingId, evidence: `courier-event:${event.eventId}`, at: new Date(event.deliveredAt) } } },
        { new: true, upsert: true, runValidators: true, session },
      );
      await Order.updateOne({ _id: order._id, status: { $ne: 'cancelled' }, paymentStatus: { $nin: ['refunded', 'partially_refunded'] }, disputeStatus: { $ne: 'open' } }, { $set: { status: 'delivered' } }, { session });
      await ensurePayoutRecord(order, session);
      return { duplicate: false, verification: result };
    });
    res.status(200).json({ received: true, ...(verification.duplicate ? { duplicate: true } : {}), ...(verification.verification ? { verification: verification.verification } : {}) });
  } catch (error) {
    if ((error as { code?: number }).code === 11000) { res.status(200).json({ received: true, duplicate: true }); return; }
    throw error;
  }
}));

const paymentWebhookSchema = z.object({
  type: z.string().min(1).max(100), event_time: z.string().datetime({ offset: true }),
  data: z.object({
    order: z.object({ order_id: z.string().min(1).max(200), order_amount: z.number().nonnegative(), order_currency: z.string().length(3) }),
    payment: z.object({ cf_payment_id: z.union([z.string(), z.number()]).transform(String), payment_status: z.enum(['SUCCESS', 'FAILED', 'USER_DROPPED', 'PENDING', 'AUTHORIZED']), payment_amount: z.number().nonnegative(), payment_currency: z.string().length(3) }),
  }),
}).passthrough();

const refundWebhookSchema = z.object({
  type: z.literal('REFUND_STATUS_WEBHOOK'),
  event_time: z.string().datetime({ offset: true }),
  data: z.object({
    refund: z.object({
      cf_refund_id: z.union([z.string(), z.number()]).transform(String),
      cf_payment_id: z.union([z.string(), z.number()]).transform(String),
      refund_id: z.string().min(1).max(200),
      order_id: z.string().min(1).max(200),
      refund_amount: z.number().nonnegative(),
      refund_currency: z.string().length(3),
      refund_status: z.enum(['SUCCESS', 'PENDING', 'PENDING_APPROVAL', 'ONHOLD', 'CANCELLED', 'REJECTED']),
    }).passthrough(),
  }),
}).passthrough();

const transactionSettlementWebhookSchema = z.object({
  type: z.enum([
    'TRANSACTION_WISE_SETTLEMENT_INITIATED',
    'TRANSACTION_WISE_SETTLEMENT_SUCCESS',
    'TRANSACTION_WISE_SETTLEMENT_FAILED',
    'TRANSACTION_WISE_SETTLEMENT_REVERSED',
  ]),
  event_time: z.string().datetime({ offset: true }),
  data: z.object({
    order: z.object({ order_id: z.string().min(1).max(200), order_amount: z.number().nonnegative(), order_currency: z.string().length(3) }),
    payment: z.object({
      cf_payment_id: z.union([z.string(), z.number()]).transform(String),
      payment_status: z.string().min(1).max(40),
      payment_amount: z.number().nonnegative(),
      payment_currency: z.string().length(3),
    }).passthrough(),
    settlement: z.object({
      settlement_id: z.union([z.string(), z.number()]).transform(String),
      status: z.enum(['INITIATED', 'SUCCESS', 'FAILED', 'REVERSED']),
      payment_amount: z.number().nonnegative(),
      settlement_amount: z.number().nonnegative(),
      amount_settled: z.number().nonnegative(),
    }).passthrough(),
  }),
}).passthrough();

paymentsRouter.post('/webhooks/cashfree', asyncHandler(async (req, res) => {
  const rawBody = (req as typeof req & { rawBody?: Buffer }).rawBody;
  const timestamp = req.get('x-webhook-timestamp') || '';
  const signature = req.get('x-webhook-signature') || '';
  const secret = env.CASHFREE_WEBHOOK_SECRET;
  if (!secret || !rawBody || !verifyCashfreeWebhook(rawBody, timestamp, signature, secret)) { res.status(401).json({ error: 'Invalid payment webhook signature' }); return; }
  let parsedJson: unknown;
  try { parsedJson = JSON.parse(rawBody.toString('utf8')); }
  catch { res.status(400).json({ error: 'Invalid webhook JSON' }); return; }
  const eventType = typeof parsedJson === 'object' && parsedJson !== null && 'type' in parsedJson && typeof parsedJson.type === 'string'
    ? parsedJson.type
    : '';
  if (eventType === 'REFUND_STATUS_WEBHOOK') {
    const event = refundWebhookSchema.parse(parsedJson);
    const refund = event.data.refund;
    const amountPaise = rupeesToPaise(refund.refund_amount);
    if (refund.refund_currency !== 'INR' || amountPaise === null) { res.status(400).json({ error: 'Invalid refund currency or amount' }); return; }
    const providerRefundStatus = refund.refund_status === 'SUCCESS' ? 'succeeded'
      : ['PENDING', 'PENDING_APPROVAL', 'ONHOLD'].includes(refund.refund_status) ? 'pending' : 'failed';
    const eventId = `cashfree-refund:${refund.cf_refund_id}:${refund.refund_status}`;
    let result: boolean | 'unknown';
    try {
      result = await applyRefundOutcome({
        refundId: refund.refund_id,
        providerRefundId: refund.cf_refund_id,
        providerOrderId: refund.order_id,
        providerPaymentId: refund.cf_payment_id,
        amountPaise,
        status: providerRefundStatus,
        eventId,
        occurredAt: new Date(event.event_time),
        source: 'webhook',
      });
    } catch (error) {
      if ((error as { code?: number }).code === 11000 && await PaymentEvent.exists({ provider: 'cashfree', providerEventId: eventId, processingStatus: 'processed' })) {
        res.status(200).json({ received: true, duplicate: true });
        return;
      }
      throw error;
    }
    if (result === 'unknown') { res.status(202).json({ received: true, ignored: true, reason: 'Refund does not match a locally initiated refund' }); return; }
    res.status(200).json({ received: true, ...(result ? { duplicate: true } : {}) });
    return;
  }
  if (eventType === 'AUTO_REFUND_STATUS_WEBHOOK') {
    res.status(202).json({ received: true, ignored: true, reason: 'Automatic refunds are not linked to a locally initiated refund request' });
    return;
  }
  if (eventType.startsWith('TRANSACTION_WISE_SETTLEMENT_')) {
    const event = transactionSettlementWebhookSchema.parse(parsedJson);
    const settlementStatus = event.type.replace('TRANSACTION_WISE_SETTLEMENT_', '');
    if (settlementStatus !== event.data.settlement.status) { res.status(409).json({ error: 'Settlement event type and provider status do not match' }); return; }
    const eventId = `cashfree-settlement:${event.data.settlement.settlement_id}:${event.type}`;
    let result: boolean;
    try {
      result = await applyTransactionSettlement(event);
    } catch (error) {
      if ((error as { code?: number }).code === 11000 && await PaymentEvent.exists({ provider: 'cashfree', providerEventId: eventId, processingStatus: 'processed' })) {
        res.status(200).json({ received: true, duplicate: true });
        return;
      }
      throw error;
    }
    res.status(200).json({ received: true, ...(result ? { duplicate: true } : {}) });
    return;
  }
  if (eventType.includes('SETTLEMENT')) {
    res.status(202).json({ received: true, ignored: true, reason: 'Settlement event does not identify a single local order and payment' });
    return;
  }
  const event = paymentWebhookSchema.parse(parsedJson);
  const { order: providerOrder, payment } = event.data;
  const amountPaise = rupeesToPaise(payment.payment_amount);
  const orderAmountPaise = rupeesToPaise(providerOrder.order_amount);
  if (providerOrder.order_currency !== 'INR' || payment.payment_currency !== 'INR' || amountPaise === null || orderAmountPaise === null) { res.status(400).json({ error: 'Invalid payment currency or amount' }); return; }
  const attempt = await PaymentAttempt.findOne({ provider: 'cashfree', providerOrderId: providerOrder.order_id });
  if (!attempt) { res.status(404).json({ error: 'Payment attempt not found' }); return; }
  if (attempt.amountPaise !== orderAmountPaise || attempt.amountPaise !== amountPaise) { res.status(409).json({ error: 'Payment amount does not match the order' }); return; }
  if (paymentProviderUnavailable()) { res.status(503).json({ error: 'Provider verification is unavailable; payment state was not changed' }); return; }
  const paymentStatus = payment.payment_status;
  let verifiedPayment;
  try { verifiedPayment = await new CashfreeSandboxProvider().fetchPayment(providerOrder.order_id, payment.cf_payment_id); }
  catch (error) {
    console.error(JSON.stringify({ event: 'cashfree_payment_verification_unavailable', attemptId: attempt.id, errorType: error instanceof Error ? error.name : 'unknown' }));
    res.status(503).json({ error: 'Payment could not be verified with Cashfree; retry the webhook' }); return;
  }
  const expectedStatus = paymentStatus === 'SUCCESS' ? 'paid' : paymentStatus === 'FAILED' || paymentStatus === 'USER_DROPPED' ? 'failed' : paymentStatus === 'AUTHORIZED' ? 'authorized' : 'pending';
  if (verifiedPayment.providerOrderId !== attempt.providerOrderId || verifiedPayment.amountPaise !== attempt.amountPaise || verifiedPayment.currency !== attempt.currency || verifiedPayment.status !== expectedStatus) { res.status(409).json({ error: 'Webhook data does not match Cashfree payment status' }); return; }
  const eventKind = paymentStatus === 'SUCCESS' ? 'payment_succeeded' : paymentStatus === 'FAILED' || paymentStatus === 'USER_DROPPED' ? 'payment_failed' : paymentStatus === 'AUTHORIZED' ? 'payment_authorized' : 'payment_pending';
  const eventKey = `cashfree:${payment.cf_payment_id}:${paymentStatus}:${event.event_time}`;
  try {
    const duplicate = await inTransaction(async (session) => {
      const eventRecord = await PaymentEvent.findOne({ provider: 'cashfree', providerEventId: eventKey }).session(session);
      if (eventRecord?.processingStatus === 'processed') return true;
      const order = await Order.findById(attempt.order).session(session);
      if (!order || order.totalPaise !== amountPaise) throw Object.assign(new Error('Local order amount does not match provider payment'), { status: 409 });
      const eventDoc = eventRecord || (await PaymentEvent.create([{ provider: 'cashfree', providerEventId: eventKey, attempt: attempt._id, order: attempt.order, kind: eventKind, amountPaise, providerReference: payment.cf_payment_id }], { session }))[0]!;
      if (paymentStatus === 'SUCCESS') {
        await PaymentAttempt.updateOne({ _id: attempt._id, status: { $nin: ['refunded', 'partially_refunded'] } }, { $set: { status: 'paid', providerPaymentId: payment.cf_payment_id, completedAt: new Date() } }, { session });
        await Order.updateOne({ _id: order._id, paymentStatus: { $nin: ['refunded', 'partially_refunded'] } }, { $set: { paymentStatus: 'paid' } }, { session });
        const financialEventId = `cashfree-payment:${payment.cf_payment_id}`;
        if (!await FinancialEvent.exists({ provider: 'cashfree', providerEventId: financialEventId }).session(session)) {
          await FinancialEvent.create([{ provider: 'cashfree', providerEventId: financialEventId, kind: 'payment_captured', order: order._id, paymentAttempt: attempt._id, seller: order.seller, currency: 'INR', amountPaise, sellerCommissionPaise: order.sellerCommissionPaise ?? order.platformCommissionPaise, buyerMarketplaceFeePaise: order.buyerMarketplaceFeePaise ?? 0, platformCommissionPaise: order.platformCommissionPaise, sellerSharePaise: order.sellerSharePaise, providerReference: payment.cf_payment_id, occurredAt: new Date(event.event_time) }], { session });
        }
      } else if (paymentStatus === 'FAILED' || paymentStatus === 'USER_DROPPED') {
        await PaymentAttempt.updateOne({ _id: attempt._id, status: { $nin: ['paid', 'refunded', 'partially_refunded'] } }, { $set: { status: 'failed', providerPaymentId: payment.cf_payment_id, completedAt: new Date() } }, { session });
        await Order.updateOne({ _id: order._id, paymentStatus: { $nin: ['paid', 'refunded', 'partially_refunded'] } }, { $set: { paymentStatus: 'failed' } }, { session });
      } else if (paymentStatus === 'AUTHORIZED') {
        await PaymentAttempt.updateOne({ _id: attempt._id, status: { $nin: ['paid', 'refunded', 'partially_refunded'] } }, { $set: { status: 'authorized', providerPaymentId: payment.cf_payment_id } }, { session });
        await Order.updateOne({ _id: order._id, paymentStatus: { $nin: ['paid', 'refunded', 'partially_refunded'] } }, { $set: { paymentStatus: 'authorized' } }, { session });
      }
      await PaymentEvent.updateOne({ _id: eventDoc._id }, { $set: { processingStatus: 'processed', processedAt: new Date() } }, { session });
      return false;
    });
    res.status(200).json({ received: true, ...(duplicate ? { duplicate: true } : {}) });
  } catch (error) {
    if ((error as { code?: number }).code === 11000 && await PaymentEvent.exists({ provider: 'cashfree', providerEventId: eventKey, processingStatus: 'processed' })) { res.status(200).json({ received: true, duplicate: true }); return; }
    throw error;
  }
}));

export type RefundOutcome = {
  refundId: string;
  providerRefundId: string;
  providerOrderId: string;
  providerPaymentId: string;
  amountPaise: number;
  status: 'pending' | 'succeeded' | 'failed';
  eventId: string;
  occurredAt: Date;
  source: 'api' | 'webhook';
};

export async function applyRefundOutcome(outcome: RefundOutcome): Promise<boolean | 'unknown'> {
  return inTransaction(async (session) => {
    const refund = await RefundAttempt.findOne({ refundId: outcome.refundId }).session(session);
    if (!refund) return 'unknown';
    const attempt = await PaymentAttempt.findById(refund.attempt).session(session);
    const order = await Order.findById(refund.order).session(session);
    if (
      !attempt || !order
      || String(order._id) !== String(refund.order)
      || String(attempt.order) !== String(order._id)
      || attempt.providerOrderId !== outcome.providerOrderId
      || attempt.providerPaymentId !== outcome.providerPaymentId
      || refund.providerPaymentId !== outcome.providerPaymentId
      || refund.amountPaise !== outcome.amountPaise
      || order.totalPaise !== attempt.amountPaise
      || order.totalPaise < outcome.amountPaise
    ) {
      throw Object.assign(new Error('Refund webhook does not match the local payment and order'), { status: 409 });
    }

    const existingEvent = await PaymentEvent.findOne({ provider: 'cashfree', providerEventId: outcome.eventId }).session(session);
    if (existingEvent?.processingStatus === 'processed') {
      if (
        String(existingEvent.order) !== String(order._id)
        || String(existingEvent.attempt) !== String(attempt._id)
        || existingEvent.amountPaise !== outcome.amountPaise
        || existingEvent.providerReference !== outcome.providerRefundId
      ) {
        throw Object.assign(new Error('Cashfree refund event reference conflicts with a previously processed event'), { status: 409 });
      }
      return true;
    }
    if (refund.providerRefundId && refund.providerRefundId !== outcome.providerRefundId) {
      throw Object.assign(new Error('Cashfree refund identifier does not match the initiated refund'), { status: 409 });
    }
    if (await RefundAttempt.exists({ _id: { $ne: refund._id }, providerRefundId: outcome.providerRefundId }).session(session)) {
      throw Object.assign(new Error('Cashfree refund identifier is already linked to a different local refund'), { status: 409 });
    }

    const eventDoc = existingEvent || (await PaymentEvent.create([{
      provider: 'cashfree',
      providerEventId: outcome.eventId,
      attempt: attempt._id,
      order: order._id,
      kind: 'refund',
      amountPaise: outcome.amountPaise,
      providerReference: outcome.providerRefundId,
    }], { session }))[0]!;

    let nextStatus = refund.status;
    if (refund.status === 'failed' && outcome.status === 'succeeded') {
      throw Object.assign(new Error('A failed refund cannot later be confirmed as successful'), { status: 409 });
    }
    if (refund.status !== 'succeeded' && !(refund.status === 'failed' && outcome.status === 'pending')) {
      nextStatus = outcome.status;
    }
    if (nextStatus === 'succeeded' && refund.status !== 'succeeded') {
      const alreadyRefunded = await RefundAttempt.aggregate<{ totalPaise: number }>([
        { $match: { attempt: attempt._id, status: 'succeeded', _id: { $ne: refund._id } } },
        { $group: { _id: null, totalPaise: { $sum: '$amountPaise' } } },
      ]).session(session);
      if ((alreadyRefunded[0]?.totalPaise ?? 0) + outcome.amountPaise > attempt.amountPaise) {
        throw Object.assign(new Error('Confirmed refunds exceed the original payment amount'), { status: 409 });
      }
    }

    if (refund.status !== nextStatus || refund.providerRefundId !== outcome.providerRefundId) {
      await RefundAttempt.updateOne(
        { _id: refund._id },
        { $set: { status: nextStatus, providerRefundId: outcome.providerRefundId, ...(nextStatus === 'succeeded' || nextStatus === 'failed' ? { completedAt: outcome.occurredAt } : {}) } },
        { session },
      );
    }
    if (refund.status !== 'failed' && nextStatus === 'failed') {
      const release = await PaymentAttempt.updateOne({
        _id: attempt._id,
        $expr: { $gte: [{ $ifNull: ['$refundCommittedPaise', 0] }, refund.amountPaise] },
      }, { $inc: { refundCommittedPaise: -refund.amountPaise } }, { session });
      if (release.modifiedCount !== 1) throw Object.assign(new Error('Refund reservation could not be released safely'), { status: 409 });
    }
    if (nextStatus === 'succeeded') {
      const totals = await RefundAttempt.aggregate<{ totalPaise: number }>([
        { $match: { attempt: attempt._id, status: 'succeeded' } },
        { $group: { _id: null, totalPaise: { $sum: '$amountPaise' } } },
      ]).session(session);
      const refundedAmountPaise = totals[0]?.totalPaise ?? 0;
      if (!['paid', 'partially_refunded', 'refunded'].includes(order.paymentStatus)) {
        throw Object.assign(new Error('Order is not in a refundable paid state'), { status: 409 });
      }
      await PaymentAttempt.updateOne(
        { _id: attempt._id, status: { $in: ['paid', 'partially_refunded', 'refunded'] } },
        { $set: { status: refundedAmountPaise >= attempt.amountPaise ? 'refunded' : 'partially_refunded' } },
        { session },
      );
      await Order.updateOne(
        { _id: order._id, paymentStatus: { $in: ['paid', 'partially_refunded', 'refunded'] } },
        { $set: { paymentStatus: refundedAmountPaise >= order.totalPaise ? 'refunded' : 'partially_refunded' } },
        { session },
      );

      const financialEventId = `cashfree-refund:${refund.refundId}`;
      const financialEvent = await FinancialEvent.findOne({ provider: 'cashfree', providerEventId: financialEventId }).session(session);
      if (financialEvent) {
        if (financialEvent.amountPaise !== outcome.amountPaise || String(financialEvent.order) !== String(order._id)) {
          throw Object.assign(new Error('Cashfree refund conflicts with an existing financial event'), { status: 409 });
        }
      } else {
        await FinancialEvent.create([{
          provider: 'cashfree',
          providerEventId: financialEventId,
          kind: 'refund_succeeded',
          order: order._id,
          paymentAttempt: attempt._id,
          seller: order.seller,
          currency: attempt.currency,
          amountPaise: outcome.amountPaise,
          sellerCommissionPaise: order.sellerCommissionPaise ?? order.platformCommissionPaise,
          buyerMarketplaceFeePaise: order.buyerMarketplaceFeePaise ?? 0,
          platformCommissionPaise: order.platformCommissionPaise,
          sellerSharePaise: order.sellerSharePaise,
          providerReference: outcome.providerRefundId,
          occurredAt: outcome.occurredAt,
        }], { session });
      }

      const payout = await Payout.findOne({ order: order._id }).session(session);
      if (payout?.status === 'paid') {
        const idempotencyKey = `cashfree-refund-adjustment:${refund.refundId}`;
        const existingAdjustment = await PayoutAdjustment.findOne({ idempotencyKey }).session(session);
        if (!existingAdjustment) {
          const numerator = BigInt(outcome.amountPaise) * BigInt(payout.sellerNetPaise);
          const denominator = BigInt(order.totalPaise);
          const recoveryObligationPaise = denominator > 0n ? Number((numerator + denominator / 2n) / denominator) : 0;
          try {
            await PayoutAdjustment.create([{
              order: order._id,
              payout: payout._id,
              seller: order.seller,
              refundAmountPaise: outcome.amountPaise,
              originalSellerNetPaise: payout.sellerNetPaise,
              recoveryObligationPaise,
              idempotencyKey,
              source: outcome.source === 'api' ? 'cashfree_provider' : 'cashfree_webhook',
              reason: `Cashfree confirmed refund ${refund.refundId}`,
            }], { session });
          } catch (error) {
            if ((error as { code?: number }).code !== 11000) throw error;
            const racedAdjustment = await PayoutAdjustment.findOne({ idempotencyKey }).session(session);
            if (!racedAdjustment) throw error;
          }
        }
      }
    }

    await PaymentEvent.updateOne({ _id: eventDoc._id }, { $set: { processingStatus: 'processed', processedAt: new Date() } }, { session });
    return false;
  });
}

type TransactionSettlementEvent = z.infer<typeof transactionSettlementWebhookSchema>;

async function applyTransactionSettlement(event: TransactionSettlementEvent): Promise<boolean> {
  const { order: providerOrder, payment, settlement } = event.data;
  const orderAmountPaise = rupeesToPaise(providerOrder.order_amount);
  const paymentAmountPaise = rupeesToPaise(payment.payment_amount);
  const settlementPaymentPaise = rupeesToPaise(settlement.payment_amount);
  const settlementAmountPaise = rupeesToPaise(settlement.settlement_amount);
  const amountSettledPaise = rupeesToPaise(settlement.amount_settled);
  if (
    providerOrder.order_currency !== 'INR'
    || payment.payment_currency !== 'INR'
    || orderAmountPaise === null
    || paymentAmountPaise === null
    || settlementPaymentPaise === null
    || settlementAmountPaise === null
    || amountSettledPaise === null
    || settlementAmountPaise !== amountSettledPaise
    || settlementAmountPaise > paymentAmountPaise
  ) {
    throw Object.assign(new Error('Settlement webhook contains an invalid currency or amount'), { status: 400 });
  }
  const eventId = `cashfree-settlement:${settlement.settlement_id}:${event.type}`;
  return inTransaction(async (session) => {
    const attempt = await PaymentAttempt.findOne({ provider: 'cashfree', providerOrderId: providerOrder.order_id }).session(session);
    const order = attempt ? await Order.findById(attempt.order).session(session) : null;
    if (
      !attempt || !order
      || String(order._id) !== String(attempt.order)
      || order.totalPaise !== attempt.amountPaise
      || orderAmountPaise !== attempt.amountPaise
      || paymentAmountPaise !== attempt.amountPaise
      || settlementPaymentPaise !== attempt.amountPaise
      || payment.cf_payment_id !== attempt.providerPaymentId
      || !['paid', 'partially_refunded', 'refunded'].includes(attempt.status)
      || !['paid', 'partially_refunded', 'refunded'].includes(order.paymentStatus)
    ) {
      throw Object.assign(new Error('Settlement webhook does not match a confirmed local payment and order'), { status: 409 });
    }

    const existingEvent = await PaymentEvent.findOne({ provider: 'cashfree', providerEventId: eventId }).session(session);
    if (existingEvent?.processingStatus === 'processed') {
      if (
        String(existingEvent.order) !== String(order._id)
        || String(existingEvent.attempt) !== String(attempt._id)
        || existingEvent.amountPaise !== settlementAmountPaise
        || existingEvent.providerReference !== settlement.settlement_id
      ) {
        throw Object.assign(new Error('Cashfree settlement conflicts with a previously processed event'), { status: 409 });
      }
      return true;
    }
    const capture = await FinancialEvent.findOne({
      provider: 'cashfree',
      providerEventId: `cashfree-payment:${attempt.providerPaymentId}`,
      kind: 'payment_captured',
      order: order._id,
      paymentAttempt: attempt._id,
      amountPaise: attempt.amountPaise,
    }).session(session);
    if (!capture) throw Object.assign(new Error('Settlement has no matching captured-payment ledger event'), { status: 409 });

    const payout = await Payout.findOne({ order: order._id }).session(session);
    if (payout && (String(payout.seller) !== String(order.seller) || payout.sellerNetPaise !== order.sellerSharePaise)) {
      throw Object.assign(new Error('Settlement does not match the local seller payout ledger'), { status: 409 });
    }
    const eventDoc = existingEvent || (await PaymentEvent.create([{
      provider: 'cashfree',
      providerEventId: eventId,
      attempt: attempt._id,
      order: order._id,
      kind: 'settlement',
      amountPaise: settlementAmountPaise,
      providerReference: settlement.settlement_id,
    }], { session }))[0]!;

    if (event.type === 'TRANSACTION_WISE_SETTLEMENT_REVERSED') {
      const priorSettlement = await FinancialEvent.findOne({
        provider: 'cashfree',
        providerEventId: `cashfree-settlement:${settlement.settlement_id}:TRANSACTION_WISE_SETTLEMENT_SUCCESS`,
        kind: 'settlement_confirmed',
        order: order._id,
      }).session(session);
      if (!priorSettlement) throw Object.assign(new Error('Settlement reversal has no matching successful settlement'), { status: 409 });
    }
    if (event.type === 'TRANSACTION_WISE_SETTLEMENT_SUCCESS' || event.type === 'TRANSACTION_WISE_SETTLEMENT_REVERSED') {
      const kind = event.type === 'TRANSACTION_WISE_SETTLEMENT_SUCCESS' ? 'settlement_confirmed' : 'settlement_reversed';
      const financialEvent = await FinancialEvent.findOne({ provider: 'cashfree', providerEventId: eventId }).session(session);
      if (financialEvent) {
        if (financialEvent.kind !== kind || financialEvent.amountPaise !== settlementAmountPaise || String(financialEvent.order) !== String(order._id)) {
          throw Object.assign(new Error('Cashfree settlement conflicts with an existing financial event'), { status: 409 });
        }
      } else {
        await FinancialEvent.create([{
          provider: 'cashfree',
          providerEventId: eventId,
          kind,
          order: order._id,
          paymentAttempt: attempt._id,
          ...(payout ? { payout: payout._id } : {}),
          seller: order.seller,
          currency: attempt.currency,
          amountPaise: settlementAmountPaise,
          sellerCommissionPaise: order.sellerCommissionPaise ?? order.platformCommissionPaise,
          buyerMarketplaceFeePaise: order.buyerMarketplaceFeePaise ?? 0,
          platformCommissionPaise: order.platformCommissionPaise,
          sellerSharePaise: order.sellerSharePaise,
          providerReference: settlement.settlement_id,
          occurredAt: new Date(event.event_time),
        }], { session });
      }
    }
    await PaymentEvent.updateOne({ _id: eventDoc._id }, { $set: { processingStatus: 'processed', processedAt: new Date() } }, { session });
    return false;
  });
}

function rupeesToPaise(value: number): number | null {
  const paise = Math.round(value * 100);
  return Number.isFinite(value) && Number.isSafeInteger(paise) && Math.abs(value * 100 - paise) < 0.000001 ? paise : null;
}
