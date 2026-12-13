import { model, Schema } from 'mongoose';

const accountLifecycleEventSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  action: {
    type: String,
    enum: [
      'email_verification_token_issued',
      'email_verified',
      'password_reset_token_issued',
      'password_reset',
      'account_closed',
      'email_delivery_failed',
    ],
    required: true,
  },
  purpose: { type: String, enum: ['email_verification', 'password_reset'] },
  createdAt: { type: Date, required: true, default: Date.now },
}, { versionKey: false });

accountLifecycleEventSchema.index({ user: 1, createdAt: -1 });

export const AccountLifecycleEvent = model('AccountLifecycleEvent', accountLifecycleEventSchema);
