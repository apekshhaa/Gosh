import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, apiRequest } from '../api/client';
import { resolveProductImageUrl } from '../api/products';
import { getPublicConfig, type PublicConfig } from '../api/publicConfig';
import type { ViewState } from '../types';
import ProductImage from './ProductImage';
import SellerOrdersSection, { type SellerOrder, type SellerPayout } from './SellerOrdersSection';
import { formatPayoutFailureReason, formatPayoutStatus } from '../utils/orders';

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MIN_IMAGE_BYTES = 16;

type Account = { id: string; name: string; email: string; role: 'buyer' | 'seller' | 'admin' };
type SellerApplication = { status: 'pending' | 'approved' | 'rejected' | 'suspended'; displayName: string; address: { city: string; state: string; country: string }; rejectionReason?: string };
type Listing = { _id: string; title: string; description: string; category: string; subcategory: string; brand?: string; size: string; condition: string; pricePaise: number; inventory: number; images?: string[]; imageUrls?: string[]; imageUrl?: string; status: string; rejectionReason?: string };
type ListingImage = { key: string; file?: File; storedUrl?: string; previewUrl: string };

export default function SellerStudioView({ setView, onSessionChange }: { setView: (view: ViewState) => void; onSessionChange?: (account: Account | null) => void }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [application, setApplication] = useState<SellerApplication | null>(null);
  const [listings, setListings] = useState<Listing[]>([]);
  const [orders, setOrders] = useState<SellerOrder[]>([]);
  const [payouts, setPayouts] = useState<SellerPayout[]>([]);
  const [payoutProviderEnabled, setPayoutProviderEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [publicConfig, setPublicConfig] = useState<PublicConfig | null>(null);
  const [publicConfigError, setPublicConfigError] = useState(false);
  const [publicConfigLoaded, setPublicConfigLoaded] = useState(false);
  const [applicationActionMessage, setApplicationActionMessage] = useState('');
  const [applicationActionError, setApplicationActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [form, setForm] = useState({ title: '', description: '', category: 'womens', subcategory: 'tops', brand: '', size: 'M', condition: 'excellent', price: '', inventory: '1' });
  const [editId, setEditId] = useState('');
  const [listingImages, setListingImages] = useState<ListingImage[]>([]);
  const listingImagesRef = useRef<ListingImage[]>([]);
  const imageKeyRef = useRef(0);
  const [imageError, setImageError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [applicationForm, setApplicationForm] = useState({ displayName: '', legalName: '', line1: '', city: '', state: '', postalCode: '', country: 'IN', agreementAccepted: false });

  const replaceListingImages = (next: ListingImage[]) => {
    const retainedKeys = new Set(next.map((image) => image.key));
    for (const previous of listingImagesRef.current) {
      if (previous.file && !retainedKeys.has(previous.key)) URL.revokeObjectURL(previous.previewUrl);
    }
    listingImagesRef.current = next;
    setListingImages(next);
  };

  useEffect(() => () => {
    for (const image of listingImagesRef.current) {
      if (image.file) URL.revokeObjectURL(image.previewUrl);
    }
  }, []);

  const editingListing = useMemo(
    () => (editId ? listings.find((listing) => listing._id === editId) || null : null),
    [editId, listings],
  );

  const loadAccount = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const result = await apiRequest<{ user: Account }>('/auth/me');
      setAccount(result.user);
      try {
        const current = await apiRequest<{ application: SellerApplication }>('/seller/me');
        setApplication(current.application);
      } catch (cause) {
        if (!(cause instanceof ApiError && cause.status === 404)) throw cause;
        setApplication(null);
      }
      if (result.user.role === 'seller') {
        const [own, sellerOrders, payoutLedger] = await Promise.all([
          apiRequest<{ products: Listing[] }>('/seller/products?limit=100'),
          apiRequest<{ orders: SellerOrder[] }>('/orders/seller?limit=100'),
          apiRequest<{ payouts: SellerPayout[]; enabled?: boolean }>('/orders/seller/payouts'),
        ]);
        setListings(own.products);
        setOrders(sellerOrders.orders);
        setPayouts(payoutLedger.payouts);
        setPayoutProviderEnabled(Boolean(payoutLedger.enabled));
      } else { setListings([]); setOrders([]); setPayouts([]); setPayoutProviderEnabled(false); }
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) { setAccount(null); setApplication(null); setListings([]); setOrders([]); setPayouts([]); setPayoutProviderEnabled(false); }
      else setError(cause instanceof Error ? cause.message : 'Seller information could not be loaded.');
      return false;
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { void loadAccount(); }, [loadAccount]);

  useEffect(() => {
    let active = true;
    getPublicConfig()
      .then((config) => { if (active) { setPublicConfig(config); setPublicConfigLoaded(true); } })
      .catch(() => { if (active) { setPublicConfigError(true); setPublicConfigLoaded(true); } });
    return () => { active = false; };
  }, []);

  const handleFilesChange = (files: FileList | null) => {
    const selected = Array.from(files || []);
    const remainingSlots = Math.max(0, 5 - listingImages.length);
    const nextImages: ListingImage[] = [];
    const errors: string[] = [];
    for (const file of selected) {
      if (nextImages.length >= remainingSlots) {
        errors.push('A listing can have no more than 5 photos.');
        break;
      }
      if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
        errors.push(`${file.name}: choose a JPEG, PNG, or WebP image.`);
        continue;
      }
      if (file.size < MIN_IMAGE_BYTES || file.size > MAX_IMAGE_BYTES) {
        errors.push(`${file.name}: image must be between 16 bytes and 5 MB.`);
        continue;
      }
      nextImages.push({
        key: `upload-${imageKeyRef.current++}`,
        file,
        previewUrl: URL.createObjectURL(file),
      });
    }
    replaceListingImages([...listingImages, ...nextImages]);
    setImageError(errors.join(' '));
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const resetListingForm = () => {
    setEditId('');
    setImageError('');
    setForm({ title: '', description: '', category: 'womens', subcategory: 'tops', brand: '', size: 'M', condition: 'excellent', price: '', inventory: '1' });
    replaceListingImages([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const signInOrRegister = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const path = mode === 'login' ? '/auth/login' : '/auth/register';
      const body = mode === 'login' ? { email, password } : { name, email, password };
      const result = await apiRequest<{ user: Account }>(path, { method: 'POST', body: JSON.stringify(body) });
      setAccount(result.user);
      onSessionChange?.(result.user);
      const refreshed = await loadAccount();
      if (refreshed) setMessage('You are signed in.');
      else setMessage('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Sign in failed.'); }
    finally { setBusy(false); }
  };

  const signOut = async () => {
    setBusy(true);
    try { await apiRequest('/auth/logout', { method: 'POST', body: '{}' }); setAccount(null); onSessionChange?.(null); setApplication(null); setListings([]); setOrders([]); setPayouts([]); setPayoutProviderEnabled(false); setMessage('You are signed out.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Sign out failed.'); }
    finally { setBusy(false); }
  };

  const submitSellerApplication = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const result = await apiRequest<{ application: SellerApplication }>('/seller/apply', {
        method: 'POST',
        body: JSON.stringify({
          displayName: applicationForm.displayName,
          legalName: applicationForm.legalName,
          address: { line1: applicationForm.line1, city: applicationForm.city, state: applicationForm.state, postalCode: applicationForm.postalCode, country: applicationForm.country },
          agreementAccepted: applicationForm.agreementAccepted,
        }),
      });
      setApplication(result.application);
      setApplicationActionMessage('');
      setApplicationActionError('');
      setMessage('Seller application submitted for review.');
      await loadAccount();
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Seller application could not be submitted.'); }
    finally { setBusy(false); }
  };

  const copyApplicationDetails = async () => {
    if (!account || !application) return;
    setApplicationActionMessage('');
    setApplicationActionError('');
    const details = [
      'GOSH seller application',
      `Applicant: ${account.name}`,
      `Email: ${account.email}`,
      `Shop name: ${application.displayName}`,
      `Location: ${[application.address.city, application.address.state, application.address.country].filter(Boolean).join(', ')}`,
      'Status: Pending review',
    ].join('\n');
    try {
      await navigator.clipboard.writeText(details);
      setApplicationActionMessage('Application details copied.');
    } catch {
      setApplicationActionError('Could not copy application details. Please select and copy them manually.');
    }
  };

  const applicationWhatsAppMessage = account && application
    ? `Hey! I just applied to open a seller shop on GOSH (${application.displayName} / ${account.email}). Could you review my seller application?`
    : '';

  const createListing = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    let listingSaved = false;
    const uploadedUrls: string[] = [];
    try {
      if (listingImages.length > 5) throw new Error('A listing can have no more than 5 photos.');
      const imageUrls: string[] = [];
      for (const listingImage of listingImages) {
        if (listingImage.file) {
          const image = await fileAsDataUrl(listingImage.file);
          const uploaded = await apiRequest<{ imageUrl: string }>('/seller/products/images', { method: 'POST', body: JSON.stringify({ image }) });
          uploadedUrls.push(uploaded.imageUrl);
          imageUrls.push(uploaded.imageUrl);
        } else if (listingImage.storedUrl) {
          imageUrls.push(listingImage.storedUrl);
        }
      }
      const body = { title: form.title, description: form.description, category: form.category, subcategory: form.subcategory, brand: form.brand || undefined, size: form.size, condition: form.condition, pricePaise: Math.round(Number(form.price) * 100), inventory: Math.max(1, Math.trunc(Number(form.inventory))), images: imageUrls };
      if (editId) {
        await apiRequest(`/seller/products/${editId}`, { method: 'PATCH', body: JSON.stringify(body) });
      } else {
        await apiRequest('/seller/products', { method: 'POST', body: JSON.stringify(body) });
      }
      listingSaved = true;
      const oldUrls = editingListing ? getListingImageUrls(editingListing) : [];
      const removedUrls = oldUrls.filter((url) => !imageUrls.includes(url));
      let cleanupMessage = '';
      if (removedUrls.length) {
        try {
          await apiRequest('/seller/products/images', { method: 'DELETE', body: JSON.stringify({ imageUrls: removedUrls }) });
        } catch {
          cleanupMessage = ' Some removed photos could not be cleaned up; they are no longer attached to this listing.';
        }
      }
      setMessage(editId
        ? `Listing updated and submitted for review.${cleanupMessage}`
        : `Listing submitted for review. It will appear in the collection after approval.${cleanupMessage}`);
      resetListingForm();
      await loadAccount();
    } catch (cause) {
      let errorMessage = cause instanceof Error ? cause.message : 'Listing could not be submitted.';
      if (!listingSaved && uploadedUrls.length) {
        try {
          await apiRequest('/seller/products/images', { method: 'DELETE', body: JSON.stringify({ imageUrls: uploadedUrls }) });
        } catch {
          errorMessage += ' Uploaded photos could not be cleaned up automatically.';
        }
      }
      setError(errorMessage);
    }
    finally { setBusy(false); }
  };

  const archiveListing = async (id: string) => {
    setBusy(true); setError('');
    try { await apiRequest(`/seller/products/${id}`, { method: 'DELETE' }); setListings((items) => items.map((item) => item._id === id ? { ...item, status: 'removed' } : item)); setMessage('Listing archived.'); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Listing could not be archived.'); }
    finally { setBusy(false); }
  };

  const editListing = (listing: Listing) => {
    setEditId(listing._id);
    setImageError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
    setForm({
      title: listing.title,
      description: listing.description,
      category: listing.category,
      subcategory: listing.subcategory,
      brand: listing.brand || '',
      size: listing.size,
      condition: listing.condition,
      price: (listing.pricePaise / 100).toFixed(2),
      inventory: String(listing.inventory ?? 1),
    });
    replaceListingImages(getListingImageUrls(listing).map((storedUrl, index) => ({
      key: `stored-${listing._id}-${index}`,
      storedUrl,
      previewUrl: resolveProductImageUrl(storedUrl),
    })));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const updateOrderStatus = async (id: string, status: 'processing'): Promise<boolean> => {
    setBusy(true); setError(''); setMessage('');
    try {
      await apiRequest<{ order: SellerOrder }>(`/orders/seller/${id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setMessage(`Order status updated to ${status}.`);
      await loadAccount();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Order status could not be updated.');
      return false;
    } finally { setBusy(false); }
  };

  const submitShipment = async (input: { orderId: string; courierName: string; trackingId: string; shippedAt: string }): Promise<string | null> => {
    setBusy(true); setError(''); setMessage('');
    try {
      await apiRequest(`/orders/seller/${input.orderId}/shipment`, {
        method: 'POST',
        body: JSON.stringify({ courierName: input.courierName, trackingId: input.trackingId, shippedAt: input.shippedAt }),
      });
      setMessage('Shipment submitted. Delivery still requires independent verification; no payout was initiated.');
      await loadAccount();
      return null;
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : 'Shipment could not be submitted.';
      setError(msg);
      return msg;
    } finally { setBusy(false); }
  };

  const jumpToSection = (sectionId: string) => {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return <section className="mx-auto min-h-[60vh] max-w-5xl px-4 py-10 sm:px-6 md:py-16" aria-labelledby="seller-studio-title">
    <button onClick={() => setView('about')} className="mb-6 min-h-10 text-xs uppercase tracking-wider text-luxury-gray underline underline-offset-4">Back to GOSH</button>
    <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-luxury-gray">Seller workspace</p>
    <h1 id="seller-studio-title" className="mt-2 font-serif text-3xl text-luxury-charcoal">Your GOSH listings</h1>
    <p className="mt-3 max-w-2xl text-sm leading-6 text-luxury-gray">Manage your listings, fulfillment updates, and payout snapshots. Payment collection and payout transfers remain disabled in this workspace.</p>
    {error && <div role="alert" className="mt-6 flex flex-wrap items-center justify-between gap-3 border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"><span>{error}</span><button type="button" onClick={() => void loadAccount()} className="min-h-9 underline underline-offset-4">Retry</button></div>}
    {message && <p role="status" className="mt-6 border border-luxury-border px-4 py-3 text-sm">{message}</p>}
    {loading ? <div className="mt-8 space-y-4" role="status" aria-label="Loading seller workspace">
      <p className="text-sm text-luxury-gray">Loading your seller workspace…</p>
      <div className="h-14 animate-pulse border border-luxury-border bg-[#FBFBFA]" />
      <div className="h-64 animate-pulse border border-luxury-border bg-[#FBFBFA]" />
    </div> : !account ? <form onSubmit={signInOrRegister} className="mt-8 grid max-w-xl gap-4 border border-luxury-border p-5 sm:p-7">
      <h2 className="font-serif text-xl">{mode === 'login' ? 'Sign in to continue' : 'Create a buyer account'}</h2>
      {mode === 'register' && <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Name<input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>}
      <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Email<input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
      <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Password<input required minLength={10} maxLength={128} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
      <button disabled={busy} className="min-h-12 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-widest text-white disabled:opacity-50">{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create account'}</button>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" onClick={() => setMode(mode === 'login' ? 'register' : 'login')} className="min-h-10 text-left text-xs underline underline-offset-4">{mode === 'login' ? 'New to GOSH? Create a buyer account' : 'Already have an account? Sign in'}</button>
        {mode === 'login' && <button type="button" onClick={() => setView('forgot-password')} className="min-h-10 text-xs underline underline-offset-4">Forgot password?</button>}
      </div>
    </form> : <>
      <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-y border-luxury-border py-4 text-sm"><span className="break-all">{account.name} · {account.email} · {account.role}</span><button onClick={() => void signOut()} disabled={busy} className="min-h-10 underline underline-offset-4">Sign out</button></div>
      {account.role !== 'seller' ? <div className="mt-8 border border-luxury-border p-5 sm:p-7">
        <h2 className="font-serif text-xl">Seller application</h2>
        <p className="mt-3 text-sm text-luxury-gray">{application ? <>Application status: <strong className="capitalize text-luxury-charcoal">{application.status}</strong>{application.rejectionReason && <span className="mt-2 block">Review note: {application.rejectionReason}</span>}</> : 'No seller application is linked to this account yet.'}</p>
        {(!application || application.status === 'rejected') ? <form onSubmit={submitSellerApplication} className="mt-6 grid gap-4">
          <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Store name<input required minLength={2} maxLength={80} value={applicationForm.displayName} onChange={(event) => setApplicationForm({ ...applicationForm, displayName: event.target.value })} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
          <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Legal name<input required minLength={2} maxLength={120} value={applicationForm.legalName} onChange={(event) => setApplicationForm({ ...applicationForm, legalName: event.target.value })} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
          <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Address line 1<input required minLength={3} maxLength={200} value={applicationForm.line1} onChange={(event) => setApplicationForm({ ...applicationForm, line1: event.target.value })} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">City<input required minLength={2} maxLength={100} value={applicationForm.city} onChange={(event) => setApplicationForm({ ...applicationForm, city: event.target.value })} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">State<input required minLength={2} maxLength={100} value={applicationForm.state} onChange={(event) => setApplicationForm({ ...applicationForm, state: event.target.value })} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Postal code<input required minLength={3} maxLength={20} value={applicationForm.postalCode} onChange={(event) => setApplicationForm({ ...applicationForm, postalCode: event.target.value })} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Country code<input required maxLength={2} value={applicationForm.country} onChange={(event) => setApplicationForm({ ...applicationForm, country: event.target.value.toUpperCase() })} className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
          </div>
          <label className="flex items-start gap-3 text-sm"><input required type="checkbox" checked={applicationForm.agreementAccepted} onChange={(event) => setApplicationForm({ ...applicationForm, agreementAccepted: event.target.checked })} className="mt-1" /><span>I confirm the seller agreement and application details.</span></label>
          <button disabled={busy} className="min-h-12 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-widest text-white disabled:opacity-50">{busy ? 'Submitting…' : application?.status === 'rejected' ? 'Resubmit application' : 'Submit seller application'}</button>
        </form> : application.status === 'pending' ? <>
          <p className="mt-5 text-sm text-luxury-gray">Your application is awaiting manual review.</p>
          <div className="mt-4 flex flex-wrap gap-3">
            {publicConfig?.whatsappNumber && <a
              href={`https://wa.me/${publicConfig.whatsappNumber}?text=${encodeURIComponent(applicationWhatsAppMessage)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-11 items-center justify-center bg-luxury-charcoal px-4 text-xs font-semibold uppercase tracking-wider text-white"
            >Message GOSH on WhatsApp to Fast-Track Approval</a>}
            <button type="button" onClick={() => void copyApplicationDetails()} className="min-h-11 border border-luxury-border px-4 text-xs font-semibold uppercase tracking-wider">
              Copy Application Details
            </button>
          </div>
          {publicConfigLoaded && !publicConfig?.whatsappNumber && <p className="mt-3 text-xs text-luxury-gray">
            {publicConfigError ? 'WhatsApp contact details could not be loaded. You can copy your application details instead.' : 'WhatsApp contact is not configured. You can copy your application details instead.'}
          </p>}
          {applicationActionMessage && <p role="status" className="mt-3 text-sm text-luxury-gray">{applicationActionMessage}</p>}
          {applicationActionError && <p role="alert" className="mt-3 text-sm text-red-700">{applicationActionError}</p>}
        </> : null}
      </div> : application?.status !== 'approved' ? <p className="mt-8 border border-luxury-border p-5 text-sm">Seller access is unavailable until your application is approved.</p> : <>
        <nav aria-label="Seller Studio sections" className="mt-6 flex flex-wrap gap-2">
          <button type="button" onClick={() => jumpToSection('seller-listing-form')} className="min-h-10 border border-luxury-border px-3.5 text-xs uppercase tracking-wider hover:border-luxury-charcoal">
            {editId ? 'Edit listing' : 'Submit listing'}
          </button>
          <button type="button" onClick={() => jumpToSection('seller-listings')} className="min-h-10 border border-luxury-border px-3.5 text-xs uppercase tracking-wider hover:border-luxury-charcoal">
            Listings ({listings.length})
          </button>
          <button type="button" onClick={() => jumpToSection('seller-orders')} className="min-h-10 border border-luxury-border px-3.5 text-xs uppercase tracking-wider hover:border-luxury-charcoal">
            Orders ({orders.length})
          </button>
          <button type="button" onClick={() => jumpToSection('seller-payouts')} className="min-h-10 border border-luxury-border px-3.5 text-xs uppercase tracking-wider hover:border-luxury-charcoal">
            Payout ledger ({payouts.length})
          </button>
        </nav>

        <form id="seller-listing-form" onSubmit={createListing} className="mt-6 grid gap-4 border border-luxury-border p-4 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif text-xl">{editId ? 'Edit listing and resubmit for review' : 'Submit a listing for review'}</h2>
            {editId && (
              <button type="button" onClick={resetListingForm} className="min-h-10 text-xs uppercase tracking-wider text-luxury-gray underline underline-offset-4 hover:text-luxury-charcoal">
                Cancel edit
              </button>
            )}
          </div>
          <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Title<input required minLength={2} maxLength={160} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} className="min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
          <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Description<textarea required minLength={10} maxLength={5000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} className="min-h-24 w-full border border-luxury-border bg-transparent p-3 text-sm normal-case text-luxury-charcoal" /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Department<select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} className="min-h-11 w-full border border-luxury-border bg-luxury-sand px-3 text-sm normal-case text-luxury-charcoal"><option value="womens">Women</option><option value="mens">Men</option><option value="children">Children</option><option value="accessories">Accessories</option></select></label>
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Category<input required maxLength={80} value={form.subcategory} onChange={(event) => setForm({ ...form, subcategory: event.target.value })} className="min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Brand<input maxLength={100} value={form.brand} onChange={(event) => setForm({ ...form, brand: event.target.value })} className="min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Size<input required maxLength={30} value={form.size} onChange={(event) => setForm({ ...form, size: event.target.value })} className="min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Condition<select value={form.condition} onChange={(event) => setForm({ ...form, condition: event.target.value })} className="min-h-11 w-full border border-luxury-border bg-luxury-sand px-3 text-sm normal-case text-luxury-charcoal"><option value="pristine">Pristine</option><option value="excellent">Excellent</option><option value="very_good">Very good</option><option value="good">Good</option></select></label>
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Price (₹)<input required type="number" min="0.01" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} className="min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
            <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">Inventory<input required type="number" min="1" step="1" value={form.inventory} onChange={(event) => setForm({ ...form, inventory: event.target.value })} className="min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm normal-case text-luxury-charcoal" /></label>
            <div className="grid gap-2">
              <label className="grid gap-2 text-xs uppercase tracking-wider text-luxury-gray">
                Photos ({listingImages.length}/5; JPEG, PNG, or WebP; max 5 MB each)
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp"
                  disabled={listingImages.length >= 5}
                  onChange={(event) => handleFilesChange(event.target.files)}
                  className="min-h-11 w-full max-w-full py-2 text-xs normal-case text-luxury-charcoal"
                />
              </label>
              {imageError && <p role="alert" className="text-xs text-red-800">{imageError}</p>}
            </div>
          </div>

          {listingImages.length > 0 && (
            <div role="region" aria-label="Preview and arrange listing photos" className="border border-luxury-border bg-[#FBFBFA] p-4">
              <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.14em] text-luxury-gray">Preview and arrange listing photos</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
                {listingImages.map((image, index) => (
                  <div key={image.key} className="min-w-0 border border-luxury-border bg-luxury-sand p-2">
                    <div className="aspect-[3/4] overflow-hidden">
                      <ProductImage src={image.previewUrl} alt={`Listing photo ${index + 1}`} className="h-full w-full object-cover" />
                    </div>
                    <p className="mt-2 truncate text-[10px] text-luxury-gray">{image.file?.name || 'Uploaded photo'}</p>
                    <div className="mt-2 flex flex-wrap gap-1">
                      <button type="button" disabled={index === 0} onClick={() => {
                        const next = [...listingImages]; [next[index - 1], next[index]] = [next[index]!, next[index - 1]!]; replaceListingImages(next);
                      }} aria-label={`Move photo ${index + 1} earlier`} className="min-h-8 border border-luxury-border px-2 text-[10px] disabled:opacity-40">↑</button>
                      <button type="button" disabled={index === listingImages.length - 1} onClick={() => {
                        const next = [...listingImages]; [next[index], next[index + 1]] = [next[index + 1]!, next[index]!]; replaceListingImages(next);
                      }} aria-label={`Move photo ${index + 1} later`} className="min-h-8 border border-luxury-border px-2 text-[10px] disabled:opacity-40">↓</button>
                      <button type="button" onClick={() => replaceListingImages(listingImages.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove photo ${index + 1}`} className="min-h-8 border border-luxury-border px-2 text-[10px] text-red-800">Remove</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-3">
            <button disabled={busy} className="min-h-12 flex-1 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-widest text-white disabled:opacity-50">{busy ? 'Submitting…' : editId ? 'Update listing' : 'Submit for review'}</button>
            {editId && <button type="button" disabled={busy} onClick={resetListingForm} className="min-h-12 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-widest disabled:opacity-50">Cancel</button>}
          </div>
        </form>

        <div id="seller-listings" className="mt-10"><h2 className="font-serif text-2xl">Your listings</h2>{listings.length ? <ul className="mt-4 divide-y divide-luxury-border border-y border-luxury-border">{listings.map((listing) => { const firstImage = getListingImageUrls(listing)[0]; return <li key={listing._id} className="flex flex-wrap items-center justify-between gap-4 py-4"><div className="flex min-w-0 flex-1 items-center gap-4"><div className="h-20 w-16 shrink-0 overflow-hidden bg-luxury-sand">{firstImage ? <ProductImage src={resolveProductImageUrl(firstImage)} alt={listing.title} className="h-full w-full object-cover"/> : <ProductImage alt={listing.title} className="h-full w-full"/>}</div><div className="min-w-0 flex-1"><h3 className="break-words font-medium">{listing.title}</h3><p className="mt-1 text-xs capitalize text-luxury-gray">{listing.status.replace('_', ' ')} · ₹{(listing.pricePaise / 100).toFixed(2)} · {listing.inventory ?? 1} in stock</p>{listing.rejectionReason && <p className="mt-1 break-words text-xs text-luxury-gray">Review note: {listing.rejectionReason}</p>}</div></div>{!['removed', 'sold'].includes(listing.status) && <div className="flex flex-wrap gap-2"><button disabled={busy} onClick={() => editListing(listing)} className="min-h-11 border border-luxury-border px-4 text-xs uppercase tracking-wider disabled:opacity-50">Edit</button><button disabled={busy} onClick={() => void archiveListing(listing._id)} className="min-h-11 border border-luxury-border px-4 text-xs uppercase tracking-wider disabled:opacity-50">Archive</button></div>}</li>; })}</ul> : <div className="mt-4 border border-dashed border-luxury-border p-8 text-center"><p className="font-serif text-lg">You have not submitted any listings yet.</p><p className="mt-2 text-xs text-luxury-gray">Submitted pieces enter moderation review before appearing in the public collection.</p><button type="button" onClick={() => jumpToSection('seller-listing-form')} className="mt-4 min-h-11 border border-luxury-charcoal px-4 text-xs uppercase tracking-wider">Create your first listing</button></div>}</div>
        <div id="seller-orders">
          <SellerOrdersSection
            orders={orders}
            payouts={payouts}
            payoutProviderEnabled={payoutProviderEnabled}
            busy={busy}
            onMarkProcessing={(id) => updateOrderStatus(id, 'processing')}
            onSubmitShipment={submitShipment}
          />
        </div>
        <div id="seller-payouts" className="mt-12"><h2 className="font-serif text-2xl">Payout ledger</h2><p className="mt-2 text-xs text-luxury-gray">Pending or blocked records are not money transferred. Paid manual_upi entries are admin-recorded transfers; payout eligibility still requires trusted delivery verification.</p>{payouts.length ? <ul className="mt-4 divide-y divide-luxury-border border-y border-luxury-border">{payouts.map((payout) => { const orderRef = payout.order && typeof payout.order === 'object' ? payout.order.orderNumber : undefined; return <li key={payout._id} className="py-4"><p className="break-all font-mono text-xs">{orderRef ? `${orderRef} · ` : ''}{formatPayoutStatus(payout.status)} · {payout.providerName}</p><p className="mt-1 text-sm">Product ₹{(payout.productSubtotalPaise / 100).toFixed(2)} − {payout.commissionRateBps / 100}% fee ₹{(payout.commissionAmountPaise / 100).toFixed(2)} = seller payout ₹{(payout.sellerNetPaise / 100).toFixed(2)}</p>{payout.providerReference && <p className="mt-1 text-xs text-luxury-gray">Transfer reference: {payout.providerReference}</p>}{payout.failureReason && <p className="mt-1 text-xs text-luxury-gray">{formatPayoutFailureReason(payout.failureReason)}</p>}</li>; })}</ul> : <p className="mt-4 border border-dashed border-luxury-border p-6 text-center text-sm text-luxury-gray">No payout records yet.</p>}</div>
      </>}
    </>}
  </section>;
}

function fileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The selected image could not be read.'));
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('The selected image is invalid.'));
    reader.readAsDataURL(file);
  });
}

function getListingImageUrls(listing: Listing): string[] {
  if (listing.images?.length) return listing.images;
  if (listing.imageUrls?.length) return listing.imageUrls;
  return listing.imageUrl ? [listing.imageUrl] : [];
}
