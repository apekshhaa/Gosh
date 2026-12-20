import type { Product, ViewState } from '../types';
import { ArrowRight } from 'lucide-react';
import ProductImage from './ProductImage';
import { getProductSellerName } from '../utils/sellers';
import { isProductSoldOut } from '../utils/products';
import { soldArchive } from '../data/soldArchive';

interface Props {
  setView: (view: ViewState) => void;
  setSelectedProduct: (product: Product) => void;
  onSelectCategory: (category: string) => void;
  products: Product[];
  dataState: 'loading' | 'ready' | 'error';
  onRetry: () => void;
}

export default function HomeView({ setView, setSelectedProduct, onSelectCategory, products, dataState, onRetry }: Props) {
  const categories = [...new Set(products.flatMap((item) => [item.category, item.subcategory]).filter(Boolean))].slice(0, 5);
  const picks = products.slice(0, 4);
  const heroPicks = picks.slice(0, 2);
  for (const archivedProduct of soldArchive) {
    if (heroPicks.length === 2) break;
    heroPicks.push(archivedProduct);
  }
  return <div className="pb-16">
    <section className="relative overflow-hidden bg-[#57483f] text-white">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_75%_30%,rgba(221,196,165,.26),transparent_38%),linear-gradient(125deg,#57483f,#2d2927)]" aria-hidden="true"/>
      <div className="relative mx-auto grid min-h-[420px] max-w-7xl items-center gap-8 px-4 py-16 sm:px-6 md:min-h-[560px] md:grid-cols-2 md:px-12 md:py-20">
        <div><p className="text-xs uppercase tracking-[.24em] text-white/75">GOSH · pre-loved marketplace</p><h1 className="mt-5 max-w-xl font-serif text-4xl leading-[1.08] sm:text-5xl md:text-6xl">Good clothes deserve another outing.</h1><p className="mt-5 max-w-md text-sm leading-6 text-white/80">Explore one-of-a-kind pieces listed by our community. Each listing reflects its seller’s current description and availability.</p><div className="mt-8 flex flex-wrap gap-3"><button onClick={() => setView('shop')} className="inline-flex min-h-12 items-center gap-3 bg-[#f8f2e9] px-6 text-xs font-semibold uppercase tracking-widest text-[#302820]">Browse listings <ArrowRight size={16} aria-hidden="true"/></button><button onClick={() => setView('seller')} className="inline-flex min-h-12 items-center gap-3 border border-white/70 px-6 text-xs font-semibold uppercase tracking-widest">Sell with GOSH <ArrowRight size={16} aria-hidden="true"/></button></div></div>
        <div className="hidden md:grid md:grid-cols-2 md:gap-4">
          {heroPicks.map((item, index) => {
            const cardClass = 'group relative overflow-hidden bg-white/10 ' + (index === 0 ? 'mt-12 aspect-[4/5]' : 'aspect-[4/5]');
            if (isProductSoldOut(item)) {
              return <article key={item.id} className={cardClass}>
                <ProductImage src={item.image} alt={item.title} loading="eager" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"/>
                <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-black/10"/>
                <span className="pointer-events-none absolute inset-x-3 top-1/2 -translate-y-1/2 bg-[#f8f2e9]/95 px-3 py-3 text-center font-mono text-xs font-bold tracking-[.2em] text-[#302820] shadow-lg sm:inset-x-5 sm:text-sm">SOLD OUT</span>
                <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 to-transparent px-4 pb-4 pt-12 text-left">
                  <span className="block font-serif text-xl">{item.title}</span>
                  <span className="mt-1 block text-xs text-white/80">Sold by {getProductSellerName(item)}</span>
                </span>
              </article>;
            }
            return <button key={item.id} onClick={() => { setSelectedProduct(item); setView('detail'); }} className={cardClass} aria-label={'View ' + item.title}>
              <ProductImage src={item.image} alt="" loading="eager" className="h-full w-full object-cover opacity-90 transition-transform duration-700 group-hover:scale-105"/>
              <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent px-4 pb-4 pt-12 text-left font-serif text-xl">{item.title}</span>
            </button>;
          })}
        </div>
      </div>
    </section>
    <section className="mx-auto max-w-7xl px-4 py-12 sm:px-6 md:px-12 md:py-20">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-3 border-b border-luxury-border pb-5"><div><p className="text-xs uppercase tracking-[.18em] text-luxury-gray">Explore the marketplace</p><h2 className="mt-2 font-serif text-3xl">Browse categories</h2></div><button onClick={() => setView('shop')} className="inline-flex min-h-11 items-center gap-2 text-xs uppercase tracking-wider">All listings <ArrowRight size={16} aria-hidden="true"/></button></div>
      {dataState === 'loading' && (
        <div role="status" aria-label="Loading marketplace categories" className="space-y-4 py-2">
          <p className="text-sm text-luxury-gray">Loading current listings…</p>
          <div className="flex flex-wrap gap-3" aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-12 w-32 animate-pulse border border-luxury-border bg-[#eee8df]" />)}
          </div>
        </div>
      )}
      {dataState === 'error' && <div role="alert" className="flex flex-wrap items-center justify-between gap-4 border border-red-300 bg-red-50 p-5 text-sm text-red-900"><span>Marketplace listings are unavailable right now.</span><button onClick={onRetry} className="min-h-11 border border-red-800 px-4 text-xs font-semibold uppercase tracking-wider">Try again</button></div>}
      {dataState === 'ready' && (categories.length ? <div className="flex flex-wrap gap-3">{categories.map((category) => <button key={category} onClick={() => onSelectCategory(category)} className="min-h-12 border border-luxury-border px-5 text-sm capitalize transition-colors hover:border-luxury-charcoal">{category}<ArrowRight className="ml-3 inline" size={14} aria-hidden="true"/></button>)}</div> : <p className="border border-dashed border-luxury-border px-5 py-8 text-sm text-luxury-gray">No listings are available yet. Check back as sellers add items.</p>)}
    </section>
    {dataState === 'loading' && (
      <section className="mx-auto max-w-7xl px-4 sm:px-6 md:px-12" aria-hidden="true">
        <div className="mb-7 border-b border-luxury-border pb-5">
          <div className="h-3 w-28 animate-pulse bg-[#eee8df]" />
          <div className="mt-2 h-8 w-44 animate-pulse bg-[#eee8df]" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-6">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="space-y-3">
              <div className="aspect-[3/4] w-full animate-pulse bg-[#eee8df]" />
              <div className="h-3 w-2/3 animate-pulse bg-[#eee8df]" />
              <div className="h-4 w-5/6 animate-pulse bg-[#eee8df]" />
            </div>
          ))}
        </div>
      </section>
    )}
    {dataState === 'ready' && picks.length > 0 && <section className="mx-auto max-w-7xl px-4 sm:px-6 md:px-12"><div className="mb-7 flex flex-wrap items-end justify-between gap-3 border-b border-luxury-border pb-5"><div><p className="text-xs uppercase tracking-[.18em] text-luxury-gray">Recently listed</p><h2 className="mt-2 font-serif text-3xl">A few finds</h2></div><button onClick={() => setView('shop')} className="inline-flex min-h-11 items-center gap-2 text-xs uppercase tracking-wider">See all <ArrowRight size={16} aria-hidden="true"/></button></div><div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-6">{picks.map((item) => <button key={item.id} onClick={() => { setSelectedProduct(item); setView('detail'); }} className="min-w-0 text-left"><div className="aspect-[3/4] overflow-hidden bg-[#eee8df]"><ProductImage src={item.image} alt={item.title} className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.03]"/></div><p className="mt-3 truncate text-[10px] uppercase tracking-wider text-luxury-gray">{item.brand || 'Pre-loved listing'} · Size {item.sizeLabel || item.size}</p><h3 className="mt-1 line-clamp-2 break-words font-serif text-base sm:text-lg">{item.title}</h3><p className="mt-1 truncate text-xs text-luxury-gray">Sold by {getProductSellerName(item)}</p><p className="mt-2 font-mono text-sm">₹{item.price.toLocaleString('en-IN')}</p></button>)}</div></section>}
  </div>;
}
