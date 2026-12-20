import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ViewState, Product } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import { BadgeCheck, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Maximize2, X, Scale, ArrowLeft, Heart, ShoppingBag } from 'lucide-react';
import { formatINR } from '../utils/currency';
import ProductImage from './ProductImage';
import { getProductSellerName, getSellerSlug } from '../utils/sellers';
import { isProductSoldOut } from '../utils/products';

interface ProductDetailViewProps {
  product: Product;
  setView: (view: ViewState) => void;
  setSelectedProduct: (product: Product) => void;
  onBack: () => void;
  onAddToCart: (product: Product) => void;
  onViewSeller: (slug: string) => void;
  isWishlisted: boolean;
  onToggleWishlist: () => void;
  products: Product[];
}

function buildGallerySlides(product: Product): Array<{ label: string; src: string }> {
  const uniqueSources: string[] = [];
  const seen = new Set<string>();
  for (const candidate of [product.image, ...(product.images || [])]) {
    const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    uniqueSources.push(trimmed);
  }
  if (uniqueSources.length === 0) {
    return [{ label: 'Product photo', src: '' }];
  }
  return uniqueSources.map((src, index) => ({
    label: index === 0 ? 'Product photo' : `Product photo ${index + 1}`,
    src,
  }));
}

export default function ProductDetailView({
  product,
  setView,
  setSelectedProduct,
  onBack,
  onAddToCart,
  onViewSeller,
  isWishlisted,
  onToggleWishlist,
  products,
}: ProductDetailViewProps) {
  const [activeSlide, setActiveSlide] = useState(0);
  const [isImageFullscreen, setIsImageFullscreen] = useState(false);
  const imageZoomRef = useRef<HTMLButtonElement>(null);
  const imageCloseRef = useRef<HTMLButtonElement>(null);
  const wasFullscreenRef = useRef(false);

  // Accordion state
  const [openSection, setOpenSection] = useState<'measurements' | 'shipping' | null>(null);

  const gallerySlides = useMemo(() => buildGallerySlides(product), [product]);
  const soldOut = isProductSoldOut(product);

  // Reset gallery selection whenever navigating to a different product
  useEffect(() => {
    setActiveSlide(0);
    setIsImageFullscreen(false);
    setOpenSection(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [product.id]);

  // Keep slide index within bounds if product image list changes
  useEffect(() => {
    if (activeSlide >= gallerySlides.length) {
      setActiveSlide(0);
    }
  }, [activeSlide, gallerySlides.length]);

  const currentSlide = gallerySlides[activeSlide] || gallerySlides[0];
  const sellerSlug = getSellerSlug(product);

  useEffect(() => {
    if (!isImageFullscreen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsImageFullscreen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isImageFullscreen]);

  useEffect(() => {
    if (isImageFullscreen) {
      wasFullscreenRef.current = true;
      requestAnimationFrame(() => imageCloseRef.current?.focus());
    } else if (wasFullscreenRef.current) {
      wasFullscreenRef.current = false;
      imageZoomRef.current?.focus();
    }
  }, [isImageFullscreen]);

  // Get matching products (same category, excluding active)
  const curatedMatches = products
    .filter((p) => p.id !== product.id && !isProductSoldOut(p) && p.category === product.category)
    .slice(0, 3);

  const toggleSection = (section: 'measurements' | 'shipping') => {
    setOpenSection((prev) => (prev === section ? null : section));
  };

  return (
    <div className="bg-luxury-sand min-h-screen py-10 px-4 sm:px-6 md:py-20 md:px-12">
      <div className="mx-auto max-w-7xl">
        
        {/* Breadcrumb utility info */}
        <div className="mb-7 flex flex-wrap items-center gap-2 border-b border-luxury-border/30 pb-4 font-mono text-[10px] uppercase tracking-widest text-luxury-gray">
          <button onClick={onBack} className="inline-flex min-h-11 items-center gap-2 pr-2 text-luxury-charcoal" aria-label="Go back to previous page"><ArrowLeft className="h-4 w-4" />Back</button>
          <button onClick={() => setView('home')} className="min-h-9 hover:text-luxury-charcoal">Home</button>
          <span aria-hidden="true">/</span>
          <button onClick={() => setView('shop')} className="min-h-9 hover:text-luxury-charcoal">The Collection</button>
          <span aria-hidden="true">/</span>
          <span className="max-w-full truncate font-medium text-luxury-charcoal">{product.title}</span>
        </div>

        {/* Master Detail Section */}
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:gap-16 items-start">
          
          {/* LEFT Sidebar - Multi-Image Gallery */}
          <div className="lg:col-span-7 space-y-4 min-w-0">
            <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#FAFBF9] border border-luxury-border">
              <AnimatePresence mode="wait">
                <motion.button ref={imageZoomRef} key={`${product.id}-${activeSlide}`} type="button" onClick={() => setIsImageFullscreen(true)} aria-label={`View ${currentSlide.label} full screen`} aria-haspopup="dialog" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="absolute inset-0 flex h-full w-full cursor-zoom-in items-center justify-center bg-[#f6f1e9]">
                  <ProductImage src={currentSlide.src} alt={`${product.title} — ${currentSlide.label}`} loading="eager" className="h-full w-full object-contain" referrerPolicy="no-referrer" />
                  <span className="absolute bottom-3 left-3 inline-flex min-h-9 items-center gap-2 rounded-full bg-luxury-sand/95 px-3 py-1.5 text-[10px] uppercase tracking-wider text-luxury-charcoal shadow-sm sm:bottom-4 sm:left-4"><Maximize2 className="h-3.5 w-3.5" aria-hidden="true" /> View full size</span>
                </motion.button>
              </AnimatePresence>

              {gallerySlides.length > 1 && <>
                <button type="button" onClick={() => setActiveSlide((slide) => (slide - 1 + gallerySlides.length) % gallerySlides.length)} aria-label="Previous product photo" className="absolute left-2.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-luxury-sand/95 text-luxury-charcoal shadow transition-colors hover:bg-luxury-sand sm:left-3"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
                <button type="button" onClick={() => setActiveSlide((slide) => (slide + 1) % gallerySlides.length)} aria-label="Next product photo" className="absolute right-2.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-luxury-sand/95 text-luxury-charcoal shadow transition-colors hover:bg-luxury-sand sm:right-3"><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
                <span className="absolute bottom-3 right-3 rounded-full bg-luxury-sand/95 px-3 py-1 font-mono text-[10px] text-luxury-charcoal shadow-sm sm:bottom-4 sm:right-4" aria-live="polite">{activeSlide + 1} / {gallerySlides.length}</span>
              </>}

              {/* Status Tag Overlay */}
              <div className="absolute top-3 left-3 bg-luxury-charcoal text-white font-mono text-[9px] tracking-widest px-2.5 py-1 uppercase font-medium sm:top-4 sm:left-4">
                {soldOut ? 'Sold Out' : 'Available'}
              </div>
            </div>

            {/* Horizontally scrollable thumbnail selector */}
            {gallerySlides.length > 1 && (
              <div role="region" aria-label="Product photo thumbnails" className="flex gap-3 overflow-x-auto pb-2">
                {gallerySlides.map((slide, index) => {
                  const selected = activeSlide === index;
                  return (
                    <button
                      key={`${slide.src}-${index}`}
                      type="button"
                      onClick={() => setActiveSlide(index)}
                      aria-label={`Select photo ${index + 1} of ${gallerySlides.length} for ${product.title}`}
                      aria-pressed={selected}
                      className={`relative h-20 w-16 shrink-0 overflow-hidden bg-luxury-sand transition-all ${
                        selected
                          ? 'border-2 border-luxury-charcoal ring-1 ring-luxury-charcoal/20 opacity-100'
                          : 'border border-luxury-border opacity-65 hover:opacity-100'
                      }`}
                    >
                      <ProductImage src={slide.src} alt={`${product.title} — thumbnail ${index + 1}`} className="h-full w-full object-cover object-top" referrerPolicy="no-referrer" />
                    </button>
                  );
                })}
              </div>
            )}
            <p className="text-xs leading-5 text-luxury-gray">Want more angles of this item? <a href={`https://wa.me/917338546697?text=${encodeURIComponent(`Hi, could you send me more photos of the ${product.title}?`)}`} target="_blank" rel="noreferrer" className="font-medium text-luxury-charcoal underline underline-offset-4">Message GOSH on WhatsApp.</a></p>
          </div>

          {/* RIGHT Sidebar - Commercial Specs panel */}
          <div className="lg:col-span-5 min-w-0 text-left">
            <p className="font-mono text-xs tracking-[0.25em] text-luxury-gray uppercase font-semibold">
                {product.brand || 'Pre-loved listing'}
            </p>
            <h1 className="font-serif text-3xl font-light tracking-tight text-luxury-charcoal mt-2 leading-[1.2] md:text-4xl break-words">
              {product.title}
            </h1>
            
            {/* Price display */}
            <div className="mt-4 flex flex-wrap items-baseline gap-3 pb-6 border-b border-luxury-border">
              {product.originalPrice ? (
                <>
                  <span className="font-mono text-xl font-bold text-red-600">{formatINR(product.price)}</span>
                  <span className="font-mono text-sm text-luxury-gray line-through">{formatINR(product.originalPrice)}</span>
                  <span className="font-mono text-xs text-red-600 bg-red-50 border border-red-100 px-2 py-0.5 rounded font-semibold uppercase">{product.discount} OFF</span>
                </>
              ) : (
                <span className="font-mono text-xl font-semibold text-luxury-charcoal">{product.price > 0 ? formatINR(product.price) : 'Price to be added'}</span>
              )}
            </div>
            <p className="mt-3 text-xs text-luxury-gray">Order totals and delivery details are shown at checkout.</p>

            <div className="mt-5 flex flex-wrap gap-3">
              <button onClick={() => onAddToCart(product)} disabled={soldOut || product.price <= 0} className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-widest text-white disabled:cursor-not-allowed disabled:opacity-50">
                <ShoppingBag className="h-4 w-4" aria-hidden="true" />{soldOut ? 'Sold out' : product.price <= 0 ? 'Price to be added' : 'Add to bag'}
              </button>
              <button onClick={onToggleWishlist} aria-pressed={isWishlisted} className="inline-flex min-h-12 items-center justify-center gap-2 border border-luxury-charcoal px-4 text-xs font-semibold uppercase tracking-widest text-luxury-charcoal" aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}>
                <Heart className={`h-4 w-4 ${isWishlisted ? 'fill-current' : ''}`} aria-hidden="true" />{isWishlisted ? 'Saved' : 'Save'}
              </button>
            </div>

            <section aria-label="Seller information" className="mt-5 border border-luxury-border bg-[#FBFBFA] p-4">
              <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-luxury-gray">Sold by</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h2 className="font-serif text-lg break-words">{getProductSellerName(product)}</h2>
                {product.sellerVerified && <span className="inline-flex items-center gap-1 text-[11px] text-luxury-gray"><BadgeCheck size={15} aria-hidden="true"/>Verified seller</span>}
              </div>
              {product.sellerLocation && <p className="mt-1 text-xs text-luxury-gray">Based in {product.sellerLocation}</p>}
              {sellerSlug && <a href={`/seller/${encodeURIComponent(sellerSlug)}`} onClick={(event) => { event.preventDefault(); onViewSeller(sellerSlug); }} className="mt-3 inline-flex min-h-11 items-center text-xs underline underline-offset-4">View all listings by this seller</a>}
            </section>

            {/* Specs Tags Badges */}
            <div className="flex flex-wrap gap-2 py-6 border-b border-luxury-border">
              <span id="badge-size" className="font-mono text-[10px] tracking-widest text-[#1C1C1C] border border-[#1C1C1C] bg-[#FBFBFA] px-3 py-1.5 uppercase font-medium">
                Size: {product.sizeLabel || product.size}
              </span>
              <span id="badge-condition" className="font-mono text-[10px] tracking-widest text-[#1C1C1C] border border-[#1C1C1C] bg-[#FBFBFA] px-3 py-1.5 uppercase font-medium">
                {product.conditionConfirmed === false ? 'Condition details pending confirmation' : `Condition: ${product.conditionNote || product.condition}`}
              </span>
              {product.material && product.material !== 'Add fabric details' && product.material !== 'Details provided by seller' && <span id="badge-material" className="font-mono text-[10px] tracking-widest text-[#1C1C1C] border border-[#1C1C1C] bg-[#FBFBFA] px-3 py-1.5 uppercase font-medium">Material: {product.material}</span>}
            </div>

            {/* Main description block */}
            <div className="py-6 border-b border-luxury-border">
              <p className="font-sans text-sm text-luxury-gray leading-relaxed font-light break-words first-letter:text-3xl first-letter:font-serif first-letter:mr-2 first-letter:float-left first-letter:text-luxury-charcoal">
                {product.description}
              </p>
            </div>

            {/* Item sizing */}
            <div className="py-6 border-b border-luxury-border">
              <p className="font-mono text-[10px] tracking-widest text-luxury-gray uppercase font-semibold">Fit</p>
              <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                <span className="font-sans text-xs text-luxury-charcoal">
                  Listed size: <strong>Size {product.sizeLabel || product.size}</strong>.
                </span>
                <span className="font-mono text-[10px] text-luxury-gray uppercase">{soldOut ? 'Sold out' : 'One of a kind'}</span>
              </div>
            </div>

            {/* Accordion list */}
            <div className="border-t border-luxury-border">
              {/* Measurements Section */}
              {product.measurements.trim() !== '' && (
              <div className="border-b border-luxury-border">
                <button
                  id="toggle-measurements"
                  type="button"
                  aria-expanded={openSection === 'measurements'}
                  onClick={() => toggleSection('measurements')}
                  className="w-full min-h-12 flex justify-between items-center py-4 font-serif text-[15px] font-medium tracking-wide text-luxury-charcoal text-left"
                >
                  <span>Measurements &amp; Fit Notes</span>
                  {openSection === 'measurements' ? <ChevronUp className="h-4.5 w-4.5 text-luxury-charcoal" /> : <ChevronDown className="h-4.5 w-4.5 text-luxury-charcoal" />}
                </button>
                <AnimatePresence initial={false}>
                  {openSection === 'measurements' && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden pb-4"
                    >
                      <div className="bg-[#FAFBF9] border border-luxury-border p-4 text-xs space-y-3 font-mono text-luxury-gray">
                        <p className="font-sans text-xs italic text-luxury-charcoal">
                          Pre-loved garments can vary across brands and eras. Review the listed measurements below:
                        </p>
                        <p className="pt-2 border-t border-luxury-border/50 text-luxury-charcoal font-semibold break-words">{product.measurements}</p>
                        <div className="flex items-center space-x-2 text-luxury-charcoal font-sans text-[11px] pt-1">
                          <Scale className="h-4 w-4 shrink-0" />
                          <span>Use the listed measurements as a fit guide.</span>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              )}

              {/* Shipping Section */}
              <div className="border-b border-luxury-border">
                <button
                  id="toggle-shipping"
                  type="button"
                  aria-expanded={openSection === 'shipping'}
                  onClick={() => toggleSection('shipping')}
                  className="w-full min-h-12 flex justify-between items-center py-4 font-serif text-[15px] font-medium tracking-wide text-luxury-charcoal text-left"
                >
                  <span>Shipping and order support</span>
                  {openSection === 'shipping' ? <ChevronUp className="h-4.5 w-4.5 text-luxury-charcoal" /> : <ChevronDown className="h-4.5 w-4.5 text-luxury-charcoal" />}
                </button>
                <AnimatePresence initial={false}>
                  {openSection === 'shipping' && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="overflow-hidden pb-4"
                    >
                      <div className="bg-[#FAFBF9] border border-luxury-border p-4 text-xs space-y-3 font-mono text-luxury-gray">
                        <p className="font-sans text-xs text-luxury-gray mt-1 leading-relaxed">
                          Orders are placed per seller, and delivery costs are shown at checkout before you place an order. Contact GOSH on WhatsApp if you have questions about an item or delivery.
                        </p>
                        <a href={`https://wa.me/917338546697?text=${encodeURIComponent(`Hi, I have a question about ${product.title}.`)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center font-sans text-xs font-medium text-luxury-charcoal underline underline-offset-4">Ask GOSH on WhatsApp</a>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

          </div>
        </div>

        {/* Similar Listings */}
        {curatedMatches.length > 0 && (
          <section className="border-t border-luxury-border pt-14 mt-16">
            <p className="font-mono text-[10px] tracking-[0.25em] text-luxury-gray uppercase text-left mb-2">
              More from the collection
            </p>
            <h2 className="font-serif text-2xl font-light text-left text-luxury-charcoal mb-8">
              Similar pieces
            </h2>

            <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
              {curatedMatches.map((match) => (
                <button
                  key={match.id}
                  type="button"
                  onClick={() => setSelectedProduct(match)}
                  className="group relative flex flex-col text-left cursor-pointer"
                >
                  <div className="relative aspect-[3/4] w-full overflow-hidden bg-[#eee8df] border border-luxury-border">
                    <ProductImage
                      src={match.image}
                      alt={match.title}
                      className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-[1.02]"
                      referrerPolicy="no-referrer"
                    />
                  </div>

                  <div className="mt-4 flex flex-col items-start text-left">
                    <p className="font-mono text-[9px] tracking-widest text-luxury-gray uppercase">
                      {match.brand || 'Pre-loved listing'}
                    </p>
                    <h3 className="font-serif text-sm font-medium tracking-tight text-luxury-charcoal mt-1 group-hover:underline">
                      {match.title}
                    </h3>
                    <span className="font-mono text-xs text-luxury-charcoal font-semibold mt-1">
                      {match.price > 0 ? formatINR(match.price) : 'Price to be added'}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

      </div>
      <AnimatePresence>
        {isImageFullscreen && (
          <motion.div role="dialog" aria-modal="true" aria-label={`Full-screen photo of ${product.title}`} onKeyDown={(event) => { if (event.key === 'Escape') setIsImageFullscreen(false); }} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95 p-3 sm:p-8" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setIsImageFullscreen(false)}>
            <button ref={imageCloseRef} type="button" onClick={() => setIsImageFullscreen(false)} aria-label="Close full-screen image" className="absolute right-4 top-4 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-white/95 text-black shadow-lg sm:right-6 sm:top-6"><X className="h-5 w-5" aria-hidden="true" /></button>
            {gallerySlides.length > 1 && <>
              <button type="button" onClick={(event) => { event.stopPropagation(); setActiveSlide((slide) => (slide - 1 + gallerySlides.length) % gallerySlides.length); }} aria-label="Previous full-screen photo" className="absolute left-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-black shadow-lg sm:left-6"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
              <button type="button" onClick={(event) => { event.stopPropagation(); setActiveSlide((slide) => (slide + 1) % gallerySlides.length); }} aria-label="Next full-screen photo" className="absolute right-3 top-1/2 z-10 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/95 text-black shadow-lg sm:right-6"><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
            </>}
            <div onClick={(event) => event.stopPropagation()} className="flex max-h-[88vh] max-w-[92vw] items-center justify-center">
              <ProductImage src={currentSlide.src} alt={`${product.title} — ${currentSlide.label}, full-screen view`} loading="eager" className="max-h-[85vh] max-w-full object-contain" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
