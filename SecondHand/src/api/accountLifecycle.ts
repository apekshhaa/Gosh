import type { AuthUser } from '../types';
import { ApiError, apiRequest } from './client';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;
export const EMAIL_MAX_LENGTH = 254;
export const ACCOUNT_CLOSURE_PHRASE = 'CLOSE MY ACCOUNT';
export const VERIFICATION_RESEND_COOLDOWN_SECONDS = 60;

export type UnavailableIntegrationResult = {
  status: 'unavailable';
  message: string;
  retryAfterSeconds?: number;
};

export type PasswordResetRequestResult =
  | { status: 'sent'; message: string }
  | { status: 'error'; message: string }
  | UnavailableIntegrationResult;

export type PasswordResetConfirmResult =
  | { status: 'success'; message: string }
  | { status: 'invalid_token'; message: string }
  | { status: 'expired_token'; message: string }
  | { status: 'error'; message: string }
  | UnavailableIntegrationResult;

export type EmailVerificationResendResult =
  | { status: 'sent'; message: string; cooldownSeconds?: number }
  | { status: 'rate_limited'; message: string; retryAfterSeconds: number }
  | { status: 'error'; message: string }
  | UnavailableIntegrationResult;

export type AccountClosureResult =
  | { status: 'closed'; message: string }
  | { status: 'restricted'; message: string; blockers?: string[] }
  | { status: 'error'; message: string }
  | UnavailableIntegrationResult;

export function validateEmailAddress(rawEmail: string): string | null {
  const trimmed = rawEmail.trim();
  if (!trimmed) return 'Enter your email address.';
  if (trimmed.length > EMAIL_MAX_LENGTH) return 'Email address must be 254 characters or fewer.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return 'Enter a valid email address.';
  return null;
}

export function validatePasswordPolicy(password: string): string | null {
  if (!password) return 'Enter a password.';
  if (password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return `Password must be ${PASSWORD_MAX_LENGTH} characters or fewer.`;
  }
  return null;
}

export function readResetTokenFromSearch(search: string): { token: string; malformed: boolean } {
  const params = new URLSearchParams(search);
  const rawToken = params.get('token');
  if (!rawToken) return { token: '', malformed: false };
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length < 16 || /\s/.test(trimmed)) {
    return { token: '', malformed: true };
  }
  return { token: trimmed, malformed: false };
}

export async function requestPasswordReset(email: string): Promise<PasswordResetRequestResult> {
  const emailError = validateEmailAddress(email);
  if (emailError) return { status: 'error', message: emailError };

  try {
    return await apiRequest<PasswordResetRequestResult>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email: email.trim() }),
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return { status: 'unavailable', message: 'Password recovery is not available right now.' };
    }
    return { status: 'error', message: error instanceof Error ? error.message : 'Password reset could not be requested right now.' };
  }
}

export async function confirmPasswordReset(token: string, newPassword: string): Promise<PasswordResetConfirmResult> {
  if (!token.trim()) {
    return { status: 'invalid_token', message: 'Reset token is missing or invalid.' };
  }
  const passwordError = validatePasswordPolicy(newPassword);
  if (passwordError) return { status: 'error', message: passwordError };

  try {
    return await apiRequest<PasswordResetConfirmResult>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password: newPassword }),
    });
  } catch (error) {
    if (!(error instanceof ApiError)) {
      return { status: 'unavailable', message: 'Password recovery is not available right now.' };
    }
    if (error.status === 410) return { status: 'expired_token', message: error.message };
    if (error.status === 400) return { status: 'invalid_token', message: error.message };
    if (error.status === 404) return { status: 'unavailable', message: 'Password recovery is not available right now.' };
    return { status: 'error', message: error.message };
  }
}

export async function resendVerificationEmail(): Promise<EmailVerificationResendResult> {
  try {
    return await apiRequest<EmailVerificationResendResult>('/auth/resend-verification', { method: 'POST', body: '{}' });
  } catch (error) {
    if (error instanceof ApiError && error.status === 429) {
      const retryAfterSeconds = Number(error.body?.retryAfterSeconds);
      return {
        status: 'rate_limited',
        message: error.message,
        retryAfterSeconds: Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? retryAfterSeconds : VERIFICATION_RESEND_COOLDOWN_SECONDS,
      };
    }
    if (error instanceof ApiError && error.status === 404) {
      return { status: 'unavailable', message: 'Verification delivery is not available right now.' };
    }
    return { status: 'error', message: error instanceof Error ? error.message : 'Verification email could not be requested right now.' };
  }
}

export async function confirmEmailVerification(token: string): Promise<{ user: AuthUser }> {
  return apiRequest<{ user: AuthUser }>('/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export type ClosureEligibilityPresentation = {
  state: 'eligible_pending_backend' | 'restricted' | 'unavailable';
  summary: string;
};

export function describeAccountClosureEligibility(user: AuthUser): ClosureEligibilityPresentation {
  if (user.status === 'closed') {
    return {
      state: 'restricted',
      summary: 'This account is already marked as closed.',
    };
  }
  if (user.status === 'suspended') {
    return {
      state: 'restricted',
      summary: 'Suspended accounts cannot complete self-service closure and require support review.',
    };
  }
  if (user.role === 'admin') {
    return {
      state: 'restricted',
      summary: 'Administrator accounts cannot be closed through self-service; use the server-side admin update workflow.',
    };
  }
  return {
    state: 'eligible_pending_backend',
    summary:
      'The backend checks active orders, seller listings, pending payouts, and open refunds or disputes before closing the account.',
  };
}

export async function requestAccountClosure(confirmationPhrase: string): Promise<AccountClosureResult> {
  if (confirmationPhrase.trim() !== ACCOUNT_CLOSURE_PHRASE) {
    return {
      status: 'error',
      message: `Type "${ACCOUNT_CLOSURE_PHRASE}" exactly to confirm your intent.`,
    };
  }

  try {
    return await apiRequest<AccountClosureResult>('/auth/me', {
      method: 'DELETE',
      body: JSON.stringify({ confirmationPhrase: confirmationPhrase.trim() }),
    });
  } catch (error) {
    if (!(error instanceof ApiError)) {
      return { status: 'unavailable', message: 'Account closure could not be completed right now.' };
    }
    if (error.status === 409 || error.status === 403) {
      const blockers = Array.isArray(error.body?.blockers)
        ? error.body.blockers.filter((blocker): blocker is string => typeof blocker === 'string')
        : undefined;
      return { status: 'restricted', message: error.message, ...(blockers?.length ? { blockers } : {}) };
    }
    if (error.status === 404) return { status: 'unavailable', message: 'Account closure is not available right now.' };
    return { status: 'error', message: error.message };
  }
}
