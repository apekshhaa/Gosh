import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle, CheckCircle2, Package, Truck, X } from 'lucide-react';
import { resolveProductImageUrl } from '../api/products';
import { formatINR } from '../utils/currency';
import { getOrderFinancialSnapshot } from '../utils/orderFinance';
import ProductImage from './ProductImage';
import {
  formatDateTime,
  formatOrderStatus,
  formatPaymentStatus,
  formatPayoutFailureReason,
  formatPayoutStatus,
  formatShortDate,
  type OrderAddress,
  type OrderLineItem,
} from '../utils/orders';

export type SellerOrder = {
  _id: string;
  orderNumber: string;
  buyer?: string | { _id?: string; name?: string };
  status: string;
  paymentStatus: string;
  disputeStatus?: string;
  itemSubtotalPaise: number;
  shippingPaise?: number;
  discountsPaise: number;
  taxesPaise?: number;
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
  createdAt?: string;
  cancelledAt?: string;
  deliveryAddress?: OrderAddress;
  items: Array<OrderLineItem>;
};

export type SellerPayout = {
  _id: string;
  order?: string | { _id?: string; orderNumber?: string; status?: string; paymentStatus?: string };
  status: string;
  productSubtotalPaise: number;
  commissionRateBps: number;
  commissionAmountPaise: number;
  sellerNetPaise: number;
  currency?: string;
  providerName: string;
  providerReference?: string;
  failureReason?: string;
  initiatedAt?: string;
  completedAt?: string;
  refundAmountPaise?: number;
  adjustmentPaise?: number;
};

type StatusFilter =
  | 'all'
  | 'action_required'
  | 'pending_fulfillment'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

function toLocalDateTimeInputValue(date: Date): string {
  const offsetMs = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function getPayoutOrderId(payout: SellerPayout): string {
  if (!payout.order) return '';
  if (typeof payout.order === 'string') return payout.order;
  return payout.order._id || '';
}

function requiresSellerAction(order: SellerOrder): boolean {
  return (
    order.paymentStatus === 'paid' &&
    (order.status === 'pending_fulfillment' || order.status === 'processing') &&
    order.disputeStatus !== 'open'
  );
}

function getBuyerDisplayName(buyer?: SellerOrder['buyer'], deliveryAddress?: OrderAddress): string {
  if (buyer && typeof buyer === 'object' && buyer.name) return buyer.name;
  if (deliveryAddress?.fullName) return deliveryAddress.fullName;
  if (typeof buyer === 'string' && buyer) return `Buyer #${buyer.slice(-6).toUpperCase()}`;
  return 'Buyer';
}

export default function SellerOrdersSection({
  orders,
  payouts,
  payoutProviderEnabled,
  busy,
  onMarkProcessing,
  onSubmitShipment,
}: {
  orders: SellerOrder[];
  payouts: SellerPayout[];
  payoutProviderEnabled: boolean;
  busy: boolean;
  onMarkProcessing: (orderId: string) => Promise<boolean>;
  onSubmitShipment: (input: {
    orderId: string;
    courierName: string;
    trackingId: string;
    shippedAt: string;
  }) => Promise<string | null>;
}) {
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [processingConfirmId, setProcessingConfirmId] = useState('');
  const [shipmentModalOrder, setShipmentModalOrder] = useState<SellerOrder | null>(null);
  const [courierName, setCourierName] = useState('');
  const [trackingId, setTrackingId] = useState('');
  const [shippedAtLocal, setShippedAtLocal] = useState('');
  const [shipmentConfirmed, setShipmentConfirmed] = useState(false);
  const [shipmentValidationError, setShipmentValidationError] = useState('');

  useEffect(() => {
    if (!shipmentModalOrder) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        setShipmentModalOrder(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shipmentModalOrder, busy]);

  const payoutByOrderId = useMemo(() => {
    const map = new Map<string, SellerPayout>();
    for (const payout of payouts) {
      const orderId = getPayoutOrderId(payout);
      if (orderId) map.set(orderId, payout);
    }
    return map;
  }, [payouts]);

  const counts = useMemo(() => {
    const map: Record<StatusFilter, number> = {
      all: orders.length,
      action_required: 0,
      pending_fulfillment: 0,
      processing: 0,
      shipped: 0,
      delivered: 0,
      cancelled: 0,
    };
    for (const order of orders) {
      if (requiresSellerAction(order)) map.action_required += 1;
      if (order.status in map) {
        map[order.status as StatusFilter] += 1;
      }
    }
    return map;
  }, [orders]);

  const filteredOrders = useMemo(() => {
    if (filter === 'all') return orders;
    if (filter === 'action_required') return orders.filter(requiresSellerAction);
    return orders.filter((order) => order.status === filter);
  }, [orders, filter]);

  const openShipmentModal = (order: SellerOrder) => {
    setShipmentModalOrder(order);
    setCourierName('');
    setTrackingId('');
    setShippedAtLocal(toLocalDateTimeInputValue(new Date()));
    setShipmentConfirmed(false);
    setShipmentValidationError('');
  };

  const handleShipmentSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!shipmentModalOrder || busy) return;

    const trimmedCourier = courierName.trim();
    const trimmedTracking = trackingId.trim();
    if (trimmedCourier.length < 2 || trimmedCourier.length > 100) {
      setShipmentValidationError('Courier name must be between 2 and 100 characters.');
      return;
    }
    if (trimmedTracking.length < 3 || trimmedTracking.length > 200) {
      setShipmentValidationError('Tracking ID must be between 3 and 200 characters.');
      return;
    }
    const parsedDate = shippedAtLocal ? new Date(shippedAtLocal) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
      setShipmentValidationError('Enter a valid shipment date and time.');
      return;
    }
    if (!shipmentConfirmed) {
      setShipmentValidationError('Confirm that the shipment details are accurate before submitting.');
      return;
    }

    setShipmentValidationError('');
    const errorMessage = await onSubmitShipment({
      orderId: shipmentModalOrder._id,
      courierName: trimmedCourier,
      trackingId: trimmedTracking,
      shippedAt: parsedDate.toISOString(),
    });
    if (errorMessage) {
      setShipmentValidationError(errorMessage);
    } else {
      setShipmentModalOrder(null);
    }
  };

  const filterTabs: Array<{ key: StatusFilter; label: string }> = [
    { key: 'all', label: 'All' },
    { key: 'action_required', label: 'Action required' },
    { key: 'pending_fulfillment', label: 'Pending fulfillment' },
    { key: 'processing', label: 'Processing' },
    { key: 'shipped', label: 'Shipped' },
    { key: 'delivered', label: 'Delivered' },
    { key: 'cancelled', label: 'Cancelled' },
  ];

  return (
    <div className="mt-12 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-serif text-2xl">Orders for your listings</h2>
          <p className="mt-2 text-xs leading-5 text-luxury-gray">
            New orders apply a 5% seller commission on the discounted merchandise subtotal (shipping and taxes excluded). Historical orders retain their original snapshot rate.
          </p>
        </div>
        {counts.action_required > 0 && (
          <span className="inline-flex items-center gap-1.5 border border-amber-700/40 bg-amber-50 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-amber-950">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            {counts.action_required} {counts.action_required === 1 ? 'order needs' : 'orders need'} action
          </span>
        )}
      </div>

      {orders.length > 0 && (
        <div role="tablist" aria-label="Filter seller orders by status" className="flex flex-wrap gap-2 border-b border-luxury-border pb-4">
          {filterTabs.map((tab) => {
            const active = filter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.key)}
                className={`min-h-10 border px-3.5 text-xs uppercase tracking-wider transition-colors ${
                  active
                    ? 'border-luxury-charcoal bg-luxury-charcoal text-white'
                    : 'border-luxury-border text-luxury-gray hover:border-luxury-charcoal hover:text-luxury-charcoal'
                }`}
              >
                {tab.label} ({counts[tab.key]})
              </button>
            );
          })}
        </div>
      )}

      {!orders.length ? (
        <p className="border border-dashed border-luxury-border p-8 text-center text-sm text-luxury-gray">
          No orders for your listings yet.
        </p>
      ) : !filteredOrders.length ? (
        <div className="border border-dashed border-luxury-border p-8 text-center text-sm text-luxury-gray">
          <p>No orders match the selected filter.</p>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="mt-3 text-xs uppercase tracking-wider text-luxury-charcoal underline underline-offset-4"
          >
            Show all orders
          </button>
        </div>
      ) : (
        <ul className="space-y-6">
          {filteredOrders.map((order) => {
            const actionNeeded = requiresSellerAction(order);
            const canMarkProcessing =
              order.paymentStatus === 'paid' && order.status === 'pending_fulfillment' && order.disputeStatus !== 'open';
            const canMarkShipped = actionNeeded;
            const payout = payoutByOrderId.get(order._id);

            return (
              <li
                key={order._id}
                className={`border p-5 sm:p-6 ${
                  actionNeeded ? 'border-luxury-charcoal bg-[#FBFBFA]' : 'border-luxury-border'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-luxury-border pb-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-3">
                      <p className="break-all font-mono text-xs font-semibold">{order.orderNumber}</p>
                      {order.createdAt && (
                        <span className="font-mono text-[11px] text-luxury-gray">
                          Placed {formatShortDate(order.createdAt)}
                        </span>
                      )}
                      {actionNeeded && (
                        <span className="border border-amber-700/40 bg-amber-50 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.12em] text-amber-950">
                          Action required
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm text-luxury-gray">
                      Buyer: <span className="text-luxury-charcoal">{getBuyerDisplayName(order.buyer, order.deliveryAddress)}</span>
                      {order.deliveryAddress
                        ? ` · ${order.deliveryAddress.city}, ${order.deliveryAddress.state} ${order.deliveryAddress.postalCode}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="border border-luxury-border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em]">
                      {formatOrderStatus(order.status)}
                    </span>
                    <span
                      className={`border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] ${
                        order.paymentStatus === 'paid'
                          ? 'border-emerald-700/30 bg-emerald-50 text-emerald-900'
                          : order.paymentStatus === 'refunded' || order.paymentStatus === 'partially_refunded'
                            ? 'border-amber-700/30 bg-amber-50 text-amber-950'
                            : 'border-luxury-border text-luxury-gray'
                      }`}
                    >
                      {formatPaymentStatus(order.paymentStatus)}
                    </span>
                    {order.disputeStatus === 'open' && (
                      <span className="border border-red-700/40 bg-red-50 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.12em] text-red-900">
                        Dispute open
                      </span>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_20rem]">
                  <div className="space-y-4">
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-luxury-gray">Ordered items</p>
                      <ul className="mt-2 divide-y divide-luxury-border/70 border-y border-luxury-border/70">
                        {order.items.map((item, index) => (
                          <li key={`${order._id}-item-${index}`} className="flex items-center gap-3 py-3">
                            <div className="h-14 w-12 shrink-0 overflow-hidden bg-luxury-sand">
                              <ProductImage
                                src={item.imageReference ? resolveProductImageUrl(item.imageReference) : undefined}
                                alt={item.title}
                                className="h-full w-full object-cover"
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-medium text-sm">{item.title}</p>
                              <p className="mt-0.5 text-xs text-luxury-gray">
                                Qty {item.quantity}
                                {item.selectedSize ? ` · Size ${item.selectedSize}` : ''}
                                {typeof item.unitPricePaise === 'number'
                                  ? ` · ${formatINR(item.unitPricePaise / 100, true)} each`
                                  : ''}
                              </p>
                            </div>
                            {typeof item.unitPricePaise === 'number' && (
                              <span className="font-mono text-xs">
                                {formatINR((item.unitPricePaise * item.quantity) / 100, true)}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>

                    {order.deliveryAddress && (
                      <div className="border border-luxury-border/70 p-3.5 text-xs leading-5 text-luxury-gray">
                        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-luxury-charcoal">
                          Shipping destination
                        </p>
                        <p className="mt-1">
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

                    {(canMarkProcessing || canMarkShipped) && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        {canMarkProcessing && processingConfirmId !== order._id && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setProcessingConfirmId(order._id)}
                            className="inline-flex min-h-10 items-center gap-2 border border-luxury-charcoal px-4 text-xs font-semibold uppercase tracking-wider text-luxury-charcoal disabled:opacity-50"
                          >
                            <Package className="h-3.5 w-3.5" aria-hidden="true" />
                            Mark processing
                          </button>
                        )}
                        {canMarkProcessing && processingConfirmId === order._id && (
                          <div className="flex flex-wrap items-center gap-2 border border-luxury-charcoal bg-luxury-sand px-3 py-2 text-xs">
                            <span>Confirm move to processing?</span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                const ok = await onMarkProcessing(order._id);
                                if (ok) setProcessingConfirmId('');
                              }}
                              className="min-h-8 bg-luxury-charcoal px-3 text-[11px] font-semibold uppercase tracking-wider text-white disabled:opacity-50"
                            >
                              {busy ? 'Updating…' : 'Confirm'}
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setProcessingConfirmId('')}
                              className="min-h-8 border border-luxury-border px-3 text-[11px] uppercase tracking-wider disabled:opacity-50"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                        {canMarkShipped && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => openShipmentModal(order)}
                            className="inline-flex min-h-10 items-center gap-2 bg-luxury-charcoal px-4 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50"
                          >
                            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                            Mark as Shipped
                          </button>
                        )}
                      </div>
                    )}

                    {order.paymentStatus !== 'paid' && order.status !== 'cancelled' && (
                      <p className="text-xs text-luxury-gray">
                        Fulfillment actions (processing and shipment) are locked until payment is verified as paid.
                      </p>
                    )}
                  </div>

                  <PayoutBreakdownCard
                    order={order}
                    payout={payout}
                    payoutProviderEnabled={payoutProviderEnabled}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {shipmentModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="mark-shipped-modal-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto border border-luxury-border bg-luxury-sand p-5 shadow-2xl sm:p-8"
          >
            <div className="flex items-start justify-between gap-4 border-b border-luxury-border pb-4">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-luxury-gray">Shipment confirmation</p>
                <h3 id="mark-shipped-modal-title" className="mt-1 font-serif text-2xl">
                  Mark {shipmentModalOrder.orderNumber} as Shipped
                </h3>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => setShipmentModalOrder(null)}
                aria-label="Close shipment dialog"
                className="inline-flex h-10 w-10 items-center justify-center text-luxury-gray hover:text-luxury-charcoal disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleShipmentSubmit} noValidate className="mt-5 space-y-4">
              {shipmentValidationError && (
                <p role="alert" className="border border-red-300 bg-red-50 p-3 text-sm text-red-900">
                  {shipmentValidationError}
                </p>
              )}

              <div className="grid gap-2">
                <label htmlFor="ship-courier" className="text-xs uppercase tracking-wider text-luxury-gray">
                  Courier name
                </label>
                <input
                  id="ship-courier"
                  required
                  minLength={2}
                  maxLength={100}
                  value={courierName}
                  onChange={(event) => setCourierName(event.target.value)}
                  placeholder="e.g., Blue Dart, Delhivery"
                  className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm text-luxury-charcoal"
                />
              </div>

              <div className="grid gap-2">
                <label htmlFor="ship-tracking" className="text-xs uppercase tracking-wider text-luxury-gray">
                  Tracking ID
                </label>
                <input
                  id="ship-tracking"
                  required
                  minLength={3}
                  maxLength={200}
                  value={trackingId}
                  onChange={(event) => setTrackingId(event.target.value)}
                  className="min-h-11 border border-luxury-border bg-transparent px-3 font-mono text-sm text-luxury-charcoal"
                />
              </div>

              <div className="grid gap-2">
                <label htmlFor="ship-date" className="text-xs uppercase tracking-wider text-luxury-gray">
                  Shipment date &amp; time
                </label>
                <input
                  id="ship-date"
                  required
                  type="datetime-local"
                  value={shippedAtLocal}
                  onChange={(event) => setShippedAtLocal(event.target.value)}
                  className="min-h-11 border border-luxury-border bg-transparent px-3 text-sm text-luxury-charcoal"
                />
              </div>

              <label className="flex items-start gap-3 border border-luxury-border p-3 text-xs leading-5 text-luxury-gray">
                <input
                  type="checkbox"
                  checked={shipmentConfirmed}
                  onChange={(event) => setShipmentConfirmed(event.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  I confirm this shipment has been dispatched. Submitting advances status to Shipped; payout eligibility still requires independent courier or admin delivery verification.
                </span>
              </label>

              <div className="flex flex-wrap justify-end gap-3 border-t border-luxury-border pt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setShipmentModalOrder(null)}
                  className="min-h-11 border border-luxury-border px-5 text-xs font-semibold uppercase tracking-wider disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-11 bg-luxury-charcoal px-5 text-xs font-semibold uppercase tracking-wider text-white disabled:opacity-50"
                >
                  {busy ? 'Submitting…' : 'Confirm & mark shipped'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function PayoutBreakdownCard({
  order,
  payout,
  payoutProviderEnabled,
}: {
  order: SellerOrder;
  payout?: SellerPayout;
  payoutProviderEnabled: boolean;
}) {
  const financial = getOrderFinancialSnapshot(order);
  const hasSnapshot =
    typeof order.commissionBasisPaise === 'number' &&
    typeof order.sellerSharePaise === 'number' &&
    typeof order.commissionRateBps === 'number';

  const authoritative = Boolean(payout);
  const basisPaise = payout
    ? payout.productSubtotalPaise
    : hasSnapshot
      ? order.commissionBasisPaise
      : Math.max(0, order.itemSubtotalPaise - (order.discountsPaise || 0));

  const ratePercent = financial.platformFeePercent;
  const sellerPercent = 100 - ratePercent;

  const commissionPaise =
    order.platformFeeAmountPaise ??
    payout?.commissionAmountPaise ??
    financial.platformFeeAmountPaise;

  const sellerSharePaise =
    order.sellerPayoutAmountPaise ??
    payout?.sellerNetPaise ??
    financial.sellerPayoutAmountPaise;

  const isRefunded = order.paymentStatus === 'refunded' || order.paymentStatus === 'partially_refunded';
  const isCancelled = order.status === 'cancelled';

  const adjustmentPaise = payout?.adjustmentPaise;
  const refundAmountPaise = payout?.refundAmountPaise;
  const finalPayoutDisplay = payout
    ? isCancelled || order.paymentStatus === 'refunded'
      ? formatINR(0, true)
      : formatINR(
          Math.max(0, payout.sellerNetPaise - (adjustmentPaise ?? 0)) / 100,
          true,
        )
    : isCancelled || order.paymentStatus === 'refunded'
      ? formatINR(0, true)
      : `Est. ${formatINR(sellerSharePaise / 100, true)}`;

  const payoutStatusLabel = payout
    ? formatPayoutStatus(payout.status)
    : isCancelled
      ? 'Not eligible (cancelled)'
      : isRefunded
        ? 'Not eligible (refunded)'
        : order.paymentStatus !== 'paid'
          ? 'Awaiting paid order'
          : 'Payout record pending';

  return (
    <aside className="h-fit border border-luxury-border bg-luxury-sand p-4">
      <div className="flex items-center justify-between gap-2 border-b border-luxury-border pb-2.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-luxury-gray">
          Payout breakdown
        </p>
        <span className="font-mono text-[10px] uppercase tracking-wider text-luxury-charcoal">
          {authoritative ? 'Ledger record' : hasSnapshot ? 'Order snapshot' : 'Estimated'}
        </span>
      </div>

      <dl className="mt-3 space-y-2 text-xs">
        <div className="flex justify-between gap-3">
          <dt className="text-luxury-gray">Order total</dt>
          <dd className="font-mono">{formatINR(order.totalPaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-luxury-gray">Applicable subtotal</dt>
          <dd className="font-mono">{formatINR(basisPaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-luxury-gray">Platform fee ({ratePercent}%)</dt>
          <dd className="font-mono">−{formatINR(commissionPaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-luxury-gray">
            Net seller payout ({sellerPercent}%){!authoritative ? ' (est.)' : ''}
          </dt>
          <dd className="font-mono">{formatINR(sellerSharePaise / 100, true)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-luxury-gray">Refunds / adjustments</dt>
          <dd className="text-right font-mono">
            {typeof adjustmentPaise === 'number'
              ? `−${formatINR(adjustmentPaise / 100, true)}`
              : typeof refundAmountPaise === 'number'
                ? `−${formatINR(refundAmountPaise / 100, true)}`
                : isRefunded
                  ? formatPaymentStatus(order.paymentStatus)
                  : 'None'}
          </dd>
        </div>
        <div className="flex justify-between gap-3 border-t border-luxury-border pt-2 font-semibold">
          <dt>{authoritative ? 'Final payout amount' : 'Estimated payout'}</dt>
          <dd className="font-mono">{finalPayoutDisplay}</dd>
        </div>
        <div className="flex justify-between gap-3 pt-1">
          <dt className="text-luxury-gray">Seller payout status</dt>
          <dd className="text-right font-medium">{financial.sellerPayoutStatus === 'settled' ? 'Settled' : 'Pending'}</dd>
        </div>
        <div className="flex justify-between gap-3 pt-1">
          <dt className="text-luxury-gray">Payout status</dt>
          <dd className="inline-flex items-center gap-1 text-right font-medium">
            {payout?.status === 'paid' && <CheckCircle2 className="h-3.5 w-3.5 text-emerald-800" aria-hidden="true" />}
            {payoutStatusLabel}
          </dd>
        </div>
      </dl>

      {payout?.failureReason && (
        <p className="mt-2.5 text-[11px] leading-4 text-luxury-gray">
          {formatPayoutFailureReason(payout.failureReason)}
        </p>
      )}
      {payout?.completedAt && (
        <p className="mt-1.5 font-mono text-[10px] text-luxury-gray">
          Completed {formatDateTime(payout.completedAt)}
        </p>
      )}
      {!payoutProviderEnabled && payout?.providerName !== 'manual_upi' && (
        <p className="mt-2.5 border-t border-luxury-border/70 pt-2 text-[11px] leading-4 text-luxury-gray">
          Automated provider payouts are disabled; pending and eligible records do not represent money transferred. Shipping and taxes are excluded from commission calculations.
        </p>
      )}
      {payout?.providerName === 'manual_upi' && payout.status === 'paid' && (
        <p className="mt-2.5 border-t border-luxury-border/70 pt-2 text-[11px] leading-4 text-luxury-gray">
          This transfer was manually recorded by GOSH. Automated provider payouts remain disabled.
        </p>
      )}
    </aside>
  );
}
