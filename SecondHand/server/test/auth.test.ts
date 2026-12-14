import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { app } from '../src/app.js';
import { User } from '../src/models/User.js';
import { AccountToken } from '../src/models/AccountToken.js';
import { AccountLifecycleEvent } from '../src/models/AccountLifecycleEvent.js';
import { SellerProfile } from '../src/models/SellerProfile.js';
import { Product } from '../src/models/Product.js';
import { Order } from '../src/models/Order.js';
import { Payout } from '../src/models/Payout.js';
import { PayoutAdjustment } from '../src/models/PayoutAdjustment.js';
import { getSessionCookieOptions } from '../src/routes/auth.js';
import { accountEmailTransport } from '../src/services/accountEmail.js';
import { env } from '../src/config/env.js';

let mongo: MongoMemoryReplSet;
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
});
beforeEach(() => { vi.spyOn(accountEmailTransport, 'send').mockResolvedValue(); });
afterEach(async () => { vi.restoreAllMocks(); await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({}))); });
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });

const apiPost = (path: string) => request(app).post(path).set('Origin', 'http://localhost:3000');
const apiPatch = (path: string) => request(app).patch(path).set('Origin', 'http://localhost:3000');
const apiDelete = (path: string) => request(app).delete(path).set('Origin', 'http://localhost:3000');
const applicationBody = {
  displayName: 'Asha’s Closet',
  legalName: 'Asha Rao',
  address: { line1: '12 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
  agreementAccepted: true,
};

describe('authentication', () => {
  it('registers a user with a hashed password and buyer defaults', async () => {
    const response = await apiPost('/api/v1/auth/register').send({ name: 'Asha Rao', email: 'ASHA@example.com', password: 'secure-password-123' });
    expect(response.status).toBe(201);
    expect(response.body.verificationEmailSent).toBe(true);
    expect(response.body.user).toMatchObject({ name: 'Asha Rao', email: 'asha@example.com', role: 'buyer', status: 'active', emailVerified: false, phoneVerified: false });
    const cookie = response.headers['set-cookie'][0] as string;
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).toContain('Max-Age=604800');
    const token = cookie.match(/gosh_session=([^;]+)/)?.[1];
    const claims = token ? jwt.decode(token) as { iat: number; exp: number } : undefined;
    expect(claims && claims.exp - claims.iat).toBe(7 * 24 * 60 * 60);
    const stored = await User.findOne({ email: 'asha@example.com' }).select('+passwordHash');
    expect(stored?.passwordHash).not.toBe('secure-password-123');
  });

  it('ignores attempted admin role assignment at registration', async () => {
    const response = await apiPost('/api/v1/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'secure-password-123', role: 'admin' });
    expect(response.status).toBe(201);
    expect(response.body.user.role).toBe('buyer');
  });

  it('rejects unsafe requests without the configured origin', async () => {
    const response = await request(app).post('/api/v1/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'secure-password-123' });
    expect(response.status).toBe(403);
  });

  it('logs in and rejects invalid credentials', async () => {
    await apiPost('/api/v1/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'secure-password-123' });
    const ok = await apiPost('/api/v1/auth/login').send({ email: 'ASHA@example.com', password: 'secure-password-123' });
    const bad = await apiPost('/api/v1/auth/login').send({ email: 'asha@example.com', password: 'incorrect-password' });
    expect(ok.status).toBe(200);
    expect(ok.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(bad.status).toBe(401);
    expect(bad.body.error).toBe('Invalid email or password');
  });

  it('persists a production login session with SameSite=None and Secure cookies', async () => {
    const options = getSessionCookieOptions('production', true);
    expect(options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'none', path: '/' });
  });

  it('distinguishes missing and invalid login fields', async () => {
    expect((await apiPost('/api/v1/auth/login').send({ password: 'x' })).status).toBe(400);
    expect((await apiPost('/api/v1/auth/login').send({ email: 'valid@example.com' })).status).toBe(400);
    expect((await apiPost('/api/v1/auth/login').send({ email: 'not-an-email', password: 'x' })).status).toBe(400);
    expect((await apiPost('/api/v1/auth/login').send({ email: 'valid@example.com', password: 'x', unexpected: true })).status).toBe(400);
  });

  it('rejects unknown login users with a non-disclosing credential error', async () => {
    const unknown = await apiPost('/api/v1/auth/login').send({ email: 'unknown@example.com', password: 'secure-password-123' });
    expect(unknown.status).toBe(401);
    expect(unknown.body.error).toBe('Invalid email or password');
  });

  it('allows login cookies for the configured frontend origin', async () => {
    await apiPost('/api/v1/auth/register').send({ name: 'Cors User', email: 'cors@example.com', password: 'secure-password-123' });
    const response = await request(app).post('/api/v1/auth/login').set('Origin', 'http://localhost:3000').send({ email: 'cors@example.com', password: 'secure-password-123' });
    expect(response.status).toBe(200);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('allows login passwords shorter than the registration minimum', async () => {
    const user = await User.create({
      name: 'Short Password User',
      email: 'short-password@example.com',
      passwordHash: await bcrypt.hash('short1', 4),
      role: 'buyer',
    });
    const response = await apiPost('/api/v1/auth/login').send({ email: 'SHORT-PASSWORD@example.com', password: 'short1' });
    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({ id: user.id, email: 'short-password@example.com', role: 'buyer' });
    expect(response.headers['set-cookie'][0]).toContain('gosh_session=');
  });

  it('requires authentication for current user and returns the signed-in user', async () => {
    const anon = await request(app).get('/api/v1/users/me');
    expect(anon.status).toBe(401);
    const registered = await apiPost('/api/v1/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'secure-password-123' });
    const me = await request(app).get('/api/v1/users/me').set('Cookie', registered.headers['set-cookie']);
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('asha@example.com');
  });

  it('updates the authenticated display name after trimming without invalidating the session', async () => {
    const registered = await register('profile-name@example.com');
    const updated = await apiPatch('/api/v1/auth/profile')
      .set('Cookie', registered.cookie)
      .send({ name: '  Asha Rao  ' });

    expect(updated.status).toBe(200);
    expect(updated.body.user).toMatchObject({ id: registered.user.id, name: 'Asha Rao', email: 'profile-name@example.com' });
    const me = await request(app).get('/api/v1/auth/me').set('Cookie', registered.cookie);
    expect(me.status).toBe(200);
    expect(me.body.user.name).toBe('Asha Rao');
  });

  it('requires authentication and enforces the display-name length and payload shape', async () => {
    const anonymous = await apiPatch('/api/v1/auth/profile').send({ name: 'Asha Rao' });
    const registered = await register('profile-validation@example.com');
    const tooShort = await apiPatch('/api/v1/auth/profile').set('Cookie', registered.cookie).send({ name: ' A ' });
    const tooLong = await apiPatch('/api/v1/auth/profile').set('Cookie', registered.cookie).send({ name: 'A'.repeat(61) });
    const extraField = await apiPatch('/api/v1/auth/profile').set('Cookie', registered.cookie).send({ name: 'Asha Rao', role: 'admin' });

    expect(anonymous.status).toBe(401);
    expect(tooShort.status).toBe(400);
    expect(tooLong.status).toBe(400);
    expect(extraField.status).toBe(400);
    expect((await User.findById(registered.user.id))?.name).toBe('Test Applicant');
  });

  it('rejects duplicate registrations', async () => {
    await apiPost('/api/v1/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'secure-password-123' });
    const duplicate = await apiPost('/api/v1/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'secure-password-123' });
    expect(duplicate.status).toBe(409);
  });

  it('logs out, clears the cookie, and invalidates the session token', async () => {
    const registered = await apiPost('/api/v1/auth/register').send({ name: 'Asha Rao', email: 'asha@example.com', password: 'secure-password-123' });
    const cookie = registered.headers['set-cookie'] as string;
    const response = await apiPost('/api/v1/auth/logout').set('Cookie', cookie);
    expect(response.status).toBe(204);
    expect(response.headers['set-cookie'][0]).toContain('Expires=Thu, 01 Jan 1970');
    const oldSession = await request(app).get('/api/v1/users/me').set('Cookie', cookie);
    expect(oldSession.status).toBe(401);
  });

  it('verifies an email once and invalidates the pre-verification session', async () => {
    const registered = await register('verify@example.com');
    const token = emailToken('Verify your GOSH email');
    const stored = await AccountToken.collection.findOne({ user: new mongoose.Types.ObjectId(registered.user.id), purpose: 'email_verification' });
    expect(stored?.tokenHash).not.toBe(token);

    const verified = await apiPost('/api/v1/auth/verify-email').send({ token });
    expect(verified.status).toBe(200);
    expect(verified.body.user.emailVerified).toBe(true);
    expect((await User.findById(registered.user.id))?.emailVerifiedAt).toBeInstanceOf(Date);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', registered.cookie)).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', verified.headers['set-cookie'] as string)).status).toBe(200);
    expect((await apiPost('/api/v1/auth/verify-email').send({ token })).status).toBe(400);
    expect(await AccountLifecycleEvent.countDocuments({ user: registered.user.id, action: 'email_verified' })).toBe(1);
  });

  it('rejects invalid tokens, expires verification tokens, and enforces attempt limits', async () => {
    const registered = await register('verify-expired@example.com');
    const token = emailToken('Verify your GOSH email');
    expect((await apiPost('/api/v1/auth/verify-email').send({ token: 'A'.repeat(43) })).status).toBe(400);
    await AccountToken.updateOne(
      { user: registered.user.id, purpose: 'email_verification' },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await apiPost('/api/v1/auth/verify-email').send({ token })).status).toBe(400);
    }
    const stored = await AccountToken.findOne({ user: registered.user.id, purpose: 'email_verification' });
    expect(stored?.attempts).toBe(5);
    await AccountToken.updateOne({ _id: stored?._id }, { $set: { expiresAt: new Date(Date.now() + 60_000) } });
    expect((await apiPost('/api/v1/auth/verify-email').send({ token })).status).toBe(400);
    expect((await User.findById(registered.user.id))?.emailVerified).toBe(false);
  });

  it('resends verification instructions with a cooldown and a generic response', async () => {
    const registered = await register('resend@example.com');
    await AccountToken.updateOne(
      { user: registered.user.id, purpose: 'email_verification' },
      { $set: { createdAt: new Date(Date.now() - 61_000) } },
    );
    const response = await apiPost('/api/v1/auth/resend-verification').set('Cookie', registered.cookie).send({});
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'sent', cooldownSeconds: 60 });
    expect(vi.mocked(accountEmailTransport.send).mock.calls).toHaveLength(2);
    const cooldown = await apiPost('/api/v1/auth/resend-verification').set('Cookie', registered.cookie).send({});
    expect(cooldown.status).toBe(429);
    expect(cooldown.body.retryAfterSeconds).toBe(60);
  });

  it('reports signup email delivery failure without leaking the token and permits a resend', async () => {
    const send = vi.mocked(accountEmailTransport.send);
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    send.mockRejectedValueOnce(Object.assign(new Error('private SMTP details'), { code: 'ETIMEDOUT' }));
    const registered = await apiPost('/api/v1/auth/register').send({ name: 'Retry Email', email: 'email-retry@example.com', password: 'secure-password-123' });
    expect(registered.status).toBe(201);
    expect(registered.body.verificationEmailSent).toBe(false);
    expect(await AccountToken.countDocuments({ purpose: 'email_verification' })).toBe(0);
    expect(await AccountLifecycleEvent.countDocuments({ action: 'email_delivery_failed' })).toBe(1);
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain('private SMTP details');
    const resent = await apiPost('/api/v1/auth/resend-verification').set('Cookie', registered.headers['set-cookie'] as string).send({});
    expect(resent.status).toBe(200);
    expect(await AccountToken.countDocuments({ purpose: 'email_verification' })).toBe(1);
  });

  it('returns the same password-reset response for known and unknown accounts', async () => {
    const registered = await register('forgot@example.com');
    await User.updateOne({ _id: registered.user.id }, { $set: { emailVerified: true } });
    const known = await apiPost('/api/v1/auth/forgot-password').send({ email: 'forgot@example.com' });
    const unknown = await apiPost('/api/v1/auth/forgot-password').send({ email: 'missing@example.com' });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
    expect(vi.mocked(accountEmailTransport.send).mock.calls).toHaveLength(2);
  });

  it('resets a password once, invalidates existing sessions, and permits login only with the new password', async () => {
    const registered = await register('reset@example.com');
    await User.updateOne({ _id: registered.user.id }, { $set: { emailVerified: true } });
    await apiPost('/api/v1/auth/forgot-password').send({ email: 'reset@example.com' });
    const token = emailToken('Reset your GOSH password');
    const reset = await apiPost('/api/v1/auth/reset-password').send({ token, password: 'new-secure-password-456' });
    expect(reset.status).toBe(200);
    expect(reset.headers['set-cookie'][0]).toContain('Expires=Thu, 01 Jan 1970');
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', registered.cookie)).status).toBe(401);
    expect((await apiPost('/api/v1/auth/login').send({ email: 'reset@example.com', password: 'secure-password-123' })).status).toBe(401);
    expect((await apiPost('/api/v1/auth/login').send({ email: 'reset@example.com', password: 'new-secure-password-456' })).status).toBe(200);
    expect((await apiPost('/api/v1/auth/reset-password').send({ token, password: 'another-secure-password-789' })).status).toBe(400);
    expect((await User.findById(registered.user.id).select('+sessionVersion'))?.sessionVersion).toBe(1);
    expect(await AccountLifecycleEvent.countDocuments({ user: registered.user.id, action: 'password_reset' })).toBe(1);
  });

  it('rejects expired password reset tokens without changing the existing password', async () => {
    const registered = await register('reset-expired@example.com');
    await User.updateOne({ _id: registered.user.id }, { $set: { emailVerified: true } });
    await apiPost('/api/v1/auth/forgot-password').send({ email: 'reset-expired@example.com' });
    const token = emailToken('Reset your GOSH password');
    await AccountToken.updateOne(
      { user: registered.user.id, purpose: 'password_reset' },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    expect((await apiPost('/api/v1/auth/reset-password').send({ token, password: 'new-secure-password-456' })).status).toBe(410);
    expect((await apiPost('/api/v1/auth/login').send({ email: 'reset-expired@example.com', password: 'secure-password-123' })).status).toBe(200);
  });

  it('blocks account closure while buyer or seller orders remain unresolved', async () => {
    const registered = await register('close-order@example.com');
    await createClosureOrder(registered.user.id, new mongoose.Types.ObjectId().toString());
    const badPhrase = await apiDelete('/api/v1/auth/me').set('Cookie', registered.cookie).send({ confirmationPhrase: 'close my account' });
    expect(badPhrase.status).toBe(400);
    const response = await apiDelete('/api/v1/auth/me').set('Cookie', registered.cookie).send({ confirmationPhrase: 'CLOSE MY ACCOUNT' });
    expect(response.status).toBe(409);
    expect(response.body.blockers).toContain('Resolve active orders, payment holds, or open disputes before closing your account.');
    expect((await User.findById(registered.user.id))?.status).toBe('active');
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', registered.cookie)).status).toBe(200);
  });

  it('blocks account closure while payouts or payout adjustments remain unresolved', async () => {
    const registered = await register('close-payout@example.com');
    await User.updateOne({ _id: registered.user.id }, { $set: { role: 'seller' } });
    await Payout.create({
      order: new mongoose.Types.ObjectId(),
      seller: registered.user.id,
      productSubtotalPaise: 10000,
      commissionRateBps: 500,
      commissionAmountPaise: 500,
      sellerNetPaise: 9500,
      status: 'processing',
      idempotencyKey: 'close-active-payout-0001',
      providerName: 'disabled',
    });

    const response = await apiDelete('/api/v1/auth/me').set('Cookie', registered.cookie).send({ confirmationPhrase: 'CLOSE MY ACCOUNT' });
    expect(response.status).toBe(409);
    expect(response.body.blockers).toContain('Resolve pending or failed payouts before closing your account.');
    expect((await User.findById(registered.user.id))?.status).toBe('active');
  });

  it('prevents administrator self-closure', async () => {
    const cookie = await createAdmin('close-admin@example.com');
    const response = await apiDelete('/api/v1/auth/me').set('Cookie', cookie).send({ confirmationPhrase: 'CLOSE MY ACCOUNT' });
    expect(response.status).toBe(403);
    expect((await User.findOne({ email: 'close-admin@example.com' }))?.status).toBe('active');
  });

  it('blocks account closure while the seller has approved or pending listings', async () => {
    const registered = await register('close-listing@example.com');
    await User.updateOne({ _id: registered.user.id }, { $set: { role: 'seller' } });
    await Product.create({ seller: registered.user.id, title: 'Active listing', description: 'An active seller listing.', category: 'tops', size: 'M', condition: 'excellent', pricePaise: 10000, status: 'pending_review' });

    const response = await apiDelete('/api/v1/auth/me').set('Cookie', registered.cookie).send({ confirmationPhrase: 'CLOSE MY ACCOUNT' });
    expect(response.status).toBe(409);
    expect(response.body.blockers).toContain('Remove or resolve active and pending seller listings before closing your account.');
    expect((await User.findById(registered.user.id))?.status).toBe('active');
  });

  it('blocks closure for open payout adjustments and unsettled delivered seller orders', async () => {
    const registered = await register('close-adjustment@example.com');
    await User.updateOne({ _id: registered.user.id }, { $set: { role: 'seller' } });
    const payout = await Payout.create({
      order: new mongoose.Types.ObjectId(),
      seller: registered.user.id,
      productSubtotalPaise: 10000,
      commissionRateBps: 500,
      commissionAmountPaise: 500,
      sellerNetPaise: 9500,
      status: 'paid',
      idempotencyKey: 'close-paid-payout-0001',
      providerName: 'mock',
    });
    await PayoutAdjustment.create({
      order: payout.order,
      payout: payout._id,
      seller: registered.user.id,
      refundAmountPaise: 1000,
      originalSellerNetPaise: 9500,
      recoveryObligationPaise: 950,
      idempotencyKey: 'close-open-adjustment-0001',
      reason: 'Open refund accounting adjustment',
      recordedBy: new mongoose.Types.ObjectId(),
    });
    const adjustmentBlock = await apiDelete('/api/v1/auth/me').set('Cookie', registered.cookie).send({ confirmationPhrase: 'CLOSE MY ACCOUNT' });
    expect(adjustmentBlock.status).toBe(409);

    await PayoutAdjustment.deleteMany({ seller: registered.user.id });
    await Payout.deleteMany({ seller: registered.user.id });
    await createClosureOrder(new mongoose.Types.ObjectId().toString(), registered.user.id, 'delivered', 'paid');
    const payoutBlock = await apiDelete('/api/v1/auth/me').set('Cookie', registered.cookie).send({ confirmationPhrase: 'CLOSE MY ACCOUNT' });
    expect(payoutBlock.status).toBe(409);
  });

  it('closes and anonymizes an account, seller profile, tokens, and prior sessions', async () => {
    const registered = await register('close-success@example.com');
    await User.updateOne({ _id: registered.user.id }, { $set: { role: 'seller', phone: '9876543210' } });
    await createApprovedSellerProfile(registered.user.id);
    const response = await apiDelete('/api/v1/auth/me').set('Cookie', registered.cookie).send({ confirmationPhrase: 'CLOSE MY ACCOUNT' });
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'closed', message: expect.any(String) });
    const closed = await User.findById(registered.user.id).select('+sessionVersion');
    expect(closed).toMatchObject({ name: 'Closed account', role: 'seller', status: 'closed', emailVerified: false, phoneVerified: false, sessionVersion: 1 });
    expect(closed?.email).toContain('@accounts.invalid');
    expect(closed?.closedAt).toBeInstanceOf(Date);
    expect(closed?.phone).toBeUndefined();
    expect(await AccountToken.countDocuments({ user: registered.user.id })).toBe(0);
    expect(await AccountLifecycleEvent.countDocuments({ user: registered.user.id, action: 'account_closed' })).toBe(1);
    const profile = await SellerProfile.findOne({ user: registered.user.id });
    expect(profile).toMatchObject({ displayName: 'Closed seller', legalName: 'Closed seller', status: 'suspended', address: { city: 'Removed', state: 'Removed' } });
    expect((await request(app).get('/api/v1/auth/me').set('Cookie', registered.cookie)).status).toBe(401);
  });
});

describe('marketplace schemas and authorization', () => {
  it('creates an authenticated pending seller application with server-controlled agreement data', async () => {
    const { cookie } = await register('apply@example.com');
    const response = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send({ ...applicationBody, role: 'admin' });
    expect(response.status).toBe(400);
    const applied = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
    expect(applied.status).toBe(201);
    expect(applied.body.application).toMatchObject({ displayName: 'Asha’s Closet', legalName: 'Asha Rao', status: 'pending', agreementVersion: 'v1' });
    expect(applied.body.application.agreementAcceptedAt).toBeTruthy();
    expect((await User.findOne({ email: 'apply@example.com' }))?.role).toBe('buyer');
    const status = await request(app).get('/api/v1/seller/me').set('Cookie', cookie);
    expect(status.status).toBe(200);
    expect(status.body.application.status).toBe('pending');
  });

  it('emails the configured admin on initial and resubmitted seller applications', async () => {
    const previousEmailFrom = env.EMAIL_FROM;
    env.EMAIL_FROM = 'admin@example.com';
    try {
      const { user, cookie } = await register('seller-alert@example.com');
      const send = vi.mocked(accountEmailTransport.send);
      send.mockClear();
      expect(env.EMAIL_TRANSPORT).toBe('console');

      const applied = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
      expect(applied.status).toBe(201);
      expect(send).toHaveBeenCalledOnce();
      const initialAlert = send.mock.calls[0]?.[0];
      expect(initialAlert).toMatchObject({
        to: 'admin@example.com',
        subject: 'New GOSH seller application awaiting review',
      });
      expect(initialAlert?.text).toContain('Applicant: Test Applicant');
      expect(initialAlert?.text).toContain('Email: seller-alert@example.com');
      expect(initialAlert?.text).toContain(`Storefront slug: asha-s-closet-${user.id}`);
      expect(initialAlert?.text).toContain('Location: Pune, Maharashtra, IN');
      expect(initialAlert?.text).toContain('GOSH Admin dashboard');

      const adminCookie = await createAdmin('seller-alert-reviewer@example.com');
      const rejected = await apiPost(`/api/v1/admin/sellers/${applied.body.application._id}/reject`)
        .set('Cookie', adminCookie)
        .send({ reason: 'Please update your shop details.' });
      expect(rejected.status).toBe(200);
      send.mockClear();

      const reapplied = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
      expect(reapplied.status).toBe(201);
      expect(send).toHaveBeenCalledOnce();
      expect(send.mock.calls[0]?.[0]).toMatchObject({ to: 'admin@example.com' });
    } finally {
      env.EMAIL_FROM = previousEmailFrom;
    }
  });

  it('does not send an admin alert when the sender address is not configured', async () => {
    const previousEmailFrom = env.EMAIL_FROM;
    env.EMAIL_FROM = undefined;
    try {
      const { cookie } = await register('seller-alert-no-recipient@example.com');
      const send = vi.mocked(accountEmailTransport.send);
      send.mockClear();

      const applied = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
      expect(applied.status).toBe(201);
      expect(send).not.toHaveBeenCalled();
    } finally {
      env.EMAIL_FROM = previousEmailFrom;
    }
  });

  it('does not fail seller application submission when admin alert delivery fails', async () => {
    const previousEmailFrom = env.EMAIL_FROM;
    env.EMAIL_FROM = 'admin@example.com';
    try {
      const { cookie } = await register('seller-alert-failure@example.com');
      const send = vi.mocked(accountEmailTransport.send);
      send.mockClear();
      send.mockRejectedValueOnce(Object.assign(new Error('private transport detail'), { code: 'ECONNECTION' }));
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});

      const applied = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(applied.status).toBe(201);
      expect(send).toHaveBeenCalledOnce();
      expect(errorLog).toHaveBeenCalledWith(expect.stringContaining('"event":"seller_application_admin_alert_failed"'));
      expect(errorLog.mock.calls[0]?.[0]).not.toContain('private transport detail');
    } finally {
      env.EMAIL_FROM = previousEmailFrom;
    }
  });

  it('rejects duplicate active applications and invalid or unaccepted fields', async () => {
    const { cookie } = await register('duplicate-application@example.com');
    const first = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
    const duplicate = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
    expect(first.status).toBe(201);
    expect(duplicate.status).toBe(409);
    expect(await SellerProfile.countDocuments({ user: (await User.findOne({ email: 'duplicate-application@example.com' }))?._id })).toBe(1);
    const invalid = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send({ ...applicationBody, agreementAccepted: false });
    expect(invalid.status).toBe(400);
  });

  it('protects admin application review endpoints from anonymous and buyer access', async () => {
    const anonymousList = await request(app).get('/api/v1/admin/sellers');
    const { cookie } = await register('not-admin@example.com');
    const buyerList = await request(app).get('/api/v1/admin/sellers').set('Cookie', cookie);
    const buyerApprove = await apiPost(`/api/v1/admin/sellers/${new mongoose.Types.ObjectId()}/approve`).set('Cookie', cookie);
    expect(anonymousList.status).toBe(401);
    expect(buyerList.status).toBe(403);
    expect(buyerApprove.status).toBe(403);
  });

  it('lets an admin approve an application and unlocks only that approved seller', async () => {
    const { user, cookie: sellerCookie } = await register('approved@example.com');
    const application = await apiPost('/api/v1/seller/apply').set('Cookie', sellerCookie).send(applicationBody);
    const adminCookie = await createAdmin('reviewer@example.com');
    const adminList = await request(app).get('/api/v1/admin/sellers?status=pending').set('Cookie', adminCookie);
    expect(adminList.status).toBe(200);
    expect(adminList.body.total).toBe(1);
    const maliciousApprove = await apiPost(`/api/v1/admin/sellers/${application.body.application._id}/approve`).set('Cookie', adminCookie).send({ role: 'admin' });
    expect(maliciousApprove.status).toBe(400);
    const approved = await apiPost(`/api/v1/admin/sellers/${application.body.application._id}/approve`).set('Cookie', adminCookie);
    expect(approved.status).toBe(200);
    expect(approved.body.application.status).toBe('approved');
    expect(approved.body.application.reviewedBy).toBeTruthy();
    expect((await User.findById(user.id))?.role).toBe('seller');
    const originalToken = sellerCookie.match(/gosh_session=([^;]+)/)?.[1];
    expect(originalToken && (jwt.decode(originalToken) as { ver?: number }).ver).toBe(0);
    expect((await User.findById(user.id).select('+sessionVersion'))?.sessionVersion).toBe(1);
    const product = await Product.create({ seller: user.id, title: 'Pre-loved cotton shirt', description: 'A clean and carefully worn cotton shirt.', category: 'tops', size: 'M', condition: 'excellent', pricePaise: 125000 });
    const staleSessionRead = await request(app).get(`/api/v1/seller/products/${product.id}`).set('Cookie', sellerCookie);
    expect(staleSessionRead.status).toBe(401);
    const renewed = await apiPost('/api/v1/auth/login').send({ email: 'approved@example.com', password: 'secure-password-123' });
    const sellerRead = await request(app).get(`/api/v1/seller/products/${product.id}`).set('Cookie', renewed.headers['set-cookie'] as string);
    expect(sellerRead.status).toBe(200);
  });

  it('lets an admin reject an application with a reason and permits later resubmission', async () => {
    const { cookie } = await register('rejected@example.com');
    const application = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
    const adminCookie = await createAdmin('rejector@example.com');
    const rejected = await apiPost(`/api/v1/admin/sellers/${application.body.application._id}/reject`).set('Cookie', adminCookie).send({ reason: 'Please provide a clearer seller display name.' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.application).toMatchObject({ status: 'rejected', rejectionReason: 'Please provide a clearer seller display name.' });
    expect(rejected.body.application.reviewedBy).toBeTruthy();
    expect((await User.findOne({ email: 'rejected@example.com' }))?.role).toBe('buyer');
    const reapplied = await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
    expect(reapplied.status).toBe(201);
    expect(reapplied.body.application.status).toBe('pending');
    expect(reapplied.body.application.rejectionReason).toBeUndefined();
  });

  it('denies product access to a seller-role account with a pending application', async () => {
    const { user, cookie } = await register('pending-seller@example.com');
    await apiPost('/api/v1/seller/apply').set('Cookie', cookie).send(applicationBody);
    await User.updateOne({ _id: user.id }, { $set: { role: 'seller' } });
    const product = await Product.create({ seller: user.id, title: 'Pre-loved cotton shirt', description: 'A clean and carefully worn cotton shirt.', category: 'tops', size: 'M', condition: 'excellent', pricePaise: 125000 });
    const response = await request(app).get(`/api/v1/seller/products/${product.id}`).set('Cookie', cookie);
    expect(response.status).toBe(403);
    expect(response.body.error).toContain('approved seller application');
  });

  it('defaults a seller application to pending', async () => {
    const user = await User.create({ name: 'Seller', email: 'seller@example.com', passwordHash: 'hashed', role: 'seller' });
    const profile = await SellerProfile.create({ user: user.id, displayName: 'Seller Closet', legalName: 'Seller Rao', address: { line1: '1 Main Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' }, agreementVersion: 'v1', agreementAcceptedAt: new Date() });
    expect(profile.status).toBe('pending');
  });

  it('defaults product inventory to one and validates integer paise', async () => {
    const user = await User.create({ name: 'Seller', email: 'seller@example.com', passwordHash: 'hashed', role: 'seller' });
    const attrs = { seller: user.id, title: 'Pre-loved cotton shirt', description: 'A clean and carefully worn cotton shirt.', category: 'tops', size: 'M', condition: 'excellent', pricePaise: 125000 };
    const product = await Product.create(attrs);
    expect(product.inventory).toBe(1);
    await expect(new Product({ ...attrs, pricePaise: 12.5 }).validate()).rejects.toThrow();
    await expect(new Product({ ...attrs, pricePaise: 125000, inventory: 0 }).validate()).rejects.toThrow();
  });

  it('blocks unauthenticated access and sellers from another seller’s product', async () => {
    const passwordHash = await (await import('bcryptjs')).default.hash('secure-password-123', 4);
    const owner = await User.create({ name: 'Owner', email: 'owner@example.com', passwordHash, role: 'seller' });
    const outsider = await User.create({ name: 'Other', email: 'other@example.com', passwordHash, role: 'seller' });
    await createApprovedSellerProfile(owner.id);
    await createApprovedSellerProfile(outsider.id);
    const product = await Product.create({ seller: owner.id, title: 'Pre-loved cotton shirt', description: 'A clean and carefully worn cotton shirt.', category: 'tops', size: 'M', condition: 'excellent', pricePaise: 125000 });
    const anonymous = await request(app).get(`/api/v1/seller/products/${product.id}`);
    expect(anonymous.status).toBe(401);
    const outsiderCookie = await loginAs(outsider.email);
    const ownerCookie = await loginAs(owner.email);
    const forbidden = await request(app).get(`/api/v1/seller/products/${product.id}`).set('Cookie', outsiderCookie);
    const allowed = await request(app).get(`/api/v1/seller/products/${product.id}`).set('Cookie', ownerCookie);
    expect(forbidden.status).toBe(403);
    expect(allowed.status).toBe(200);
    expect(allowed.body.product._id).toBe(product.id);
  });
});

async function loginAs(email: string) {
  const response = await apiPost('/api/v1/auth/login').send({ email, password: 'secure-password-123' });
  return response.headers['set-cookie'] as string;
}

async function register(email: string) {
  const response = await apiPost('/api/v1/auth/register').send({ name: 'Test Applicant', email, password: 'secure-password-123' });
  const cookieHeader = response.headers['set-cookie'];
  return { user: response.body.user as { id: string }, cookie: Array.isArray(cookieHeader) ? cookieHeader[0]! : cookieHeader as string };
}

async function createAdmin(email: string) {
  const passwordHash = await (await import('bcryptjs')).default.hash('secure-password-123', 4);
  await User.create({ name: 'Test Admin', email, passwordHash, role: 'admin' });
  return loginAs(email);
}

async function createApprovedSellerProfile(userId: string) {
  return SellerProfile.create({
    user: userId,
    displayName: 'Approved Closet',
    legalName: 'Approved Seller',
    address: { line1: '12 Market Road', city: 'Pune', state: 'Maharashtra', postalCode: '411001' },
    agreementVersion: 'v1',
    agreementAcceptedAt: new Date(),
    status: 'approved',
  });
}

function emailToken(subject: string) {
  const message = vi.mocked(accountEmailTransport.send).mock.calls.map(([sent]) => sent).find((sent) => sent.subject === subject);
  if (!message) throw new Error(`No test email was sent with subject "${subject}"`);
  const link = message.text.match(/https?:\/\/\S+/)?.[0];
  if (!link) throw new Error('Test email did not contain a link');
  const token = new URL(link).searchParams.get('token');
  if (!token) throw new Error('Test email link did not contain a token');
  return token;
}

async function createClosureOrder(buyer: string, seller: string, status = 'pending_fulfillment', paymentStatus = 'unpaid') {
  return Order.create({
    orderNumber: `GSH-${new mongoose.Types.ObjectId().toHexString().toUpperCase()}`,
    buyer,
    seller,
    idempotencyKey: `closure-${new mongoose.Types.ObjectId().toString()}`,
    requestHash: 'a'.repeat(64),
    items: [{ product: new mongoose.Types.ObjectId(), title: 'Archived coat', quantity: 1, unitPricePaise: 10000 }],
    itemSubtotalPaise: 10000,
    shippingPaise: 0,
    discountsPaise: 0,
    taxesPaise: 0,
    totalPaise: 10000,
    commissionRateBps: 500,
    commissionBasisPaise: 10000,
    sellerCommissionPaise: 500,
    buyerMarketplaceFeePaise: 0,
    platformCommissionPaise: 500,
    sellerSharePaise: 9500,
    status,
    paymentStatus,
    reservationExpiresAt: new Date(Date.now() + 60_000),
  });
}
