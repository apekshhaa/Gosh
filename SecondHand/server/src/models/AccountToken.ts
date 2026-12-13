import { model, Schema } from 'mongoose';

const accountTokenSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  purpose: { type: String, enum: ['email_verification', 'password_reset'], required: true },
  tokenHash: { type: String, required: true, unique: true, select: false },
  createdAt: { type: Date, required: true, default: Date.now },
  expiresAt: { type: Date, required: true },
  consumedAt: { type: Date, default: null },
  attempts: { type: Number, required: true, default: 0, min: 0 },
}, { versionKey: false });

accountTokenSchema.index({ user: 1, purpose: 1 }, { unique: true });
accountTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const AccountToken = model('AccountToken', accountTokenSchema);
