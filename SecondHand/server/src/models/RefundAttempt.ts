import { model, Schema } from 'mongoose';

const refundAttemptSchema = new Schema({
  order: { type: Schema.Types.ObjectId, ref: 'Order', required: true, immutable: true, index: true },
  attempt: { type: Schema.Types.ObjectId, ref: 'PaymentAttempt', required: true, immutable: true, index: true },
  provider: { type: String, enum: ['cashfree'], required: true, immutable: true },
  idempotencyKey: { type: String, required: true, unique: true, immutable: true },
  requestHash: { type: String, required: true, immutable: true },
  refundId: { type: String, required: true, unique: true, immutable: true },
  providerRefundId: { type: String },
  providerPaymentId: { type: String, required: true, immutable: true },
  amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 100, immutable: true },
  status: { type: String, enum: ['requested', 'pending', 'succeeded', 'failed'], required: true, default: 'requested' },
  completedAt: { type: Date },
}, { timestamps: true, versionKey: false });

refundAttemptSchema.index({ providerRefundId: 1 }, { unique: true, sparse: true });
export const RefundAttempt = model('RefundAttempt', refundAttemptSchema);
