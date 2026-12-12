import { useState } from 'react';
import type { FormEvent } from 'react';
import type { AuthUser, ViewState } from '../types';
import { ApiError, apiRequest } from '../api/client';

export default function RegisterView({ setView, onRegisterSuccess }: { setView: (view: ViewState) => void; onRegisterSuccess: (user: AuthUser) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true); setError('');
    try {
      const result = await apiRequest<{ user: AuthUser }>('/auth/register', { method: 'POST', body: JSON.stringify({ name: name.trim(), email: email.trim(), password }) });
      onRegisterSuccess(result.user);
      setView('account');
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : 'Account creation could not be completed.');
    } finally { setBusy(false); }
  };
  return <section className="mx-auto grid min-h-[65vh] max-w-5xl items-center px-6 py-14 md:grid-cols-2 md:gap-16 md:px-12">
    <div className="mx-auto w-full max-w-md"><p className="text-xs uppercase tracking-[.2em] text-luxury-gray">Join the marketplace</p><h1 className="mt-3 font-serif text-4xl">Create an account</h1><p className="mt-3 text-sm leading-6 text-luxury-gray">Create a buyer account to save listings and manage your orders.</p>
      <form onSubmit={submit} className="mt-8 space-y-5">{error && <p role="alert" className="border border-red-300 bg-red-50 p-3 text-sm text-red-900">{error}</p>}
        <label className="grid gap-2 text-xs uppercase tracking-wider">Name<input autoComplete="name" required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className="min-h-12 border border-luxury-border bg-transparent px-3 text-sm normal-case" /></label>
        <label className="grid gap-2 text-xs uppercase tracking-wider">Email<input autoComplete="email" required type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className="min-h-12 border border-luxury-border bg-transparent px-3 text-sm normal-case" /></label>
        <label className="grid gap-2 text-xs uppercase tracking-wider">Password<input autoComplete="new-password" required type="password" minLength={10} maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} className="min-h-12 border border-luxury-border bg-transparent px-3 text-sm normal-case" /><span className="normal-case text-luxury-gray">Use 10–128 characters.</span></label>
        <button disabled={busy} className="min-h-12 w-full bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50">{busy ? 'Creating account…' : 'Create buyer account'}</button>
      </form>
      <p className="mt-6 text-sm text-luxury-gray">Already have an account? <button onClick={() => setView('login')} className="min-h-11 text-luxury-charcoal underline underline-offset-4">Sign in</button></p>
    </div>
    <div className="mt-10 hidden min-h-[420px] bg-[radial-gradient(ellipse_at_70%_35%,rgba(221,196,165,.28),transparent_40%),linear-gradient(145deg,#57483f,#2d2927)] p-10 text-white md:flex md:items-end"><p className="max-w-sm font-serif text-3xl leading-snug">Discover one-of-a-kind listings from GOSH sellers.</p></div>
  </section>;
}
