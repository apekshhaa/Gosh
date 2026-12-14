import { describe, expect, it } from 'vitest';
import { env, envSchema, normalizeSmtpAliases } from '../src/config/env.js';

const productionEnv = {
  NODE_ENV: 'production',
  MONGODB_URI: 'mongodb://localhost:27017/gosh_marketplace',
  JWT_SECRET: 'a-production-secret-that-is-at-least-32-characters',
  CLIENT_ORIGIN: 'https://shop.example.com',
  COOKIE_SECURE: 'true',
  EMAIL_TRANSPORT: 'smtp',
  EMAIL_FROM: 'noreply@example.com',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  SMTP_SECURE: 'false',
  SMTP_USER: 'mail-user',
  SMTP_PASSWORD: 'mail-password',
  IMAGE_STORAGE_PROVIDER: 'supabase',
  SUPABASE_URL: 'https://gosh-project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'server-only-test-key',
};

describe('production environment validation', () => {
  it('uses the console email transport for every test runtime', () => {
    expect(env.NODE_ENV).toBe('test');
    expect(env.EMAIL_TRANSPORT).toBe('console');
  });

  it('requires HTTPS origins and explicitly secure cookies', () => {
    expect(envSchema.safeParse(productionEnv).success).toBe(true);
    const insecure = envSchema.safeParse({ ...productionEnv, CLIENT_ORIGIN: 'http://shop.example.com', COOKIE_SECURE: 'false' });
    expect(insecure.success).toBe(false);
    if (!insecure.success) {
      expect(insecure.error.issues.map((issue) => issue.path.join('.'))).toEqual(expect.arrayContaining(['CLIENT_ORIGIN', 'COOKIE_SECURE']));
    }
  });

  it('requires an explicitly configured SMTP transport in production', () => {
    expect(envSchema.safeParse({ ...productionEnv, EMAIL_TRANSPORT: 'console' }).success).toBe(false);
    expect(envSchema.safeParse({ ...productionEnv, SMTP_PASSWORD: undefined }).success).toBe(false);
  });

  it('accepts Render SMTP_FROM and SMTP_PASS aliases', () => {
    const renderEnv = { ...productionEnv, SMTP_FROM: productionEnv.EMAIL_FROM, SMTP_PASS: productionEnv.SMTP_PASSWORD };
    delete (renderEnv as Partial<typeof renderEnv>).EMAIL_FROM;
    delete (renderEnv as Partial<typeof renderEnv>).SMTP_PASSWORD;
    expect(envSchema.safeParse(normalizeSmtpAliases(renderEnv)).success).toBe(true);
  });

  it('keeps payment execution disabled in production', () => {
    expect(envSchema.safeParse({ ...productionEnv, PAYMENTS_ENABLED: 'false' }).success).toBe(true);
    const enabled = envSchema.safeParse({ ...productionEnv, PAYMENTS_ENABLED: 'true' });
    expect(enabled.success).toBe(false);
    if (!enabled.success) expect(enabled.error.issues.map((issue) => issue.path.join('.'))).toContain('PAYMENTS_ENABLED');
  });

  it('keeps local HTTP origins available outside production', () => {
    expect(envSchema.safeParse({ ...productionEnv, NODE_ENV: 'development', CLIENT_ORIGIN: 'http://localhost:3000', COOKIE_SECURE: 'false' }).success).toBe(true);
  });

  it('requires an explicitly configured remote image store in production', () => {
    expect(envSchema.safeParse({ ...productionEnv, IMAGE_STORAGE_PROVIDER: 'local' }).success).toBe(false);
    expect(envSchema.safeParse({ ...productionEnv, SUPABASE_SERVICE_ROLE_KEY: undefined }).success).toBe(false);
  });

  it('requires a project-origin HTTPS URL for production image storage', () => {
    expect(envSchema.safeParse({ ...productionEnv, SUPABASE_URL: 'http://gosh-project.supabase.co' }).success).toBe(false);
    expect(envSchema.safeParse({ ...productionEnv, SUPABASE_URL: 'https://gosh-project.supabase.co/storage' }).success).toBe(false);
  });

  it('validates the public WhatsApp contact and bounded platform fee', () => {
    const defaults = envSchema.safeParse(productionEnv);
    expect(defaults.success).toBe(true);
    if (defaults.success) expect(defaults.data.PLATFORM_FEE_PERCENT).toBe(5);
    expect(envSchema.safeParse({ ...productionEnv, PLATFORM_FEE_PERCENT: '0' }).success).toBe(true);
    expect(envSchema.safeParse({ ...productionEnv, PLATFORM_FEE_PERCENT: '50' }).success).toBe(true);
    expect(envSchema.safeParse({ ...productionEnv, PLATFORM_WHATSAPP_NUMBER: '12345678', PLATFORM_FEE_PERCENT: '12.5' }).success).toBe(true);
    expect(envSchema.safeParse({ ...productionEnv, PLATFORM_WHATSAPP_NUMBER: '+919876543210' }).success).toBe(false);
    expect(envSchema.safeParse({ ...productionEnv, PLATFORM_WHATSAPP_NUMBER: '1234' }).success).toBe(false);
    expect(envSchema.safeParse({ ...productionEnv, PLATFORM_FEE_PERCENT: '50.01' }).success).toBe(false);
    expect(envSchema.safeParse({ ...productionEnv, PLATFORM_FEE_PERCENT: '5.555' }).success).toBe(false);
  });
});
