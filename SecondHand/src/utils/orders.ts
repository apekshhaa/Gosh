export type OrderFulfillmentStatus =
  | 'pending_fulfillment'
  | 'processing'
  | 'shipped'
  | 'delivered'
  | 'cancelled';

export type OrderPaymentStatus =
  | 'unpaid'
  | 'pending'
  | 'authorized'
  | 'paid'
  | 'failed'
  | 'expired'
  | 'partially_refunded'
  | 'refunded';

export type OrderAddress = {
  fullName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

export type OrderLineItem = {
  product?: string;
  title: string;
  selectedSize?: string;
  quantity: number;
  unitPricePaise: number;
  imageReference?: string;
};

export type OrderStatusHistoryEntry = {
  actor?: string;
  action: 'seller_fulfillment' | 'admin_oversight' | string;
  fromStatus: string;
  toStatus: string;
  reason?: string;
  at: string;
};

export type OrderShipment = {
  _id?: string;
  courierName: string;
  trackingId: string;
  shippedAt: string;
};

export type DeliveryVerification = {
  status: 'unverified' | 'verified';
  source?: 'unverified' | 'trusted_courier' | 'admin';
  trackingReference?: string;
  verifiedAt?: string;
};

export type BuyerDeliveryAcknowledgement = {
  trackingReference: string;
  acknowledgedAt: string;
};

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending_fulfillment: 'Pending fulfillment',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  unpaid: 'Unpaid',
  pending: 'Payment pending',
  authorized: 'Authorized',
  paid: 'Paid',
  failed: 'Payment failed',
  expired: 'Reservation expired',
  partially_refunded: 'Partially refunded',
  refunded: 'Refunded',
};

export const PAYOUT_STATUS_LABELS: Record<string, string> = {
  eligible: 'Eligible for payout',
  blocked: 'Blocked',
  initiated: 'Initiated',
  processing: 'Processing',
  paid: 'Paid',
  failed: 'Failed',
};

export function formatOrderStatus(status: string): string {
  return ORDER_STATUS_LABELS[status] || status.replaceAll('_', ' ');
}

export function formatPaymentStatus(status: string): string {
  return PAYMENT_STATUS_LABELS[status] || status.replaceAll('_', ' ');
}

export function formatPayoutStatus(status: string): string {
  return PAYOUT_STATUS_LABELS[status] || status.replaceAll('_', ' ');
}

export function formatReservationReleaseReason(reason?: string): string {
  if (reason === 'buyer_cancelled') return 'Cancelled by buyer before payment';
  if (reason === 'payment_expired') return 'Unpaid reservation expired after 20 minutes';
  return reason ? reason.replaceAll('_', ' ') : 'Order cancelled';
}

export function formatPayoutFailureReason(reason?: string): string {
  switch (reason) {
    case 'delivery_not_verified':
      return 'Blocked: awaiting authenticated courier or authorized admin delivery verification.';
    case 'shipment_not_submitted':
      return 'Blocked: awaiting seller shipment submission.';
    case 'payment_not_confirmed':
      return 'Blocked: awaiting confirmed payment.';
    case 'cancelled':
      return 'Blocked: order was cancelled.';
    case 'refunded':
      return 'Blocked: order payment was refunded or partially refunded.';
    case 'disputed':
      return 'Blocked: an open dispute is recorded on this order.';
    case 'invalid_seller_snapshot':
      return 'Blocked: invalid commission snapshot on order.';
    default:
      return reason ? reason.replaceAll('_', ' ') : '';
  }
}

export const ORDER_PROGRESS_STEPS = ['Unpaid', 'Paid', 'Shipped', 'Delivered'] as const;

export type ProgressStepState = 'completed' | 'current' | 'upcoming';

export function getOrderProgress(
  status: string,
  paymentStatus: string,
): {
  isCancelled: boolean;
  steps: Array<{ label: (typeof ORDER_PROGRESS_STEPS)[number]; state: ProgressStepState }>;
} {
  if (status === 'cancelled') {
    return {
      isCancelled: true,
      steps: ORDER_PROGRESS_STEPS.map((label) => ({ label, state: 'upcoming' })),
    };
  }

  let activeIndex = 0;
  if (status === 'delivered') {
    activeIndex = 3;
  } else if (status === 'shipped') {
    activeIndex = 2;
  } else if (paymentStatus === 'paid' || paymentStatus === 'partially_refunded' || paymentStatus === 'refunded') {
    activeIndex = 1;
  }

  return {
    isCancelled: false,
    steps: ORDER_PROGRESS_STEPS.map((label, index) => {
      if (activeIndex === 3) {
        return { label, state: 'completed' };
      }
      if (index < activeIndex) {
        return { label, state: 'completed' };
      }
      if (index === activeIndex) {
        return { label, state: 'current' };
      }
      return { label, state: 'upcoming' };
    }),
  };
}

export function canBuyerConfirmDelivery(input: {
  order: { status: string; paymentStatus: string; disputeStatus?: string };
  shipment: OrderShipment | null;
  verification: DeliveryVerification | null;
  acknowledgement: BuyerDeliveryAcknowledgement | null;
}): boolean {
  const { order, shipment, verification, acknowledgement } = input;
  if (order.paymentStatus !== 'paid') return false;
  if (order.status === 'cancelled') return false;
  if (order.disputeStatus === 'open') return false;
  if (!shipment?.trackingId) return false;
  if (acknowledgement) return false;
  if (verification?.status === 'verified') return false;
  return true;
}

export function formatShortDate(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
