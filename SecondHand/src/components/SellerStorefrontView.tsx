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

export default function SellerStorefrontView({ slug, products, dataState, onRetry, setView, setSelectedProduct, wishlist, onToggleWishlist }: Props) {
  const sellerProducts = products.filter((product) => getSellerSlug(product) === slug);
  const seller = sellerProducts[0];

  if (dataState === 'ready' && !seller) {
    return <section className="mx-auto flex min-h-[55vh] max-w-2xl flex-col items-center justify-center px-6 text-center">
      <p className="font-mono text-xs uppercase tracking-[0.2em] text-luxury-gray">Seller storefront</p>
      <h1 className="mt-3 font-serif text-3xl">This shop is no longer available.</h1>
      <p className="mt-3 text-sm text-luxury-gray">Its approved listings may have sold or been removed.</p>
      <button onClick={() => setView('shop')} className="mt-6 min-h-11 underline underline-offset-4">Browse the collection</button>
    </section>;
  }

  const name = seller ? getProductSellerName(seller) : 'Seller storefront';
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
    collectionDescription={seller ? `Approved pieces listed by ${name}.` : 'Explore this seller’s approved listings.'}
    showSellerFilter={false}
    sellerSummary={seller ? { name, verified: seller.sellerVerified === true, location: seller.sellerLocation } : undefined}
  />;
}
