import { useEffect, useMemo, useRef, useState } from 'react';
import type { Product, ViewState } from '../types';
import { formatINR } from '../utils/currency';
import { BadgeCheck, Heart, SlidersHorizontal, X } from 'lucide-react';
import ProductImage from './ProductImage';
import { getProductSellerId, getProductSellerName } from '../utils/sellers';
import { isProductSoldOut } from '../utils/products';
import { soldArchive } from '../data/soldArchive';

interface Props {
  setView: (view: ViewState) => void;
  setSelectedProduct: (product: Product) => void;
  initialSearchQuery: string;
  initialCategory?: string;
  onCategoryChange?: (category: string) => void;
  clearSearchQuery: () => void;
  wishlist: Product[];
  onToggleWishlist: (product: Product) => void;
  products: Product[];
  dataState: 'loading' | 'ready' | 'error';
  onRetry: () => void;
  collectionTitle?: string;
  collectionEyebrow?: string;
  collectionDescription?: string;
  showSellerFilter?: boolean;
  sellerSummary?: { name: string; verified: boolean; location?: string };
  includeSoldArchive?: boolean;
}

export default function ShopView({ setView, setSelectedProduct, initialSearchQuery, initialCategory = 'All', onCategoryChange, clearSearchQuery, wishlist, onToggleWishlist, products, dataState, onRetry, collectionTitle = 'The collection', collectionEyebrow = 'The GOSH marketplace', collectionDescription = 'Pre-loved listings from our sellers. Availability and prices reflect the current listing.', showSellerFilter = true, sellerSummary, includeSoldArchive = false }: Props) {
  const [category, setCategory] = useState(initialCategory);
  const [subcategory, setSubcategory] = useState('');
  const [size, setSize] = useState('');
  const [condition, setCondition] = useState('');
  const [sellerSource, setSellerSource] = useState('');
  const [brand, setBrand] = useState('');
  const [minimum, setMinimum] = useState('');
  const [maximum, setMaximum] = useState('');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersTriggerRef = useRef<HTMLButtonElement>(null);
  const perPage = 12;
  useEffect(() => { setCategory(initialCategory); setPage(1); }, [initialCategory]);
  useEffect(() => { setPage(1); }, [initialSearchQuery, size, condition, brand, minimum, maximum, sort, category, subcategory, sellerSource]);
  const catalogProducts = useMemo(() => {
    if (!includeSoldArchive) return products;
    const mixed: Product[] = [];
    let archiveIndex = 0;
    products.forEach((product, index) => {
      mixed.push(product);
      if ((index + 1) % 4 === 0 && archiveIndex < soldArchive.length) mixed.push(soldArchive[archiveIndex++]);
    });
    mixed.push(...soldArchive.slice(archiveIndex));
    return mixed;
  }, [includeSoldArchive, products]);
  useEffect(() => {
    if (!filtersOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setFiltersOpen(false); filtersTriggerRef.current?.focus(); } };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [filtersOpen]);

  const categories = useMemo(() => [...new Set(catalogProducts.map((item) => item.category).filter(Boolean))].sort(), [catalogProducts]);
  const subcategories = useMemo(() => [...new Set(catalogProducts.filter((item) => category === 'All' || item.category.toLowerCase() === category.toLowerCase()).map((item) => item.subcategory).filter(Boolean))].sort(), [catalogProducts, category]);
  const sizes = useMemo(() => [...new Set(catalogProducts.map((item) => item.filterSize || item.size).filter(Boolean))].sort(), [catalogProducts]);
  const conditions = useMemo(() => [...new Set(catalogProducts.map((item) => item.condition).filter(Boolean))].sort(), [catalogProducts]);
  const brands = useMemo(() => [...new Set(catalogProducts.map((item) => item.brand).filter(Boolean))].sort(), [catalogProducts]);
  const sellerSources = useMemo(() => {
    const sources = new Map<string, string>();
    catalogProducts.forEach((item) => sources.set(getProductSellerId(item), getProductSellerName(item)));
    return [...sources.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [catalogProducts]);
  const filtered = useMemo(() => {
    const query = initialSearchQuery.trim().toLocaleLowerCase();
    return catalogProducts.filter((item) => {
      if (category !== 'All' && item.category.toLocaleLowerCase() !== category.toLocaleLowerCase()) return false;
      if (subcategory && item.subcategory.toLocaleLowerCase() !== subcategory.toLocaleLowerCase()) return false;
      if (size && (item.filterSize || item.size).toLocaleLowerCase() !== size.toLocaleLowerCase()) return false;
      if (condition && item.condition.toLocaleLowerCase() !== condition.toLocaleLowerCase()) return false;
      if (sellerSource && getProductSellerId(item) !== sellerSource) return false;
      if (brand && item.brand !== brand) return false;
      if (minimum !== '' && item.price < Number(minimum)) return false;
      if (maximum !== '' && item.price > Number(maximum)) return false;
      if (query && ![item.title, item.brand, item.subcategory, item.size, item.description, getProductSellerName(item)].join(' ').toLocaleLowerCase().includes(query)) return false;
      return true;
    }).sort((a, b) => sort === 'price-low' ? a.price - b.price : sort === 'price-high' ? b.price - a.price : 0);
  }, [catalogProducts, category, subcategory, size, condition, sellerSource, brand, minimum, maximum, initialSearchQuery, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / perPage));
  const visible = filtered.slice((page - 1) * perPage, page * perPage);
  const changeCategory = (value: string) => { setCategory(value); setSubcategory(''); onCategoryChange?.(value); };
  const reset = () => { changeCategory('All'); setSize(''); setCondition(''); setSellerSource(''); setBrand(''); setMinimum(''); setMaximum(''); clearSearchQuery(); };
  const chips: Array<{label: string; remove: () => void}> = [];
  if (category !== 'All') chips.push({ label: 'Category: ' + category, remove: () => changeCategory('All') });
  if (subcategory) chips.push({ label: 'Subcategory: ' + subcategory, remove: () => setSubcategory('') });
  if (size) chips.push({ label: 'Size: ' + size, remove: () => setSize('') });
  if (condition) chips.push({ label: 'Condition: ' + condition, remove: () => setCondition('') });
  if (sellerSource) chips.push({ label: 'Sold by: ' + (sellerSources.find(([id]) => id === sellerSource)?.[1] || 'Seller'), remove: () => setSellerSource('') });
  if (brand) chips.push({ label: 'Brand: ' + brand, remove: () => setBrand('') });
  if (minimum) chips.push({ label: 'From ' + formatINR(Number(minimum)), remove: () => setMinimum('') });
  if (maximum) chips.push({ label: 'Up to ' + formatINR(Number(maximum)), remove: () => setMaximum('') });
  if (initialSearchQuery) chips.push({ label: 'Search: ' + initialSearchQuery, remove: clearSearchQuery });
  const controls = <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
    <label className="block text-xs font-medium">Category<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm" value={category} onChange={(e) => changeCategory(e.target.value)}><option value="All">All categories</option>{categories.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
    <label className="block text-xs font-medium">Subcategory<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm" value={subcategory} onChange={(e) => setSubcategory(e.target.value)}><option value="">All subcategories</option>{subcategories.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
    <label className="block text-xs font-medium">Size<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm" value={size} onChange={(e) => setSize(e.target.value)}><option value="">Any size</option>{sizes.map((value) => <option key={value}>{value}</option>)}</select></label>
    <label className="block text-xs font-medium">Condition<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm" value={condition} onChange={(e) => setCondition(e.target.value)}><option value="">Any condition</option>{conditions.map((value) => <option key={value}>{value}</option>)}</select></label>
    {showSellerFilter && sellerSources.length > 0 && <label className="block text-xs font-medium">Seller / source<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm" value={sellerSource} onChange={(e) => setSellerSource(e.target.value)}><option value="">All sellers and sources</option>{sellerSources.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
    <label className="block text-xs font-medium">Brand<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3 text-sm" value={brand} onChange={(e) => setBrand(e.target.value)}><option value="">Any brand</option>{brands.map((value) => <option key={value}>{value}</option>)}</select></label>
    <fieldset><legend className="text-xs font-medium">Price range</legend><div className="mt-2 grid grid-cols-2 gap-2"><label className="text-xs text-luxury-gray">From<input aria-label="Minimum price" type="number" min="0" value={minimum} onChange={(e) => setMinimum(e.target.value)} className="mt-1 min-h-11 w-full border border-luxury-border bg-transparent px-2 text-sm" /></label><label className="text-xs text-luxury-gray">To<input aria-label="Maximum price" type="number" min="0" value={maximum} onChange={(e) => setMaximum(e.target.value)} className="mt-1 min-h-11 w-full border border-luxury-border bg-transparent px-2 text-sm" /></label></div></fieldset>
  </div>;

  return <section className="min-h-[65vh] bg-luxury-sand px-4 py-8 sm:px-8 md:py-14">
    <div className="mx-auto max-w-7xl">
      <header className="mb-8 border-b border-luxury-border pb-6">
        <p className="text-xs uppercase tracking-[.2em] text-luxury-gray">{collectionEyebrow}</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="font-serif text-3xl sm:text-4xl break-words">{collectionTitle}</h1>
          {sellerSummary?.verified && <span className="inline-flex items-center gap-1 border border-luxury-border px-2.5 py-1 text-xs text-luxury-charcoal"><BadgeCheck size={15} aria-hidden="true"/>Verified seller</span>}
        </div>
        <p className="mt-2 max-w-xl text-sm leading-6 text-luxury-gray">{collectionDescription}</p>
        {sellerSummary?.location && <p className="mt-2 text-xs text-luxury-gray">Based in {sellerSummary.location}</p>}
      </header>
      {dataState === 'loading' && !includeSoldArchive && (
        <div role="status" aria-label="Loading current seller listings" className="space-y-6">
          <p className="text-sm text-luxury-gray">Loading current seller listings…</p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-6 sm:gap-y-8 md:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="space-y-3" aria-hidden="true">
                <div className="aspect-[3/4] w-full animate-pulse bg-[#eee8df]" />
                <div className="h-3 w-2/3 animate-pulse bg-[#eee8df]" />
                <div className="h-4 w-5/6 animate-pulse bg-[#eee8df]" />
                <div className="h-3 w-1/3 animate-pulse bg-[#eee8df]" />
              </div>
            ))}
          </div>
        </div>
      )}
      {dataState === 'loading' && includeSoldArchive && <p role="status" className="mb-5 text-sm text-luxury-gray">Loading current listings; showing sold archive pieces meanwhile.</p>}
      {dataState === 'error' && <div role="alert" className="flex flex-wrap items-center justify-between gap-4 border border-red-300 bg-red-50 p-5 text-sm text-red-900"><div><p className="font-medium">Marketplace listings could not be loaded.</p><p className="mt-1 text-xs">Please check your connection and try again.</p></div><button onClick={onRetry} className="min-h-11 border border-red-800 px-4 text-xs font-semibold uppercase tracking-wider">Try again</button></div>}
      {(dataState === 'ready' || includeSoldArchive) && <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-luxury-border pb-4">
          <div className="flex items-center gap-3">
            <button ref={filtersTriggerRef} onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen} aria-controls="shop-filters" className="inline-flex min-h-11 items-center gap-2 border border-luxury-charcoal px-4 text-xs uppercase tracking-wider"><SlidersHorizontal size={16} aria-hidden="true"/>Filters{chips.length > 0 && <span className="rounded-full bg-luxury-charcoal px-2 py-0.5 text-[10px] text-white">{chips.length}</span>}</button>
            <p className="text-xs text-luxury-gray" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'listing' : 'listings'}</p>
          </div>
          <label className="flex w-full items-center justify-between gap-2 text-xs sm:w-auto sm:justify-start">
            <span>Sort</span>
            <select aria-label="Sort listings" value={sort} onChange={(e) => setSort(e.target.value)} className="min-h-11 flex-1 border border-luxury-border bg-transparent px-3 text-sm sm:flex-none"><option value="newest">Recently listed</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option></select>
          </label>
        </div>
        {filtersOpen && <section id="shop-filters" aria-label="Filter listings" className="mb-6 border border-luxury-border bg-[#FBFBFA] p-4 sm:p-5">{controls}<div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-luxury-border pt-3"><button className="min-h-11 text-xs underline underline-offset-4" onClick={reset}>Clear all filters</button><button type="button" onClick={() => { setFiltersOpen(false); filtersTriggerRef.current?.focus(); }} className="min-h-11 border border-luxury-charcoal px-4 text-xs font-semibold uppercase tracking-wider md:hidden">Done</button></div></section>}
        {chips.length > 0 && <div className="mb-5 flex flex-wrap items-center gap-2" aria-label="Active filters">{chips.map((chip) => <button key={chip.label} onClick={chip.remove} className="inline-flex min-h-10 max-w-full items-center gap-2 border border-luxury-border px-3 py-1 text-left text-xs break-words"><span className="truncate">{chip.label}</span><X size={14} className="shrink-0" aria-hidden="true"/><span className="sr-only">Remove filter</span></button>)}<button onClick={reset} className="min-h-10 px-2 text-xs underline underline-offset-4">Clear all</button></div>}
        <div>
          {visible.length ? <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-6 sm:gap-y-8 md:grid-cols-3 xl:grid-cols-4">{visible.map((item) => {
            const soldOut = isProductSoldOut(item);
            const wished = wishlist.some((saved) => saved.id === item.id);
            return <article key={item.id} className="group min-w-0">
              <div className="relative aspect-[3/4] overflow-hidden bg-[#eee8df]">
                {soldOut ? (
                  <div className="relative h-full w-full">
                    <ProductImage src={item.image} alt={item.title} className="h-full w-full object-cover"/>
                    <span aria-hidden="true" className="pointer-events-none absolute inset-0 bg-black/10"/>
                    <span className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 bg-[#2d2927]/90 py-4 text-center font-mono text-sm font-bold tracking-[.24em] text-white shadow-lg sm:text-lg">SOLD OUT</span>
                  </div>
                ) : (
                  <button onClick={() => { setSelectedProduct(item); setView('detail'); }} className="h-full w-full" aria-label={'View ' + item.title}>
                    <ProductImage src={item.image} alt={item.title} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"/>
                  </button>
                )}
                {!soldOut && <button onClick={() => onToggleWishlist(item)} aria-label={wished ? 'Remove from wishlist' : 'Add to wishlist'} aria-pressed={wished} className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-luxury-sand/90 text-luxury-charcoal shadow-sm"><Heart size={18} className={wished ? 'fill-red-700 text-red-700' : ''}/></button>}
              </div>
              {soldOut ? (
                <div className="mt-3">
                  <p className="truncate text-[10px] uppercase tracking-wider text-luxury-gray">Previously sold</p>
                  <h2 className="mt-1 line-clamp-2 break-words font-serif text-base sm:text-lg">{item.title}</h2>
                  <p className="mt-1 truncate text-xs text-luxury-gray">Sold by {getProductSellerName(item)}</p>
                  <p className="mt-2 font-mono text-sm">{formatINR(item.price)}</p>
                </div>
              ) : (
                <button onClick={() => { setSelectedProduct(item); setView('detail'); }} className="mt-3 w-full text-left">
                  <p className="truncate text-[10px] uppercase tracking-wider text-luxury-gray">{item.brand || 'Pre-loved listing'} · Size {item.sizeLabel || item.size}</p>
                  <h2 className="mt-1 line-clamp-2 break-words font-serif text-base sm:text-lg">{item.title}</h2>
                  <p className="mt-1 truncate text-xs text-luxury-gray">Sold by {getProductSellerName(item)}</p>
                  <p className="mt-2 font-mono text-sm">{formatINR(item.price)}</p>
                </button>
              )}
            </article>;
          })}</div> : catalogProducts.length === 0 ? <div className="border border-dashed border-luxury-border px-6 py-16 text-center"><h2 className="font-serif text-2xl">No listings available yet</h2><p className="mt-2 text-sm text-luxury-gray">Check back as sellers add approved items to the marketplace.</p></div> : <div className="border border-dashed border-luxury-border px-6 py-16 text-center"><h2 className="font-serif text-2xl">No listings match these filters</h2><p className="mt-2 text-sm text-luxury-gray">Try removing a filter or adjusting your search terms.</p><button onClick={reset} className="mt-5 min-h-11 border border-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider">Clear filters</button></div>}
          {pages > 1 && <nav aria-label="Listing pages" className="mt-10 flex flex-wrap items-center justify-center gap-2">{Array.from({ length: pages }, (_, index) => index + 1).map((value) => <button key={value} onClick={() => { setPage(value); window.scrollTo({ top: 0, behavior: 'smooth' }); }} aria-current={page === value ? 'page' : undefined} className={'min-h-11 min-w-11 border px-3 text-sm ' + (page === value ? 'bg-luxury-charcoal text-white' : 'border-luxury-border')}>{value}</button>)}</nav>}
        </div>
      </>}
    </div>
  </section>;
}
