import React from 'react';
import { ViewState } from '../types';
import { Diamond, Hourglass, Globe2, ArrowRight } from 'lucide-react';
import { editorialImages } from '../images';

interface AboutViewProps {
  setView: (view: ViewState) => void;
}

export default function AboutView({ setView }: AboutViewProps) {
  return (
    <div className="bg-[#fcf9f8] text-[#1c1b1b] min-h-screen font-sans">
      {/* Hero Narrative Section */}
      <section className="mx-auto max-w-7xl px-6 py-12 md:px-12 md:py-20">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-10 items-center">
          <div className="md:col-span-5 md:col-start-1 text-left">
            <p className="font-mono text-[10px] tracking-[0.25em] text-luxury-gray uppercase mb-4">
              About GOSH
            </p>
            <h1 className="font-serif text-3xl leading-tight text-luxury-charcoal uppercase tracking-[0.05em] md:text-5xl mb-6">
              Giving Good Clothes a Second Life.
            </h1>
            <p className="font-sans text-sm leading-relaxed text-luxury-gray md:text-base mb-8">
              GOSH is a curated second-hand fashion marketplace connecting buyers with pre-loved pieces from independent sellers. Browse available finds, or apply through Seller Studio to list garments from your own wardrobe.
            </p>
            <div className="flex flex-wrap gap-3">
              <button
                onClick={() => setView('shop')}
                className="group inline-flex min-h-11 items-center gap-2 bg-[#18231a] text-[#FAF9F6] px-6 py-3 text-xs font-semibold tracking-widest uppercase transition-all hover:bg-[#2d392f] rounded-full"
              >
                Browse the Collection
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </button>
              <button onClick={() => setView('seller')} className="inline-flex min-h-11 items-center rounded-full border border-luxury-charcoal px-6 py-3 text-xs font-semibold tracking-widest text-luxury-charcoal uppercase transition-colors hover:bg-[#18231a] hover:text-white">Sell with GOSH</button>
            </div>
          </div>
          
          <div className="md:col-span-6 md:col-start-7">
            <div className="w-full aspect-[4/5] bg-luxury-sand/50 rounded-2xl overflow-hidden relative shadow-2xl">
              <img
                alt="Sustainable Fashion Narrative"
                className="w-full h-full object-cover grayscale-[15%] hover:scale-105 transition-transform duration-700 ease-out"
                referrerPolicy="no-referrer"
                src={editorialImages.aboutHero}
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent pointer-events-none" />
            </div>
          </div>
        </div>
      </section>

      {/* Our Story Section */}
      <section className="mx-auto max-w-7xl px-6 py-12 md:px-12 md:py-20 border-t border-[#eae7e7]">
        <div className="flex flex-col md:flex-row gap-12 items-center">
          {/* Staggered Image Gallery */}
          <div className="w-full md:w-1/2 flex gap-4 relative">
            <div className="w-1/2 pt-12">
              <div className="aspect-[3/4] bg-luxury-sand/50 rounded-2xl overflow-hidden shadow-lg border border-luxury-border/40">
                <img
                  alt="Editorial Detail Shot"
                  className="w-full h-full object-cover grayscale-[10%]"
                  src={editorialImages.aboutCraft}
                />
              </div>
            </div>
            <div className="w-1/2">
              <div className="aspect-[3/4] bg-luxury-sand/50 rounded-2xl overflow-hidden shadow-lg border border-luxury-border/40">
                <img
                  alt="Founder Portrait"
                  className="w-full h-full object-cover grayscale-[10%]"
                  src={editorialImages.aboutAtelier}
                />
              </div>
            </div>
          </div>
          
          {/* Text Content */}
          <div className="w-full md:w-1/2 md:pl-12 text-left space-y-6">
            <p className="font-mono text-[10px] tracking-[0.25em] text-luxury-gray uppercase">
              Community Wardrobe
            </p>
            <h2 className="font-serif text-3xl tracking-wide text-luxury-charcoal uppercase">
              Our Story
            </h2>
            <div className="space-y-4 font-sans text-sm md:text-base text-luxury-gray leading-relaxed">
              <p>
                GOSH brings together thoughtful second-hand garments and shoppers looking for their next favourite piece. Approved sellers manage their own listings and storefronts, while buyers can explore items by size, condition, category, and seller.
              </p>
              <p>
                Whether you are discovering a one-of-a-kind jacket or passing along pieces you no longer wear, our goal is straightforward: keep wearable clothing in circulation with clear descriptions, pricing, and order tracking.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Core Values Section (Bento Style) */}
      <section className="mx-auto max-w-7xl px-6 py-12 md:px-12 md:py-20">
        <div className="bg-[#FAF9F6] border border-[#eae7e7] rounded-3xl py-12 px-6 md:py-16 md:px-12">
          <div className="text-center mb-12">
            <p className="font-mono text-[10px] tracking-[0.25em] text-luxury-gray uppercase mb-3">
              Principles & Anchors
            </p>
            <h2 className="font-serif text-2xl md:text-3xl text-luxury-charcoal uppercase tracking-wider mb-4">
              Core Values
            </h2>
            <p className="font-sans text-xs md:text-sm text-luxury-gray max-w-2xl mx-auto leading-relaxed">
              A few simple ideas guide the way we share pre-loved clothing.
            </p>
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {/* Value 1 */}
            <div className="bg-[#fcf9f8] border border-luxury-border/50 rounded-2xl p-8 flex flex-col items-center text-center hover:shadow-md transition-shadow">
              <div className="w-12 h-12 rounded-full bg-orange-50/50 border border-orange-100 flex items-center justify-center mb-6 text-luxury-charcoal">
                <Diamond className="w-5 h-5" />
              </div>
              <h3 className="font-serif text-lg text-luxury-charcoal uppercase tracking-wider mb-3">Quality</h3>
              <p className="font-sans text-xs md:text-sm text-luxury-gray leading-relaxed">
                We share the product photos and details available for each listing. If you need another angle or more information, contact us before ordering.
              </p>
            </div>

            {/* Value 2 */}
            <div className="bg-[#fcf9f8] border border-luxury-border/50 rounded-2xl p-8 flex flex-col items-center text-center hover:shadow-md transition-shadow">
              <div className="w-12 h-12 rounded-full bg-stone-50/50 border border-[#eae7e7] flex items-center justify-center mb-6 text-luxury-charcoal">
                <Hourglass className="w-5 h-5" />
              </div>
              <h3 className="font-serif text-lg text-luxury-charcoal uppercase tracking-wider mb-3">Longevity</h3>
              <p className="font-sans text-xs md:text-sm text-luxury-gray leading-relaxed">
                Pre-loved clothing can be passed on and enjoyed by someone new. Browse the current collection to see what is available.
              </p>
            </div>

            {/* Value 3 */}
            <div className="bg-[#fcf9f8] border border-luxury-border/50 rounded-2xl p-8 flex flex-col items-center text-center hover:shadow-md transition-shadow">
              <div className="w-12 h-12 rounded-full bg-emerald-50/50 border border-emerald-100 flex items-center justify-center mb-6 text-luxury-charcoal">
                <Globe2 className="w-5 h-5" />
              </div>
              <h3 className="font-serif text-lg text-luxury-charcoal uppercase tracking-wider mb-3">Ethics</h3>
              <p className="font-sans text-xs md:text-sm text-luxury-gray leading-relaxed">
                We aim to be clear about listed prices and sizing notes. Shipping and availability are confirmed with you before an order is final.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
