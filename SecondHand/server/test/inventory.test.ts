import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { PaymentAttempt } from '../src/models/PaymentAttempt.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { assertReplicaSetTransactions, inTransaction, recoverExpiredReservations, releaseExpiredReservation } from '../src/orders/inventory.js';
import { ATLAS_TEST_DATABASE_NAME, connectAtlasTestDatabase } from '../src/db/testDatabase.js';

beforeAll(async () => {
  await connectAtlasTestDatabase(process.env.MONGODB_TEST_URI, process.env.MONGODB_URI);
});
afterEach(async () => {
  if (mongoose.connection.name !== ATLAS_TEST_DATABASE_NAME) throw new Error('Refusing test cleanup outside gosh_marketplace_test');
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
});
afterAll(async () => { await mongoose.disconnect(); });

describe('inventory transaction guard', () => {
  it('requires the Atlas test deployment to support replica-set transactions', async () => {
    await expect(assertReplicaSetTransactions()).resolves.toBeUndefined();
  });

  it('rolls stock changes back on transaction failure and releases an expired reservation exactly once', async () => {
    const seller = new mongoose.Types.ObjectId();
    const product = await Product.create({ seller, title: 'Recovery test skirt', description: 'A recovery test listing with a detailed enough description.', category: 'womens', size: 'S', condition: 'excellent', pricePaise: 12000, inventory: 1, status: 'approved' });
    await expect(inTransaction(async (session) => {
      await Product.updateOne({ _id: product._id }, { $inc: { inventory: -1 } }, { session });
      throw new Error('injected failure after reservation');
    })).rejects.toThrow('injected failure after reservation');
    expect((await Product.findById(product._id))?.inventory).toBe(1);

    await Product.updateOne({ _id: product._id }, { $inc: { inventory: -1 } });
    const order = await makeExpiredOrder(product._id, seller);
    const results = await Promise.all([releaseExpiredReservation(order._id), releaseExpiredReservation(order._id)]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await Product.findById(product._id))?.inventory).toBe(1);
    expect((await Order.findById(order._id))?.inventoryReleasedAt).toBeInstanceOf(Date);
    expect(await releaseExpiredReservation(order._id)).toBe(false);
  });

  it('expires only eligible reservations and tolerates concurrent worker runs', async () => {
    const seller = new mongoose.Types.ObjectId();
    const expiredProduct = await reservedProduct(seller, 'Expired product jacket');
    const recentProduct = await reservedProduct(seller, 'Recent product jacket');
    const pendingProduct = await reservedProduct(seller, 'Pending payment jacket');
    const now = new Date();
    const expired = await makeExpiredOrder(expiredProduct._id, seller, new Date(now.getTime() - 1000));
    const recent = await makeExpiredOrder(recentProduct._id, seller, new Date(now.getTime() + 60_000));
    const awaitingProvider = await makeExpiredOrder(pendingProduct._id, seller, new Date(now.getTime() - 1000));
    await PaymentAttempt.create({
      order: awaitingProvider._id,
      buyer: awaitingProvider.buyer,
      provider: 'cashfree',
      idempotencyKey: 'expiry-pending-payment',
      amountPaise: awaitingProvider.totalPaise,
      currency: 'INR',
      providerOrderId: `expiry-${new mongoose.Types.ObjectId()}`,
      status: 'pending',
      expiresAt: awaitingProvider.reservationExpiresAt,
    });

    const runs = await Promise.all([
      recoverExpiredReservations(100, now),
      recoverExpiredReservations(100, now),
    ]);

    expect(runs.reduce((sum, result) => sum + result.released, 0)).toBe(1);
    expect(runs.reduce((sum, result) => sum + result.awaitingProvider, 0)).toBe(2);
    expect((await Product.findById(expiredProduct._id))?.inventory).toBe(1);
    expect((await Product.findById(recentProduct._id))?.inventory).toBe(0);
    expect((await Product.findById(pendingProduct._id))?.inventory).toBe(0);
    expect((await Order.findById(recent._id))?.inventoryReleasedAt).toBeNull();
    expect((await Order.findById(awaitingProvider._id))?.inventoryReleasedAt).toBeNull();
    expect((await Order.findById(expired._id))?.paymentStatus).toBe('expired');
    expect(await recoverExpiredReservations(100, now)).toMatchObject({ examined: 1, released: 0, awaitingProvider: 1 });
    expect((await Product.findById(expiredProduct._id))?.inventory).toBe(1);
  });

  it('rolls back a partially restored expired order and safely retries after repair', async () => {
    const seller = new mongoose.Types.ObjectId();
    const first = await reservedProduct(seller, 'Rollback first jacket');
    const missingProductId = new mongoose.Types.ObjectId();
    const now = new Date();
    const order = await Order.create({
      orderNumber: `GSH-${new mongoose.Types.ObjectId().toString()}`,
      buyer: new mongoose.Types.ObjectId(),
      seller,
      idempotencyKey: 'expiry-rollback-0001',
      requestHash: 'test-hash',
      items: [
        { product: first._id, title: first.title, quantity: 1, unitPricePaise: 12000 },
        { product: missingProductId, title: 'Missing jacket', quantity: 1, unitPricePaise: 12000 },
      ],
      itemSubtotalPaise: 24000,
      shippingPaise: 0,
      discountsPaise: 0,
      taxesPaise: 0,
      totalPaise: 24000,
      commissionRateBps: 500,
      commissionBasisPaise: 24000,
      sellerCommissionPaise: 1200,
      buyerMarketplaceFeePaise: 0,
      platformCommissionPaise: 1200,
      sellerSharePaise: 22800,
      reservationExpiresAt: new Date(now.getTime() - 1000),
    });

    await expect(recoverExpiredReservations(100, now)).rejects.toThrow(/Missing product while releasing reservation/);
    expect((await Product.findById(first._id))?.inventory).toBe(0);
    expect((await Order.findById(order._id))?.inventoryReleasedAt).toBeNull();
    expect((await Order.findById(order._id))?.status).toBe('pending_fulfillment');

    const second = await Product.create({
      _id: missingProductId,
      seller,
      title: 'Missing jacket',
      description: 'A repaired listing for inventory recovery retry.',
      category: 'womens',
      size: 'M',
      condition: 'excellent',
      pricePaise: 12000,
      inventory: 1,
      status: 'approved',
    });
    await Product.updateOne({ _id: second._id }, { $inc: { inventory: -1 } });
    expect(await recoverExpiredReservations(100, now)).toMatchObject({ examined: 1, released: 1, awaitingProvider: 0 });
    expect((await Product.findById(first._id))?.inventory).toBe(1);
    expect((await Product.findById(second._id))?.inventory).toBe(1);
    expect((await Order.findById(order._id))?.inventoryReleasedAt).toBeInstanceOf(Date);
  });
});

async function reservedProduct(seller: mongoose.Types.ObjectId, title: string) {
  const product = await Product.create({ seller, title, description: 'A recovery test listing with a detailed enough description.', category: 'womens', size: 'M', condition: 'excellent', pricePaise: 12000, inventory: 1, status: 'approved' });
  await Product.updateOne({ _id: product._id }, { $inc: { inventory: -1 } });
  return product;
}

async function makeExpiredOrder(productId: mongoose.Types.ObjectId, seller: mongoose.Types.ObjectId, reservationExpiresAt = new Date(Date.now() - 1000)) {
  const product = await Product.findById(productId);
  return Order.create({ orderNumber: `GSH-${new mongoose.Types.ObjectId().toString()}`, buyer: new mongoose.Types.ObjectId(), seller, idempotencyKey: `expiry-${new mongoose.Types.ObjectId()}`, requestHash: 'test-hash', items: [{ product: productId, title: product?.title ?? 'Recovery test skirt', quantity: 1, unitPricePaise: 12000 }], itemSubtotalPaise: 12000, shippingPaise: 0, discountsPaise: 0, taxesPaise: 0, totalPaise: 12000, commissionRateBps: 500, commissionBasisPaise: 12000, sellerCommissionPaise: 600, buyerMarketplaceFeePaise: 0, platformCommissionPaise: 600, sellerSharePaise: 11400, reservationExpiresAt });
}
