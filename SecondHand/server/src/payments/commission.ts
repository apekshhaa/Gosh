import { env } from '../config/env.js';

export function getPlatformFeeRateBps(): number {
  return Math.round(env.PLATFORM_FEE_PERCENT * 100);
}

export const SELLER_COMMISSION_BPS = getPlatformFeeRateBps();
export const SELLER_SHARE_BPS = 10_000 - SELLER_COMMISSION_BPS;
export const BUYER_MARKETPLACE_FEE_BPS = 0;
export const COMMISSION_DENOMINATOR = 10_000;

export type CommissionSplit = {
  rateBps: number;
  eligibleSubtotalPaise: number;
  sellerCommissionPaise: number;
  sellerSharePaise: number;
  buyerMarketplaceFeePaise: number;
  /** Backward-compatible alias for persisted historical and reconciliation fields. */
  platformCommissionPaise: number;
};

/** Apply the configured platform fee to discounted merchandise; ties round half up in paise. */
export function calculateCommission(itemSubtotalPaise: number, discountsPaise = 0, rateBps = getPlatformFeeRateBps()): CommissionSplit {
  if (!Number.isSafeInteger(itemSubtotalPaise) || itemSubtotalPaise < 0 || !Number.isSafeInteger(discountsPaise) || discountsPaise < 0 || discountsPaise > itemSubtotalPaise || !Number.isSafeInteger(rateBps) || rateBps < 0 || rateBps > COMMISSION_DENOMINATOR) {
    throw new RangeError('Invalid integer-paise commission inputs');
  }
  const eligibleSubtotalPaise = itemSubtotalPaise - discountsPaise;
  const commissionBig = (BigInt(eligibleSubtotalPaise) * BigInt(rateBps) + BigInt(COMMISSION_DENOMINATOR / 2)) / BigInt(COMMISSION_DENOMINATOR);
  const sellerCommissionPaise = Number(commissionBig);
  if (!Number.isSafeInteger(sellerCommissionPaise)) throw new RangeError('Commission amount exceeds the safe integer range');
  return {
    rateBps,
    eligibleSubtotalPaise,
    sellerCommissionPaise,
    sellerSharePaise: eligibleSubtotalPaise - sellerCommissionPaise,
    buyerMarketplaceFeePaise: BUYER_MARKETPLACE_FEE_BPS === 0 ? 0 : Math.floor(eligibleSubtotalPaise * BUYER_MARKETPLACE_FEE_BPS / COMMISSION_DENOMINATOR),
    platformCommissionPaise: sellerCommissionPaise,
  };
}
