import { useEffect, useMemo, useRef, useState } from 'react';
import type { Product, ViewState } from '../types';
import { formatINR } from '../utils/currency';
import { BadgeCheck, Heart, SlidersHorizontal, X } from 'lucide-react';
import ProductImage from './ProductImage';
import { getProductSellerId, getProductSellerName } from '../utils/sellers';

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
}

export default function ShopView({ setView, setSelectedProduct, initialSearchQuery, initialCategory = 'All', onCategoryChange, clearSearchQuery, wishlist, onToggleWishlist, products, dataState, onRetry, collectionTitle = 'The collection', collectionEyebrow = 'The GOSH marketplace', collectionDescription = 'Pre-loved listings from our sellers. Availability and prices reflect the current listing.', showSellerFilter = true, sellerSummary }: Props) {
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
  useEffect(() => {
    if (!filtersOpen) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setFiltersOpen(false); filtersTriggerRef.current?.focus(); } };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [filtersOpen]);

  const categories = useMemo(() => [...new Set(products.map((item) => item.category).filter(Boolean))].sort(), [products]);
  const subcategories = useMemo(() => [...new Set(products.filter((item) => category === 'All' || item.category.toLowerCase() === category.toLowerCase()).map((item) => item.subcategory).filter(Boolean))].sort(), [products, category]);
  const sizes = useMemo(() => [...new Set(products.map((item) => item.filterSize || item.size).filter(Boolean))].sort(), [products]);
  const conditions = useMemo(() => [...new Set(products.map((item) => item.condition).filter(Boolean))].sort(), [products]);
  const brands = useMemo(() => [...new Set(products.map((item) => item.brand).filter(Boolean))].sort(), [products]);
  const sellerSources = useMemo(() => {
    const sources = new Map<string, string>();
    products.forEach((item) => sources.set(getProductSellerId(item), getProductSellerName(item)));
    return [...sources.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [products]);
  const filtered = useMemo(() => {
    const query = initialSearchQuery.trim().toLocaleLowerCase();
    return products.filter((item) => {
      if (category !== 'All' && item.category.toLocaleLowerCase() !== category.toLocaleLowerCase()) return false;
      if (subcategory && item.subcategory.toLocaleLowerCase() !== subcategory.toLocaleLowerCase()) return false;
      if (size && (item.filterSize || item.size).toLocaleLowerCase() !== size.toLocaleLowerCase()) return false;
      if (condition && item.condition.toLocaleLowerCase() !== condition.toLocaleLowerCase()) return false;
      if (sellerSource && getProductSellerId(item) !== sellerSource) return false;
      if (brand && item.brand !== brand) return false;
      if (minimum !== '' && item.price < Number(minimum)) return false;
      if (maximum !== '' && item.price > Number(maximum)) return false;
      if (query && ![item.title, item.brand, item.subcategory, item.size, item.description].join(' ').toLocaleLowerCase().includes(query)) return false;
      return true;
    }).sort((a, b) => sort === 'price-low' ? a.price - b.price : sort === 'price-high' ? b.price - a.price : 0);
  }, [products, category, subcategory, size, condition, sellerSource, brand, minimum, maximum, initialSearchQuery, sort]);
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
    <label className="block text-xs font-medium">Category<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3" value={category} onChange={(e) => changeCategory(e.target.value)}><option value="All">All categories</option>{categories.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
    <label className="block text-xs font-medium">Subcategory<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3" value={subcategory} onChange={(e) => setSubcategory(e.target.value)}><option value="">All subcategories</option>{subcategories.map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
    <label className="block text-xs font-medium">Size<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3" value={size} onChange={(e) => setSize(e.target.value)}><option value="">Any size</option>{sizes.map((value) => <option key={value}>{value}</option>)}</select></label>
    <label className="block text-xs font-medium">Condition<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3" value={condition} onChange={(e) => setCondition(e.target.value)}><option value="">Any condition</option>{conditions.map((value) => <option key={value}>{value}</option>)}</select></label>
    {showSellerFilter && sellerSources.length > 0 && <label className="block text-xs font-medium">Seller / source<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3" value={sellerSource} onChange={(e) => setSellerSource(e.target.value)}><option value="">All sellers and sources</option>{sellerSources.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>}
    <label className="block text-xs font-medium">Brand<select className="mt-2 min-h-11 w-full border border-luxury-border bg-transparent px-3" value={brand} onChange={(e) => setBrand(e.target.value)}><option value="">Any brand</option>{brands.map((value) => <option key={value}>{value}</option>)}</select></label>
    <fieldset><legend className="text-xs font-medium">Price range</legend><div className="mt-2 grid grid-cols-2 gap-2"><label className="text-xs text-luxury-gray">From<input aria-label="Minimum price" type="number" min="0" value={minimum} onChange={(e) => setMinimum(e.target.value)} className="mt-1 min-h-11 w-full border border-luxury-border bg-transparent px-2 text-sm" /></label><label className="text-xs text-luxury-gray">To<input aria-label="Maximum price" type="number" min="0" value={maximum} onChange={(e) => setMaximum(e.target.value)} className="mt-1 min-h-11 w-full border border-luxury-border bg-transparent px-2 text-sm" /></label></div></fieldset>
  </div>;

  return <section className="min-h-[65vh] bg-luxury-sand px-5 py-10 sm:px-8 md:py-14">
    <div className="mx-auto max-w-7xl">
      <header className="mb-8 border-b border-luxury-border pb-6"><p className="text-xs uppercase tracking-[.2em] text-luxury-gray">{collectionEyebrow}</p><div className="mt-2 flex flex-wrap items-center gap-3"><h1 className="font-serif text-4xl">{collectionTitle}</h1>{sellerSummary?.verified && <span className="inline-flex items-center gap-1 text-xs text-luxury-gray"><BadgeCheck size={16} aria-hidden="true"/>Verified seller</span>}</div><p className="mt-2 max-w-xl text-sm leading-6 text-luxury-gray">{collectionDescription}</p>{sellerSummary?.location && <p className="mt-2 text-xs text-luxury-gray">Based in {sellerSummary.location}</p>}</header>
      {dataState === 'loading' && <p role="status" className="py-16 text-center text-sm text-luxury-gray">Loading current seller listings…</p>}
      {dataState === 'error' && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-luxury-border p-5"><p>Listings are temporarily unavailable.</p><button onClick={onRetry} className="min-h-11 underline">Try again</button></div>}
      {dataState === 'ready' && <>
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-luxury-border pb-4"><button ref={filtersTriggerRef} onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen} aria-controls="shop-filters" className="inline-flex min-h-11 items-center gap-2 border border-luxury-charcoal px-4 text-xs uppercase tracking-wider"><SlidersHorizontal size={16}/>Filters{chips.length > 0 && <span className="rounded-full bg-luxury-charcoal px-2 py-0.5 text-[10px] text-white">{chips.length}</span>}</button><p className="text-xs text-luxury-gray" aria-live="polite">{filtered.length} {filtered.length === 1 ? 'listing' : 'listings'}</p><label className="flex items-center gap-2 text-xs">Sort<select aria-label="Sort listings" value={sort} onChange={(e) => setSort(e.target.value)} className="min-h-11 border border-luxury-border bg-transparent px-3"><option value="newest">Recently listed</option><option value="price-low">Price: low to high</option><option value="price-high">Price: high to low</option></select></label></div>
        {filtersOpen && <section id="shop-filters" aria-label="Filter listings" className="mb-6 border border-luxury-border p-4 sm:p-5">{controls}<div className="mt-3 flex justify-end"><button className="min-h-11 text-xs underline underline-offset-4" onClick={reset}>Clear all filters</button></div></section>}
        {chips.length > 0 && <div className="mb-5 flex flex-wrap items-center gap-2" aria-label="Active filters">{chips.map((chip) => <button key={chip.label} onClick={chip.remove} className="inline-flex min-h-9 items-center gap-2 border border-luxury-border px-3 text-xs">{chip.label}<X size={14}/><span className="sr-only">Remove filter</span></button>)}<button onClick={reset} className="min-h-9 px-2 text-xs underline">Clear all</button></div>}
        <div>
          {visible.length ? <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:gap-x-6 md:grid-cols-3 xl:grid-cols-4">{visible.map((item) => {
            const wished = wishlist.some((saved) => saved.id === item.id);
            return <article key={item.id} className="group min-w-0"><div className="relative aspect-[3/4] overflow-hidden bg-[#eee8df]"><button onClick={() => { setSelectedProduct(item); setView('detail'); }} className="h-full w-full" aria-label={'View ' + item.title}><ProductImage src={item.image} alt={item.title} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"/></button><button onClick={() => onToggleWishlist(item)} aria-label={wished ? 'Remove from wishlist' : 'Add to wishlist'} aria-pressed={wished} className="absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-white/90"><Heart size={18} className={wished ? 'fill-red-700 text-red-700' : ''}/></button></div><button onClick={() => { setSelectedProduct(item); setView('detail'); }} className="mt-3 w-full text-left"><p className="text-[10px] uppercase tracking-wider text-luxury-gray">{item.brand || 'Pre-loved listing'} · Size {item.sizeLabel || item.size}</p><h2 className="mt-1 line-clamp-2 font-serif text-lg">{item.title}</h2><p className="mt-1 text-xs text-luxury-gray">Sold by {getProductSellerName(item)}</p><p className="mt-2 font-mono text-sm">{formatINR(item.price)}</p></button></article>;
          })}</div> : products.length === 0 ? <div className="border border-dashed border-luxury-border px-6 py-16 text-center"><h2 className="font-serif text-2xl">No listings available yet</h2><p className="mt-2 text-sm text-luxury-gray">Check back as sellers add items to the marketplace.</p></div> : <div className="border border-dashed border-luxury-border px-6 py-16 text-center"><h2 className="font-serif text-2xl">No listings match these filters</h2><p className="mt-2 text-sm text-luxury-gray">Try removing a filter or changing your search.</p><button onClick={reset} className="mt-5 min-h-11 underline underline-offset-4">Clear filters</button></div>}
          {pages > 1 && <nav aria-label="Listing pages" className="mt-10 flex items-center justify-center gap-2">{Array.from({ length: pages }, (_, index) => index + 1).map((value) => <button key={value} onClick={() => { setPage(value); window.scrollTo({ top: 0, behavior: 'smooth' }); }} aria-current={page === value ? 'page' : undefined} className={'min-h-11 min-w-11 border px-3 text-sm ' + (page === value ? 'bg-luxury-charcoal text-white' : 'border-luxury-border')}>{value}</button>)}</nav>}
        </div>
      </>}
    </div>
  </section>;
}
