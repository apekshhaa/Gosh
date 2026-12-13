import React from 'react';
import { ViewState, CartItem, Product } from '../types';
import { ArrowLeft, ArrowRight, ShoppingBag, Trash2 } from 'lucide-react';
import { formatINR } from '../utils/currency';
import ProductImage from './ProductImage';
import { groupCartItemsBySeller } from '../utils/sellers';

interface CartViewProps {
  cart: CartItem[];
  setView: (view: ViewState) => void;
  setSelectedProduct: (product: Product) => void;
  onRemoveItem: (productId: string, size?: CartItem['selectedSize']) => void;
}

export default function CartView({ cart, setView, setSelectedProduct, onRemoveItem }: CartViewProps) {
  const sellerGroups = groupCartItemsBySeller(cart);
  const subtotal = cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0);

  return <section className="min-h-[60vh] bg-luxury-sand px-4 py-10 text-left sm:px-6 md:px-12 md:py-16">
    <div className="mx-auto max-w-5xl">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-luxury-border pb-5">
        <div>
          <h1 className="font-serif text-3xl font-light uppercase tracking-tight md:text-4xl">Shopping bag</h1>
          <p className="mt-2 text-xs text-luxury-gray">Each pre-loved piece is one of a kind and grouped by seller for checkout.</p>
        </div>
        <span className="font-mono text-xs text-luxury-gray">{cart.length} {cart.length === 1 ? 'item' : 'items'}</span>
      </div>

      {cart.length === 0 ? <div className="mx-auto flex max-w-lg flex-col items-center border border-dashed border-luxury-border px-6 py-16 text-center">
        <ShoppingBag className="mb-4 h-8 w-8 text-luxury-gray" aria-hidden="true" />
        <h2 className="font-serif text-2xl">Your bag is empty</h2>
        <p className="mt-2 max-w-sm text-sm leading-6 text-luxury-gray">Explore curated pre-loved clothing from GOSH sellers and save favourites to your bag.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button onClick={() => setView('shop')} className="inline-flex min-h-11 items-center gap-2 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white">Browse the collection <ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
          <button onClick={() => setView('wishlist')} className="inline-flex min-h-11 items-center border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider">View wishlist</button>
        </div>
      </div> : <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          {sellerGroups.map((group) => {
            const groupSubtotal = group.items.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
            return <section key={group.id} aria-label={`Items sold by ${group.name}`}>
              <header className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-luxury-border pb-2">
                <h2 className="font-serif text-lg break-words">Sold by {group.name}</h2>
                <span className="font-mono text-xs text-luxury-gray">{group.items.length} {group.items.length === 1 ? 'item' : 'items'} · {formatINR(groupSubtotal, true)}</span>
              </header>
              <ul className="space-y-3">
                {group.items.map((item) => <li key={item.product.id} className="flex flex-col gap-3 border border-luxury-border bg-[#FBFBFA] p-3 min-[380px]:flex-row sm:gap-5 sm:p-4">
                  <button onClick={() => { setSelectedProduct(item.product); setView('detail'); }} className="h-44 w-full shrink-0 overflow-hidden bg-luxury-sand min-[380px]:h-32 min-[380px]:w-24 sm:h-40 sm:w-32" aria-label={`View ${item.product.title}`}><ProductImage src={item.product.image} alt={item.product.title} className="h-full w-full object-cover" /></button>
                  <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 py-1">
                    <div>
                      <p className="truncate text-[10px] uppercase tracking-widest text-luxury-gray">{item.product.brand || 'Pre-loved listing'}</p>
                      <button onClick={() => { setSelectedProduct(item.product); setView('detail'); }} className="mt-1 block max-w-full text-left font-serif text-lg break-words hover:underline">{item.product.title}</button>
                      <p className="mt-2 text-xs text-luxury-gray">Size: {item.product.sizeLabel || item.selectedSize} · Qty: {item.quantity}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold">{formatINR(item.product.price * item.quantity, true)}</span>
                      <button onClick={() => onRemoveItem(item.product.id, item.selectedSize)} className="inline-flex min-h-11 items-center gap-1.5 px-2 text-xs text-luxury-gray underline underline-offset-4 hover:text-red-700" aria-label={`Remove ${item.product.title} from bag`}><Trash2 className="h-4 w-4" aria-hidden="true" /> Remove</button>
                    </div>
                  </div>
                </li>)}
              </ul>
            </section>;
          })}
        </div>

        <aside className="h-fit border border-luxury-border bg-[#FBFBFA] p-5">
          <h2 className="font-serif text-xl">Order summary</h2>
          <div className="mt-5 flex justify-between border-b border-luxury-border pb-4 text-sm"><span>Subtotal</span><span className="font-mono font-semibold">{formatINR(subtotal, true)}</span></div>
          {sellerGroups.length > 1 && (
            <p className="mt-3 border border-amber-300 bg-amber-50 p-3 text-xs leading-5 text-amber-950">
              Your bag contains items from {sellerGroups.length} sellers. Orders are placed one seller at a time at checkout.
            </p>
          )}
          <p className="mt-4 text-xs leading-5 text-luxury-gray">Shipping and taxes are shown in the order review before you place an order.</p>
          <button onClick={() => setView('checkout')} className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 bg-luxury-charcoal px-4 text-center text-xs font-semibold uppercase tracking-wider text-white">Continue to checkout <ArrowRight className="h-4 w-4" aria-hidden="true" /></button>
          <button onClick={() => setView('shop')} className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 text-xs text-luxury-gray underline underline-offset-4"><ArrowLeft className="h-4 w-4" aria-hidden="true" /> Continue shopping</button>
          <p className="mt-4 text-[11px] leading-4 text-luxury-gray">Checkout reserves available items for 20 minutes. Payment collection is not enabled yet.</p>
        </aside>
      </div>}
    </div>
  </section>;
}
