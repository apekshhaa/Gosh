import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AlertTriangle, CheckCircle2, Mail, ShieldAlert, X } from 'lucide-react';
import { apiRequest } from '../api/client';
import type { AuthUser, ViewState } from '../types';
import {
  ACCOUNT_CLOSURE_PHRASE,
  describeAccountClosureEligibility,
  requestAccountClosure,
  resendVerificationEmail,
  VERIFICATION_RESEND_COOLDOWN_SECONDS,
} from '../api/accountLifecycle';

type VerificationFeedback =
  | { kind: 'idle' }
  | { kind: 'sent'; message: string }
  | { kind: 'rate_limited'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'unavailable'; message: string };

type ClosureFeedback =
  | { kind: 'idle' }
  | { kind: 'restricted'; message: string; blockers?: string[] }
  | { kind: 'error'; message: string }
  | { kind: 'unavailable'; message: string }
  | { kind: 'closed'; message: string };

export default function BuyerAccountView({ user, loading, setView, onLogout, onUserUpdate, onAccountClosed }: { user: AuthUser | null; loading: boolean; setView: (view: ViewState) => void; onLogout: () => void; onUserUpdate: (user: AuthUser) => void; onAccountClosed: (message: string) => void }) {
  const [profileName, setProfileName] = useState(user?.name ?? '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');
  const [profileError, setProfileError] = useState('');
  const [resendBusy, setResendBusy] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [verificationFeedback, setVerificationFeedback] = useState<VerificationFeedback>({ kind: 'idle' });

  const [closureModalOpen, setClosureModalOpen] = useState(false);
  const [closurePhrase, setClosurePhrase] = useState('');
  const [closureBusy, setClosureBusy] = useState(false);
  const [closureFeedback, setClosureFeedback] = useState<ClosureFeedback>({ kind: 'idle' });
  const closeTriggerRef = useRef<HTMLButtonElement>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => setProfileName(user?.name ?? ''), [user?.id, user?.name]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((seconds) => (seconds <= 1 ? 0 : seconds - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!closureModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !closureBusy) {
        setClosureModalOpen(false);
        closeTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closureModalOpen, closureBusy]);

  if (loading) return <section className="mx-auto flex min-h-[55vh] max-w-4xl items-center justify-center px-6" role="status">Checking your account…</section>;
  if (!user) return <section className="mx-auto flex min-h-[55vh] max-w-2xl flex-col items-center justify-center px-6 text-center"><p className="text-xs uppercase tracking-wider text-luxury-gray">Your account</p><h1 className="mt-3 font-serif text-3xl">Sign in to continue</h1><p className="mt-3 text-sm text-luxury-gray">Your orders and saved listings are available after you sign in.</p><button onClick={() => setView('login')} className="mt-6 min-h-12 bg-luxury-charcoal px-6 text-xs font-semibold uppercase tracking-wider text-white">Sign in</button></section>;

  const verificationStatus: 'verified' | 'unverified' | 'unavailable' =
    typeof user.emailVerified === 'boolean'
      ? user.emailVerified
        ? 'verified'
        : 'unverified'
      : 'unavailable';

  const closureEligibility = describeAccountClosureEligibility(user);

  const handleResendVerification = async () => {
    if (resendBusy || resendCooldown > 0 || verificationStatus !== 'unverified') return;
    setResendBusy(true);
    setVerificationFeedback({ kind: 'idle' });
    try {
      const result = await resendVerificationEmail();
      if (result.status === 'sent') {
        setVerificationFeedback({ kind: 'sent', message: result.message });
        setResendCooldown(result.cooldownSeconds ?? VERIFICATION_RESEND_COOLDOWN_SECONDS);
      } else if (result.status === 'rate_limited') {
        setVerificationFeedback({ kind: 'rate_limited', message: result.message });
        setResendCooldown(result.retryAfterSeconds);
      } else if (result.status === 'unavailable') {
        setVerificationFeedback({ kind: 'unavailable', message: result.message });
      } else {
        setVerificationFeedback({ kind: 'error', message: result.message });
      }
    } catch {
      setVerificationFeedback({ kind: 'error', message: 'Verification email could not be requested right now.' });
    } finally {
      setResendBusy(false);
    }
  };

  const handleProfileSave = async (event: FormEvent) => {
    event.preventDefault();
    if (profileBusy) return;
    setProfileBusy(true);
    setProfileMessage('');
    setProfileError('');
    try {
      const result = await apiRequest<{ user: AuthUser }>('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ name: profileName }),
      });
      onUserUpdate(result.user);
      setProfileName(result.user.name);
      setProfileMessage('Your display name has been updated.');
    } catch (cause) {
      setProfileError(cause instanceof Error ? cause.message : 'Your display name could not be updated.');
    } finally {
      setProfileBusy(false);
    }
  };

  const openClosureModal = () => {
    setClosurePhrase('');
    setClosureFeedback({ kind: 'idle' });
    setClosureModalOpen(true);
  };

  const closeClosureModal = () => {
    if (closureBusy) return;
    setClosureModalOpen(false);
    closeTriggerRef.current?.focus();
  };

  const handleConfirmClosure = async () => {
    if (closureBusy || closureEligibility.state === 'restricted') return;
    setClosureBusy(true);
    setClosureFeedback({ kind: 'idle' });
    try {
      const result = await requestAccountClosure(closurePhrase);
      if (result.status === 'closed') {
        setClosureFeedback({ kind: 'closed', message: result.message });
        onAccountClosed(result.message);
      } else if (result.status === 'restricted') {
        setClosureFeedback({ kind: 'restricted', message: result.message, blockers: result.blockers });
      } else if (result.status === 'unavailable') {
        setClosureFeedback({ kind: 'unavailable', message: result.message });
      } else {
        setClosureFeedback({ kind: 'error', message: result.message });
      }
    } catch {
      setClosureFeedback({ kind: 'error', message: 'Account closure request could not be completed right now.' });
    } finally {
      setClosureBusy(false);
    }
  };

  return <section className="mx-auto min-h-[60vh] max-w-5xl px-4 py-10 sm:px-6 md:px-12 md:py-16">
    <p className="text-xs uppercase tracking-[.2em] text-luxury-gray">Your GOSH account</p>
    <div className="mt-3 flex flex-wrap items-baseline justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-serif text-3xl sm:text-4xl break-words">Hello, {user.name}</h1>
        <p className="mt-2 break-all text-sm text-luxury-gray">{user.email}</p>
      </div>
      {user.status && (
        <span className="border border-luxury-border px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-luxury-gray">
          Account {user.status}
        </span>
      )}
    </div>

    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <AccountLink title="Your orders" description="Review order status and item details." onClick={() => setView('orders')} />
      <AccountLink title="Wishlist" description="Return to the listings you have saved." onClick={() => setView('wishlist')} />
      <AccountLink title="Shopping bag" description="Review items before checkout." onClick={() => setView('cart')} />
      {(user.role === 'seller' || user.role === 'admin') && <AccountLink title="Seller Studio" description="Manage seller listings and orders." onClick={() => setView('seller')} />}
      {user.role === 'admin' && <AccountLink title="Admin dashboard" description="Open marketplace administration." onClick={() => setView('admin')} />}
    </div>

    <form onSubmit={(event) => void handleProfileSave(event)} className="mt-8 border border-luxury-border p-5 sm:p-7">
      <h2 className="font-serif text-xl">Display name</h2>
      <p className="mt-2 text-sm leading-6 text-luxury-gray">This name appears in your account and GOSH navigation.</p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label htmlFor="account-display-name" className="grid min-w-56 flex-1 gap-2 text-xs uppercase tracking-wider text-luxury-gray">
          Your name
          <input id="account-display-name" name="name" required minLength={2} maxLength={60} value={profileName} onChange={(event) => setProfileName(event.target.value)} disabled={profileBusy} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" />
        </label>
        <button type="submit" disabled={profileBusy || profileName.trim().length < 2 || profileName.trim() === user.name} className="min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50">
          {profileBusy ? 'Saving…' : 'Save name'}
        </button>
      </div>
      {profileMessage && <p role="status" className="mt-3 text-sm text-emerald-800">{profileMessage}</p>}
      {profileError && <p role="alert" className="mt-3 text-sm text-red-800">{profileError}</p>}
    </form>

    <section aria-labelledby="email-verification-heading" className="mt-10 border border-luxury-border p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center gap-3">
            <Mail className="h-4 w-4 text-luxury-gray" aria-hidden="true" />
            <h2 id="email-verification-heading" className="font-serif text-xl">Email verification</h2>
            {verificationStatus === 'verified' ? (
              <span className="inline-flex items-center gap-1.5 border border-emerald-700/30 bg-emerald-50 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-emerald-900">
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> Verified
              </span>
            ) : verificationStatus === 'unverified' ? (
              <span className="inline-flex items-center gap-1.5 border border-amber-700/30 bg-amber-50 px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-amber-950">
                <AlertTriangle className="h-3 w-3" aria-hidden="true" /> Unverified
              </span>
            ) : (
              <span className="border border-luxury-border px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-[0.14em] text-luxury-gray">
                Status unavailable
              </span>
            )}
          </div>
          <p className="mt-3 text-sm leading-6 text-luxury-gray">
            {verificationStatus === 'verified'
              ? `Your email address (${user.email}) is marked verified. Email verification confirms contact reachability only and does not represent identity or seller KYC verification.`
              : verificationStatus === 'unverified'
                ? `Your email address (${user.email}) is currently unverified. Contact verification helps protect recovery and security notifications.`
                : 'Email verification status was not provided by your current session payload.'}
          </p>
        </div>
        {verificationStatus === 'unverified' && (
          <button
            type="button"
            disabled={resendBusy || resendCooldown > 0}
            onClick={() => void handleResendVerification()}
            className="min-h-11 shrink-0 border border-luxury-charcoal px-4 text-xs font-semibold uppercase tracking-wider text-luxury-charcoal transition-colors hover:bg-luxury-charcoal hover:text-white disabled:opacity-50"
          >
            {resendBusy
              ? 'Requesting…'
              : resendCooldown > 0
                ? `Resend available in ${resendCooldown}s`
                : 'Resend verification email'}
          </button>
        )}
      </div>

      {verificationFeedback.kind === 'sent' && (
        <p role="status" className="mt-4 border border-luxury-border bg-[#FBFBFA] p-3 text-sm text-luxury-charcoal">
          {verificationFeedback.message}
        </p>
      )}
      {verificationFeedback.kind === 'rate_limited' && (
        <p role="alert" className="mt-4 border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {verificationFeedback.message}
        </p>
      )}
      {verificationFeedback.kind === 'unavailable' && (
        <div role="status" className="mt-4 border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950">
          <p className="font-mono text-[10px] uppercase tracking-[0.14em]">Verification delivery unavailable</p>
          <p className="mt-1">{verificationFeedback.message}</p>
        </div>
      )}
      {verificationFeedback.kind === 'error' && (
        <p role="alert" className="mt-4 border border-red-300 bg-red-50 p-3 text-sm text-red-900">
          {verificationFeedback.message}
        </p>
      )}
    </section>

    <section aria-labelledby="danger-zone-heading" className="mt-8 border border-red-300/80 p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <div className="flex items-center gap-2 text-red-900">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            <p className="font-mono text-[10px] uppercase tracking-[0.18em]">Danger zone</p>
          </div>
          <h2 id="danger-zone-heading" className="mt-2 font-serif text-xl text-luxury-charcoal">Close account</h2>
          <p className="mt-2 text-sm leading-6 text-luxury-gray">
            Account closure immediately blocks sign-in and seller activity and invalidates all active sessions. Closure is distinct from full personal-data deletion: existing orders, financial ledgers, and audit records are preserved for documented operational and legal retention purposes.
          </p>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-xs leading-5 text-luxury-gray">
            <li>Active orders, pending seller listings, pending payouts, and open refunds or disputes are evaluated by the backend before closure can proceed.</li>
            <li>Old sessions and tokens cannot restore access after closure is confirmed.</li>
          </ul>
          {closureEligibility.state === 'restricted' && (
            <p role="status" className="mt-3 border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
              {closureEligibility.summary}
            </p>
          )}
        </div>
        <button
          ref={closeTriggerRef}
          type="button"
          onClick={openClosureModal}
          className="min-h-11 shrink-0 border border-red-700 px-5 text-xs font-semibold uppercase tracking-wider text-red-800 transition-colors hover:bg-red-800 hover:text-white"
        >
          Close account
        </button>
      </div>
    </section>

    <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-luxury-border pt-6">
      <button onClick={() => setView('shop')} className="min-h-11 text-sm underline underline-offset-4">Continue shopping</button>
      <button onClick={onLogout} className="min-h-11 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider">Sign out</button>
    </div>

    {closureModalOpen && (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
        <div
          ref={modalRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-account-modal-title"
          className="max-h-[90vh] w-full max-w-lg overflow-y-auto border border-luxury-border bg-luxury-sand p-5 shadow-2xl sm:p-8"
        >
          <div className="flex items-start justify-between gap-4 border-b border-luxury-border pb-4">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-red-800">Confirm account closure</p>
              <h3 id="close-account-modal-title" className="mt-1 font-serif text-2xl">Close your GOSH account?</h3>
            </div>
            <button
              type="button"
              disabled={closureBusy}
              onClick={closeClosureModal}
              aria-label="Close modal"
              className="inline-flex h-10 w-10 items-center justify-center text-luxury-gray hover:text-luxury-charcoal disabled:opacity-50"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="mt-4 space-y-3 text-sm leading-6 text-luxury-gray">
            <p>{closureEligibility.summary}</p>
            <ul className="list-disc space-y-1 pl-5 text-xs leading-5">
              <li>Active orders, seller listings, pending payouts, and open refunds/disputes may restrict closure until resolved.</li>
              <li>Confirmed closure blocks future sign-in and rotates your session version immediately; order and financial audit records remain retained.</li>
            </ul>
          </div>

          {closureFeedback.kind === 'restricted' && (
            <div role="alert" className="mt-4 border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
              <p className="font-medium">{closureFeedback.message}</p>
              {closureFeedback.blockers && closureFeedback.blockers.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs">
                  {closureFeedback.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
                </ul>
              )}
            </div>
          )}
          {closureFeedback.kind === 'unavailable' && (
            <div role="status" className="mt-4 border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em]">Closure unavailable</p>
              <p className="mt-1">{closureFeedback.message}</p>
            </div>
          )}
          {closureFeedback.kind === 'error' && (
            <p role="alert" className="mt-4 border border-red-300 bg-red-50 p-3 text-sm text-red-900">
              {closureFeedback.message}
            </p>
          )}
          {closureFeedback.kind === 'closed' && (
            <p role="status" className="mt-4 border border-luxury-border bg-[#FBFBFA] p-3 text-sm text-luxury-charcoal">
              {closureFeedback.message}
            </p>
          )}

          {closureEligibility.state !== 'restricted' && closureFeedback.kind !== 'closed' && (
            <div className="mt-5 grid gap-2">
              <label htmlFor="closure-confirmation-input" className="text-xs uppercase tracking-wider text-luxury-gray">
                Type <span className="font-mono font-semibold text-luxury-charcoal">{ACCOUNT_CLOSURE_PHRASE}</span> to confirm
              </label>
              <input
                id="closure-confirmation-input"
                type="text"
                autoComplete="off"
                value={closurePhrase}
                onChange={(event) => setClosurePhrase(event.target.value)}
                disabled={closureBusy}
                className="min-h-11 border border-luxury-border bg-transparent px-3 font-mono text-sm text-luxury-charcoal"
              />
            </div>
          )}

          <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-luxury-border pt-4">
            <button
              type="button"
              disabled={closureBusy}
              onClick={closeClosureModal}
              className="min-h-11 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider disabled:opacity-50"
            >
              Cancel
            </button>
            {closureEligibility.state !== 'restricted' && closureFeedback.kind !== 'closed' && (
              <button
                type="button"
                disabled={closureBusy || closurePhrase.trim() !== ACCOUNT_CLOSURE_PHRASE}
                onClick={() => void handleConfirmClosure()}
                className="min-h-11 bg-red-800 px-5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-40"
              >
                {closureBusy ? 'Checking eligibility…' : 'Confirm account closure'}
              </button>
            )}
          </div>
        </div>
      </div>
    )}
  </section>;
}

function AccountLink({ title, description, onClick }: { title: string; description: string; onClick: () => void }) {
  return <button onClick={onClick} className="min-h-36 border border-luxury-border p-5 text-left transition-colors hover:border-luxury-charcoal focus-visible:outline"><span className="font-serif text-xl">{title}</span><span className="mt-2 block text-sm leading-5 text-luxury-gray">{description}</span><span className="mt-4 block text-xs uppercase tracking-wider">Open →</span></button>;
}
