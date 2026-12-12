import { useState } from 'react';
import type { FormEvent } from 'react';
import type { AuthUser, ViewState } from '../types';
import { ApiError, apiRequest } from '../api/client';

export default function LoginView({ setView, onLoginSuccess }: { setView: (view: ViewState) => void; onLoginSuccess: (user: AuthUser) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const result = await apiRequest<{ user: AuthUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ email: email.trim(), password }) });
      onLoginSuccess(result.user);
      setView('account');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Sign-in could not be completed.');
    } finally { setBusy(false); }
  };
  return <section className="mx-auto grid min-h-[65vh] max-w-5xl items-center px-6 py-14 md:grid-cols-2 md:gap-16 md:px-12">
    <div className="mx-auto w-full max-w-md"><p className="text-xs uppercase tracking-[.2em] text-luxury-gray">Your GOSH account</p><h1 className="mt-3 font-serif text-4xl">Welcome back</h1><p className="mt-3 text-sm leading-6 text-luxury-gray">Sign in to view your orders and saved listings.</p>
      <form onSubmit={submit} className="mt-8 space-y-5">{error && <p role="alert" className="border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
        <label className="grid gap-2 text-xs uppercase tracking-wider">Email<input autoComplete="email" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-12 border border-luxury-border bg-transparent px-3 text-sm normal-case" /></label>
        <label className="grid gap-2 text-xs uppercase tracking-wider">Password<input autoComplete="current-password" required type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="min-h-12 border border-luxury-border bg-transparent px-3 text-sm normal-case" /></label>
        <button disabled={busy} className="min-h-12 w-full bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50">{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className="mt-6 text-sm text-luxury-gray">New to GOSH? <button onClick={() => setView('register')} className="min-h-11 text-luxury-charcoal underline underline-offset-4">Create a buyer account</button></p>
      <p className="mt-3 text-xs leading-5 text-luxury-gray">Password recovery is not available yet. Contact GOSH support if you cannot access your account.</p>
    </div>
    <div className="mt-10 hidden min-h-[420px] bg-[radial-gradient(ellipse_at_70%_35%,rgba(221,196,165,.28),transparent_40%),linear-gradient(145deg,#57483f,#2d2927)] p-10 text-white md:flex md:items-end"><p className="max-w-sm font-serif text-3xl leading-snug">Find a piece worth keeping in circulation.</p></div>
  </section>;
}
