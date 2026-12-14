export type OrderFinancialData = {
  totalPaise: number;
  platformFeePercent?: number;
  platformFeeAmountPaise?: number;
  sellerPayoutAmountPaise?: number;
  sellerPayoutStatus?: string;
  commissionRateBps?: number;
  sellerCommissionPaise?: number;
  platformCommissionPaise?: number;
  sellerSharePaise?: number;
};

export function getOrderFinancialSnapshot(order: OrderFinancialData) {
  const rateBps = order.commissionRateBps ?? Math.round((order.platformFeePercent ?? 5) * 100);
  const platformFeePercent = order.platformFeePercent ?? rateBps / 100;
  const platformFeeAmountPaise =
    order.platformFeeAmountPaise ??
    order.sellerCommissionPaise ??
    order.platformCommissionPaise ??
    Math.round((order.totalPaise * rateBps) / 10_000);
  const sellerPayoutAmountPaise =
    order.sellerPayoutAmountPaise ??
    order.sellerSharePaise ??
    Math.max(0, order.totalPaise - platformFeeAmountPaise);

  return {
    platformFeePercent,
    platformFeeAmountPaise,
    sellerPayoutAmountPaise,
    sellerPayoutStatus: order.sellerPayoutStatus === 'settled' ? 'settled' : 'pending',
  } as const;
}
