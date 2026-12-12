import bcrypt from 'bcryptjs';
import { z } from 'zod';
import mongoose from 'mongoose';
import { connectDatabase } from '../db/connect.js';
import { inTransaction } from '../orders/inventory.js';
import { User } from '../models/User.js';
import { env } from '../config/env.js';

const updateSchema = z.object({
  ADMIN_CURRENT_PASSWORD: z.string().min(1).max(128),
  ADMIN_NEW_NAME: z.string().trim().min(1).max(100).optional(),
  ADMIN_NEW_EMAIL: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
  ADMIN_NEW_PASSWORD: z.string().min(16).max(128).optional(),
  ADMIN_REPLACE_EXISTING: z.enum(['true', 'false']).optional(),
}).refine((input) => input.ADMIN_NEW_NAME || input.ADMIN_NEW_EMAIL || input.ADMIN_NEW_PASSWORD, {
  message: 'At least one administrator field must be changed',
});

async function updateAdministrator() {
  if (!process.argv.includes('--confirm')) {
    throw new Error('Confirmation flag is required. Run the update command with -- --confirm.');
  }

  const input = updateSchema.parse(process.env);
  await connectDatabase(env.MONGODB_URI);

  const admin = await User.findOne({ role: 'admin' }).select('+passwordHash');
  if (!admin) throw new Error('No administrator account exists.');
  if (!(await bcrypt.compare(input.ADMIN_CURRENT_PASSWORD, admin.passwordHash))) {
    throw new Error('The current administrator password is incorrect.');
  }

  if (input.ADMIN_REPLACE_EXISTING === 'true') {
    if (!input.ADMIN_NEW_EMAIL) throw new Error('ADMIN_NEW_EMAIL is required for administrator replacement.');
    const set: { name?: string; passwordHash?: string } = {};
    if (input.ADMIN_NEW_NAME) set.name = input.ADMIN_NEW_NAME;
    if (input.ADMIN_NEW_PASSWORD) set.passwordHash = await bcrypt.hash(input.ADMIN_NEW_PASSWORD, 12);

    await inTransaction(async (session) => {
      const currentAdmin = await User.findById(admin._id).select('+passwordHash').session(session);
      if (!currentAdmin || currentAdmin.role !== 'admin' || currentAdmin.passwordHash !== admin.passwordHash) {
        throw new Error('Administrator changed during replacement; no changes were applied.');
      }
      const replacement = await User.findOne({ email: input.ADMIN_NEW_EMAIL }).select('+sessionVersion').session(session);
      if (!replacement) throw new Error('No account exists with the replacement email.');
      if (String(replacement._id) === String(admin._id)) throw new Error('The current administrator cannot replace itself.');

      const promoted = await User.updateOne({ _id: replacement._id }, {
        $set: { ...set, role: 'admin', status: 'active' },
        $inc: { sessionVersion: 1 },
      }, { session });
      const demoted = await User.updateOne({ _id: currentAdmin._id, role: 'admin', passwordHash: admin.passwordHash }, {
        $set: { role: 'buyer', status: 'active' },
        $inc: { sessionVersion: 1 },
      }, { session });
      if (promoted.modifiedCount !== 1 || demoted.modifiedCount !== 1) throw new Error('Administrator state changed during replacement; no changes were applied.');
    });
    console.log('Administrator replaced. Existing sessions for both accounts were invalidated.');
    return;
  }

  if (input.ADMIN_NEW_EMAIL && input.ADMIN_NEW_EMAIL !== admin.email) {
    if (await User.exists({ email: input.ADMIN_NEW_EMAIL })) throw new Error('That email already belongs to an account.');
  }

  const set: { name?: string; email?: string; passwordHash?: string } = {};
  if (input.ADMIN_NEW_NAME) set.name = input.ADMIN_NEW_NAME;
  if (input.ADMIN_NEW_EMAIL) set.email = input.ADMIN_NEW_EMAIL;
  if (input.ADMIN_NEW_PASSWORD) set.passwordHash = await bcrypt.hash(input.ADMIN_NEW_PASSWORD, 12);

  await User.updateOne({ _id: admin._id, role: 'admin' }, { $set: set, $inc: { sessionVersion: 1 } });
  console.log('Administrator credentials updated. Existing sessions were invalidated.');
}

try {
  await updateAdministrator();
} catch (error) {
  const safeMessages = new Set([
    'Confirmation flag is required. Run the update command with -- --confirm.',
    'At least one administrator field must be changed',
    'No administrator account exists.',
    'The current administrator password is incorrect.',
    'ADMIN_NEW_EMAIL is required for administrator replacement.',
    'No account exists with the replacement email.',
    'The current administrator cannot replace itself.',
    'Administrator changed during replacement; no changes were applied.',
    'Administrator state changed during replacement; no changes were applied.',
    'That email already belongs to an account.',
  ]);
  const safeMessage = error instanceof z.ZodError
    ? `configuration validation failed: ${error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`
    : error instanceof Error && safeMessages.has(error.message)
      ? error.message
      : 'database or unexpected error; sensitive details were not logged';
  console.error('Administrator update failed:', safeMessage);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
