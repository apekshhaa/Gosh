import type { CartItem, Product } from '../types';

export interface SellerCartGroup {
  id: string;
  name: string;
  items: CartItem[];
}

export function getProductSellerId(product: Product): string {
  return product.sellerId || 'archive';
}

export function getProductSellerName(product: Product): string {
  return product.sellerId ? product.sellerDisplayName || 'GOSH seller' : 'GOSH Archive';
}

export function getSellerSlug(product: Product): string | undefined {
  const sellerId = product.sellerId;
  if (!sellerId || !/^[a-f\d]{24}$/i.test(sellerId)) return undefined;
  const name = getProductSellerName(product)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'seller';
  return `${name}-${sellerId.toLowerCase()}`;
}

export function groupCartItemsBySeller(items: CartItem[]): SellerCartGroup[] {
  const groups = new Map<string, SellerCartGroup>();
  for (const item of items) {
    const id = getProductSellerId(item.product);
    const group = groups.get(id);
    if (group) group.items.push(item);
    else groups.set(id, { id, name: getProductSellerName(item.product), items: [item] });
  }
  return [...groups.values()];
}
