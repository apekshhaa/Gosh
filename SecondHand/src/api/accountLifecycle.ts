import type { AuthUser } from '../types';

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

/**
 * Isolated unavailable-state handler for forgot-password requests.
 * Per ACCOUNT_LIFECYCLE_REQUIREMENTS.md, password reset tokens and email delivery are not yet implemented in the backend.
 * Never invents an API endpoint or simulates email delivery.
 */
export async function requestPasswordReset(email: string): Promise<PasswordResetRequestResult> {
  const emailError = validateEmailAddress(email);
  if (emailError) return { status: 'error', message: emailError };

  return {
    status: 'unavailable',
    message:
      'Password reset is currently unavailable because an email delivery provider and backend recovery endpoint have not been enabled yet. Your request was not sent, and no account status was disclosed. Contact GOSH support if you need manual recovery assistance.',
  };
}

/**
 * Isolated unavailable-state handler for password reset confirmation.
 * Preserves existing password validation while refusing to simulate token verification or password changes.
 */
export async function confirmPasswordReset(token: string, newPassword: string): Promise<PasswordResetConfirmResult> {
  if (!token.trim()) {
    return { status: 'invalid_token', message: 'Reset token is missing or invalid.' };
  }
  const passwordError = validatePasswordPolicy(newPassword);
  if (passwordError) return { status: 'error', message: passwordError };

  return {
    status: 'unavailable',
    message:
      'Password reset confirmation is unavailable because the backend recovery verification endpoint is not implemented yet. Your password has not been changed.',
  };
}

/**
 * Isolated unavailable-state handler for resending verification email.
 * Never fakes verification success or mutates emailVerified locally.
 */
export async function resendVerificationEmail(): Promise<EmailVerificationResendResult> {
  return {
    status: 'unavailable',
    message:
      'Verification email delivery is currently unavailable because no email provider or verification endpoint is configured on the backend yet. Your email remains unverified.',
  };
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
      'Final closure eligibility is verified by the backend (checking active orders, seller listings, pending payouts, and open refunds or disputes). Self-service closure is currently awaiting backend endpoint integration.',
  };
}

/**
 * Isolated unavailable-state handler for account closure.
 * Never clears the session, deletes local data, or redirects as though closure succeeded.
 */
export async function requestAccountClosure(confirmationPhrase: string): Promise<AccountClosureResult> {
  if (confirmationPhrase.trim() !== ACCOUNT_CLOSURE_PHRASE) {
    return {
      status: 'error',
      message: `Type "${ACCOUNT_CLOSURE_PHRASE}" exactly to confirm your intent.`,
    };
  }

  return {
    status: 'unavailable',
    message:
      'Self-service account closure is currently unavailable because the backend closure endpoint and retention workflow are not yet enabled. Your session remains active and your account was not closed.',
  };
}
