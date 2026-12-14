import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../config/env.js';

const localUploadDirectory = fileURLToPath(new URL('../../uploads/', import.meta.url));
const ownerIdPattern = /^[a-f\d]{24}$/i;
const imageNamePattern = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}\.(?:jpg|png|webp)$/i;

export type ProductImageStorageSettings = {
  provider: 'local' | 'supabase';
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  supabaseStorageBucket?: string;
};

type StorageDependencies = {
  localDirectory?: string;
  fetcher?: typeof fetch;
};

const configuredStorage: ProductImageStorageSettings = {
  provider: env.IMAGE_STORAGE_PROVIDER,
  supabaseUrl: env.SUPABASE_URL,
  supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
  supabaseStorageBucket: env.SUPABASE_STORAGE_BUCKET,
};

export class ImageStorageUnavailableError extends Error {
  readonly status = 503;

  constructor() {
    super('Image storage is unavailable; try again later');
    this.name = 'ImageStorageUnavailableError';
  }
}

export function isValidProductImageName(imageName: string): boolean {
  return imageNamePattern.test(imageName);
}

export function getLocalProductImagePath(ownerId: string, imageName: string, root = localUploadDirectory): string {
  if (!ownerIdPattern.test(ownerId) || !isValidProductImageName(imageName)) {
    throw new TypeError('Invalid product image path');
  }
  return path.join(root, ownerId, imageName);
}

export async function storeProductImage(
  ownerId: string,
  bytes: Buffer,
  contentType: 'image/jpeg' | 'image/png' | 'image/webp',
  settings = configuredStorage,
  dependencies: StorageDependencies = {},
): Promise<string> {
  if (!ownerIdPattern.test(ownerId)) throw new TypeError('Invalid product image owner');
  const extension = contentType === 'image/jpeg' ? 'jpg' : contentType === 'image/png' ? 'png' : 'webp';
  const imageName = `${randomUUID()}.${extension}`;

  if (settings.provider === 'local') {
    const destination = getLocalProductImagePath(ownerId, imageName, dependencies.localDirectory);
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.writeFile(destination, bytes, { flag: 'wx', mode: 0o644 });
    return `/api/v1/uploads/${ownerId}/${imageName}`;
  }

  const { supabaseUrl, supabaseServiceRoleKey, supabaseStorageBucket } = settings;
  if (!supabaseUrl || !supabaseServiceRoleKey || !supabaseStorageBucket) throw new ImageStorageUnavailableError();

  const baseUrl = new URL(supabaseUrl);
  const objectPath = `${encodeURIComponent(supabaseStorageBucket)}/${ownerId}/${imageName}`;
  let response: Response;
  try {
    response = await (dependencies.fetcher || fetch)(
      new URL(`/storage/v1/object/${objectPath}`, baseUrl.origin),
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${supabaseServiceRoleKey}`,
          apikey: supabaseServiceRoleKey,
          'Content-Type': contentType,
          'x-upsert': 'false',
        },
        body: new Uint8Array(bytes),
      },
    );
  } catch {
    throw new ImageStorageUnavailableError();
  }
  if (!response.ok) throw new ImageStorageUnavailableError();

  return new URL(`/storage/v1/object/public/${objectPath}`, baseUrl.origin).toString();
}

export async function deleteProductImage(
  imageUrl: string,
  ownerId: string,
  settings = configuredStorage,
  dependencies: StorageDependencies = {},
): Promise<void> {
  if (!isProductImageOwnedBy(imageUrl, ownerId, settings)) throw new TypeError('Invalid product image owner or URL');

  const localPrefix = `/api/v1/uploads/${ownerId}/`;
  if (imageUrl.startsWith(localPrefix)) {
    const imageName = imageUrl.slice(localPrefix.length);
    try {
      await fs.unlink(getLocalProductImagePath(ownerId, imageName, dependencies.localDirectory));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    return;
  }

  if (settings.provider !== 'supabase') throw new ImageStorageUnavailableError();
  const { supabaseUrl, supabaseServiceRoleKey, supabaseStorageBucket } = settings;
  if (!supabaseUrl || !supabaseServiceRoleKey || !supabaseStorageBucket) throw new ImageStorageUnavailableError();
  const imageName = new URL(imageUrl).pathname.split('/').pop();
  if (!imageName || !isValidProductImageName(imageName)) throw new TypeError('Invalid product image URL');
  const objectPath = `${encodeURIComponent(supabaseStorageBucket)}/${ownerId}/${imageName}`;
  let response: Response;
  try {
    response = await (dependencies.fetcher || fetch)(
      new URL(`/storage/v1/object/${objectPath}`, new URL(supabaseUrl).origin),
      {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${supabaseServiceRoleKey}`,
          apikey: supabaseServiceRoleKey,
        },
      },
    );
  } catch {
    throw new ImageStorageUnavailableError();
  }
  if (!response.ok) throw new ImageStorageUnavailableError();
}

export function isProductImageOwnedBy(
  imageUrl: string,
  ownerId: string,
  settings = configuredStorage,
): boolean {
  if (!ownerIdPattern.test(ownerId)) return false;
  const localPrefix = `/api/v1/uploads/${ownerId}/`;
  if (imageUrl.startsWith(localPrefix) && imageNamePattern.test(imageUrl.slice(localPrefix.length))) return true;
  if (!settings.supabaseUrl || !settings.supabaseStorageBucket) return false;

  try {
    const url = new URL(imageUrl);
    const baseUrl = new URL(settings.supabaseUrl);
    const expectedPath = `/storage/v1/object/public/${encodeURIComponent(settings.supabaseStorageBucket)}/${ownerId}/`;
    return url.origin === baseUrl.origin
      && !url.search
      && !url.hash
      && url.pathname.startsWith(expectedPath)
      && imageNamePattern.test(url.pathname.slice(expectedPath.length));
  } catch {
    return false;
  }
}
