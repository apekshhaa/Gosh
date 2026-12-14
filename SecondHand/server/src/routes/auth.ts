import { Router, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { ClientSession } from 'mongoose';
import { z } from 'zod';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { AccountToken } from '../models/AccountToken.js';
import { AccountLifecycleEvent } from '../models/AccountLifecycleEvent.js';
import { Order } from '../models/Order.js';
import { Payout } from '../models/Payout.js';
import { PayoutAdjustment } from '../models/PayoutAdjustment.js';
import { SellerProfile } from '../models/SellerProfile.js';
import { Product } from '../models/Product.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireAuth, SESSION_COOKIE } from '../middleware/auth.js';
import { inTransaction } from '../orders/inventory.js';
import { accountEmailTransport, AccountEmailDeliveryError } from '../services/accountEmail.js';

export const authRouter = Router();
const recoveryLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false, skip: () => env.NODE_ENV === 'test', message: { error: 'Too many account recovery attempts. Please try again later.' } });
const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
}).strict();
const registerCredentialsSchema = z.object({ email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()), password: z.string().min(10).max(128) });
const registerSchema = registerCredentialsSchema.extend({ name: z.string().trim().min(1).max(100), phone: z.string().trim().max(30).optional() });
const recoveryEmailSchema = z.object({ email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()) }).strict();
const emailTokenSchema = z.object({ token: z.string().min(32).max(128).regex(/^[A-Za-z0-9_-]+$/) }).strict();
const resetPasswordSchema = emailTokenSchema.extend({ password: z.string().min(10).max(128) }).strict();
const profileUpdateSchema = z.object({ name: z.string().trim().min(2).max(60) }).strict();
const closeAccountSchema = z.object({ confirmationPhrase: z.literal('CLOSE MY ACCOUNT') }).strict();
const TOKEN_ATTEMPT_LIMIT = 5;
const TOKEN_COOLDOWN_MS = 60 * 1000;

type AccountTokenPurpose = 'email_verification' | 'password_reset';

export function getSessionCookieOptions(nodeEnv: typeof env.NODE_ENV = env.NODE_ENV, cookieSecure: boolean = env.COOKIE_SECURE) {
  return {
    httpOnly: true,
    secure: cookieSecure || nodeEnv === 'production',
    sameSite: (nodeEnv === 'production' ? 'none' : 'strict') as 'none' | 'strict',
    path: '/',
  };
}

function publicUser(user: { _id: unknown; name: string; email: string; role: string; emailVerified: boolean; phoneVerified: boolean; status: string }) {
  return { id: String(user._id), name: user.name, email: user.email, role: user.role, emailVerified: user.emailVerified, phoneVerified: user.phoneVerified, status: user.status };
}

function setSession(res: Response, userId: string, sessionVersion: number) {
  const token = jwt.sign({ ver: sessionVersion }, env.JWT_SECRET, { algorithm: 'HS256', subject: userId, expiresIn: '7d' });
  res.cookie(SESSION_COOKIE, token, { ...getSessionCookieOptions(), maxAge: 7 * 24 * 60 * 60 * 1000 });
}

function hashToken(token: string) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function logDeliveryFailure(purpose: AccountTokenPurpose, error: AccountEmailDeliveryError) {
  console.error(JSON.stringify({ event: 'account_email_delivery_failed', purpose, code: error.deliveryCode ?? 'unknown' }));
}

async function issueAccountToken(user: { _id: unknown; email: string }, purpose: AccountTokenPurpose): Promise<boolean> {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + (purpose === 'email_verification' ? 24 * 60 * 60 * 1000 : 30 * 60 * 1000));
  let tokenRecord;
  try {
    tokenRecord = await AccountToken.findOneAndUpdate(
      { user: user._id, purpose, $or: [{ createdAt: { $lte: new Date(now.getTime() - TOKEN_COOLDOWN_MS) } }, { createdAt: { $exists: false } }] },
      { $set: { tokenHash, createdAt: now, expiresAt, consumedAt: null, attempts: 0 } },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return false;
    throw error;
  }
  if (!tokenRecord) return false;
  try {
    await AccountLifecycleEvent.create({
      user: user._id,
      action: purpose === 'email_verification' ? 'email_verification_token_issued' : 'password_reset_token_issued',
      purpose,
    });
  } catch (error) {
    await AccountToken.deleteOne({ _id: tokenRecord._id, tokenHash });
    throw error;
  }

  const link = new URL(purpose === 'email_verification' ? '/verify-email' : '/reset-password', env.CLIENT_ORIGIN);
  link.searchParams.set('token', rawToken);
  const verification = purpose === 'email_verification';
  const message = {
    to: user.email,
    subject: verification ? 'Verify your GOSH email' : 'Reset your GOSH password',
    text: verification
      ? `Verify your email address using this link: ${link.toString()}\n\nThis link expires in 24 hours and can be used once.`
      : `Reset your password using this link: ${link.toString()}\n\nThis link expires in 30 minutes and can be used once. If you did not request a reset, ignore this message.`,
  };
  try {
    await accountEmailTransport.send(message);
  } catch (error) {
    await AccountToken.deleteOne({ _id: tokenRecord._id, tokenHash });
    await AccountLifecycleEvent.create({ user: user._id, action: 'email_delivery_failed', purpose });
    throw new AccountEmailDeliveryError(error);
  }
  return true;
}

async function incrementTokenAttempt(tokenId: unknown, session: ClientSession) {
  await AccountToken.updateOne(
    { _id: tokenId, consumedAt: null, attempts: { $lt: TOKEN_ATTEMPT_LIMIT } },
    { $inc: { attempts: 1 } },
    { session },
  );
}

function tokenIsUsable(token: { expiresAt: Date; consumedAt?: Date | null; attempts: number }, now: Date) {
  return (token.consumedAt === null || token.consumedAt === undefined) && token.expiresAt.getTime() > now.getTime() && token.attempts < TOKEN_ATTEMPT_LIMIT;
}

authRouter.post('/register', asyncHandler(async (req, res) => {
  const input = registerSchema.parse(req.body);
  if (await User.exists({ email: input.email })) { res.status(409).json({ error: 'An account with this email already exists' }); return; }
  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await User.create({ name: input.name, email: input.email, passwordHash, phone: input.phone, role: 'buyer' });
  let verificationEmailSent = false;
  try {
    verificationEmailSent = await issueAccountToken(user, 'email_verification');
  } catch (error) {
    if (!(error instanceof AccountEmailDeliveryError)) throw error;
    logDeliveryFailure('email_verification', error);
  }
  setSession(res, String(user._id), user.sessionVersion);
  res.status(201).json({ user: publicUser(user), verificationEmailSent });
}));

authRouter.post('/resend-verification', recoveryLimiter, requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.authUser!.id, status: 'active', emailVerified: false }).select('_id email');
  const message = 'If your email is eligible, verification instructions will be sent.';
  if (user) {
    try {
      const sent = await issueAccountToken(user, 'email_verification');
      if (!sent) {
        res.setHeader('Retry-After', String(TOKEN_COOLDOWN_MS / 1000));
        res.status(429).json({ error: 'Please wait before requesting another verification email.', retryAfterSeconds: TOKEN_COOLDOWN_MS / 1000 });
        return;
      }
    } catch (error) {
      if (!(error instanceof AccountEmailDeliveryError)) throw error;
      logDeliveryFailure('email_verification', error);
      res.status(503).json({ error: 'Verification email could not be sent. Please try again later.' });
      return;
    }
  }
  res.json({ status: 'sent', message, cooldownSeconds: TOKEN_COOLDOWN_MS / 1000 });
}));

authRouter.post('/verify-email', recoveryLimiter, asyncHandler(async (req, res) => {
  const { token } = emailTokenSchema.parse(req.body);
  const now = new Date();
  const verifiedUser = await inTransaction(async (session) => {
    const storedToken = await AccountToken.findOne({ tokenHash: hashToken(token), purpose: 'email_verification' }).select('+tokenHash').session(session);
    if (!storedToken) return null;
    const user = await User.findOne({ _id: storedToken.user, status: 'active', emailVerified: false }).select('+sessionVersion').session(session);
    if (!tokenIsUsable(storedToken, now) || !user) {
      await incrementTokenAttempt(storedToken._id, session);
      return null;
    }
    const consumed = await AccountToken.updateOne(
      { _id: storedToken._id, consumedAt: null, expiresAt: { $gt: now }, attempts: { $lt: TOKEN_ATTEMPT_LIMIT } },
      { $set: { consumedAt: now }, $inc: { attempts: 1 } },
      { session },
    );
    if (consumed.modifiedCount !== 1) return null;
    const updatedUser = await User.findOneAndUpdate(
      { _id: user._id, status: 'active', emailVerified: false },
      { $set: { emailVerified: true, emailVerifiedAt: now }, $inc: { sessionVersion: 1 } },
      { new: true, session },
    ).select('+sessionVersion');
    if (updatedUser) await AccountLifecycleEvent.create([{ user: updatedUser._id, action: 'email_verified' }], { session });
    return updatedUser;
  });
  if (!verifiedUser) { res.status(400).json({ error: 'Verification token is invalid or expired' }); return; }
  setSession(res, String(verifiedUser._id), verifiedUser.sessionVersion);
  res.json({ user: publicUser(verifiedUser) });
}));

authRouter.post('/forgot-password', recoveryLimiter, asyncHandler(async (req, res) => {
  const input = recoveryEmailSchema.parse(req.body);
  const user = await User.findOne({ email: input.email, status: 'active', emailVerified: true }).select('_id email');
  if (user) {
    try {
      await issueAccountToken(user, 'password_reset');
    } catch (error) {
      if (!(error instanceof AccountEmailDeliveryError)) throw error;
      logDeliveryFailure('password_reset', error);
    }
  }
  res.json({ status: 'sent', message: 'If an eligible account exists, password reset instructions will be sent.' });
}));

authRouter.post('/reset-password', recoveryLimiter, asyncHandler(async (req, res) => {
  const input = resetPasswordSchema.parse(req.body);
  const now = new Date();
  const tokenHash = hashToken(input.token);
  const previewToken = await AccountToken.findOne({ tokenHash, purpose: 'password_reset' }).select('+tokenHash');
  const previewUser = previewToken
    ? await User.exists({ _id: previewToken.user, status: 'active', emailVerified: true })
    : null;
  if (!previewToken) { res.status(400).json({ error: 'Reset token is invalid or expired' }); return; }
  if (previewToken.expiresAt.getTime() <= now.getTime() && previewToken.consumedAt == null) {
    res.status(410).json({ error: 'Reset token has expired. Request a new reset link.' });
    return;
  }
  if (!tokenIsUsable(previewToken, now) || !previewUser) {
    await inTransaction((session) => incrementTokenAttempt(previewToken._id, session));
    res.status(400).json({ error: 'Reset token is invalid or expired' });
    return;
  }
  const passwordHash = await bcrypt.hash(input.password, 12);
  const user = await inTransaction(async (session) => {
    const storedToken = await AccountToken.findOne({ tokenHash, purpose: 'password_reset' }).select('+tokenHash').session(session);
    if (!storedToken) return null;
    const currentUser = await User.findOne({ _id: storedToken.user, status: 'active', emailVerified: true }).select('+sessionVersion').session(session);
    if (!tokenIsUsable(storedToken, now) || !currentUser) {
      await incrementTokenAttempt(storedToken._id, session);
      return null;
    }
    const consumed = await AccountToken.updateOne(
      { _id: storedToken._id, consumedAt: null, expiresAt: { $gt: now }, attempts: { $lt: TOKEN_ATTEMPT_LIMIT } },
      { $set: { consumedAt: now }, $inc: { attempts: 1 } },
      { session },
    );
    if (consumed.modifiedCount !== 1) return null;
    const updatedUser = await User.findOneAndUpdate(
      { _id: currentUser._id, status: 'active', emailVerified: true },
      { $set: { passwordHash }, $inc: { sessionVersion: 1 } },
      { new: true, session },
    ).select('+sessionVersion');
    if (!updatedUser) return null;
    await AccountToken.deleteMany({ user: currentUser._id }, { session });
    await AccountLifecycleEvent.create([{ user: updatedUser._id, action: 'password_reset' }], { session });
    return updatedUser;
  });
  if (!user) { res.status(400).json({ error: 'Reset token is invalid or expired' }); return; }
  let notificationSent = true;
  try {
    await accountEmailTransport.send({
      to: user.email,
      subject: 'Your GOSH password was changed',
      text: 'Your GOSH password was changed. If you did not make this change, contact GOSH support immediately.',
    });
  } catch (error) {
    notificationSent = false;
    await AccountLifecycleEvent.create({ user: user._id, action: 'email_delivery_failed', purpose: 'password_reset' });
    logDeliveryFailure('password_reset', new AccountEmailDeliveryError(error));
  }
  res.clearCookie(SESSION_COOKIE, getSessionCookieOptions());
  res.json({ status: 'success', message: 'Password has been reset. Please sign in again.', notificationSent });
}));

authRouter.post('/login', asyncHandler(async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const field = first?.path[0];
    res.status(400).json({ error: field === 'email' ? 'Enter a valid email address' : field === 'password' ? 'Password is required' : 'Invalid login details' });
    return;
  }
  const input = parsed.data;
  const user = await User.findOne({ email: input.email }).select('+passwordHash +sessionVersion');
  if (!user || !(await bcrypt.compare(input.password, user.passwordHash))) { res.status(401).json({ error: 'Invalid email or password' }); return; }
  if (user.status !== 'active') { res.status(403).json({ error: 'This account is unavailable' }); return; }
  setSession(res, String(user._id), user.sessionVersion);
  res.json({ user: publicUser(user) });
}));

authRouter.post('/logout', asyncHandler(async (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    try {
      const claims = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] }) as { sub: string; ver?: number };
      if (claims.ver !== undefined) await User.updateOne({ _id: claims.sub, sessionVersion: claims.ver }, { $inc: { sessionVersion: 1 } });
    } catch { /* Always clear malformed or expired browser cookies. */ }
  }
  res.clearCookie(SESSION_COOKIE, getSessionCookieOptions());
  res.status(204).end();
}));

authRouter.get('/me', requireAuth, asyncHandler(async (req, res) => {
  const user = await User.findById(req.authUser!.id);
  if (!user) { res.status(401).json({ error: 'Account is unavailable' }); return; }
  res.json({ user: publicUser(user) });
}));

authRouter.patch('/profile', requireAuth, asyncHandler(async (req, res) => {
  const { name } = profileUpdateSchema.parse(req.body);
  const user = await User.findOneAndUpdate(
    { _id: req.authUser!.id, status: 'active' },
    { $set: { name }, $inc: { activityVersion: 1 } },
    { new: true, runValidators: true },
  );
  if (!user) { res.status(401).json({ error: 'Account is unavailable' }); return; }
  res.json({ user: publicUser(user) });
}));

authRouter.delete('/me', requireAuth, asyncHandler(async (req, res) => {
  closeAccountSchema.parse(req.body);
  const userId = req.authUser!.id;
  const currentUser = await User.findById(userId).select('+sessionVersion');
  if (!currentUser || currentUser.status !== 'active') throw Object.assign(new Error('Account is unavailable'), { status: 409 });
  if (currentUser.role === 'admin') throw Object.assign(new Error('Administrator accounts cannot be closed through self-service'), { status: 403 });
  const replacementPasswordHash = await bcrypt.hash(crypto.randomBytes(32).toString('base64url'), 12);
  const result = await inTransaction(async (session) => {
    const user = await User.findOne({ _id: userId, status: 'active', sessionVersion: currentUser.sessionVersion }).select('+sessionVersion').session(session);
    if (!user || user.status !== 'active') throw Object.assign(new Error('Account is unavailable'), { status: 409 });
    if (user.role === 'admin') throw Object.assign(new Error('Administrator accounts cannot be closed through self-service'), { status: 403 });

    const unresolvedOrder = await Order.exists({
      $and: [
        { $or: [{ buyer: user._id }, { seller: user._id }] },
        { $or: [{ status: { $nin: ['delivered', 'cancelled'] } }, { disputeStatus: 'open' }, { paymentStatus: { $in: ['pending', 'authorized', 'partially_refunded'] } }] },
      ],
    }).session(session);
    const unresolvedPayout = await Payout.exists({ seller: user._id, status: { $ne: 'paid' } }).session(session);
    const openAdjustment = await PayoutAdjustment.exists({ seller: user._id, status: 'open' }).session(session);
    const activeListings = user.role === 'seller'
      ? await Product.exists({ seller: user._id, status: { $in: ['approved', 'pending_review'] } }).session(session)
      : null;
    let unsettledDeliveredOrder = false;
    if (user.role === 'seller') {
      const deliveredOrders = await Order.find({ seller: user._id, status: 'delivered', paymentStatus: 'paid' }).select('_id').session(session);
      if (deliveredOrders.length) {
        const settledPayouts = await Payout.countDocuments({ seller: user._id, order: { $in: deliveredOrders.map((order) => order._id) }, status: 'paid' }).session(session);
        unsettledDeliveredOrder = settledPayouts !== deliveredOrders.length;
      }
    }
    const blockers = [
      ...(unresolvedOrder ? ['Resolve active orders, payment holds, or open disputes before closing your account.'] : []),
      ...(activeListings ? ['Remove or resolve active and pending seller listings before closing your account.'] : []),
      ...(unresolvedPayout ? ['Resolve pending or failed payouts before closing your account.'] : []),
      ...(openAdjustment ? ['Resolve open refund or payout adjustments before closing your account.'] : []),
      ...(unsettledDeliveredOrder ? ['Settle all delivered seller orders before closing your account.'] : []),
    ];
    if (blockers.length) return { blockers };

    const closedAt = new Date();
    const closedUser = await User.findOneAndUpdate(
      { _id: user._id, status: 'active', sessionVersion: user.sessionVersion },
      {
        $set: {
          name: 'Closed account',
          email: `closed+${String(user._id)}@accounts.invalid`,
          passwordHash: replacementPasswordHash,
          emailVerified: false,
          phoneVerified: false,
          status: 'closed',
          closedAt,
        },
        $unset: { phone: 1, emailVerifiedAt: 1 },
        $inc: { sessionVersion: 1 },
      },
      { new: true, session },
    );
    if (!closedUser) throw Object.assign(new Error('Account changed while closure was being processed'), { status: 409 });
    await SellerProfile.updateOne(
      { user: user._id },
      {
        $set: {
          displayName: 'Closed seller',
          legalName: 'Closed seller',
          'address.line1': 'Removed',
          'address.city': 'Removed',
          'address.state': 'Removed',
          'address.postalCode': '00000',
          'address.country': 'IN',
          status: 'suspended',
        },
        $unset: { 'address.line2': 1 },
      },
      { session },
    );
    await AccountToken.deleteMany({ user: user._id }, { session });
    await AccountLifecycleEvent.create([{ user: user._id, action: 'account_closed' }], { session });
    return { blockers: [] as string[] };
  });
  if (result.blockers.length) {
    res.status(409).json({ error: 'Account closure is restricted until outstanding activity is resolved.', blockers: result.blockers });
    return;
  }
  res.clearCookie(SESSION_COOKIE, getSessionCookieOptions());
  res.json({ status: 'closed', message: 'Your GOSH account is now closed. Sign-in and seller access have been disabled.' });
}));
