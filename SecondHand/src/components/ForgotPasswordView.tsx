import { useState } from 'react';
import type { FormEvent } from 'react';
import type { ViewState } from '../types';
import { requestPasswordReset, validateEmailAddress, EMAIL_MAX_LENGTH } from '../api/accountLifecycle';

export default function ForgotPasswordView({ setView }: { setView: (view: ViewState) => void }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmationMessage, setConfirmationMessage] = useState('');
  const [unavailableMessage, setUnavailableMessage] = useState('');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;

    setError('');
    setConfirmationMessage('');
    setUnavailableMessage('');

    const emailError = validateEmailAddress(email);
    if (emailError) {
      setError(emailError);
      return;
    }

    setBusy(true);
    try {
      const result = await requestPasswordReset(email);
      if (result.status === 'sent') {
        setConfirmationMessage(result.message);
      } else if (result.status === 'unavailable') {
        setUnavailableMessage(result.message);
      } else {
        setError(result.message);
      }
    } catch {
      setError('Password reset could not be requested right now. Please try again.');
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
        <h1 className="mt-3 font-serif text-4xl">Reset your password</h1>
        <p className="mt-3 text-sm leading-6 text-luxury-gray">
          Enter the email address associated with your GOSH account. For your privacy, responses never indicate whether an email address is registered.
        </p>

        {confirmationMessage ? (
          <div role="status" className="mt-8 border border-luxury-border bg-[#FBFBFA] p-5 text-sm leading-6">
            <p className="font-serif text-lg text-luxury-charcoal">Check your inbox</p>
            <p className="mt-2 text-luxury-gray">{confirmationMessage}</p>
            <button
              type="button"
              onClick={() => setView('login')}
              className="mt-5 min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white"
            >
              Return to sign in
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="mt-8 space-y-5">
            {error && (
              <p role="alert" className="border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                {error}
              </p>
            )}
            {unavailableMessage && (
              <div role="status" className="border border-amber-300 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em]">Recovery unavailable</p>
                <p className="mt-1">{unavailableMessage}</p>
              </div>
            )}

            <div className="grid gap-2">
              <label htmlFor="forgot-email" className="text-xs uppercase tracking-wider">
                Email
              </label>
              <input
                id="forgot-email"
                autoComplete="email"
                required
                type="email"
                maxLength={EMAIL_MAX_LENGTH}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="min-h-12 border border-luxury-border bg-transparent px-3 text-sm normal-case"
              />
            </div>

            <button
              type="submit"
              disabled={busy}
              className="min-h-12 w-full bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50"
            >
              {busy ? 'Submitting request…' : 'Send reset link'}
            </button>
          </form>
        )}

        <p className="mt-6 text-sm text-luxury-gray">
          Remembered your password?{' '}
          <button
            type="button"
            onClick={() => setView('login')}
            className="min-h-11 text-luxury-charcoal underline underline-offset-4"
          >
            Sign in
          </button>
        </p>
      </div>
      <div className="mt-10 hidden min-h-[420px] bg-[radial-gradient(ellipse_at_70%_35%,rgba(221,196,165,.28),transparent_40%),linear-gradient(145deg,#57483f,#2d2927)] p-10 text-white md:flex md:items-end">
        <p className="max-w-sm font-serif text-3xl leading-snug">
          Account recovery keeps your orders and saved wardrobe protected.
        </p>
      </div>
    </section>
  );
}
