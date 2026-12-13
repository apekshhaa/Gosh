import { useEffect, useState } from 'react';
import type { AuthUser, ViewState } from '../types';
import { ApiError } from '../api/client';
import { confirmEmailVerification, readResetTokenFromSearch } from '../api/accountLifecycle';

type VerificationState =
  | { kind: 'verifying' }
  | { kind: 'verified' }
  | { kind: 'invalid'; message: string }
  | { kind: 'error'; message: string };

export default function VerifyEmailView({ setView, onVerified }: { setView: (view: ViewState) => void; onVerified: (user: AuthUser) => void }) {
  const { token } = readResetTokenFromSearch(window.location.search);
  const [state, setState] = useState<VerificationState>({ kind: 'verifying' });

  useEffect(() => {
    if (!token) {
      setState({ kind: 'invalid', message: 'This verification link is missing or invalid. Request a new one from your account.' });
      return;
    }

    let active = true;
    window.history.replaceState(window.history.state, '', '/verify-email');
    confirmEmailVerification(token)
      .then(({ user }) => {
        if (!active) return;
        onVerified(user);
        setState({ kind: 'verified' });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setState(error instanceof ApiError && error.status === 400
          ? { kind: 'invalid', message: error.message }
          : { kind: 'error', message: 'Email verification could not be completed. Please try again.' });
      });

    return () => { active = false; };
  }, [token, onVerified]);

  return <section className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-6 py-14 text-center">
    <p className="text-xs uppercase tracking-[.2em] text-luxury-gray">GOSH account security</p>
    <h1 className="mt-3 font-serif text-3xl">Email verification</h1>
    {state.kind === 'verifying' && <p role="status" className="mt-4 text-sm text-luxury-gray">Verifying your email address…</p>}
    {state.kind === 'verified' && (
      <>
        <p role="status" className="mt-4 text-sm text-luxury-gray">Your email address has been verified. This confirms contact reachability only.</p>
        <button type="button" onClick={() => setView('account')} className="mt-7 min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white">Continue to account</button>
      </>
    )}
    {(state.kind === 'invalid' || state.kind === 'error') && (
      <>
        <p role="alert" className="mt-4 text-sm text-red-900">{state.message}</p>
        <button type="button" onClick={() => setView('account')} className="mt-7 min-h-11 border border-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider">Return to account</button>
      </>
    )}
  </section>;
}
