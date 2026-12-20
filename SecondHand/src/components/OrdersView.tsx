import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, PackageCheck, RotateCcw, Truck, X, XCircle } from 'lucide-react';
import { apiRequest } from '../api/client';
import { getPublicConfig, type PublicConfig } from '../api/publicConfig';
import { resolveProductImageUrl } from '../api/products';
import type { Product, ViewState } from '../types';
import { formatINR } from '../utils/currency';
import { getOrderFinancialSnapshot } from '../utils/orderFinance';
import { getSellerSlug } from '../utils/sellers';
import ProductImage from './ProductImage';
import {
  canBuyerConfirmDelivery,
  formatDateTime,
  formatOrderStatus,
  formatPaymentStatus,
  formatReservationReleaseReason,
  formatShortDate,
  getOrderProgress,
  type BuyerDeliveryAcknowledgement,
  type DeliveryVerification,
  type OrderAddress,
  type OrderLineItem,
  type OrderShipment,
  type OrderStatusHistoryEntry,
} from '../utils/orders';

type PopulatedParty = string | { _id?: string; id?: string; name?: string; displayName?: string };
const adminOrdersPageSize = 100;

export type BuyerOrder = {
  _id: string;
  orderNumber: string;
  seller?: PopulatedParty;
  buyer?: PopulatedParty;
  status: string;
  paymentStatus: string;
  disputeStatus?: string;
  itemSubtotalPaise: number;
  shippingPaise: number;
  discountsPaise: number;
  taxesPaise: number;
  totalPaise: number;
  commissionRateBps: number;
  platformFeePercent?: number;
  platformFeeAmountPaise?: number;
  sellerPayoutAmountPaise?: number;
  sellerPayoutStatus?: string;
  sellerPayoutSettledAt?: string;
  commissionBasisPaise: number;
  sellerCommissionPaise?: number;
  platformCommissionPaise: number;
  buyerMarketplaceFeePaise?: number;
  sellerSharePaise: number;
  createdAt: string;
  updatedAt?: string;
  cancelledAt?: string;
  reservationReleaseReason?: string;
  refundAmountPaise?: number;
  refundReason?: string;
  refundedAt?: string;
  deliveryAddress?: OrderAddress;
  statusHistory?: OrderStatusHistoryEntry[];
  items: Array<OrderLineItem & { condition?: string }>;
  reservationExpiresAt?: string;
  inventoryReleasedAt?: string | null;
};

type SellerDisplayInfo = {
  id: string;
  name: string;
  location?: string;
  verified?: boolean;
  slug?: string;
};

function extractSellerId(seller?: PopulatedParty): string {
  if (!seller) return '';
  if (typeof seller === 'string') return seller;
  return seller._id || seller.id || '';
}

function getPartyName(party?: PopulatedParty): string {
  if (!party) return 'Unknown buyer';
  if (typeof party === 'string') return `Buyer #${party.slice(-6).toUpperCase()}`;
  return party.displayName || party.name || (party._id ? `Buyer #${party._id.slice(-6).toUpperCase()}` : 'Unknown buyer');
}

function resolveSellerInfo(order: BuyerOrder, products: Product[]): SellerDisplayInfo {
  const sellerId = extractSellerId(order.seller);
  const populatedName =
    order.seller && typeof order.seller === 'object'
      ? order.seller.displayName || order.seller.name
      : undefined;
  const catalogMatch = sellerId ? products.find((product) => product.sellerId === sellerId) : undefined;
  const slug = catalogMatch ? getSellerSlug(catalogMatch) : undefined;
  const name =
    populatedName ||
    catalogMatch?.sellerDisplayName ||
    (sellerId ? `Seller #${sellerId.slice(-6).toUpperCase()}` : 'GOSH Seller');

  return {
    id: sellerId,
    name,
    location: catalogMatch?.sellerLocation,
    verified: catalogMatch?.sellerVerified,
    slug,
  };
}

export default function OrdersView({
  orderId,
  setOrderId,
  setView,
  products = [],
  onOpenSeller,
  isAdmin = false,
  roleLoading = false,
}: {
  orderId?: string;
  setOrderId: (id: string) => void;
  setView: (view: ViewState) => void;
  products?: Product[];
  onOpenSeller?: (slug: string) => void;
  isAdmin?: boolean;
  roleLoading?: boolean;
}) {
  const [orders, setOrders] = useState<BuyerOrder[]>([]);
  const [orderTotal, setOrderTotal] = useState(0);
  const [adminPage, setAdminPage] = useState(1);
  const [order, setOrder] = useState<BuyerOrder | null>(null);
  const [shipment, setShipment] = useState<OrderShipment | null>(null);
  const [delivery, setDelivery] = useState<DeliveryVerification | null>(null);
  const [acknowledgement, setAcknowledgement] = useState<BuyerDeliveryAcknowledgement | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [publicConfig, setPublicConfig] = useState<PublicConfig | null>(null);
  const [publicConfigError, setPublicConfigError] = useState('');
  const [publicConfigLoaded, setPublicConfigLoaded] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');

  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState('');
  const [confirmSuccess, setConfirmSuccess] = useState('');
  const confirmButtonRef = useRef<HTMLButtonElement>(null);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const product of products) {
      map.set(product.id, product);
    }
    return map;
  }, [products]);

  const load = useCallback(async () => {
    if (roleLoading) return;
    setBusy(true);
    setError('');
    try {
      if (orderId) {
        if (isAdmin) {
          const result = await apiRequest<{ order: BuyerOrder }>(`/orders/admin/${encodeURIComponent(orderId)}`);
          setOrder(result.order);
          setShipment(null);
          setDelivery(null);
          setAcknowledgement(null);
        } else {
          const [orderResult, fulfillment] = await Promise.all([
            apiRequest<{ order: BuyerOrder }>(`/orders/mine/${encodeURIComponent(orderId)}`),
            apiRequest<{
              shipment: OrderShipment | null;
              verification: DeliveryVerification | null;
              acknowledgement: BuyerDeliveryAcknowledgement | null;
            }>(`/orders/mine/${encodeURIComponent(orderId)}/shipment`),
          ]);
          setOrder(orderResult.order);
          setShipment(fulfillment.shipment);
          setDelivery(fulfillment.verification);
          setAcknowledgement(fulfillment.acknowledgement);
        }
      } else {
        if (isAdmin) {
          const result = await apiRequest<{ orders: BuyerOrder[]; total: number }>(`/orders/admin?page=${adminPage}&limit=${adminOrdersPageSize}`);
          setOrders(result.orders);
          setOrderTotal(result.total);
        } else {
          const result = await apiRequest<{ orders: BuyerOrder[] }>('/orders/mine?limit=100');
          setOrders(result.orders);
          setOrderTotal(result.orders.length);
        }
        setOrder(null);
        setShipment(null);
        setDelivery(null);
        setAcknowledgement(null);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Orders could not be loaded.');
    } finally {
      setBusy(false);
    }
  }, [adminPage, isAdmin, orderId, roleLoading]);

  useEffect(() => {
    setConfirmModalOpen(false);
    setConfirmError('');
    setConfirmSuccess('');
    void load();
  }, [load]);

  useEffect(() => {
    getPublicConfig()
      .then(setPublicConfig)
      .catch(() => setPublicConfigError('Payment contact details could not be loaded.'))
      .finally(() => setPublicConfigLoaded(true));
  }, []);

  useEffect(() => {
    if (!confirmModalOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !confirmBusy) {
        setConfirmModalOpen(false);
        confirmButtonRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [confirmModalOpen, confirmBusy]);

  const submitDeliveryConfirmation = async () => {
    if (!orderId || !shipment?.trackingId || confirmBusy) return;
    setConfirmBusy(true);
    setConfirmError('');
    setConfirmSuccess('');
    try {
      const response = await apiRequest<{
        acknowledgement: BuyerDeliveryAcknowledgement | null;
        duplicate?: boolean;
      }>(`/orders/mine/${encodeURIComponent(orderId)}/delivery-confirmation`, {
        method: 'POST',
        body: JSON.stringify({ trackingReference: shipment.trackingId }),
      });
      setConfirmModalOpen(false);
      setConfirmSuccess(
        response.duplicate
          ? 'Your delivery acknowledgement was already recorded for this shipment.'
          : 'Delivery acknowledgement recorded. Trusted courier or admin verification still governs final order delivery and payout eligibility.',
      );
      await load();
    } catch (cause) {
      setConfirmError(cause instanceof Error ? cause.message : 'Delivery could not be acknowledged.');
    } finally {
      setConfirmBusy(false);
    }
  };

  const sellerInfo = order ? resolveSellerInfo(order, products) : null;
  const deliveryConfirmationAllowed =
    order !== null &&
    canBuyerConfirmDelivery({
      order,
      shipment,
      verification: delivery,
      acknowledgement,
    });

  return (
    <section className="mx-auto min-h-[60vh] max-w-5xl px-5 py-12 md:px-12 md:py-16">
      <button
        type="button"
        onClick={() => (orderId ? setOrderId('') : setView('shop'))}
        className="mb-6 min-h-10 text-xs uppercase tracking-wider text-luxury-gray underline underline-offset-4 hover:text-luxury-charcoal"
      >
        {orderId ? 'Back to orders' : 'Continue shopping'}
      </button>

      <p className="font-mono text-[10px] uppercase tracking-[0.2em] text-luxury-gray">{isAdmin ? 'Admin workspace' : 'Your account'}</p>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="font-serif text-3xl">{orderId ? 'Order details' : isAdmin ? 'All marketplace orders' : 'Your orders'}</h1>
        {!orderId && orders.length > 0 && (
          <p className="font-mono text-xs text-luxury-gray">
            {isAdmin
              ? `${orderTotal} marketplace ${orderTotal === 1 ? 'order' : 'orders'}`
              : `${orderTotal} ${orderTotal === 1 ? 'order' : 'orders'} · grouped per seller`}
          </p>
        )}
      </div>

      {busy ? (
        <div role="status" className="mt-8 space-y-4">
          <p className="text-sm text-luxury-gray">Loading orders…</p>
          <div className="h-28 animate-pulse border border-luxury-border bg-[#FBFBFA]" />
          <div className="h-28 animate-pulse border border-luxury-border bg-[#FBFBFA]" />
        </div>
      ) : error ? (
        <div role="alert" className="mt-6 flex flex-wrap items-center justify-between gap-4 border border-red-300 bg-red-50 p-5 text-sm text-red-900">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="min-h-10 border border-red-800 px-4 text-xs font-semibold uppercase tracking-wider"
          >
            Retry
          </button>
        </div>
      ) : orderId && order && sellerInfo ? (
        <div className="mt-8 space-y-6">
          {confirmSuccess && (
            <div role="status" className="border border-luxury-border bg-[#FBFBFA] p-4 text-sm text-luxury-charcoal">
              {confirmSuccess}
            </div>
          )}

          <OrderDetailCard
            order={order}
            isAdmin={isAdmin}
            sellerInfo={sellerInfo}
            productById={productById}
            onOpenSeller={onOpenSeller}
            whatsappNumber={publicConfig?.whatsappNumber ?? null}
            publicConfigError={publicConfigError}
            publicConfigLoaded={publicConfigLoaded}
            copyStatus={copyStatus}
            onCopySummary={async (message) => {
              try {
                await navigator.clipboard.writeText(message);
                setCopyStatus('Order summary copied.');
              } catch {
                setCopyStatus('Could not copy automatically. Select and copy the order details above.');
              }
            }}
          />

          {!isAdmin && <section aria-labelledby="shipping-tracking-heading" className="border border-luxury-border p-5 sm:p-8">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-luxury-border pb-4">
              <div>
                <div className="flex items-center gap-2 text-luxury-gray">
                  <Truck className="h-4 w-4" aria-hidden="true" />
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em]">Shipping &amp; delivery</p>
                </div>
                <h2 id="shipping-tracking-heading" className="mt-1 font-serif text-xl">
                  Tracking &amp; delivery confirmation
                </h2>
              </div>
              {deliveryConfirmationAllowed && (
                <button
                  ref={confirmButtonRef}
                  type="button"
                  disabled={confirmBusy}
                  onClick={() => {
                    setConfirmError('');
                    setConfirmModalOpen(true);
                  }}
                  className="inline-flex min-h-11 items-center gap-2 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50"
                >
                  <PackageCheck className="h-4 w-4" aria-hidden="true" />
                  Confirm Delivery
                </button>
              )}
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div className="border border-luxury-border/70 p-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-luxury-gray">Shipment details</p>
                {shipment ? (
                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-3">
                      <dt className="text-luxury-gray">Courier</dt>
                      <dd className="font-medium">{shipment.courierName}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-luxury-gray">Tracking ID</dt>
                      <dd className="break-all text-right font-mono text-xs">{shipment.trackingId}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt className="text-luxury-gray">Shipped on</dt>
                      <dd>{formatDateTime(shipment.shippedAt)}</dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-3 text-sm text-luxury-gray">
                    Shipment details have not been submitted by the seller yet.
                  </p>
                )}
              </div>

              <div className="border border-luxury-border/70 p-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-luxury-gray">Verification &amp; receipt</p>
                <dl className="mt-3 space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-luxury-gray">Courier / admin verification</dt>
                    <dd className="text-right font-medium">
                      {delivery?.status === 'verified'
                        ? `Verified (${delivery.source === 'trusted_courier' ? 'courier webhook' : delivery.source === 'admin' ? 'GOSH admin' : 'verified'})`
                        : 'Awaiting verification'}
                    </dd>
                  </div>
                  {delivery?.verifiedAt && (
                    <div className="flex justify-between gap-3">
                      <dt className="text-luxury-gray">Verified on</dt>
                      <dd>{formatDateTime(delivery.verifiedAt)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-3">
                    <dt className="text-luxury-gray">Buyer acknowledgement</dt>
                    <dd className="text-right font-medium">
                      {acknowledgement ? `Recorded ${formatShortDate(acknowledgement.acknowledgedAt)}` : 'Not yet recorded'}
                    </dd>
                  </div>
                </dl>
                <p className="mt-3 text-xs leading-5 text-luxury-gray">
                  Buyer acknowledgement confirms receipt of the package only. It does not verify delivery or release seller payout eligibility.
                </p>
              </div>
            </div>

            {order.disputeStatus === 'open' && (
              <p role="status" className="mt-4 border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                Delivery confirmation is unavailable while a dispute is open on this order.
              </p>
            )}
          </section>}

          <RefundAndCancellationSection order={order} />

          {order.statusHistory && order.statusHistory.length > 0 && (
            <section aria-labelledby="order-history-log" className="border border-luxury-border p-5 sm:p-8">
              <h2 id="order-history-log" className="font-serif text-lg">Order activity</h2>
              <ul className="mt-4 divide-y divide-luxury-border text-sm">
                {order.statusHistory.map((entry, idx) => (
                  <li key={`${entry.at}-${idx}`} className="flex flex-wrap items-baseline justify-between gap-2 py-3">
                    <div>
                      <p className="font-medium">
                        {formatOrderStatus(entry.fromStatus)} → {formatOrderStatus(entry.toStatus)}
                      </p>
                      {entry.reason && <p className="mt-1 text-xs text-luxury-gray">{entry.reason}</p>}
                    </div>
                    <span className="font-mono text-xs text-luxury-gray">{formatDateTime(entry.at)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      ) : !orderId && orders.length ? (
        <>
        <ul className="mt-8 space-y-5">
          {orders.map((item) => {
            const itemSeller = resolveSellerInfo(item, products);
            const progress = getOrderProgress(item.status, item.paymentStatus);
            const isRefunded = item.paymentStatus === 'refunded' || item.paymentStatus === 'partially_refunded';

            return (
              <li key={item._id} className="border border-luxury-border p-5 transition-colors hover:border-luxury-charcoal sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-luxury-border pb-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="font-mono text-xs font-medium text-luxury-charcoal">{item.orderNumber}</p>
                      <span className="font-mono text-[11px] text-luxury-gray">Placed {formatShortDate(item.createdAt)}</span>
                    </div>
                    <p className="mt-1.5 text-sm text-luxury-gray">
                      Sold by{' '}
                      {itemSeller.slug && onOpenSeller ? (
                        <button
                          type="button"
                          onClick={() => onOpenSeller(itemSeller.slug!)}
                          className="text-luxury-charcoal underline underline-offset-4"
                        >
                          {itemSeller.name}
                        </button>
                      ) : (
                        <span className="text-luxury-charcoal">{itemSeller.name}</span>
                      )}
                      {itemSeller.location ? ` · ${itemSeller.location}` : ''}
                    </p>
                    {isAdmin && <p className="mt-1 text-sm text-luxury-gray">Buyer: {getPartyName(item.buyer)}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      label={formatOrderStatus(item.status)}
                      tone={item.status === 'cancelled' ? 'danger' : item.status === 'delivered' ? 'success' : 'neutral'}
                    />
                    <StatusBadge
                      label={formatPaymentStatus(item.paymentStatus)}
                      tone={isRefunded ? 'warning' : item.paymentStatus === 'paid' ? 'success' : 'neutral'}
                    />
                  </div>
                </div>

                <ul className="divide-y divide-luxury-border/70 py-2">
                  {item.items.map((line, index) => {
                    const catalogProduct = line.product ? productById.get(line.product) : undefined;
                    const imgSrc = line.imageReference
                      ? resolveProductImageUrl(line.imageReference)
                      : catalogProduct?.image;
                    return (
                      <li key={`${item._id}-line-${index}`} className="flex items-center gap-4 py-3">
                        <div className="h-16 w-14 shrink-0 overflow-hidden bg-luxury-sand">
                          <ProductImage src={imgSrc} alt={line.title} className="h-full w-full object-cover" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-serif text-base">{line.title}</p>
                          <p className="mt-0.5 text-xs text-luxury-gray">
                            Size {line.selectedSize || '—'} · Qty {line.quantity}
                            {line.condition || catalogProduct?.condition
                              ? ` · ${line.condition || catalogProduct?.condition}`
                              : ''}
                          </p>
                        </div>
                        <p className="font-mono text-sm">
                          {formatINR((line.unitPricePaise * line.quantity) / 100, true)}
                        </p>
                      </li>
                    );
                  })}
                </ul>

                <div className="mt-2 flex flex-wrap items-center justify-between gap-4 border-t border-luxury-border pt-4">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-luxury-gray">
                    {progress.isCancelled ? (
                      <span className="inline-flex items-center gap-1 text-red-800">
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        Cancelled ({formatReservationReleaseReason(item.reservationReleaseReason)})
                      </span>
                    ) : (
                      <span>
                        Stage: <strong className="font-medium text-luxury-charcoal">
                          {progress.steps.find((step) => step.state === 'current')?.label || 'Delivered'}
                        </strong>
                      </span>
                    )}
                    {isRefunded && (
                      <span className="inline-flex items-center gap-1 border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] text-amber-950">
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        {formatPaymentStatus(item.paymentStatus)}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-5">
                    <span className="font-mono text-sm font-medium">
                      Total {formatINR(item.totalPaise / 100, true)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOrderId(item._id)}
                      className="min-h-10 border border-luxury-charcoal px-4 text-xs font-semibold uppercase tracking-wider text-luxury-charcoal transition-colors hover:bg-luxury-charcoal hover:text-white"
                    >
                      View order
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
        {isAdmin && orderTotal > adminOrdersPageSize && (
          <nav aria-label="Marketplace order pages" className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <button type="button" disabled={adminPage === 1} onClick={() => setAdminPage((page) => page - 1)} className="min-h-11 border border-luxury-border px-4 text-xs uppercase tracking-wider disabled:cursor-not-allowed disabled:opacity-50">Previous</button>
            <span className="text-xs text-luxury-gray">Page {adminPage} of {Math.ceil(orderTotal / adminOrdersPageSize)}</span>
            <button type="button" disabled={adminPage >= Math.ceil(orderTotal / adminOrdersPageSize)} onClick={() => setAdminPage((page) => page + 1)} className="min-h-11 border border-luxury-border px-4 text-xs uppercase tracking-wider disabled:cursor-not-allowed disabled:opacity-50">Next</button>
          </nav>
        )}
        </>
      ) : (
        <div className="mt-8 border border-dashed border-luxury-border p-10 text-center">
          <p className="font-serif text-xl">{orderId ? 'Order not found.' : isAdmin ? 'No marketplace orders yet.' : 'No orders yet.'}</p>
          <p className="mt-2 text-sm text-luxury-gray">
            {orderId
              ? 'We could not find an order matching this reference under your account.'
              : isAdmin
                ? 'Orders placed with GOSH sellers will appear here.'
                : 'Orders placed with GOSH sellers will appear here with tracking and delivery updates.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => (orderId ? setOrderId('') : setView('shop'))}
              className="min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white"
            >
              {orderId ? 'All orders' : 'Browse the collection'}
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="min-h-11 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {!isAdmin && confirmModalOpen && order && shipment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="confirm-delivery-modal-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto border border-luxury-border bg-luxury-sand p-5 shadow-2xl sm:p-8"
          >
            <div className="flex items-start justify-between gap-4 border-b border-luxury-border pb-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-luxury-gray">Buyer delivery acknowledgement</p>
                <h3 id="confirm-delivery-modal-title" className="mt-1 font-serif text-2xl">
                  Confirm you received this parcel?
                </h3>
              </div>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => {
                  setConfirmModalOpen(false);
                  confirmButtonRef.current?.focus();
                }}
                aria-label="Close confirmation dialog"
                className="inline-flex h-10 w-10 items-center justify-center text-luxury-gray hover:text-luxury-charcoal disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-sm leading-6 text-luxury-gray">
              <p>
                You are acknowledging receipt of order{' '}
                <span className="font-mono text-xs text-luxury-charcoal">{order.orderNumber}</span>{' '}
                with tracking ID{' '}
                <span className="font-mono text-xs text-luxury-charcoal">{shipment.trackingId}</span>{' '}
                ({shipment.courierName}).
              </p>
              <ul className="list-disc space-y-1 pl-5 text-xs leading-5">
                <li>Only confirm delivery after you have physically received your parcel.</li>
                <li>Buyer acknowledgement records your receipt only. It does not constitute trusted courier verification and does not by itself release seller payout eligibility.</li>
              </ul>
            </div>

            {confirmError && (
              <p role="alert" className="mt-4 border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                {confirmError}
              </p>
            )}

            <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-luxury-border pt-4">
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => {
                  setConfirmModalOpen(false);
                  confirmButtonRef.current?.focus();
                }}
                className="min-h-11 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void submitDeliveryConfirmation()}
                className="min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50"
              >
                {confirmBusy ? 'Confirming…' : 'Confirm delivery receipt'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function OrderDetailCard({
  order,
  isAdmin,
  sellerInfo,
  productById,
  onOpenSeller,
  whatsappNumber,
  publicConfigError,
  publicConfigLoaded,
  copyStatus,
  onCopySummary,
}: {
  order: BuyerOrder;
  isAdmin: boolean;
  sellerInfo: SellerDisplayInfo;
  productById: Map<string, Product>;
  onOpenSeller?: (slug: string) => void;
  whatsappNumber: string | null;
  publicConfigError: string;
  publicConfigLoaded: boolean;
  copyStatus: string;
  onCopySummary: (message: string) => void;
}) {
  const progress = getOrderProgress(order.status, order.paymentStatus);
  const financial = getOrderFinancialSnapshot(order);
  const paymentMessage = `Hey! I placed order ${order.orderNumber} on GOSH and want to buy ${order.items.map((item) => `${item.title} x${item.quantity}`).join(', ')} (₹${(order.totalPaise / 100).toFixed(2)}). How do I complete the UPI payment?`;
  const paymentWindowOpen = order.paymentStatus === 'unpaid'
    && order.status !== 'cancelled'
    && !order.inventoryReleasedAt
    && (!order.reservationExpiresAt || Date.parse(order.reservationExpiresAt) > Date.now());

  return (
    <article className="border border-luxury-border p-5 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-luxury-border pb-5">
        <div>
          <p className="break-all font-mono text-sm font-medium">{order.orderNumber}</p>
          <p className="mt-1 break-all font-mono text-[11px] text-luxury-gray">
            Order ID: {order._id} · Placed {formatDateTime(order.createdAt)}
          </p>
          <p className="mt-2 text-sm text-luxury-gray">
            Sold by{' '}
            {sellerInfo.slug && onOpenSeller ? (
              <button
                type="button"
                onClick={() => onOpenSeller(sellerInfo.slug!)}
                className="font-medium text-luxury-charcoal underline underline-offset-4"
              >
                {sellerInfo.name}
              </button>
            ) : (
              <span className="font-medium text-luxury-charcoal">{sellerInfo.name}</span>
            )}
            {sellerInfo.verified ? ' · Verified seller' : ''}
            {sellerInfo.location ? ` · ${sellerInfo.location}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge
            label={formatOrderStatus(order.status)}
            tone={order.status === 'cancelled' ? 'danger' : order.status === 'delivered' ? 'success' : 'neutral'}
          />
          <StatusBadge
            label={formatPaymentStatus(order.paymentStatus)}
            tone={
              order.paymentStatus === 'refunded' || order.paymentStatus === 'partially_refunded'
                ? 'warning'
                : order.paymentStatus === 'paid'
                  ? 'success'
                  : 'neutral'
            }
          />
        </div>
      </div>

      <div className="border-b border-luxury-border py-5">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-luxury-gray">Order progress</p>
        {progress.isCancelled ? (
          <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-3 border border-red-300 bg-red-50 p-4 text-sm text-red-900">
            <div className="flex items-center gap-2 font-medium">
              <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Cancelled (terminal state)</span>
            </div>
            <span className="text-xs">
              {formatReservationReleaseReason(order.reservationReleaseReason)}
              {order.cancelledAt ? ` · ${formatDateTime(order.cancelledAt)}` : ''}
            </span>
          </div>
        ) : (
          <ol aria-label="Order progress" className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {progress.steps.map((step, index) => (
              <li
                key={step.label}
                aria-current={step.state === 'current' ? 'step' : undefined}
                className={`border p-3 ${
                  step.state === 'completed'
                    ? 'border-luxury-charcoal bg-[#FBFBFA]'
                    : step.state === 'current'
                      ? 'border-luxury-charcoal'
                      : 'border-luxury-border/70 opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-luxury-gray">
                    Step {index + 1}
                  </span>
                  {step.state === 'completed' && (
                    <Check className="h-3.5 w-3.5 text-luxury-charcoal" aria-hidden="true" />
                  )}
                  {step.state === 'current' && (
                    <span className="h-2 w-2 rounded-full bg-luxury-charcoal" aria-hidden="true" />
                  )}
                </div>
                <p className="mt-1.5 font-serif text-base">{step.label}</p>
                <p className="mt-0.5 text-[11px] text-luxury-gray">
                  {step.state === 'completed'
                    ? 'Completed'
                    : step.state === 'current'
                      ? 'Current stage'
                      : 'Pending'}
                </p>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif text-lg">Items sold by {sellerInfo.name}</h2>
          <span className="font-mono text-xs text-luxury-gray">
            {order.items.length} {order.items.length === 1 ? 'item' : 'items'}
          </span>
        </div>
        <ul className="mt-3 divide-y divide-luxury-border">
          {order.items.map((item, index) => {
            const catalogProduct = item.product ? productById.get(item.product) : undefined;
            const imageSource = item.imageReference
              ? resolveProductImageUrl(item.imageReference)
              : catalogProduct?.image;
            const condition = item.condition || catalogProduct?.condition;
            const lineTotalPaise = item.unitPricePaise * item.quantity;

            return (
              <li key={`${item.title}-${index}`} className="flex flex-wrap gap-4 py-4 sm:flex-nowrap">
                <div className="h-24 w-20 shrink-0 overflow-hidden bg-luxury-sand">
                  <ProductImage src={imageSource} alt={item.title} className="h-full w-full object-cover" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-serif text-lg">{item.title}</p>
                  <p className="mt-1 text-xs text-luxury-gray">
                    Size {item.selectedSize || '—'} · Qty {item.quantity}
                    {condition ? ` · Condition: ${condition}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-luxury-gray">
                    Seller: {sellerInfo.name}
                    {sellerInfo.id ? ` (${sellerInfo.id.slice(-6).toUpperCase()})` : ''}
                  </p>
                  <p className="mt-2 font-mono text-xs text-luxury-gray">
                    Unit price: {formatINR(item.unitPricePaise / 100, true)}
                  </p>
                </div>
                <div className="text-right font-mono text-sm font-medium">
                  {formatINR(lineTotalPaise / 100, true)}
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {isAdmin && order.buyer && (
        <p className="mt-2 text-sm text-luxury-gray">Buyer: {getPartyName(order.buyer)}</p>
      )}

      {order.deliveryAddress && (
        <div className="border-t border-luxury-border pt-5 text-sm">
          <h2 className="font-serif text-lg">Delivery address</h2>
          <p className="mt-2 leading-6 text-luxury-gray">
            {order.deliveryAddress.fullName} · {order.deliveryAddress.phone}
            <br />
            {order.deliveryAddress.line1}
            {order.deliveryAddress.line2 ? `, ${order.deliveryAddress.line2}` : ''}
            <br />
            {order.deliveryAddress.city}, {order.deliveryAddress.state} {order.deliveryAddress.postalCode} ·{' '}
            {order.deliveryAddress.country}
          </p>
        </div>
      )}

      <dl className="ml-auto mt-5 max-w-sm space-y-2 border-t border-luxury-border pt-5 text-sm">
        <div className="flex justify-between">
          <dt>Items subtotal</dt>
          <dd>{formatINR(order.itemSubtotalPaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Shipping</dt>
          <dd>{formatINR(order.shippingPaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Discounts</dt>
          <dd>−{formatINR(order.discountsPaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Taxes</dt>
          <dd>{formatINR(order.taxesPaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Buyer marketplace fee</dt>
          <dd>{formatINR((order.buyerMarketplaceFeePaise ?? 0) / 100, true)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Platform fee ({financial.platformFeePercent}%)</dt>
          <dd>{formatINR(financial.platformFeeAmountPaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between">
          <dt>Net seller payout</dt>
          <dd>{formatINR(financial.sellerPayoutAmountPaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between border-t border-luxury-border pt-2 font-semibold">
          <dt>Total</dt>
          <dd>{formatINR(order.totalPaise / 100, true)}</dd>
        </div>
      </dl>

      <p className="mt-5 text-xs text-luxury-gray">
        Fee snapshot: {financial.platformFeePercent}% platform fee on the discounted product subtotal. Buyer marketplace fee: ₹0.
      </p>
      {!isAdmin && paymentWindowOpen && (
        <section className="mt-5 border border-luxury-border bg-[#FBFBFA] p-4 sm:p-5" aria-labelledby="manual-payment-heading">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-luxury-gray">Manual UPI payment</p>
          <h2 id="manual-payment-heading" className="mt-1 font-serif text-lg">Arrange payment with GOSH</h2>
          <p className="mt-2 text-sm leading-6 text-luxury-gray">
            Message GOSH to arrange UPI payment. An administrator verifies payment before the seller can ship; seller payout remains pending until delivery is verified and settlement is recorded. This website does not collect payment automatically.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {whatsappNumber ? (
              <a
                href={`https://wa.me/${whatsappNumber}?text=${encodeURIComponent(paymentMessage)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center justify-center bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white"
              >
                Message GOSH on WhatsApp to Pay
              </a>
            ) : (
              <p role="status" className="self-center text-xs text-luxury-gray">
                {publicConfigError || (publicConfigLoaded ? 'WhatsApp contact is not configured yet.' : 'Loading GOSH payment contact...')}
              </p>
            )}
            <button
              type="button"
              onClick={() => onCopySummary(paymentMessage)}
              className="min-h-11 border border-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider"
            >
              Copy Order Summary
            </button>
          </div>
          {copyStatus && <p role="status" className="mt-2 text-xs text-luxury-gray">{copyStatus}</p>}
        </section>
      )}
    </article>
  );
}

function RefundAndCancellationSection({ order }: { order: BuyerOrder }) {
  const isRefunded = order.paymentStatus === 'refunded' || order.paymentStatus === 'partially_refunded';
  const isCancelled = order.status === 'cancelled';

  if (!isRefunded && !isCancelled) return null;

  return (
    <section aria-labelledby="refund-cancellation-heading" className="border border-luxury-border p-5 sm:p-8">
      <div className="flex items-center gap-2 text-luxury-gray">
        <RotateCcw className="h-4 w-4" aria-hidden="true" />
        <p className="font-mono text-[10px] uppercase tracking-[0.16em]">Payment &amp; order resolution</p>
      </div>
      <h2 id="refund-cancellation-heading" className="mt-1 font-serif text-xl">
        {isRefunded && isCancelled
          ? 'Refund & cancellation status'
          : isRefunded
            ? 'Refund status'
            : 'Cancellation status'}
      </h2>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {isRefunded && (
          <div className="border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em]">Refund (payment reversal)</p>
            <p className="mt-1.5 font-medium">{formatPaymentStatus(order.paymentStatus)}</p>
            {typeof order.refundAmountPaise === 'number' ? (
              <p className="mt-1 text-xs">
                Refund amount: <span className="font-mono">{formatINR(order.refundAmountPaise / 100, true)}</span>
              </p>
            ) : order.paymentStatus === 'refunded' ? (
              <p className="mt-1 text-xs">
                Full order payment (<span className="font-mono">{formatINR(order.totalPaise / 100, true)}</span>) is marked refunded.
              </p>
            ) : (
              <p className="mt-1 text-xs">
                A partial refund is recorded on payment status. Exact refund line-item amount is not included in this API response.
              </p>
            )}
            {order.refundedAt && <p className="mt-1 text-xs">Updated: {formatDateTime(order.refundedAt)}</p>}
            {order.refundReason && <p className="mt-1 text-xs">Note: {order.refundReason}</p>}
          </div>
        )}

        {isCancelled && (
          <div className="border border-red-300 bg-red-50 p-4 text-sm text-red-900">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em]">Cancellation (order closed)</p>
            <p className="mt-1.5 font-medium">Order cancelled</p>
            <p className="mt-1 text-xs">{formatReservationReleaseReason(order.reservationReleaseReason)}</p>
            {order.cancelledAt && <p className="mt-1 text-xs">Cancelled on: {formatDateTime(order.cancelledAt)}</p>}
            {!isRefunded && (
              <p className="mt-2 text-xs">
                Cancellation releases reserved inventory without capturing payment; it is distinct from a payment refund.
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function StatusBadge({
  label,
  tone,
}: {
  label: string;
  tone: 'neutral' | 'success' | 'warning' | 'danger';
}) {
  const styles: Record<typeof tone, string> = {
    neutral: 'border-luxury-border text-luxury-charcoal',
    success: 'border-emerald-700/30 bg-emerald-50 text-emerald-900',
    warning: 'border-amber-700/30 bg-amber-50 text-amber-950',
    danger: 'border-red-700/30 bg-red-50 text-red-900',
  };
  return (
    <span className={`inline-flex items-center gap-1 border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${styles[tone]}`}>
      {tone === 'success' && <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
      {label}
    </span>
  );
}
