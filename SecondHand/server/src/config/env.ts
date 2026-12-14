import 'dotenv/config';
import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must contain at least 32 characters'),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:3000'),
  COOKIE_SECURE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  EMAIL_TRANSPORT: z.enum(['console', 'smtp']).default('console'),
  EMAIL_FROM: z.string().trim().email().optional(),
  SMTP_HOST: z.string().trim().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  SMTP_USER: z.string().trim().min(1).optional(),
  SMTP_PASSWORD: z.string().min(1).optional(),
  SELLER_AGREEMENT_VERSION: z.string().trim().min(1).max(40).default('v1'),
  PLATFORM_WHATSAPP_NUMBER: z.string().trim().regex(/^[1-9]\d{7,14}$/, 'Use 8-15 digits with country code').optional(),
  PLATFORM_FEE_PERCENT: z.coerce.number().min(0).max(50).refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8, 'Use at most two decimal places').default(5),
  PAYMENTS_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  PAYMENT_PROVIDER: z.enum(['disabled', 'cashfree']).default('disabled'),
  CASHFREE_ENVIRONMENT: z.enum(['sandbox']).optional(),
  CASHFREE_SANDBOX_ENABLED: z.enum(['true', 'false']).default('false').transform((value) => value === 'true'),
  CASHFREE_APP_ID: z.string().optional(),
  CASHFREE_SECRET_KEY: z.string().optional(),
  CASHFREE_WEBHOOK_SECRET: z.string().optional(),
  CASHFREE_NOTIFY_URL: z.string().url().optional(),
  COURIER_WEBHOOK_SECRET: z.string().trim().min(32).optional(),
  IMAGE_STORAGE_PROVIDER: z.enum(['local', 'supabase']).default('local'),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().trim().min(1).optional(),
  SUPABASE_STORAGE_BUCKET: z.string().trim().regex(/^[a-zA-Z0-9._-]{1,100}$/).default('product-images'),
}).superRefine((value, context) => {
  if (value.EMAIL_TRANSPORT === 'smtp') {
    for (const [key, configured] of [
      ['EMAIL_FROM', value.EMAIL_FROM],
      ['SMTP_HOST', value.SMTP_HOST],
      ['SMTP_USER', value.SMTP_USER],
      ['SMTP_PASSWORD', value.SMTP_PASSWORD],
    ] as const) {
      if (!configured) {
        context.addIssue({ code: 'custom', path: [key], message: `${key} is required when EMAIL_TRANSPORT=smtp` });
      }
    }
  }
  if (value.NODE_ENV === 'production' && value.EMAIL_TRANSPORT !== 'smtp') {
    context.addIssue({ code: 'custom', path: ['EMAIL_TRANSPORT'], message: 'Production requires an explicitly configured SMTP email transport' });
  }
  if (value.IMAGE_STORAGE_PROVIDER === 'supabase') {
    if (!value.SUPABASE_URL) {
      context.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'SUPABASE_URL is required for Supabase image storage' });
    } else {
      const storageUrl = new URL(value.SUPABASE_URL);
      if (storageUrl.pathname !== '/' || storageUrl.search || storageUrl.hash) {
        context.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'SUPABASE_URL must be a project origin without a path, query, or fragment' });
      }
      if (value.NODE_ENV === 'production' && storageUrl.protocol !== 'https:') {
        context.addIssue({ code: 'custom', path: ['SUPABASE_URL'], message: 'SUPABASE_URL must use HTTPS in production' });
      }
    }
    if (!value.SUPABASE_SERVICE_ROLE_KEY) {
      context.addIssue({ code: 'custom', path: ['SUPABASE_SERVICE_ROLE_KEY'], message: 'SUPABASE_SERVICE_ROLE_KEY is required for Supabase image storage' });
    }
  }
  if (value.NODE_ENV === 'production' && value.IMAGE_STORAGE_PROVIDER !== 'supabase') {
    context.addIssue({ code: 'custom', path: ['IMAGE_STORAGE_PROVIDER'], message: 'Production requires configured Supabase image storage; local uploads are not durable' });
  }
  if (value.NODE_ENV === 'production') {
    if (value.PAYMENTS_ENABLED) {
      context.addIssue({ code: 'custom', path: ['PAYMENTS_ENABLED'], message: 'Payment execution is not available in production' });
    }
    if (new URL(value.CLIENT_ORIGIN).protocol !== 'https:') {
      context.addIssue({ code: 'custom', path: ['CLIENT_ORIGIN'], message: 'CLIENT_ORIGIN must use HTTPS in production' });
    }
    if (!value.COOKIE_SECURE) {
      context.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'COOKIE_SECURE must be true in production' });
    }
  }
});

export function normalizeSmtpAliases(input: Record<string, string | undefined>) {
  return {
    ...input,
    EMAIL_FROM: input.EMAIL_FROM ?? input.SMTP_FROM,
    SMTP_PASSWORD: input.SMTP_PASSWORD ?? input.SMTP_PASS,
  };
}

const parsed = envSchema.safeParse(normalizeSmtpAliases(process.env));
if (!parsed.success) {
  throw new Error(`Invalid environment configuration: ${parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
}

export const env = parsed.data;
