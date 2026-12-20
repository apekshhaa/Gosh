import type { Product } from '../types';

export function isProductSoldOut(product: Product): boolean {
  return product.isSoldOut === true || product.status === 'sold' || product.stock === 0;
}
