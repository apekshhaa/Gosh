import nodemailer, { type SendMailOptions, type Transporter } from 'nodemailer';
import { env } from '../config/env.js';

export type AccountEmail = {
  to: string;
  subject: string;
  text: string;
};

export type AccountEmailTransport = {
  send(message: AccountEmail): Promise<void>;
};

export class AccountEmailDeliveryError extends Error {
  readonly deliveryCode?: string;

  constructor(error: unknown) {
    super('Account email delivery failed');
    this.name = 'AccountEmailDeliveryError';
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (typeof code === 'string' && /^[A-Z0-9_-]{1,32}$/i.test(code)) this.deliveryCode = code;
  }
}

export function createAccountEmailTransport(): AccountEmailTransport {
  if (env.EMAIL_TRANSPORT === 'console') {
    if (env.NODE_ENV === 'production') throw new Error('Console email transport is not available in production');
    return {
      async send(message) {
        console.info(JSON.stringify({ event: 'account_email_development', ...message }));
      },
    };
  }

  if (!env.EMAIL_FROM || !env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASSWORD) {
    throw new Error('SMTP email transport is missing required configuration');
  }

  const transporter: Transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    requireTLS: !env.SMTP_SECURE,
    auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
    tls: { minVersion: 'TLSv1.2' },
  });

  return {
    async send(message) {
      const options: SendMailOptions = { from: env.EMAIL_FROM, ...message };
      await transporter.sendMail(options);
    },
  };
}

export const accountEmailTransport = createAccountEmailTransport();
