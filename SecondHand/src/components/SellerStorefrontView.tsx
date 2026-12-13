import type { Product, ViewState } from '../types';
import ShopView from './ShopView';
import { getProductSellerName, getSellerSlug } from '../utils/sellers';

interface Props {
  slug: string;
  products: Product[];
  dataState: 'loading' | 'ready' | 'error';
  onRetry: () => void;
  setView: (view: ViewState) => void;
  setSelectedProduct: (product: Product) => void;
  wishlist: Product[];
  onToggleWishlist: (product: Product) => void;
}

function formatSellerLabelFromSlug(slug: string): string {
  const withoutId = decodeURIComponent(slug).replace(/-[a-f\d]{24}$/i, '').trim();
  if (!withoutId) return 'Seller storefront';
  return withoutId
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export default function SellerStorefrontView({ slug, products, dataState, onRetry, setView, setSelectedProduct, wishlist, onToggleWishlist }: Props) {
  const sellerProducts = products.filter((product) => getSellerSlug(product) === slug);
  const seller = sellerProducts[0];
  const fallbackName = formatSellerLabelFromSlug(slug);

  if (dataState === 'error') {
    return (
      <section className="mx-auto flex min-h-[55vh] max-w-2xl flex-col items-center justify-center px-4 py-12 text-center sm:px-6">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-luxury-gray">Seller storefront</p>
        <h1 className="mt-3 font-serif text-3xl">Storefront temporarily unavailable</h1>
        <p className="mt-3 text-sm leading-6 text-luxury-gray">
          We could not load marketplace listings right now. Check your connection and try again.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={onRetry}
            className="min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => setView('shop')}
            className="min-h-11 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider"
          >
            Browse all listings
          </button>
        </div>
      </section>
    );
  }

  if (dataState === 'ready' && !seller) {
    return (
      <section className="mx-auto flex min-h-[55vh] max-w-2xl flex-col items-center justify-center px-4 py-12 text-center sm:px-6">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-luxury-gray">Seller storefront</p>
        <h1 className="mt-3 font-serif text-3xl break-words">{fallbackName}</h1>
        <div className="mt-6 w-full border border-dashed border-luxury-border p-8">
          <h2 className="font-serif text-xl">No approved listings available</h2>
          <p className="mt-2 text-sm leading-6 text-luxury-gray">
            This seller currently has zero approved listings available in the marketplace. Items may have sold, been archived, or are awaiting moderation review.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => setView('shop')}
              className="min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white"
            >
              Browse the collection
            </button>
            <button
              type="button"
              onClick={() => setView('home')}
              className="min-h-11 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider"
            >
              Return home
            </button>
          </div>
        </div>
      </section>
    );
  }

  const name = seller ? getProductSellerName(seller) : fallbackName;
  return <ShopView
    products={sellerProducts}
    dataState={dataState}
    onRetry={onRetry}
    setView={setView}
    setSelectedProduct={setSelectedProduct}
    initialSearchQuery=""
    initialCategory="All"
    clearSearchQuery={() => undefined}
    wishlist={wishlist}
    onToggleWishlist={onToggleWishlist}
    collectionTitle={name}
    collectionEyebrow="Seller storefront"
    collectionDescription={seller ? `Approved pre-loved pieces listed by ${name}.` : 'Explore this seller’s approved listings.'}
    showSellerFilter={false}
    sellerSummary={seller ? { name, verified: seller.sellerVerified === true, location: seller.sellerLocation } : undefined}
  />;
}
