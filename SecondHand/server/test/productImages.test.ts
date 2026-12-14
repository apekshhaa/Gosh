import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getLocalProductImagePath,
  deleteProductImage,
  isProductImageOwnedBy,
  storeProductImage,
  type ProductImageStorageSettings,
} from '../src/storage/productImages.js';

const ownerId = '0123456789abcdef01234567';
const supabaseSettings: ProductImageStorageSettings = {
  provider: 'supabase',
  supabaseUrl: 'https://gosh-project.supabase.co',
  supabaseServiceRoleKey: 'server-only-test-key',
  supabaseStorageBucket: 'product-images',
};
const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('product image storage', () => {
  it('stores local development uploads at a stable server-owned URL', async () => {
    const localDirectory = await mkdtemp(path.join(os.tmpdir(), 'gosh-product-images-'));
    temporaryDirectories.push(localDirectory);
    const bytes = Buffer.from('local-image-bytes');

    const imageUrl = await storeProductImage(ownerId, bytes, 'image/png', { provider: 'local' }, { localDirectory });
    const imageName = imageUrl.split('/').pop()!;

    expect(imageUrl).toMatch(new RegExp(`^/api/v1/uploads/${ownerId}/[a-f\\d-]{36}\\.png$`));
    await expect(readFile(getLocalProductImagePath(ownerId, imageName, localDirectory))).resolves.toEqual(bytes);
    expect(isProductImageOwnedBy(imageUrl, ownerId, { provider: 'local' })).toBe(true);
    expect(isProductImageOwnedBy(imageUrl, '1123456789abcdef01234567', { provider: 'local' })).toBe(false);
  });

  it('uploads to the configured public Supabase bucket without exposing the key in the URL', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    const imageUrl = await storeProductImage(
      ownerId,
      Buffer.from('remote-image-bytes'),
      'image/webp',
      supabaseSettings,
      { fetcher },
    );
    const [requestUrl, requestInit] = fetcher.mock.calls[0]!;

    expect(requestUrl).toBeInstanceOf(URL);
    expect((requestUrl as URL).pathname).toMatch(new RegExp(`/storage/v1/object/product-images/${ownerId}/[a-f\\d-]{36}\\.webp$`));
    expect(requestInit?.headers).toMatchObject({
      Authorization: 'Bearer server-only-test-key',
      apikey: 'server-only-test-key',
      'Content-Type': 'image/webp',
      'x-upsert': 'false',
    });
    expect(imageUrl).toMatch(new RegExp(`^https://gosh-project\\.supabase\\.co/storage/v1/object/public/product-images/${ownerId}/[a-f\\d-]{36}\\.webp$`));
    expect(imageUrl).not.toContain('server-only-test-key');
    expect(isProductImageOwnedBy(imageUrl, ownerId, supabaseSettings)).toBe(true);
    expect(isProductImageOwnedBy(imageUrl, '1123456789abcdef01234567', supabaseSettings)).toBe(false);
    expect(isProductImageOwnedBy(imageUrl.replace('gosh-project.supabase.co', 'other.supabase.co'), ownerId, supabaseSettings)).toBe(false);
  });

  it('fails with an explicit unavailable error when remote storage rejects uploads', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 403 }));
    await expect(storeProductImage(
      ownerId,
      Buffer.from('remote-image-bytes'),
      'image/jpeg',
      supabaseSettings,
      { fetcher },
    )).rejects.toMatchObject({ status: 503, message: 'Image storage is unavailable; try again later' });
  });

  it('deletes an owned local image and treats a repeated cleanup as successful', async () => {
    const localDirectory = await mkdtemp(path.join(os.tmpdir(), 'gosh-product-images-'));
    temporaryDirectories.push(localDirectory);
    const imageUrl = await storeProductImage(ownerId, Buffer.from('local-image-bytes'), 'image/png', { provider: 'local' }, { localDirectory });
    const imagePath = getLocalProductImagePath(ownerId, imageUrl.split('/').pop()!, localDirectory);

    await deleteProductImage(imageUrl, ownerId, { provider: 'local' }, { localDirectory });
    await expect(readFile(imagePath)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(deleteProductImage(imageUrl, ownerId, { provider: 'local' }, { localDirectory })).resolves.toBeUndefined();
    await expect(deleteProductImage(imageUrl, '1123456789abcdef01234567', { provider: 'local' }, { localDirectory })).rejects.toThrow(TypeError);
  });

  it('deletes an owned Supabase object using the configured service credentials', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 200 }));
    const imageUrl = `https://gosh-project.supabase.co/storage/v1/object/public/product-images/${ownerId}/12345678-1234-1234-1234-123456789abc.png`;

    await deleteProductImage(imageUrl, ownerId, supabaseSettings, { fetcher });

    expect(fetcher).toHaveBeenCalledOnce();
    const [requestUrl, requestInit] = fetcher.mock.calls[0]!;
    expect((requestUrl as URL).pathname).toBe(`/storage/v1/object/product-images/${ownerId}/12345678-1234-1234-1234-123456789abc.png`);
    expect(requestInit?.method).toBe('DELETE');
    expect(requestInit?.headers).toMatchObject({
      Authorization: 'Bearer server-only-test-key',
      apikey: 'server-only-test-key',
    });
  });

  it('surfaces rejected Supabase image cleanup as unavailable', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 403 }));
    const imageUrl = `https://gosh-project.supabase.co/storage/v1/object/public/product-images/${ownerId}/12345678-1234-1234-1234-123456789abc.png`;

    await expect(deleteProductImage(imageUrl, ownerId, supabaseSettings, { fetcher }))
      .rejects.toMatchObject({ status: 503, message: 'Image storage is unavailable; try again later' });
  });
});
