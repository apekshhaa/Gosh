import React, { useState, useEffect, useRef } from 'react';
import { ViewState, Product } from '../types';
import { motion, AnimatePresence } from 'motion/react';
import { BadgeCheck, ChevronDown, ChevronUp, ChevronLeft, ChevronRight, Maximize2, X, Scale, ArrowLeft, Heart, ShoppingBag } from 'lucide-react';
import { formatINR } from '../utils/currency';
import ProductImage from './ProductImage';
import { getProductSellerName, getSellerSlug } from '../utils/sellers';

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

  // Sync active image with product modification
  useEffect(() => {
    setActiveSlide(0);
    setIsImageFullscreen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [product]);

  const gallerySlides = [
    { label: 'Product photo', src: product.image },
    ...(product.id === 'brown-ruched-marble-skirt' && product.images[1]
      ? [{ label: 'Styling ideas', src: product.images[1] }]
      : (product.images || []).slice(1).map((src, index) => ({ label: `View ${index + 2}`, src })))
  ];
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

  // Get matching products (same category or general recommendations, excluding active)
  const curatedMatches = products
    .filter((p) => p.id !== product.id && !p.isSoldOut && p.category === product.category)
    .slice(0, 3);

  const toggleSection = (section: 'measurements' | 'shipping') => {
    setOpenSection((prev) => (prev === section ? null : section));
  };

  return (
    <div className="bg-luxury-sand min-h-screen py-12 px-6 md:py-20 md:px-12">
      <div className="mx-auto max-w-7xl">
        
        {/* Breadcrumb utility info */}
        <div className="mb-7 flex flex-wrap items-center gap-2 border-b border-luxury-border/30 pb-4 font-mono text-[10px] uppercase tracking-widest text-luxury-gray">
          <button onClick={onBack} className="inline-flex min-h-11 items-center gap-2 pr-2 text-luxury-charcoal" aria-label="Go back to previous page"><ArrowLeft className="h-4 w-4" />Back</button>
          <button onClick={() => setView('home')} className="hover:text-luxury-charcoal">Home</button>
          <span>/</span>
          <button onClick={() => setView('shop')} className="hover:text-luxury-charcoal">The Collection</button>
          <span>/</span>
          <span className="text-luxury-charcoal font-medium truncate">{product.title}</span>
        </div>

        {/* Master Detail Section */}
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-12 lg:gap-16 items-start">
          
          {/* LEFT Sidebar - Image Swapper */}
          <div className="lg:col-span-7 space-y-4">
            <div className="relative aspect-3/4 w-full overflow-hidden bg-[#FAFBF9] border border-luxury-border">
              <AnimatePresence mode="wait">
                <motion.button ref={imageZoomRef} key={activeSlide} type="button" onClick={() => setIsImageFullscreen(true)} aria-label={`View ${currentSlide.label} full screen`} aria-haspopup="dialog" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className="absolute inset-0 flex h-full w-full cursor-zoom-in items-center justify-center bg-[#f6f1e9]">
                  <ProductImage src={currentSlide.src} alt={`${product.title} — ${currentSlide.label}`} loading="eager" className="h-full w-full object-contain" referrerPolicy="no-referrer" />
                  <span className="absolute bottom-4 left-4 inline-flex items-center gap-2 rounded-full bg-white/90 px-3 py-2 text-[10px] uppercase tracking-wider text-luxury-charcoal"><Maximize2 className="h-3.5 w-3.5"/> View full size</span>
                </motion.button>
              </AnimatePresence>

              {gallerySlides.length > 1 && <>
                <button onClick={() => setActiveSlide((slide) => (slide - 1 + gallerySlides.length) % gallerySlides.length)} aria-label="Previous skirt photo" className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 shadow"><ChevronLeft className="h-5 w-5"/></button>
                <button onClick={() => setActiveSlide((slide) => (slide + 1) % gallerySlides.length)} aria-label="Next skirt photo" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 shadow"><ChevronRight className="h-5 w-5"/></button>
                <span className="absolute bottom-4 right-4 rounded-full bg-white/90 px-3 py-1 font-mono text-[10px]">{activeSlide + 1} / {gallerySlides.length}</span>
              </>}

              {/* Status Tag Overlay */}
              <div className="absolute top-4 left-4 bg-luxury-charcoal text-white font-mono text-[9px] tracking-widest px-2.5 py-1 uppercase font-medium">
                {product.isSoldOut ? 'Sold Out' : 'Available'}
              </div>
            </div>

            {/* Thumbnail selector arrays */}
            {gallerySlides.length > 1 && (
              <div className="flex space-x-3">
                {gallerySlides.map((slide, index) => (
                  <button
                    key={index}
                    onClick={() => setActiveSlide(index)}
                    className={`relative h-20 w-16 shrink-0 overflow-hidden border bg-white transition-opacity ${
                      activeSlide === index ? 'border-luxury-charcoal' : 'border-luxury-border opacity-60 hover:opacity-100'
                    }`}
                    aria-label={slide.label}
                  >
                    <ProductImage src={slide.src} alt={`${product.title} thumbnail`} className="h-full w-full object-cover object-top" referrerPolicy="no-referrer"/>
                  </button>
                ))}
              </div>
            )}
            <p className="text-xs leading-5 text-luxury-gray">Want more angles of this item? <a href={`https://wa.me/917338546697?text=${encodeURIComponent(`Hi, could you send me more photos of the ${product.title}?`)}`} target="_blank" rel="noreferrer" className="font-medium text-luxury-charcoal underline underline-offset-4">Text us on WhatsApp for more pics.</a></p>
          </div>

          {/* RIGHT Sidebar - Commercial Specs panel */}
          <div className="lg:col-span-5 text-left">
            <p className="font-mono text-xs tracking-[0.25em] text-luxury-gray uppercase font-semibold">
                {product.brand || 'Pre-loved listing'}
            </p>
            <h1 className="font-serif text-3xl font-light tracking-tight text-luxury-charcoal mt-2 leading-[1.2] md:text-4xl">
              {product.title}
            </h1>
            
            {/* Price display */}
            <div className="mt-4 flex items-baseline space-x-3 pb-6 border-b border-luxury-border">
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
            <p className="mt-3 text-xs text-luxury-gray">Order costs and delivery details are shown at checkout.</p>

            <div className="mt-5 flex flex-wrap gap-3">
              <button onClick={() => onAddToCart(product)} disabled={product.isSoldOut || product.price <= 0} className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-widest text-white disabled:cursor-not-allowed disabled:opacity-50">
                <ShoppingBag className="h-4 w-4" />{product.isSoldOut ? 'Sold out' : product.price <= 0 ? 'Price to be added' : 'Add to bag'}
              </button>
              <button onClick={onToggleWishlist} aria-pressed={isWishlisted} className="inline-flex min-h-12 items-center justify-center gap-2 border border-luxury-charcoal px-4 text-xs font-semibold uppercase tracking-widest text-luxury-charcoal" aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}>
                <Heart className={`h-4 w-4 ${isWishlisted ? 'fill-current' : ''}`} />{isWishlisted ? 'Saved' : 'Save'}
              </button>
            </div>

            <section aria-label="Seller information" className="mt-5 border border-luxury-border bg-[#FBFBFA] p-4">
              <p className="font-mono text-[9px] uppercase tracking-[0.18em] text-luxury-gray">Sold by</p>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h2 className="font-serif text-lg">{getProductSellerName(product)}</h2>
                {product.sellerVerified && <span className="inline-flex items-center gap-1 text-[11px] text-luxury-gray"><BadgeCheck size={15} aria-hidden="true"/>Verified seller</span>}
              </div>
              {product.sellerLocation && <p className="mt-1 text-xs text-luxury-gray">Based in {product.sellerLocation}</p>}
              {sellerSlug && <a href={`/seller/${encodeURIComponent(sellerSlug)}`} onClick={(event) => { event.preventDefault(); onViewSeller(sellerSlug); }} className="mt-3 inline-flex min-h-10 items-center text-xs underline underline-offset-4">View all listings by this seller</a>}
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

            {/* Main description description block */}
            <div className="py-6 border-b border-luxury-border">
              <p className="font-sans text-sm text-luxury-gray leading-relaxed font-light first-letter:text-3xl first-letter:font-serif first-letter:mr-2 first-letter:float-left first-letter:text-luxury-charcoal">
                {product.description}
              </p>
            </div>

            {/* Item sizing */}
            <div className="py-6 border-b border-luxury-border">
              <label className="font-mono text-[10px] tracking-widest text-luxury-gray uppercase font-semibold">Fit</label>
              <div className="flex items-center justify-between mt-3">
                <span className="font-sans text-xs text-luxury-charcoal">
                  Fitted spec: <strong>Size {product.sizeLabel || product.size}</strong>.
                </span>
                <span className="font-mono text-[10px] text-luxury-gray uppercase">Available to view</span>
              </div>
            </div>

            {/* Accordion list */}
            <div className="border-t border-luxury-border">
              {/* Measurements Section */}
              {product.measurements.trim() !== '' && (
              <div className="border-b border-luxury-border">
                <button
                  id="toggle-measurements"
                  onClick={() => toggleSection('measurements')}
                  className="w-full flex justify-between items-center py-4 font-serif text-[15px] font-medium tracking-wide text-luxury-charcoal text-left"
                >
                  <span>Measurements & Precise Fit</span>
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
                          Archival items fit differently than modern sizing parameters. Please review measurements below:
                        </p>
                        <p className="pt-2 border-t border-luxury-border/50 text-luxury-charcoal font-semibold">{product.measurements}</p>
                        <div className="flex items-center space-x-2 text-luxury-charcoal font-sans text-[11px] pt-1">
                          <Scale className="h-4 w-4" />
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
                  onClick={() => toggleSection('shipping')}
                  className="w-full flex justify-between items-center py-4 font-serif text-[15px] font-medium tracking-wide text-luxury-charcoal text-left"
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
                      <div className="bg-[#FAFBF9] border border-luxury-border p-4 text-xs space-y-3 font-mono text-neutral-600">
                        <p className="font-sans text-xs text-luxury-gray mt-1 leading-relaxed">
                          Shipping is charged separately and confirmed before an order is finalized. Contact GOSH on WhatsApp to confirm availability, delivery cost, and order details.
                        </p>
                        <a href={`https://wa.me/917338546697?text=${encodeURIComponent(`Hi, I have a question about ${product.title}.`)}`} target="_blank" rel="noreferrer" className="inline-block font-sans text-xs font-medium text-luxury-charcoal underline underline-offset-4">Ask GOSH on WhatsApp</a>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>

          </div>
        </div>

        {/* Curated Matches Carousel */}
        <section className="border-t border-luxury-border pt-16 mt-20">
          <p className="font-mono text-[10px] tracking-[0.25em] text-luxury-gray uppercase text-left mb-2">
            STYLING HARMONIES
          </p>
          <h3 className="font-serif text-2xl font-light text-left text-luxury-charcoal mb-10">
            Curated Matches For This Piece
          </h3>

          <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-3">
            {curatedMatches.map((match) => (
              <div
                key={match.id}
                onClick={() => setSelectedProduct(match)}
                className="group relative flex flex-col cursor-pointer"
              >
                <div className="relative aspect-3/4 w-full overflow-hidden bg-gray-100 border border-luxury-border">
                  <ProductImage
                    src={match.image}
                    alt={match.title}
                    className="h-full w-full object-cover object-top transition-transform duration-500 group-hover:scale-101"
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute top-3 left-3 bg-luxury-sand/90 text-luxury-charcoal font-mono text-[9px] tracking-wider px-2 py-0.5 uppercase border border-luxury-border rounded">
                    Match
                  </div>
                </div>

                <div className="mt-4 flex flex-col items-start text-left">
                  <p className="font-mono text-[9px] tracking-widest text-luxury-gray uppercase">
                    {match.brand}
                  </p>
                  <h4 className="font-serif text-sm font-medium tracking-tight text-luxury-charcoal mt-1 group-hover:underline">
                    {match.title}
                  </h4>
                  <span className="font-mono text-xs text-luxury-charcoal font-semibold mt-1">
                    {match.price > 0 ? formatINR(match.price) : 'Price to be added'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </section>

      </div>
      <AnimatePresence>
        {isImageFullscreen && (
          <motion.div role="dialog" aria-modal="true" aria-label={`Full-screen photo of ${product.title}`} onKeyDown={(event) => { if (event.key === 'Tab') { event.preventDefault(); imageCloseRef.current?.focus(); } }} className="fixed inset-0 z-[100] flex items-center justify-center bg-black/95 p-3 sm:p-8" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setIsImageFullscreen(false)}>
            <button ref={imageCloseRef} type="button" onClick={() => setIsImageFullscreen(false)} aria-label="Close full-screen image" className="absolute right-4 top-4 z-10 rounded-full bg-white/95 p-3 text-black shadow-lg sm:right-6 sm:top-6"><X className="h-5 w-5"/></button>
            <div onClick={(event) => event.stopPropagation()}><ProductImage src={currentSlide.src} alt={`${product.title} — ${currentSlide.label}, full-screen view`} loading="eager" className="max-h-full max-w-full object-contain" /></div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
