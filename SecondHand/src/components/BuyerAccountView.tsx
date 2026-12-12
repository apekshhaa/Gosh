import type { AuthUser, ViewState } from '../types';

export default function BuyerAccountView({ user, loading, setView, onLogout }: { user: AuthUser | null; loading: boolean; setView: (view: ViewState) => void; onLogout: () => void }) {
  if (loading) return <section className="mx-auto flex min-h-[55vh] max-w-4xl items-center justify-center px-6" role="status">Checking your account…</section>;
  if (!user) return <section className="mx-auto flex min-h-[55vh] max-w-2xl flex-col items-center justify-center px-6 text-center"><p className="text-xs uppercase tracking-wider text-luxury-gray">Your account</p><h1 className="mt-3 font-serif text-3xl">Sign in to continue</h1><p className="mt-3 text-sm text-luxury-gray">Your orders and saved listings are available after you sign in.</p><button onClick={() => setView('login')} className="mt-6 min-h-12 bg-luxury-charcoal px-6 text-xs font-semibold uppercase tracking-wider text-white">Sign in</button></section>;
  return <section className="mx-auto min-h-[60vh] max-w-5xl px-6 py-12 md:px-12 md:py-16">
    <p className="text-xs uppercase tracking-[.2em] text-luxury-gray">Your GOSH account</p><h1 className="mt-3 font-serif text-4xl">Hello, {user.name}</h1><p className="mt-3 text-sm text-luxury-gray">{user.email}</p>
    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <AccountLink title="Your orders" description="Review order status and item details." onClick={() => setView('orders')} />
      <AccountLink title="Wishlist" description="Return to the listings you have saved." onClick={() => setView('wishlist')} />
      <AccountLink title="Shopping bag" description="Review items before checkout." onClick={() => setView('cart')} />
      {(user.role === 'seller' || user.role === 'admin') && <AccountLink title="Seller Studio" description="Manage seller listings and orders." onClick={() => setView('seller')} />}
      {user.role === 'admin' && <AccountLink title="Admin dashboard" description="Open marketplace administration." onClick={() => setView('admin')} />}
    </div>
    <div className="mt-10 flex flex-wrap items-center justify-between gap-4 border-t border-luxury-border pt-6"><button onClick={() => setView('shop')} className="min-h-11 text-sm underline underline-offset-4">Continue shopping</button><button onClick={onLogout} className="min-h-11 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider">Sign out</button></div>
  </section>;
}

function AccountLink({ title, description, onClick }: { title: string; description: string; onClick: () => void }) {
  return <button onClick={onClick} className="min-h-36 border border-luxury-border p-5 text-left transition-colors hover:border-luxury-charcoal focus-visible:outline"><span className="font-serif text-xl">{title}</span><span className="mt-2 block text-sm leading-5 text-luxury-gray">{description}</span><span className="mt-4 block text-xs uppercase tracking-wider">Open →</span></button>;
}
