import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import type { ViewState } from '../types';
import {
  confirmPasswordReset,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  readResetTokenFromSearch,
  validatePasswordPolicy,
} from '../api/accountLifecycle';

type TokenState = 'ready' | 'missing' | 'invalid' | 'expired';

export default function ResetPasswordView({ setView }: { setView: (view: ViewState) => void }) {
  const urlToken = useMemo(() => readResetTokenFromSearch(window.location.search), []);
  const [tokenState, setTokenState] = useState<TokenState>(() => {
    if (urlToken.malformed) return 'invalid';
    if (!urlToken.token) return 'missing';
    return 'ready';
  });
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unavailableMessage, setUnavailableMessage] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || tokenState !== 'ready') return;

    setError('');
    setUnavailableMessage('');
    setSuccessMessage('');

    const policyError = validatePasswordPolicy(newPassword);
    if (policyError) {
      setError(policyError);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }

    setBusy(true);
    try {
      const result = await confirmPasswordReset(urlToken.token, newPassword);
      if (result.status === 'success') {
        setSuccessMessage(result.message);
        setNewPassword('');
        setConfirmPassword('');
      } else if (result.status === 'invalid_token') {
        setTokenState('invalid');
        setError(result.message);
      } else if (result.status === 'expired_token') {
        setTokenState('expired');
        setError(result.message);
      } else if (result.status === 'unavailable') {
        setUnavailableMessage(result.message);
      } else {
        setError(result.message);
      }
    } catch {
      setError('Password could not be updated right now. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mx-auto grid min-h-[65vh] max-w-5xl items-center px-6 py-14 md:grid-cols-2 md:gap-16 md:px-12">
      <div className="mx-auto w-full max-w-md">
        <button
          type="button"
          onClick={() => setView('login')}
          className="mb-6 min-h-11 text-xs uppercase tracking-wider text-luxury-gray underline underline-offset-4 hover:text-luxury-charcoal"
        >
          Back to sign in
        </button>
        <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-luxury-gray">Account recovery</p>
        <h1 className="mt-3 font-serif text-4xl">Choose a new password</h1>

        {tokenState !== 'ready' ? (
          <div role="alert" className="mt-8 border border-luxury-border p-5 text-sm leading-6">
            <p className="font-serif text-lg text-luxury-charcoal">
              {tokenState === 'missing'
                ? 'Reset link is missing a token'
                : tokenState === 'expired'
                  ? 'This reset link has expired'
                  : 'This reset link is invalid'}
            </p>
            <p className="mt-2 text-luxury-gray">
              {error ||
                (tokenState === 'missing'
                  ? 'Open the full password reset link from your recovery email, or request a new reset link.'
                  : tokenState === 'expired'
                    ? 'Password reset tokens are single-use and expire shortly after issuance. Request a fresh link to continue.'
                    : 'The recovery token could not be verified. Request a new password reset link or return to sign in.')}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setView('forgot-password')}
                className="min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white"
              >
                Request new link
              </button>
              <button
                type="button"
                onClick={() => setView('login')}
                className="min-h-11 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider"
              >
                Back to sign in
              </button>
            </div>
          </div>
        ) : successMessage ? (
          <div role="status" className="mt-8 border border-luxury-border bg-[#FBFBFA] p-5 text-sm leading-6">
            <p className="font-serif text-lg text-luxury-charcoal">Password updated</p>
            <p className="mt-2 text-luxury-gray">{successMessage}</p>
            <button
              type="button"
              onClick={() => setView('login')}
              className="mt-5 min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white"
            >
              Sign in with new password
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="mt-8 space-y-5">
            <p className="text-sm leading-6 text-luxury-gray">
              Use {PASSWORD_MIN_LENGTH}–{PASSWORD_MAX_LENGTH} characters. Updating your password rotates active sessions.
            </p>
            {error && (
              <p role="alert" className="border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                {error}
              </p>
            )}
            {unavailableMessage && (
              <div role="status" className="border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em]">Password reset unavailable</p>
                <p className="mt-1">{unavailableMessage}</p>
              </div>
            )}

            <div className="grid gap-2">
              <label htmlFor="reset-new-password" className="text-xs uppercase tracking-wider">
                New password
              </label>
              <div className="flex min-h-12 items-center border border-luxury-border">
                <input
                  id="reset-new-password"
                  autoComplete="new-password"
                  required
                  minLength={PASSWORD_MIN_LENGTH}
                  maxLength={PASSWORD_MAX_LENGTH}
                  type={showNewPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  className="min-h-12 w-full bg-transparent px-3 text-sm normal-case focus-visible:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((visible) => !visible)}
                  aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                  className="inline-flex h-12 w-12 shrink-0 items-center justify-center text-luxury-gray hover:text-luxury-charcoal"
                >
                  {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <span className="text-xs text-luxury-gray">Use {PASSWORD_MIN_LENGTH}–{PASSWORD_MAX_LENGTH} characters.</span>
            </div>

            <div className="grid gap-2">
              <label htmlFor="reset-confirm-password" className="text-xs uppercase tracking-wider">
                Confirm new password
              </label>
              <div className="flex min-h-12 items-center border border-luxury-border">
                <input
                  id="reset-confirm-password"
                  autoComplete="new-password"
                  required
                  minLength={PASSWORD_MIN_LENGTH}
                  maxLength={PASSWORD_MAX_LENGTH}
                  type={showConfirmPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  className="min-h-12 w-full bg-transparent px-3 text-sm normal-case focus-visible:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((visible) => !visible)}
                  aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  className="inline-flex h-12 w-12 shrink-0 items-center justify-center text-luxury-gray hover:text-luxury-charcoal"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-12 w-full bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50"
            >
              {busy ? 'Updating password…' : 'Update password'}
            </button>
          </form>
        )}
      </div>
      <div className="mt-10 hidden min-h-[420px] bg-[radial-gradient(ellipse_at_70%_35%,rgba(221,196,165,.28),transparent_40%),linear-gradient(145deg,#57483f,#2d2927)] p-10 text-white md:flex md:items-end">
        <p className="max-w-sm font-serif text-3xl leading-snug">
          Set a strong, unique password for your GOSH account.
        </p>
      </div>
    </section>
  );
}
