import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCatalogProducts, getPublicProducts, mapApiProduct } from '../../src/api/products.js';
import { joinApiUrl, normalizeApiBaseUrl, resolveApiBaseUrl } from '../../src/api/config.js';
import { getProductSellerName, getSellerSlug, groupCartItemsBySeller } from '../../src/utils/sellers.js';

afterEach(() => vi.unstubAllGlobals());

describe('storefront product API adapter', () => {
  it('normalizes production API URLs and rejects missing production configuration', () => {
    expect(normalizeApiBaseUrl(' https://gosh-backend-11oy.onrender.com/api/v1/// ')).toBe('https://gosh-backend-11oy.onrender.com/api/v1');
    expect(resolveApiBaseUrl('https://gosh-backend-11oy.onrender.com/api/v1///', true)).toBe('https://gosh-backend-11oy.onrender.com/api/v1');
    expect(() => resolveApiBaseUrl(undefined, true)).toThrow('VITE_API_BASE_URL is required');
    expect(() => resolveApiBaseUrl('http://api.example.com/api/v1', true)).toThrow('VITE_API_BASE_URL must use HTTPS');
  });

  it('keeps localhost only as the local development fallback', () => {
    expect(resolveApiBaseUrl(undefined, false)).toBe('http://localhost:4000/api/v1');
  });

  it('joins API paths without duplicate or missing slashes', () => {
    expect(joinApiUrl('https://gosh-backend-11oy.onrender.com/api/v1/', '/products?limit=100&page=1')).toBe('https://gosh-backend-11oy.onrender.com/api/v1/products?limit=100&page=1');
  });
  it('maps paise, condition, and backend-hosted images into storefront products', () => {
    const product = mapApiProduct({ id: 'abc123', title: 'Cotton shirt', description: 'A comfortable shirt.', category: 'tops', size: 'm', condition: 'very_good', pricePaise: 12550, imageUrls: ['/api/v1/uploads/11111111-1111-4111-8111-111111111111.jpg'] });
    expect(product).toMatchObject({ id: 'abc123', price: 125.5, category: 'tops', size: 'M', condition: 'Very Good', brand: '' });
    expect(product.image).toBe('http://localhost:4000/api/v1/uploads/11111111-1111-4111-8111-111111111111.jpg');
    expect(product.images).toEqual([product.image]);
  });

  it('maps public seller attribution and generates a stable shop URL', () => {
    const product = mapApiProduct({
      ...apiProduct('64a000000000000000000001'),
      seller: '64a000000000000000000002',
      sellerDisplayName: 'Asha Closet',
      sellerVerified: true,
      sellerLocation: 'Pune, Maharashtra',
    });
    expect(product).toMatchObject({
      sellerId: '64a000000000000000000002',
      sellerDisplayName: 'Asha Closet',
      sellerVerified: true,
      sellerLocation: 'Pune, Maharashtra',
    });
    expect(getProductSellerName(product)).toBe('Asha Closet');
    expect(getSellerSlug(product)).toBe('asha-closet-64a000000000000000000002');
    expect(getProductSellerName({ ...product, sellerId: undefined })).toBe('GOSH Archive');
  });

  it('groups checkout items by seller and keeps archive items distinct', () => {
    const sellerA = { ...mapApiProduct(apiProduct('one')), seller: undefined };
    const first = { ...sellerA, sellerId: 'seller-a', sellerDisplayName: 'Asha Closet' };
    const second = { ...sellerA, id: 'two', sellerId: 'seller-a', sellerDisplayName: 'Asha Closet' };
    const third = { ...sellerA, id: 'three', sellerId: 'seller-b', sellerDisplayName: 'Mira Edit' };
    const archive = { ...sellerA, id: 'archive-item', sellerId: undefined };
    const groups = groupCartItemsBySeller([first, second, third, archive].map((product) => ({
      product, quantity: 1, selectedSize: product.size,
    })));
    expect(groups.map(({ name, items }) => [name, items.length])).toEqual([
      ['Asha Closet', 2],
      ['Mira Edit', 1],
      ['GOSH Archive', 1],
    ]);
  });

  it('preserves every original image URL and resolves only relative paths against the API origin', () => {
    const originalImages = [
      '/api/v1/uploads/111111111111111111111111/11111111-1111-4111-8111-111111111111.jpg',
      'https://images.example.test/second.png',
      'data:image/png;base64,AA==',
    ];
    const product = mapApiProduct({ ...apiProduct('image-listing'), imageUrls: originalImages });
    expect(product.images).toEqual([
      'http://localhost:4000/api/v1/uploads/111111111111111111111111/11111111-1111-4111-8111-111111111111.jpg',
      'https://images.example.test/second.png',
      'data:image/png;base64,AA==',
    ]);
    expect(product.image).toBe(product.images[0]);
  });

  it('never exposes static archive products when seller listing data is unavailable', () => {
    const marketplaceProduct = mapApiProduct(apiProduct('64a000000000000000000001'));
    expect(getCatalogProducts([marketplaceProduct], false)).toEqual([]);
    expect(getCatalogProducts([marketplaceProduct], true)).toEqual([marketplaceProduct]);
  });

  it('uses credentialed requests and retrieves all API pages', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ products: [apiProduct('one')], pages: 2 }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ products: [apiProduct('two')] }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    const products = await getPublicProducts();
    expect(products.map((item) => item.id)).toEqual(['one', 'two']);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map((call) => call[1]?.credentials)).toEqual(['include', 'include']);
  });
});

function apiProduct(id: string) { return { id, title: 'Cotton shirt', description: 'A comfortable shirt.', category: 'tops', size: 'M', condition: 'excellent', pricePaise: 10000, imageUrls: [] }; }
